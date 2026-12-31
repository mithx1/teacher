begin;
create extension if not exists pgtap with schema extensions;
select plan(50);

insert into app_users (id, email, display_name) values
 ('60000000-0000-4000-8000-000000000101', 'pilot-profile-teacher1@example.invalid', 'Teacher One'),
 ('60000000-0000-4000-8000-000000000102', 'pilot-profile-teacher2@example.invalid', 'Teacher Two'),
 ('60000000-0000-4000-8000-000000000103', 'pilot-profile-admin@example.invalid', 'Admin'),
 ('60000000-0000-4000-8000-000000000104', 'pilot-profile-other-admin@example.invalid', 'Other Admin');
insert into schools (id, name)
values ('60000000-0000-4000-8000-000000000001', 'Other School');
insert into workspaces (id, name, owner_user_id) values
 ('60000000-0000-4000-8000-000000000201', 'Teacher One', '60000000-0000-4000-8000-000000000101'),
 ('60000000-0000-4000-8000-000000000202', 'Teacher Two', '60000000-0000-4000-8000-000000000102');
insert into school_members (school_id, user_id, role)
values ('10000000-0000-4000-8000-000000000021', '60000000-0000-4000-8000-000000000103', 'admin');
insert into school_members (school_id, user_id, role)
values ('60000000-0000-4000-8000-000000000001', '60000000-0000-4000-8000-000000000104', 'admin');
create temporary table pilot_profile_test_ids (name text primary key, id uuid);
insert into pilot_profile_test_ids values
 ('class1', (create_teacher_class(
  '60000000-0000-4000-8000-000000000101', '60000000-0000-4000-8000-000000000201',
  'Math', 'One', '2026-2027', 'deped-jhs-math-sci', false, gen_random_uuid())->>'classId')::uuid),
 ('class2', (create_teacher_class(
  '60000000-0000-4000-8000-000000000102', '60000000-0000-4000-8000-000000000202',
  'Science', 'Two', '2026-2027', 'deped-jhs-math-sci', false, gen_random_uuid())->>'classId')::uuid);
insert into pilot_profile_test_ids
select 'student', (pilot_admin_import_students(
 '60000000-0000-4000-8000-000000000103',
 (select id from pilot_profile_test_ids where name = 'class1'),
 '[{"firstName":"Test","lastName":"Student","email":"profile-student@example.invalid"}]'::jsonb)->>0)::uuid;

select ok(not has_function_privilege('service_role', 'add_teacher_students(uuid,uuid,jsonb)', 'execute'),
 'the old teacher roster operation is not available to the API');
select ok(not has_table_privilege('authenticated', 'pilot_student_profiles', 'select'),
 'authenticated clients cannot query profiles directly');
select ok(not has_table_privilege('authenticated', 'pilot_student_medical', 'select'),
 'authenticated clients cannot query medical documents directly');
select ok(not has_function_privilege('authenticated', 'pilot_get_student_profile(uuid,uuid,uuid)', 'execute'),
 'authenticated clients cannot call the profile function directly');
select ok(not has_function_privilege('anon', 'pilot_medical_download(uuid,uuid,uuid,uuid,uuid)', 'execute'),
 'anonymous clients cannot call the document function directly');
select ok(not has_table_privilege('authenticated', 'pilot_student_medical_documents', 'select'),
 'authenticated clients cannot query attachment contents directly');
select is((select count(*)::integer from pilot_student_profiles
 where student_id = (select id from pilot_profile_test_ids where name='student')),
 1, 'admin import creates one profile');
select is(pilot_get_student_profile('60000000-0000-4000-8000-000000000101',
 (select id from pilot_profile_test_ids where name='student'),
 (select id from pilot_profile_test_ids where name='class1'))->>'firstName', 'Test',
 'enrolled teacher can view the profile');
select throws_ok($$ select pilot_get_student_profile('60000000-0000-4000-8000-000000000102',
 (select id from pilot_profile_test_ids where name='student'),
 (select id from pilot_profile_test_ids where name='class2')) $$,
 'P0001', 'student_not_found_or_forbidden', 'unrelated teacher cannot view the profile');
select throws_ok($$ select pilot_admin_import_students('60000000-0000-4000-8000-000000000101',
 (select id from pilot_profile_test_ids where name='class1'),
 '[{"firstName":"Another","lastName":"Student","email":"another@example.invalid"}]'::jsonb) $$,
 'P0001', 'school_admin_forbidden', 'teacher cannot import students');
select throws_ok($$ select pilot_admin_import_students('60000000-0000-4000-8000-000000000103',
 (select id from pilot_profile_test_ids where name='class2'),
 '[{"firstName":"Test","lastName":"Student","email":"profile-student@example.invalid"}]'::jsonb) $$,
 'P0001', 'student_email_not_available', 'import cannot automatically merge an existing student');
update app_users set auth_issuer = 'https://example.invalid/auth/v1', auth_subject = 'synthetic-linked-subject',
 is_synthetic_profile = false
where id = (select id from pilot_profile_test_ids where name='student');
select lives_ok($$ select pilot_admin_enroll_student('60000000-0000-4000-8000-000000000103',
 (select id from pilot_profile_test_ids where name='class2'),
 (select id from pilot_profile_test_ids where name='student')) $$,
 'admin may explicitly enroll the same student in another workspace');
select is((select auth_subject from app_users where id = (select id from pilot_profile_test_ids where name='student')),
 'synthetic-linked-subject', 'cross-workspace enrollment preserves the linked account');
select is(jsonb_array_length(get_student_workspace_data(
 (select id from pilot_profile_test_ids where name='student'))->'classes'), 2,
 'the linked student retains access to both enrolled classes');
select throws_ok($$ select pilot_get_student_profile('60000000-0000-4000-8000-000000000104',
 (select id from pilot_profile_test_ids where name='student'), null) $$,
 'P0001', 'student_not_found_or_forbidden', 'another school admin cannot read the profile');
select throws_ok($$ select pilot_admin_enroll_student('60000000-0000-4000-8000-000000000104',
 (select id from pilot_profile_test_ids where name='class1'),
 (select id from pilot_profile_test_ids where name='student')) $$,
 'P0001', 'student_or_class_not_found', 'another school admin cannot enroll the student');
select throws_ok($$ insert into pilot_student_profiles (school_id, student_id)
 values ('60000000-0000-4000-8000-000000000001',
 (select id from pilot_profile_test_ids where name='student')) $$,
 '23505', 'duplicate key value violates unique constraint "pilot_student_profiles_one_school"',
 'a student profile cannot be shared across schools');
select is(pilot_get_student_profile('60000000-0000-4000-8000-000000000102',
 (select id from pilot_profile_test_ids where name='student'),
 (select id from pilot_profile_test_ids where name='class2'))->>'firstName', 'Test',
 'second enrolled teacher can view the same student');
update class_enrollments set status = 'invited'
where class_id = (select id from pilot_profile_test_ids where name='class2')
  and student_user_id = (select id from pilot_profile_test_ids where name='student');
select throws_ok($$ select pilot_get_student_profile('60000000-0000-4000-8000-000000000102',
 (select id from pilot_profile_test_ids where name='student'),
 (select id from pilot_profile_test_ids where name='class2')) $$,
 'P0001', 'student_not_found_or_forbidden', 'an inactive enrollment does not grant teacher profile access');
select ok(not exists (
 select 1 from jsonb_array_elements(pilot_admin_students('60000000-0000-4000-8000-000000000103')) item
 where item->>'id' = (select id::text from pilot_profile_test_ids where name='student')
   and item->'classIds' ? (select id::text from pilot_profile_test_ids where name='class2')
), 'the class filter excludes inactive enrollments');
update class_enrollments set status = 'active'
where class_id = (select id from pilot_profile_test_ids where name='class2')
  and student_user_id = (select id from pilot_profile_test_ids where name='student');
select throws_ok($$ select pilot_admin_update_profile('60000000-0000-4000-8000-000000000103',
 (select id from pilot_profile_test_ids where name='student'), '{}'::jsonb) $$,
 'P0001', 'invalid_student_profile', 'profile requires birthday, address and primary contact');
select lives_ok($$ select pilot_admin_update_profile('60000000-0000-4000-8000-000000000103',
 (select id from pilot_profile_test_ids where name='student'),
 '{"firstName":"Test","lastName":"Student","birthDate":"2010-01-01","address":"Synthetic",
 "primaryName":"Contact","primaryRelationship":"Parent","primaryPhone":"000"}'::jsonb) $$,
 'admin can complete a profile');
select throws_ok($$ select pilot_admin_update_profile('60000000-0000-4000-8000-000000000101',
 (select id from pilot_profile_test_ids where name='student'), '{}'::jsonb) $$,
 'P0001', 'school_admin_forbidden', 'teacher cannot edit the profile');
select throws_ok($$ select pilot_medical_save('60000000-0000-4000-8000-000000000103',
 (select id from pilot_profile_test_ids where name='student'),
 '{"kind":"condition","description":"Example"}'::jsonb) $$,
 'P0001', 'invalid_medical_document', 'a condition requires a document');
insert into pilot_profile_test_ids
select 'condition', pilot_medical_save('60000000-0000-4000-8000-000000000103',
 (select id from pilot_profile_test_ids where name='student'),
 '{"kind":"condition","description":"Example","fileName":"test.pdf",
 "fileType":"application/pdf","data":"JVBERi0="}'::jsonb);
insert into pilot_profile_test_ids
select 'document', id from pilot_student_medical_documents
where medical_id = (select id from pilot_profile_test_ids where name='condition');
select is(pilot_medical_download('60000000-0000-4000-8000-000000000101',
 (select id from pilot_profile_test_ids where name='student'),
 (select id from pilot_profile_test_ids where name='class1'),
 (select id from pilot_profile_test_ids where name='condition'),
 (select id from pilot_profile_test_ids where name='document'))->>'name',
 'test.pdf', 'enrolled teacher may download the document');
insert into school_members (school_id, user_id, role)
values ('10000000-0000-4000-8000-000000000021', '60000000-0000-4000-8000-000000000101', 'principal');
select throws_ok($$ select pilot_get_student_profile('60000000-0000-4000-8000-000000000101',
 (select id from pilot_profile_test_ids where name='student'),
 (select id from pilot_profile_test_ids where name='class1')) $$,
 'P0001', 'student_not_found_or_forbidden', 'a principal who previously taught the class cannot view profiles');
select throws_ok($$ select pilot_student_profile('60000000-0000-4000-8000-000000000101',
 '10000000-0000-4000-8000-000000000021', (select id from pilot_profile_test_ids where name='student')) $$,
 'P0001', 'student_not_found_or_forbidden', 'the underlying profile function also denies that principal');
select throws_ok($$ select pilot_medical_list('60000000-0000-4000-8000-000000000101',
 (select id from pilot_profile_test_ids where name='student'),
 (select id from pilot_profile_test_ids where name='class1')) $$,
 'P0001', 'student_not_found_or_forbidden', 'a principal who previously taught the class cannot list medical information');
select throws_ok($$ select pilot_medical_download('60000000-0000-4000-8000-000000000101',
 (select id from pilot_profile_test_ids where name='student'),
 (select id from pilot_profile_test_ids where name='class1'),
 (select id from pilot_profile_test_ids where name='condition'),
 (select id from pilot_profile_test_ids where name='document')) $$,
 'P0001', 'student_not_found_or_forbidden', 'a principal who previously taught the class cannot download documents');
select is(pilot_get_student_profile('60000000-0000-4000-8000-000000000103',
 (select id from pilot_profile_test_ids where name='student'), null)->>'firstName', 'Test',
 'the school admin retains access while a principal exists');
select is(pilot_get_student_profile('60000000-0000-4000-8000-000000000102',
 (select id from pilot_profile_test_ids where name='student'),
 (select id from pilot_profile_test_ids where name='class2'))->>'firstName', 'Test',
 'another enrolled teacher retains access while a principal exists');
delete from school_members
where school_id = '10000000-0000-4000-8000-000000000021'
  and user_id = '60000000-0000-4000-8000-000000000101' and role = 'principal';
select throws_ok($$ select pilot_medical_save('60000000-0000-4000-8000-000000000101',
 (select id from pilot_profile_test_ids where name='student'),
 '{"kind":"allergy","description":"Example"}'::jsonb) $$,
 'P0001', 'school_admin_forbidden', 'teacher cannot add an allergy');
select lives_ok($$ select pilot_medical_save('60000000-0000-4000-8000-000000000103',
 (select id from pilot_profile_test_ids where name='student'),
 '{"kind":"allergy","description":"Example"}'::jsonb) $$,
 'allergies need no attachment');
select throws_ok($$ select pilot_medical_save('60000000-0000-4000-8000-000000000103',
 (select id from pilot_profile_test_ids where name='student'),
 jsonb_build_object('id', (select id from pilot_profile_test_ids where name='condition'),
 'documentId', (select id from pilot_profile_test_ids where name='document'),
 'kind','condition','description','Example','fileName','bad.pdf','fileType','application/pdf','data','AA==')) $$,
 'P0001', 'invalid_medical_document', 'invalid replacement is rejected without deleting the original');
select is(pilot_medical_download('60000000-0000-4000-8000-000000000101',
 (select id from pilot_profile_test_ids where name='student'),
 (select id from pilot_profile_test_ids where name='class1'),
 (select id from pilot_profile_test_ids where name='condition'),
 (select id from pilot_profile_test_ids where name='document'))->>'name',
 'test.pdf', 'rejected replacement leaves the original document intact');
select throws_ok($$ select pilot_get_student_profile(
 (select id from pilot_profile_test_ids where name='student'),
 (select id from pilot_profile_test_ids where name='student'), null) $$,
 'P0001', 'student_not_found_or_forbidden', 'students cannot view their medical profile');
select throws_ok($$ select pilot_medical_download('60000000-0000-4000-8000-000000000102',
 (select id from pilot_profile_test_ids where name='student'), gen_random_uuid(),
 (select id from pilot_profile_test_ids where name='condition'),
 (select id from pilot_profile_test_ids where name='document')) $$,
 'P0001', 'student_not_found_or_forbidden', 'a teacher must provide an enrolled class to download');
select throws_ok($$ select pilot_admin_update_profile('60000000-0000-4000-8000-000000000103',
 (select id from pilot_profile_test_ids where name='student'),
 '{"firstName":"Test","lastName":"Student","birthDate":"2010-01-01","address":"Synthetic",
 "primaryName":"Contact","primaryRelationship":"Parent","primaryPhone":"000","secondaryName":"Other"}'::jsonb) $$,
 'P0001', 'invalid_student_profile', 'partial secondary contacts are rejected');
select throws_ok($$ select pilot_admin_update_profile('60000000-0000-4000-8000-000000000103',
 (select id from pilot_profile_test_ids where name='student'),
 '{"firstName":"Test","lastName":"Student","birthDate":"2010-02-31","address":"Synthetic",
 "primaryName":"Contact","primaryRelationship":"Parent","primaryPhone":"000"}'::jsonb) $$,
 'P0001', 'invalid_student_profile', 'invalid calendar dates are rejected');
select lives_ok($$ select pilot_medical_save('60000000-0000-4000-8000-000000000103',
 (select id from pilot_profile_test_ids where name='student'),
 jsonb_build_object('kind','condition','description','Exact limit','fileName','limit.pdf',
 'fileType','application/pdf','data',
 replace(encode(decode('255044462d','hex') || decode(repeat('00', 5242875),'hex'),'base64'), E'\n', ''))) $$,
 'a document exactly 5 MiB is accepted');
select throws_ok($$ select pilot_medical_save('60000000-0000-4000-8000-000000000103',
 (select id from pilot_profile_test_ids where name='student'),
 jsonb_build_object('kind','condition','description','Over limit','fileName','limit.pdf',
 'fileType','application/pdf','data',
 replace(encode(decode('255044462d','hex') || decode(repeat('00', 5242876),'hex'),'base64'), E'\n', ''))) $$,
 'P0001', 'invalid_medical_document', 'a document over 5 MiB is rejected');
select lives_ok($$ select pilot_medical_save('60000000-0000-4000-8000-000000000103',
 (select id from pilot_profile_test_ids where name='student'),
 jsonb_build_object('id', (select id from pilot_profile_test_ids where name='condition'),
 'documentId', (select id from pilot_profile_test_ids where name='document'),
 'kind','condition','description','Replaced','fileName','new.pdf','fileType','application/pdf','data','JVBERi0=')) $$,
 'an admin can replace a document');
select throws_ok($$ select pilot_medical_delete_document('60000000-0000-4000-8000-000000000103',
 (select id from pilot_profile_test_ids where name='student'), (select id from pilot_profile_test_ids where name='condition'),
 (select id from pilot_profile_test_ids where name='document')) $$,
 'P0001', 'medical_document_required', 'the last document cannot be removed');
select lives_ok($$ select pilot_medical_save('60000000-0000-4000-8000-000000000103',
 (select id from pilot_profile_test_ids where name='student'),
 jsonb_build_object('id', (select id from pilot_profile_test_ids where name='condition'),
 'kind','condition','description','Replaced','fileName','extra.pdf','fileType','application/pdf','data','JVBERi0=')) $$,
 'an admin can add another document');
select is((select count(*)::integer from pilot_student_medical_documents
 where medical_id = (select id from pilot_profile_test_ids where name='condition')), 2,
 'both condition documents are retained');
select is(jsonb_array_length(pilot_medical_list('60000000-0000-4000-8000-000000000101',
 (select id from pilot_profile_test_ids where name='student'), (select id from pilot_profile_test_ids where name='class1'))
 -> (select ordinality::integer - 1 from jsonb_array_elements(pilot_medical_list('60000000-0000-4000-8000-000000000101',
 (select id from pilot_profile_test_ids where name='student'), (select id from pilot_profile_test_ids where name='class1')))
 with ordinality as records(value, ordinality) where value->>'id' = (select id::text from pilot_profile_test_ids where name='condition')) -> 'documents'), 2,
 'the teacher can list both documents');
select throws_ok($$ select pilot_medical_delete_document('60000000-0000-4000-8000-000000000101',
 (select id from pilot_profile_test_ids where name='student'), (select id from pilot_profile_test_ids where name='condition'),
 (select id from pilot_profile_test_ids where name='document')) $$,
 'P0001', 'school_admin_forbidden', 'a teacher cannot remove a document');
select lives_ok($$ select pilot_medical_delete_document('60000000-0000-4000-8000-000000000103',
 (select id from pilot_profile_test_ids where name='student'), (select id from pilot_profile_test_ids where name='condition'),
 (select id from pilot_profile_test_ids where name='document')) $$,
 'an admin can remove a document when another remains');
select throws_ok($$ select pilot_medical_delete('60000000-0000-4000-8000-000000000101',
 (select id from pilot_profile_test_ids where name='student'),
 (select id from pilot_profile_test_ids where name='condition')) $$,
 'P0001', 'school_admin_forbidden', 'teachers cannot delete medical records');
select lives_ok($$ select pilot_medical_delete('60000000-0000-4000-8000-000000000103',
 (select id from pilot_profile_test_ids where name='student'),
 (select id from pilot_profile_test_ids where name='condition')) $$,
 'an admin can remove a condition and its document');

select * from finish();
rollback;
