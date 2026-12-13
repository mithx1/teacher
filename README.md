# Gradebook prototype

A React + TypeScript gradebook prototype for teachers and students at Philippine
private high schools.

> **Do not enter real student data.** The main application is a fake-data
> prototype. Its browser state is stored in `localStorage`; an optional
> development-only Supabase integration can sync that state to an authenticated
> test workspace.

[Live demo](https://mithx1.github.io/teacher/)

## Start here

Requirements: Node 24 (see `.nvmrc`).

```sh
npm ci
npm run dev
```

Open <http://localhost:5173>. The prototype does not require Supabase for its
teacher, student, attendance, or referral screens.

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

The separate `#/production` page can create a **development Supabase account**
when signup is enabled for the configured hosted project. It is not a public
production gradebook service:

- use test information only, not real student names, grades, attendance, or
  behavior records;
- a signup may require email confirmation, depending on the hosted Auth
  configuration;
- the hosted Auth Site URL and redirect allow-list must point to the app, as
  described in [the development guide](docs/development.md#run-the-browser-against-supabase);
- newly confirmed users receive a test application profile and development
  workspace;
- changes made after sign-in can sync to that development project's database;
- backups, privacy controls, recovery, retention, and production operations have
  not been approved for real users.

For now, open the live page as a product demo. Do not rely on the registration
flow as a working service for a school or students.

### What a new demo account gets

The current flow is:

1. Your friend opens `#/production` and creates a test account with a personal
   email address.
2. She confirms the email if the hosted Auth project requires confirmation,
   then signs in.
3. The backend provisions an application profile and a development workspace.
4. The React app already contains the bundled fake state, including example
   classes, students, assessments, grades, attendance, and referrals. It is
   **not a blank workspace**.
5. If that development workspace has no saved snapshot yet, the app saves the
   current browser state to the database. A later login can restore that saved
   snapshot.

This means the friend can explore immediately using the sample data. There is
currently no “start from blank” or “delete sample data” workflow.

When she adds students through the teacher **Roster** screen, those additions
are added to the fake `DemoState` and, once signed in, are included in the full
autosaved JSON snapshot. After autosave finishes, a later login can retain
those additions.

Important limits:

- A roster entry is not a Supabase student account.
- Roster import does not currently send an invitation email.
- The student role switch is a simulation and does not sign in as that roster
  student.
- Production relational tables are not populated by demo roster import.
- Logging in from a different browser can show a conflict if that browser's
  demo snapshot differs from the database snapshot. The user must choose
  **Use database copy** or **Keep browser copy**.
- The relational score tester on `#/production` only works when that
  workspace already has normalized seeded classes, enrollments, and
  assessments; a newly provisioned workspace is not pre-seeded for that test.

In short: the current live flow is suitable for showing the interface and
retaining prototype edits, but it is not yet a teacher onboarding flow for
real classes and student logins.

## What to try

1. **Teacher:** open **Mathematics 9 - Rizal**.
   - Create or release an assessment.
   - Enter scores and comments.
   - Enable automatic release.
   - Paste students on **Roster** (or use **Fill with sample rows**).
   - Inspect the grading scheme and grade breakdown.
2. **Student:** switch **View as** to **Student**.
   - Inspect the running grade and “so far, based on N of M assessments”.
   - Open **How is this calculated?**.
   - Look for **New** and **Updated** markers.
   - View the student schedule and attendance.
3. **Corrections:** update a released score as the teacher, then return to the
   student view. The score is marked **Updated**.
4. **Attendance:** mark a scheduled occurrence Present, Tardy, or Absent.
   Switch to **Mr. Santos** to see how a later teacher receives attendance
   context from an earlier class.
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
    Store -. signed-in optional sync .-> API["src/api adapters"]
    API --> Edge["Supabase Edge Functions"]
    Edge --> SQL["PostgreSQL functions and tables"]
```

See [Architecture](docs/architecture.md) for the request flow, data model,
security boundary, and sync conflict rules. See
[Development guide](docs/development.md) for setup, Supabase, testing, and
common change paths.

## Prototype and production-slice distinction

The project currently contains two persistence experiments:

1. **Prototype state:** the complete `DemoState` object. It always saves to
   browser `localStorage`; after a Supabase sign-in it also autosaves as a
   workspace JSON snapshot.
2. **Relational score slice:** `#/production` can call a protected `save-score`
   endpoint. That path uses normalized PostgreSQL records and writes a score
   plus its audit event transactionally.

The role switch in the header is only a simulation. It is not authentication or
authorization. Do not treat either persistence experiment as ready for real
student records.

### Database save status by feature

“Demo snapshot” means the complete version-3 browser state is saved as one JSON
document in `workspace_state_snapshots`. “Relational” means the feature writes
purpose-built database rows through the normalized production schema.

| Feature or record | Saved in browser | Saved to demo snapshot after sign-in | Saved relationally |
|---|:---:|:---:|:---:|
| Simulated role and selected teacher/student | Yes | Yes | No |
| Teacher roster changes in the demo | Yes | Yes | No |
| Newly added demo assessments | Yes | Yes | No |
| Demo scores and comments | Yes | Yes | No |
| Draft/released and automatic-release state | Yes | Yes | No |
| Student New/Updated read state | Yes | Yes | No |
| Scheduled attendance | Yes | Yes | No |
| Behavior referrals and stage history | Yes | Yes | No |
| Supabase Auth account/session | Session in browser | Supabase Auth database | N/A |
| Application profile and first development workspace | No | No | Yes |
| Workspace/class/assessment data used by `#/production` | No | No | Yes, after development seeding |
| Score submitted from the relational tester | No | No | Yes, with audit event |

The main demo screens read and write the browser store. Their changes only
reach the database as part of the whole snapshot when database sync is active.
The relational `#/production` score tester does not update the main demo's
score state.

Not yet connected to persistence:

- student invitation emails or independent student logins
- creating real normalized classes, rosters, or assessments from the demo UI
- saving attendance or behavior referrals in normalized production tables
- production grade-release, quarter-lock, export, account-recovery, and
  notification workflows

When deciding whether something “is in the database,” first distinguish the
development JSON snapshot from a normalized feature implementation. The
snapshot is useful for demo continuity but is not the production model.

## Production connection

The `#/production` route demonstrates sign-up/sign-in, profile provisioning,
workspace discovery, conflict-aware snapshot autosave, and a one-score database
write.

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

Successful builds on `main` deploy `dist/` to GitHub Pages. Vite uses a relative
base path and the application uses hash routing, so it can run under
`/teacher/` without server rewrite rules.

## Product and architecture decisions

- [MVP scope](docs/mvp-scope.md)
- [ADR index](docs/adr/README.md)
- [AI assistant guidance](AGENTS.md)

Start with ADRs 004-010 for product behavior, ADRs 012-013 for the prototype
architecture, and ADRs 016-017 for the Supabase production slice.
