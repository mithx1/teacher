begin;

create table grade_audit_events (
    id uuid primary key default gen_random_uuid(),
    workspace_id uuid not null references workspaces(id),
    entity_type text not null,
    entity_id uuid not null,
    event_type text not null,
    actor_user_id uuid not null references app_users(id),
    old_value jsonb,
    new_value jsonb,
    occurred_at timestamptz not null default now(),
    constraint grade_audit_events_entity_type check (entity_type in ('assessment', 'class')),
    constraint grade_audit_events_type check (
        event_type in ('assessment_created', 'assessment_released', 'auto_release_changed')
    )
);

create index grade_audit_events_workspace_occurred_idx
    on grade_audit_events(workspace_id, occurred_at);
create index grade_audit_events_entity_idx
    on grade_audit_events(entity_type, entity_id);

alter table grade_audit_events enable row level security;

create function reject_grade_audit_event_changes()
returns trigger
language plpgsql
as $$
begin
    raise exception 'grade audit events are append-only';
end;
$$;

create trigger grade_audit_events_are_append_only
before update or delete on grade_audit_events
for each row
execute function reject_grade_audit_event_changes();

create function audit_assessment_changes()
returns trigger
language plpgsql
as $$
declare
    assessment_workspace_id uuid;
    teacher_id uuid;
begin
    select c.workspace_id, c.teacher_user_id
    into assessment_workspace_id, teacher_id
    from classes c
    where c.id = new.class_id;

    if tg_op = 'INSERT' then
        insert into grade_audit_events (
            workspace_id,
            entity_type,
            entity_id,
            event_type,
            actor_user_id,
            old_value,
            new_value
        )
        values (
            assessment_workspace_id,
            'assessment',
            new.id,
            'assessment_created',
            new.created_by_user_id,
            null,
            jsonb_build_object(
                'title', new.title,
                'category', new.category_name,
                'maxPoints', new.max_points,
                'gradingPeriodId', new.grading_period_id
            )
        );
    elsif old.released_at is distinct from new.released_at then
        insert into grade_audit_events (
            workspace_id,
            entity_type,
            entity_id,
            event_type,
            actor_user_id,
            old_value,
            new_value
        )
        values (
            assessment_workspace_id,
            'assessment',
            new.id,
            'assessment_released',
            teacher_id,
            jsonb_build_object('releasedAt', old.released_at),
            jsonb_build_object('releasedAt', new.released_at)
        );
    end if;

    return new;
end;
$$;

create trigger assessments_grade_audit
after insert or update of released_at on assessments
for each row
execute function audit_assessment_changes();

create function audit_class_auto_release_changes()
returns trigger
language plpgsql
as $$
begin
    if old.auto_release is distinct from new.auto_release then
        insert into grade_audit_events (
            workspace_id,
            entity_type,
            entity_id,
            event_type,
            actor_user_id,
            old_value,
            new_value
        )
        values (
            new.workspace_id,
            'class',
            new.id,
            'auto_release_changed',
            new.teacher_user_id,
            jsonb_build_object('autoRelease', old.auto_release),
            jsonb_build_object('autoRelease', new.auto_release)
        );
    end if;
    return new;
end;
$$;

create trigger classes_grade_audit
after update of auto_release on classes
for each row
execute function audit_class_auto_release_changes();

commit;
