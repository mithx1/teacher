# ADR-018: Teacher password recovery uses Supabase Auth with an application reset screen

* Status: Accepted
* Date: 2026-12-15

## Context and problem

The Supabase Auth dashboard can send a password recovery email, but the static
application did not handle the recovery callback. Recovery links therefore landed
on the application's not-found page, preventing the account owner from setting a
new password.

## Decision drivers

* Let a teacher regain access without contacting an administrator
* Keep password storage and recovery-token validation in Supabase Auth
* Keep recovery tokens out of URLs after callback handling
* Reuse the existing email/password authentication adapter and static-site routes

## Options considered

1. Implement password recovery through Supabase Auth
2. Require an administrator to reset the account

## Decision

The teacher sign-in page provides a password recovery request. It sends a recovery
email through Supabase Auth with the application base URL as the redirect.

The callback handler recognizes Supabase recovery tokens, stores only the short-lived
access token and expiry in `sessionStorage`, removes the token fragment from the
address bar, and routes to an application reset-password page. The page submits the
new password through the auth adapter to Supabase Auth and clears the recovery token
after a successful update. It does not create an application session or use a
service-role credential.

The recovery request confirms generically that an email was sent, whether or not an
account exists, to avoid revealing registered addresses.

## Consequences

* Supabase Auth remains responsible for recovery-token validation and password
  storage.
* Recovery requests and password updates are recorded by Supabase Auth.
* The project's Supabase Auth redirect allow-list must include the application base
  URL.
* Recovery links are time-limited. If a link is expired or already used, the user
  must request another.
* Email delivery depends on the configured Supabase mailer. A production SMTP
  provider is still needed for reliable delivery at scale.

## Risks and mitigations

* **A recovery token is exposed in browser history:** consume the URL fragment before
  rendering the app and retain the access token only in `sessionStorage`.
* **An invalid or expired link is mistaken for a successful reset:** require an
  unexpired recovery access token before enabling the password form.
* **Account existence is disclosed by the recovery form:** use the same success
  message for all accepted recovery requests.
* **The built-in mailer delays or rejects delivery:** configure and monitor custom
  SMTP before inviting real users.

## Sources

* ADR-017
* User confirmation on 2026-12-15
