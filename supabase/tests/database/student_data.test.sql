begin;
create extension if not exists pgtap with schema extensions;
select plan(15);

insert into app_users (id, email, display_name, auth_issuer, auth_subject) values
 ('40000000-0000-4000-8000-000000000101', 'student-teacher@example.invalid',
  'Student Teacher', 'https://project.example/auth/v1', 'teacher-auth-subject');
insert into workspaces (id, name, owner_user_id) values
 ('40000000-0000-4000-8000-000000000201', 'Student teacher workspace', '40000000-0000-4000-8000-000000000101');
insert into workspace_members (workspace_id, user_id, role)
values ('40000000-0000-4000-8000-000000000201', '40000000-0000-4000-8000-000000000101', 'teacher');

create temporary table student_fixture (class_id uuid, released_id uuid, draft_id uuid);
insert into student_fixture
select
    (create_teacher_class(
        '40000000-0000-4000-8000-000000000101',
        '40000000-0000-4000-8000-000000000201',
        'Mathematics 9',
        'Rizal',
        '2026-2027',
        'deped-jhs-math-sci',
        false,
        '40000000-0000-4000-8000-000000000301'
    )->>'classId')::uuid,
    null,
    null;

select add_teacher_students(
    '40000000-0000-4000-8000-000000000101',
    (select class_id from student_fixture),
    '[{"firstName":"Ana","middleName":"","lastName":"Reyes","email":"existing-student@example.invalid"}]'::jsonb
);

update student_fixture
set released_id = (
    create_teacher_assessment(
        '40000000-0000-4000-8000-000000000101',
        (select class_id from student_fixture),
        (select gp.id from grading_periods gp
         join terms t on t.id = gp.term_id
         join classes c on c.term_id = t.id
         where c.id = (select class_id from student_fixture)
         order by gp.starts_on limit 1),
        'Quiz 1',
        'ww',
        20,
        '40000000-0000-4000-8000-000000000302'
    )->>'id'
)::uuid,
draft_id = (
    create_teacher_assessment(
        '40000000-0000-4000-8000-000000000101',
        (select class_id from student_fixture),
        (select gp.id from grading_periods gp
         join terms t on t.id = gp.term_id
         join classes c on c.term_id = t.id
         where c.id = (select class_id from student_fixture)
         order by gp.starts_on limit 1),
        'Draft quiz',
        'ww',
        20,
        '40000000-0000-4000-8000-000000000303'
    )->>'id'
)::uuid;

select lives_ok($$
    select release_teacher_assessment(
        '40000000-0000-4000-8000-000000000101',
        (select released_id from student_fixture)
    )
$$, 'released assessment fixture is valid');

select throws_ok($$
    select provision_confirmed_user(
        'https://project.example/auth/v1',
        'public-unlinked-subject',
        'existing-student@example.invalid',
        'Ana Reyes'
    )
$$, 'P0001', 'account_invite_required', 'public provisioning cannot claim an existing synthetic student');

select lives_ok($$
    select link_synthetic_student_identity(
        'https://project.example/auth/v1',
        'student-auth-subject',
        'existing-student@example.invalid',
        'Ana Reyes'
    )
$$, 'existing synthetic student can be linked');

select is(
    (select is_synthetic_profile
     from app_users
     where email = 'existing-student@example.invalid'),
    false,
    'linking changes the student row to an authenticated profile'
);

select throws_ok($$
    select link_synthetic_student_identity(
        'https://project.example/auth/v1',
        'second-student-auth-subject',
        'existing-student@example.invalid',
        'Ana Reyes'
    )
$$, 'P0001', 'email_already_linked', 'operator linking cannot race twice for the same email');

select throws_ok($$
    select provision_confirmed_user(
        'https://project.example/auth/v1',
        'other-auth-subject',
        'existing-student@example.invalid',
        'Ana Reyes'
    )
$$, 'P0001', 'email_already_linked', 'an authenticated student email cannot be claimed again');

select is(
    jsonb_array_length((
        select get_student_workspace_data(id)->'classes'->0->'assessments'
        from app_users
        where email = 'existing-student@example.invalid'
    )),
    1,
    'student read returns only released assessments'
);

select is(
    (select get_student_workspace_data(id)->'classes'->0->'assessments'->0->>'title'
     from app_users
     where email = 'existing-student@example.invalid'),
    'Quiz 1',
    'student read exposes the released assessment title'
);

select lives_ok($$
    select mark_student_assessment_seen(
        (select id from app_users where email = 'existing-student@example.invalid'),
        array[(select released_id from student_fixture)]
    )
$$, 'linked student can mark a released assessment seen');

select ok(
    (
        select get_student_workspace_data(id)->'classes'->0->'assessments'->0->>'seenAt'
        from app_users
        where email = 'existing-student@example.invalid'
    ) is not null,
    'student read returns persisted seen timestamps'
);

select throws_ok($$
    select mark_student_assessment_seen(
        (select id from app_users where email = 'existing-student@example.invalid'),
        array[(select draft_id from student_fixture)]
    )
$$, 'P0001', 'assessment_not_visible', 'student cannot mark a draft assessment seen');

select throws_ok($$
    select mark_student_assessment_seen(
        '40000000-0000-4000-8000-000000000101',
        array[(select released_id from student_fixture)]
    )
$$, 'P0001', 'assessment_not_visible', 'teacher identity cannot mark student assessment read');

select throws_ok($$
    select get_student_workspace_data('40000000-0000-4000-8000-000000000101')
$$, 'P0001', 'student_enrollment_not_found', 'teacher identity cannot read student data');

set local role service_role;
select lives_ok($$
    select user_id from public.workspace_members where role = 'student' limit 1
$$, 'service role can look up student membership');
reset role;

select ok(
    not has_function_privilege('anon', 'public.get_student_workspace_data(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public.get_student_workspace_data(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.link_synthetic_student_identity(text,text,text,text)', 'execute')
    and not has_function_privilege('authenticated', 'public.link_synthetic_student_identity(text,text,text,text)', 'execute')
    and not has_function_privilege('anon', 'public.provision_confirmed_user(text,text,text,text)', 'execute')
    and not has_function_privilege('authenticated', 'public.provision_confirmed_user(text,text,text,text)', 'execute')
    and has_function_privilege('service_role', 'public.get_student_workspace_data(uuid)', 'execute')
    and has_function_privilege('service_role', 'public.mark_student_assessment_seen(uuid,uuid[])', 'execute')
    and has_function_privilege('service_role', 'public.link_synthetic_student_identity(text,text,text,text)', 'execute')
    and has_function_privilege('service_role', 'public.provision_confirmed_user(text,text,text,text)', 'execute'),
    'student and provisioning RPCs are restricted to the service role'
);

select * from finish();
rollback;
