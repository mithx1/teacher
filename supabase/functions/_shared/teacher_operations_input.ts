export interface SyntheticStudentInput {
  firstName: string;
  lastName: string;
  email: string;
}

export type TeacherOperationInput =
  | {
    action: 'createClass';
    operationId: string;
    workspaceId: string;
    subject: string;
    section: string;
    schoolYear: string;
    schemeId: string;
    autoRelease?: boolean;
  }
  | {
    action: 'addStudents';
    classId: string;
    students: SyntheticStudentInput[];
  }
  | {
    action: 'createAssessment';
    operationId: string;
    classId: string;
    periodId: string;
    title: string;
    categoryId: 'ww' | 'pt' | 'qa';
    maxPoints: number;
  }
  | {
    action: 'releaseAssessment';
    assessmentId: string;
  }
  | {
    action: 'setAutoRelease';
    classId: string;
    autoRelease: boolean;
  };

export const isUuid = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

const isText = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= max;

const isStudent = (value: unknown): value is SyntheticStudentInput => {
  if (!value || typeof value !== 'object') return false;
  const student = value as Partial<SyntheticStudentInput>;
  return (
    isText(student.firstName, 80) &&
    isText(student.lastName, 80) &&
    typeof student.email === 'string' &&
    student.email.length <= 254 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(student.email)
  );
};

export const isTeacherOperationInput = (value: unknown): value is TeacherOperationInput => {
  if (!value || typeof value !== 'object') return false;
  const input = value as Record<string, unknown>;
  switch (input.action) {
    case 'createClass':
      return (
        isUuid(input.operationId) &&
        isUuid(input.workspaceId) &&
        isText(input.subject, 160) &&
        isText(input.section, 160) &&
        typeof input.schoolYear === 'string' &&
        /^20\d{2}\s*[–-]\s*20\d{2}$/.test(input.schoolYear) &&
        typeof input.schemeId === 'string' &&
        [
          'deped-jhs-math-sci',
          'deped-jhs-lang',
          'deped-jhs-mapeh-tle',
        ].includes(input.schemeId) &&
        (input.autoRelease === undefined || typeof input.autoRelease === 'boolean')
      );
    case 'addStudents':
      return (
        isUuid(input.classId) &&
        Array.isArray(input.students) &&
        input.students.length > 0 &&
        input.students.length <= 100 &&
        input.students.every(isStudent)
      );
    case 'createAssessment':
      return (
        isUuid(input.operationId) &&
        isUuid(input.classId) &&
        isUuid(input.periodId) &&
        isText(input.title, 200) &&
        ['ww', 'pt', 'qa'].includes(input.categoryId as string) &&
        typeof input.maxPoints === 'number' &&
        Number.isFinite(input.maxPoints) &&
        input.maxPoints > 0 &&
        input.maxPoints <= 1000000
      );
    case 'releaseAssessment':
      return isUuid(input.assessmentId);
    case 'setAutoRelease':
      return isUuid(input.classId) && typeof input.autoRelease === 'boolean';
    default:
      return false;
  }
};
