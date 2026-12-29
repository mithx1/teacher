begin;

create or replace function set_teacher_grading_scheme(
    actor_user_id uuid,
    target_class_id uuid,
    scheme_id_value text,
    scheme_value jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    target_class classes%rowtype;
    category_count integer;
    category_weight_total numeric;
    category_id_count integer;
begin
    select c.*
    into target_class
    from classes c
    where c.id = target_class_id
      and can_teach_class(actor_user_id, c.id)
    for update;

    if not found then
        raise exception 'teacher_operation_forbidden' using errcode = '42501';
    end if;

    if scheme_id_value is null
        or scheme_id_value not in (
            'deped-jhs-math-sci',
            'deped-jhs-lang',
            'deped-jhs-mapeh-tle'
        )
        or scheme_value is null
        or jsonb_typeof(scheme_value) <> 'object'
        or scheme_value->>'id' is distinct from scheme_id_value
        or length(trim(scheme_value->>'name')) = 0
        or jsonb_typeof(scheme_value->'categories') <> 'array'
        or jsonb_array_length(scheme_value->'categories') <> 3
    then
        raise exception 'invalid_grading_scheme' using errcode = '22023';
    end if;

    select count(*), coalesce(sum((category->>'weight')::numeric), 0)
    into category_count, category_weight_total
    from jsonb_array_elements(scheme_value->'categories') category
    where jsonb_typeof(category) = 'object'
      and jsonb_typeof(category->'weight') = 'number'
      and (category->>'weight')::numeric > 0
      and (category->>'weight')::numeric <= 100
      and category->>'id' in ('ww', 'pt', 'qa')
      and length(trim(category->>'name')) > 0;

    select count(distinct category->>'id')
    into category_id_count
    from jsonb_array_elements(scheme_value->'categories') category;

    if category_count <> 3
        or category_id_count <> 3
        or category_weight_total <> 100
        or jsonb_typeof(scheme_value->'passingGrade') <> 'number'
        or not ((scheme_value->>'passingGrade')::numeric between 0 and 100)
        or jsonb_typeof(scheme_value->'initialGradeDecimals') <> 'number'
        or (scheme_value->>'initialGradeDecimals')::numeric <> trunc((scheme_value->>'initialGradeDecimals')::numeric)
        or not ((scheme_value->>'initialGradeDecimals')::numeric between 0 and 4)
        or jsonb_typeof(scheme_value->'descriptors') not in ('array', 'null')
    then
        raise exception 'invalid_grading_scheme' using errcode = '22023';
    end if;

    if jsonb_typeof(scheme_value->'descriptors') = 'array'
        and exists (
            select 1
            from jsonb_array_elements(scheme_value->'descriptors') descriptor
            where jsonb_typeof(descriptor) <> 'object'
               or jsonb_typeof(descriptor->'min') <> 'number'
               or (descriptor->>'min')::numeric < 0
               or (descriptor->>'min')::numeric > 100
               or length(trim(descriptor->>'label')) = 0
        ) then
        raise exception 'invalid_grading_scheme' using errcode = '22023';
    end if;

    if exists (
        select 1
        from jsonb_array_elements(coalesce(scheme_value->'descriptors', '[]'::jsonb)) descriptor
        group by descriptor->>'min'
        having count(*) > 1
    ) then
        raise exception 'invalid_grading_scheme' using errcode = '22023';
    end if;

    if jsonb_typeof(scheme_value->'transmutation') = 'array'
        and jsonb_array_length(scheme_value->'transmutation') > 0
    then
        if exists (
            select 1
            from jsonb_array_elements(scheme_value->'transmutation') row
            where jsonb_typeof(row) <> 'object'
               or jsonb_typeof(row->'min') <> 'number'
               or jsonb_typeof(row->'max') <> 'number'
               or jsonb_typeof(row->'grade') <> 'number'
               or (row->>'min')::numeric < 0
               or (row->>'max')::numeric > 100
               or (row->>'min')::numeric > (row->>'max')::numeric
               or (row->>'grade')::numeric < 0
               or (row->>'grade')::numeric > 100
        ) then
            raise exception 'invalid_grading_scheme' using errcode = '22023';
        end if;

        if exists (
            with ordered as (
                select
                    (row->>'min')::numeric as min_grade,
                    (row->>'max')::numeric as max_grade,
                    lag((row->>'max')::numeric) over (order by (row->>'min')::numeric) as previous_max
                from jsonb_array_elements(scheme_value->'transmutation') row
            )
            select 1
            from ordered
            where (min_grade = (select min(min_grade) from ordered) and min_grade <> 0)
               or (max_grade = (select max(max_grade) from ordered) and max_grade <> 100)
               or (previous_max is not null and min_grade <> previous_max + 0.01)
        ) then
            raise exception 'invalid_grading_scheme' using errcode = '22023';
        end if;

        if (select min((row->>'min')::numeric) from jsonb_array_elements(scheme_value->'transmutation') row) <> 0
            or (select max((row->>'max')::numeric) from jsonb_array_elements(scheme_value->'transmutation') row) <> 100
        then
            raise exception 'invalid_grading_scheme' using errcode = '22023';
        end if;
    elsif scheme_value->'transmutation' is not null
        and jsonb_typeof(scheme_value->'transmutation') <> 'array'
    then
        raise exception 'invalid_grading_scheme' using errcode = '22023';
    end if;

    if target_class.scheme_id is distinct from scheme_id_value
        or target_class.scheme_override is distinct from scheme_value then
        update classes
        set scheme_id = scheme_id_value,
            scheme_override = scheme_value
        where id = target_class_id;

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
            target_class.workspace_id,
            'class',
            target_class.id,
            'grading_scheme_changed',
            actor_user_id,
            jsonb_build_object(
                'schemeId', target_class.scheme_id,
                'scheme', target_class.scheme_override
            ),
            jsonb_build_object(
                'schemeId', scheme_id_value,
                'scheme', scheme_value
            )
        );
    end if;

    return jsonb_build_object(
        'id', target_class.id,
        'schemeId', scheme_id_value
    );
end;
$$;

revoke all on function set_teacher_grading_scheme(uuid, uuid, text, jsonb) from public;
grant execute on function set_teacher_grading_scheme(uuid, uuid, text, jsonb) to service_role;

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

    if action_value = 'markAttendance' then
        status_value := input_value->>'status';
        if status_value = 'excused' and not school_admin_access then
            raise exception 'excused_requires_school_admin';
        end if;
    end if;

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

revoke all on function teacher_attendance(uuid, text, jsonb) from public;
grant execute on function teacher_attendance(uuid, text, jsonb) to service_role;

commit;
