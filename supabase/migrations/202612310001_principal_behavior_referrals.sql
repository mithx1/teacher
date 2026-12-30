begin;

alter table school_members
    drop constraint school_members_role_check,
    add constraint school_members_role_check check (role in ('admin', 'principal'));
create unique index school_members_one_principal_per_school_idx
    on school_members (school_id) where role = 'principal';

create table behavior_referrals (
    id uuid primary key,
    class_id uuid not null references classes(id),
    student_user_id uuid not null references app_users(id),
    reporting_teacher_user_id uuid not null references app_users(id),
    category text not null,
    occurred_at timestamptz not null,
    location text not null,
    description text not null,
    immediate_action text not null,
    stage text not null default 'submitted',
    visit text,
    sent_at timestamptz,
    created_at timestamptz not null default now(),
    constraint behavior_referrals_category_check check (category in (
        'disruption', 'defiance', 'bullying', 'aggression',
        'property_damage', 'safety', 'repeated_rule_breaking', 'other'
    )),
    constraint behavior_referrals_text_check check (
        length(location) <= 120
        and length(trim(description)) > 0 and length(description) <= 4000
        and length(immediate_action) <= 2000
    ),
    constraint behavior_referrals_stage_check
        check (stage in ('submitted', 'in_review', 'follow_up', 'closed')),
    constraint behavior_referrals_visit_check
        check (visit in ('sent', 'arrived', 'returned', 'cancelled')),
    constraint behavior_referrals_sent_at_check check ((visit is null) = (sent_at is null)),
    constraint behavior_referrals_closed_visit_check
        check (stage <> 'closed' or visit is null or visit in ('returned', 'cancelled'))
);
create index behavior_referrals_teacher_idx
    on behavior_referrals (reporting_teacher_user_id, created_at);
create index behavior_referrals_class_idx on behavior_referrals (class_id);
create index behavior_referrals_student_idx on behavior_referrals (student_user_id);

create table behavior_referral_events (
    id uuid primary key,
    seq bigint generated always as identity,
    referral_id uuid not null references behavior_referrals(id),
    actor_user_id uuid not null references app_users(id),
    actor_role text not null check (actor_role in ('teacher', 'principal')),
    action text not null check (action in (
        'submitted', 'start_review', 'follow_up', 'close', 'private_note',
        'ask_question', 'add_information', 'mark_arrived', 'mark_returned', 'cancel_visit'
    )),
    visibility text not null check (visibility in ('shared', 'principal_only')),
    note text not null check (length(note) <= 2000),
    occurred_at timestamptz not null default now(),
    constraint behavior_referral_events_private_note_check
        check ((action = 'private_note') = (visibility = 'principal_only'))
);
create index behavior_referral_events_referral_idx
    on behavior_referral_events (referral_id, seq);

create function reject_behavior_referral_event_changes()
returns trigger
language plpgsql
set search_path = public
as $$
begin
    raise exception 'behavior referral events are append-only';
end;
$$;
create trigger behavior_referral_events_are_append_only
before update or delete on behavior_referral_events
for each row execute function reject_behavior_referral_event_changes();

alter table behavior_referrals enable row level security;
alter table behavior_referral_events enable row level security;
-- Only the functions below may read or write these tables, so role filtering cannot be bypassed.
revoke all on behavior_referrals, behavior_referral_events
    from public, anon, authenticated, service_role;

create function is_principal_for_class(actor_user_id uuid, target_class_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select exists (
        select 1
        from classes c
        join workspaces w on w.id = c.workspace_id
        join school_members m on m.school_id = w.school_id
        where c.id = target_class_id and m.user_id = actor_user_id and m.role = 'principal'
    );
$$;

create function behavior_referral_json(target_referral_id uuid, include_private boolean)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
    select jsonb_build_object(
        'id', r.id,
        'subject', c.subject,
        'section', c.section,
        'studentName', trim(concat_ws(' ',
            coalesce(student.first_name, student.display_name), student.last_name)),
        'teacherName', teacher.display_name,
        'category', r.category,
        'occurredAt', r.occurred_at,
        'location', r.location,
        'description', r.description,
        'immediateAction', r.immediate_action,
        'stage', r.stage,
        'visit', r.visit,
        'sentAt', r.sent_at,
        'waitingForTeacher', r.stage <> 'closed' and coalesce((
            select e.action = 'ask_question'
            from behavior_referral_events e
            where e.referral_id = r.id and e.action in ('ask_question', 'add_information')
            order by e.seq desc limit 1
        ), false),
        'events', (
            select jsonb_agg(jsonb_build_object(
                'id', e.id,
                'action', e.action,
                'actorName', actor.display_name,
                'note', e.note,
                'occurredAt', e.occurred_at
            ) order by e.seq)
            from behavior_referral_events e
            join app_users actor on actor.id = e.actor_user_id
            where e.referral_id = r.id and (include_private or e.visibility = 'shared')
        )
    )
    from behavior_referrals r
    join classes c on c.id = r.class_id
    join app_users student on student.id = r.student_user_id
    join app_users teacher on teacher.id = r.reporting_teacher_user_id
    where r.id = target_referral_id;
$$;

create function submit_behavior_referral(actor_user_id uuid, input_value jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    referral_id_value uuid := (input_value->>'referralId')::uuid;
    class_id_value uuid := (input_value->>'classId')::uuid;
    student_id_value uuid := (input_value->>'studentId')::uuid;
    occurred_at_value timestamptz := (input_value->>'occurredAt')::timestamptz;
    location_value text := trim(coalesce(input_value->>'location', ''));
    description_value text := trim(coalesce(input_value->>'description', ''));
    immediate_action_value text := trim(coalesce(input_value->>'immediateAction', ''));
    send_value boolean := (input_value->>'sendToOffice')::boolean;
    existing behavior_referrals%rowtype;
begin
    if not can_teach_class(actor_user_id, class_id_value) then
        raise exception 'class_not_found_or_forbidden';
    end if;

    select * into existing from behavior_referrals where id = referral_id_value;
    if not found then
        if send_value is null or occurred_at_value is null
           or occurred_at_value > now() + interval '5 minutes' then
            raise exception 'invalid_referral';
        end if;
        if not exists (
            select 1 from class_enrollments
            where class_id = class_id_value and student_user_id = student_id_value
              and status = 'active'
        ) then
            raise exception 'student_not_enrolled';
        end if;
        if not exists (
            select 1
            from classes c
            join workspaces w on w.id = c.workspace_id
            join school_members m on m.school_id = w.school_id and m.role = 'principal'
            where c.id = class_id_value
        ) then
            raise exception 'principal_not_configured';
        end if;

        insert into behavior_referrals (
            id, class_id, student_user_id, reporting_teacher_user_id, category, occurred_at,
            location, description, immediate_action, visit, sent_at
        ) values (
            referral_id_value, class_id_value, student_id_value, actor_user_id,
            input_value->>'category', occurred_at_value, location_value, description_value,
            immediate_action_value,
            case when send_value then 'sent' end, case when send_value then now() end
        )
        on conflict (id) do nothing;
        if found then
            insert into behavior_referral_events
                (id, referral_id, actor_user_id, actor_role, action, visibility, note)
            values (gen_random_uuid(), referral_id_value, actor_user_id, 'teacher',
                    'submitted', 'shared', '');
            return behavior_referral_json(referral_id_value, false);
        end if;
        select * into strict existing from behavior_referrals where id = referral_id_value;
    end if;

    if existing.reporting_teacher_user_id is distinct from actor_user_id
       or existing.class_id is distinct from class_id_value
       or existing.student_user_id is distinct from student_id_value
       or existing.category is distinct from input_value->>'category'
       or existing.occurred_at is distinct from occurred_at_value
       or existing.location is distinct from location_value
       or existing.description is distinct from description_value
       or existing.immediate_action is distinct from immediate_action_value
       or (existing.visit is not null) is distinct from send_value then
        raise exception 'operation_target_mismatch';
    end if;
    return behavior_referral_json(referral_id_value, false);
end;
$$;

create function list_behavior_referrals(actor_user_id uuid, view_value text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
    principal_view boolean := view_value = 'principal';
begin
    if view_value is null or view_value not in ('teacher', 'principal') then
        raise exception 'invalid_referral';
    end if;
    if principal_view and not exists (
        select 1 from school_members m
        where m.user_id = actor_user_id and m.role = 'principal'
    ) then
        raise exception 'principal_forbidden';
    end if;

    return coalesce((
        with visible as (
            select r.id, r.stage, r.visit, r.created_at,
                   max(e.occurred_at) filter (where e.action = 'close') as closed_at
            from behavior_referrals r
            join behavior_referral_events e on e.referral_id = r.id
            where case when principal_view
                then is_principal_for_class(list_behavior_referrals.actor_user_id, r.class_id)
                else r.reporting_teacher_user_id = list_behavior_referrals.actor_user_id
                     and can_teach_class(list_behavior_referrals.actor_user_id, r.class_id)
            end
            group by r.id
        ), ranked as (
            select v.*, row_number() over (
                partition by v.stage = 'closed' order by v.closed_at desc, v.id
            ) as closed_rank
            from visible v
        )
        select jsonb_agg(
            behavior_referral_json(id, principal_view)
            order by
                case
                    when stage = 'closed' then 3
                    when not principal_view then 0
                    when visit in ('sent', 'arrived') then 0
                    when stage = 'submitted' then 1
                    else 2
                end,
                closed_at desc,
                case when principal_view then created_at end,
                created_at desc
        )
        from ranked
        where stage <> 'closed' or closed_rank <= 50
    ), '[]'::jsonb);
end;
$$;

create function act_on_behavior_referral(actor_user_id uuid, input_value jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    referral_id_value uuid := (input_value->>'referralId')::uuid;
    event_id_value uuid := (input_value->>'eventId')::uuid;
    action_value text := input_value->>'action';
    note_value text := trim(coalesce(input_value->>'note', ''));
    referral behavior_referrals%rowtype;
    existing behavior_referral_events%rowtype;
    principal_access boolean;
    reporter_access boolean;
begin
    select * into referral from behavior_referrals where id = referral_id_value for update;
    if not found then raise exception 'referral_not_found_or_forbidden'; end if;
    principal_access := is_principal_for_class(actor_user_id, referral.class_id);
    reporter_access := referral.reporting_teacher_user_id = actor_user_id
        and can_teach_class(actor_user_id, referral.class_id);
    if not principal_access and not reporter_access then
        raise exception 'referral_not_found_or_forbidden';
    end if;

    if action_value in ('start_review', 'follow_up', 'close', 'private_note', 'ask_question', 'mark_arrived') then
        if not principal_access then raise exception 'referral_action_forbidden'; end if;
    elsif action_value = 'add_information' then
        if not reporter_access then raise exception 'referral_action_forbidden'; end if;
    elsif action_value is null or action_value not in ('mark_returned', 'cancel_visit') then
        raise exception 'invalid_referral';
    end if;

    select * into existing from behavior_referral_events where id = event_id_value;
    if found then
        if existing.referral_id <> referral_id_value
           or existing.actor_user_id <> act_on_behavior_referral.actor_user_id
           or existing.action <> action_value
           or existing.note <> note_value then
            raise exception 'operation_target_mismatch';
        end if;
        return behavior_referral_json(referral_id_value, principal_access);
    end if;

    if note_value = '' and action_value in (
        'follow_up', 'close', 'private_note', 'ask_question', 'add_information'
    ) then
        raise exception 'referral_note_required';
    end if;
    if referral.stage = 'closed' then raise exception 'referral_changed'; end if;

    case action_value
        when 'start_review' then
            if referral.stage <> 'submitted' then raise exception 'referral_changed'; end if;
            referral.stage := 'in_review';
        when 'follow_up' then
            if referral.stage <> 'in_review' then raise exception 'referral_changed'; end if;
            referral.stage := 'follow_up';
        when 'close' then
            if referral.visit in ('sent', 'arrived') then
                raise exception 'referral_visit_open';
            end if;
            if referral.stage not in ('in_review', 'follow_up')
               or (input_value->>'lastEventId')::uuid is distinct from (
                   select e.id from behavior_referral_events e
                   where e.referral_id = referral_id_value order by e.seq desc limit 1
               ) then
                raise exception 'referral_changed';
            end if;
            referral.stage := 'closed';
        when 'mark_arrived' then
            if referral.visit is distinct from 'sent' then raise exception 'referral_changed'; end if;
            referral.visit := 'arrived';
        when 'mark_returned' then
            if referral.visit is distinct from 'arrived' then raise exception 'referral_changed'; end if;
            referral.visit := 'returned';
        when 'cancel_visit' then
            if referral.visit is distinct from 'sent' then raise exception 'referral_changed'; end if;
            referral.visit := 'cancelled';
        else null;
    end case;

    update behavior_referrals set stage = referral.stage, visit = referral.visit
    where id = referral_id_value;
    insert into behavior_referral_events
        (id, referral_id, actor_user_id, actor_role, action, visibility, note)
    values (
        event_id_value, referral_id_value, actor_user_id,
        case when principal_access then 'principal' else 'teacher' end,
        action_value,
        case when action_value = 'private_note' then 'principal_only' else 'shared' end,
        note_value
    );
    return behavior_referral_json(referral_id_value, principal_access);
end;
$$;

create function student_office_notice(actor_user_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
    select jsonb_build_object('goToOffice', exists (
        select 1 from behavior_referrals r
        where r.student_user_id = actor_user_id and r.visit = 'sent'
          and (r.sent_at at time zone 'Asia/Manila')::date = (now() at time zone 'Asia/Manila')::date
    ));
$$;

revoke all on function is_principal_for_class(uuid, uuid)
    from public, anon, authenticated, service_role;
revoke all on function behavior_referral_json(uuid, boolean)
    from public, anon, authenticated, service_role;
revoke all on function reject_behavior_referral_event_changes()
    from public, anon, authenticated, service_role;
revoke all on function submit_behavior_referral(uuid, jsonb) from public, anon, authenticated;
revoke all on function list_behavior_referrals(uuid, text) from public, anon, authenticated;
revoke all on function act_on_behavior_referral(uuid, jsonb) from public, anon, authenticated;
revoke all on function student_office_notice(uuid) from public, anon, authenticated;
grant execute on function submit_behavior_referral(uuid, jsonb) to service_role;
grant execute on function list_behavior_referrals(uuid, text) to service_role;
grant execute on function act_on_behavior_referral(uuid, jsonb) to service_role;
grant execute on function student_office_notice(uuid) to service_role;

commit;
