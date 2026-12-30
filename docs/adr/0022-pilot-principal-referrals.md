# ADR-022: Pilot behavior referrals track the case and the office visit separately

* Status: Accepted for the synthetic-data pilot; production authorization remains open
* Date: 2026-12-30

## Context

ADR-015 defines a behavior-referral workflow for the fake-data prototype. It
has one five-stage status, shows every principal note to the teacher, and does
not record whether a student sent to the office arrived or came back. The
signed-in pilot has no principal role and no saved referrals.

Comparable school products (DeansList, SWIS, LiveSchool and SmartPass) treat a
referral as a record about a student with a history, and treat a student's
movement through the building as a separate, short-lived pass. A general ticket
board fits neither: it puts student names on cards that are easy to expose and
suggests that behavior is a queue to be cleared.

## Decision

* **Two tracks.** A case moves Submitted → In review → Follow-up (optional) →
  Closed. When the teacher chooses "Send to office now", a visit also moves
  Sent → Arrived → Returned, or Sent → Cancelled. "Report only" has no visit.
* **Case timeline, not a board.** The teacher and principal see a list of cases,
  each with a timeline. "Waiting for teacher" is derived from an unanswered
  question; it is not a stage.
* **Roles.** One operator-provisioned principal per school works the cases of
  that school. A teacher sees only the reports they filed. The school admin
  cannot see referrals.
* **What the teacher sees.** The status, questions from the principal, the
  follow-up note, and an outcome written for the teacher. Private principal
  notes, including the fact that one was added, are never returned to the
  teacher.
* **What the student sees.** Only a notice to go to the principal's office, only
  while the visit is Sent, and only on that `Asia/Manila` calendar day. The
  response contains no reason, category, class or case identifier.
* **Locked reports.** A submitted report cannot be edited. The teacher can add
  information and the principal can ask a question. Entries are append-only.
* **Closing.** The principal must write an outcome. A case cannot be closed
  while the student is Sent or Arrived, or if an entry was added that the
  principal has not loaded. Closed cases are read-only and cannot be reopened.
* The principal marks Arrived. The principal or the reporting teacher marks
  Returned or cancels a visit that has not arrived.
* Visits do not change attendance. The fake-data prototype and ADR-015 are
  unchanged.

## Rationale

Separating the visit from the case answers the teacher's immediate question
("did the student get there?") without implying anything about the review. The
database functions decide what each role receives, so private notes do not
depend on the browser hiding them.

## Consequences

* Referral tables are reachable only through database functions; no API role,
  including `service_role`, has direct table access.
* A report cannot be submitted until the school has a principal, so a student is
  never sent to a queue that nobody can open.
* Pages refresh periodically while open. There is no push, SMS or email, so an
  urgent case still needs a call or an escort, and the UI says so.
* A trusted project operator provisions the principal account in the same way as
  the school admin. An account cannot hold both roles in one school.
* Guardian notification and guardian accounts are deferred.
* Before real data: legal and school-policy review (including RA 10627
  anti-bullying procedures and confidentiality), retention, access logging,
  principal handover and absence cover, and production authorization.
