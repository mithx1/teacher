# ADR-023: Admin-managed student profiles in the synthetic-data pilot

* Status: Accepted for the synthetic-data pilot
* Date: 2026-12-31

## Context

The pilot currently lets teachers add students to their own class rosters.
Student profile details and medical documents need a school-admin workflow.
This decision is limited to synthetic data and does not approve the use of
real student or medical information.

## Decision

* The school admin creates or imports students, manages their profile details,
  and assigns existing students to classes. Teachers cannot create or edit
  student records.
* A student has one school-wide profile across classes and teacher workspaces.
  An admin explicitly selects an existing student when enrolling them in
  another class; records are not automatically merged.
* The profile has name, email, birthday, address, student phone, a primary
  contact's name, relationship and phone, and an optional secondary contact
  with the same fields. Birthday, address and the primary contact are required
  when saving profile details. Existing students and name/email roster imports
  may remain incomplete until the admin completes their profiles.
* The school admin can add, edit and remove medical conditions and allergies.
  Each condition needs at least one attachment; allergies do not. Admins may
  replace documents without leaving a condition undocumented. Pilot documents
  are synthetic PDFs, JPEGs or PNGs, at most 5 MB each.
* The admin may view and edit school profiles and documents. Teachers may only
  view profiles and documents for students enrolled in their classes. Access
  is enforced server-side for profile data and each document operation. A
  principal cannot retain access through an earlier teaching assignment.
* The admin can browse all school students or filter by class. Teacher menu
  links for Attendance and My Roster lead to class pickers and then the existing
  class-specific screens. The fake-data prototype is unchanged.

## Consequences

* Implementation requires changes to the pilot roster and enrollment model,
  including its current teacher write paths and cross-workspace restrictions.
  Existing student identities, links, enrollments and grades must be preserved.
* Documents require private storage, size and type validation, controlled
  replacement and deletion, and failure handling. They must not be available
  from public URLs or included in general workspace payloads.
* The pilot implementation stores synthetic documents privately in PostgreSQL
  so record and document changes are transactional. This is not a decision
  about storage for real medical information.
* Production school roles, medical data handling, retention, recovery and legal
  review remain undecided. Real student data is still prohibited in the pilot.
