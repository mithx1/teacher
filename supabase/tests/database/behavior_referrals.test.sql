begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- The pilot school may already have members on a developer's local database.
delete from school_members where school_id = '10000000-0000-4000-8000-000000000021';

insert into app_users (id, email, display_name) values
 ('40000000-0000-4000-8000-000000000101', 'ref-teacher@example.invalid', 'Teacher One'),
 ('40000000-0000-4000-8000-000000000102', 'ref-other-teacher@example.invalid', 'Teacher Two'),
 ('40000000-0000-4000-8000-000000000103', 'ref-principal@example.invalid', 'Principal'),
 ('40000000-0000-4000-8000-000000000104', 'ref-admin@example.invalid', 'School Admin'),
 ('40000000-0000-4000-8000-000000000105', 'ref-other-principal@example.invalid', 'Other Principal');
insert into workspaces (id, name, owner_user_id) values
 ('40000000-0000-4000-8000-000000000201', 'Teacher workspace', '40000000-0000-4000-8000-000000000101');
insert into schools (id, name) values ('40000000-0000-4000-8000-000000000501', 'Another school');

create temporary table fixture as
select (create_teacher_class(
 '40000000-0000-4000-8000-000000000101', '40000000-0000-4000-8000-000000000201',
 'Mathematics 9', 'Rizal', '2026-2027', 'deped-jhs-math-sci', false,
 '40000000-0000-4000-8000-000000000301')->>'classId')::uuid as class_id;
select add_teacher_students('40000000-0000-4000-8000-000000000101',
 (select class_id from fixture),
 '[{"firstName":"Ana","lastName":"Reyes","email":"ref-student@example.invalid"}]'::jsonb);

create function pg_temp.submit(referral uuid, send boolean,
 actor uuid default '40000000-0000-4000-8000-000000000101', details text default 'Threw a chair.')
returns jsonb language sql as $$
 select submit_behavior_referral(actor, jsonb_build_object(
   'referralId', referral, 'classId', (select class_id from fixture),
   'studentId', (select id from app_users where email = 'ref-student@example.invalid'),
   'category', 'aggression', 'occurredAt', now() - interval '10 minutes', 'location', 'Room 1',
   'description', details, 'immediateAction', '', 'sendToOffice', send));
$$;
create function pg_temp.act(referral uuid, action_name text, note text default '',
 actor uuid default '40000000-0000-4000-8000-000000000103',
 event uuid default gen_random_uuid(), last_event uuid default null)
returns jsonb language sql as $$
 select act_on_behavior_referral(actor, jsonb_build_object(
   'referralId', referral, 'eventId', event, 'action', action_name, 'note', note,
   'lastEventId', coalesce(last_event, (select id from behavior_referral_events
      where referral_id = referral order by seq desc limit 1))));
$$;
create function pg_temp.notice() returns boolean language sql as $$
 select (student_office_notice((select id from app_users
   where email = 'ref-student@example.invalid'))->>'goToOffice')::boolean;
$$;

select throws_ok($$ select pg_temp.submit('40000000-0000-4000-8000-000000000601', true) $$,
 'P0001', 'principal_not_configured', 'a student cannot be sent when no principal can see the case');

insert into school_members (school_id, user_id, role) values
 ('10000000-0000-4000-8000-000000000021', '40000000-0000-4000-8000-000000000103', 'principal'),
 ('10000000-0000-4000-8000-000000000021', '40000000-0000-4000-8000-000000000104', 'admin'),
 ('40000000-0000-4000-8000-000000000501', '40000000-0000-4000-8000-000000000105', 'principal');
select throws_ok($$ insert into school_members (school_id, user_id, role) values
 ('10000000-0000-4000-8000-000000000021', '40000000-0000-4000-8000-000000000102', 'principal') $$,
 '23505', null, 'only one principal is allowed per school');

-- Direct access
select ok(not has_table_privilege(r, 'public.' || t, 'select, insert, update, delete'),
 r || ' has no direct access to ' || t)
from unnest(array['anon', 'authenticated', 'service_role']) r,
     unnest(array['behavior_referrals', 'behavior_referral_events']) t;
select ok(not has_function_privilege(r, f, 'execute'), r || ' cannot call ' || f)
from unnest(array['anon', 'authenticated']) r,
     unnest(array['submit_behavior_referral(uuid,jsonb)', 'list_behavior_referrals(uuid,text)',
       'act_on_behavior_referral(uuid,jsonb)', 'student_office_notice(uuid)']) f;
select ok(not has_function_privilege('service_role', 'behavior_referral_json(uuid,boolean)', 'execute'),
 'the unfiltered case function is internal');

-- Submitting
select throws_ok($$ select pg_temp.submit('40000000-0000-4000-8000-000000000601', true,
 '40000000-0000-4000-8000-000000000102') $$,
 'P0001', 'class_not_found_or_forbidden', 'a teacher cannot report on another teacher''s class');
select is(pg_temp.submit('40000000-0000-4000-8000-000000000601', true)->>'visit', 'sent',
 'sending to the office starts a visit');
select lives_ok($$ select pg_temp.submit('40000000-0000-4000-8000-000000000601', true) $$,
 'retrying the same submission succeeds');
select is((select count(*)::integer from behavior_referral_events
 where referral_id = '40000000-0000-4000-8000-000000000601'), 1, 'the retry adds nothing');
select throws_ok($$ select pg_temp.submit('40000000-0000-4000-8000-000000000601', true,
 '40000000-0000-4000-8000-000000000101', 'Different details') $$,
 'P0001', 'operation_target_mismatch', 'a submitted report cannot be changed by resubmitting');
select is(pg_temp.submit('40000000-0000-4000-8000-000000000602', false)->'visit', 'null'::jsonb,
 'report only has no visit');
update class_enrollments set status = 'invited' where class_id = (select class_id from fixture);
select throws_ok($$ select pg_temp.submit('40000000-0000-4000-8000-000000000603', false) $$,
 'P0001', 'student_not_enrolled', 'a student without an active enrollment cannot be reported');
update class_enrollments set status = 'active' where class_id = (select class_id from fixture);

-- Student notice
select ok(pg_temp.notice(), 'the student is told to go to the office');
select is(student_office_notice((select id from app_users where email = 'ref-student@example.invalid')),
 '{"goToOffice": true}'::jsonb, 'the notice contains no reason or case details');
update behavior_referrals set sent_at = now() - interval '1 day'
where id = '40000000-0000-4000-8000-000000000601';
select ok(not pg_temp.notice(), 'the notice ends with the school day');
update behavior_referrals set sent_at = now() where id = '40000000-0000-4000-8000-000000000601';

-- Who can see and act
select is(jsonb_array_length(list_behavior_referrals('40000000-0000-4000-8000-000000000101', 'teacher')), 2,
 'the reporting teacher sees their reports');
select is(list_behavior_referrals('40000000-0000-4000-8000-000000000102', 'teacher'), '[]'::jsonb,
 'another teacher sees nothing');
select is(list_behavior_referrals('40000000-0000-4000-8000-000000000105', 'principal'), '[]'::jsonb,
 'a principal of another school sees nothing');
select throws_ok($$ select list_behavior_referrals('40000000-0000-4000-8000-000000000104', 'principal') $$,
 'P0001', 'principal_forbidden', 'the school admin cannot list cases');
select throws_ok($$ select list_behavior_referrals('40000000-0000-4000-8000-000000000101', 'principal') $$,
 'P0001', 'principal_forbidden', 'a teacher cannot use the principal view');
select throws_ok(format(
 $$ select pg_temp.act('40000000-0000-4000-8000-000000000601', 'cancel_visit', '', %L) $$, a),
 'P0001', 'referral_not_found_or_forbidden', 'an unrelated account cannot act: ' || a)
from unnest(array['40000000-0000-4000-8000-000000000102', '40000000-0000-4000-8000-000000000104',
 '40000000-0000-4000-8000-000000000105']) a;
select throws_ok(format(
 $$ select pg_temp.act('40000000-0000-4000-8000-000000000601', %L, 'x', '40000000-0000-4000-8000-000000000101') $$, a),
 'P0001', 'referral_action_forbidden', 'the teacher cannot ' || a)
from unnest(array['start_review', 'follow_up', 'close', 'private_note', 'ask_question', 'mark_arrived']) a;
select throws_ok(
 $$ select pg_temp.act('40000000-0000-4000-8000-000000000601', 'add_information', 'x') $$,
 'P0001', 'referral_action_forbidden', 'the principal cannot answer for the teacher');
select is(list_behavior_referrals('40000000-0000-4000-8000-000000000103', 'principal')->0->>'id',
 '40000000-0000-4000-8000-000000000601', 'students on the way come first for the principal');

-- Visit
select throws_ok($$ select pg_temp.act('40000000-0000-4000-8000-000000000601', 'mark_returned') $$,
 'P0001', 'referral_changed', 'a student cannot return before arriving');
select is(pg_temp.act('40000000-0000-4000-8000-000000000601', 'mark_arrived', '',
 '40000000-0000-4000-8000-000000000103', '40000000-0000-4000-8000-000000000701')->>'visit',
 'arrived', 'the principal marks arrival');
select lives_ok($$ select pg_temp.act('40000000-0000-4000-8000-000000000601', 'mark_arrived', '',
 '40000000-0000-4000-8000-000000000103', '40000000-0000-4000-8000-000000000701') $$,
 'retrying the same action succeeds');
select throws_ok($$ select pg_temp.act('40000000-0000-4000-8000-000000000601', 'mark_returned', '',
 '40000000-0000-4000-8000-000000000103', '40000000-0000-4000-8000-000000000701') $$,
 'P0001', 'operation_target_mismatch', 'an action ID cannot be reused for another action');
select ok(not pg_temp.notice(), 'the student notice ends on arrival');
select throws_ok($$ select pg_temp.act('40000000-0000-4000-8000-000000000601', 'cancel_visit') $$,
 'P0001', 'referral_changed', 'an arrived visit cannot be cancelled');

-- Review
select is(pg_temp.act('40000000-0000-4000-8000-000000000601', 'start_review')->>'stage',
 'in_review', 'the principal starts the review');
select throws_ok($$ select pg_temp.act('40000000-0000-4000-8000-000000000601', 'close', 'Done') $$,
 'P0001', 'referral_visit_open', 'a case cannot close while the student is in the office');
select is(pg_temp.act('40000000-0000-4000-8000-000000000601', 'mark_returned', '',
 '40000000-0000-4000-8000-000000000101')->>'visit', 'returned', 'the teacher marks the return');
select lives_ok($$ select pg_temp.act('40000000-0000-4000-8000-000000000601', 'ask_question', 'Who saw it?') $$,
 'the principal asks a question');
select is(list_behavior_referrals('40000000-0000-4000-8000-000000000101', 'teacher')
 @> '[{"id":"40000000-0000-4000-8000-000000000601","waitingForTeacher":true}]', true,
 'the case waits for the teacher');
select is(pg_temp.act('40000000-0000-4000-8000-000000000601', 'add_information', 'The class did.',
 '40000000-0000-4000-8000-000000000101')->>'waitingForTeacher', 'false', 'the answer clears the wait');

create temporary table teacher_view_before as
select list_behavior_referrals('40000000-0000-4000-8000-000000000101', 'teacher') as value;
select ok(pg_temp.act('40000000-0000-4000-8000-000000000601', 'private_note', 'PRIVATE-TEXT')::text
 like '%PRIVATE-TEXT%', 'the principal sees private notes');
select is(list_behavior_referrals('40000000-0000-4000-8000-000000000101', 'teacher'),
 (select value from teacher_view_before), 'a private note leaves the teacher view unchanged');

select throws_ok($$ select pg_temp.act('40000000-0000-4000-8000-000000000601', 'close', '  ') $$,
 'P0001', 'referral_note_required', 'closing requires an outcome');
select throws_ok($$ select pg_temp.act('40000000-0000-4000-8000-000000000601', 'close', 'Done',
 '40000000-0000-4000-8000-000000000103', gen_random_uuid(), '40000000-0000-4000-8000-000000000701') $$,
 'P0001', 'referral_changed', 'the principal cannot close over an entry they have not seen');
select is(pg_temp.act('40000000-0000-4000-8000-000000000601', 'follow_up', 'Meeting on Friday')->>'stage',
 'follow_up', 'follow-up is available');
select is(pg_temp.act('40000000-0000-4000-8000-000000000601', 'close', 'Apology agreed')->>'stage',
 'closed', 'the case closes with an outcome');
select throws_ok($$ select pg_temp.act('40000000-0000-4000-8000-000000000601', 'add_information', 'More',
 '40000000-0000-4000-8000-000000000101') $$,
 'P0001', 'referral_changed', 'closed cases are read-only');
select is(list_behavior_referrals('40000000-0000-4000-8000-000000000103', 'principal')->1->>'stage',
 'closed', 'closed cases come last');
select throws_ok($$ update behavior_referral_events set note = 'x' $$,
 'P0001', 'behavior referral events are append-only', 'history cannot be edited');
select throws_ok($$ delete from behavior_referral_events $$,
 'P0001', 'behavior referral events are append-only', 'history cannot be deleted');

create function pg_temp.submit_details(referral uuid, category text, other_category text, location text)
returns jsonb language sql as $$
 select submit_behavior_referral('40000000-0000-4000-8000-000000000101', jsonb_build_object(
   'referralId', referral, 'classId', (select class_id from fixture),
   'studentId', (select id from app_users where email = 'ref-student@example.invalid'),
   'category', category, 'otherCategory', other_category, 'occurredAt', now() - interval '10 minutes',
   'location', location, 'description', 'Details', 'immediateAction', '', 'sendToOffice', false));
$$;
select throws_ok($$ select pg_temp.submit_details('40000000-0000-4000-8000-000000000604',
 'other', 'Leaving class', '  ') $$, 'P0001', 'invalid_referral', 'new reports require a location');
select is(pg_temp.submit_details('40000000-0000-4000-8000-000000000604',
 'other', ' Leaving class ', ' Hallway ')->>'otherCategory', 'Leaving class',
 'other behavior detail is saved and returned');
select is(list_behavior_referrals('40000000-0000-4000-8000-000000000103', 'principal')
 @> '[{"id":"40000000-0000-4000-8000-000000000604","otherCategory":"Leaving class","location":"Hallway"}]',
 true, 'the principal sees the other detail and location');
select is(list_behavior_referrals('40000000-0000-4000-8000-000000000101', 'teacher')
 @> jsonb_build_array(jsonb_build_object('id', '40000000-0000-4000-8000-000000000604',
   'classId', (select class_id from fixture),
   'studentId', (select id from app_users where email = 'ref-student@example.invalid'))),
 true, 'the reporting teacher can verify class and student on retry');
select ok(not ((list_behavior_referrals('40000000-0000-4000-8000-000000000103', 'principal')->0) ?| array['classId', 'studentId']),
 'the principal view does not expose retry identifiers');
select lives_ok($$ select pg_temp.submit_details('40000000-0000-4000-8000-000000000604',
 'other', ' Leaving class ', ' Hallway ') $$, 'retrying the same other detail succeeds');
select throws_ok($$ select pg_temp.submit_details('40000000-0000-4000-8000-000000000604',
 'other', 'Different', ' Hallway ') $$, 'P0001', 'operation_target_mismatch',
 'retry cannot change the other detail');
select throws_ok($$ select pg_temp.submit_details('40000000-0000-4000-8000-000000000605',
 'aggression', 'Detail', 'Hallway') $$, 'P0001', 'invalid_referral',
 'other details are rejected for other categories');
update behavior_referrals set location = '' where id = '40000000-0000-4000-8000-000000000602';
select lives_ok($$ select pg_temp.act('40000000-0000-4000-8000-000000000602', 'start_review') $$,
 'existing reports without a location can still be updated');

select * from finish();
rollback;
