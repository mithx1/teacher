# Gradebook prototype

A clickable prototype of a web gradebook for teachers and students at Philippine private high schools.
**It uses fake data only.** There's no backend and no real sign-in, and everything is stored in your browser.

**Live demo:** https://mithx1.github.io/teacher/

## What to try

1. **Teacher view:** open *Mathematics 9 – Rizal*.
   - Release a draft assessment, or open one and enter scores and comments.
   - Turn on automatic release.
   - Paste a roster on the **Roster** tab (use *Fill with sample rows*).
   - View the grading scheme.
2. **Student view:** switch *View as → Student* (Juan Dela Cruz) and look at:
   - the running grade, "so far, based on N of M assessments"
   - "How is this calculated?"
   - "New" and "Updated" markers, and teacher comments
   - **View my attendance** for the day's schedule and Juan's recorded status
3. Change a released score as the teacher, then check the student's "Updated" marker.
4. **Attendance:** open the Attendance tab for a class.
   - Record Present, Tardy or Absent by scheduled period.
   - Switch the teacher to *Mr. Santos* and open English to see Maria's earlier absence in Mathematics.
   - The sample schedule is Monday 30 November 2026.
5. **Reset demo** restores the sample data.

The DepEd-style grading values are **unverified placeholders** (see [ADR-004](docs/adr/0004-grading-model-configurable-weighted-categories.md)).

## Run locally

Requires Node 24 (see `.nvmrc`).

```sh
npm install
npm run dev      # http://localhost:5173
npm test         # grading engine, roster import and route smoke tests
npm run build    # type-check + production build into dist/
```

Pushing to `main` runs the tests and deploys to GitHub Pages through GitHub Actions.

## Production connection development slice

The repository also contains an optional, development-only connection to Supabase:

- `supabase/migrations/`: versioned PostgreSQL migrations
- `db/dev/`: development seed scripts
- `supabase/functions/`: protected backend functions
- `#/production`: browser sign-in, full demo autosave, and a one-score relational API test

The main route remains the fake-data demo. `#/production` is the separate
development integration test. Copy `.env.example` to `.env.local` and fill in the public Supabase URL and
publishable key. Never put the database password or service-role key in frontend
environment files. GitHub Pages receives the same public values through repository
Actions variables; the publishable key is intentionally exposed to browser code.

The production flow uses Supabase Auth only for identity. Confirmed users receive an
application profile and first workspace on their first authenticated request. Gradebook data is read and
written through the Edge Functions, which verify the session and resolve the
application user before calling PostgreSQL functions. Once signed in, the complete
browser demo state is autosaved to the authenticated teacher's first workspace.
This is intentionally dev data: the snapshot contains fake attendance and principal
referral experiments and is separate from the relational score endpoint.

The browser depends on the small `src/api/` boundary rather than database-specific
client code. To change databases later, replace that adapter, the authenticated
workspace-state endpoint, and the SQL functions while leaving the React state and
screens unchanged.

## Project docs

- [AI assistant guidance](AGENTS.md)
- [MVP scope](docs/mvp-scope.md)
- [Architecture Decision Records](docs/adr/README.md), including the prototype-only attendance and shared-teacher decision in [ADR-014](docs/adr/0014-scheduled-period-attendance.md)

## Code map

- `src/grading/`: framework-independent grading engine (exact decimals, unit-tested). This is meant to carry over to the MVP.
- `src/data/`: demo data, the in-browser store, and read models (student selectors return only released data).
- `src/pages/`: teacher and student screens (React + React Aria Components).
