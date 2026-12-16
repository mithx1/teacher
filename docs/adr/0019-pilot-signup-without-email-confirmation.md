# ADR-019: Synthetic-data pilot sign-up skips email confirmation until custom SMTP is configured

* Status: Accepted
* Date: 2026-12-16

## Context and problem

Pilot testers reported that they could not sign in. The hosted project uses Supabase's
built-in email service, which only delivers to members of the Supabase project team
and is limited to a few messages per hour. Testers who are not on the team never
receive the confirmation email. Supabase rejects password sign-in for unconfirmed
accounts, so these testers are locked out.

[ADR-017](0017-authentication-supabase-auth.md) requires email confirmation before
real users are invited. The pilot uses invented data only.

## Decision drivers

* Unblock pilot testers now
* Avoid adding a separate bypass credential or service-role sign-up path
* Keep the backend's token verification and identity mapping unchanged

## Options considered

1. Disable "Confirm email" in hosted Supabase Auth for the pilot
2. A shared tester key that creates pre-confirmed users through a service-role function
3. Configure custom SMTP and keep confirmation enabled

## Decision

Disable **Confirm email** in the hosted Supabase Auth project while the application is
a synthetic-data pilot. When sign-up returns a session, the frontend signs the user in
immediately. If confirmation is enabled again, the existing "check your email" flow
still works.

Existing unconfirmed pilot accounts may be confirmed manually by a project admin.

## Rationale

This unblocks testers with a dashboard setting and a small adapter change. A tester
key would add a new service-role code path guarded by a shared secret, which is more
code and a weaker control for the same result. Custom SMTP is the proper fix, but it
needs a sending provider and domain setup, so it is deferred rather than blocking the
pilot.

## Consequences

* Anyone with the app link can create a pilot account with an unverified email.
* The email address on an account is not proven to belong to its user.
* Password recovery ([ADR-018](0018-teacher-password-recovery.md)) still depends on
  email and will not reach testers outside the project team until custom SMTP is set up.

## Risks and mitigations

* **Unverified accounts enter real data:** the pilot UI already warns against real
  student information. This ADR must be revisited before any real-data use.
* **Sign-up abuse:** Supabase Auth rate limits and the free-tier guards remain in place.

## Follow-up actions

* Configure custom SMTP, re-enable "Confirm email", and supersede this ADR before
  real users are invited.
