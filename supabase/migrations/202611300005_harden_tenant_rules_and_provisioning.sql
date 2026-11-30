begin;

alter table assessments
    alter column max_points type numeric;
alter table scores
    alter column points type numeric;
alter table score_audit_events
    alter column old_points type numeric,
    alter column new_points type numeric;

alter table scores
    add constraint scores_comment_length check (length(comment) <= 2000);
alter table score_audit_events
    add constraint score_audit_events_note_length check (length(note) <= 500);

create function enforce_gradebook_relationships()
returns trigger
language plpgsql
as $$
declare
    related_workspace_id uuid;
    class_workspace_id uuid;
    class_term_id uuid;
    period_term_id uuid;
begin
    if tg_table_name = 'school_years' then
        if exists (
            select 1
            from terms t
            join classes c on c.term_id = t.id
            where t.school_year_id = new.id and c.workspace_id <> new.workspace_id
        ) then
            raise exception 'school year cannot move across class workspaces';
        end if;
    elsif tg_table_name = 'terms' then
        if exists (
            select 1
            from school_years sy
            join classes c on c.term_id = new.id
            where sy.id = new.school_year_id
              and sy.workspace_id <> c.workspace_id
        ) then
            raise exception 'term cannot move across class workspaces';
        end if;
        if exists (
            select 1
            from grading_periods gp
            join assessments a on a.grading_period_id = gp.id
            join classes c on c.id = a.class_id
            where gp.term_id = new.id and c.term_id <> new.id
        ) then
            raise exception 'term cannot move while assessments use its periods';
        end if;
    elsif tg_table_name = 'grading_periods' then
        if exists (
            select 1
            from assessments a
            join classes c on c.id = a.class_id
            where a.grading_period_id = new.id and c.term_id <> new.term_id
        ) then
            raise exception 'grading period cannot move across class terms';
        end if;
    end if;

    if tg_table_name = 'classes' then
        select sy.workspace_id into related_workspace_id
        from terms t
        join school_years sy on sy.id = t.school_year_id
        where t.id = new.term_id;
        if not found or related_workspace_id <> new.workspace_id then
            raise exception 'class term must belong to the same workspace';
        end if;
        if not (
            exists (
                select 1 from workspaces w
                where w.id = new.workspace_id and w.owner_user_id = new.teacher_user_id
            )
            or exists (
                select 1 from workspace_members wm
                where wm.workspace_id = new.workspace_id
                  and wm.user_id = new.teacher_user_id
                  and wm.role = 'teacher'
            )
        ) then
            raise exception 'class teacher must belong to the workspace';
        end if;
        if exists (
            select 1 from assessments a
            where a.class_id = new.id and a.created_by_user_id <> new.teacher_user_id
        ) then
            raise exception 'class teacher cannot change after assessments exist';
        end if;
    elsif tg_table_name = 'class_enrollments' then
        select c.workspace_id into related_workspace_id
        from classes c
        where c.id = new.class_id;
        if not found or not exists (
            select 1 from workspace_members wm
            where wm.workspace_id = related_workspace_id
              and wm.user_id = new.student_user_id
              and wm.role = 'student'
        ) then
            raise exception 'enrolled student must belong to the class workspace';
        end if;
    elsif tg_table_name = 'assessments' then
        select c.workspace_id, c.term_id into class_workspace_id, class_term_id
        from classes c
        where c.id = new.class_id;
        select t.id, sy.workspace_id into period_term_id, related_workspace_id
        from grading_periods gp
        join terms t on t.id = gp.term_id
        join school_years sy on sy.id = t.school_year_id
        where gp.id = new.grading_period_id;
        if class_term_id is null or class_term_id <> period_term_id
            or class_workspace_id <> related_workspace_id
        then
            raise exception 'assessment period must belong to the class term';
        end if;
        if not exists (
            select 1 from classes c
            where c.id = new.class_id and c.teacher_user_id = new.created_by_user_id
        ) then
            raise exception 'assessment creator must be the class teacher';
        end if;
    elsif tg_table_name = 'scores' then
        if not exists (
            select 1 from assessments a
            join class_enrollments ce on ce.class_id = a.class_id
            where a.id = new.assessment_id
              and ce.student_user_id = new.student_user_id
              and ce.status = 'active'
        ) then
            raise exception 'score student must be actively enrolled in the assessment class';
        end if;
        if not exists (
            select 1 from assessments a
            join classes c on c.id = a.class_id
            where a.id = new.assessment_id and c.teacher_user_id = new.updated_by_user_id
        ) then
            raise exception 'score writer must be the assessment class teacher';
        end if;
    elsif tg_table_name = 'score_audit_events' then
        if not exists (
            select 1 from assessments a
            join class_enrollments ce on ce.class_id = a.class_id
            where a.id = new.assessment_id
              and ce.student_user_id = new.student_user_id
        ) then
            raise exception 'audit student must belong to the assessment class';
        end if;
        if not exists (
            select 1 from assessments a
            join classes c on c.id = a.class_id
            where a.id = new.assessment_id and c.teacher_user_id = new.actor_user_id
        ) then
            raise exception 'audit actor must be the assessment class teacher';
        end if;
    end if;
    return new;
end;
$$;

create trigger classes_relationships
before insert or update on classes
for each row execute function enforce_gradebook_relationships();

create trigger school_years_relationships
before update on school_years
for each row execute function enforce_gradebook_relationships();

create trigger terms_relationships
before update on terms
for each row execute function enforce_gradebook_relationships();

create trigger grading_periods_relationships
before update on grading_periods
for each row execute function enforce_gradebook_relationships();

create trigger class_enrollments_relationships
before insert or update on class_enrollments
for each row execute function enforce_gradebook_relationships();

create function protect_workspace_membership()
returns trigger
language plpgsql
as $$
begin
    if exists (
        select 1 from classes c
        where c.workspace_id = old.workspace_id and c.teacher_user_id = old.user_id
    ) and (
        tg_op = 'DELETE'
        or new.workspace_id <> old.workspace_id
        or new.user_id <> old.user_id
        or new.role <> 'teacher'
    ) then
        raise exception 'teacher membership is used by an existing class';
    end if;
    if exists (
        select 1
        from class_enrollments ce
        join classes c on c.id = ce.class_id
        where c.workspace_id = old.workspace_id and ce.student_user_id = old.user_id
    ) and (
        tg_op = 'DELETE'
        or new.workspace_id <> old.workspace_id
        or new.user_id <> old.user_id
        or new.role <> 'student'
    ) then
        raise exception 'student membership is used by an existing enrollment';
    end if;
    return case when tg_op = 'DELETE' then old else new end;
end;
$$;

create trigger workspace_members_relationships
before update or delete on workspace_members
for each row execute function protect_workspace_membership();

create trigger assessments_relationships
before insert or update on assessments
for each row execute function enforce_gradebook_relationships();

create trigger scores_relationships
before insert or update on scores
for each row execute function enforce_gradebook_relationships();

create trigger score_audit_events_relationships
before insert or update on score_audit_events
for each row execute function enforce_gradebook_relationships();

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
        update app_users
        set auth_issuer = auth_issuer_value,
            auth_subject = auth_subject_value,
            display_name = coalesce(nullif(trim(display_name_value), ''), app_user.display_name)
        where id = app_user.id
        returning * into app_user;
    else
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
    end if;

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

revoke all on function provision_confirmed_user(text, text, text, text) from public;
grant execute on function provision_confirmed_user(text, text, text, text) to service_role;

do $$
begin
    if exists (
        select 1
        from classes c
        join terms t on t.id = c.term_id
        join school_years sy on sy.id = t.school_year_id
        where sy.workspace_id <> c.workspace_id
    ) then
        raise exception 'existing class/term workspace mismatch';
    end if;
    if exists (
        select 1
        from assessments a
        join classes c on c.id = a.class_id
        join grading_periods gp on gp.id = a.grading_period_id
        where c.term_id <> gp.term_id
    ) then
        raise exception 'existing assessment/period mismatch';
    end if;
end;
$$;

commit;
