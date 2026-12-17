# ADR-020: Teacher pilot stores scheduled attendance for each teacher's classes

* Status: Accepted for the synthetic-data pilot; production authorization remains open
* Date: 2026-12-17

## Context

The browser-only demo supports shared period attendance (ADR-014), but the
authenticated teacher pilot has separate teacher-owned workspaces and does not
have a decided cross-teacher authorization model. The pilot needs schedule and
attendance persistence without treating the demo's simulated role switching as
authorization.

## Decision

Use the existing authenticated application API and normalized PostgreSQL data
for synthetic attendance in a teacher's own classes. Each class has one room
and recurring weekday/start/end periods. A teacher records Present, Tardy or
Absent for enrolled students on a scheduled date within the class term. No
record, or a cleared record, means Not marked.
Each record retains the recording teacher and update time. Marking unmarked
students present does not overwrite existing records.

Periods with attendance cannot be edited or removed. The class room cannot be
changed after attendance is recorded for any period in the class. These
restrictions are enforced server-side and remain in effect if a mark is cleared.

The pilot does not provide student sign-in or cross-teacher attendance sharing.
The browser-only demonstration remains unchanged. This decision does not
authorize real student information.

## Consequences

The existing login and workspace authorization remain required; disabling email
confirmation for the synthetic-data pilot (ADR-019) is not a login bypass.
Changing a room or period after roll call requires a future historical schedule
design rather than silently changing the meaning of recorded data. Production
sharing permissions, correction history, retention, calendar exceptions, and
privacy review remain open.
