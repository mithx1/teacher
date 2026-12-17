begin;

create table class_schedules (
    id uuid primary key,
    class_id uuid not null references classes(id),
    weekday integer not null check (weekday between 0 and 6),
    starts_at time not null,
    ends_at time not null,
    check (starts_at < ends_at),
    unique (class_id, weekday, starts_at)
);

create table period_attendance (
    schedule_id uuid not null references class_schedules(id),
    attended_on date not null,
    student_user_id uuid not null references app_users(id),
    status text not null check (status in ('present', 'tardy', 'absent')),
    marked_by_user_id uuid not null references app_users(id),
    updated_at timestamptz not null default now(),
    primary key (schedule_id, attended_on, student_user_id)
);

alter table class_schedules enable row level security;
alter table period_attendance enable row level security;
revoke all on class_schedules, period_attendance from public, anon, authenticated;

create function teacher_attendance(actor_user_id uuid, action_value text, input_value jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    class_row classes%rowtype;
    schedule_row class_schedules%rowtype;
    class_id_value uuid := (input_value->>'classId')::uuid;
    schedule_id_value uuid;
    day_value date;
    student_id_value uuid;
    status_value text;
    affected integer;
begin
    -- All mutations for a class share this lock, including the attendance/room checks.
    select c.* into class_row
    from classes c
    where c.id = class_id_value and c.teacher_user_id = actor_user_id
      and (
        exists (select 1 from workspaces w where w.id = c.workspace_id and w.owner_user_id = actor_user_id)
        or exists (select 1 from workspace_members m where m.workspace_id = c.workspace_id
                   and m.user_id = actor_user_id and m.role = 'teacher')
      )
    for update;
    if not found then
        raise exception 'class_not_found_or_forbidden';
    end if;

    if action_value = 'loadAttendance' then
        day_value := (input_value->>'date')::date;
        return jsonb_build_object(
            'room', class_row.room,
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
                    'status', a.status, 'markedByTeacherId', a.marked_by_user_id,
                    'updatedAt', a.updated_at
                ))
                from period_attendance a join class_schedules s on s.id = a.schedule_id
                where s.class_id = class_id_value and a.attended_on = day_value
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
        if action_value = 'deleteAttendanceSchedule' and schedule_row.id is null then
            raise exception 'schedule_not_found_or_forbidden';
        end if;
        if schedule_row.id is not null and exists (
            select 1 from period_attendance where schedule_id = schedule_id_value
        ) then
            raise exception 'attendance_schedule_locked';
        end if;
        if action_value = 'deleteAttendanceSchedule' then
            delete from class_schedules where id = schedule_id_value;
        else
            insert into class_schedules (id, class_id, weekday, starts_at, ends_at)
            values (schedule_id_value, class_id_value, (input_value->>'weekday')::integer,
                    (input_value->>'startTime')::time, (input_value->>'endTime')::time)
            on conflict (id) do update set weekday = excluded.weekday,
                starts_at = excluded.starts_at, ends_at = excluded.ends_at
            where class_schedules.class_id = excluded.class_id;
            get diagnostics affected = row_count;
            if affected = 0 then raise exception 'schedule_not_found_or_forbidden'; end if;
        end if;
    elsif action_value in ('markAttendance', 'markUnmarkedPresent') then
        schedule_id_value := (input_value->>'scheduleId')::uuid;
        day_value := (input_value->>'date')::date;
        select * into schedule_row from class_schedules
        where id = schedule_id_value and class_id = class_id_value;
        if not found then raise exception 'schedule_not_found_or_forbidden'; end if;
        if extract(dow from day_value) <> schedule_row.weekday then
            raise exception 'attendance_date_mismatch';
        end if;
        if length(trim(class_row.room)) = 0 then raise exception 'attendance_room_required'; end if;
        if action_value = 'markAttendance' then
            student_id_value := (input_value->>'studentId')::uuid;
            status_value := input_value->>'status';
            if status_value is null or status_value not in ('present', 'tardy', 'absent') then
                raise exception 'invalid_attendance_status';
            end if;
            if not exists (select 1 from class_enrollments where class_id = class_id_value
                           and student_user_id = student_id_value and status = 'active') then
                raise exception 'student_not_enrolled';
            end if;
            insert into period_attendance (schedule_id, attended_on, student_user_id, status, marked_by_user_id)
            values (schedule_id_value, day_value, student_id_value, status_value, actor_user_id)
            on conflict (schedule_id, attended_on, student_user_id) do update
            set status = excluded.status, marked_by_user_id = excluded.marked_by_user_id, updated_at = now();
        else
            insert into period_attendance (schedule_id, attended_on, student_user_id, status, marked_by_user_id)
            select schedule_id_value, day_value, e.student_user_id, 'present', actor_user_id
            from class_enrollments e where e.class_id = class_id_value and e.status = 'active'
            on conflict (schedule_id, attended_on, student_user_id) do nothing;
            get diagnostics affected = row_count;
            return jsonb_build_object('count', affected);
        end if;
    else
        raise exception 'invalid_attendance_action';
    end if;
    return '{}'::jsonb;
end;
$$;

revoke all on function teacher_attendance(uuid, text, jsonb) from public;
grant execute on function teacher_attendance(uuid, text, jsonb) to service_role;

commit;
