// Read models. The student selectors return ONLY released data, mirroring the
// server-side filtering the MVP API must enforce (ADR-005).
import { computePeriodGrade } from '../grading/engine';
import { getTemplate } from '../grading/templates';
import type { GradeBreakdown } from '../grading/types';
import type { Assessment, AttendanceRecord, AttendanceStatus, ClassRoom, DemoState, Score, Student } from './types';
import { attendanceKey, scoreKey } from './types';

export const fullName = (s: Pick<Student, 'firstName' | 'lastName'>) => `${s.firstName} ${s.lastName}`;

export function getClass(state: DemoState, classId: string): ClassRoom | undefined {
  return state.classes.find((c) => c.id === classId);
}

export function classStudents(state: DemoState, cls: ClassRoom): Student[] {
  return cls.studentIds
    .map((id) => state.students.find((s) => s.id === id))
    .filter((s): s is Student => Boolean(s))
    .sort((a, b) => a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName));
}

export const dateKey = (date: Date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

export function scheduledClasses(state: DemoState, date: string): ClassRoom[] {
  const weekday = new Date(`${date}T12:00:00`).getDay();
  const startTime = (cls: ClassRoom) =>
    cls.schedules.find((schedule) => schedule.weekday === weekday)?.startTime ?? '';
  return state.classes
    .filter((cls) => cls.schedules.some((schedule) => schedule.weekday === weekday))
    .sort((a, b) => startTime(a).localeCompare(startTime(b)));
}

export function attendanceRecord(
  state: DemoState,
  date: string,
  classId: string,
  studentId: string,
): AttendanceRecord | undefined {
  return state.attendance[attendanceKey(date, classId, studentId)];
}

export interface StudentAttendanceView {
  cls: ClassRoom;
  startTime: string;
  endTime: string;
  room: string;
  teacherName: string;
  record: AttendanceRecord | undefined;
}

/** Student view: only the selected student's classes and attendance records. */
export function studentAttendanceView(
  state: DemoState,
  studentId: string,
  date: string,
): StudentAttendanceView[] {
  const weekday = new Date(`${date}T12:00:00`).getDay();
  return studentClasses(state, studentId)
    .flatMap((cls) => {
      const schedule = cls.schedules.find((item) => item.weekday === weekday);
      if (!schedule) return [];
      return [{
        cls,
        startTime: schedule.startTime,
        endTime: schedule.endTime,
        room: cls.room,
        teacherName: state.teachers.find((teacher) => teacher.id === cls.teacherId)?.name ?? 'Teacher',
        record: attendanceRecord(state, date, cls.id, studentId),
      }];
    })
    .sort((a, b) => a.startTime.localeCompare(b.startTime));
}

export interface AttendanceAlert {
  student: Student;
  class: ClassRoom;
  status: AttendanceStatus | 'not-marked';
}

/** Share earlier-period attendance with the next teacher, without exposing grade data. */
export function earlierAttendanceAlerts(
  state: DemoState,
  currentClass: ClassRoom,
  date: string,
): AttendanceAlert[] {
  const currentSchedule = currentClass.schedules.find(
    (schedule) => schedule.weekday === new Date(`${date}T12:00:00`).getDay(),
  );
  if (!currentSchedule) return [];
  const students = classStudents(state, currentClass);
  const alerts: AttendanceAlert[] = [];
  for (const cls of scheduledClasses(state, date)) {
    const schedule = cls.schedules.find(
      (item) => item.weekday === new Date(`${date}T12:00:00`).getDay(),
    );
    if (!schedule || schedule.startTime >= currentSchedule.startTime) continue;
    for (const student of students) {
      if (!cls.studentIds.includes(student.id)) continue;
      const status = attendanceRecord(state, date, cls.id, student.id)?.status ?? 'not-marked';
      if (status !== 'present') alerts.push({ student, class: cls, status });
    }
  }
  return alerts;
}

export function periodAssessments(state: DemoState, classId: string, periodId: string): Assessment[] {
  return state.assessments
    .filter((a) => a.classId === classId && a.periodId === periodId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

function pointsFor(state: DemoState, assessments: Assessment[], studentId: string) {
  const out: Record<string, number | null> = {};
  for (const a of assessments) out[a.id] = state.scores[scoreKey(a.id, studentId)]?.points ?? null;
  return out;
}

/** Teacher view: includes drafts, so the teacher sees where grades are heading. */
export function teacherPeriodGrade(state: DemoState, cls: ClassRoom, periodId: string, studentId: string): GradeBreakdown {
  const list = periodAssessments(state, cls.id, periodId);
  return computePeriodGrade(getTemplate(cls.schemeId), list, pointsFor(state, list, studentId));
}

export interface StudentAssessmentView {
  assessment: Assessment;
  score: Score | undefined;
  isNew: boolean;
  isUpdated: boolean;
}

export interface StudentClassView {
  cls: ClassRoom;
  periodId: string;
  /** Released assessments only. */
  items: StudentAssessmentView[];
  breakdown: GradeBreakdown;
  /** N = released assessments; M = all assessments created for the period (ADR-005 proposal). */
  releasedCount: number;
  totalCount: number;
  newCount: number;
}

export function studentClassView(
  state: DemoState,
  studentId: string,
  cls: ClassRoom,
  periodId: string,
  seenSnapshot: Record<string, string> = state.seen[studentId] ?? {},
): StudentClassView {
  const all = periodAssessments(state, cls.id, periodId);
  const released = all.filter((a) => a.releasedAt !== null);
  const items = released
    .map((assessment) => {
      const score = state.scores[scoreKey(assessment.id, studentId)];
      const seenAt = seenSnapshot[assessment.id];
      const changedAt = score?.updatedAfterReleaseAt ?? assessment.releasedAt!;
      return {
        assessment,
        score,
        isNew: !seenAt || seenAt < changedAt,
        isUpdated: Boolean(score?.updatedAfterReleaseAt),
      };
    })
    .sort((a, b) => (b.assessment.releasedAt ?? '').localeCompare(a.assessment.releasedAt ?? ''));
  return {
    cls,
    periodId,
    items,
    breakdown: computePeriodGrade(getTemplate(cls.schemeId), released, pointsFor(state, released, studentId)),
    releasedCount: released.length,
    totalCount: all.length,
    newCount: items.filter((i) => i.isNew).length,
  };
}

export function studentClasses(state: DemoState, studentId: string): ClassRoom[] {
  return state.classes.filter((c) => c.studentIds.includes(studentId));
}

/** The period to show by default: the latest one that has any assessments. */
export function currentPeriodId(state: DemoState, cls: ClassRoom): string {
  const withData = cls.periods.filter((p) => state.assessments.some((a) => a.classId === cls.id && a.periodId === p.id));
  return (withData[withData.length - 1] ?? cls.periods[0]).id;
}

export const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' });
