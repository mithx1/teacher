# ADR-014: Attendance is recorded per scheduled class period and shared between teachers

* Status: Accepted for the prototype; production authorization remains open
* Date: 2026-11-30

## Context and problem

The app needs to answer two related questions: where a student is expected to be during a period, and whether the student entered that period. Later teachers need to see concerns left by earlier teachers, such as an absent or unmarked student.

The current product is an individual-teacher gradebook, while this workflow needs shared student and schedule data across teachers. ADR-013 limits the present implementation to a browser-only prototype with fake data, so this can be validated without committing to a production tenant or authorization model.

## Decision

* A class has one or more recurring schedule entries: weekday, start time and end time. The schedule determines the student's expected location and subject for a class period.
* Attendance belongs to a date, class occurrence and student. The supported statuses are **Present**, **Tardy** and **Absent**.
* No saved record is displayed distinctly as **Not marked**. It is not converted silently to absent.
* The recording teacher and update time are retained with each attendance record.
* Teachers can see attendance follow-up from earlier periods for students enrolled in their current class. This shared view contains attendance context, not grades.
* Students can see their own schedule and attendance by date. They cannot see another student's attendance or cross-teacher follow-up notes.
* The prototype simulates multiple teachers inside one fake-data workspace so the shared workflow can be demonstrated.

## Rationale

Recording against a scheduled occurrence avoids a single daily status incorrectly describing attendance in several subjects. Sharing earlier-period exceptions lets the next teacher recognize that a student never entered an earlier class. Keeping unmarked separate prevents an incomplete roll call from falsely reporting an absence.

## Consequences

* The production system will need a school or shared-workspace authorization model before this workflow handles real data.
* Grade authorization remains governed by ADR-005. Attendance visibility has a separate, narrower permission model.
* Student privacy, audit history, correction rules and any official attendance-report requirements need production decisions.
* Schedule exceptions such as cancellations, substitutions and room changes are not part of the prototype.

## Follow-up actions

* Validate whether schools use class periods, room-based schedules, or both as the source of expected location.
* Decide the rules and deadline for turning an unmarked period into follow-up or absence.
* Add the attendance records ADR and production authorization before real student data is used.
