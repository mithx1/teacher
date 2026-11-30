begin;

create table workspace_state_snapshots (
    workspace_id uuid primary key references workspaces(id),
    state jsonb not null,
    updated_by_user_id uuid not null references app_users(id),
    updated_at timestamptz not null default now(),
    constraint workspace_state_is_object check (
        jsonb_typeof(state) = 'object'
        and state ->> 'version' = '3'
        and pg_column_size(state) <= 1048576
    )
);

alter table workspace_state_snapshots enable row level security;

create function get_workspace_state(actor_user_id uuid, target_workspace_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
    snapshot workspace_state_snapshots%rowtype;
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

    select s.* into snapshot
    from workspace_state_snapshots s
    where s.workspace_id = target_workspace_id;

    if not found then
        return null;
    end if;

    return jsonb_build_object('state', snapshot.state, 'updatedAt', snapshot.updated_at);
end;
$$;

create function save_workspace_state(
    actor_user_id uuid,
    target_workspace_id uuid,
    new_state jsonb,
    expected_updated_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    snapshot workspace_state_snapshots%rowtype;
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

    select s.* into snapshot
    from workspace_state_snapshots s
    where s.workspace_id = target_workspace_id
    for update;

    if found and (expected_updated_at is null or snapshot.updated_at <> expected_updated_at) then
        raise exception 'workspace_state_conflict' using errcode = '40001';
    elsif not found and expected_updated_at is not null then
        raise exception 'workspace_state_conflict' using errcode = '40001';
    end if;

    insert into workspace_state_snapshots (
        workspace_id,
        state,
        updated_by_user_id,
        updated_at
    )
    values (
        target_workspace_id,
        new_state,
        actor_user_id,
        clock_timestamp()
    )
    on conflict (workspace_id)
    do update set
        state = excluded.state,
        updated_by_user_id = excluded.updated_by_user_id,
        updated_at = clock_timestamp()
    returning * into snapshot;

    return jsonb_build_object('state', snapshot.state, 'updatedAt', snapshot.updated_at);
end;
$$;

revoke all on function get_workspace_state(uuid, uuid) from public;
revoke all on function save_workspace_state(uuid, uuid, jsonb, timestamptz) from public;
grant execute on function get_workspace_state(uuid, uuid) to service_role;
grant execute on function save_workspace_state(uuid, uuid, jsonb, timestamptz) to service_role;

commit;
