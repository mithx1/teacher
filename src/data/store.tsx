// In-browser store for the prototype: React context + reducer, persisted to localStorage.
// In the MVP this is replaced by a server API that enforces the same rules.
import { createContext, useContext, useEffect, useReducer, useState, type ReactNode } from 'react';
import { createDemoState } from './demoData';
import type { Assessment, BehaviorReferral, BehaviorReferralStage, DemoState, Role, Student } from './types';
import { attendanceKey, scoreKey } from './types';
import { TEMPLATES } from '../grading/templates';
import type { AttendanceStatus } from './types';

const STORAGE_KEY = 'gradebook-demo-v3';

export type Action =
  | { type: 'setRole'; role: Role }
  | { type: 'setActiveTeacher'; teacherId: string }
  | { type: 'viewAsStudent'; studentId: string }
  | { type: 'setScore'; assessmentId: string; studentId: string; points: number | null; comment: string }
  | { type: 'release'; assessmentId: string }
  | { type: 'setAutoRelease'; classId: string; value: boolean }
  | { type: 'addAssessment'; assessment: Omit<Assessment, 'id' | 'createdAt' | 'releasedAt'> }
  | { type: 'addStudents'; classId: string; students: Omit<Student, 'id' | 'status'>[] }
  | { type: 'markSeen'; studentId: string; assessmentIds: string[] }
  | { type: 'setAttendance'; date: string; classId: string; studentId: string; status: AttendanceStatus }
  | { type: 'setAllAttendance'; date: string; classId: string; studentIds: string[]; status: AttendanceStatus }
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
    case 'setScore': {
      const assessment = state.assessments.find((a) => a.id === action.assessmentId);
      if (!assessment) return state;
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
        attendance[attendanceKey(action.date, action.classId, studentId)] = {
          date: action.date,
          classId: action.classId,
          studentId,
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

export function isValidDemoState(value: unknown): value is DemoState {
  if (!value || typeof value !== 'object') return false;
  const state = value as Partial<DemoState>;
  if (
    state.version !== 3 ||
    !['teacher', 'student', 'principal'].includes(state.role as string) ||
    typeof state.activeTeacherId !== 'string' ||
    typeof state.viewAsStudentId !== 'string'
  ) return false;
  if (
    !Array.isArray(state.students) ||
    !Array.isArray(state.classes) ||
    !Array.isArray(state.assessments) ||
    !Array.isArray(state.teachers) ||
    !Array.isArray(state.behaviorReferrals) ||
    !state.scores || typeof state.scores !== 'object' ||
    !state.seen || typeof state.seen !== 'object' ||
    !state.attendance || typeof state.attendance !== 'object'
  ) return false;
  return (
    state.students.every((student) =>
      typeof student?.id === 'string' &&
      typeof student?.firstName === 'string' &&
      typeof student?.lastName === 'string' &&
      typeof student?.email === 'string' &&
      (student?.status === 'active' || student?.status === 'invited')
    ) &&
    state.classes.every((cls) =>
      typeof cls?.id === 'string' &&
      typeof cls?.subject === 'string' &&
      typeof cls?.section === 'string' &&
      typeof cls?.schoolYear === 'string' &&
      typeof cls?.schemeId === 'string' &&
      TEMPLATES.some((template) => template.id === cls.schemeId) &&
      typeof cls?.autoRelease === 'boolean' &&
      typeof cls?.teacherId === 'string' &&
      typeof cls?.room === 'string' &&
      cls.studentIds.every((id: unknown) => typeof id === 'string') &&
      cls.periods.every((period) =>
        typeof period?.id === 'string' &&
        typeof period?.name === 'string'
      ) &&
      cls.schedules.every((schedule) =>
        typeof schedule?.weekday === 'number' &&
        typeof schedule?.startTime === 'string' &&
        typeof schedule?.endTime === 'string'
      )
    ) &&
    state.assessments.every((assessment) =>
      typeof assessment?.id === 'string' &&
      typeof assessment?.classId === 'string' &&
      typeof assessment?.periodId === 'string' &&
      typeof assessment?.title === 'string' &&
      typeof assessment?.categoryId === 'string' &&
      typeof assessment?.maxPoints === 'number' &&
      typeof assessment?.createdAt === 'string' &&
      (typeof assessment?.releasedAt === 'string' || assessment?.releasedAt === null)
    ) &&
    state.teachers.every((teacher) =>
      typeof teacher?.id === 'string' &&
      typeof teacher?.name === 'string'
    ) &&
    state.behaviorReferrals.every((referral) =>
      typeof referral?.id === 'string' &&
      Array.isArray(referral?.events)
    )
  );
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

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, undefined, load);
  const [storageError, setStorageError] = useState(false);
  useEffect(() => {
    setStorageError(!persistDemoState(state));
  }, [state]);
  return (
    <StoreContext.Provider value={{ state, dispatch, storageError }}>
      {children}
    </StoreContext.Provider>
  );
}

export function useStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used inside StoreProvider');
  return ctx;
}
