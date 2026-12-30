begin;

alter table behavior_referrals
    add column other_category text,
    add constraint behavior_referrals_other_category_check
        check (other_category is null or
            (category = 'other' and length(trim(other_category)) > 0 and length(other_category) <= 120));

create or replace function behavior_referral_json(target_referral_id uuid, include_private boolean)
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
        'otherCategory', r.other_category,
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
    ) || case when include_private then '{}'::jsonb
        else jsonb_build_object('classId', r.class_id, 'studentId', r.student_user_id)
        end
    from behavior_referrals r
    join classes c on c.id = r.class_id
    join app_users student on student.id = r.student_user_id
    join app_users teacher on teacher.id = r.reporting_teacher_user_id
    where r.id = target_referral_id;
$$;

create or replace function submit_behavior_referral(actor_user_id uuid, input_value jsonb)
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
    other_category_value text := nullif(trim(coalesce(input_value->>'otherCategory', '')), '');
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
        if send_value is null or occurred_at_value is null or location_value = ''
           or occurred_at_value > now() + interval '5 minutes'
           or length(other_category_value) > 120
           or (other_category_value is not null and input_value->>'category' <> 'other') then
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
            id, class_id, student_user_id, reporting_teacher_user_id, category, other_category,
            occurred_at, location, description, immediate_action, visit, sent_at
        ) values (
            referral_id_value, class_id_value, student_id_value, actor_user_id,
            input_value->>'category', other_category_value, occurred_at_value, location_value,
            description_value, immediate_action_value,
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
       or existing.other_category is distinct from other_category_value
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

commit;