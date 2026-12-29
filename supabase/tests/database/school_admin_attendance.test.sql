begin;
create extension if not exists pgtap with schema extensions;
select plan(18);

insert into app_users (id, email, display_name) values
 ('30000000-0000-4000-8000-000000000101', 'school-teacher@example.invalid', 'Teacher'),
 ('30000000-0000-4000-8000-000000000102', 'school-admin@example.invalid', 'School Admin'),
 ('30000000-0000-4000-8000-000000000103', 'second-admin@example.invalid', 'Second Admin');
insert into workspaces (id, name, owner_user_id) values
 ('30000000-0000-4000-8000-000000000201', 'Teacher workspace', '30000000-0000-4000-8000-000000000101');

create temporary table attendance_fixture (class_id uuid);
insert into attendance_fixture
select (create_teacher_class(
 '30000000-0000-4000-8000-000000000101', '30000000-0000-4000-8000-000000000201',
 'Mathematics 9', 'Rizal', '2026-2027', 'deped-jhs-math-sci', false,
 '30000000-0000-4000-8000-000000000301')->>'classId')::uuid;
update terms set starts_on = '2000-01-01', ends_on = '2099-12-31'
where id = (select term_id from classes where id = (select class_id from attendance_fixture));
select add_teacher_students('30000000-0000-4000-8000-000000000101',
 (select class_id from attendance_fixture),
 '[{"firstName":"Ana","lastName":"Reyes","email":"school-student@example.invalid"}]'::jsonb);
insert into school_members (school_id, user_id, role)
values ('10000000-0000-4000-8000-000000000021', '30000000-0000-4000-8000-000000000102', 'admin');
select throws_ok($$ insert into school_members (school_id, user_id, role)
 values ('10000000-0000-4000-8000-000000000021', '30000000-0000-4000-8000-000000000103', 'admin') $$,
 '23505', 'duplicate key value violates unique constraint "school_members_one_admin_per_school_idx"',
 'only one school admin is allowed per pilot school');
create temporary table attendance_dates as
select (now() at time zone 'Asia/Manila')::date as today;
insert into class_schedules (id, class_id, weekday, starts_at, ends_at)
select '30000000-0000-4000-8000-000000000401',
       (select class_id from attendance_fixture),
       extract(dow from today)::integer,
       '08:00', '09:00'
from attendance_dates;
update classes set room = 'Room 1' where id = (select class_id from attendance_fixture);

select ok(not has_table_privilege('anon', 'public.schools', 'select'),
 'anonymous clients cannot read school rows');
select ok(not has_table_privilege('authenticated', 'public.schools', 'select'),
 'authenticated clients cannot read school rows directly');
select ok(not has_table_privilege('anon', 'public.school_members', 'select'),
 'anonymous clients cannot read admin memberships');
select ok(not has_table_privilege('authenticated', 'public.school_members', 'select'),
 'authenticated clients cannot read admin memberships directly');
select ok(not has_function_privilege('anon', 'public.school_attendance_classes(uuid)', 'execute'),
 'anonymous clients cannot call the admin class listing function');
select ok(not has_function_privilege('authenticated', 'public.school_attendance_classes(uuid)', 'execute'),
 'authenticated clients cannot call the admin class listing function directly');

create function pg_temp.attendance(action_name text, payload jsonb,
 actor uuid default '30000000-0000-4000-8000-000000000101')
returns jsonb language sql as $$
 select teacher_attendance(actor, action_name,
   payload || jsonb_build_object('classId', (select class_id from attendance_fixture)));
$$;

select lives_ok($$ select pg_temp.attendance('markAttendance',
 jsonb_build_object('scheduleId','30000000-0000-4000-8000-000000000401',
 'date',(select today from attendance_dates),
 'studentId',(select id from app_users where email='school-student@example.invalid'),
 'status','present')) $$, 'teacher can mark attendance today');
select throws_ok($$ select pg_temp.attendance('markAttendance',
 jsonb_build_object('scheduleId','30000000-0000-4000-8000-000000000401',
 'date',(select today from attendance_dates),
 'studentId',(select id from app_users where email='school-student@example.invalid'),
 'status','excused')) $$,
 'P0001', 'excused_requires_school_admin', 'teacher cannot mark attendance excused');
select throws_ok($$ select pg_temp.attendance('markAttendance',
 jsonb_build_object('scheduleId','30000000-0000-4000-8000-000000000401',
 'date',(select today - 7 from attendance_dates),
 'studentId',(select id from app_users where email='school-student@example.invalid'),
 'status','absent')) $$,
 'P0001', 'attendance_date_not_today', 'teacher cannot change past attendance');
select throws_ok($$ select pg_temp.attendance('markAttendance',
 jsonb_build_object('scheduleId','30000000-0000-4000-8000-000000000401',
 'date',(select today + 7 from attendance_dates),
 'studentId',(select id from app_users where email='school-student@example.invalid'),
 'status','absent')) $$,
 'P0001', 'attendance_date_not_today', 'teacher cannot mark future attendance');
select lives_ok($$ select pg_temp.attendance('markAttendance',
 jsonb_build_object('scheduleId','30000000-0000-4000-8000-000000000401',
 'date',(select today - 7 from attendance_dates),
 'studentId',(select id from app_users where email='school-student@example.invalid'),
 'status','excused'),
 '30000000-0000-4000-8000-000000000102') $$,
 'school admin can mark a past date excused');
select lives_ok($$ select pg_temp.attendance('markAttendance',
 jsonb_build_object('scheduleId','30000000-0000-4000-8000-000000000401',
 'date',(select today + 7 from attendance_dates),
 'studentId',(select id from app_users where email='school-student@example.invalid'),
 'status','absent'),
 '30000000-0000-4000-8000-000000000102') $$,
 'school admin can amend a future date');
select is((select status from period_attendance where attended_on = (select today - 7 from attendance_dates)),
 'excused', 'Excused status is persisted');
select throws_ok($$ select school_attendance_classes('30000000-0000-4000-8000-000000000101') $$,
 'P0001', 'school_admin_forbidden', 'teacher cannot list school classes as an admin');
select is(jsonb_array_length(school_attendance_classes('30000000-0000-4000-8000-000000000102')),
 1, 'school admin sees the school class list');
update terms set starts_on = (select today from attendance_dates),
                 ends_on = (select today from attendance_dates)
where id = (select term_id from classes where id = (select class_id from attendance_fixture));
select throws_ok($$ select pg_temp.attendance('markAttendance',
 jsonb_build_object('scheduleId','30000000-0000-4000-8000-000000000401',
 'date',(select today - 7 from attendance_dates),
 'studentId',(select id from app_users where email='school-student@example.invalid'),
 'status','present'),
 '30000000-0000-4000-8000-000000000102') $$,
 'P0001', 'attendance_date_outside_term', 'school admin cannot amend outside the class term');
insert into schools (id, name)
values ('30000000-0000-4000-8000-000000000501', 'Another school');
update workspaces set school_id = '30000000-0000-4000-8000-000000000501'
where id = '30000000-0000-4000-8000-000000000201';
select throws_ok($$ select pg_temp.attendance('loadAttendance',
 jsonb_build_object('date',(select today from attendance_dates)),
 '30000000-0000-4000-8000-000000000102') $$,
 'P0001', 'class_not_found_or_forbidden', 'school admin cannot load attendance outside their school');

select * from finish();
rollback;
