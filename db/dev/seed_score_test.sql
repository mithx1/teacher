begin;

do $$
declare
    v_teacher_id uuid;
    v_student_id uuid;
    v_workspace_id uuid;
    v_school_year_id uuid;
    v_term_id uuid;
    v_period_id uuid;
    v_class_id uuid;
begin
    select id into v_teacher_id
    from app_users
    where email = 'dev-teacher@example.invalid';

    if v_teacher_id is null then
        raise exception 'Development teacher mapping was not found';
    end if;

    insert into app_users (email, display_name)
    values ('dev-student@example.invalid', 'Development Student')
    on conflict (email) do update set display_name = excluded.display_name
    returning id into v_student_id;

    select id into v_workspace_id
    from workspaces
    where owner_user_id = v_teacher_id
      and name = 'Development workspace';
    if v_workspace_id is null then
        insert into workspaces (name, owner_user_id)
        values ('Development workspace', v_teacher_id)
        returning id into v_workspace_id;
    end if;

    insert into workspace_members (workspace_id, user_id, role)
    values (v_workspace_id, v_teacher_id, 'teacher')
    on conflict (workspace_id, user_id) do update set role = excluded.role;
    insert into workspace_members (workspace_id, user_id, role)
    values (v_workspace_id, v_student_id, 'student')
    on conflict (workspace_id, user_id) do update set role = excluded.role;

    select id into v_school_year_id
    from school_years
    where workspace_id = v_workspace_id
      and name = '2026–2027';
    if v_school_year_id is null then
        insert into school_years (workspace_id, name, starts_on, ends_on)
        values (v_workspace_id, '2026–2027', '2026-06-01', '2027-03-31')
        returning id into v_school_year_id;
    end if;

    select id into v_term_id
    from terms
    where school_year_id = v_school_year_id
      and name = 'School year';
    if v_term_id is null then
        insert into terms (school_year_id, name, starts_on, ends_on)
        values (v_school_year_id, 'School year', '2026-06-01', '2027-03-31')
        returning id into v_term_id;
    end if;

    select id into v_period_id
    from grading_periods
    where term_id = v_term_id
      and name = 'Quarter 1';
    if v_period_id is null then
        insert into grading_periods (term_id, name, starts_on, ends_on)
        values (v_term_id, 'Quarter 1', '2026-06-01', '2026-08-31')
        returning id into v_period_id;
    end if;

    select id into v_class_id
    from classes
    where workspace_id = v_workspace_id
      and teacher_user_id = v_teacher_id
      and subject = 'Mathematics 9'
      and section = 'Development';
    if v_class_id is null then
        insert into classes (
            workspace_id,
            term_id,
            teacher_user_id,
            subject,
            section,
            room
        )
        values (
            v_workspace_id,
            v_term_id,
            v_teacher_id,
            'Mathematics 9',
            'Development',
            'Room 204'
        )
        returning id into v_class_id;
    end if;

    insert into class_enrollments (class_id, student_user_id, status)
    values (v_class_id, v_student_id, 'active')
    on conflict (class_id, student_user_id) do update set status = 'active';

    insert into assessments (
        class_id,
        grading_period_id,
        title,
        category_name,
        max_points,
        created_by_user_id
    )
    select
        v_class_id,
        v_period_id,
        'Database connection quiz',
        'Written Work',
        20,
        v_teacher_id
    where not exists (
        select 1
        from assessments a
        where a.class_id = v_class_id
          and title = 'Database connection quiz'
    );
end;
$$;

commit;
