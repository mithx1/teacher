// Prototype state uses localStorage; signed-in teachers load normalized workspace data.
import { createContext, useContext, useEffect, useReducer, useRef, useState, type ReactNode } from 'react';
import {
  AUTH_SESSION_CHANGE_EVENT,
  loadAuthSession,
  type AuthSession,
} from '../api/auth';
import {
  loadProductionProfile,
  loadProductionStudentData,
  loadProductionWorkspaces,
  loadTeacherWorkspace,
  studentWorkspaceToState,
  teacherWorkspaceToState,
  type ProductionWorkspace,
} from '../api/production';
import { createDemoState } from './demoData';
import type { Assessment, BehaviorReferral, BehaviorReferralStage, DemoState, Role, Score, Student } from './types';
import { attendanceKey, scoreKey } from './types';
import type { AttendanceStatus } from './types';
export { isValidDemoState } from './demoStateValidation';
import { isValidDemoState } from './demoStateValidation';
import { errorMessage } from '../api/http';
import { validateScheme } from '../grading/engine';
import type { GradingScheme } from '../grading/types';

const STORAGE_KEY = 'gradebook-demo-v3';

export type Action =
  | { type: 'setRole'; role: Role }
  | { type: 'setActiveTeacher'; teacherId: string }
  | { type: 'viewAsStudent'; studentId: string }
  | { type: 'hydrate'; state: DemoState }
  | {
      type: 'setScore';
      assessmentId: string;
      studentId: string;
      points: number | null;
      comment: string;
      serverState?: Pick<Score, 'updatedAt' | 'updatedAfterReleaseAt'> & { releasedAt: string | null };
    }
  | { type: 'release'; assessmentId: string; releasedAt?: string }
  | { type: 'setAutoRelease'; classId: string; value: boolean }
  | { type: 'setGradingScheme'; classId: string; schemeId: string; override: GradingScheme }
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
      if (!cls?.studentIds.includes(action.studentId)) {
        throw new Error('Cannot save a score for a student who is not enrolled in the class.');
      }
      if (action.points !== null &&
          (!Number.isFinite(action.points) || action.points < 0 || action.points > assessment.maxPoints)) {
        throw new Error('Score is outside the assessment range.');
      }
      const key = scoreKey(action.assessmentId, action.studentId);
      const prev = state.scores[key];
      if (!action.serverState && prev && prev.points === action.points && prev.comment === action.comment) return state;
      if (!action.serverState && !prev && action.points === null && action.comment === '') return state;
      const t = now();
      // ADR-005: auto-release classes release an assessment as soon as scores are saved.
      const releasedAt = action.serverState
        ? action.serverState.releasedAt
        : assessment.releasedAt ?? (cls?.autoRelease ? t : null);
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
            updatedAt: action.serverState?.updatedAt ?? t,
            // ADR-006: changes after release are marked "Updated" for the student.
            updatedAfterReleaseAt: action.serverState
              ? action.serverState.updatedAfterReleaseAt
              : assessment.releasedAt && prev ? t : (prev?.updatedAfterReleaseAt ?? null),
          },
        },
      };
    }
    case 'release':
      return {
        ...state,
        assessments: state.assessments.map((a) =>
          a.id === action.assessmentId && (action.releasedAt !== undefined || !a.releasedAt)
            ? { ...a, releasedAt: action.releasedAt ?? now() }
            : a,
        ),
      };
    case 'setAutoRelease':
      return {
        ...state,
        classes: state.classes.map((c) => (c.id === action.classId ? { ...c, autoRelease: action.value } : c)),
      };
    case 'setGradingScheme': {
      const cls = state.classes.find((c) => c.id === action.classId);
      if (!cls) return state;
      const errors = validateScheme(action.override);
      if (errors.length > 0) throw new Error(errors.join(' '));
      if (action.override.id !== action.schemeId) {
        throw new Error('The grading scheme override does not match the selected template.');
      }
      return {
        ...state,
        classes: state.classes.map((c) =>
          c.id === action.classId
            ? { ...c, schemeId: action.schemeId, schemeOverride: action.override }
            : c,
        ),
      };
    }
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
      const updated = new Map<string, Student>();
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
        } else {
          existing = { ...existing, firstName: student.firstName, middleName: student.middleName, lastName: student.lastName };
          byEmail.set(email, existing);
          updated.set(existing.id, existing);
        }
        studentIds.add(existing.id);
      }
      return {
        ...state,
        students: [
          ...state.students.map((student) => updated.get(student.id) ?? student),
          ...created,
        ],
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

export function createTeacherLoadingState(): DemoState {
  return {
    version: 3,
    role: 'teacher',
    activeTeacherId: 'loading-teacher',
    viewAsStudentId: 'loading-student',
    students: [],
    classes: [],
    assessments: [],
    teachers: [{ id: 'loading-teacher', name: 'Teacher' }],
    scores: {},
    seen: {},
    attendance: {},
    behaviorReferrals: [],
  };
}

const StoreContext = createContext<{
  state: DemoState;
  dispatch: (a: Action) => void;
  productionMode: boolean;
  productionSession: AuthSession | null;
  reloadProduction: () => Promise<boolean>;
  storageError: boolean;
  databaseStatus: 'off' | 'loading' | 'choose' | 'saved' | 'admin' | 'principal' | 'error';
  databaseError: string;
  databaseWorkspaces: ProductionWorkspace[];
  databaseWorkspaceId: string;
  schoolAdmin: boolean;
  principal: boolean;
  chooseDatabaseWorkspace: (workspaceId: string) => void;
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
  const [state, dispatch] = useReducer(
    reducer,
    initialState,
    (provided) => provided ?? (loadAuthSession() ? createTeacherLoadingState() : load()),
  );
  const [storageError, setStorageError] = useState(false);
  const [session, setSession] = useState<AuthSession | null>(loadAuthSession);
  const [workspaceId, setWorkspaceId] = useState('');
  const [workspaces, setWorkspaces] = useState<ProductionWorkspace[]>([]);
  const [databaseStatus, setDatabaseStatus] = useState<
    'off' | 'loading' | 'choose' | 'saved' | 'admin' | 'principal' | 'error'
  >(
    session ? 'loading' : 'off',
  );
  const [databaseError, setDatabaseError] = useState('');
  const [schoolAdmin, setSchoolAdmin] = useState(false);
  const [principal, setPrincipal] = useState(false);
  const connectionRevision = useRef(0);
  const usingProductionData = useRef(Boolean(session));

  useEffect(() => {
    if (!session && !usingProductionData.current) setStorageError(!persistDemoState(state));
  }, [session, state]);

  useEffect(() => {
    const syncSession = () => {
      const nextSession = loadAuthSession();
      setSession(nextSession);
      if (nextSession) {
        usingProductionData.current = true;
        dispatch({ type: 'hydrate', state: createTeacherLoadingState() });
      }
    };
    window.addEventListener(AUTH_SESSION_CHANGE_EVENT, syncSession);
    return () => window.removeEventListener(AUTH_SESSION_CHANGE_EVENT, syncSession);
  }, []);

  useEffect(() => {
    let cancelled = false;
    connectionRevision.current += 1;
    setWorkspaceId('');
    setWorkspaces([]);
    setDatabaseError('');
    if (!session) {
      setSchoolAdmin(false);
      setPrincipal(false);
      setDatabaseStatus('off');
      if (usingProductionData.current) {
        usingProductionData.current = false;
        dispatch({ type: 'hydrate', state: load() });
      }
      return;
    }

    usingProductionData.current = true;
    setSchoolAdmin(false);
    setPrincipal(false);
    dispatch({ type: 'hydrate', state: createTeacherLoadingState() });
    setDatabaseStatus('loading');
    void (async () => {
      try {
        const profile = await loadProductionProfile(session);
        if (cancelled) return;
        setSchoolAdmin(profile.isSchoolAdmin);
        setPrincipal(Boolean(profile.isPrincipal));
        if (profile.isStudent) {
          const studentData = await loadProductionStudentData(session);
          if (cancelled) return;
          usingProductionData.current = true;
          dispatch({ type: 'hydrate', state: studentWorkspaceToState(studentData) });
          setDatabaseStatus('saved');
          return;
        }
        // Sign-up gives every account a teacher workspace, so check the role first.
        if (profile.isPrincipal) {
          setDatabaseStatus('principal');
          return;
        }
        const workspaces = await loadProductionWorkspaces(session);
        if (cancelled) return;
        if (workspaces.length === 0) {
          if (profile.isSchoolAdmin) {
            setDatabaseStatus('admin');
            return;
          }
          throw new Error('No database workspace is available for this account.');
        }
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

  const loadWorkspace = async (requestedSession: AuthSession, requestedWorkspaceId: string) => {
    connectionRevision.current += 1;
    const connection = connectionRevision.current;
    setDatabaseError('');
    setDatabaseStatus('loading');
    try {
      const nextWorkspace = await loadTeacherWorkspace(requestedSession, requestedWorkspaceId);
      if (connection !== connectionRevision.current) return;
      usingProductionData.current = true;
      dispatch({ type: 'hydrate', state: teacherWorkspaceToState(nextWorkspace) });
      setDatabaseStatus('saved');
    } catch (caught) {
      if (connection !== connectionRevision.current) throw caught;
      setDatabaseError(errorMessage(caught));
      setDatabaseStatus('error');
      throw caught;
    }
  };

  useEffect(() => {
    if (session && workspaceId) void loadWorkspace(session, workspaceId).catch(() => undefined);
  }, [session, workspaceId]);

  const chooseDatabaseWorkspace = (nextWorkspaceId: string) => {
    if (!workspaces.some((workspace) => workspace.id === nextWorkspaceId)) return;
    setWorkspaceId(nextWorkspaceId);
  };

  const reloadProduction = async () => {
    if (!session || !workspaceId) {
      throw new Error('The production workspace is not ready yet.');
    }
    try {
      await loadWorkspace(session, workspaceId);
      return true;
    } catch {
      return false;
    }
  };

  return (
    <StoreContext.Provider
      value={{
        state,
        dispatch,
        productionMode: Boolean(session),
        productionSession: session,
        reloadProduction,
        storageError,
        databaseStatus,
        databaseError,
        databaseWorkspaces: workspaces,
        databaseWorkspaceId: workspaceId,
        schoolAdmin,
        principal,
        chooseDatabaseWorkspace,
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
