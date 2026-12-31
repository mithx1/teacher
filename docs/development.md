# Development guide

## Prerequisites

- Node 24 (`.nvmrc`)
- npm
- Deno 2 for Edge Function tests and type checks
- Supabase CLI for database tests and local backend development
- Docker Desktop for local Supabase on Windows (the engine can remain stopped
  until database work starts)

The prototype works without Deno or Supabase. Those tools are needed only for
the backend slice and the same checks run in CI.

## Install and run

```sh
npm ci
npm run dev
```

Open <http://localhost:5173>. Vite uses hash routes, so direct page links look
like `http://localhost:5173/#/teacher/classes/math9-rizal`.

## Validation commands

```sh
npm test
npm run typecheck
npm run build
```

Backend checks used by CI:

```sh
deno test supabase/functions/
deno check supabase/functions/me/index.ts supabase/functions/workspaces/index.ts supabase/functions/save-score/index.ts supabase/functions/teacher-operations/index.ts supabase/functions/behavior-referrals/index.ts
npm run db:start
npm run db:test
```

If a test depends on a local browser API or a reducer, prefer focused Vitest
coverage near that module rather than end-to-end test setup. Database
authorization belongs in `supabase/tests/database`.

## Common change paths

### Change product behavior

1. Read `docs/mvp-scope.md` and the relevant ADR.
2. Update types and demo data if the state shape changes.
3. Add or update the reducer action in `src/data/store.tsx`.
4. Update selectors before presentation logic.
5. Update `demoStateValidation.ts` if persisted state is affected.
6. Increment the demo state version and storage key when older saved JSON is no
   longer valid or intentionally should not be loaded.
7. Add focused tests near the domain logic.

### Add a screen

Add the page under `src/pages/<role>/` and register its hash route in
`src/App.tsx`. Use shared components from `src/components` where they already fit.
Pages should dispatch typed actions and use selectors for derived views instead
of duplicating filtering or grade calculation.

### Change grading rules

Keep the rule in `src/grading`. It must remain independent of React and
persistence. Add unit coverage for validation, category reweighting, rounding,
or transmutation boundaries. Template values still require product verification
before production use.

### Change production behavior

Keep provider-specific code behind `src/api`. The browser should call a focused
application operation, not Supabase table or generic CRUD endpoints.

For a new production operation:

1. Define the browser request and response types in `src/api`.
2. Add a validated Edge Function input helper and unit test.
3. Resolve the app user in the Edge Function.
4. Authorize and perform the multi-record change in a PostgreSQL function.
5. Grant RPC execution only to the required server role.
6. Add database tests for valid, cross-workspace, wrong-role, and malformed
   cases.
7. Test failure behavior in the UI; do not silently report a failed save.

## Supabase development

The repository is configured for Supabase PostgreSQL 17. Migrations are applied
in filename order. Database seeding is disabled in Supabase config; development
seed SQL is under `db/dev/` and can be applied deliberately when needed.

### Start locally

```sh
npm run db:start
npm run db:status
```

The Supabase CLI uses Docker; Podman can also be configured as the Docker
socket provider. Docker Desktop is the documented project path. Start Docker
Desktop and verify the engine with `docker info` before running `npm run db:start`.

The usual local services are:

| Service | Default local endpoint |
|---|---|
| API | `http://127.0.0.1:54321` |
| Studio | `http://127.0.0.1:54323` |
| Inbucket email UI | `http://127.0.0.1:54324` |
| PostgreSQL | `127.0.0.1:54322` |

Use the values from `supabase status` rather than assuming they have not
changed.

Run the database suite after the containers are available:

```sh
npm run db:test
```

Stop and remove the local Supabase containers when finished:

```sh
npm run db:stop
```

### Run the browser against Supabase

Copy `.env.example` to `.env.local`. Replace the URL and publishable key with
the local or hosted project's public values. Restart Vite after changing them.

For a hosted development project:

- deploy migrations with the Supabase workflow approved for that project
- deploy the Edge Functions
- configure Auth and CORS/allowed origins
- provide `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` only to Edge Functions
- never copy the service-role key into a `VITE_*` variable

In the hosted project's Auth URL configuration, set the Site URL to
`https://mithx1.github.io/teacher/` and allow that exact URL as a redirect.
Also allow `http://localhost:5173/` and `http://127.0.0.1:5173/` when using
the hosted project locally. The repository's local Supabase config does not
change the hosted project. Signup requests use the current app's base URL;
Supabase falls back to the Site URL if that redirect is not allowed. Existing
confirmation emails retain their original redirect, so request a new email
after updating the configuration.
Password recovery uses the same application base URL and redirect allow-list.

The Edge Functions use localhost Vite origins and `https://mithx1.github.io`
by default. For another deployment, set the server-only
`ALLOWED_APP_ORIGINS` secret to a comma-separated list of exact origins, for
example `https://gradebook.example,https://preview.gradebook.example`. Do not
add paths or trailing slashes. CORS is not authorization; bearer-token and
database checks remain required.

### Deploy migrations and Edge Functions from GitHub Actions

The `main` workflow runs frontend, Edge Function, local database, and build
checks first. It then links the hosted project, applies pending migrations, and
deploys all Edge Functions so they always match the schema; the GitHub Pages deployment waits for that job to succeed. Pull requests never
receive the hosted database credentials.

In the repository's **Settings → Secrets and variables → Actions**, configure:

- Secret `SUPABASE_ACCESS_TOKEN`: a Supabase personal access token scoped to
  this project with the permissions required to link it, deploy migrations and
  deploy Edge Functions.
- Secret `SUPABASE_DB_PASSWORD`: the database password for the hosted project.
- Variable `SUPABASE_PROJECT_ID`: the project's reference, currently
  `ofdrevkaeknecspfhhka`.

The repository already installs a pinned Supabase CLI through `npm ci`; no
additional package or paid service is needed. GitHub Free includes 2,000
CI/CD minutes per month, and standard runners are free for public repositories.
Supabase Free allows two active projects with 500 MB database storage; projects
pause after one week of inactivity.

Before configuring these values, verify the hosted migration history and run
`npm exec supabase -- db push --remote --dry-run` from a machine that can reach
the hosted database. Review every pending migration: the workflow applies all
pending files in timestamp order after a successful dry run. Do not edit the
remote schema directly or run a manual push at the same time as the workflow.

### Deploy the teacher pilot to the linked hosted project

For a manual deployment or recovery, the repository can also be linked from a
developer machine. Run from the repository root:

```sh
npm exec supabase -- login
npm exec supabase -- link --project-ref ofdrevkaeknecspfhhka
npm exec supabase -- db push --remote
npm exec supabase -- functions deploy --remote=ofdrevkaeknecspfhhka
```

Apply the migrations before deploying the Edge Functions. The functions cannot
succeed until their SQL functions and tables exist. After deployment:

```sh
npm exec supabase -- db diff --remote
```

The hosted Supabase Auth project must also have:

- email confirmations enabled;
- Site URL `https://mithx1.github.io/teacher/`;
- that same URL in the redirect allow-list;
- a configured production SMTP sender;
- rate limits and signup settings reviewed in the Supabase dashboard.

### Free-tier guardrails

Check the hosted usage page before a pilot and after any load test. The current
Free plan includes 500 MB of database storage, 5 GB of uncached egress, 50,000
monthly active users, 500,000 Edge Function invocations and 200 concurrent
Realtime connections. Free projects pause after one week of inactivity and do
not include automatic backups. Recheck these values at
<https://supabase.com/pricing> before a production pilot.

The 60-connection value shown by Supabase is the Micro instance's direct
Postgres ceiling. A peak of 14/60 is 23% and is not itself an immediate problem.
The application's Edge Functions call Supabase Auth and PostgREST over HTTP
rather than holding direct database clients; those platform services still use
database connections. Auth currently receives an allocation of 10 connections,
which is not reserved and is returned after its short idle period.
Connection-management tuning requires a paid plan.

Application guards now bound browser requests including their response bodies to
15 seconds, stop Edge Function service calls after 10 seconds, coalesce duplicate
concurrent profile and workspace-list reads, do not automatically retry
rate-limited requests, and apply a one-minute browser cooldown to duplicate
signup, confirmation and recovery emails. Workspace data reloads are never
coalesced: a reload after a write must start a fresh read. Supabase remains the
authoritative Auth rate limiter. Realtime is disabled in local development;
verify the hosted project's settings separately.

A timed-out or disconnected write may still finish in the database even after
the browser or Edge Function stops waiting. The app warns that its outcome is
unknown; wait, refresh, and check the result before retrying. A refresh alone
cannot guarantee that a still-running write has finished.

Review Auth Attack Protection before real users. Captcha is currently disabled
and requires a provider plus frontend integration. Leaked-password protection
and several session controls require a paid plan.

The GitHub repository also needs Actions variables named
`VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. Use the hosted
project's public values. After these values, the migration, and the functions
are ready, push the code to `main` so the existing Pages workflow deploys the
frontend.

Do not deploy with real student data until those settings and the production
privacy requirements in `docs/mvp-scope.md` are complete.

### Use the production page

Open `/#/production`.

1. Create a test account and complete the project's confirmation flow.
2. Use **Forgot password?** on the sign-in form to request a recovery email; follow
   its link to set a new password.
3. Sign in.
4. The backend provisions/maps the application user and first workspace.
5. Select **Open my classes**.
6. Add a class. A provisioned school admin adds a synthetic roster; then add an
   assessment and enter scores.
7. Refresh and confirm the normalized records are still present.

### Link an existing synthetic student for sign-in

This is an operator-only workflow for the synthetic-data pilot, not real
student onboarding. A roster entry stores the student's class data but is not
an Auth login. Public sign-up cannot link an existing roster entry, and the
pilot does not send student invitations.

1. In the teacher workspace, confirm the synthetic student is on a class roster
   and note the test email. Use invented names, grades, and addresses only.
2. In the same Supabase project's **Authentication > Users**, create an Auth
   user with the matching email and a temporary password, or use an account
   whose creation and control you have verified. Copy that user's **User UID**.
   The Auth account must be confirmed. In this pilot, an operator may confirm a
   test account manually; addresses such as `example.com` cannot receive email.
3. In the same project's **SQL Editor**, run the query below after replacing
   `YOUR_PROJECT_URL` with the project's Supabase URL, such as
   `https://YOUR_PROJECT_REF.supabase.co`, and `AUTH_USER_UID` with the UID
   copied for this student. Use the URL without a trailing slash. Check both
   values for every student.

   ```sql
   select public.link_synthetic_student_identity(
     'YOUR_PROJECT_URL/auth/v1',
     a.id::text,
     a.email,
     p.display_name
   )
   from auth.users a
   join public.app_users p on lower(p.email) = lower(a.email)
   where a.id = 'AUTH_USER_UID'::uuid
     and a.email_confirmed_at is not null
     and p.is_synthetic_profile = true
     and p.auth_subject is null;
   ```

   Despite starting with `select`, this query **updates the roster profile**.
   It links one account and preserves the existing student ID and class data.
   A successful link returns one JSON row. Do not share its contents or the
   temporary password in logs or chat.
4. Sign in with the student's Auth email and password. If already signed in,
   sign out and back in to reload the profile. The student sees only their own
   released grades and feedback.

Run the link once per student, not once per login. If the query returns zero
rows, no link was made: check the project and UID, matching email, Auth
confirmation, and whether the roster profile is still synthetic and unlinked.
An already-linked student will also return zero rows. The function raises
`account_invite_required` if the profile is not a student roster member.

Pilot email confirmation can be disabled, so an email match alone does **not**
prove who controls an account. Never link an account just because its email
matches; verify that the operator created or controls the intended test account.
Do not use this workflow for real students or put passwords or service-role
keys in frontend code or documentation.

### Manage synthetic student profiles

The pilot school admin is provisioned by a trusted operator as described in
[ADR-021](adr/0021-teacher-attendance-edits-and-school-admin.md). Sign in as
that admin to import synthetic students into a class, select an existing school
student for another class, and edit profile and medical details. Teachers see
profiles only through classes in which the students are enrolled.
The profile migration backfills existing rosters and stops if one student is
already enrolled across different schools; reconcile such records before
applying it.

Each condition needs at least one synthetic PDF, JPEG or PNG document, no more
than 5 MB each. Additional documents may be added, replaced or removed, but a
condition must retain one. The pilot stores these files privately in PostgreSQL;
this is not approved storage for real medical records. Do not enter real data.

### Set up a principal

This is an operator-only step for the synthetic-data pilot. Teachers cannot
submit a behavior referral until the school has a principal.

1. Create the principal's test account through `/#/production` and sign in once
   so the application profile exists. Use an account you control, separate from
   the teacher and school admin accounts.
2. In the same project's **SQL Editor**, run this after replacing
   `AUTH_USER_UID` with the account's **User UID**:

   ```sql
   insert into public.school_members (school_id, user_id, role)
   select '10000000-0000-4000-8000-000000000021', p.id, 'principal'
   from public.app_users p
   where p.auth_subject = 'AUTH_USER_UID'
   returning user_id;
   ```

3. One returned row means the role was added. Zero rows means the profile was
   not found. A unique-constraint error means the school already has a principal
   or the account already has a school role.
4. Sign out and back in as the principal. The app opens `/#/principal`.

## State, conflicts, and resets

- `localStorage` key: `gradebook-demo-v3`
- Auth session: `sessionStorage` key `gradebook-production-auth`
- Signed-in teacher writes: one focused Edge Function operation, then a local
  update or a normalized workspace reload for structural changes
- A repeated class or assessment operation must use the same creation details.
  If they changed after an uncertain request, refresh and check whether the
  earlier change was saved before trying again.
- Reset demo: replaces only unsigned browser demo state
- Sign-out: restores the unsigned browser demo instead of copying production
  records into `localStorage`

Do not clear local storage as a general troubleshooting step without warning a
developer that their fake prototype edits may be lost.

## Security checklist for production changes

- No service-role key or database credential in frontend code or `VITE_*`
  variables.
- Resolve the actor from a verified token; never trust a user or role supplied
  by the request body.
- Check workspace, class, enrollment, release, and role rules on the server.
- Keep score changes and audit entries in one transaction.
- Add a database test for each invariant.
- Validate request body size, allowed fields, UUIDs, numeric ranges, and text
  lengths at the boundary.
- Preserve student-only and released-only filtering on production read paths.
- Treat logs and error responses as untrusted: do not expose student data.

## Documentation maintenance

Update `docs/architecture.md` when a boundary, request flow, persistence mode,
or schema relationship changes. Update an ADR for a material accepted decision;
do not put policy decisions only in code comments. Keep `README.md` as the
short entry point rather than a full backend manual.

