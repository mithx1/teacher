import type { GradingScheme } from '../grading/types';

// Prototype data model. Mirrors the intended MVP entities (ADR-004–ADR-010),
// but lives only in the browser (ADR-013).

export type Role = 'teacher' | 'student' | 'principal';
export type AttendanceStatus = 'present' | 'tardy' | 'absent';
export type BehaviorReferralStage =
  | 'reported'
  | 'principal_review'
  | 'action_in_progress'
  | 'resolved'
  | 'closed';

export interface Teacher {
  id: string;
  name: string;
}

export interface Student {
  id: string;
  firstName: string;
  middleName?: string;
  lastName: string;
  email: string;
  /** invited = invite sent, not yet accepted (ADR-007). */
  status: 'active' | 'invited';
}

export interface GradingPeriod {
  id: string;
  name: string;
}

export interface ClassRoom {
  id: string;
  subject: string;
  section: string;
  schoolYear: string;
  schemeId: string;
  /** Optional class-specific copy of the selected grading scheme template. */
  schemeOverride?: GradingScheme;
  periods: GradingPeriod[];
  /** ADR-005: when on, scores are released to students as they are saved. */
  autoRelease: boolean;
  studentIds: string[];
  teacherId: string;
  room: string;
  schedules: ClassSchedule[];
}

export interface ClassSchedule {
  /** JavaScript day of week: Sunday = 0. */
  weekday: number;
  startTime: string;
  endTime: string;
}

export interface Assessment {
  id: string;
  classId: string;
  periodId: string;
  title: string;
  categoryId: string;
  maxPoints: number;
  createdAt: string;
  /** null = draft (not visible to students). */
  releasedAt: string | null;
}

export interface Score {
  assessmentId: string;
  studentId: string;
  points: number | null;
  comment: string;
  updatedAt: string;
  /** Set when a score/comment changes after release, which drives the "Updated" marker (ADR-006). */
  updatedAfterReleaseAt: string | null;
}

export interface AttendanceRecord {
  date: string;
  classId: string;
  studentId: string;
  /** Omitted only on legacy records from before repeated class periods were supported. */
  occurrenceStartTime?: string;
  status: AttendanceStatus;
  markedByTeacherId: string;
  updatedAt: string;
}

export interface BehaviorReferralEvent {
  id: string;
  occurredAt: string;
  actorRole: 'teacher' | 'principal';
  actorId: string;
  fromStage: BehaviorReferralStage | null;
  toStage: BehaviorReferralStage;
  note: string;
  guardianContacted: boolean;
}

export interface BehaviorReferral {
  id: string;
  studentId: string;
  classId: string;
  reportingTeacherId: string;
  occurredAt: string;
  category: string;
  location: string;
  description: string;
  immediateAction: string;
  stage: BehaviorReferralStage;
  createdAt: string;
  updatedAt: string;
  guardianContactedAt: string | null;
  events: BehaviorReferralEvent[];
}

export interface DemoState {
  version: 3;
  role: Role;
  /** Which teacher the school-level prototype is currently simulating. */
  activeTeacherId: string;
  /** Which student the "student view" is showing. */
  viewAsStudentId: string;
  students: Student[];
  classes: ClassRoom[];
  assessments: Assessment[];
  teachers: Teacher[];
  /** Keyed by `${assessmentId}:${studentId}`. */
  scores: Record<string, Score>;
  /** seen[studentId][assessmentId] = ISO time the student last viewed it (ADR-009 indicators). */
  seen: Record<string, Record<string, string>>;
  /** Keyed by `${date}:${classId}:${studentId}`. */
  attendance: Record<string, AttendanceRecord>;
  behaviorReferrals: BehaviorReferral[];
}

export const scoreKey = (assessmentId: string, studentId: string) => `${assessmentId}:${studentId}`;
export const attendanceKey = (
  date: string,
  classId: string,
  studentId: string,
  occurrenceStartTime?: string,
) => `${date}:${classId}:${studentId}${occurrenceStartTime ? `:${occurrenceStartTime}` : ''}`;
