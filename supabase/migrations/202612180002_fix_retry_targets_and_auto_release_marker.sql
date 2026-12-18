begin;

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
    if not exists (
        select 1
        from workspaces w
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
    ) then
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
            or v_school_year is distinct from trim(school_year_value)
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
      and sy.name = trim(school_year_value)
      and sy.starts_on = make_date(start_year, 6, 1)
      and sy.ends_on = make_date(end_year, 3, 31)
    order by sy.created_at
    limit 1;

    if v_school_year_id is null then
        insert into school_years (workspace_id, name, starts_on, ends_on)
        values (
            target_workspace_id,
            trim(school_year_value),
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

revoke all on function create_teacher_class(uuid, uuid, text, text, text, text, boolean, uuid) from public;
revoke all on function create_teacher_assessment(uuid, uuid, uuid, text, text, numeric, uuid) from public;
grant execute on function create_teacher_class(uuid, uuid, text, text, text, text, boolean, uuid) to service_role;
grant execute on function create_teacher_assessment(uuid, uuid, uuid, text, text, numeric, uuid) to service_role;

commit;
