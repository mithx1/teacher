begin;

alter table app_users
    add column first_name text,
    add column last_name text,
    add column is_synthetic_profile boolean not null default false;

alter table app_users
    add constraint app_users_synthetic_names_complete
        check (
            is_synthetic_profile = false
            or (
                first_name is not null
                and last_name is not null
                and length(trim(first_name)) > 0
                and length(trim(last_name)) > 0
                and auth_issuer is null
                and auth_subject is null
            )
        );

alter table classes
    add column scheme_id text not null default 'deped-jhs-math-sci';

alter table classes
    add constraint classes_scheme_id_valid
        check (
            scheme_id in (
                'deped-jhs-math-sci',
                'deped-jhs-lang',
                'deped-jhs-mapeh-tle'
            )
        );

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
      and c.teacher_user_id = actor_user_id
      and (
          exists (
              select 1
              from workspaces w
              where w.id = c.workspace_id
                and w.owner_user_id = actor_user_id
          )
          or exists (
              select 1
              from workspace_members wm
              where wm.workspace_id = c.workspace_id
                and wm.user_id = actor_user_id
                and wm.role = 'teacher'
          )
      )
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
        case when assessment_was_released then now() else null end,
        actor_user_id
    )
    on conflict (assessment_id, student_user_id)
    do update set
        points = excluded.points,
        comment = excluded.comment,
        updated_after_release_at = case
            when assessment_was_released then now()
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
        'updatedAt', saved_score.updated_at
    );
end;
$$;

revoke all on function save_score(uuid, uuid, uuid, numeric, text, text) from public;
grant execute on function save_score(uuid, uuid, uuid, numeric, text, text) to service_role;

create function get_teacher_workspace_data(actor_user_id uuid, target_workspace_id uuid)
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
                                            'firstName', coalesce(
                                                student.first_name,
                                                split_part(student.display_name, ' ', 1)
                                            ),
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

create function create_teacher_class(
    actor_user_id uuid,
    target_workspace_id uuid,
    subject_value text,
    section_value text,
    school_year_value text,
    scheme_id_value text,
    auto_release_value boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    start_year integer;
    end_year integer;
    school_year_id uuid;
    term_id uuid;
    class_id uuid;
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

    if subject_value is null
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

    start_year := substring(school_year_value from 1 for 4)::integer;
    end_year := substring(school_year_value from '[0-9]{4}$')::integer;
    if end_year <> start_year + 1 then
        raise exception 'invalid_school_year_range' using errcode = '22023';
    end if;

    perform pg_advisory_xact_lock(hashtextextended(target_workspace_id::text, 0));

    select sy.id into school_year_id
    from school_years sy
    where sy.workspace_id = target_workspace_id
      and sy.name = trim(school_year_value)
      and sy.starts_on = make_date(start_year, 6, 1)
      and sy.ends_on = make_date(end_year, 3, 31)
    order by sy.created_at
    limit 1;

    if school_year_id is null then
        insert into school_years (workspace_id, name, starts_on, ends_on)
        values (
            target_workspace_id,
            trim(school_year_value),
            make_date(start_year, 6, 1),
            make_date(end_year, 3, 31)
        )
        returning id into school_year_id;
    end if;

    select t.id into term_id
    from terms t
    where t.school_year_id = school_year_id
      and t.name = 'Full year'
    order by t.created_at
    limit 1;

    if term_id is null then
        insert into terms (school_year_id, name, starts_on, ends_on)
        values (
            school_year_id,
            'Full year',
            make_date(start_year, 6, 1),
            make_date(end_year, 3, 31)
        )
        returning id into term_id;
    end if;

    insert into grading_periods (term_id, name, starts_on, ends_on)
    select new_period.term_id, new_period.name, new_period.starts_on, new_period.ends_on
    from (
        values
            (term_id, 'Quarter 1', make_date(start_year, 6, 1), make_date(start_year, 8, 31)),
            (term_id, 'Quarter 2', make_date(start_year, 9, 1), make_date(start_year, 10, 31)),
            (term_id, 'Quarter 3', make_date(start_year, 11, 1), make_date(end_year, 1, 31)),
            (term_id, 'Quarter 4', make_date(end_year, 2, 1), make_date(end_year, 3, 31))
    ) as new_period(term_id, name, starts_on, ends_on)
    where not exists (
        select 1 from grading_periods gp
        where gp.term_id = new_period.term_id and gp.name = new_period.name
    );

    insert into classes (
        workspace_id,
        term_id,
        teacher_user_id,
        subject,
        section,
        auto_release,
        scheme_id
    )
    values (
        target_workspace_id,
        term_id,
        actor_user_id,
        trim(subject_value),
        trim(section_value),
        coalesce(auto_release_value, false),
        scheme_id_value
    )
    returning id into class_id;

    return jsonb_build_object('workspaceId', target_workspace_id, 'classId', class_id);
end;
$$;

create function add_teacher_students(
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
              select 1 from workspace_members wm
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
            trim(value ->> 'lastName') as last_name,
            lower(trim(value ->> 'email')) as email
        from jsonb_array_elements(students_value) value
    loop
        if input_student.first_name is null
            or length(input_student.first_name) = 0
            or length(input_student.first_name) > 80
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
                last_name = input_student.last_name,
                display_name = input_student.first_name || ' ' || input_student.last_name
            where id = student_row.id
            returning * into student_row;
        else
            insert into app_users (
                email,
                display_name,
                first_name,
                last_name,
                is_synthetic_profile
            )
            values (
                input_student.email,
                input_student.first_name || ' ' || input_student.last_name,
                input_student.first_name,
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

create function create_teacher_assessment(
    actor_user_id uuid,
    target_class_id uuid,
    target_period_id uuid,
    title_value text,
    category_id_value text,
    max_points_value numeric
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
      and c.teacher_user_id = actor_user_id
      and (
          exists (
              select 1 from workspaces w
              where w.id = c.workspace_id and w.owner_user_id = actor_user_id
          )
          or exists (
              select 1 from workspace_members wm
              where wm.workspace_id = c.workspace_id
                and wm.user_id = actor_user_id
                and wm.role = 'teacher'
          )
      );

    if not found then
        raise exception 'class_not_found_or_forbidden' using errcode = 'P0002';
    end if;
    if title_value is null
        or length(trim(title_value)) = 0 or length(title_value) > 200
        or category_id_value is null
        or category_id_value not in ('ww', 'pt', 'qa')
        or max_points_value is null
        or max_points_value <= 0 or max_points_value > 1000000
    then
        raise exception 'invalid_assessment_input' using errcode = '22023';
    end if;
    if not exists (
        select 1 from grading_periods gp
        where gp.id = target_period_id and gp.term_id = class_row.term_id
    ) then
        raise exception 'period_not_found_or_forbidden' using errcode = 'P0002';
    end if;

    insert into assessments (
        class_id,
        grading_period_id,
        title,
        category_name,
        max_points,
        released_at,
        created_by_user_id
    )
    values (
        target_class_id,
        target_period_id,
        trim(title_value),
        category_id_value,
        max_points_value,
        null,
        actor_user_id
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

create function release_teacher_assessment(actor_user_id uuid, target_assessment_id uuid)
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
      and exists (
          select 1
          from classes c
          where c.id = a.class_id
            and c.teacher_user_id = actor_user_id
            and (
                exists (
                    select 1 from workspaces w
                    where w.id = c.workspace_id and w.owner_user_id = actor_user_id
                )
                or exists (
                    select 1 from workspace_members wm
                    where wm.workspace_id = c.workspace_id
                      and wm.user_id = actor_user_id
                      and wm.role = 'teacher'
                )
            )
      )
    returning a.* into assessment_row;

    if not found then
        raise exception 'assessment_not_found_or_forbidden' using errcode = 'P0002';
    end if;

    return jsonb_build_object('id', assessment_row.id, 'releasedAt', assessment_row.released_at);
end;
$$;

create function set_teacher_class_auto_release(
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
      and c.teacher_user_id = actor_user_id
      and (
          exists (
              select 1 from workspaces w
              where w.id = c.workspace_id and w.owner_user_id = actor_user_id
          )
          or exists (
              select 1 from workspace_members wm
              where wm.workspace_id = c.workspace_id
                and wm.user_id = actor_user_id
                and wm.role = 'teacher'
          )
      )
    returning c.* into class_row;

    if not found then
        raise exception 'class_not_found_or_forbidden' using errcode = 'P0002';
    end if;

    return jsonb_build_object('id', class_row.id, 'autoRelease', class_row.auto_release);
end;
$$;

revoke all on function get_teacher_workspace_data(uuid, uuid) from public;
revoke all on function create_teacher_class(uuid, uuid, text, text, text, text, boolean) from public;
revoke all on function add_teacher_students(uuid, uuid, jsonb) from public;
revoke all on function create_teacher_assessment(uuid, uuid, uuid, text, text, numeric) from public;
revoke all on function release_teacher_assessment(uuid, uuid) from public;
revoke all on function set_teacher_class_auto_release(uuid, uuid, boolean) from public;

grant execute on function get_teacher_workspace_data(uuid, uuid) to service_role;
grant execute on function create_teacher_class(uuid, uuid, text, text, text, text, boolean) to service_role;
grant execute on function add_teacher_students(uuid, uuid, jsonb) to service_role;
grant execute on function create_teacher_assessment(uuid, uuid, uuid, text, text, numeric) to service_role;
grant execute on function release_teacher_assessment(uuid, uuid) to service_role;
grant execute on function set_teacher_class_auto_release(uuid, uuid, boolean) to service_role;

commit;
