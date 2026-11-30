begin;

grant select (id, email, display_name, auth_issuer, auth_subject)
on app_users
to service_role;

commit;
