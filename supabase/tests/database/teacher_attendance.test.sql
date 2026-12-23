begin;
create extension if not exists pgtap with schema extensions;
select plan(37);

insert into app_users (id, email, display_name) values
 ('20000000-0000-4000-8000-000000000101', 'attendance-a@example.invalid', 'Teacher A'),
 ('20000000-0000-4000-8000-000000000102', 'attendance-b@example.invalid', 'Teacher B');
insert into workspaces (id, name, owner_user_id) values
 ('20000000-0000-4000-8000-000000000201', 'A', '20000000-0000-4000-8000-000000000101');
-- The fixed historical fixtures use admin access; ordinary teacher date checks are covered separately.
insert into school_members (school_id, user_id, role) values
 ('10000000-0000-4000-8000-000000000021', '20000000-0000-4000-8000-000000000101', 'admin');

create temporary table attendance_fixture (class_id uuid);
insert into attendance_fixture
select (create_teacher_class(
 '20000000-0000-4000-8000-000000000101', '20000000-0000-4000-8000-000000000201',
 'Math', 'A', '2026-2027', 'deped-jhs-math-sci', false,
 '20000000-0000-4000-8000-000000000301')->>'classId')::uuid;
select add_teacher_students('20000000-0000-4000-8000-000000000101',
 (select class_id from attendance_fixture),
 '[{"firstName":"Ana","lastName":"A","email":"attendance-student-a@example.invalid"},
   {"firstName":"Ben","lastName":"B","email":"attendance-student-b@example.invalid"}]'::jsonb);

create function pg_temp.attendance(action_name text, payload jsonb, actor uuid default '20000000-0000-4000-8000-000000000101')
returns jsonb language sql as $$
 select teacher_attendance(actor, action_name,
   payload || jsonb_build_object('classId', (select class_id from attendance_fixture)));
$$;

select throws_ok($$ select pg_temp.attendance('loadAttendance', '{"date":"2026-11-30"}',
 '20000000-0000-4000-8000-000000000102') $$,
 'P0001', 'class_not_found_or_forbidden', 'another teacher cannot load attendance');
select lives_ok($$ select pg_temp.attendance('saveAttendanceSchedule',
 '{"scheduleId":"20000000-0000-4000-8000-000000000401","editing":false,"weekday":1,"startTime":"08:00","endTime":"09:00"}') $$,
 'teacher adds a recurring period');
select lives_ok($$ select pg_temp.attendance('saveAttendanceSchedule',
 '{"scheduleId":"20000000-0000-4000-8000-000000000402","editing":false,"weekday":1,"startTime":"10:00","endTime":"11:00"}') $$,
 'teacher adds a second period');
select throws_ok($$ select pg_temp.attendance('markUnmarkedPresent',
 '{"scheduleId":"20000000-0000-4000-8000-000000000401","date":"2026-11-30"}') $$,
 'P0001', 'attendance_room_required', 'a room is required before roll call');
select lives_ok($$ select pg_temp.attendance('setAttendanceRoom', '{"room":"Room 1"}') $$, 'teacher sets room');
select lives_ok($$ select pg_temp.attendance('markAttendance',
 jsonb_build_object('scheduleId','20000000-0000-4000-8000-000000000401',
 'date','2026-11-30','studentId',(select id from app_users where email='attendance-student-a@example.invalid'),
 'status','absent')) $$, 'teacher records an absence');
select is((pg_temp.attendance('markUnmarkedPresent',
 '{"scheduleId":"20000000-0000-4000-8000-000000000401","date":"2026-11-30"}')->>'count')::int,
 1, 'bulk action marks only the unmarked student');
select is((select status from period_attendance where student_user_id =
 (select id from app_users where email='attendance-student-a@example.invalid')), 'absent',
 'bulk action preserves absence');
select is(jsonb_array_length(pg_temp.attendance('loadAttendance', '{"date":"2026-12-07"}')->'records'),
 0, 'attendance read is scoped to the requested date');
select throws_ok($$ select pg_temp.attendance('markUnmarkedPresent',
 '{"scheduleId":"20000000-0000-4000-8000-000000000401","date":"2026-12-01"}') $$,
 'P0001', 'attendance_date_mismatch', 'attendance requires matching weekday');
select throws_ok($$ select pg_temp.attendance('markAttendance',
 '{"scheduleId":"20000000-0000-4000-8000-000000000401","date":"2026-11-30",
 "studentId":"20000000-0000-4000-8000-000000000102","status":"present"}') $$,
 'P0001', 'student_not_enrolled', 'teacher cannot mark an unenrolled student');
select throws_ok($$ select pg_temp.attendance('deleteAttendanceSchedule',
 '{"scheduleId":"20000000-0000-4000-8000-000000000401"}') $$,
 'P0001', 'attendance_schedule_locked', 'recorded period cannot be removed');
select throws_ok($$ select pg_temp.attendance('setAttendanceRoom', '{"room":"Room 2"}') $$,
 'P0001', 'attendance_room_locked', 'room cannot be changed after roll call');
select throws_ok($$ select pg_temp.attendance('saveAttendanceSchedule',
 '{"scheduleId":"20000000-0000-4000-8000-000000000401","editing":true,"weekday":1,"startTime":"09:00","endTime":"10:00"}') $$,
 'P0001', 'attendance_schedule_locked', 'recorded period cannot be edited');
select throws_ok($$ select pg_temp.attendance('markUnmarkedPresent',
 '{"scheduleId":"20000000-0000-4000-8000-000000000401","date":"2026-11-30"}',
 '20000000-0000-4000-8000-000000000102') $$,
 'P0001', 'class_not_found_or_forbidden', 'another teacher cannot mark attendance');
select lives_ok($$ select pg_temp.attendance('markAttendance',
 jsonb_build_object('scheduleId','20000000-0000-4000-8000-000000000402',
 'date','2026-11-30','studentId',(select id from app_users where email='attendance-student-a@example.invalid'),
 'status','tardy')) $$, 'same student can be marked in a second period');
select is((select count(*)::int from period_attendance where student_user_id =
 (select id from app_users where email='attendance-student-a@example.invalid')), 2,
 'periods have independent attendance records');
select is((select marked_by_user_id from period_attendance
 where schedule_id = '20000000-0000-4000-8000-000000000402'),
 '20000000-0000-4000-8000-000000000101'::uuid, 'record retains the teacher');
delete from period_attendance where schedule_id = '20000000-0000-4000-8000-000000000402';
select lives_ok($$ select pg_temp.attendance('deleteAttendanceSchedule',
 '{"scheduleId":"20000000-0000-4000-8000-000000000402"}') $$,
 'unmarked period can be removed');
select throws_ok($$ select pg_temp.attendance('saveAttendanceSchedule',
 '{"scheduleId":"20000000-0000-4000-8000-000000000402","editing":true,"weekday":1,"startTime":"10:00","endTime":"11:00"}') $$,
 'P0001', 'attendance_schedule_missing', 'editing a deleted period cannot recreate it');
select lives_ok($$ select pg_temp.attendance('saveAttendanceSchedule',
 '{"scheduleId":"20000000-0000-4000-8000-000000000402","editing":false,"weekday":1,"startTime":"10:00","endTime":"11:00"}') $$,
 'a new period can be created');
select lives_ok($$ select pg_temp.attendance('saveAttendanceSchedule',
 '{"scheduleId":"20000000-0000-4000-8000-000000000402","editing":false,"weekday":1,"startTime":"10:00","endTime":"11:00"}') $$,
 'retrying an identical creation is safe');
select throws_ok($$ select pg_temp.attendance('saveAttendanceSchedule',
 '{"scheduleId":"20000000-0000-4000-8000-000000000402","editing":false,"weekday":1,"startTime":"11:00","endTime":"12:00"}') $$,
 'P0001', 'operation_target_mismatch', 'a creation retry cannot change a period');
select throws_ok($$ select pg_temp.attendance('markUnmarkedPresent',
 '{"scheduleId":"20000000-0000-4000-8000-000000000401","date":"2026-05-25"}') $$,
 'P0001', 'attendance_date_outside_term', 'bulk marking before the term is rejected');
select throws_ok($$ select pg_temp.attendance('markAttendance',
 jsonb_build_object('scheduleId','20000000-0000-4000-8000-000000000401','date','2027-04-05',
 'studentId',(select id from app_users where email='attendance-student-a@example.invalid'),'status','absent')) $$,
 'P0001', 'attendance_date_outside_term', 'individual marking after the term is rejected');
select lives_ok($$ select pg_temp.attendance('markUnmarkedPresent',
 '{"scheduleId":"20000000-0000-4000-8000-000000000401","date":"2026-06-01"}') $$,
 'attendance may be recorded on the first day of the term');
select is(pg_temp.attendance('loadAttendance', '{"date":"2026-11-30"}')->>'termEnd',
 '2027-03-31', 'the term dates are returned to the screen');
select lives_ok($$ select pg_temp.attendance('clearAttendance',
 jsonb_build_object('scheduleId','20000000-0000-4000-8000-000000000401','date','2026-11-30',
 'studentId',(select id from app_users where email='attendance-student-a@example.invalid'))) $$,
 'a mistaken mark can be cleared');
select is((select status from period_attendance where schedule_id = '20000000-0000-4000-8000-000000000401'
 and attended_on = '2026-11-30' and student_user_id =
 (select id from app_users where email='attendance-student-a@example.invalid')), null,
 'clearing leaves the status unmarked');
select throws_ok($$ select pg_temp.attendance('deleteAttendanceSchedule',
 '{"scheduleId":"20000000-0000-4000-8000-000000000401"}') $$,
 'P0001', 'attendance_schedule_locked', 'clearing a mark does not unlock the period');
select is((pg_temp.attendance('markUnmarkedPresent',
 '{"scheduleId":"20000000-0000-4000-8000-000000000401","date":"2026-11-30"}')->>'count')::int,
 1, 'bulk marking includes cleared entries and preserves existing marks');
select is((select status from period_attendance where schedule_id = '20000000-0000-4000-8000-000000000401'
 and attended_on = '2026-11-30' and student_user_id =
 (select id from app_users where email='attendance-student-a@example.invalid')), 'present',
 'bulk marking makes a cleared entry present');
select lives_ok($$ select pg_temp.attendance('markAttendance',
 jsonb_build_object('scheduleId','20000000-0000-4000-8000-000000000402','date','2027-03-29',
 'studentId',(select id from app_users where email='attendance-student-a@example.invalid'),'status','tardy')) $$,
 'attendance may be recorded near the end of the term');
select lives_ok($$ select pg_temp.attendance('clearAttendance',
 jsonb_build_object('scheduleId','20000000-0000-4000-8000-000000000402','date','2027-03-29',
 'studentId',(select id from app_users where email='attendance-student-a@example.invalid'))) $$,
 'the only mark in a period can be cleared');
select throws_ok($$ select pg_temp.attendance('deleteAttendanceSchedule',
 '{"scheduleId":"20000000-0000-4000-8000-000000000402"}') $$,
 'P0001', 'attendance_schedule_locked', 'clearing the only mark keeps the period locked');
insert into period_attendance (schedule_id, attended_on, student_user_id, status, marked_by_user_id)
select '20000000-0000-4000-8000-000000000402', '2027-04-05', id, 'absent',
 '20000000-0000-4000-8000-000000000101' from app_users
where email = 'attendance-student-a@example.invalid';
select throws_ok($$ select pg_temp.attendance('clearAttendance',
 jsonb_build_object('scheduleId','20000000-0000-4000-8000-000000000402','date','2027-04-05',
 'studentId',(select id from app_users where email='attendance-student-a@example.invalid'))) $$,
 'P0001', 'attendance_date_outside_term', 'school admin cannot clear attendance outside the class term');
select is((select status from period_attendance where schedule_id = '20000000-0000-4000-8000-000000000402'
 and attended_on = '2027-04-05'), 'absent', 'the out-of-term entry remains unchanged');

select * from finish();
rollback;
