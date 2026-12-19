begin;

create function can_manage_teacher_workspace(actor_user_id uuid, target_workspace_id uuid)
returns boolean
language sql
stable
set search_path = public
as $$
    select exists (
        select 1 from workspaces w
        where w.id = target_workspace_id
          and (
              w.owner_user_id = actor_user_id
              or exists (
                  select 1 from workspace_members wm
                  where wm.workspace_id = w.id
                    and wm.user_id = actor_user_id
                    and wm.role = 'teacher'
              )
          )
    );
$$;

create function can_teach_class(actor_user_id uuid, target_class_id uuid)
returns boolean
language sql
stable
set search_path = public
as $$
    select exists (
        select 1 from classes c
        where c.id = target_class_id
          and c.teacher_user_id = actor_user_id
          and can_manage_teacher_workspace(actor_user_id, c.workspace_id)
    );
$$;

revoke all on function can_manage_teacher_workspace(uuid, uuid) from public;
revoke all on function can_teach_class(uuid, uuid) from public;
revoke all on function can_manage_teacher_workspace(uuid, uuid) from anon, authenticated;
revoke all on function can_teach_class(uuid, uuid) from anon, authenticated;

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
    if not can_manage_teacher_workspace(actor_user_id, target_workspace_id) then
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
                      and can_teach_class(actor_user_id, c.id)
                ),
                '[]'::jsonb
            )
        )
        from workspaces w
        where w.id = target_workspace_id
    );
end;
$$;

create or replace function create_teacher_class(
    actor_user_id uuid,
    target_workspace_id uuid,
    subject_value text,
    section_value text,
    school_year_value text,
    scheme_id_value text,
    auto_release_value boolean,
    operation_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    start_year integer;
    end_year integer;
    v_school_year_id uuid;
    v_term_id uuid;
    v_class_id uuid;
    v_workspace_id uuid;
    v_subject text;
    v_section text;
    v_school_year text;
    v_scheme_id text;
    v_auto_release boolean;
begin
    if not can_manage_teacher_workspace(actor_user_id, target_workspace_id) then
        raise exception 'workspace_not_found_or_forbidden' using errcode = 'P0002';
    end if;

    if operation_id is null
        or subject_value is null
        or length(trim(subject_value)) = 0 or length(subject_value) > 160
        or section_value is null
        or length(trim(section_value)) = 0 or length(section_value) > 160
        or school_year_value is null
        or school_year_value !~ '^20[0-9]{2}[[:space:]]*([–-])[[:space:]]*20[0-9]{2}$'
        or scheme_id_value is null
        or scheme_id_value not in (
            'deped-jhs-math-sci',
            'deped-jhs-lang',
            'deped-jhs-mapeh-tle'
        )
        or auto_release_value is null
    then
        raise exception 'invalid_class_input' using errcode = '22023';
    end if;

    perform pg_advisory_xact_lock(hashtextextended(actor_user_id::text || ':' || operation_id::text, 0));

    -- Each audited change flips the boolean; an odd count reverses the current value.
    select c.id, c.workspace_id, c.subject, c.section, sy.name, c.scheme_id,
        case when (
            select count(*) % 2 = 1
            from grade_audit_events e
            where e.entity_type = 'class' and e.entity_id = c.id
              and e.event_type = 'auto_release_changed'
        ) then not c.auto_release else c.auto_release end
    into v_class_id, v_workspace_id, v_subject, v_section, v_school_year, v_scheme_id, v_auto_release
    from classes c
    join terms t on t.id = c.term_id
    join school_years sy on sy.id = t.school_year_id
    where c.teacher_user_id = actor_user_id
      and c.operation_id = create_teacher_class.operation_id;
    if found then
        if v_workspace_id is distinct from target_workspace_id
            or v_subject is distinct from trim(subject_value)
            or v_section is distinct from trim(section_value)
            or regexp_replace(v_school_year, '[[:space:]–-]', '', 'g') is distinct from
                regexp_replace(school_year_value, '[[:space:]–-]', '', 'g')
            or v_scheme_id is distinct from scheme_id_value
            or v_auto_release is distinct from auto_release_value then
            raise exception 'operation_target_mismatch' using errcode = '22023';
        end if;
        return jsonb_build_object('workspaceId', v_workspace_id, 'classId', v_class_id);
    end if;

    start_year := substring(school_year_value from 1 for 4)::integer;
    end_year := substring(school_year_value from '[0-9]{4}$')::integer;
    if end_year <> start_year + 1 then
        raise exception 'invalid_school_year_range' using errcode = '22023';
    end if;

    perform pg_advisory_xact_lock(hashtextextended(target_workspace_id::text, 0));

    select sy.id into v_school_year_id
    from school_years sy
    where sy.workspace_id = target_workspace_id
      and regexp_replace(sy.name, '[[:space:]–-]', '', 'g') = start_year::text || end_year::text
      and sy.starts_on = make_date(start_year, 6, 1)
      and sy.ends_on = make_date(end_year, 3, 31)
    order by sy.created_at
    limit 1;

    if v_school_year_id is null then
        insert into school_years (workspace_id, name, starts_on, ends_on)
        values (
            target_workspace_id,
            start_year::text || '–' || end_year::text,
            make_date(start_year, 6, 1),
            make_date(end_year, 3, 31)
        )
        returning id into v_school_year_id;
    end if;

    select t.id into v_term_id
    from terms t
    where t.school_year_id = v_school_year_id
      and t.name = 'Full year'
    order by t.created_at
    limit 1;

    if v_term_id is null then
        insert into terms (school_year_id, name, starts_on, ends_on)
        values (
            v_school_year_id,
            'Full year',
            make_date(start_year, 6, 1),
            make_date(end_year, 3, 31)
        )
        returning id into v_term_id;
    end if;

    insert into grading_periods (term_id, name, starts_on, ends_on)
    select new_period.term_id, new_period.name, new_period.starts_on, new_period.ends_on
    from (
        values
            (v_term_id, 'Quarter 1', make_date(start_year, 6, 1), make_date(start_year, 8, 31)),
            (v_term_id, 'Quarter 2', make_date(start_year, 9, 1), make_date(start_year, 10, 31)),
            (v_term_id, 'Quarter 3', make_date(start_year, 11, 1), make_date(end_year, 1, 31)),
            (v_term_id, 'Quarter 4', make_date(end_year, 2, 1), make_date(end_year, 3, 31))
    ) as new_period(term_id, name, starts_on, ends_on)
    where not exists (
        select 1 from grading_periods gp
        where gp.term_id = new_period.term_id and gp.name = new_period.name
    );

    insert into classes (
        workspace_id, term_id, teacher_user_id, subject, section,
        auto_release, scheme_id, operation_id
    )
    values (
        target_workspace_id, v_term_id, actor_user_id,
        trim(subject_value), trim(section_value), auto_release_value,
        scheme_id_value, operation_id
    )
    returning id into v_class_id;

    return jsonb_build_object('workspaceId', target_workspace_id, 'classId', v_class_id);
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
      and can_teach_class(actor_user_id, c.id)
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
            or input_student.email !~ '^[^@]+@((example\.(com|net|org))|([^@.]+\.)+(test|invalid|example))$'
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

create or replace function create_teacher_assessment(
    actor_user_id uuid,
    target_class_id uuid,
    target_period_id uuid,
    title_value text,
    category_id_value text,
    max_points_value numeric,
    operation_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    class_row classes%rowtype;
    assessment_row assessments%rowtype;
begin
    select c.* into class_row
    from classes c
    where c.id = target_class_id
      and can_teach_class(actor_user_id, c.id);

    if not found then
        raise exception 'class_not_found_or_forbidden' using errcode = 'P0002';
    end if;
    if operation_id is null
        or title_value is null
        or length(trim(title_value)) = 0 or length(title_value) > 200
        or category_id_value is null
        or category_id_value not in ('ww', 'pt', 'qa')
        or max_points_value is null
        or max_points_value <= 0 or max_points_value > 1000000
    then
        raise exception 'invalid_assessment_input' using errcode = '22023';
    end if;

    perform pg_advisory_xact_lock(hashtextextended(actor_user_id::text || ':' || operation_id::text, 0));

    select a.* into assessment_row
    from assessments a
    where a.created_by_user_id = actor_user_id
      and a.operation_id = create_teacher_assessment.operation_id;
    if found then
        if assessment_row.class_id is distinct from target_class_id
            or assessment_row.grading_period_id is distinct from target_period_id
            or assessment_row.title is distinct from trim(title_value)
            or assessment_row.category_name is distinct from category_id_value
            or assessment_row.max_points is distinct from max_points_value then
            raise exception 'operation_target_mismatch' using errcode = '22023';
        end if;
        return jsonb_build_object(
            'id', assessment_row.id,
            'periodId', assessment_row.grading_period_id,
            'title', assessment_row.title,
            'categoryId', assessment_row.category_name,
            'maxPoints', assessment_row.max_points,
            'createdAt', assessment_row.created_at,
            'releasedAt', assessment_row.released_at,
            'scores', '[]'::jsonb
        );
    end if;

    if not exists (
        select 1 from grading_periods gp
        where gp.id = target_period_id and gp.term_id = class_row.term_id
    ) then
        raise exception 'period_not_found_or_forbidden' using errcode = 'P0002';
    end if;

    insert into assessments (
        class_id, grading_period_id, title, category_name, max_points,
        released_at, created_by_user_id, operation_id
    )
    values (
        target_class_id, target_period_id, trim(title_value), category_id_value,
        max_points_value, null, actor_user_id, operation_id
    )
    returning * into assessment_row;

    return jsonb_build_object(
        'id', assessment_row.id,
        'periodId', assessment_row.grading_period_id,
        'title', assessment_row.title,
        'categoryId', assessment_row.category_name,
        'maxPoints', assessment_row.max_points,
        'createdAt', assessment_row.created_at,
        'releasedAt', assessment_row.released_at,
        'scores', '[]'::jsonb
    );
end;
$$;

create or replace function release_teacher_assessment(actor_user_id uuid, target_assessment_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    assessment_row assessments%rowtype;
begin
    update assessments a
    set released_at = coalesce(a.released_at, now())
    where a.id = target_assessment_id
      and can_teach_class(actor_user_id, a.class_id)
    returning a.* into assessment_row;

    if not found then
        raise exception 'assessment_not_found_or_forbidden' using errcode = 'P0002';
    end if;

    return jsonb_build_object('id', assessment_row.id, 'releasedAt', assessment_row.released_at);
end;
$$;

create or replace function set_teacher_class_auto_release(
    actor_user_id uuid,
    target_class_id uuid,
    auto_release_value boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    class_row classes%rowtype;
begin
    if auto_release_value is null then
        raise exception 'invalid_auto_release' using errcode = '22023';
    end if;

    update classes c
    set auto_release = auto_release_value
    where c.id = target_class_id
      and can_teach_class(actor_user_id, c.id)
    returning c.* into class_row;

    if not found then
        raise exception 'class_not_found_or_forbidden' using errcode = 'P0002';
    end if;

    return jsonb_build_object('id', class_row.id, 'autoRelease', class_row.auto_release);
end;
$$;

create or replace function save_score(
    actor_user_id uuid,
    target_assessment_id uuid,
    target_student_user_id uuid,
    new_points numeric,
    new_comment text,
    change_note text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    assessment_row assessments%rowtype;
    old_score scores%rowtype;
    saved_score scores%rowtype;
    event_type text;
    assessment_was_released boolean;
begin
    select a.*
    into assessment_row
    from assessments a
    join classes c on c.id = a.class_id
    where a.id = target_assessment_id
      and can_teach_class(actor_user_id, c.id)
    for update of a;

    if not found then
        raise exception 'assessment_not_found_or_forbidden' using errcode = 'P0002';
    end if;

    assessment_was_released := assessment_row.released_at is not null;

    if exists (
        select 1
        from classes c
        where c.id = assessment_row.class_id
          and c.auto_release
    ) and assessment_row.released_at is null then
        update assessments
        set released_at = now()
        where id = assessment_row.id
        returning * into assessment_row;
    end if;

    if not exists (
        select 1
        from class_enrollments ce
        where ce.class_id = assessment_row.class_id
          and ce.student_user_id = target_student_user_id
          and ce.status = 'active'
    ) then
        raise exception 'student_not_enrolled' using errcode = 'P0002';
    end if;

    if new_points is not null and (new_points < 0 or new_points > assessment_row.max_points) then
        raise exception 'score_out_of_range' using errcode = '22003';
    end if;

    select s.*
    into old_score
    from scores s
    where s.assessment_id = target_assessment_id
      and s.student_user_id = target_student_user_id
    for update;

    if found
        and old_score.points is not distinct from new_points
        and old_score.comment = coalesce(new_comment, '')
    then
        return jsonb_build_object(
            'assessmentId', old_score.assessment_id,
            'studentUserId', old_score.student_user_id,
            'points', old_score.points,
            'comment', old_score.comment,
            'updatedAfterReleaseAt', old_score.updated_after_release_at,
            'updatedAt', old_score.updated_at,
            'releasedAt', assessment_row.released_at
        );
    end if;

    event_type := case when found then 'updated' else 'created' end;

    insert into scores (
        assessment_id,
        student_user_id,
        points,
        comment,
        updated_after_release_at,
        updated_by_user_id
    )
    values (
        target_assessment_id,
        target_student_user_id,
        new_points,
        coalesce(new_comment, ''),
        case
            when event_type = 'updated' and assessment_was_released then now()
            else null
        end,
        actor_user_id
    )
    on conflict (assessment_id, student_user_id)
    do update set
        points = excluded.points,
        comment = excluded.comment,
        updated_after_release_at = case
            when event_type = 'updated' and assessment_was_released then now()
            else scores.updated_after_release_at
        end,
        updated_by_user_id = excluded.updated_by_user_id,
        updated_at = now()
    returning * into saved_score;

    insert into score_audit_events (
        assessment_id,
        student_user_id,
        actor_user_id,
        event_type,
        old_points,
        new_points,
        old_comment,
        new_comment,
        note
    )
    values (
        target_assessment_id,
        target_student_user_id,
        actor_user_id,
        event_type,
        case when event_type = 'created' then null else old_score.points end,
        new_points,
        case when event_type = 'created' then null else old_score.comment end,
        coalesce(new_comment, ''),
        coalesce(change_note, '')
    );

    return jsonb_build_object(
        'assessmentId', saved_score.assessment_id,
        'studentUserId', saved_score.student_user_id,
        'points', saved_score.points,
        'comment', saved_score.comment,
        'updatedAfterReleaseAt', saved_score.updated_after_release_at,
        'updatedAt', saved_score.updated_at,
        'releasedAt', assessment_row.released_at
    );
end;
$$;

create or replace function teacher_attendance(actor_user_id uuid, action_value text, input_value jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    class_row classes%rowtype;
    schedule_row class_schedules%rowtype;
    term_row terms%rowtype;
    class_id_value uuid := (input_value->>'classId')::uuid;
    schedule_id_value uuid;
    day_value date;
    student_id_value uuid;
    status_value text;
    editing_value boolean;
    affected integer;
begin
    select c.* into class_row
    from classes c
    where c.id = class_id_value and can_teach_class(actor_user_id, c.id)
    for update;
    if not found then raise exception 'class_not_found_or_forbidden'; end if;

    select * into strict term_row from terms where id = class_row.term_id;

    if action_value = 'loadAttendance' then
        day_value := (input_value->>'date')::date;
        return jsonb_build_object(
            'room', class_row.room,
            'termStart', term_row.starts_on,
            'termEnd', term_row.ends_on,
            'schedules', coalesce((
                select jsonb_agg(jsonb_build_object(
                    'id', s.id, 'weekday', s.weekday,
                    'startTime', to_char(s.starts_at, 'HH24:MI'),
                    'endTime', to_char(s.ends_at, 'HH24:MI'),
                    'locked', exists (select 1 from period_attendance a where a.schedule_id = s.id)
                ) order by s.weekday, s.starts_at)
                from class_schedules s where s.class_id = class_id_value
            ), '[]'::jsonb),
            'roomLocked', exists (
                select 1 from period_attendance a join class_schedules s on s.id = a.schedule_id
                where s.class_id = class_id_value
            ),
            'records', coalesce((
                select jsonb_agg(jsonb_build_object(
                    'scheduleId', a.schedule_id, 'studentId', a.student_user_id,
                    'status', a.status, 'markedByTeacherId', a.marked_by_user_id,
                    'updatedAt', a.updated_at
                ))
                from period_attendance a join class_schedules s on s.id = a.schedule_id
                where s.class_id = class_id_value and a.attended_on = day_value
            ), '[]'::jsonb)
        );
    elsif action_value = 'setAttendanceRoom' then
        if input_value->>'room' is null or length(trim(input_value->>'room')) = 0
           or length(input_value->>'room') > 120 then
            raise exception 'invalid_room';
        end if;
        if class_row.room <> trim(input_value->>'room') and exists (
            select 1 from period_attendance a join class_schedules s on s.id = a.schedule_id
            where s.class_id = class_id_value
        ) then
            raise exception 'attendance_room_locked';
        end if;
        update classes set room = trim(input_value->>'room') where id = class_id_value;
    elsif action_value in ('saveAttendanceSchedule', 'deleteAttendanceSchedule') then
        schedule_id_value := (input_value->>'scheduleId')::uuid;
        select * into schedule_row from class_schedules where id = schedule_id_value;
        if found and schedule_row.class_id <> class_id_value then
            raise exception 'schedule_not_found_or_forbidden';
        end if;
        if action_value = 'saveAttendanceSchedule' then
            if jsonb_typeof(input_value->'editing') is distinct from 'boolean' then
                raise exception 'invalid_schedule_operation';
            end if;
            editing_value := (input_value->>'editing')::boolean;
            if editing_value and schedule_row.id is null then
                raise exception 'attendance_schedule_missing';
            end if;
            if not editing_value and schedule_row.id is not null then
                if schedule_row.weekday = (input_value->>'weekday')::integer
                   and schedule_row.starts_at = (input_value->>'startTime')::time
                   and schedule_row.ends_at = (input_value->>'endTime')::time then
                    return '{}'::jsonb;
                end if;
                raise exception 'operation_target_mismatch';
            end if;
        elsif schedule_row.id is null then
            raise exception 'schedule_not_found_or_forbidden';
        end if;
        if schedule_row.id is not null and exists (
            select 1 from period_attendance where schedule_id = schedule_id_value
        ) then
            raise exception 'attendance_schedule_locked';
        end if;
        if action_value = 'deleteAttendanceSchedule' then
            delete from class_schedules where id = schedule_id_value;
        elsif editing_value then
            update class_schedules set weekday = (input_value->>'weekday')::integer,
                starts_at = (input_value->>'startTime')::time,
                ends_at = (input_value->>'endTime')::time
            where id = schedule_id_value and class_id = class_id_value;
        else
            insert into class_schedules (id, class_id, weekday, starts_at, ends_at)
            values (schedule_id_value, class_id_value, (input_value->>'weekday')::integer,
                    (input_value->>'startTime')::time, (input_value->>'endTime')::time);
        end if;
    elsif action_value in ('markAttendance', 'markUnmarkedPresent', 'clearAttendance') then
        schedule_id_value := (input_value->>'scheduleId')::uuid;
        day_value := (input_value->>'date')::date;
        select * into schedule_row from class_schedules
        where id = schedule_id_value and class_id = class_id_value;
        if not found then raise exception 'schedule_not_found_or_forbidden'; end if;
        if extract(dow from day_value) <> schedule_row.weekday then
            raise exception 'attendance_date_mismatch';
        end if;
        if action_value <> 'clearAttendance'
           and (day_value < term_row.starts_on or day_value > term_row.ends_on) then
            raise exception 'attendance_date_outside_term';
        end if;
        if length(trim(class_row.room)) = 0 then raise exception 'attendance_room_required'; end if;
        if action_value in ('markAttendance', 'clearAttendance') then
            student_id_value := (input_value->>'studentId')::uuid;
            if not exists (select 1 from class_enrollments where class_id = class_id_value
                           and student_user_id = student_id_value and status = 'active') then
                raise exception 'student_not_enrolled';
            end if;
            if action_value = 'clearAttendance' then
                -- Keep the row so clearing a mistake never unlocks the historical period or room.
                update period_attendance set status = null, marked_by_user_id = actor_user_id, updated_at = now()
                where schedule_id = schedule_id_value and attended_on = day_value and student_user_id = student_id_value;
            else
                status_value := input_value->>'status';
                if status_value is null or status_value not in ('present', 'tardy', 'absent') then
                    raise exception 'invalid_attendance_status';
                end if;
                insert into period_attendance (schedule_id, attended_on, student_user_id, status, marked_by_user_id)
                values (schedule_id_value, day_value, student_id_value, status_value, actor_user_id)
                on conflict (schedule_id, attended_on, student_user_id) do update
                set status = excluded.status, marked_by_user_id = excluded.marked_by_user_id, updated_at = now();
            end if;
        else
            insert into period_attendance (schedule_id, attended_on, student_user_id, status, marked_by_user_id)
            select schedule_id_value, day_value, e.student_user_id, 'present', actor_user_id
            from class_enrollments e where e.class_id = class_id_value and e.status = 'active'
            on conflict (schedule_id, attended_on, student_user_id) do update
            set status = 'present', marked_by_user_id = excluded.marked_by_user_id, updated_at = now()
            where period_attendance.status is null;
            get diagnostics affected = row_count;
            return jsonb_build_object('count', affected);
        end if;
    else
        raise exception 'invalid_attendance_action';
    end if;
    return '{}'::jsonb;
end;
$$;

commit;
