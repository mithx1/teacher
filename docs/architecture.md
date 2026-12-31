# Architecture

This document describes the repository as it exists today. It separates the
clickable prototype from the development-only Supabase integration and highlights
the boundaries that must remain enforceable before real student data is accepted.

## System context

```mermaid
flowchart TB
    Teacher["Teacher / student / principal developer"] --> Browser["Static React app"]
    Browser --> Local["Browser localStorage"]
    Browser --> Auth["Supabase Auth"]
    Browser --> Functions["Supabase Edge Functions"]
    Functions --> PostgreSQL["Supabase PostgreSQL"]
    Functions --> Auth
    CI["GitHub Actions"] --> Tests["Frontend + Deno + database tests"]
    CI --> Pages["GitHub Pages"]
    Pages --> Browser
```

The static application, GitHub Pages, local browser storage, Supabase Auth,
Edge Functions, and PostgreSQL are independent deployment pieces. The frontend
contains only the public Supabase URL and publishable key. Database credentials
exist only in the Supabase function environment.

## Frontend structure

`main.tsx` mounts one `StoreProvider` above the hash router. Every page reads
and changes the same `DemoState` through `useStore()`.

```mermaid
flowchart TD
    Main["src/main.tsx"] --> Provider["StoreProvider"]
    Provider --> State["DemoState + reducer"]
    Provider --> Save["Local demo or normalized production data"]
    Provider --> Router["HashRouter / App routes"]
    Router --> Layout["Shared layout"]
    Layout --> Pages["Role-specific pages"]
    Pages --> Selectors["selectors.ts"]
    Pages --> Actions["dispatch(Action)"]
    Selectors --> Engine["grading/engine.ts"]
    Actions --> State
```

### State ownership

`DemoState` is the prototype's typed in-memory model and denormalized-on-disk
snapshot.
It includes:

- the simulated role and selected teacher/student
- teachers, students, classes, schedules, and grading periods
- assessments and scores
- read-state markers
- scheduled attendance records
- behavior referrals and their event history

Mutations enter through the typed reducer actions in `store.tsx`. The reducer
holds behavior such as release-on-save, correction markers, roster deduplication,
attendance updates, and referral stage transitions.

Selectors are read models rather than direct storage access. In particular,
student grade selectors remove unreleased assessments before grade calculation.
That filtering is correct for the prototype UI but must also be independently
enforced by a production server.

### Routes

```mermaid
flowchart LR
    Root["/"] --> TeacherHome["/teacher"]
    Root --> StudentHome["/student"]
    TeacherHome --> Behavior["/teacher/behavior"]
    TeacherHome --> Class["/teacher/classes/:classId"]
    Class --> Assessment["/assessments/:assessmentId"]
    Class --> Attendance["/attendance"]
    Class --> Roster["/roster"]
    Class --> Scheme["/scheme"]
    StudentHome --> StudentClass["/student/classes/:classId"]
    StudentHome --> StudentAttendance["/student/attendance"]
    Root --> Principal["/principal"]
    Root --> Production["/production"]
    Root --> ResetPassword["/reset-password"]
```

Hash routing avoids requiring rewrite rules from a static host. Vite's relative
`base` allows the build to run from a GitHub Pages repository path.

## Grading engine

`src/grading` intentionally has no React, browser-storage, or database imports.
Its inputs are:

- a grading scheme
- assessments for the requested period
- scores keyed by assessment ID

The engine uses `big.js` for decimal arithmetic. It:

1. validates points and category references
2. totals earned and possible points per category
3. excludes categories with no scored assessments
4. proportionally rescales the remaining category weights
5. applies the configured transmutation table and descriptor
6. reports the full category breakdown and unscored assessments

Teacher read models pass draft and released assessments. Student read models
pass released assessments only. Tests cover arithmetic and boundary behavior
without mounting React.

## Persistence modes

### Browser-only mode

```mermaid
sequenceDiagram
    participant Page
    participant Store
    participant Validation
    participant Storage as localStorage

    Page->>Store: dispatch(Action)
    Store->>Store: reducer creates next DemoState
    Store->>Storage: persist JSON
    Note over Store,Storage: State is still usable if storage fails
    Store-->>Page: render latest state
```

At startup, the store parses and validates a version-3 snapshot. Corrupt data
falls back to fresh demo data. A storage failure is visible in the layout and
does not crash the UI.

### Signed-in teacher pilot

After sign-in, `StoreProvider` loads normalized workspace records through one
application-owned endpoint and maps them into the existing teacher read models:

```mermaid
sequenceDiagram
    participant Store
    participant API as src/api/production
    participant Function as teacher-operations
    participant DB as PostgreSQL RPC

    Store->>API: load workspaces
    Store->>API: GET teacher-operations
    API->>Function: bearer token
    Function->>Function: resolve and authorize app user
    Function->>DB: load_teacher_workspace
    DB-->>Function: authorized normalized records
    Function-->>Store: workspace, classes, roster, assessments and scores
```

Teacher screens call focused operations for class, assessment, release,
auto-release and score changes. Score, release, and auto-release responses update
the current state directly. Structural changes reload the authorized workspace;
a reload failure is reported separately from a successful write. The school admin
manages synthetic roster entries through `pilot-students`; operator-linked
synthetic students can authenticate, but invitations are not sent.
Class and assessment creation sends an operation ID so a lost HTTP response can
be retried without creating a duplicate record. Score and release responses carry
the authoritative database timestamps used by the browser.

## Backend boundary

The browser does not query Supabase tables directly. `src/api` is the only
frontend boundary that knows the Auth and function URLs.

```mermaid
flowchart LR
    Browser["Browser"] -->|"access token"| Function["Edge Function"]
    Function -->|"service credential, server-only"| Rest["Supabase REST / RPC"]
    Rest --> RPC["SECURITY DEFINER SQL function"]
    RPC --> Tables["RLS-enabled tables"]
```

Every protected function:

1. checks the allowed request origin for CORS/browser requests
2. validates the HTTP method
3. resolves the Supabase bearer token to an `app_users` row
4. reads a bounded request body, then validates and normalizes its input
5. calls a narrowly scoped PostgreSQL function with `actor_user_id`
6. returns a bounded application response

The database functions accept an application user ID from the trusted Edge
Function and still enforce workspace, teacher, enrollment, and relationship
rules. The browser cannot directly execute these RPCs because execute grants are
limited to the server role.

### Endpoints

| Endpoint | Purpose |
|---|---|
| `me` | Return the authenticated application profile and provision the first confirmed user/workspace when needed |
| `workspaces` | Return workspaces/classes/assessments the teacher may test |
| `save-score` | Validate and transactionally save a normalized score plus audit event |
| `teacher-operations` | Load a normalized teacher workspace and perform class, assessment and synthetic pilot attendance operations |
| `pilot-students` | Admin roster and profile management; class-scoped teacher profile and document reads |
| `behavior-referrals` | Submit, list, and act on behavior referrals for the reporting teacher or the school principal; tell a student only whether to go to the office |
| `student-data` | Load released grades and persisted seen timestamps for the linked synthetic student |
| `student-read-state` | Persist seen timestamps for released assessments visible to the linked student |

## Relational data model

The normalized schema implements the production score slice and the synthetic-data
teacher attendance, student profiles and behavior-referral pilots. Synthetic
medical documents are stored privately in PostgreSQL and accessed only through
authorized operations; this pilot implementation does not decide production
medical storage or approve real data.

```mermaid
erDiagram
    APP_USERS ||--o{ WORKSPACES : owns
    APP_USERS ||--o{ WORKSPACE_MEMBERS : joins
    WORKSPACES ||--o{ WORKSPACE_MEMBERS : has
    WORKSPACES ||--o{ SCHOOL_YEARS : contains
    SCHOOL_YEARS ||--o{ TERMS : has
    TERMS ||--o{ GRADING_PERIODS : has
    WORKSPACES ||--o{ CLASSES : contains
    TERMS ||--o{ CLASSES : schedules
    APP_USERS ||--o{ CLASSES : teaches
    CLASSES ||--o{ CLASS_ENROLLMENTS : has
    APP_USERS ||--o{ CLASS_ENROLLMENTS : enrolled_as
    CLASSES ||--o{ ASSESSMENTS : has
    CLASSES ||--o{ CLASS_SCHEDULES : has
    CLASS_SCHEDULES ||--o{ PERIOD_ATTENDANCE : receives
    APP_USERS ||--o{ PERIOD_ATTENDANCE : marks
    CLASSES ||--o{ BEHAVIOR_REFERRALS : has
    APP_USERS ||--o{ BEHAVIOR_REFERRALS : reported_in
    BEHAVIOR_REFERRALS ||--|{ BEHAVIOR_REFERRAL_EVENTS : records
    GRADING_PERIODS ||--o{ ASSESSMENTS : groups
    ASSESSMENTS ||--o{ SCORES : receives
    APP_USERS ||--o{ SCORES : receives
    ASSESSMENTS ||--o{ SCORE_AUDIT_EVENTS : records
    APP_USERS ||--o{ SCORE_AUDIT_EVENTS : acts_on
    WORKSPACES ||--o{ GRADE_AUDIT_EVENTS : records
    APP_USERS ||--o{ GRADE_AUDIT_EVENTS : acts_on
```

Key safeguards in SQL:

- same-workspace relationships are enforced by triggers
- a score writer must be the assessment's class teacher
- a scored student must be actively enrolled in the class
- score points cannot exceed the assessment maximum
- score audit events are append-only
- assessment creation, release, and auto-release changes are append-only
- a score and audit event commit in the same transaction
- behavior-referral tables have no direct API-role access; database functions
  return only what the teacher, principal, or student may see
- behavior-referral events are append-only
- all application tables have row-level security enabled
- business RPC functions are executable by the service role, not by public roles

## Score save flow

```mermaid
sequenceDiagram
    participant Page as ProductionPage
    participant API as src/api/production
    participant Edge as save-score function
    participant DB as save_score RPC

    Page->>API: saveProductionScore
    API->>API: refresh token if near expiry
    API->>Edge: POST with bearer token and score JSON
    Edge->>Edge: resolve app user + validate input
    Edge->>DB: actor_user_id + assessment/student IDs
    DB->>DB: lock assessment and existing score
    DB->>DB: check teacher, workspace, enrollment, range
    DB->>DB: upsert score
    DB->>DB: insert audit event
    DB-->>Edge: saved score
    Edge-->>Page: success response
    Page->>Page: update the current score locally
```

## CI and deployment

```mermaid
flowchart LR
    Push["Push or pull request"] --> Install["npm ci"]
    Install --> FrontendTests["Vitest"]
    FrontendTests --> DenoTests["Deno tests + type checks"]
    DenoTests --> Supabase["Supabase start + database tests"]
    Supabase --> Build["Vite build"]
    Build --> Condition{"main push?"}
    Condition -->|yes| Deploy["GitHub Pages"]
    Condition -->|no| Done["Validation only"]
```

## Production boundaries and open risks

The following are deliberate limitations:

- role switching is not a security control
- attendance and principal/behavior permissions are not production-approved
- DepEd-style grading values are placeholders
- backups, deletion, retention, regional residency, and incident response need
  deployment-specific decisions
- production email confirmation, password policy, and MFA
  need to be completed and verified
- real student data requires qualified privacy review and security testing

These constraints are documented in the MVP scope and ADRs 013-018. Prefer
extending the normalized API one workflow at a time; do not move all JSON state
directly into production tables.

