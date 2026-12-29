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
        if lower(app_user.email) is distinct from lower(trim(email_value)) then
            raise exception 'email_already_linked';
        end if;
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
        raise exception 'account_invite_required';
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

create or replace function link_synthetic_student_identity(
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
begin
    if length(trim(auth_issuer_value)) = 0
       or length(trim(auth_subject_value)) = 0
       or length(trim(email_value)) = 0 then
        raise exception 'invalid_auth_identity';
    end if;

    perform pg_advisory_xact_lock(
        hashtextextended(auth_issuer_value || ':' || auth_subject_value, 0)
    );
    perform pg_advisory_xact_lock(hashtextextended(lower(trim(email_value)), 0));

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
    where lower(u.email) = lower(trim(email_value))
    for update;
    if not found then
        raise exception 'account_invite_required';
    end if;
    if app_user.auth_subject is not null then
        raise exception 'email_already_linked';
    end if;
    if app_user.is_synthetic_profile is distinct from true
       or not exists (
           select 1
           from workspace_members wm
           where wm.user_id = app_user.id
             and wm.role = 'student'
       ) then
        raise exception 'account_invite_required';
    end if;
    if exists (
        select 1
        from app_users u
        where u.auth_issuer = auth_issuer_value
          and u.auth_subject = auth_subject_value
    ) then
        raise exception 'email_already_linked';
    end if;

    update app_users
    set auth_issuer = auth_issuer_value,
        auth_subject = auth_subject_value,
        display_name = coalesce(nullif(trim(display_name_value), ''), app_user.display_name),
        is_synthetic_profile = false
    where id = app_user.id
    returning * into app_user;

    return jsonb_build_object(
        'id', app_user.id,
        'displayName', app_user.display_name,
        'email', app_user.email
    );
end;
$$;

revoke all on function provision_confirmed_user(text, text, text, text) from public;
revoke all on function link_synthetic_student_identity(text, text, text, text) from public;
grant execute on function provision_confirmed_user(text, text, text, text) to service_role;
grant execute on function link_synthetic_student_identity(text, text, text, text) to service_role;

commit;
