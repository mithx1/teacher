# MVP scope (confirmed 2026-11-21; updated 2026-12-30)

Consolidated from ADR-001 to ADR-023.

## Who

* **Customer:** an individual teacher at a Philippine private high school (JHS Grades 7–10, SHS Grades 11–12). Self-serve. *(ADR-001, ADR-003)*
* **Users:** teachers and students. Guardians are the first addition after the MVP. *(ADR-002)*

## Core workflow

1. A teacher signs up and gets a **workspace**. They can recover access with a
   time-limited password-reset email. *(ADR-017, ADR-018)*
2. The teacher creates a **school year** from a preset (JHS: 4 quarters / SHS: 2 semesters × 2 quarters) and creates **classes** (subject + section). Setup can be copied between sections. *(ADR-008)*
3. The teacher chooses a **grading scheme template** (DepEd-style JHS/SHS or custom weighted categories) and can later switch templates or adjust the scheme for that class. Changes are validated, previewed against existing scores, recalculated, and kept in the audit history. *(ADR-004, ADR-006)*
4. The teacher **types roster entries into an editable table or pastes them in** (CSV or rows from a spreadsheet), with first name, optional middle name, last name and email, checks the row-by-row validation, and confirms. Students receive **invite links** by email. Code-joins need teacher approval. *(ADR-007, ADR-010)*
5. The teacher creates **assessments** (shown as "assignments" in the app) and enters **scores and an optional comment for each score**. Scores can be typed into a student-by-assignment grid, which is the main class view; comments are entered on the assignment page. *(ADR-004, ADR-009)*
6. The teacher **releases** each assessment, or release is automatic if the class is set that way. *(ADR-005)*
7. Students sign in and see **released scores, comments, the running quarter grade ("so far, N of M") and a plain-language breakdown**, with "new" and "updated" indicators. *(ADR-005, ADR-009)*
8. Corrections are kept in a **permanent history**. Changed released grades show "Updated". The teacher **locks** finished quarters. *(ADR-006)*
9. The teacher **exports** grades to CSV for the school's official record. *(ADR-010)*

## Prototype extension

* **Scheduled attendance:** teachers record Present, Tardy or Absent for each class period. The schedule shows a student's expected subject and room, and later teachers can see earlier-period absence or missing roll-call concerns. This is accepted for the fake-data prototype only; production workspace permissions remain undecided. *(ADR-014)*
* **Synthetic-data teacher pilot:** signed-in teachers can set a room and recurring periods for their own classes and record period attendance for today only, within the class term. Past and future dates are read-only to teachers; they contact the school admin by email for corrections. One operator-provisioned school admin can amend scheduled attendance on any date within the class term, including marking Excused. All teacher workspaces in this pilot belong to one school. The fake-data prototype is unchanged; there is no in-app request workflow, email delivery, or student attendance view. Recorded periods and rooms stay locked against changes even if a mark is cleared; marking unmarked students present preserves existing statuses. Production authorization remains open. *(ADR-020, ADR-021)*
* **Synthetic-data student pilot:** existing synthetic roster rows can be linked by an operator to temporary Auth accounts. Public sign-up cannot claim or create a link to an existing student record. Linked students see only their own released grades and feedback. Real invitations, account recovery for students, guardians and student attendance data remain outside scope. *(Pilot-only implementation)*
* **Synthetic-data student profiles:** the school admin manages school-wide profiles, contacts, medical information and private attachments, and assigns students to classes. Teachers can view details only for students in their classes. Conditions require at least one PDF, JPEG or PNG document, at most 5 MB per file; allergies need none. The fake-data roster remains unchanged. Real student and medical data remain prohibited. *(ADR-023)*
* **Behavior / office referrals:** teachers submit an incident report to a single principal, then follow its progress: Reported → Principal review → Action in progress → Resolved → Closed. Every stage change requires a principal note. Only the reporting teacher and principal see a referral. Guardian contact can be recorded as an operational action, but guardian accounts and actual notification delivery are not included. This is accepted for the fake-data prototype only; production roles and authorization remain undecided. *(ADR-015)*
* **Synthetic-data behavior referrals:** in the signed-in pilot, a teacher reports one of their own enrolled students and chooses "Send to office now" or "Report only". New reports require a location, and teachers can optionally specify an "Other" behavior type. The case moves Submitted → In review → Follow-up (optional) → Closed; an office visit is tracked separately as Sent → Arrived → Returned, or cancelled. One operator-provisioned principal handles the school's cases. The reporting teacher sees status, questions, follow-up, and outcome, but not private principal notes. The student sees only a same-day notice to go to the office. The school admin cannot see referrals. Submitted reports are locked and closed cases are not reopened. Guardian notification comes later. *(ADR-022)*

## Cross-cutting acceptance criteria

* **Authorization:** students see only their own released data; teachers see only their own workspace. Enforced on the server and tested.
* **Accessibility:** WCAG 2.2 AA for all MVP screens. Full keyboard operation, screen-reader-labelled grades and breakdowns, no meaning carried by colour alone, 200% zoom and reflow, a minimum target size for touch.
* **Mobile and low bandwidth:** works on a mid-range Android phone on a slow mobile connection. The student grade view loads quickly with small page weight (budgets set in the frontend ADR).
* **Privacy:** no grade data in emails. Sensitive data encrypted in transit and at rest. Every grade change, export, invite and reset is recorded in the history.
* **Language:** English UI. Filipino characters (ñ) are supported throughout.

## Explicitly out of the MVP

Guardian accounts and verified guardian links; production school/admin accounts; email or push notifications; attachments and rubrics; standards-based grading; score import; export in the school's own format; SIS/LMS integrations; Google/Microsoft sign-in (to be decided in the authentication ADR); syncing classes across sections; Filipino localization. The principal role exists only in the fake-data prototype and the synthetic-data pilot.

## Prerequisites before real student data

* Qualified Philippine data-privacy legal review (controller role, consent for minors, NPC obligations, data portability).
* Verified DepEd grading templates, validated against real grade sheets.
* An incident response plan with an NPC breach-notification path.
