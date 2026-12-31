import { refreshAuthSession, type AuthSession } from './auth';
import { fetchWithTimeout } from './http';
import type { NewPilotReferral, PilotReferral, ReferralAction } from './referrals';
import type { DemoState } from '../data/types';
import { scoreKey } from '../data/types';
import type { GradingScheme } from '../grading/types';

export interface ProductionProfile {
  id: string;
  displayName: string;
  email: string;
  isSchoolAdmin: boolean;
  isPrincipal: boolean;
  isStudent: boolean;
}

export interface ProductionStudentWorkspace {
  student: {
    id: string;
    displayName: string;
    email: string;
    firstName: string | null;
    middleName: string | null;
    lastName: string | null;
  };
  classes: Array<{
    id: string;
    subject: string;
    section: string;
    schoolYear: string;
    schemeId: string;
    schemeOverride?: GradingScheme;
    periods: Array<{ id: string; name: string }>;
    assessments: Array<{
      id: string;
      periodId: string;
      title: string;
      categoryId: string;
      maxPoints: number;
      createdAt: string;
      releasedAt: string | null;
      seenAt?: string | null;
      score: {
        points: number | null;
        comment: string;
        updatedAt: string;
        updatedAfterReleaseAt: string | null;
      } | null;
    }>;
  }>;
}

export interface ProductionAssessment {
  id: string;
  title: string;
  maxPoints: number;
  releasedAt: string | null;
}

export interface ProductionWorkspace {
  id: string;
  name: string;
}

export interface TeacherWorkspace {
  workspaceId: string;
  name: string;
  teacher: Omit<ProductionProfile, 'isSchoolAdmin' | 'isPrincipal' | 'isStudent'>;
  classes: Array<{
    id: string;
    subject: string;
    section: string;
    schoolYear: string;
    schemeId: string;
    schemeOverride?: GradingScheme;
    autoRelease: boolean;
    periods: Array<{ id: string; name: string }>;
    students: Array<{
      id: string;
      firstName: string;
      middleName?: string;
      lastName: string;
      email: string;
      status: 'active' | 'invited';
    }>;
    assessments: Array<ProductionAssessment & {
      periodId: string;
      categoryId: string;
      createdAt: string;
      scores: Array<{
        studentId: string;
        points: number | null;
        comment: string;
        updatedAt: string;
        updatedAfterReleaseAt: string | null;
      }>;
    }>;
  }>;
}

export interface SavedScore {
  assessmentId: string;
  studentUserId: string;
  points: number | null;
  comment: string;
  updatedAfterReleaseAt: string | null;
  updatedAt: string;
  releasedAt: string | null;
}

const endpoint = (name: string) => {
  const url = import.meta.env.VITE_SUPABASE_URL?.replace(/\/$/, '');
  if (!url) throw new Error('Production connection is not configured.');
  return `${url}/functions/v1/${name}`;
};

const referralErrors: Record<string, string> = {
  invalid_referral: 'Check the report details. Enter a location and a time that is not in the future.',
  referral_note_required: 'Write a note before saving this step.',
  principal_forbidden: 'You do not have principal permission for this action.',
  referral_action_forbidden: 'You do not have permission for this step.',
  referral_not_found_or_forbidden: 'This case is not available to your account.',
  student_not_enrolled: 'This student is no longer active in the class. Refresh the page and check the roster.',
  principal_not_configured: 'Your school has no principal account yet, so nobody would receive this report. Nothing was submitted. Contact the principal directly.',
  referral_changed: 'This case changed since you opened it. Check the latest details, then try again.',
  referral_visit_open: 'Mark the student as returned, or cancel the visit, before closing this case.',
  referral_request_failed: 'Referrals could not be loaded. Try again in a moment.',
};

const inFlightReads = new Map<string, Promise<unknown>>();
export const unknownWriteOutcome =
  'The change may still be processing or may already have been saved. Wait, then refresh and check before trying again.';

export async function request<T>(
  session: AuthSession,
  path: string,
  init: RequestInit = {},
  readOnly = false,
  timeoutMs?: number,
): Promise<T> {
  const refreshed = await refreshAuthSession(session);
  const isWrite = !readOnly && (init.method ?? 'GET').toUpperCase() !== 'GET';
  const perform = async () => {
    const url = endpoint(path);
    let response: Response;
    try {
      response = await fetchWithTimeout(url, {
        ...init,
        headers: {
          authorization: `Bearer ${refreshed.accessToken}`,
          ...init.headers,
        },
      }, timeoutMs);
    } catch (error) {
      if (isWrite) throw new Error(unknownWriteOutcome, { cause: error });
      throw error;
    }
    if (!response.ok) {
      if (response.status === 429) {
        const retryAfter = response.headers.get('retry-after');
        const suffix = retryAfter ? ` Try again in ${retryAfter} seconds.` : ' Try again in a moment.';
        throw new Error(`Supabase is temporarily limiting requests.${suffix}`);
      }
      if (isWrite && (response.status === 408 || response.status >= 500)) {
        throw new Error(unknownWriteOutcome);
      }
      const error = await response.json().catch(() => null) as { error?: string } | null;
      if (error?.error === 'account_invite_required') {
        throw new Error('This email already belongs to a roster entry. Student account linking is not enabled in the teacher pilot.');
      }
      if (error?.error === 'operation_target_mismatch') {
        throw new Error('This request was already used with different details. Refresh the page and check for the earlier change before trying again.');
      }
      if (error?.error === 'attendance_locked') {
        throw new Error('This schedule or room cannot be changed after attendance has been recorded.');
      }
      if (error?.error === 'attendance_room_required') {
        throw new Error('Set a room before recording attendance.');
      }
      if (error?.error === 'attendance_date_outside_term') {
        throw new Error('Attendance can only be recorded during the class term.');
      }
      if (error?.error === 'attendance_date_not_today') {
        throw new Error('Teachers can only change attendance for today. Email the school admin for changes to other dates.');
      }
      if (error?.error === 'school_admin_forbidden' || error?.error === 'school_admin_action_forbidden') {
        throw new Error('You do not have school admin permission for this action.');
      }
      if (error?.error === 'excused_requires_school_admin') {
        throw new Error('Only the school admin can mark Excused attendance.');
      }
      if (error?.error === 'attendance_schedule_missing') {
        throw new Error('This period was removed. Refresh the page before editing the schedule.');
      }
      if (error?.error === 'attendance_schedule_duplicate') {
        throw new Error('A period already starts at that time on this day.');
      }
      if (error?.error === 'student_email_not_available') {
        throw new Error('One of these emails is already in use. Remove that row; if the student is already in your school, select the existing student instead.');
      }
      if (error?.error === 'invalid_student_input') {
        throw new Error('A roster row has a missing or too-long name, or an invalid email. Check the rows and try again.');
      }
      if (error?.error === 'invalid_student_profile') {
        throw new Error('Check the name, birthday, address and contact details.');
      }
      if (error?.error === 'invalid_medical_document') {
        throw new Error('Attach a valid PDF, JPEG or PNG document no larger than 5 MB.');
      }
      if (error?.error === 'medical_document_required') {
        throw new Error('A medical condition must keep at least one document.');
      }
      if (error?.error === 'invalid_medical_record') {
        throw new Error('Enter a medical condition or allergy.');
      }
      if (error?.error === 'score_save_rejected') {
        throw new Error('The score was not saved. Check that it is within range and the student is still enrolled.');
      }
      if (error?.error && Object.hasOwn(referralErrors, error.error)) {
        throw new Error(referralErrors[error.error]);
      }
      if (error?.error === 'teacher_operation_rejected') {
        throw new Error('The change was not accepted. Check the details and try again.');
      }
      throw new Error(error?.error ?? `Request failed with status ${response.status}.`);
    }
    try {
      return await response.json() as T;
    } catch (error) {
      if (isWrite) throw new Error(unknownWriteOutcome, { cause: error });
      throw error;
    }
  };

  if (isWrite || readOnly || path.startsWith('teacher-operations?')) return perform();

  const requestKey = `${refreshed.accessToken}:${path}`;
  const existing = inFlightReads.get(requestKey);
  if (existing) return existing as Promise<T>;
  const pending = perform().finally(() => {
    if (inFlightReads.get(requestKey) === pending) inFlightReads.delete(requestKey);
  });
  inFlightReads.set(requestKey, pending);
  return pending;
}

export const loadProductionProfile = (session: AuthSession) =>
  request<ProductionProfile>(session, 'me');

export const loadProductionStudentData = (session: AuthSession) =>
  request<ProductionStudentWorkspace>(session, 'student-data', {}, true);

export const markProductionStudentReadState = (
  session: AuthSession,
  assessmentIds: string[],
) =>
  request<Array<{ assessmentId: string; seenAt: string }>>(
    session,
    'student-read-state',
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ assessmentIds }),
    },
  );

export const loadProductionWorkspaces = (session: AuthSession) =>
  request<ProductionWorkspace[]>(session, 'workspaces');

export const saveProductionScore = (
  session: AuthSession,
  input: {
    assessmentId: string;
    studentUserId: string;
    points: number | null;
    comment: string;
    note: string;
  },
) =>
  request<SavedScore>(session, 'save-score', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });

export const loadTeacherWorkspace = (session: AuthSession, workspaceId: string) =>
  request<TeacherWorkspace>(
    session,
    `teacher-operations?workspaceId=${encodeURIComponent(workspaceId)}`,
  );

export const createProductionClass = (
  session: AuthSession,
  input: {
    operationId: string;
    workspaceId: string;
    subject: string;
    section: string;
    schoolYear: string;
    schemeId: string;
    autoRelease?: boolean;
  },
) => productionTeacherAction<{ workspaceId: string; classId: string }>(
  session,
  'createClass',
  input,
);

export const createProductionAssessment = (
  session: AuthSession,
  input: {
    operationId: string;
    classId: string;
    periodId: string;
    title: string;
    categoryId: string;
    maxPoints: number;
  },
) => productionTeacherAction<TeacherWorkspace['classes'][number]['assessments'][number]>(
  session,
  'createAssessment',
  input,
);

export const releaseProductionAssessment = (session: AuthSession, assessmentId: string) =>
  productionTeacherAction<{ id: string; releasedAt: string }>(
    session,
    'releaseAssessment',
    { assessmentId },
  );

export const setProductionAutoRelease = (
  session: AuthSession,
  classId: string,
  autoRelease: boolean,
) => productionTeacherAction<{ id: string; autoRelease: boolean }>(
  session,
  'setAutoRelease',
  { classId, autoRelease },
);

export const setProductionGradingScheme = (
  session: AuthSession,
  classId: string,
  scheme: {
    schemeId: string;
    scheme: GradingScheme;
  },
) => productionTeacherAction<{ id: string; schemeId: string }>(
  session,
  'setGradingScheme',
  { classId, ...scheme },
);

const productionTeacherAction = <T>(
  session: AuthSession,
  action: string,
  input: Record<string, unknown>,
) => request<T>(session, 'teacher-operations', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ action, ...input }),
});

export interface PilotAttendance {
  room: string;
  roomLocked: boolean;
  termStart: string;
  termEnd: string;
  schedules: Array<{
    id: string;
    weekday: number;
    startTime: string;
    endTime: string;
    locked: boolean;
  }>;
  records: Array<{
    scheduleId: string;
    studentId: string;
    status: PilotAttendanceStatus | null;
    updatedByUserId: string;
    updatedAt: string;
  }>;
  students: Array<{
    id: string;
    firstName: string;
    lastName: string;
  }>;
}

export type PilotAttendanceStatus = 'present' | 'tardy' | 'absent' | 'excused';

export interface SchoolAttendanceClass {
  id: string;
  subject: string;
  section: string;
  schoolYear: string;
  termStart: string;
  termEnd: string;
  teacherName: string;
}

export const loadPilotAttendance = (session: AuthSession, classId: string, date: string) =>
  request<PilotAttendance>(session, 'teacher-operations', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'loadAttendance', classId, date }),
  }, true);

export const loadSchoolAttendanceClasses = (session: AuthSession) =>
  productionTeacherAction<SchoolAttendanceClass[]>(
    session,
    'listSchoolAttendanceClasses',
    {},
  );

export const setPilotRoom = (session: AuthSession, classId: string, room: string) =>
  productionTeacherAction<object>(session, 'setAttendanceRoom', { classId, room });

export const savePilotSchedule = (
  session: AuthSession,
  classId: string,
  schedule: { scheduleId: string; editing: boolean; weekday: number; startTime: string; endTime: string },
) => productionTeacherAction<object>(session, 'saveAttendanceSchedule', { classId, ...schedule });

export const deletePilotSchedule = (session: AuthSession, classId: string, scheduleId: string) =>
  productionTeacherAction<object>(session, 'deleteAttendanceSchedule', { classId, scheduleId });

export const markPilotAttendance = (
  session: AuthSession,
  input: { classId: string; scheduleId: string; date: string; studentId: string; status: PilotAttendanceStatus },
) => productionTeacherAction<object>(session, 'markAttendance', input);

export const markPilotUnmarkedPresent = (
  session: AuthSession,
  input: { classId: string; scheduleId: string; date: string },
) => productionTeacherAction<{ count: number }>(session, 'markUnmarkedPresent', input);

export const clearPilotAttendance = (
  session: AuthSession,
  input: { classId: string; scheduleId: string; date: string; studentId: string },
) => productionTeacherAction<object>(session, 'clearAttendance', input);

export const loadPilotReferrals = (session: AuthSession, view: 'teacher' | 'principal') =>
  request<PilotReferral[]>(session, `behavior-referrals?view=${view}`, {}, true);

export const loadStudentOfficeNotice = (session: AuthSession) =>
  request<{ goToOffice: boolean }>(session, 'behavior-referrals?view=student', {}, true);

const writePilotReferral = (session: AuthSession, body: Record<string, unknown>) =>
  request<PilotReferral>(session, 'behavior-referrals', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

export const submitPilotReferral = (session: AuthSession, input: NewPilotReferral) =>
  writePilotReferral(session, { operation: 'submit', ...input });

export const actOnPilotReferral = (
  session: AuthSession,
  input: {
    referralId: string;
    eventId: string;
    action: ReferralAction;
    note: string;
    /** Latest entry on screen, so a case is not closed over information nobody read. */
    lastEventId?: string;
  },
) => writePilotReferral(session, { operation: 'act', ...input });

export function teacherWorkspaceToState(workspace: TeacherWorkspace): DemoState {
  const students = new Map<string, DemoState['students'][number]>();
  const classes: DemoState['classes'] = [];
  const assessments: DemoState['assessments'] = [];
  const scores: DemoState['scores'] = {};

  for (const cls of workspace.classes) {
    for (const student of cls.students) {
      students.set(student.id, {
        id: student.id,
        firstName: student.firstName,
        middleName: student.middleName,
        lastName: student.lastName,
        email: student.email,
        status: student.status,
      });
    }
    classes.push({
      id: cls.id,
      subject: cls.subject,
      section: cls.section,
      schoolYear: cls.schoolYear,
      schemeId: cls.schemeId,
      schemeOverride: cls.schemeOverride,
      periods: cls.periods,
      autoRelease: cls.autoRelease,
      studentIds: cls.students.map((student) => student.id),
      teacherId: workspace.teacher.id,
      room: '',
      schedules: [],
    });
    for (const assessment of cls.assessments) {
      assessments.push({
        id: assessment.id,
        classId: cls.id,
        periodId: assessment.periodId,
        title: assessment.title,
        categoryId: assessment.categoryId,
        maxPoints: assessment.maxPoints,
        createdAt: assessment.createdAt,
        releasedAt: assessment.releasedAt,
      });
      for (const score of assessment.scores) {
        scores[scoreKey(assessment.id, score.studentId)] = {
          assessmentId: assessment.id,
          studentId: score.studentId,
          points: score.points,
          comment: score.comment,
          updatedAt: score.updatedAt,
          updatedAfterReleaseAt: score.updatedAfterReleaseAt,
        };
      }
    }
  }

  return {
    version: 3,
    role: 'teacher',
    activeTeacherId: workspace.teacher.id,
    viewAsStudentId: students.keys().next().value ?? '',
    students: [...students.values()],
    classes,
    assessments,
    teachers: [{ id: workspace.teacher.id, name: workspace.teacher.displayName }],
    scores,
    seen: {},
    attendance: {},
    behaviorReferrals: [],
  };
}
export function studentWorkspaceToState(workspace: ProductionStudentWorkspace): DemoState {
  const student = workspace.student;
  const firstName = student.firstName ?? student.displayName.split(/\s+/)[0] ?? '';
  const lastName = student.lastName ?? student.displayName.split(/\s+/).slice(1).join(' ');
  const students: DemoState['students'] = [{
    id: student.id,
    firstName,
    middleName: student.middleName ?? undefined,
    lastName,
    email: student.email,
    status: 'active',
  }];
  const classes: DemoState['classes'] = [];
  const assessments: DemoState['assessments'] = [];
  const scores: DemoState['scores'] = {};
  const seen: Record<string, Record<string, string>> = { [student.id]: {} };

  for (const cls of workspace.classes) {
    classes.push({
      id: cls.id,
      subject: cls.subject,
      section: cls.section,
      schoolYear: cls.schoolYear,
      schemeId: cls.schemeId,
      schemeOverride: cls.schemeOverride,
      periods: cls.periods,
      autoRelease: false,
      studentIds: [student.id],
      teacherId: '',
      room: '',
      schedules: [],
    });
    for (const assessment of cls.assessments) {
      if (!assessment.releasedAt) continue;
      assessments.push({
        id: assessment.id,
        classId: cls.id,
        periodId: assessment.periodId,
        title: assessment.title,
        categoryId: assessment.categoryId,
        maxPoints: assessment.maxPoints,
        createdAt: assessment.createdAt,
        releasedAt: assessment.releasedAt,
      });
      if (assessment.score) {
        scores[scoreKey(assessment.id, student.id)] = {
          assessmentId: assessment.id,
          studentId: student.id,
          points: assessment.score.points,
          comment: assessment.score.comment,
          updatedAt: assessment.score.updatedAt,
          updatedAfterReleaseAt: assessment.score.updatedAfterReleaseAt,
        };
      }
      if (assessment.seenAt) {
        seen[student.id][assessment.id] = assessment.seenAt;
      }
    }
  }

  return {
    version: 3,
    role: 'student',
    activeTeacherId: '',
    viewAsStudentId: student.id,
    students,
    classes,
    assessments,
    teachers: [],
    scores,
    seen,
    attendance: {},
    behaviorReferrals: [],
  };
}
