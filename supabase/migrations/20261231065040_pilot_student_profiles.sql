SET local check_function_bodies = off;

REVOKE ALL ON FUNCTION "public"."add_teacher_students"(uuid, uuid, jsonb) FROM "service_role";

CREATE TABLE "public"."pilot_student_medical_documents" (
  "id"           uuid  NOT NULL DEFAULT gen_random_uuid(),
  "medical_id"   uuid  NOT NULL,
  "file_name"    text  NOT NULL,
  "file_type"    text  NOT NULL,
  "file_content" bytea NOT NULL,
  CONSTRAINT "pilot_student_medical_documents_file_content_check" CHECK (((octet_length(file_content) >= 1) AND (octet_length(file_content) <= 5242880))),
  CONSTRAINT "pilot_student_medical_documents_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."pilot_student_medical_documents"
  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."pilot_student_medical_documents" FROM "anon", "authenticated", "service_role";

CREATE TABLE "public"."pilot_student_medical" (
  "id"          uuid NOT NULL DEFAULT gen_random_uuid(),
  "school_id"   uuid NOT NULL,
  "student_id"  uuid NOT NULL,
  "kind"        text NOT NULL,
  "description" text NOT NULL,
  CONSTRAINT "pilot_student_medical_description_check" CHECK (((length(TRIM(BOTH FROM description)) >= 1) AND (length(TRIM(BOTH FROM description)) <= 500))),
  CONSTRAINT "pilot_student_medical_kind_check" CHECK ((kind = ANY (ARRAY['condition'::text, 'allergy'::text]))),
  CONSTRAINT "pilot_student_medical_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."pilot_student_medical"
  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."pilot_student_medical" FROM "anon", "authenticated", "service_role";

CREATE TABLE "public"."pilot_student_profiles" (
  "school_id"              uuid NOT NULL,
  "student_id"             uuid NOT NULL,
  "birth_date"             date,
  "address"                text,
  "student_phone"          text,
  "primary_name"           text,
  "primary_relationship"   text,
  "primary_phone"          text,
  "secondary_name"         text,
  "secondary_relationship" text,
  "secondary_phone"        text,
  CONSTRAINT "pilot_student_profiles_one_school" UNIQUE (student_id),
  CONSTRAINT "pilot_student_profiles_pkey" PRIMARY KEY (school_id, student_id)
);

ALTER TABLE "public"."pilot_student_profiles"
  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."pilot_student_profiles" FROM "anon", "authenticated", "service_role";

CREATE OR REPLACE FUNCTION public.pilot_admin_enroll_student (
  actor_id         uuid,
  class_id_value   uuid,
  student_id_value uuid
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public'
  AS $function$
declare
    school_id_value uuid := pilot_admin_school(actor_id);
    workspace_id_value uuid;
begin
    select c.workspace_id into workspace_id_value from classes c
    join workspaces w on w.id = c.workspace_id
    where c.id = class_id_value and w.school_id = school_id_value;
    if workspace_id_value is null or not exists (
        select 1 from pilot_student_profiles p
        where p.school_id = school_id_value and p.student_id = student_id_value
    ) then raise exception 'student_or_class_not_found'; end if;
    if exists (
        select 1 from workspace_members
        where workspace_id = workspace_id_value and user_id = student_id_value and role <> 'student'
    ) then raise exception 'student_workspace_role_conflict'; end if;
    insert into workspace_members (workspace_id, user_id, role)
    values (workspace_id_value, student_id_value, 'student')
    on conflict (workspace_id, user_id) do nothing;
    insert into class_enrollments (class_id, student_user_id, status)
    values (class_id_value, student_id_value, 'active')
    on conflict (class_id, student_user_id) do update set status = 'active';
end;
$function$;

REVOKE ALL ON FUNCTION "public"."pilot_admin_enroll_student"(uuid, uuid, uuid) FROM PUBLIC, "anon", "authenticated";

CREATE OR REPLACE FUNCTION public.pilot_admin_import_students (
  actor_id       uuid,
  class_id_value uuid,
  students_value jsonb
)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public'
  AS $function$
declare
    school_id_value uuid := pilot_admin_school(actor_id);
    item jsonb;
    first_value text;
    middle_value text;
    last_value text;
    email_value text;
    student_id_value uuid;
    result jsonb := '[]'::jsonb;
begin
    if not exists (
        select 1 from classes c join workspaces w on w.id = c.workspace_id
        where c.id = class_id_value and w.school_id = school_id_value
    ) then raise exception 'student_or_class_not_found'; end if;
    if jsonb_typeof(students_value) is distinct from 'array'
       or jsonb_array_length(students_value) not between 1 and 100 then
        raise exception 'invalid_students_input';
    end if;
    for item in select value from jsonb_array_elements(students_value) loop
        first_value := trim(item->>'firstName');
        middle_value := nullif(trim(item->>'middleName'), '');
        last_value := trim(item->>'lastName');
        email_value := lower(trim(item->>'email'));
        if first_value is null or length(first_value) not between 1 and 80
            or middle_value is not null and length(middle_value) > 80
            or last_value is null or length(last_value) not between 1 and 80
            or email_value is null or length(email_value) > 254
            or email_value !~ '^[^[:space:]@]+@((example\.(com|net|org))|([^@.]+\.)+(test|invalid|example))$'
        then raise exception 'invalid_student_input'; end if;
        perform pg_advisory_xact_lock(hashtextextended(email_value, 0));
        if exists (select 1 from app_users where lower(email) = email_value) then
            raise exception 'student_email_not_available';
        end if;
        insert into app_users (email, display_name, first_name, middle_name, last_name, is_synthetic_profile)
        values (email_value, trim(concat_ws(' ', first_value, middle_value, last_value)),
                first_value, middle_value, last_value, true)
        returning id into student_id_value;
        insert into pilot_student_profiles (school_id, student_id) values (school_id_value, student_id_value);
        perform pilot_admin_enroll_student(actor_id, class_id_value, student_id_value);
        result := result || jsonb_build_array(student_id_value);
    end loop;
    return result;
end;
$function$;

REVOKE ALL ON FUNCTION "public"."pilot_admin_import_students"(uuid, uuid, jsonb) FROM PUBLIC, "anon", "authenticated";

CREATE OR REPLACE FUNCTION public.pilot_admin_school (
  actor_id uuid
)
  RETURNS uuid
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public'
  AS $function$
declare school_id_value uuid;
begin
    select school_id into school_id_value from school_members
    where user_id = actor_id and role = 'admin';
    if school_id_value is null then raise exception 'school_admin_forbidden'; end if;
    return school_id_value;
end;
$function$;

REVOKE ALL ON FUNCTION "public"."pilot_admin_school"(uuid) FROM PUBLIC, "anon", "authenticated", "service_role";

CREATE OR REPLACE FUNCTION public.pilot_admin_students (
  actor_id uuid
)
  RETURNS jsonb
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public'
  AS $function$
declare school_id_value uuid := pilot_admin_school(actor_id);
begin
    return coalesce((
        select jsonb_agg(jsonb_build_object(
            'id', u.id,
            'firstName', u.first_name,
            'middleName', u.middle_name,
            'lastName', u.last_name,
            'email', u.email,
            'complete', p.birth_date is not null and length(trim(coalesce(p.address, ''))) > 0
                and length(trim(coalesce(p.primary_name, ''))) > 0
                and length(trim(coalesce(p.primary_relationship, ''))) > 0
                and length(trim(coalesce(p.primary_phone, ''))) > 0,
            'classIds', coalesce((
                select jsonb_agg(c.id order by c.id)
                from class_enrollments e
                join classes c on c.id = e.class_id
                join workspaces w on w.id = c.workspace_id
                where e.student_user_id = u.id and w.school_id = school_id_value and e.status = 'active'
            ), '[]'::jsonb)
        ) order by u.last_name, u.first_name, u.id)
        from pilot_student_profiles p
        join app_users u on u.id = p.student_id
        where p.school_id = school_id_value
    ), '[]'::jsonb);
end;
$function$;

REVOKE ALL ON FUNCTION "public"."pilot_admin_students"(uuid) FROM PUBLIC, "anon", "authenticated";

CREATE OR REPLACE FUNCTION public.pilot_admin_update_profile (
  actor_id         uuid,
  student_id_value uuid,
  profile_value    jsonb
)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public'
  AS $function$
declare
    school_id_value uuid := pilot_admin_school(actor_id);
    first_value text := trim(profile_value->>'firstName');
    middle_value text := nullif(trim(profile_value->>'middleName'), '');
    last_value text := trim(profile_value->>'lastName');
    birthday_value date;
    address_value text := trim(profile_value->>'address');
    phone_value text := nullif(trim(profile_value->>'studentPhone'), '');
    primary_name_value text := trim(profile_value->>'primaryName');
    primary_relationship_value text := trim(profile_value->>'primaryRelationship');
    primary_phone_value text := trim(profile_value->>'primaryPhone');
    secondary_name_value text := nullif(trim(profile_value->>'secondaryName'), '');
    secondary_relationship_value text := nullif(trim(profile_value->>'secondaryRelationship'), '');
    secondary_phone_value text := nullif(trim(profile_value->>'secondaryPhone'), '');
begin
    if not exists (
        select 1 from pilot_student_profiles p
        where p.school_id = school_id_value and p.student_id = student_id_value
    ) then raise exception 'student_not_found_or_forbidden'; end if;
    if first_value is null or length(first_value) not between 1 and 80
       or middle_value is not null and length(middle_value) > 80
       or last_value is null or length(last_value) not between 1 and 80
       or address_value is null or length(address_value) not between 1 and 500
       or phone_value is not null and length(phone_value) > 40
       or primary_name_value is null or length(primary_name_value) not between 1 and 160
       or primary_relationship_value is null or length(primary_relationship_value) not between 1 and 80
       or primary_phone_value is null or length(primary_phone_value) not between 1 and 40
       or (secondary_name_value is not null or secondary_relationship_value is not null or secondary_phone_value is not null)
          and (secondary_name_value is null or secondary_relationship_value is null or secondary_phone_value is null)
       or length(coalesce(secondary_name_value, '')) > 160
       or length(coalesce(secondary_relationship_value, '')) > 80
       or length(coalesce(secondary_phone_value, '')) > 40
       or coalesce(profile_value->>'birthDate', '') !~ '^\d{4}-\d{2}-\d{2}$'
    then raise exception 'invalid_student_profile'; end if;
    begin
        birthday_value := (profile_value->>'birthDate')::date;
    exception when invalid_datetime_format or datetime_field_overflow then
        raise exception 'invalid_student_profile';
    end;
    if birthday_value > (now() at time zone 'Asia/Manila')::date then
        raise exception 'invalid_student_profile';
    end if;
    update app_users set first_name = first_value, middle_name = middle_value,
        last_name = last_value, display_name = trim(concat_ws(' ', first_value, middle_value, last_value))
    where id = student_id_value;
    update pilot_student_profiles set birth_date = birthday_value, address = address_value,
        student_phone = phone_value, primary_name = primary_name_value,
        primary_relationship = primary_relationship_value, primary_phone = primary_phone_value,
        secondary_name = secondary_name_value, secondary_relationship = secondary_relationship_value,
        secondary_phone = secondary_phone_value
    where school_id = school_id_value and student_id = student_id_value;
    return pilot_student_profile(actor_id, school_id_value, student_id_value);
end;
$function$;

REVOKE ALL ON FUNCTION "public"."pilot_admin_update_profile"(uuid, uuid, jsonb) FROM PUBLIC, "anon", "authenticated";

CREATE OR REPLACE FUNCTION public.pilot_get_student_profile (
  actor_id         uuid,
  student_id_value uuid,
  class_id_value   uuid
)
  RETURNS jsonb
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public'
  AS $function$
declare school_id_value uuid;
begin
    select school_id into school_id_value from school_members
    where user_id = actor_id and role = 'admin';
    if school_id_value is null then
        select w.school_id into school_id_value
        from classes c
        join workspaces w on w.id = c.workspace_id
        join class_enrollments e on e.class_id = c.id
        where c.id = class_id_value and e.student_user_id = student_id_value and e.status = 'active'
          and can_teach_class(actor_id, c.id);
    end if;
    if school_id_value is null then raise exception 'student_not_found_or_forbidden'; end if;
    return pilot_student_profile(actor_id, school_id_value, student_id_value);
end;
$function$;

REVOKE ALL ON FUNCTION "public"."pilot_get_student_profile"(uuid, uuid, uuid) FROM PUBLIC, "anon", "authenticated";

CREATE OR REPLACE FUNCTION public.pilot_medical_delete (
  actor_id         uuid,
  student_id_value uuid,
  record_id        uuid
)
  RETURNS boolean
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public'
  AS $function$
declare school_id_value uuid := pilot_admin_school(actor_id);
begin
  delete from pilot_student_medical where id = record_id and school_id = school_id_value and student_id = student_id_value;
  if not found then raise exception 'medical_record_not_found'; end if;
  return true;
end;
$function$;

REVOKE ALL ON FUNCTION "public"."pilot_medical_delete"(uuid, uuid, uuid) FROM PUBLIC, "anon", "authenticated";

CREATE OR REPLACE FUNCTION public.pilot_medical_delete_document (
  actor_id         uuid,
  student_id_value uuid,
  record_id        uuid,
  document_id      uuid
)
  RETURNS boolean
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public'
  AS $function$
declare school_id_value uuid := pilot_admin_school(actor_id);
begin
  perform 1 from pilot_student_medical
  where id = record_id and student_id = student_id_value and school_id = school_id_value and kind = 'condition' for update;
  if not found then raise exception 'medical_record_not_found'; end if;
  if not exists (select 1 from pilot_student_medical_documents where id = document_id and medical_id = record_id)
    then raise exception 'document_not_found_or_forbidden'; end if;
  if (select count(*) from pilot_student_medical_documents where medical_id = record_id) <= 1
    then raise exception 'medical_document_required'; end if;
  delete from pilot_student_medical_documents where id = document_id and medical_id = record_id;
  return true;
end;
$function$;

REVOKE ALL ON FUNCTION "public"."pilot_medical_delete_document"(uuid, uuid, uuid, uuid) FROM PUBLIC, "anon", "authenticated";

CREATE OR REPLACE FUNCTION public.pilot_medical_download (
  actor_id         uuid,
  student_id_value uuid,
  class_id_value   uuid,
  record_id        uuid,
  document_id      uuid
)
  RETURNS jsonb
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public'
  AS $function$
declare school_id_value uuid; result jsonb;
begin
  perform pilot_get_student_profile(actor_id, student_id_value, class_id_value);
  select school_id into school_id_value from school_members where user_id = actor_id and role = 'admin';
  if school_id_value is null then
    select w.school_id into school_id_value from classes c join workspaces w on w.id = c.workspace_id where c.id = class_id_value;
  end if;
  select jsonb_build_object('name', d.file_name, 'type', d.file_type, 'data', encode(d.file_content, 'base64'))
  into result from pilot_student_medical m
  join pilot_student_medical_documents d on d.medical_id = m.id
  where m.id = record_id and m.student_id = student_id_value and m.school_id = school_id_value
    and m.kind = 'condition' and d.id = document_id;
  if result is null then raise exception 'document_not_found_or_forbidden'; end if;
  return result;
end;
$function$;

REVOKE ALL ON FUNCTION "public"."pilot_medical_download"(uuid, uuid, uuid, uuid, uuid) FROM PUBLIC, "anon", "authenticated";

CREATE OR REPLACE FUNCTION public.pilot_medical_list (
  actor_id         uuid,
  student_id_value uuid,
  class_id_value   uuid
)
  RETURNS jsonb
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public'
  AS $function$
declare school_id_value uuid;
begin
  perform pilot_get_student_profile(actor_id, student_id_value, class_id_value);
  select school_id into school_id_value from school_members where user_id = actor_id and role = 'admin';
  if school_id_value is null then
    select w.school_id into school_id_value from classes c join workspaces w on w.id = c.workspace_id where c.id = class_id_value;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', m.id, 'kind', m.kind, 'description', m.description,
      'documents', coalesce((
        select jsonb_agg(jsonb_build_object('id', d.id, 'name', d.file_name, 'type', d.file_type) order by d.id)
        from pilot_student_medical_documents d where d.medical_id = m.id
      ), '[]'::jsonb)
    ) order by m.kind, m.description, m.id)
    from pilot_student_medical m where m.school_id = school_id_value and m.student_id = student_id_value
  ), '[]'::jsonb);
end;
$function$;

REVOKE ALL ON FUNCTION "public"."pilot_medical_list"(uuid, uuid, uuid) FROM PUBLIC, "anon", "authenticated";

CREATE OR REPLACE FUNCTION public.pilot_medical_save (
  actor_id         uuid,
  student_id_value uuid,
  input_value      jsonb
)
  RETURNS uuid
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public'
  AS $function$
declare
  school_id_value uuid := pilot_admin_school(actor_id);
  record_id uuid := nullif(input_value->>'id', '')::uuid;
  document_id uuid := nullif(input_value->>'documentId', '')::uuid;
  kind_value text := input_value->>'kind';
  description_value text := trim(input_value->>'description');
  name_value text := nullif(trim(input_value->>'fileName'), '');
  type_value text := input_value->>'fileType';
  content_value bytea;
  old_record pilot_student_medical%rowtype;
begin
  if not exists (select 1 from pilot_student_profiles where school_id = school_id_value and student_id = student_id_value)
    then raise exception 'student_not_found_or_forbidden'; end if;
  if kind_value is null or kind_value not in ('condition', 'allergy')
     or description_value is null or length(description_value) not between 1 and 500
    then raise exception 'invalid_medical_record'; end if;
  if record_id is not null then
    select * into old_record from pilot_student_medical
    where id = record_id and school_id = school_id_value and student_id = student_id_value for update;
    if not found or old_record.kind <> kind_value then raise exception 'medical_record_not_found'; end if;
  end if;
  if kind_value = 'condition' and (record_id is null or input_value->>'data' is not null) then
    if length(coalesce(input_value->>'data', '')) > 6990508 then raise exception 'invalid_medical_document'; end if;
    begin
      content_value := decode(input_value->>'data', 'base64');
    exception when invalid_parameter_value then
      raise exception 'invalid_medical_document';
    end;
    if name_value is null or length(name_value) > 255 or type_value is null
       or content_value is null or octet_length(content_value) not between 1 and 5242880
       or not (
         (type_value = 'application/pdf' and substring(content_value from 1 for 5) = decode('255044462d', 'hex'))
         or (type_value = 'image/jpeg' and substring(content_value from 1 for 3) = decode('ffd8ff', 'hex'))
         or (type_value = 'image/png' and substring(content_value from 1 for 8) = decode('89504e470d0a1a0a', 'hex'))
       ) then raise exception 'invalid_medical_document'; end if;
  elsif document_id is not null then
    raise exception 'invalid_medical_document';
  end if;
  if record_id is null then
    if document_id is not null then raise exception 'document_not_found_or_forbidden'; end if;
    insert into pilot_student_medical (school_id, student_id, kind, description)
    values (school_id_value, student_id_value, kind_value, description_value) returning id into record_id;
  else
    update pilot_student_medical set description = description_value where id = record_id;
  end if;
  if content_value is not null then
    if document_id is null then
      insert into pilot_student_medical_documents (medical_id, file_name, file_type, file_content)
      values (record_id, name_value, type_value, content_value);
    else
      update pilot_student_medical_documents
      set file_name = name_value, file_type = type_value, file_content = content_value
      where id = document_id and medical_id = record_id;
      if not found then raise exception 'document_not_found_or_forbidden'; end if;
    end if;
  end if;
  return record_id;
end;
$function$;

REVOKE ALL ON FUNCTION "public"."pilot_medical_save"(uuid, uuid, jsonb) FROM PUBLIC, "anon", "authenticated";

CREATE OR REPLACE FUNCTION public.pilot_student_access (
  actor_id         uuid,
  school_id_value  uuid,
  student_id_value uuid
)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public'
  AS $function$
    select exists (
        select 1 from school_members m
        where m.user_id = actor_id and m.school_id = school_id_value and m.role = 'admin'
    ) or exists (
        select 1
        from class_enrollments e
        join classes c on c.id = e.class_id
        join workspaces w on w.id = c.workspace_id
        where e.student_user_id = student_id_value and w.school_id = school_id_value and e.status = 'active'
          and can_teach_class(actor_id, c.id)
    );
$function$;

REVOKE ALL ON FUNCTION "public"."pilot_student_access"(uuid, uuid, uuid) FROM PUBLIC, "anon", "authenticated", "service_role";

CREATE OR REPLACE FUNCTION public.pilot_student_profile (
  actor_id         uuid,
  school_id_value  uuid,
  student_id_value uuid
)
  RETURNS jsonb
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public'
  AS $function$
declare
    result jsonb;
begin
    if not pilot_student_access(actor_id, school_id_value, student_id_value) then
        raise exception 'student_not_found_or_forbidden';
    end if;
    select jsonb_build_object(
        'studentId', u.id,
        'firstName', u.first_name,
        'middleName', u.middle_name,
        'lastName', u.last_name,
        'email', u.email,
        'birthDate', p.birth_date,
        'address', p.address,
        'studentPhone', p.student_phone,
        'primaryName', p.primary_name,
        'primaryRelationship', p.primary_relationship,
        'primaryPhone', p.primary_phone,
        'secondaryName', p.secondary_name,
        'secondaryRelationship', p.secondary_relationship,
        'secondaryPhone', p.secondary_phone
    ) into result
    from pilot_student_profiles p
    join app_users u on u.id = p.student_id
    where p.school_id = school_id_value and p.student_id = student_id_value;
    if result is null then raise exception 'student_not_found_or_forbidden'; end if;
    return result;
end;
$function$;

REVOKE ALL ON FUNCTION "public"."pilot_student_profile"(uuid, uuid, uuid) FROM PUBLIC, "anon", "authenticated";

ALTER TABLE "public"."pilot_student_medical_documents"
  ADD CONSTRAINT "pilot_student_medical_documents_medical_id_fkey" FOREIGN KEY (medical_id) REFERENCES public.pilot_student_medical(id) ON DELETE CASCADE;

ALTER TABLE "public"."pilot_student_medical"
  ADD CONSTRAINT "pilot_student_medical_school_id_student_id_fkey" FOREIGN KEY (school_id, student_id) REFERENCES public.pilot_student_profiles(school_id, student_id);

ALTER TABLE "public"."pilot_student_profiles"
  ADD CONSTRAINT "pilot_student_profiles_school_id_fkey" FOREIGN KEY (school_id) REFERENCES public.schools(id);

ALTER TABLE "public"."pilot_student_profiles"
  ADD CONSTRAINT "pilot_student_profiles_student_id_fkey" FOREIGN KEY (student_id) REFERENCES public.app_users(id);

INSERT INTO public.pilot_student_profiles (school_id, student_id)
SELECT DISTINCT w.school_id, e.student_user_id
FROM public.class_enrollments e
JOIN public.classes c ON c.id = e.class_id
JOIN public.workspaces w ON w.id = c.workspace_id;

CREATE INDEX pilot_student_medical_documents_medical_idx ON public.pilot_student_medical_documents USING btree (medical_id);

CREATE INDEX pilot_student_medical_student_idx ON public.pilot_student_medical USING btree (school_id, student_id);

REVOKE ALL ON FUNCTION "public"."pilot_admin_enroll_student"(uuid, uuid, uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."pilot_admin_enroll_student"(uuid, uuid, uuid) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."pilot_admin_enroll_student"(uuid, uuid, uuid) TO "service_role";

REVOKE ALL ON FUNCTION "public"."pilot_admin_import_students"(uuid, uuid, jsonb) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."pilot_admin_import_students"(uuid, uuid, jsonb) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."pilot_admin_import_students"(uuid, uuid, jsonb) TO "service_role";

REVOKE ALL ON FUNCTION "public"."pilot_admin_school"(uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."pilot_admin_school"(uuid) TO "postgres";

REVOKE ALL ON FUNCTION "public"."pilot_admin_students"(uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."pilot_admin_students"(uuid) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."pilot_admin_students"(uuid) TO "service_role";

REVOKE ALL ON FUNCTION "public"."pilot_admin_update_profile"(uuid, uuid, jsonb) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."pilot_admin_update_profile"(uuid, uuid, jsonb) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."pilot_admin_update_profile"(uuid, uuid, jsonb) TO "service_role";

REVOKE ALL ON FUNCTION "public"."pilot_get_student_profile"(uuid, uuid, uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."pilot_get_student_profile"(uuid, uuid, uuid) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."pilot_get_student_profile"(uuid, uuid, uuid) TO "service_role";

REVOKE ALL ON FUNCTION "public"."pilot_medical_delete"(uuid, uuid, uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."pilot_medical_delete"(uuid, uuid, uuid) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."pilot_medical_delete"(uuid, uuid, uuid) TO "service_role";

REVOKE ALL ON FUNCTION "public"."pilot_medical_delete_document"(uuid, uuid, uuid, uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."pilot_medical_delete_document"(uuid, uuid, uuid, uuid) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."pilot_medical_delete_document"(uuid, uuid, uuid, uuid) TO "service_role";

REVOKE ALL ON FUNCTION "public"."pilot_medical_download"(uuid, uuid, uuid, uuid, uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."pilot_medical_download"(uuid, uuid, uuid, uuid, uuid) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."pilot_medical_download"(uuid, uuid, uuid, uuid, uuid) TO "service_role";

REVOKE ALL ON FUNCTION "public"."pilot_medical_list"(uuid, uuid, uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."pilot_medical_list"(uuid, uuid, uuid) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."pilot_medical_list"(uuid, uuid, uuid) TO "service_role";

REVOKE ALL ON FUNCTION "public"."pilot_medical_save"(uuid, uuid, jsonb) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."pilot_medical_save"(uuid, uuid, jsonb) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."pilot_medical_save"(uuid, uuid, jsonb) TO "service_role";

REVOKE ALL ON FUNCTION "public"."pilot_student_access"(uuid, uuid, uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."pilot_student_access"(uuid, uuid, uuid) TO "postgres";

REVOKE ALL ON FUNCTION "public"."pilot_student_profile"(uuid, uuid, uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."pilot_student_profile"(uuid, uuid, uuid) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."pilot_student_profile"(uuid, uuid, uuid) TO "service_role";

REVOKE ALL ON TABLE "public"."pilot_student_medical" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."pilot_student_medical" TO "postgres";

REVOKE ALL ON TABLE "public"."pilot_student_medical_documents" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."pilot_student_medical_documents" TO "postgres";

REVOKE ALL ON TABLE "public"."pilot_student_profiles" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."pilot_student_profiles" TO "postgres";
