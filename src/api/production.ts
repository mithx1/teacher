import { refreshAuthSession, type AuthSession } from './auth';
import type { DemoState } from '../data/types';
import { scoreKey } from '../data/types';

export interface ProductionProfile {
  id: string;
  displayName: string;
  email: string;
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
  teacher: ProductionProfile;
  classes: Array<{
    id: string;
    subject: string;
    section: string;
    schoolYear: string;
    schemeId: string;
    autoRelease: boolean;
    periods: Array<{ id: string; name: string }>;
    students: Array<{
      id: string;
      firstName: string;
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

async function request<T>(
  session: AuthSession,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const refreshed = await refreshAuthSession(session);
  const response = await fetch(endpoint(path), {
    ...init,
    headers: {
      authorization: `Bearer ${refreshed.accessToken}`,
      ...init.headers,
    },
  });
  if (!response.ok) {
    const error = await response.json().catch(() => null) as { error?: string } | null;
    if (error?.error === 'account_invite_required') {
      throw new Error('This email already belongs to a roster entry. Student account linking is not enabled in the teacher pilot.');
    }
    if (error?.error === 'operation_target_mismatch') {
      throw new Error('This request was already used for a different workspace, class, or period. Refresh the page and check for the earlier change before trying again.');
    }
    throw new Error(error?.error ?? `Request failed with status ${response.status}.`);
  }
  return response.json() as Promise<T>;
}

export const loadProductionProfile = (session: AuthSession) =>
  request<ProductionProfile>(session, 'me');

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

export const addProductionStudents = (
  session: AuthSession,
  classId: string,
  students: Array<{ firstName: string; lastName: string; email: string }>,
) => productionTeacherAction<{
  students: TeacherWorkspace['classes'][number]['students'];
}>(session, 'addStudents', { classId, students });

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

const productionTeacherAction = <T>(
  session: AuthSession,
  action: string,
  input: Record<string, unknown>,
) => request<T>(session, 'teacher-operations', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ action, ...input }),
});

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
