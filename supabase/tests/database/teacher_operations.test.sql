begin;

create extension if not exists pgtap with schema extensions;
select plan(69);

insert into app_users (id, email, display_name)
values
  ('10000000-0000-4000-8000-000000000101', 'pilot-teacher-a@example.invalid', 'Pilot Teacher A'),
  ('10000000-0000-4000-8000-000000000201', 'pilot-teacher-b@example.invalid', 'Pilot Teacher B');

insert into workspaces (id, name, owner_user_id)
values
  ('10000000-0000-4000-8000-000000000301', 'Pilot A', '10000000-0000-4000-8000-000000000101'),
  ('10000000-0000-4000-8000-000000000302', 'Pilot B', '10000000-0000-4000-8000-000000000201'),
  ('10000000-0000-4000-8000-000000000303', 'Pilot A second', '10000000-0000-4000-8000-000000000101');

insert into workspace_members (workspace_id, user_id, role)
values
  ('10000000-0000-4000-8000-000000000301', '10000000-0000-4000-8000-000000000101', 'teacher'),
  ('10000000-0000-4000-8000-000000000302', '10000000-0000-4000-8000-000000000201', 'teacher');

create temporary table operation_results (name text primary key, result jsonb);

insert into operation_results
select 'class', create_teacher_class(
  '10000000-0000-4000-8000-000000000101',
  '10000000-0000-4000-8000-000000000301',
  'Math 9',
  'Rizal',
  '2026–2027',
  'deped-jhs-math-sci',
  true,
  '10000000-0000-4000-8000-000000000401'::uuid
);

select is(
  (select count(*)::int from grading_periods gp
    join terms t on t.id = gp.term_id
    join school_years sy on sy.id = t.school_year_id
    where sy.workspace_id = '10000000-0000-4000-8000-000000000301'),
  4,
  'creating the first class creates four grading periods'
);

select is(
  (select result ->> 'workspaceId' from operation_results where name = 'class'),
  '10000000-0000-4000-8000-000000000301',
  'class creation returns its workspace'
);

select throws_ok(
  $$
    select create_teacher_class(
      '10000000-0000-4000-8000-000000000201',
      '10000000-0000-4000-8000-000000000301',
      'Science',
      'Rizal',
      '2026–2027',
      'deped-jhs-math-sci',
      false,
      '10000000-0000-4000-8000-000000000402'::uuid
    )
  $$,
  'P0002',
  'workspace_not_found_or_forbidden',
  'another teacher cannot create in the workspace'
);

insert into operation_results
select 'students', add_teacher_students(
  '10000000-0000-4000-8000-000000000101',
  (select (result ->> 'classId')::uuid from operation_results where name = 'class'),
  '[
    {"firstName":"Ana","middleName":"Maria","lastName":"Reyes","email":"ANA@EXAMPLE.INVALID"},
    {"firstName":"Ben","lastName":"Cruz","email":"ben@example.invalid"},
    {"firstName":"Ana","middleName":"Maria","lastName":"Reyes","email":"ana@example.invalid"}
  ]'::jsonb
);

select is(
  (select jsonb_array_length(result -> 'students') from operation_results where name = 'students'),
  2,
  'duplicate student emails are returned once'
);

select is(
  (
    select count(*)::int
    from app_users
    where email in ('ana@example.invalid', 'ben@example.invalid')
      and is_synthetic_profile
      and auth_subject is null
  ),
  2,
  'synthetic students are non-auth profiles'
);

select is(
  (select middle_name from app_users where email = 'ana@example.invalid'),
  'Maria',
  'student middle name is stored'
);

insert into operation_results
select 'students-repeat', add_teacher_students(
  '10000000-0000-4000-8000-000000000101',
  (select (result ->> 'classId')::uuid from operation_results where name = 'class'),
  '[{"firstName":"Ana","middleName":"Maria","lastName":"Reyes","email":"ana@example.invalid"}]'::jsonb
);

select is(
  (select count(*)::int from app_users where email = 'ana@example.invalid'),
  1,
  'student addition is idempotent by email'
);

select is(
  (
    select count(*)::int
    from class_enrollments
    where class_id = (select (result ->> 'classId')::uuid from operation_results where name = 'class')
      and status = 'active'
  ),
  2,
  'the synthetic students are enrolled'
);

select throws_ok(
  $$
    select add_teacher_students(
      '10000000-0000-4000-8000-000000000201',
      (select (result ->> 'classId')::uuid from operation_results where name = 'class'),
      '[{"firstName":"Other","lastName":"Student","email":"other@example.invalid"}]'::jsonb
    )
  $$,
  'P0002',
  'class_not_found_or_forbidden',
  'another teacher cannot enroll students in the class'
);

insert into operation_results
select 'assessment', create_teacher_assessment(
  '10000000-0000-4000-8000-000000000101',
  (select (result ->> 'classId')::uuid from operation_results where name = 'class'),
  (
    select gp.id
    from grading_periods gp
    join terms t on t.id = gp.term_id
    join school_years sy on sy.id = t.school_year_id
    where sy.workspace_id = '10000000-0000-4000-8000-000000000301'
    order by gp.starts_on
    limit 1
  ),
  'Quiz 1',
  'ww',
  20,
  '10000000-0000-4000-8000-000000000501'::uuid
);

select ok(
  (select result ->> 'releasedAt' is null from operation_results where name = 'assessment'),
  'auto-release assessment remains a draft until a score is saved'
);

update school_years set name = '2026-2027'
where workspace_id = '10000000-0000-4000-8000-000000000301';

select lives_ok(
  $$
    select create_teacher_class(
      '10000000-0000-4000-8000-000000000101',
      '10000000-0000-4000-8000-000000000301',
      'Math 9',
      'Rizal',
      '2026–2027',
      'deped-jhs-math-sci',
      true,
      '10000000-0000-4000-8000-000000000401'::uuid
    )
  $$,
  'repeating class creation is accepted'
);

select throws_ok(
  $$
    select create_teacher_class(
      '10000000-0000-4000-8000-000000000101',
      '10000000-0000-4000-8000-000000000301',
      'Science',
      'Rizal',
      '2026–2027',
      'deped-jhs-math-sci',
      true,
      '10000000-0000-4000-8000-000000000401'
    )
  $$,
  '22023', 'operation_target_mismatch',
  'a class retry cannot change the subject'
);

select is(
  (
    select count(*)::int
    from classes
    where operation_id = '10000000-0000-4000-8000-000000000401'
  ),
  1,
  'repeating class creation does not create a duplicate'
);

select lives_ok(
  $$
    select create_teacher_assessment(
      '10000000-0000-4000-8000-000000000101',
      (select (result ->> 'classId')::uuid from operation_results where name = 'class'),
      (
        select gp.id
        from grading_periods gp
        join terms t on t.id = gp.term_id
        join school_years sy on sy.id = t.school_year_id
        where sy.workspace_id = '10000000-0000-4000-8000-000000000301'
        order by gp.starts_on
        limit 1
      ),
      'Quiz 1',
      'ww',
      20,
      '10000000-0000-4000-8000-000000000501'::uuid
    )
  $$,
  'repeating assessment creation is accepted'
);

select is(
  (
    select count(*)::int
    from assessments
    where operation_id = '10000000-0000-4000-8000-000000000501'
  ),
  1,
  'repeating assessment creation does not create a duplicate'
);

select throws_ok(
  $$
    select create_teacher_assessment(
      '10000000-0000-4000-8000-000000000101',
      (select (result ->> 'classId')::uuid from operation_results where name = 'class'),
      (
        select gp.id
        from grading_periods gp
        join classes c on c.term_id = gp.term_id
        where c.id = (select (result ->> 'classId')::uuid from operation_results where name = 'class')
        order by gp.starts_on
        limit 1
      ),
      'Changed quiz',
      'ww',
      20,
      '10000000-0000-4000-8000-000000000501'
    )
  $$,
  '22023', 'operation_target_mismatch',
  'an assessment retry cannot change the title'
);

select throws_ok(
  $$
    select create_teacher_assessment(
      '10000000-0000-4000-8000-000000000101',
      (select (result ->> 'classId')::uuid from operation_results where name = 'class'),
      (select (result ->> 'periodId')::uuid from operation_results where name = 'assessment'),
      'Quiz 1', 'ww', 21, '10000000-0000-4000-8000-000000000501'
    )
  $$,
  '22023', 'operation_target_mismatch',
  'an assessment retry cannot change the maximum points'
);

select throws_ok(
  $$
    select create_teacher_class(
      '10000000-0000-4000-8000-000000000101',
      '10000000-0000-4000-8000-000000000303',
      'Math 9', 'Rizal', '2026–2027', 'deped-jhs-math-sci', true,
      '10000000-0000-4000-8000-000000000401'
    )
  $$,
  '22023', 'operation_target_mismatch',
  'a class operation cannot be reused in another authorized workspace'
);

select throws_ok(
  $$
    select create_teacher_class(
      '10000000-0000-4000-8000-000000000101',
      '10000000-0000-4000-8000-000000000301',
      'Math 9', 'Rizal', '2026–2027', 'unknown-scheme', false,
      '10000000-0000-4000-8000-000000000404'
    )
  $$,
  '22023', 'invalid_class_input',
  'an unknown grading scheme is rejected'
);

insert into operation_results
select 'other-class', create_teacher_class(
  '10000000-0000-4000-8000-000000000101',
  '10000000-0000-4000-8000-000000000303',
  'Science', 'Rizal', '2026–2027', 'deped-jhs-math-sci', false,
  '10000000-0000-4000-8000-000000000403'
);

select throws_ok(
  $$
    select create_teacher_assessment(
      '10000000-0000-4000-8000-000000000101',
      (select (result ->> 'classId')::uuid from operation_results where name = 'other-class'),
      (select (result ->> 'periodId')::uuid from operation_results where name = 'assessment'),
      'Quiz 1', 'ww', 20, '10000000-0000-4000-8000-000000000501'
    )
  $$,
  '22023', 'operation_target_mismatch',
  'an assessment operation cannot be reused for another authorized class'
);

select throws_ok(
  $$
    select create_teacher_assessment(
      '10000000-0000-4000-8000-000000000101',
      (select (result ->> 'classId')::uuid from operation_results where name = 'class'),
      (select gp.id from grading_periods gp
       join classes c on c.term_id = gp.term_id
       where c.id = (select (result ->> 'classId')::uuid from operation_results where name = 'class')
         and gp.name = 'Quarter 2'),
      'Quiz 1', 'ww', 20, '10000000-0000-4000-8000-000000000501'
    )
  $$,
  '22023', 'operation_target_mismatch',
  'an assessment operation cannot be reused for another grading period'
);

select lives_ok(
  $$
    select save_score(
      '10000000-0000-4000-8000-000000000101',
      (select (result ->> 'id')::uuid from operation_results where name = 'assessment'),
      (select id from app_users where email = 'ana@example.invalid'),
      18,
      'Good work',
      ''
    )
  $$,
  'teacher can save an auto-released score'
);

select ok(
  (
    select s.updated_after_release_at is null
      and a.released_at is not null
    from scores s
    join assessments a on a.id = s.assessment_id
    where a.id = (select (result ->> 'id')::uuid from operation_results where name = 'assessment')
      and s.student_user_id = (select id from app_users where email = 'ana@example.invalid')
  ),
  'auto release is applied to the assessment without marking the initial score as an update'
);

select ok(
  (
    select (save_score(
      '10000000-0000-4000-8000-000000000101',
      (select (result ->> 'id')::uuid from operation_results where name = 'assessment'),
      (select id from app_users where email = 'ana@example.invalid'),
      18,
      'Good work',
      'Verify response'
    ) ->> 'releasedAt') is not null
  ),
  'score saves return the authoritative release time'
);

select is(
  (
    get_teacher_workspaces('10000000-0000-4000-8000-000000000101')
      -> 0 ->> 'name'
  ),
  'Pilot A',
  'workspace discovery returns the teacher workspace'
);

select is(
  (
    get_teacher_workspaces('10000000-0000-4000-8000-000000000101')
      -> 0 ? 'classes'
  ),
  false,
  'workspace discovery does not load nested grade data'
);

select lives_ok(
  $$
    select save_score(
      '10000000-0000-4000-8000-000000000101',
      (select (result ->> 'id')::uuid from operation_results where name = 'assessment'),
      (select id from app_users where email = 'ana@example.invalid'),
      18,
      'Good work',
      'Repeated browser request'
    )
  $$,
  'an identical score save is accepted'
);

select is(
  (
    select count(*)::int
    from score_audit_events
    where assessment_id = (select (result ->> 'id')::uuid from operation_results where name = 'assessment')
      and student_user_id = (select id from app_users where email = 'ana@example.invalid')
  ),
  1,
  'an identical score save does not duplicate audit history'
);

select lives_ok(
  $$
    select save_score(
      '10000000-0000-4000-8000-000000000101',
      (select (result ->> 'id')::uuid from operation_results where name = 'assessment'),
      (select id from app_users where email = 'ana@example.invalid'),
      19,
      'Corrected work',
      'Correct an auto-released score'
    )
  $$,
  'teacher can correct an auto-released score'
);

select ok(
  (
    select updated_after_release_at is not null
    from scores
    where assessment_id = (select (result ->> 'id')::uuid from operation_results where name = 'assessment')
      and student_user_id = (select id from app_users where email = 'ana@example.invalid')
  ),
  'correcting an auto-released score is marked Updated'
);

select is(
  (
    select count(*)::int
    from grade_audit_events
    where event_type = 'assessment_created'
      and entity_id = (select (result ->> 'id')::uuid from operation_results where name = 'assessment')
  ),
  1,
  'assessment creation is audited'
);

select is(
  (
    select count(*)::int
    from grade_audit_events
    where event_type = 'assessment_released'
      and entity_id = (select (result ->> 'id')::uuid from operation_results where name = 'assessment')
  ),
  1,
  'automatic release is audited'
);

select lives_ok(
  $$
    select set_teacher_class_auto_release(
      '10000000-0000-4000-8000-000000000101',
      (select (result ->> 'classId')::uuid from operation_results where name = 'class'),
      false
    )
  $$,
  'class teacher can disable auto release'
);

select is(
  (
    select count(*)::int
    from grade_audit_events
    where event_type = 'auto_release_changed'
      and entity_id = (select (result ->> 'classId')::uuid from operation_results where name = 'class')
  ),
  1,
  'the auto-release setting change is audited'
);

select lives_ok(
  $$
    select create_teacher_class(
      '10000000-0000-4000-8000-000000000101',
      '10000000-0000-4000-8000-000000000301',
      'Math 9', 'Rizal', '2026–2027', 'deped-jhs-math-sci', true,
      '10000000-0000-4000-8000-000000000401'
    )
  $$,
  'a class retry matches the original auto-release setting after it changes'
);

select throws_ok(
  $$
    select create_teacher_class(
      '10000000-0000-4000-8000-000000000101',
      '10000000-0000-4000-8000-000000000301',
      'Math 9', 'Rizal', '2026–2027', 'deped-jhs-math-sci', false,
      '10000000-0000-4000-8000-000000000401'
    )
  $$,
  '22023', 'operation_target_mismatch',
  'a class retry cannot replace the original auto-release setting'
);

select set_teacher_class_auto_release(
  '10000000-0000-4000-8000-000000000101',
  (select (result ->> 'classId')::uuid from operation_results where name = 'class'),
  true
);

select lives_ok(
  $$
    select create_teacher_class(
      '10000000-0000-4000-8000-000000000101',
      '10000000-0000-4000-8000-000000000301',
      'Math 9', 'Rizal', '2026–2027', 'deped-jhs-math-sci', true,
      '10000000-0000-4000-8000-000000000401'
    )
  $$,
  'a class retry matches the original setting after two changes'
);

select throws_ok(
  $$
    update grade_audit_events
    set new_value = '{"autoRelease":false}'::jsonb
    where event_type = 'auto_release_changed'
  $$,
  'P0001',
  'grade audit events are append-only',
  'grade operation audit events cannot be changed'
);

select lives_ok(
  $$
    select release_teacher_assessment(
      '10000000-0000-4000-8000-000000000101',
      (select (result ->> 'id')::uuid from operation_results where name = 'assessment')
    )
  $$,
  'release remains idempotent'
);

select is(
  (
    select jsonb_array_length(
      get_teacher_workspace_data(
        '10000000-0000-4000-8000-000000000101',
        '10000000-0000-4000-8000-000000000301'
      ) -> 'classes' -> 0 -> 'students'
    )
  ),
  2,
  'workspace load returns normalized students'
);

select is(
  get_teacher_workspace_data(
    '10000000-0000-4000-8000-000000000101',
    '10000000-0000-4000-8000-000000000301'
  ) -> 'classes' -> 0 -> 'assessments' -> 0 ->> 'categoryId',
  'ww',
  'workspace load exposes normalized category IDs'
);

select throws_ok(
  $$
    select get_teacher_workspace_data(
      '10000000-0000-4000-8000-000000000201',
      '10000000-0000-4000-8000-000000000301'
    )
  $$,
  'P0002',
  'workspace_not_found_or_forbidden',
  'another teacher cannot load the workspace'
);

insert into operation_results
select 'draft-class', create_teacher_class(
  '10000000-0000-4000-8000-000000000101',
  '10000000-0000-4000-8000-000000000301',
  'Science',
  'Bonifacio',
  '2026–2027',
  'deped-jhs-math-sci',
  false,
  '10000000-0000-4000-8000-000000000406'
);

select add_teacher_students(
  '10000000-0000-4000-8000-000000000101',
  (select (result ->> 'classId')::uuid from operation_results where name = 'draft-class'),
  '[{"firstName":"Celia","lastName":"Santos","email":"celia@example.invalid"}]'::jsonb
);

insert into operation_results
select 'draft-assessment', create_teacher_assessment(
  '10000000-0000-4000-8000-000000000101',
  (select (result ->> 'classId')::uuid from operation_results where name = 'draft-class'),
  (
    select gp.id
    from grading_periods gp
    join classes c on c.term_id = gp.term_id
    where c.id = (select (result ->> 'classId')::uuid from operation_results where name = 'draft-class')
    order by gp.starts_on
    limit 1
  ),
  'Draft quiz',
  'ww',
  20,
  '10000000-0000-4000-8000-000000000506'
);

select lives_ok(
  $$
    select save_score(
      '10000000-0000-4000-8000-000000000101',
      (select (result ->> 'id')::uuid from operation_results where name = 'draft-assessment'),
      (select id from app_users where email = 'celia@example.invalid'),
      10,
      'Draft',
      ''
    )
  $$,
  'a draft score can exist before auto-release is enabled'
);

select lives_ok(
  $$
    select set_teacher_class_auto_release(
      '10000000-0000-4000-8000-000000000101',
      (select (result ->> 'classId')::uuid from operation_results where name = 'draft-class'),
      true
    )
  $$,
  'auto-release can be enabled for the draft class'
);

select lives_ok(
  $$
    select save_score(
      '10000000-0000-4000-8000-000000000101',
      (select (result ->> 'id')::uuid from operation_results where name = 'draft-assessment'),
      (select id from app_users where email = 'celia@example.invalid'),
      11,
      'Corrected',
      'Enabled auto-release'
    )
  $$,
  'the existing draft score can be corrected when auto-release starts'
);

select ok(
  (
    select s.updated_after_release_at is null
      and a.released_at is not null
    from scores s
    join assessments a on a.id = s.assessment_id
    where a.id = (select (result ->> 'id')::uuid from operation_results where name = 'draft-assessment')
      and s.student_user_id = (select id from app_users where email = 'celia@example.invalid')
  ),
  'a draft correction is not marked Updated when auto-release starts'
);

select lives_ok(
  $$
    select create_teacher_class(
      '10000000-0000-4000-8000-000000000101',
      '10000000-0000-4000-8000-000000000301',
      'English', 'Rizal', '2026 - 2027', 'deped-jhs-lang', false,
      '10000000-0000-4000-8000-000000000407'
    )
  $$,
  'an equivalent school year spelling creates a class'
);

select is(
  (select count(*)::int from school_years
   where workspace_id = '10000000-0000-4000-8000-000000000301'),
  1,
  'equivalent school years reuse existing periods'
);

select is(
  (select count(*)::int from grading_periods gp
   join terms t on t.id = gp.term_id
   join school_years sy on sy.id = t.school_year_id
   where sy.workspace_id = '10000000-0000-4000-8000-000000000301'),
  4,
  'reusing a legacy school year does not duplicate its quarters'
);

select lives_ok(
  $$
    select create_teacher_class(
      '10000000-0000-4000-8000-000000000101',
      '10000000-0000-4000-8000-000000000301',
      'English', 'Rizal', '2026–2027', 'deped-jhs-lang', false,
      '10000000-0000-4000-8000-000000000407'
    )
  $$,
  'a class retry accepts an equivalent school year spelling'
);

select throws_ok(
  $$
    select add_teacher_students(
      '10000000-0000-4000-8000-000000000101',
      (select (result ->> 'classId')::uuid from operation_results where name = 'class'),
      '[{"firstName":"Test","lastName":"Student","email":"student@gmail.com"}]'::jsonb
    )
  $$,
  '22023', 'invalid_student_input',
  'the database rejects non-test roster domains'
);

select lives_ok(
  $$
    select add_teacher_students(
      '10000000-0000-4000-8000-000000000101',
      (select (result ->> 'classId')::uuid from operation_results where name = 'class'),
      '[{"firstName":"Test","lastName":"Student","email":"test@school.test"},
        {"firstName":"Test","lastName":"Student","email":"test@example.com"}]'::jsonb
    )
  $$,
  'the database accepts reserved roster domains'
);

select is(
  (select count(*)::int from app_users where email = 'student@gmail.com'),
  0,
  'rejected roster emails are not stored'
);

select throws_ok(
  $$
    select add_teacher_students(
      '10000000-0000-4000-8000-000000000101',
      (select (result ->> 'classId')::uuid from operation_results where name = 'class'),
      '[{"firstName":"Test","lastName":"Student","email":"test@school.test.com"}]'::jsonb
    )
  $$,
  '22023', 'invalid_student_input',
  'the database rejects domains that only contain a test suffix'
);

select ok(
  can_teach_class('10000000-0000-4000-8000-000000000101',
    (select (result ->> 'classId')::uuid from operation_results where name = 'class')),
  'the class teacher can teach the class'
);

select ok(
  not can_teach_class('10000000-0000-4000-8000-000000000201',
    (select (result ->> 'classId')::uuid from operation_results where name = 'class')),
  'another teacher cannot teach the class'
);

select ok(
  not has_function_privilege('anon', 'public.can_teach_class(uuid,uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.can_teach_class(uuid,uuid)', 'execute'),
  'the class authorization helper is not publicly callable'
);

insert into workspace_members (workspace_id, user_id, role)
values ('10000000-0000-4000-8000-000000000302', '10000000-0000-4000-8000-000000000101', 'teacher');

select lives_ok(
  $$
    select create_teacher_class(
      '10000000-0000-4000-8000-000000000101',
      '10000000-0000-4000-8000-000000000302',
      'English', 'A', '2027 - 2028', 'deped-jhs-lang', false,
      '10000000-0000-4000-8000-000000000408'
    )
  $$,
  'a teacher member can create a class in the workspace'
);

select ok(
  can_teach_class('10000000-0000-4000-8000-000000000101',
    (select id from classes where operation_id = '10000000-0000-4000-8000-000000000408')),
  'a teacher member can teach their own class'
);

select is(
  (select sy.name from school_years sy
   join terms t on t.school_year_id = sy.id
   join classes c on c.term_id = t.id
   where c.operation_id = '10000000-0000-4000-8000-000000000408'),
  '2027–2028',
  'a new school year is stored in the canonical format'
);

select lives_ok(
  $$
    select save_score(
      '10000000-0000-4000-8000-000000000101',
      (select (result ->> 'id')::uuid from operation_results where name = 'assessment'),
      (select id from app_users where email = 'ana@example.invalid'),
      7.12345, 'Precise score', ''
    )
  $$,
  'a score with more than three decimal places can be saved'
);

select is(
  (select points from scores
   where assessment_id = (select (result ->> 'id')::uuid from operation_results where name = 'assessment')
     and student_user_id = (select id from app_users where email = 'ana@example.invalid')),
  7.12345::numeric,
  'the stored score retains its decimal places'
);

select lives_ok(
  $$
    select create_teacher_assessment(
      '10000000-0000-4000-8000-000000000101',
      (select (result ->> 'classId')::uuid from operation_results where name = 'class'),
      (select (result ->> 'periodId')::uuid from operation_results where name = 'assessment'),
      'Large maximum', 'ww', 1000000,
      '10000000-0000-4000-8000-000000000507'
    )
  $$,
  'an assessment can have a maximum of one million points'
);

select is(
  (select max_points from assessments where operation_id = '10000000-0000-4000-8000-000000000507'),
  1000000::numeric,
  'the assessment maximum is stored without overflow'
);

select lives_ok(
  $$
    select set_teacher_grading_scheme(
      '10000000-0000-4000-8000-000000000101',
      (select (result ->> 'classId')::uuid from operation_results where name = 'class'),
      'deped-jhs-lang',
      '{"id":"deped-jhs-lang","name":"Languages","categories":[{"id":"ww","name":"Written Work","weight":30},{"id":"pt","name":"Performance Tasks","weight":50},{"id":"qa","name":"Quarterly Assessment","weight":20}],"passingGrade":75,"initialGradeDecimals":2,"descriptors":[]}'::jsonb
    )
  $$,
  'class teacher can change the scheme'
);

select is(
  (select count(*)::int from grade_audit_events
    where event_type = 'grading_scheme_changed'
      and entity_id = (select (result ->> 'classId')::uuid from operation_results where name = 'class')),
  1,
  'changing the scheme creates exactly one audit event'
);

select lives_ok(
  $$
    select set_teacher_grading_scheme(
      '10000000-0000-4000-8000-000000000101',
      (select (result ->> 'classId')::uuid from operation_results where name = 'class'),
      'deped-jhs-lang',
      '{"id":"deped-jhs-lang","name":"Languages","categories":[{"id":"ww","name":"Written Work","weight":30},{"id":"pt","name":"Performance Tasks","weight":50},{"id":"qa","name":"Quarterly Assessment","weight":20}],"passingGrade":75,"initialGradeDecimals":2,"descriptors":[]}'::jsonb
    )
  $$,
  'retrying an unchanged scheme succeeds'
);

select is(
  (select count(*)::int from grade_audit_events
    where event_type = 'grading_scheme_changed'
      and entity_id = (select (result ->> 'classId')::uuid from operation_results where name = 'class')),
  1,
  'retrying the same scheme does not create another audit event'
);

select throws_ok(
  $$
    select set_teacher_grading_scheme(
      '10000000-0000-4000-8000-000000000201',
      (select (result ->> 'classId')::uuid from operation_results where name = 'class'),
      'deped-jhs-lang',
      '{"id":"deped-jhs-lang","name":"Languages","categories":[],"passingGrade":75,"initialGradeDecimals":2,"descriptors":[]}'::jsonb
    )
  $$,
  '42501',
  'teacher_operation_forbidden',
  'another teacher cannot change the scheme'
);

select finish();
rollback;
