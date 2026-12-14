begin;

drop function if exists get_workspace_state(uuid, uuid);
drop function if exists save_workspace_state(uuid, uuid, jsonb, timestamptz);
drop table if exists workspace_state_snapshots;

commit;
