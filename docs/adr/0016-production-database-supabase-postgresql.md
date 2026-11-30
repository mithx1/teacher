# ADR-016: Production data uses Supabase-hosted PostgreSQL behind an application-owned API

* Status: Accepted
* Date: 2026-11-30

## Context and problem

The clickable prototype is a static React application and saves its complete fake-data
state in browser `localStorage` ([ADR-013](0013-prototype-plan.md)). That approach is
not suitable for real student data: it is device-local, cannot securely coordinate
users, and cannot enforce teacher or student authorization.

The MVP requires relational data for teacher-owned workspaces, classes, enrollments,
assessments, scores, invitations, attendance, grade visibility and read state. It also
requires:

* workspace and role boundaries enforced on the server ([ADR-001](0001-initial-customer-individual-teacher.md), [ADR-002](0002-mvp-roles-teacher-and-student.md))
* students to receive only their own released data ([ADR-005](0005-grade-visibility-release-and-running-grades.md))
* append-only history for sensitive grade changes ([ADR-006](0006-grade-corrections-audit-history-and-locking.md))
* transactional email and safe recovery to be handled by the future authentication work ([ADR-007](0007-student-onboarding-roster-invites.md))
* no file storage in the MVP ([ADR-009](0009-feedback-and-in-app-notifications.md), [ADR-010](0010-mvp-imports-and-exports.md))

The database must be inexpensive for a small pilot, require few application
dependencies, and remain replaceable without rewriting React screens or the
framework-independent grading engine.

## Decision drivers

* Server-enforced authorization and strong workspace isolation
* Relational consistency, especially for enrollment and grade visibility
* A grade change and its audit event must commit atomically
* Free or low-cost operation for a small pilot
* Standard SQL and a familiar data model that can be migrated later
* Minimal dependencies and no frontend dependence on a hosting provider's SDK
* Low operational work for a small side project

## Options considered

1. **Supabase-hosted PostgreSQL**
2. Cloudflare D1 with Cloudflare Workers
3. Neon PostgreSQL with a separately hosted backend
4. Self-hosted SQLite and a small server
5. Firebase or Firestore
6. Continue with browser `localStorage` or IndexedDB

### Summary

* **Supabase-hosted PostgreSQL** provides hosted PostgreSQL, relational
  transactions, authentication integration and row-level security. It is a
  conventional database behind a service boundary and can later be replaced by
  another PostgreSQL host with relatively small application changes. Its free tier
  has usage and inactivity limits, so the current terms must be checked before the
  production pilot.
* **Cloudflare D1 + Workers** has low operational overhead and is suitable for
  SQLite workloads, but its bindings and platform model would be a larger
  infrastructure commitment. SQLite-to-PostgreSQL migration would also require
  deliberate testing.
* **Neon PostgreSQL + another server host** preserves PostgreSQL portability and
  separates concerns, but requires more accounts, configuration and integrations
  for a small pilot.
* **Self-hosted SQLite** has no database subscription and a very small dependency
  surface. It requires a continuously available server, backups, deployment
  management and a concurrency plan, so it is a better fit for a private deployment
  than the first hosted MVP.
* **Firestore** has an attractive free tier, but its document rules, query model and
  transactional patterns are less direct for this application's relational and
  audit requirements. It would increase the cost of a later database change.
* Browser storage remains appropriate only for fake prototype data. It cannot
  enforce shared, server-side authorization and is not a production database.

## Decision

Use **Supabase-hosted PostgreSQL** as the production database.

The application will not depend on the Supabase JavaScript client for direct browser
access. React screens will use an application-owned HTTP API, while the backend will
use one PostgreSQL adapter and standard versioned SQL migrations. The backend may
connect through Supabase-supported PostgreSQL access without exposing database
credentials or permitting clients to bypass server application rules.

The persistence boundary will contain focused application operations, for example:

* `loadWorkspaceOverview`
* `loadStudentReleasedGrades`
* `saveScore`
* `releaseAssessment`
* `recordAttendance`
* `loadGradeHistory`

The names and signatures may evolve, but these are application operations rather than
generic database CRUD. Do not add an ORM or a provider-neutral SQL abstraction. The
interchangeability boundary is the application service/API contract and its PostgreSQL
adapter.

All multi-record business changes must be transactional. In particular, a score
creation or correction and its audit entry must commit together or both roll back.
Database constraints enforce data invariants, while the server API performs the
business authorization required by the product. PostgreSQL row-level security is an
additional defense for supported hosting connections, not a substitute for tested
application authorization.

The initial schema will model the confirmed MVP directly rather than persisting one
large JSON application-state object. The first slice is:

* workspace and user membership
* school year, term and grading period
* class, teacher and enrollment
* grading scheme and category
* assessment and score
* score and grading audit events

Attendance, invitations, read state and behavior-referral data will be added as those
prototype-only workflows become production-approved.

## Rationale

PostgreSQL matches the confirmed data model and provides the transactions and
constraints needed to protect grades. Supabase removes most initial database
operations without requiring a provider-specific data model. A normal HTTP API keeps
provider credentials, authorization and SQL out of the browser and makes the client
independent of the selected host.

This is interchangeable at the useful boundary, not at every SQL statement:

* Replacing Supabase with another PostgreSQL host should not change the frontend,
  domain rules or API contract.
* Changing from PostgreSQL to another database requires one new server-side
  persistence adapter and tested data migration.
* A universal query builder or ORM is not added, because it would add dependencies
  and complexity without making a real database migration automatic.

## Consequences

* The prototype's reducer, selectors and `localStorage` adapter are demo code. They
  will not be treated as a production synchronization protocol.
* The grading engine remains plain TypeScript and independent of React and the
  database.
* The production client receives only records permitted for the signed-in user;
  draft grades and other users' rows are filtered before reaching the browser.
* Database schema changes use forward, version-controlled SQL migrations.
* Authorization and transaction behavior require automated tests before real data
  is accepted.
* Supabase Auth is selected separately in
  [ADR-017](0017-authentication-supabase-auth.md). Database selection does not
  require browser use of the Supabase data SDK.
* Backups, retention, deletion, regional residency, and incident response need
  separate decisions and verified hosting configuration.
* A production backend and deployment platform are still required. This ADR chooses
  the database, not the server framework or hosting provider.

## Risks and mitigations

* **Free-tier limits, pausing or plan changes:** verify current Supabase terms and
  test project resumption before a pilot; keep schema and migrations portable.
* **A provider SDK leaks into the application:** do not grant direct client database
  access; keep all calls behind the application API and PostgreSQL adapter.
* **Broken workspace or release authorization:** add database constraints and
  automated cross-workspace/cross-student API tests; deny by default.
* **Audit events become mutable:** make audit tables insert-only through the
  application database role and never update or delete them from normal workflows.
* **A database outage or accidental deletion loses records:** configure and test
  backups before accepting real student data. Confirm that the selected tier meets
  the recovery requirement.
* **Relational schema design slows a prototype:** introduce only the tables needed by
  a production-approved workflow. Do not migrate all fake demo state at once.

## Follow-up actions

* Verify the current Supabase free-tier limits, supported regions, inactivity
  behavior and backup options.
* Choose the production backend/API and deployment approach.
* Implement the Supabase Auth identity mapping and token verification from
  [ADR-017](0017-authentication-supabase-auth.md).
* Define the database schema and migrations for the first transactional score-saving
  slice.
* Write authorization tests for teacher workspace access and student released-grade
  access.
* Decide audit retention, account/workspace deletion, backups and recovery.
* Complete qualified Philippine data-privacy and records review before real student
  data is stored.

## Sources

* [Supabase pricing](https://supabase.com/pricing) (terms to be rechecked before implementation)
* Project ADRs 001, 002, 005, 006, 007, 009, 010 and 013
