// Prototype state uses localStorage by default and autosaves a workspace snapshot after sign-in.
import { createContext, useContext, useEffect, useReducer, useRef, useState, type ReactNode } from 'react';
import {
  AUTH_SESSION_CHANGE_EVENT,
  loadAuthSession,
  type AuthSession,
} from '../api/auth';
import {
  loadProductionState,
  loadProductionWorkspaces,
  saveProductionState,
  WorkspaceStateConflictError,
  type ProductionStateSnapshot,
  type ProductionWorkspace,
} from '../api/production';
import { createDemoState } from './demoData';
import type { Assessment, BehaviorReferral, BehaviorReferralStage, DemoState, Role, Student } from './types';
import { attendanceKey, scoreKey } from './types';
import type { AttendanceStatus } from './types';
export { isValidDemoState } from './demoStateValidation';
import { isValidDemoState } from './demoStateValidation';

const STORAGE_KEY = 'gradebook-demo-v3';

export type Action =
  | { type: 'setRole'; role: Role }
  | { type: 'setActiveTeacher'; teacherId: string }
  | { type: 'viewAsStudent'; studentId: string }
  | { type: 'hydrate'; state: DemoState }
  | { type: 'setScore'; assessmentId: string; studentId: string; points: number | null; comment: string }
  | { type: 'release'; assessmentId: string }
  | { type: 'setAutoRelease'; classId: string; value: boolean }
  | { type: 'addAssessment'; assessment: Omit<Assessment, 'id' | 'createdAt' | 'releasedAt'> }
  | { type: 'addStudents'; classId: string; students: Omit<Student, 'id' | 'status'>[] }
  | { type: 'markSeen'; studentId: string; assessmentIds: string[] }
  | { type: 'setAttendance'; date: string; classId: string; studentId: string; occurrenceStartTime: string; status: AttendanceStatus }
  | { type: 'setAllAttendance'; date: string; classId: string; studentIds: string[]; occurrenceStartTime: string; status: AttendanceStatus }
  | {
      type: 'addBehaviorReferral';
      referral: Omit<
        BehaviorReferral,
        'id' | 'stage' | 'createdAt' | 'updatedAt' | 'guardianContactedAt' | 'events'
      >;
    }
  | {
      type: 'advanceBehaviorReferral';
      referralId: string;
      note: string;
      guardianContacted?: boolean;
    }
  | { type: 'reset' };

const now = () => new Date().toISOString();
const newId = (prefix: string) => `${prefix}-${Math.random().toString(36).slice(2, 9)}`;

export function reducer(state: DemoState, action: Action): DemoState {
  switch (action.type) {
    case 'setRole':
      return { ...state, role: action.role };
    case 'setActiveTeacher':
      return { ...state, activeTeacherId: action.teacherId };
    case 'viewAsStudent':
      return { ...state, viewAsStudentId: action.studentId };
    case 'hydrate':
      return action.state;
    case 'setScore': {
      const assessment = state.assessments.find((a) => a.id === action.assessmentId);
      if (!assessment) return state;
      if (action.comment.length > 2000) return state;
      const cls = state.classes.find((c) => c.id === assessment.classId);
      const key = scoreKey(action.assessmentId, action.studentId);
      const prev = state.scores[key];
      if (prev && prev.points === action.points && prev.comment === action.comment) return state;
      if (!prev && action.points === null && action.comment === '') return state;
      const t = now();
      // ADR-005: auto-release classes release an assessment as soon as scores are saved.
      const releasedAt = assessment.releasedAt ?? (cls?.autoRelease ? t : null);
      const assessments =
        releasedAt === assessment.releasedAt
          ? state.assessments
          : state.assessments.map((a) => (a.id === assessment.id ? { ...a, releasedAt } : a));
      return {
        ...state,
        assessments,
        scores: {
          ...state.scores,
          [key]: {
            assessmentId: action.assessmentId,
            studentId: action.studentId,
            points: action.points,
            comment: action.comment,
            updatedAt: t,
            // ADR-006: changes after release are marked "Updated" for the student.
            updatedAfterReleaseAt: assessment.releasedAt ? t : (prev?.updatedAfterReleaseAt ?? null),
          },
        },
      };
    }
    case 'release':
      return {
        ...state,
        assessments: state.assessments.map((a) =>
          a.id === action.assessmentId && !a.releasedAt ? { ...a, releasedAt: now() } : a,
        ),
      };
    case 'setAutoRelease':
      return {
        ...state,
        classes: state.classes.map((c) => (c.id === action.classId ? { ...c, autoRelease: action.value } : c)),
      };
    case 'addAssessment':
      return {
        ...state,
        assessments: [
          ...state.assessments,
          { ...action.assessment, id: newId('a'), createdAt: now(), releasedAt: null },
        ],
      };
    case 'addStudents': {
      const byEmail = new Map(state.students.map((student) => [student.email.toLowerCase(), student]));
      const created: Student[] = [];
      const studentIds = new Set(
        state.classes.find((cls) => cls.id === action.classId)?.studentIds ?? [],
      );
      for (const student of action.students) {
        const email = student.email.toLowerCase();
        let existing = byEmail.get(email);
        if (!existing) {
          existing = { ...student, id: newId('s'), status: 'invited' };
          byEmail.set(email, existing);
          created.push(existing);
        }
        studentIds.add(existing.id);
      }
      return {
        ...state,
        students: [...state.students, ...created],
        classes: state.classes.map((c) =>
          c.id === action.classId ? { ...c, studentIds: [...studentIds] } : c,
        ),
      };
    }
    case 'markSeen': {
      const t = now();
      const mine = { ...(state.seen[action.studentId] ?? {}) };
      for (const id of action.assessmentIds) mine[id] = t;
      return { ...state, seen: { ...state.seen, [action.studentId]: mine } };
    }
    case 'setAttendance':
    case 'setAllAttendance': {
      const ids = action.type === 'setAttendance' ? [action.studentId] : action.studentIds;
      const attendance = { ...state.attendance };
      const t = now();
      for (const studentId of ids) {
        attendance[attendanceKey(action.date, action.classId, studentId, action.occurrenceStartTime)] = {
          date: action.date,
          classId: action.classId,
          studentId,
          occurrenceStartTime: action.occurrenceStartTime,
          status: action.status,
          markedByTeacherId: state.activeTeacherId,
          updatedAt: t,
        };
      }
      return { ...state, attendance };
    }
    case 'addBehaviorReferral': {
      const t = now();
      const id = newId('br');
      const referral: BehaviorReferral = {
        ...action.referral,
        id,
        stage: 'reported',
        createdAt: t,
        updatedAt: t,
        guardianContactedAt: null,
        events: [
          {
            id: newId('bre'),
            occurredAt: t,
            actorRole: 'teacher',
            actorId: action.referral.reportingTeacherId,
            fromStage: null,
            toStage: 'reported',
            note: 'Referral submitted to the principal.',
            guardianContacted: false,
          },
        ],
      };
      return { ...state, behaviorReferrals: [referral, ...state.behaviorReferrals] };
    }
    case 'advanceBehaviorReferral': {
      const referral = state.behaviorReferrals.find((item) => item.id === action.referralId);
      if (!referral || !action.note.trim()) return state;
      const nextStages: Record<BehaviorReferralStage, BehaviorReferralStage | null> = {
        reported: 'principal_review',
        principal_review: 'action_in_progress',
        action_in_progress: 'resolved',
        resolved: 'closed',
        closed: null,
      };
      const nextStage = nextStages[referral.stage];
      if (!nextStage) return state;
      const t = now();
      const guardianContacted = Boolean(action.guardianContacted);
      return {
        ...state,
        behaviorReferrals: state.behaviorReferrals.map((item) =>
          item.id === referral.id
            ? {
                ...item,
                stage: nextStage,
                updatedAt: t,
                guardianContactedAt:
                  guardianContacted || item.guardianContactedAt ? item.guardianContactedAt ?? t : null,
                events: [
                  ...item.events,
                  {
                    id: newId('bre'),
                    occurredAt: t,
                    actorRole: 'principal',
                    actorId: 'principal-1',
                    fromStage: item.stage,
                    toStage: nextStage,
                    note: action.note.trim(),
                    guardianContacted,
                  },
                ],
              }
            : item,
        ),
      };
    }
    case 'reset':
      return createDemoState();
  }
}

function load(): DemoState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (isValidDemoState(parsed)) return parsed;
    }
  } catch {
    // Corrupt or unavailable storage: fall back to fresh demo data.
  }
  return createDemoState();
}

const StoreContext = createContext<{
  state: DemoState;
  dispatch: (a: Action) => void;
  storageError: boolean;
  databaseStatus: 'off' | 'loading' | 'choose' | 'conflict' | 'saving' | 'saved' | 'error';
  databaseError: string;
  databaseWorkspaces: ProductionWorkspace[];
  databaseWorkspaceId: string;
  chooseDatabaseWorkspace: (workspaceId: string) => void;
  resolveDatabaseConflict: (source: 'database' | 'browser') => void;
} | null>(null);

export function persistDemoState(
  state: DemoState,
  storage: Pick<Storage, 'setItem'> = localStorage,
): boolean {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function StoreProvider({
  children,
  initialState,
}: {
  children: ReactNode;
  initialState?: DemoState;
}) {
  const [state, dispatch] = useReducer(reducer, initialState, (provided) => provided ?? load());
  const [storageError, setStorageError] = useState(false);
  const [session, setSession] = useState<AuthSession | null>(loadAuthSession);
  const [workspaceId, setWorkspaceId] = useState('');
  const [workspaces, setWorkspaces] = useState<ProductionWorkspace[]>([]);
  const [databaseReady, setDatabaseReady] = useState(false);
  const [databaseStatus, setDatabaseStatus] = useState<
    'off' | 'loading' | 'choose' | 'conflict' | 'saving' | 'saved' | 'error'
  >(
    session ? 'loading' : 'off',
  );
  const [databaseError, setDatabaseError] = useState('');
  const [pendingSnapshot, setPendingSnapshot] = useState<ProductionStateSnapshot | null>(null);
  const saveQueue = useRef(Promise.resolve());
  const saveRevision = useRef(0);
  const connectionRevision = useRef(0);
  const expectedUpdatedAt = useRef<string | null>(null);
  const lastPersistedState = useRef('');
  const savePaused = useRef(false);
  const currentState = useRef(state);
  currentState.current = state;

  useEffect(() => {
    setStorageError(!persistDemoState(state));
  }, [state]);

  useEffect(() => {
    const syncSession = () => setSession(loadAuthSession());
    window.addEventListener(AUTH_SESSION_CHANGE_EVENT, syncSession);
    return () => window.removeEventListener(AUTH_SESSION_CHANGE_EVENT, syncSession);
  }, []);

  useEffect(() => {
    let cancelled = false;
    connectionRevision.current += 1;
    setWorkspaceId('');
    setWorkspaces([]);
    setPendingSnapshot(null);
    setDatabaseReady(false);
    expectedUpdatedAt.current = null;
    lastPersistedState.current = '';
    savePaused.current = false;
    setDatabaseError('');
    if (!session) {
      setDatabaseStatus('off');
      return;
    }

    setDatabaseStatus('loading');
    void (async () => {
      try {
        const workspaces = await loadProductionWorkspaces(session);
        if (cancelled) return;
        if (workspaces.length === 0) throw new Error('No database workspace is available for this account.');
        setWorkspaces(workspaces);
        if (workspaces.length === 1) setWorkspaceId(workspaces[0].id);
        else setDatabaseStatus('choose');
      } catch (caught) {
        if (cancelled) return;
        setDatabaseError(errorMessage(caught));
        setDatabaseStatus('error');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [session]);

  useEffect(() => {
    if (!session || !workspaceId) return;
    let cancelled = false;
    connectionRevision.current += 1;
    const connection = connectionRevision.current;
    setDatabaseReady(false);
    setPendingSnapshot(null);
    setDatabaseError('');
    expectedUpdatedAt.current = null;
    lastPersistedState.current = '';
    savePaused.current = false;
    setDatabaseStatus('loading');
    void (async () => {
      try {
        const saved = await loadProductionState(session, workspaceId);
        if (cancelled || connection !== connectionRevision.current) return;
        if (saved && !isValidDemoState(saved.state)) {
          throw new Error('The saved database copy is invalid and was not loaded or overwritten.');
        }
        expectedUpdatedAt.current = saved?.updatedAt ?? null;
        if (saved && JSON.stringify(saved.state) !== JSON.stringify(currentState.current)) {
          setPendingSnapshot(saved);
          setDatabaseStatus('conflict');
          return;
        }
        if (saved) lastPersistedState.current = JSON.stringify(saved.state);
        setDatabaseReady(true);
        setDatabaseStatus(saved ? 'saved' : 'saving');
      } catch (caught) {
        if (cancelled || connection !== connectionRevision.current) return;
        setDatabaseError(errorMessage(caught));
        setDatabaseStatus('error');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [session, workspaceId]);

  useEffect(() => {
    if (!databaseReady || !session || !workspaceId || savePaused.current) return;
    const serialized = JSON.stringify(state);
    if (serialized === lastPersistedState.current) {
      setDatabaseStatus('saved');
      return;
    }
    setDatabaseStatus('saving');
    const revision = saveRevision.current + 1;
    saveRevision.current = revision;
    const connection = connectionRevision.current;
    const timeout = window.setTimeout(() => {
      saveQueue.current = saveQueue.current.then(async () => {
        if (connection !== connectionRevision.current) return;
        if (savePaused.current) return;
        try {
          const saved = await saveProductionState(
            session,
            workspaceId,
            state,
            expectedUpdatedAt.current,
          );
          expectedUpdatedAt.current = saved.updatedAt;
          lastPersistedState.current = serialized;
          if (
            connection === connectionRevision.current &&
            revision === saveRevision.current
          ) {
            setDatabaseError('');
            setDatabaseStatus('saved');
          }
        } catch (caught) {
          if (connection === connectionRevision.current) {
            if (caught instanceof WorkspaceStateConflictError) {
              savePaused.current = true;
              setDatabaseReady(false);
              try {
                const latest = await loadProductionState(session, workspaceId);
                if (latest && !isValidDemoState(latest.state)) {
                  throw new Error('The newer database copy is invalid and was not loaded or overwritten.');
                }
                setPendingSnapshot(latest);
                setDatabaseStatus(latest ? 'conflict' : 'error');
              } catch (loadError) {
                setDatabaseError(errorMessage(loadError));
                setDatabaseStatus('error');
              }
            }
            setDatabaseError(errorMessage(caught));
            if (!(caught instanceof WorkspaceStateConflictError)) setDatabaseStatus('error');
          }
        }
      });
    }, 300);
    return () => window.clearTimeout(timeout);
  }, [databaseReady, session, state, workspaceId]);

  const chooseDatabaseWorkspace = (nextWorkspaceId: string) => {
    if (!workspaces.some((workspace) => workspace.id === nextWorkspaceId)) return;
    setWorkspaceId(nextWorkspaceId);
  };

  const resolveDatabaseConflict = (source: 'database' | 'browser') => {
    if (!pendingSnapshot) return;
    if (source === 'database') {
      dispatch({ type: 'hydrate', state: pendingSnapshot.state });
      lastPersistedState.current = JSON.stringify(pendingSnapshot.state);
    } else {
      lastPersistedState.current = '';
    }
    expectedUpdatedAt.current = pendingSnapshot.updatedAt;
    setPendingSnapshot(null);
    savePaused.current = false;
    setDatabaseError('');
    setDatabaseReady(true);
    setDatabaseStatus(source === 'database' ? 'saved' : 'saving');
  };

  return (
    <StoreContext.Provider
      value={{
        state,
        dispatch,
        storageError,
        databaseStatus,
        databaseError,
        databaseWorkspaces: workspaces,
        databaseWorkspaceId: workspaceId,
        chooseDatabaseWorkspace,
        resolveDatabaseConflict,
      }}
    >
      {children}
    </StoreContext.Provider>
  );
}

export function useStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used inside StoreProvider');
  return ctx;
}

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : 'The database could not save your changes.';
