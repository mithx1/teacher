import { TEMPLATES } from '../grading/templates';
import { validateScheme } from '../grading/engine';
import type { DemoState } from './types';
import type { GradingScheme } from '../grading/types';

const roles = new Set(['teacher', 'student', 'principal']);
const attendanceStatuses = new Set(['present', 'tardy', 'absent']);
const schemeCategories: Record<string, string[]> = Object.fromEntries(
  TEMPLATES.map((scheme) => [scheme.id, scheme.categories.map((category) => category.id)]),
);
const referralStages = new Set([
  'reported',
  'principal_review',
  'action_in_progress',
  'resolved',
  'closed',
]);
const time = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === 'string';
const isId = (value: unknown): value is string => isText(value) && value.length > 0;
const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);
const isDate = (value: unknown): value is string =>
  isText(value) && !Number.isNaN(Date.parse(value));
const isCalendarDate = (value: unknown): value is string => {
  if (!isText(value) || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};
const isNullableDate = (value: unknown): value is string | null =>
  value === null || isDate(value);
const unique = (values: string[]) => new Set(values).size === values.length;

export function isValidDemoState(value: unknown): value is DemoState {
  if (!isRecord(value)) return false;
  if (
    value.version !== 3 ||
    !isText(value.role) ||
    !roles.has(value.role) ||
    !isId(value.activeTeacherId) ||
    !isId(value.viewAsStudentId) ||
    !Array.isArray(value.students) ||
    !Array.isArray(value.classes) ||
    !Array.isArray(value.assessments) ||
    !Array.isArray(value.teachers) ||
    !Array.isArray(value.behaviorReferrals) ||
    !isRecord(value.scores) ||
    !isRecord(value.seen) ||
    !isRecord(value.attendance)
  ) return false;

  const students = value.students;
  const teachers = value.teachers;
  const classes = value.classes;
  const assessments = value.assessments;
  if (
    !students.every((student) =>
      isRecord(student) &&
      isId(student.id) &&
      isText(student.firstName) &&
      (student.middleName === undefined || typeof student.middleName === 'string') &&
      isText(student.lastName) &&
      isText(student.email) &&
      (student.status === 'active' || student.status === 'invited')
    ) ||
    !teachers.every((teacher) =>
      isRecord(teacher) && isId(teacher.id) && isText(teacher.name)
    ) ||
    !unique(students.map((student) => student.id as string)) ||
    !unique(teachers.map((teacher) => teacher.id as string))
  ) return false;

  const studentIds = new Set(students.map((student) => student.id as string));
  const teacherIds = new Set(teachers.map((teacher) => teacher.id as string));
  if (!studentIds.has(value.viewAsStudentId) || !teacherIds.has(value.activeTeacherId)) return false;

  if (
    !classes.every((cls) => {
      if (
        !isRecord(cls) ||
        !isId(cls.id) ||
        !isText(cls.subject) ||
        !isText(cls.section) ||
        !isText(cls.schoolYear) ||
        !isText(cls.schemeId) ||
        !(cls.schemeId in schemeCategories) ||
        typeof cls.autoRelease !== 'boolean' ||
        !Array.isArray(cls.studentIds) ||
        !cls.studentIds.every((id) => studentIds.has(id as string)) ||
        !unique(cls.studentIds as string[]) ||
        !teacherIds.has(cls.teacherId as string) ||
        !isText(cls.room) ||
        !Array.isArray(cls.periods) ||
        cls.periods.length === 0 ||
        !cls.periods.every((period) =>
          isRecord(period) && isId(period.id) && isText(period.name)
        ) ||
        !unique(cls.periods.map((period) => (period as Record<string, unknown>).id as string)) ||
        !Array.isArray(cls.schedules) ||
        !cls.schedules.every((schedule) =>
          isRecord(schedule) &&
          Number.isInteger(schedule.weekday) &&
          (schedule.weekday as number) >= 0 &&
          (schedule.weekday as number) <= 6 &&
          isText(schedule.startTime) &&
          time.test(schedule.startTime) &&
          isText(schedule.endTime) &&
          time.test(schedule.endTime) &&
          schedule.endTime > schedule.startTime
        )
      ) return false;
      if (cls.schemeOverride !== undefined) {
        if (!isRecord(cls.schemeOverride)) return false;
        const override = cls.schemeOverride as unknown;
        if (
          isRecord(cls.schemeOverride) &&
          Array.isArray(cls.schemeOverride.categories) &&
          cls.schemeOverride.categories.every((category) =>
            isRecord(category) && isId(category.id) && isText(category.name) && isFiniteNumber(category.weight)
          ) &&
          cls.schemeOverride.id === cls.schemeId &&
          !validateScheme(override as GradingScheme).length
        ) {
          // The grading engine validates the effective scheme shape.
        } else {
          return false;
        }
      }
      const occurrenceIds = cls.schedules.map((schedule) =>
        `${(schedule as Record<string, unknown>).weekday}:${(schedule as Record<string, unknown>).startTime}`
      );
      return unique(occurrenceIds);
    }) ||
    !unique(classes.map((cls) => (cls as Record<string, unknown>).id as string))
  ) return false;

  const classById = new Map(classes.map((cls) => {
    const record = cls as Record<string, unknown>;
    return [record.id as string, record];
  }));
  if (
    !assessments.every((assessment) => {
      if (
        !isRecord(assessment) ||
        !isId(assessment.id) ||
        !isId(assessment.classId) ||
        !isId(assessment.periodId) ||
        !isId(assessment.title) ||
        !isId(assessment.categoryId) ||
        !isFiniteNumber(assessment.maxPoints) ||
        assessment.maxPoints <= 0 ||
        !isDate(assessment.createdAt) ||
        !isNullableDate(assessment.releasedAt)
      ) return false;
      const cls = classById.get(assessment.classId);
      if (!cls) return false;
      const periods = cls.periods as Array<Record<string, unknown>>;
      const override = cls.schemeOverride as Record<string, unknown> | undefined;
      const categoryIds = override && Array.isArray(override.categories)
        ? override.categories.map((category) =>
            isRecord(category) && isText(category.id) ? category.id : '')
        : schemeCategories[cls.schemeId as string];
      return periods.some((period) => period.id === assessment.periodId) &&
        categoryIds.includes(assessment.categoryId);
    }) ||
    !unique(assessments.map((assessment) => (assessment as Record<string, unknown>).id as string))
  ) return false;

  const assessmentById = new Map(assessments.map((assessment) => {
    const record = assessment as Record<string, unknown>;
    return [record.id as string, record];
  }));
  if (!Object.entries(value.scores).every(([key, score]) => {
    if (
      !isRecord(score) ||
      !assessmentById.has(score.assessmentId as string) ||
      !studentIds.has(score.studentId as string) ||
      key !== `${score.assessmentId}:${score.studentId}` ||
      !(score.points === null || isFiniteNumber(score.points)) ||
      !isText(score.comment) ||
      score.comment.length > 2000 ||
      !isDate(score.updatedAt) ||
      !isNullableDate(score.updatedAfterReleaseAt)
    ) return false;
    const assessment = assessmentById.get(score.assessmentId as string)!;
    const cls = classById.get(assessment.classId as string)!;
    if (!(cls.studentIds as string[]).includes(score.studentId as string)) return false;
    return score.points === null ||
      ((score.points as number) >= 0 && (score.points as number) <= (assessment.maxPoints as number));
  })) return false;

  if (!Object.entries(value.seen).every(([studentId, seen]) =>
    studentIds.has(studentId) &&
    isRecord(seen) &&
    Object.entries(seen).every(([assessmentId, at]) =>
      assessmentById.has(assessmentId) && isDate(at)
    )
  )) return false;

  if (!Object.entries(value.attendance).every(([key, record]) => {
    if (
      !isRecord(record) ||
      !isCalendarDate(record.date) ||
      !classById.has(record.classId as string) ||
      !studentIds.has(record.studentId as string) ||
      !isText(record.status) ||
      !attendanceStatuses.has(record.status) ||
      !teacherIds.has(record.markedByTeacherId as string) ||
      !isDate(record.updatedAt) ||
      !(record.occurrenceStartTime === undefined || isText(record.occurrenceStartTime))
    ) return false;
    const cls = classById.get(record.classId as string)!;
    const studentIsEnrolled = (cls.studentIds as string[]).includes(record.studentId as string);
    const weekday = new Date(`${record.date}T12:00:00`).getDay();
    const occurrence = record.occurrenceStartTime === undefined
      ? undefined
      : (cls.schedules as Array<Record<string, unknown>>).find(
        (schedule) =>
          schedule.startTime === record.occurrenceStartTime &&
          schedule.weekday === weekday,
      );
    if (!studentIsEnrolled || (record.occurrenceStartTime !== undefined && !occurrence)) return false;
    const suffix = record.occurrenceStartTime ? `:${record.occurrenceStartTime}` : '';
    return key === `${record.date}:${record.classId}:${record.studentId}${suffix}`;
  })) return false;

  return value.behaviorReferrals.every((referral) => {
    if (
      !isRecord(referral) ||
      !isId(referral.id) ||
      !studentIds.has(referral.studentId as string) ||
      !classById.has(referral.classId as string) ||
      !teacherIds.has(referral.reportingTeacherId as string) ||
      !isDate(referral.occurredAt) ||
      !isText(referral.category) ||
      !isText(referral.location) ||
      !isText(referral.description) ||
      !isText(referral.immediateAction) ||
      !isText(referral.stage) ||
      !referralStages.has(referral.stage) ||
      !isDate(referral.createdAt) ||
      !isDate(referral.updatedAt) ||
      !isNullableDate(referral.guardianContactedAt) ||
      !Array.isArray(referral.events) ||
      !referral.events.every((event) =>
        isRecord(event) &&
        isId(event.id) &&
        isDate(event.occurredAt) &&
        (event.actorRole === 'teacher' || event.actorRole === 'principal') &&
        isId(event.actorId) &&
        (event.fromStage === null ||
          isText(event.fromStage) && referralStages.has(event.fromStage)) &&
        isText(event.toStage) &&
        referralStages.has(event.toStage) &&
        isText(event.note) &&
        typeof event.guardianContacted === 'boolean'
      )
    ) return false;
    const cls = classById.get(referral.classId as string)!;
    return cls.teacherId === referral.reportingTeacherId &&
      (cls.studentIds as string[]).includes(referral.studentId as string) &&
      unique(referral.events.map((event) => (event as Record<string, unknown>).id as string));
  }) && unique(value.behaviorReferrals.map((referral) =>
    (referral as Record<string, unknown>).id as string
  ));
}
