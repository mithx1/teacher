# ADR-017: Production authentication uses Supabase Auth with an application-owned identity adapter

* Status: Accepted
* Date: 2026-11-30

## Context and problem

Real gradebook requests need a verified user identity. The production data model must
also distinguish a login identity from the teacher or student stored in the
application's tables ([ADR-007](0007-student-onboarding-roster-invites.md)).

The first implementation is a small hosted application. Building password storage,
password reset, rate limiting and session issuance would add security-sensitive code
that is not the product's core work. The chosen database is hosted by Supabase
([ADR-016](0016-production-database-supabase-postgresql.md)), but its data SDK must
not become the frontend's data layer.

## Decision drivers

* Avoid implementing passwords and account recovery in-house
* Verify the signed-in user on every API request
* Keep application data independent of database browser access
* Minimize accounts, credentials and operational components
* Support email/password as the first simple authentication flow
* Preserve a stable application user ID across provider account changes

## Options considered

1. Supabase Auth with an application identity adapter
2. A separate hosted identity provider
3. Application-managed passwords and sessions

## Decision

Use **Supabase Auth with email/password** for the first production authentication
slice.

The React frontend may use a Supabase authentication client only through a small
`auth` adapter for sign-up, sign-in, sign-out, session refresh and password recovery.
It must not use the client to read or write gradebook data directly. Gradebook pages
call the application API and send the current access token as a bearer credential.

The backend:

* verifies the access token
* reads the stable identity issuer and subject from the verified token
* resolves that identity to an `app_users` row
* derives workspace and role access from application tables
* never trusts a role, user ID or workspace ID supplied only in the request body

The application user stores generic `auth_issuer` and `auth_subject` fields. The
Supabase-specific user ID is a provider identity, not the primary application user
ID. This keeps account-dependent records stable if the provider or login method
changes later.

Email confirmation is disabled only while building the local development slice. It
must be enabled, together with appropriate redirect URLs and rate limits, before any
real users are invited.
[ADR-019](0019-pilot-signup-without-email-confirmation.md) keeps it disabled for the
synthetic-data pilot until custom SMTP is configured.

## Rationale

Supabase Auth removes a dangerous and unrelated identity subsystem from the project
while the database is already hosted on the same platform. Restricting provider code
to a small authentication adapter leaves the pages and gradebook API independent of
the provider-specific SDK.

Mapping the provider subject to an application user avoids using email as a durable
foreign key and supports later account-provider changes.

## Consequences

* `app_users` needs a provider-independent authentication subject mapping.
* The application API needs token verification and authorization tests.
* The browser stores or refreshes authentication sessions through the chosen
  Supabase client behavior; the backend still verifies every request.
* No browser request receives the Supabase service-role key or database connection
  string.
* Authentication events and recovery links are handled by Supabase, not by gradebook
  database tables.
* The current fake-data role switch remains prototype-only and is not a production
  authorization mechanism.
* Google/Microsoft sign-in and teacher MFA remain deferred.

## Risks and mitigations

* **A provider-specific SDK spreads through the UI:** keep all authentication calls
  in one adapter and do not permit direct database queries from the frontend.
* **An access token is treated as sufficient authorization:** verify it, then check
  workspace membership and role for every protected operation.
* **Disabled email confirmation allows unverified test accounts:** use it only in the
  development project and enable it before real invitations.
* **Email changes cause account confusion:** map users by issuer and subject rather
  than email, while treating a verified email change as a provider operation.
* **Provider lock-in:** keep the application user ID, API contract and identity lookup
  behind the authentication adapter.

## Follow-up actions

* Add the application identity mapping columns and constraints.
* Create one development-only Supabase Auth user and verify sign-in.
* Implement token verification in the first backend endpoint.
* Add tests for missing, invalid, expired and wrong-workspace tokens.
* Enable email confirmation and production redirect URLs before real invitations.
* Decide password policy and teacher MFA. Teacher account recovery is covered by
  ADR-018.

## Sources

* Project ADRs 002, 007 and 016
