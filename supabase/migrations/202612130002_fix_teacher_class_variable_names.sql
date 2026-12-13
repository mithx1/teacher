begin;

create or replace function create_teacher_class(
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
    v_school_year_id uuid;
    v_term_id uuid;
    v_class_id uuid;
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
        v_term_id,
        actor_user_id,
        trim(subject_value),
        trim(section_value),
        coalesce(auto_release_value, false),
        scheme_id_value
    )
    returning id into v_class_id;

    return jsonb_build_object('workspaceId', target_workspace_id, 'classId', v_class_id);
end;
$$;

revoke all on function create_teacher_class(uuid, uuid, text, text, text, text, boolean) from public;
grant execute on function create_teacher_class(uuid, uuid, text, text, text, text, boolean) to service_role;

commit;
