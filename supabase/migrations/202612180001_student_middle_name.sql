begin;

alter table app_users
    add column if not exists middle_name text;

alter table app_users
    drop constraint if exists app_users_synthetic_middle_name_length;

alter table app_users
    add constraint app_users_synthetic_middle_name_length
        check (middle_name is null or length(trim(middle_name)) <= 80);

create or replace function get_teacher_workspace_data(actor_user_id uuid, target_workspace_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
    actor app_users%rowtype;
begin
    if not exists (
        select 1
        from workspaces w
        where w.id = target_workspace_id
          and (
              w.owner_user_id = actor_user_id
              or exists (
                  select 1
                  from workspace_members wm
                  where wm.workspace_id = w.id
                    and wm.user_id = actor_user_id
                    and wm.role = 'teacher'
              )
          )
    ) then
        raise exception 'workspace_not_found_or_forbidden' using errcode = 'P0002';
    end if;

    select * into actor
    from app_users
    where id = actor_user_id;

    if not found then
        raise exception 'teacher_not_found_or_forbidden' using errcode = 'P0002';
    end if;

    return (
        select jsonb_build_object(
            'workspaceId', w.id,
            'name', w.name,
            'teacher', jsonb_build_object(
                'id', actor.id,
                'displayName', actor.display_name,
                'email', actor.email
            ),
            'classes', coalesce(
                (
                    select jsonb_agg(
                        jsonb_build_object(
                            'id', c.id,
                            'subject', c.subject,
                            'section', c.section,
                            'schoolYear', sy.name,
                            'schemeId', c.scheme_id,
                            'autoRelease', c.auto_release,
                            'periods', coalesce(
                                (
                                    select jsonb_agg(
                                        jsonb_build_object(
                                            'id', gp.id,
                                            'name', gp.name
                                        )
                                        order by gp.starts_on, gp.id
                                    )
                                    from grading_periods gp
                                    where gp.term_id = c.term_id
                                ),
                                '[]'::jsonb
                            ),
                            'students', coalesce(
                                (
                                    select jsonb_agg(
                                        jsonb_build_object(
                                            'id', student.id,
                                            'firstName', coalesce(student.first_name, split_part(student.display_name, ' ', 1)),
                                            'middleName', student.middle_name,
                                            'lastName', coalesce(
                                                student.last_name,
                                                btrim(substr(
                                                    student.display_name,
                                                    length(split_part(student.display_name, ' ', 1)) + 1
                                                ))
                                            ),
                                            'email', student.email,
                                            'status', ce.status
                                        )
                                        order by student.last_name, student.first_name, student.email
                                    )
                                    from class_enrollments ce
                                    join app_users student on student.id = ce.student_user_id
                                    where ce.class_id = c.id
                                ),
                                '[]'::jsonb
                            ),
                            'assessments', coalesce(
                                (
                                    select jsonb_agg(
                                        jsonb_build_object(
                                            'id', a.id,
                                            'periodId', a.grading_period_id,
                                            'title', a.title,
                                            'categoryId', case a.category_name
                                                when 'Written Work' then 'ww'
                                                when 'Performance Tasks' then 'pt'
                                                when 'Performance Task' then 'pt'
                                                when 'Quarterly Assessment' then 'qa'
                                                when 'Quarterly Exam' then 'qa'
                                                else a.category_name
                                            end,
                                            'maxPoints', a.max_points,
                                            'createdAt', a.created_at,
                                            'releasedAt', a.released_at,
                                            'scores', coalesce(
                                                (
                                                    select jsonb_agg(
                                                        jsonb_build_object(
                                                            'studentId', s.student_user_id,
                                                            'points', s.points,
                                                            'comment', s.comment,
                                                            'updatedAt', s.updated_at,
                                                            'updatedAfterReleaseAt', s.updated_after_release_at
                                                        )
                                                        order by s.student_user_id
                                                    )
                                                    from scores s
                                                    where s.assessment_id = a.id
                                                ),
                                                '[]'::jsonb
                                            )
                                        )
                                        order by a.created_at, a.id
                                    )
                                    from assessments a
                                    where a.class_id = c.id
                                ),
                                '[]'::jsonb
                            )
                        )
                        order by c.subject, c.section, c.id
                    )
                    from classes c
                    join terms t on t.id = c.term_id
                    join school_years sy on sy.id = t.school_year_id
                    where c.workspace_id = target_workspace_id
                      and c.teacher_user_id = actor_user_id
                ),
                '[]'::jsonb
            )
        )
        from workspaces w
        where w.id = target_workspace_id
    );
end;
$$;

create or replace function add_teacher_students(
    actor_user_id uuid,
    target_class_id uuid,
    students_value jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    class_row classes%rowtype;
    input_student record;
    student_row app_users%rowtype;
    result_students jsonb := '[]'::jsonb;
begin
    select c.* into class_row
    from classes c
    where c.id = target_class_id
      and c.teacher_user_id = actor_user_id
      and (
          exists (
              select 1 from workspaces w
              where w.id = c.workspace_id and w.owner_user_id = actor_user_id
          )
          or exists (
              select 1
              from workspace_members wm
              where wm.workspace_id = c.workspace_id
                and wm.user_id = actor_user_id
                and wm.role = 'teacher'
          )
      )
    for update;

    if not found then
        raise exception 'class_not_found_or_forbidden' using errcode = 'P0002';
    end if;

    if jsonb_typeof(students_value) <> 'array'
        or jsonb_array_length(students_value) = 0
        or jsonb_array_length(students_value) > 100
    then
        raise exception 'invalid_students_input' using errcode = '22023';
    end if;

    for input_student in
        select
            trim(value ->> 'firstName') as first_name,
            nullif(trim(value ->> 'middleName'), '') as middle_name,
            trim(value ->> 'lastName') as last_name,
            lower(trim(value ->> 'email')) as email
        from jsonb_array_elements(students_value) value
    loop
        if input_student.first_name is null
            or length(input_student.first_name) = 0
            or length(input_student.first_name) > 80
            or input_student.middle_name is not null
            and length(input_student.middle_name) > 80
            or input_student.last_name is null
            or length(input_student.last_name) = 0
            or length(input_student.last_name) > 80
            or input_student.email is null
            or length(input_student.email) > 254
            or input_student.email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
        then
            raise exception 'invalid_student_input' using errcode = '22023';
        end if;

        perform pg_advisory_xact_lock(hashtextextended(input_student.email, 0));

        select u.* into student_row
        from app_users u
        where lower(u.email) = input_student.email;

        if found then
            if student_row.is_synthetic_profile = false or student_row.auth_subject is not null
                or exists (
                    select 1
                    from workspace_members wm
                    where wm.user_id = student_row.id
                      and wm.workspace_id <> class_row.workspace_id
                )
            then
                raise exception 'student_email_not_available' using errcode = '23505';
            end if;
            update app_users
            set first_name = input_student.first_name,
                middle_name = input_student.middle_name,
                last_name = input_student.last_name,
                display_name = trim(concat_ws(' ', input_student.first_name, input_student.middle_name, input_student.last_name))
            where id = student_row.id
            returning * into student_row;
        else
            insert into app_users (
                email,
                display_name,
                first_name,
                middle_name,
                last_name,
                is_synthetic_profile
            )
            values (
                input_student.email,
                trim(concat_ws(' ', input_student.first_name, input_student.middle_name, input_student.last_name)),
                input_student.first_name,
                input_student.middle_name,
                input_student.last_name,
                true
            )
            returning * into student_row;
        end if;

        insert into workspace_members (workspace_id, user_id, role)
        values (class_row.workspace_id, student_row.id, 'student')
        on conflict (workspace_id, user_id) do nothing;

        insert into class_enrollments (class_id, student_user_id, status)
        values (target_class_id, student_row.id, 'active')
        on conflict (class_id, student_user_id) do update set status = 'active';

        result_students := (
            select case
                when not exists (
                    select 1
                    from jsonb_array_elements(result_students) existing
                    where existing ->> 'email' = input_student.email
                ) then result_students || jsonb_build_array(
                    jsonb_build_object(
                        'id', student_row.id,
                        'firstName', student_row.first_name,
                        'middleName', student_row.middle_name,
                        'lastName', student_row.last_name,
                        'email', student_row.email,
                        'status', 'active'
                    )
                )
                else result_students
            end
        );
    end loop;

    return jsonb_build_object('students', result_students);
end;
$$;

commit;
