begin;

create or replace function provision_confirmed_user(
    auth_issuer_value text,
    auth_subject_value text,
    email_value text,
    display_name_value text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    app_user app_users%rowtype;
    v_workspace_id uuid;
    workspace_name text := coalesce(nullif(trim(display_name_value), ''), email_value) || ' workspace';
begin
    if length(trim(auth_issuer_value)) = 0 or length(trim(auth_subject_value)) = 0 then
        raise exception 'invalid_auth_identity';
    end if;
    perform pg_advisory_xact_lock(hashtextextended(auth_issuer_value || ':' || auth_subject_value, 0));

    select u.* into app_user
    from app_users u
    where u.auth_issuer = auth_issuer_value
      and u.auth_subject = auth_subject_value;
    if found then
        return jsonb_build_object(
            'id', app_user.id,
            'displayName', app_user.display_name,
            'email', app_user.email
        );
    end if;

    select u.* into app_user
    from app_users u
    where lower(u.email) = lower(email_value);
    if found then
        if app_user.auth_subject is not null then
            raise exception 'email_already_linked';
        end if;
        if app_user.is_synthetic_profile is distinct from true
           or not exists (
               select 1
               from workspace_members wm
               where wm.user_id = app_user.id and wm.role = 'student'
           ) then
            raise exception 'account_invite_required';
        end if;
        update app_users
        set auth_issuer = auth_issuer_value,
            auth_subject = auth_subject_value,
            is_synthetic_profile = false
        where id = app_user.id
        returning * into app_user;
        return jsonb_build_object(
            'id', app_user.id,
            'displayName', app_user.display_name,
            'email', app_user.email
        );
    end if;

    insert into app_users (
        email,
        display_name,
        auth_issuer,
        auth_subject
    )
    values (
        lower(email_value),
        coalesce(nullif(trim(display_name_value), ''), email_value),
        auth_issuer_value,
        auth_subject_value
    )
    returning * into app_user;

    select w.id into v_workspace_id
    from workspaces w
    where w.owner_user_id = app_user.id
    order by w.created_at
    limit 1;
    if v_workspace_id is null then
        insert into workspaces (name, owner_user_id)
        values (workspace_name, app_user.id)
        returning id into v_workspace_id;
    end if;

    insert into workspace_members (workspace_id, user_id, role)
    values (v_workspace_id, app_user.id, 'teacher')
    on conflict (workspace_id, user_id) do update set role = 'teacher';

    return jsonb_build_object(
        'id', app_user.id,
        'displayName', app_user.display_name,
        'email', app_user.email
    );
end;
$$;

create or replace function get_student_workspace_data(actor_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    student app_users%rowtype;
begin
    select u.* into student
    from app_users u
    where u.id = actor_user_id
      and u.auth_subject is not null;
    if not found then
        raise exception 'student_profile_not_found';
    end if;
    if not exists (
        select 1
        from class_enrollments ce
        where ce.student_user_id = actor_user_id
          and ce.status = 'active'
    ) then
        raise exception 'student_enrollment_not_found';
    end if;

    return jsonb_build_object(
        'student', jsonb_build_object(
            'id', student.id,
            'displayName', student.display_name,
            'email', student.email,
            'firstName', student.first_name,
            'middleName', student.middle_name,
            'lastName', student.last_name
        ),
        'classes', coalesce((
            select jsonb_agg(
                jsonb_build_object(
                    'id', c.id,
                    'subject', c.subject,
                    'section', c.section,
                    'schoolYear', sy.name,
                    'schemeId', c.scheme_id,
                    'schemeOverride', c.scheme_override,
                    'periods', coalesce((
                        select jsonb_agg(
                            jsonb_build_object('id', gp.id, 'name', gp.name)
                            order by gp.starts_on, gp.id
                        )
                        from grading_periods gp
                        where gp.term_id = c.term_id
                    ), '[]'::jsonb),
                    'assessments', coalesce((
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
                                'score', (
                                    select jsonb_build_object(
                                        'points', s.points,
                                        'comment', s.comment,
                                        'updatedAt', s.updated_at,
                                        'updatedAfterReleaseAt', s.updated_after_release_at
                                    )
                                    from scores s
                                    where s.assessment_id = a.id
                                      and s.student_user_id = actor_user_id
                                )
                            )
                            order by a.created_at, a.id
                        )
                        from assessments a
                        where a.class_id = c.id
                          and a.released_at is not null
                    ), '[]'::jsonb)
                )
                order by c.subject, c.section, c.id
            )
            from class_enrollments ce
            join classes c on c.id = ce.class_id
            join terms t on t.id = c.term_id
            join school_years sy on sy.id = t.school_year_id
            where ce.student_user_id = actor_user_id
              and ce.status = 'active'
        ), '[]'::jsonb)
    );
end;
$$;

revoke all on function provision_confirmed_user(text, text, text, text) from public;
revoke all on function get_student_workspace_data(uuid) from public;
grant execute on function provision_confirmed_user(text, text, text, text) to service_role;
grant execute on function get_student_workspace_data(uuid) to service_role;

commit;
