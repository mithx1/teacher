begin;

grant select (user_id, role)
on workspace_members
to service_role;

commit;