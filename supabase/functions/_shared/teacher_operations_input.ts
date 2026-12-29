export interface SyntheticStudentInput {
  firstName: string;
  middleName?: string;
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
  }
  | {
    action: 'setGradingScheme';
    classId: string;
    schemeId: string;
    scheme: Record<string, unknown>;
  }
  | {
    action: 'listSchoolAttendanceClasses';
  }
  | {
    action: 'loadAttendance';
    classId: string;
    date: string;
  }
  | {
    action: 'setAttendanceRoom';
    classId: string;
    room: string;
  }
  | {
    action: 'saveAttendanceSchedule';
    classId: string;
    scheduleId: string;
    editing: boolean;
    weekday: number;
    startTime: string;
    endTime: string;
  }
  | {
    action: 'deleteAttendanceSchedule';
    classId: string;
    scheduleId: string;
  }
  | {
    action: 'markAttendance';
    classId: string;
    scheduleId: string;
    date: string;
    studentId: string;
    status: 'present' | 'tardy' | 'absent';
  }
  | {
    action: 'markUnmarkedPresent';
    classId: string;
    scheduleId: string;
    date: string;
  }
  | {
    action: 'clearAttendance';
    classId: string;
    scheduleId: string;
    date: string;
    studentId: string;
  };

export const isUuid = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

const isText = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= max;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const isGradingScheme = (value: unknown): value is Record<string, unknown> => {
  if (!isRecord(value) || !isText(value.id, 80) || !isText(value.name, 200)) return false;
  if (!Array.isArray(value.categories) || value.categories.length !== 3) return false;
  let total = 0;
  const ids = new Set<string>();
  for (const category of value.categories) {
    if (!isRecord(category) || !isText(category.id, 80) || !isText(category.name, 200)) return false;
    if (!['ww', 'pt', 'qa'].includes(category.id)) return false;
    if (typeof category.weight !== 'number' || !Number.isFinite(category.weight) ||
        category.weight <= 0 || category.weight > 100) return false;
    ids.add(category.id);
    total += category.weight;
  }
  if (ids.size !== value.categories.length || Math.abs(total - 100) > 0.000001) return false;
  if (!(
    typeof value.passingGrade === 'number' &&
    Number.isFinite(value.passingGrade) &&
    value.passingGrade >= 0 &&
    value.passingGrade <= 100 &&
    typeof value.initialGradeDecimals === 'number' &&
    Number.isInteger(value.initialGradeDecimals) &&
    value.initialGradeDecimals >= 0 &&
    value.initialGradeDecimals <= 4
  )) return false;
  if (value.descriptors !== undefined) {
    if (!Array.isArray(value.descriptors)) return false;
    const descriptorMins = new Set<number>();
    for (const descriptor of value.descriptors) {
      if (!isRecord(descriptor) ||
          typeof descriptor.min !== 'number' || !Number.isFinite(descriptor.min) ||
          descriptor.min < 0 || descriptor.min > 100 ||
          !isText(descriptor.label, 200)) return false;
      if (descriptorMins.has(descriptor.min)) return false;
      descriptorMins.add(descriptor.min);
    }
  }
  if (value.transmutation !== undefined) {
    if (!Array.isArray(value.transmutation)) return false;
    if (value.transmutation.length > 0) {
      const rows = value.transmutation as Array<Record<string, unknown>>;
      let previousMax = -0.01;
      for (const row of [...rows].sort((a, b) =>
        (a.min as number) - (b.min as number),
      )) {
        if (!isRecord(row) || typeof row.min !== 'number' || typeof row.max !== 'number' ||
            typeof row.grade !== 'number' || !Number.isFinite(row.min) ||
            !Number.isFinite(row.max) || !Number.isFinite(row.grade) ||
            row.min < 0 || row.max > 100 || row.min > row.max ||
            row.grade < 0 || row.grade > 100 ||
            row.min !== previousMax + 0.01) return false;
        previousMax = row.max;
      }
      const first = rows.sort((a, b) => (a.min as number) - (b.min as number))[0];
      if (first.min !== 0 || previousMax !== 100) return false;
    }
  }
  return true;
};

const isDate = (value: unknown): value is string => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};

const isTime = (value: unknown): value is string =>
  typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

const isStudent = (value: unknown): value is SyntheticStudentInput => {
  if (!value || typeof value !== 'object') return false;
  const student = value as Partial<SyntheticStudentInput>;
  return (
    isText(student.firstName, 80) &&
    (student.middleName === undefined ||
      (typeof student.middleName === 'string' && student.middleName.length <= 80)) &&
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
        // The database checks the scheme id; keep the list there only.
        isText(input.schemeId, 80) &&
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
    case 'setGradingScheme':
      return (
        isUuid(input.classId) &&
        isText(input.schemeId, 80) &&
        isGradingScheme(input.scheme) &&
        input.schemeId === (input.scheme as Record<string, unknown>).id
      );
    case 'loadAttendance':
      return isUuid(input.classId) && isDate(input.date);
    case 'listSchoolAttendanceClasses':
      return true;
    case 'setAttendanceRoom':
      return isUuid(input.classId) && isText(input.room, 120);
    case 'saveAttendanceSchedule':
      return isUuid(input.classId) && isUuid(input.scheduleId) &&
        typeof input.editing === 'boolean' &&
        Number.isInteger(input.weekday) && typeof input.weekday === 'number' &&
        input.weekday >= 0 && input.weekday <= 6 &&
        isTime(input.startTime) && isTime(input.endTime) && input.startTime < input.endTime;
    case 'deleteAttendanceSchedule':
      return isUuid(input.classId) && isUuid(input.scheduleId);
    case 'markAttendance':
      return isUuid(input.classId) && isUuid(input.scheduleId) && isDate(input.date) &&
        isUuid(input.studentId) && typeof input.status === 'string' &&
        ['present', 'tardy', 'absent', 'excused'].includes(input.status);
    case 'markUnmarkedPresent':
      return isUuid(input.classId) && isUuid(input.scheduleId) && isDate(input.date);
    case 'clearAttendance':
      return isUuid(input.classId) && isUuid(input.scheduleId) && isDate(input.date) &&
        isUuid(input.studentId);
    default:
      return false;
  }
};
