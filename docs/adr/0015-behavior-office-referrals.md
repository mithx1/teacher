# ADR-015: Behavior and office referrals use an auditable principal workflow in the prototype

* Status: Accepted for the prototype; production authorization remains open
* Date: 2026-11-30

## Context and problem

Teachers need a structured way to report unwanted student behavior, send it to the principal, and follow the result. The principal needs to speak with the student, document what happened and what action was taken, and move the referral through a clear workflow. The existing prototype has no principal role or school-wide case workflow.

Guardians are not yet part of the accepted product scope ([ADR-002](0002-mvp-roles-teacher-and-student.md)), and guardian verification is an unresolved trust problem. Behavior records are also more sensitive than ordinary gradebook entries, so access should be narrow.

## Decision drivers

* Give the principal a single current case record instead of disconnected messages
* Keep a permanent, readable history of stage changes and actions
* Let the reporting teacher follow progress without showing the case to unrelated teachers
* Demonstrate the guardian-contact step without implying that notification delivery exists
* Preserve the fake-data prototype's low-complexity, frontend-only architecture

## Options considered

1. A behavior form followed by free-form comments with no formal stages
2. A fixed referral workflow with an immutable event history
3. A configurable per-school workflow from the start

## Decision

Option 2, for the fake-data prototype.

* A teacher submits a **Behavior / office referral** with:
  * class, student and reporting teacher
  * date and time of the offence
  * behavior category
  * location
  * factual description
  * immediate action taken by the teacher
* A report moves through these stages in order:
  1. Reported
  2. Principal review
  3. Action in progress
  4. Resolved
  5. Closed
* A single principal can review all referrals in the prototype.
* Only the reporting teacher can see and follow their report. A principal can see all reports.
* Every stage change requires a principal note recording the conversation, decision or follow-up.
* The current stage and reverse-chronological event history form the current case document.
* Moving from Principal review to Action in progress can record that a parent or guardian was contacted. This records the contact; it does not send a message and does not create a guardian account.

## Rationale

A fixed workflow makes ownership and progress visible while keeping the first prototype understandable. Narrow teacher access reduces the exposure of sensitive behavior data. Guardian-contact recording validates the operational step without prematurely making guardian identity, delivery channels and verification part of the prototype.

## Consequences

* The prototype role switch includes Principal.
* The existing teacher/student role boundary is unchanged for production work. A principal role and school-level authorization require a later production ADR.
* Behavior referrals must have server-side authorization before real student data is used.
* The transition history must be append-only in a production implementation. Closing a case must not erase earlier notes.
* Parent/guardian accounts, verified relationships and actual SMS/email/in-app notification delivery remain out of scope.

## Risks and mitigations

* **Sensitive notes are overshared:** only the reporting teacher and principal see a referral in this design.
* **Labels stigmatize a student:** the form asks for observable behavior and reminds teachers to record facts.
* **"Guardian contacted" is mistaken for a delivered notification:** the UI explicitly labels this as a record and says no message is sent.
* **A fixed workflow does not fit every school:** configurability is deferred until partner schools validate the common path.

## Follow-up actions

* Test the form and progress vocabulary with the partner teacher and a principal.
* Decide who may edit or correct a submitted referral without mutating the audit history.
* Decide production roles, school tenancy, principal assignment and authorization.
* Design verified guardian relationships and delivery preferences in a separate ADR.

## Sources

None. This is a product decision confirmed during prototype discovery on 2026-11-30.
