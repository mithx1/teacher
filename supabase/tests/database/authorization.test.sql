begin;

create extension if not exists pgtap with schema extensions;
select plan(16);

insert into app_users (id, email, display_name)
values
  ('00000000-0000-0000-0000-000000000101', 'teacher-a@example.invalid', 'Teacher A'),
  ('00000000-0000-0000-0000-000000000102', 'student-a@example.invalid', 'Student A'),
  ('00000000-0000-0000-0000-000000000201', 'teacher-b@example.invalid', 'Teacher B');

insert into workspaces (id, name, owner_user_id)
values
  ('00000000-0000-0000-0000-000000000301', 'Workspace A', '00000000-0000-0000-0000-000000000101'),
  ('00000000-0000-0000-0000-000000000302', 'Workspace B', '00000000-0000-0000-0000-000000000201');

insert into workspace_members (workspace_id, user_id, role)
values
  ('00000000-0000-0000-0000-000000000301', '00000000-0000-0000-0000-000000000101', 'teacher'),
  ('00000000-0000-0000-0000-000000000301', '00000000-0000-0000-0000-000000000102', 'student'),
  ('00000000-0000-0000-0000-000000000302', '00000000-0000-0000-0000-000000000201', 'teacher');

insert into school_years (id, workspace_id, name, starts_on, ends_on)
values
  ('00000000-0000-0000-0000-000000000401', '00000000-0000-0000-0000-000000000301', 'Year A', '2026-06-01', '2027-03-31'),
  ('00000000-0000-0000-0000-000000000402', '00000000-0000-0000-0000-000000000302', 'Year B', '2026-06-01', '2027-03-31');

insert into terms (id, school_year_id, name, starts_on, ends_on)
values
  ('00000000-0000-0000-0000-000000000501', '00000000-0000-0000-0000-000000000401', 'Term A', '2026-06-01', '2027-03-31'),
  ('00000000-0000-0000-0000-000000000502', '00000000-0000-0000-0000-000000000402', 'Term B', '2026-06-01', '2027-03-31');

insert into grading_periods (id, term_id, name, starts_on, ends_on)
values
  ('00000000-0000-0000-0000-000000000601', '00000000-0000-0000-0000-000000000501', 'Quarter A', '2026-06-01', '2026-08-31');

insert into classes (id, workspace_id, term_id, teacher_user_id, subject, section)
values (
  '00000000-0000-0000-0000-000000000701',
  '00000000-0000-0000-0000-000000000301',
  '00000000-0000-0000-0000-000000000501',
  '00000000-0000-0000-0000-000000000101',
  'Math',
  'A'
);

insert into class_enrollments (class_id, student_user_id, status)
values (
  '00000000-0000-0000-0000-000000000701',
  '00000000-0000-0000-0000-000000000102',
  'active'
);

insert into assessments (
  id,
  class_id,
  grading_period_id,
  title,
  category_name,
  max_points,
  created_by_user_id
)
values (
  '00000000-0000-0000-0000-000000000801',
  '00000000-0000-0000-0000-000000000701',
  '00000000-0000-0000-0000-000000000601',
  'Quiz',
  'Written Work',
  20.5555,
  '00000000-0000-0000-0000-000000000101'
);

select is(
  (select max_points::text from assessments where id = '00000000-0000-0000-0000-000000000801'),
  '20.5555',
  'assessment decimals are preserved'
);

select throws_ok(
  $$
    insert into classes (workspace_id, term_id, teacher_user_id, subject, section)
    values (
      '00000000-0000-0000-0000-000000000301',
      '00000000-0000-0000-0000-000000000502',
      '00000000-0000-0000-0000-000000000101',
      'Cross tenant',
      'A'
    )
  $$,
  'P0001',
  'class term must belong to the same workspace',
  'cross-workspace class relationships are rejected'
);

select lives_ok(
  $$
    select save_score(
      '00000000-0000-0000-0000-000000000101',
      '00000000-0000-0000-0000-000000000801',
      '00000000-0000-0000-0000-000000000102',
      18.5555,
      'Exact score',
      'Initial entry'
    )
  $$,
  'the class teacher can save a score'
);

select is(
  (select points::text from scores where assessment_id = '00000000-0000-0000-0000-000000000801'),
  '18.5555',
  'score decimals are preserved'
);

select is(
  (select count(*)::int from score_audit_events where assessment_id = '00000000-0000-0000-0000-000000000801'),
  1,
  'a score creates one audit event'
);

select throws_ok(
  $$
    select save_score(
      '00000000-0000-0000-0000-000000000201',
      '00000000-0000-0000-0000-000000000801',
      '00000000-0000-0000-0000-000000000102',
      1,
      '',
      ''
    )
  $$,
  'P0002',
  'assessment_not_found_or_forbidden',
  'another workspace teacher cannot save the score'
);

select throws_ok(
  $$
    select save_score(
      '00000000-0000-0000-0000-000000000101',
      '00000000-0000-0000-0000-000000000801',
      '00000000-0000-0000-0000-000000000102',
      17,
      '',
      repeat('x', 501)
    )
  $$,
  '23514',
  'new row for relation "score_audit_events" violates check constraint "score_audit_events_note_length"',
  'an invalid audit write rolls back the score update'
);

select is(
  (select points::text from scores where assessment_id = '00000000-0000-0000-0000-000000000801'),
  '18.5555',
  'the score remains unchanged after the failed audit insert'
);

select ok(
  (
    provision_confirmed_user(
      'https://example.supabase.co/auth/v1',
      '00000000-0000-0000-0000-000000000901',
      'new-teacher@example.invalid',
      'New Teacher'
    ) ->> 'id'
  ) is not null,
  'a confirmed identity receives an application profile'
);

select is(
  (
    select count(*)::int
    from workspaces w
    join workspace_members wm on wm.workspace_id = w.id
    join app_users u on u.id = wm.user_id
    where u.auth_subject = '00000000-0000-0000-0000-000000000901'
      and w.owner_user_id = u.id
      and wm.role = 'teacher'
  ),
  1,
  'the confirmed identity receives one teacher workspace'
);

select lives_ok(
  $$
    select save_workspace_state(
      '00000000-0000-0000-0000-000000000101',
      '00000000-0000-0000-0000-000000000301',
      '{"version":3,"classes":[]}'::jsonb
    )
  $$,
  'a workspace teacher can save the complete demo state'
);

select is(
  (select get_workspace_state(
    '00000000-0000-0000-0000-000000000101',
    '00000000-0000-0000-0000-000000000301'
  ) -> 'state' ->> 'version'),
  '3',
  'the workspace teacher can load the saved state'
);

select throws_ok(
  $$
    select get_workspace_state(
      '00000000-0000-0000-0000-000000000201',
      '00000000-0000-0000-0000-000000000301'
    )
  $$,
  'P0002',
  'workspace_not_found_or_forbidden',
  'another workspace teacher cannot load the saved state'
);

select throws_ok(
  $$
    select save_workspace_state(
      '00000000-0000-0000-0000-000000000201',
      '00000000-0000-0000-0000-000000000301',
      '{"version":3,"classes":[]}'::jsonb
    )
  $$,
  'P0002',
  'workspace_not_found_or_forbidden',
  'another workspace teacher cannot overwrite the saved state'
);

create temporary table snapshot_versions (updated_at timestamptz);
insert into snapshot_versions
select (get_workspace_state(
  '00000000-0000-0000-0000-000000000101',
  '00000000-0000-0000-0000-000000000301'
) ->> 'updatedAt')::timestamptz;

select lives_ok(
  $$
    select save_workspace_state(
      '00000000-0000-0000-0000-000000000101',
      '00000000-0000-0000-0000-000000000301',
      '{"version":3,"classes":[]}'::jsonb,
      (select updated_at from snapshot_versions)
    )
  $$,
  'the workspace teacher can save from the latest snapshot version'
);

select throws_ok(
  $$
    select save_workspace_state(
      '00000000-0000-0000-0000-000000000101',
      '00000000-0000-0000-0000-000000000301',
      '{"version":3,"classes":[]}'::jsonb,
      (select updated_at from snapshot_versions)
    )
  $$,
  '40001',
  'workspace_state_conflict',
  'a stale browser copy cannot overwrite a newer snapshot'
);

select finish();
rollback;
