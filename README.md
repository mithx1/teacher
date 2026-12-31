# Gradebook prototype

A React + TypeScript gradebook prototype for teachers and students at Philippine
private high schools.

> **Do not enter real student data.** Unsigned visitors use a fake-data
> prototype stored in `localStorage`. The signed-in teacher pilot uses
> normalized Supabase records, but is still limited to synthetic data.

[Live demo](https://mithx1.github.io/teacher/)

## Start here

Requirements: Node 24 (see `.nvmrc`).

```sh
npm ci
npm run dev
```

Open <http://localhost:5173>. The prototype does not require Supabase for its
teacher, student, attendance, or referral screens. The teacher pilot requires
the configured Supabase project.

```sh
npm test         # React, reducer, selector, grading, and import tests
npm run typecheck
npm run build    # type-check and build into dist/
```

## Dependencies

Application dependencies:

| Package | Version | Purpose |
|---|---:|---|
| React | 19.3.1 | UI rendering |
| React DOM | 19.3.1 | Browser application entry point |
| React Router | 8.5.2 | Hash-based client routing |
| React Aria Components | 1.22.1 | Accessible form and interaction primitives |
| Big.js | 7.0.1 | Exact decimal grade calculations |

Development tools:

| Tool | Version | Purpose |
|---|---:|---|
| TypeScript | 7.0.2 | Static type checking |
| Vite | 8.3.8 | Development server and production build |
| Vitest | 5.1.1 | Frontend and domain tests |
| Happy DOM | 21.0.4 | Interactive frontend tests |
| Deno 2 | CI-managed | Edge Function tests and type checking |
| Supabase CLI 3.6.0 | Development dependency | Local database and database tests |

The browser does not install the Supabase JavaScript SDK or query database
tables directly. It calls Supabase Auth and Edge Function HTTP endpoints through
the small adapters in `src/api/`.

Package versions are locked in `package-lock.json`; CI installs them with
`npm ci`.

## Can I register and use the live link?

You can use the fake-data demo at
<https://mithx1.github.io/teacher/> without registering.

The `#/production` page can create a **development Supabase teacher account**
when signup is enabled for the configured hosted project. It is a synthetic-data
pilot, not a public production gradebook service:

- use test information and documents only, not real student names, grades,
  attendance, behavior or medical records;
- roster emails must use `example.com`, `example.net`, `example.org`, or a
  domain ending in `.test`, `.invalid`, or `.example`;
- email confirmation is turned off during the synthetic-data pilot
  ([ADR-019](docs/adr/0019-pilot-signup-without-email-confirmation.md)), so a
  new account is signed in right away;
- the hosted Auth Site URL and redirect allow-list must point to the app, as
  described in [the development guide](docs/development.md#run-the-browser-against-supabase);
- newly confirmed users receive a test application profile and development
  workspace;
- after sign-in, the teacher can create classes and assessments and enter scores;
  an operator-provisioned school admin manages synthetic students and rosters;
- backups, privacy controls, recovery, retention, and production operations have
  not been approved for real users.

For now, use the live link with invented names and grades only. Temporary
student sign-in is limited to operator-linked synthetic roster rows. Invitation
delivery, guardian access, and official school record workflows are not enabled.

### What a new demo account gets

The current flow is:

1. Your friend opens `#/production` and creates a test account with a test
   email address.
2. She is signed in immediately (email confirmation is off during the pilot).
3. The backend provisions an application profile and a development workspace.
4. She selects **Open my classes** and sees only her authorized workspace.
5. She creates a class; the school admin adds synthetic students to its roster.
   She creates an assessment and enters scores. Score and release changes update locally after the server
   confirms them; structural changes reload the normalized workspace.

Important limits:

- A roster entry is a development application record, not a Supabase student
  account.
- Roster import does not send invitation email. Existing synthetic roster rows
  can only be linked to temporary student logins by a project operator; see
  [the development guide](docs/development.md#link-an-existing-synthetic-student-for-sign-in).
- The admin can complete student profiles and attach synthetic documents to
  medical conditions. Teachers can view profiles for their own enrolled
  students but cannot edit them. This is not approved for real medical data.
- Public sign-up cannot claim or link to an existing synthetic student row.
- The unsigned **View as Student** switch is only a simulation. Operator-linked
  synthetic students can sign in to view released grades; roster invitations
  are not enabled.
- The pilot saves scheduled attendance for the teacher's own classes. It does
  not share attendance between teachers or provide a student attendance view.
- Behavior referrals need an operator-provisioned principal; see
  [the development guide](docs/development.md#set-up-a-principal). Nothing is
  sent to guardians, and urgent cases still need a call or an escort.
- Sign-out restores the unsigned browser demo without copying pilot records to
  `localStorage`.

In short: the signed-in flow can validate the teacher gradebook workflow and
temporary synthetic student grades, but it is not approved for real classes or
real student accounts.

## What to try

1. **Teacher:** open **Mathematics 9 - Rizal**.
   - Create or release an assessment.
   - Enter scores and comments.
   - Enable automatic release.
   - On **Roster**, type students into the table (Enter adds a row), or paste many rows (optionally use **Fill with sample rows**), then select **Add students**.
   - Inspect the grading scheme and grade breakdown.
2. **Student:** switch **View as** to **Student**.
   - Inspect the running grade and “so far, based on N of M assessments”.
   - Open **How is this calculated?**.
   - Look for **New** and **Updated** markers.
   - View the student schedule and attendance.
3. **Corrections:** update a released score as the teacher, then return to the
   student view. The score is marked **Updated**.
4. **Demo attendance:** mark a scheduled occurrence Present, Tardy, or Absent.
   Switch to **Mr. Santos** to see how a later teacher receives attendance
   context from an earlier class.
   In the signed-in pilot, set a class room and recurring period first, then
   select a date and record attendance for that class. Periods with attendance
   and the room cannot be changed afterwards; "Mark unmarked present" leaves
   existing entries alone. Attendance can be marked only within the class term;
   clearing a mistaken mark returns it to Not marked without unlocking the room
   or period.
5. **Principal:** review the behavior-referral workflow and its audit trail.
6. **Reset demo** restores the sample state.

The DepEd-style grading values are **unverified placeholders**. See
[ADR-004](docs/adr/0004-grading-model-configurable-weighted-categories.md).

## Repository map

| Path | Responsibility |
|---|---|
| `src/App.tsx` | Hash routes and page composition |
| `src/pages/` | Teacher, student, principal, and production-connection screens |
| `src/components/` | Shared layout and grade/referral presentation |
| `src/data/store.tsx` | Prototype state, reducer, local persistence, and optional database sync |
| `src/data/selectors.ts` | UI read models, including student-only released-grade filtering |
| `src/data/demoData.ts` | Fake school, teachers, students, classes, and records |
| `src/grading/` | Framework-independent grade calculation using exact decimals |
| `src/api/` | Browser adapters for Supabase Auth and Edge Functions |
| `supabase/functions/` | Authenticated HTTP boundary implemented as Deno Edge Functions |
| `supabase/migrations/` | PostgreSQL tables, constraints, RPC functions, and authorization rules |
| `supabase/tests/` | Database authorization and relationship tests |
| `docs/adr/` | Accepted architecture and product decisions |
| `.github/workflows/deploy.yml` | Tests, local Supabase checks, build, and GitHub Pages deployment |

```mermaid
flowchart LR
    UI["React pages"] --> Store["StoreProvider + reducer"]
    UI --> Selectors["Selectors / read models"]
    Store --> Browser["localStorage"]
    Selectors --> Grading["Pure grading engine"]
    Store -. signed-in focused operations .-> API["src/api adapters"]
    API --> Edge["Supabase Edge Functions"]
    Edge --> SQL["PostgreSQL functions and tables"]
```

See [Architecture](docs/architecture.md) for the request flow, data model,
security boundary, and persistence rules. See
[Development guide](docs/development.md) for setup, Supabase, testing, and
common change paths.

## Prototype and production-slice distinction

The project contains two distinct modes:

1. **Unsigned prototype:** the complete `DemoState` object saves to browser
   `localStorage`.
2. **Signed-in teacher pilot:** focused API operations write normalized
   workspaces, classes, synthetic roster entries, assessments and scores. Score
   writes and audit events commit in one transaction.

The role switch in the header is only a simulation. It is not authentication or
authorization. Do not treat either mode as ready for real student records.

### Database save status by feature

| Feature or record | Unsigned browser demo | Signed-in teacher pilot |
|---|:---:|:---:|
| Teacher roster | Browser only, teacher-managed | Admin-managed normalized database records; teacher view-only |
| Student profiles and medical documents | Not available | Admin-managed synthetic data; enrolled teachers can view |
| Classes and assessments | Browser only | Normalized database records |
| Scores and comments | Browser only | Normalized database records with audit events |
| Draft/released and automatic release | Browser only | Normalized database records |
| Student New/Updated read state | Browser simulation only | Seen timestamps persisted for linked synthetic students |
| Scheduled attendance | Browser only, simulated sharing | Teacher's own classes, normalized database records |
| Behavior referrals | Browser only | Teacher's own reports and the principal's cases, normalized database records |
| Supabase Auth account/session | N/A | Session + application profile |

Not yet connected to persistence:

- student invitation emails or self-service account linking
- cross-teacher or student attendance access
- guardian notification of behavior referrals
- production grade-release, quarter-lock, export, and
  notification workflows

## Production connection

The `#/production` route provides sign-up/sign-in, password recovery, profile
provisioning, workspace discovery, and entry into the normalized teacher workflow.

Copy `.env.example` to `.env.local` and provide:

```dotenv
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<publishable-key>
```

Only public values belong in Vite environment variables. Never put a database
password or `service_role` key in `.env.local`; the Edge Functions receive their
server-only values from Supabase.

For local Supabase commands and the backend request flow, follow the
[development guide](docs/development.md#supabase-development).

## Deployment

Pushes and pull requests run:

1. `npm test`
2. Deno tests for Edge Function input validation
3. `deno check` for Edge Functions
4. A local Supabase database start and `npm exec supabase -- test db`
5. `npm run build`

Successful checks on `main` first apply pending Supabase migrations, then deploy
`dist/` to GitHub Pages. Configure `SUPABASE_ACCESS_TOKEN` and
`SUPABASE_DB_PASSWORD` as GitHub Actions secrets and `SUPABASE_PROJECT_ID` as an
Actions variable. The migration job does not run on pull requests. See the
[development guide](docs/development.md#deploy-migrations-from-github-actions)
before enabling the first hosted migration push.

Vite uses a relative base path and the application uses hash routing, so it can
run under `/teacher/` without server rewrite rules.

## Product and architecture decisions

- [MVP scope](docs/mvp-scope.md)
- [ADR index](docs/adr/README.md)
- [AI assistant guidance](AGENTS.md)

Start with ADRs 004-010 for product behavior, ADRs 012-013 for the prototype
architecture, and ADRs 016-017 for the Supabase production slice.
