begin;

alter table app_users
    add column auth_issuer text,
    add column auth_subject text,
    add constraint app_users_auth_identity_complete
        check (
            (auth_issuer is null and auth_subject is null)
            or (auth_issuer is not null and auth_subject is not null)
        );

create unique index app_users_auth_identity_unique_idx
    on app_users(auth_issuer, auth_subject)
    where auth_issuer is not null and auth_subject is not null;

commit;
