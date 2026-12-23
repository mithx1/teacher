# ADR-021: Teachers record attendance today; a school admin amends in-term attendance

* Status: Accepted for the synthetic-data pilot; production authorization remains open
* Date: 2026-12-23

## Context

ADR-020 allows a teacher to record attendance on any scheduled date inside the
class term. Teachers need a way to flag corrections without editing historical
or future attendance directly. The authenticated pilot currently has no school
entity or administrator role, and each teacher workspace is separate.

## Decision

* A teacher may mark or clear attendance only for the current date in the
  school's `Asia/Manila` time zone. Past and future attendance is read-only to
  teachers. The UI tells teachers to email the school admin for changes; the
  app does not create an edit request or send email.
* The synthetic-data pilot has one school. Each pilot teacher workspace belongs
  to that school. One school admin can view and amend scheduled attendance for
  any class in that school on any date within the class term, including in the
  past or future. The date must still match the recurring period's weekday.
* Attendance statuses are Present, Tardy, Absent and Excused. The admin account
  is provisioned by a trusted project operator and uses the existing sign-in
  flow. Admin access is stored and checked server-side; public registration
  cannot grant the role.
* This policy applies only to the authenticated synthetic-data pilot. The
  browser-only fake-data prototype remains unchanged.

## Rationale

Limiting teachers to today's roll call reduces accidental historical edits,
while a separate school-scoped admin path provides a controlled way to handle
excused absences and corrections. Storing the admin role in the database keeps
authorization independent of client state and user-editable auth metadata.

## Consequences

* Workspace-to-school association and school-admin membership are required for
  server authorization. New pilot workspaces are associated with the single
  pilot school without adding school-selection UI.
* The admin uses a separately provisioned account; credentials and role grants
  are not hard-coded or exposed in the client.
* To provision the pilot admin, a trusted project operator creates the Auth
  account, maps its Auth issuer and subject to an `app_users` row, and grants
  `admin` membership in the pilot school's `school_members` table. The mapping
  and role grant must be in place before the account uses the app; no sign-up
  field or user-editable metadata grants admin access.
* No in-app request queue, approval workflow, notification delivery, or
  attendance audit log is added. The existing attendance record retains its
  latest updater and timestamp.
* School-wide admin authorization is limited to this synthetic-data pilot.
  Production school boundaries, admin provisioning, attendance history,
  retention, and privacy review remain open.
