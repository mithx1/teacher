begin;

create table schools (
    id uuid primary key,
    name text not null,
    created_at timestamptz not null default now(),
    constraint schools_name_not_blank check (length(trim(name)) > 0)
);

insert into schools (id, name)
values ('10000000-0000-4000-8000-000000000021', 'Synthetic-data pilot school');

alter table workspaces
    add column school_id uuid not null default '10000000-0000-4000-8000-000000000021'
    references schools(id);
create index workspaces_school_id_idx on workspaces (school_id);

create table school_members (
    school_id uuid not null references schools(id),
    user_id uuid not null references app_users(id),
    role text not null check (role = 'admin'),
    created_at timestamptz not null default now(),
    primary key (school_id, user_id)
);
create index school_members_user_id_idx on school_members (user_id, school_id);
create unique index school_members_one_admin_per_school_idx
    on school_members (school_id) where role = 'admin';

alter table schools enable row level security;
alter table school_members enable row level security;
revoke all on schools, school_members from public, anon, authenticated;
grant all on schools, school_members to service_role;

alter table period_attendance
    drop constraint period_attendance_status_check,
    add constraint period_attendance_status_check
        check (status is null or status in ('present', 'tardy', 'absent', 'excused'));

create function school_attendance_classes(actor_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
    if not exists (
        select 1 from school_members
        where user_id = actor_user_id and role = 'admin'
    ) then
        raise exception 'school_admin_forbidden';
    end if;

    return coalesce((
        select jsonb_agg(jsonb_build_object(
            'id', c.id,
            'subject', c.subject,
            'section', c.section,
            'schoolYear', sy.name,
            'termStart', t.starts_on,
            'termEnd', t.ends_on,
            'teacherName', teacher.display_name
        ) order by c.subject, c.section, t.starts_on)
        from classes c
        join workspaces w on w.id = c.workspace_id
        join terms t on t.id = c.term_id
        join school_years sy on sy.id = t.school_year_id
        join app_users teacher on teacher.id = c.teacher_user_id
        where w.school_id in (
            select school_id from school_members
            where user_id = actor_user_id and role = 'admin'
        )
    ), '[]'::jsonb);
end;
$$;

create or replace function teacher_attendance(actor_user_id uuid, action_value text, input_value jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    class_row classes%rowtype;
    schedule_row class_schedules%rowtype;
    term_row terms%rowtype;
    class_id_value uuid := (input_value->>'classId')::uuid;
    schedule_id_value uuid;
    day_value date;
    school_today date := (now() at time zone 'Asia/Manila')::date;
    student_id_value uuid;
    status_value text;
    editing_value boolean;
    affected integer;
    teacher_access boolean;
    school_admin_access boolean;
    attendance_action boolean := action_value in (
        'loadAttendance', 'markAttendance', 'markUnmarkedPresent', 'clearAttendance'
    );
begin
    select c.* into class_row
    from classes c
    where c.id = class_id_value
    for update;
    if not found then raise exception 'class_not_found_or_forbidden'; end if;

    teacher_access := can_teach_class(actor_user_id, class_id_value);
    select exists (
        select 1
        from school_members m
        join workspaces w on w.school_id = m.school_id
        where m.user_id = actor_user_id and m.role = 'admin'
          and w.id = class_row.workspace_id
    ) into school_admin_access;

    if attendance_action then
        if not teacher_access and not school_admin_access then
            raise exception 'class_not_found_or_forbidden';
        end if;
        if school_admin_access and not teacher_access and action_value = 'markUnmarkedPresent' then
            raise exception 'school_admin_action_forbidden';
        end if;
    elsif not teacher_access then
        raise exception 'class_not_found_or_forbidden';
    end if;

    select * into strict term_row from terms where id = class_row.term_id;

    if action_value = 'loadAttendance' then
        day_value := (input_value->>'date')::date;
        return jsonb_build_object(
            'room', class_row.room,
            'termStart', term_row.starts_on,
            'termEnd', term_row.ends_on,
            'schedules', coalesce((
                select jsonb_agg(jsonb_build_object(
                    'id', s.id, 'weekday', s.weekday,
                    'startTime', to_char(s.starts_at, 'HH24:MI'),
                    'endTime', to_char(s.ends_at, 'HH24:MI'),
                    'locked', exists (select 1 from period_attendance a where a.schedule_id = s.id)
                ) order by s.weekday, s.starts_at)
                from class_schedules s where s.class_id = class_id_value
            ), '[]'::jsonb),
            'roomLocked', exists (
                select 1 from period_attendance a join class_schedules s on s.id = a.schedule_id
                where s.class_id = class_id_value
            ),
            'records', coalesce((
                select jsonb_agg(jsonb_build_object(
                    'scheduleId', a.schedule_id, 'studentId', a.student_user_id,
                    'status', a.status, 'updatedByUserId', a.marked_by_user_id,
                    'updatedAt', a.updated_at
                ))
                from period_attendance a join class_schedules s on s.id = a.schedule_id
                where s.class_id = class_id_value and a.attended_on = day_value
            ), '[]'::jsonb),
            'students', coalesce((
                select jsonb_agg(jsonb_build_object(
                    'id', u.id,
                    'firstName', coalesce(u.first_name, split_part(u.display_name, ' ', 1)),
                    'lastName', coalesce(u.last_name, '')
                ) order by u.last_name, u.first_name, u.email)
                from class_enrollments e
                join app_users u on u.id = e.student_user_id
                where e.class_id = class_id_value and e.status = 'active'
            ), '[]'::jsonb)
        );
    elsif action_value = 'setAttendanceRoom' then
        if input_value->>'room' is null or length(trim(input_value->>'room')) = 0
           or length(input_value->>'room') > 120 then
            raise exception 'invalid_room';
        end if;
        if class_row.room <> trim(input_value->>'room') and exists (
            select 1 from period_attendance a join class_schedules s on s.id = a.schedule_id
            where s.class_id = class_id_value
        ) then
            raise exception 'attendance_room_locked';
        end if;
        update classes set room = trim(input_value->>'room') where id = class_id_value;
    elsif action_value in ('saveAttendanceSchedule', 'deleteAttendanceSchedule') then
        schedule_id_value := (input_value->>'scheduleId')::uuid;
        select * into schedule_row from class_schedules where id = schedule_id_value;
        if found and schedule_row.class_id <> class_id_value then
            raise exception 'schedule_not_found_or_forbidden';
        end if;
        if action_value = 'saveAttendanceSchedule' then
            if jsonb_typeof(input_value->'editing') is distinct from 'boolean' then
                raise exception 'invalid_schedule_operation';
            end if;
            editing_value := (input_value->>'editing')::boolean;
            if editing_value and schedule_row.id is null then
                raise exception 'attendance_schedule_missing';
            end if;
            if not editing_value and schedule_row.id is not null then
                if schedule_row.weekday = (input_value->>'weekday')::integer
                   and schedule_row.starts_at = (input_value->>'startTime')::time
                   and schedule_row.ends_at = (input_value->>'endTime')::time then
                    return '{}'::jsonb;
                end if;
                raise exception 'operation_target_mismatch';
            end if;
        elsif schedule_row.id is null then
            raise exception 'schedule_not_found_or_forbidden';
        end if;
        if schedule_row.id is not null and exists (
            select 1 from period_attendance where schedule_id = schedule_id_value
        ) then
            raise exception 'attendance_schedule_locked';
        end if;
        if action_value = 'deleteAttendanceSchedule' then
            delete from class_schedules where id = schedule_id_value;
        elsif editing_value then
            update class_schedules set weekday = (input_value->>'weekday')::integer,
                starts_at = (input_value->>'startTime')::time,
                ends_at = (input_value->>'endTime')::time
            where id = schedule_id_value and class_id = class_id_value;
        else
            insert into class_schedules (id, class_id, weekday, starts_at, ends_at)
            values (schedule_id_value, class_id_value, (input_value->>'weekday')::integer,
                    (input_value->>'startTime')::time, (input_value->>'endTime')::time);
        end if;
    elsif action_value in ('markAttendance', 'markUnmarkedPresent', 'clearAttendance') then
        schedule_id_value := (input_value->>'scheduleId')::uuid;
        day_value := (input_value->>'date')::date;
        select * into schedule_row from class_schedules
        where id = schedule_id_value and class_id = class_id_value;
        if not found then raise exception 'schedule_not_found_or_forbidden'; end if;
        if extract(dow from day_value) <> schedule_row.weekday then
            raise exception 'attendance_date_mismatch';
        end if;
        if day_value < term_row.starts_on or day_value > term_row.ends_on then
            raise exception 'attendance_date_outside_term';
        end if;
        if not school_admin_access and day_value <> school_today then
            raise exception 'attendance_date_not_today';
        end if;
        if length(trim(class_row.room)) = 0 then raise exception 'attendance_room_required'; end if;
        if action_value in ('markAttendance', 'clearAttendance') then
            student_id_value := (input_value->>'studentId')::uuid;
            if not exists (select 1 from class_enrollments where class_id = class_id_value
                           and student_user_id = student_id_value and status = 'active') then
                raise exception 'student_not_enrolled';
            end if;
            if action_value = 'clearAttendance' then
                update period_attendance set status = null, marked_by_user_id = actor_user_id, updated_at = now()
                where schedule_id = schedule_id_value and attended_on = day_value and student_user_id = student_id_value;
            else
                status_value := input_value->>'status';
                if status_value is null or status_value not in ('present', 'tardy', 'absent', 'excused') then
                    raise exception 'invalid_attendance_status';
                end if;
                insert into period_attendance (schedule_id, attended_on, student_user_id, status, marked_by_user_id)
                values (schedule_id_value, day_value, student_id_value, status_value, actor_user_id)
                on conflict (schedule_id, attended_on, student_user_id) do update
                set status = excluded.status, marked_by_user_id = excluded.marked_by_user_id, updated_at = now();
            end if;
        else
            insert into period_attendance (schedule_id, attended_on, student_user_id, status, marked_by_user_id)
            select schedule_id_value, day_value, e.student_user_id, 'present', actor_user_id
            from class_enrollments e where e.class_id = class_id_value and e.status = 'active'
            on conflict (schedule_id, attended_on, student_user_id) do update
            set status = 'present', marked_by_user_id = excluded.marked_by_user_id, updated_at = now()
            where period_attendance.status is null;
            get diagnostics affected = row_count;
            return jsonb_build_object('count', affected);
        end if;
    else
        raise exception 'invalid_attendance_action';
    end if;
    return '{}'::jsonb;
end;
$$;

revoke all on function school_attendance_classes(uuid) from public;
revoke all on function teacher_attendance(uuid, text, jsonb) from public;
grant execute on function school_attendance_classes(uuid) to service_role;
grant execute on function teacher_attendance(uuid, text, jsonb) to service_role;

commit;