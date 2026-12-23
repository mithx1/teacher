begin;

alter table classes
    add column if not exists scheme_override jsonb;

alter table grade_audit_events
    drop constraint if exists grade_audit_events_type;

alter table grade_audit_events
    add constraint grade_audit_events_type check (
        event_type in (
            'assessment_created',
            'assessment_released',
            'auto_release_changed',
            'grading_scheme_changed'
        )
    );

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
        ) then
        raise exception 'invalid_grading_scheme' using errcode = '22023';
    end if;

    if scheme_value is null
        or jsonb_typeof(scheme_value) <> 'object'
        or scheme_value->>'id' is distinct from scheme_id_value
        or scheme_value->>'name' is null
        or scheme_value->'categories' is null
        or jsonb_typeof(scheme_value->'categories') <> 'array'
        or not (scheme_value->>'passingGrade')::numeric between 0 and 100
        or not (scheme_value->>'initialGradeDecimals')::integer between 0 and 4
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

create or replace function get_teacher_workspace_data(actor_user_id uuid, target_workspace_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
    actor app_users%rowtype;
begin
    if not can_manage_teacher_workspace(actor_user_id, target_workspace_id) then
        raise exception 'workspace_not_found_or_forbidden' using errcode = 'P0002';
    end if;
    select * into actor from app_users where id = actor_user_id;
    if not found then
        raise exception 'teacher_not_found_or_forbidden' using errcode = 'P0002';
    end if;
    return (
        select jsonb_build_object(
            'workspaceId', w.id,
            'name', w.name,
            'teacher', jsonb_build_object(
                'id', actor.id,
                'displayName', actor.display_name,
                'email', actor.email
            ),
            'classes', coalesce(
                (
                    select jsonb_agg(
                        jsonb_build_object(
                            'id', c.id,
                            'subject', c.subject,
                            'section', c.section,
                            'schoolYear', sy.name,
                            'schemeId', c.scheme_id,
                            'schemeOverride', c.scheme_override,
                            'autoRelease', c.auto_release,
                            'periods', coalesce(
                                (
                                    select jsonb_agg(
                                        jsonb_build_object('id', gp.id, 'name', gp.name)
                                        order by gp.starts_on, gp.id
                                    )
                                    from grading_periods gp
                                    where gp.term_id = c.term_id
                                ),
                                '[]'::jsonb
                            ),
                            'students', coalesce(
                                (
                                    select jsonb_agg(
                                        jsonb_build_object(
                                            'id', student.id,
                                            'firstName', coalesce(student.first_name, split_part(student.display_name, ' ', 1)),
                                            'middleName', student.middle_name,
                                            'lastName', coalesce(
                                                student.last_name,
                                                btrim(substr(
                                                    student.display_name,
                                                    length(split_part(student.display_name, ' ', 1)) + 1
                                                ))
                                            ),
                                            'email', student.email,
                                            'status', ce.status
                                        )
                                        order by student.last_name, student.first_name, student.email
                                    )
                                    from class_enrollments ce
                                    join app_users student on student.id = ce.student_user_id
                                    where ce.class_id = c.id
                                ),
                                '[]'::jsonb
                            ),
                            'assessments', coalesce(
                                (
                                    select jsonb_agg(
                                        jsonb_build_object(
                                            'id', a.id,
                                            'periodId', a.grading_period_id,
                                            'title', a.title,
                                            'categoryId', case a.category_name
                                                when 'Written Work' then 'ww'
                                                when 'Performance Tasks' then 'pt'
                                                when 'Performance Task' then 'pt'
                                                when 'Quarterly Assessment' then 'qa'
                                                when 'Quarterly Exam' then 'qa'
                                                else a.category_name
                                            end,
                                            'maxPoints', a.max_points,
                                            'createdAt', a.created_at,
                                            'releasedAt', a.released_at,
                                            'scores', coalesce(
                                                (
                                                    select jsonb_agg(
                                                        jsonb_build_object(
                                                            'studentId', s.student_user_id,
                                                            'points', s.points,
                                                            'comment', s.comment,
                                                            'updatedAt', s.updated_at,
                                                            'updatedAfterReleaseAt', s.updated_after_release_at
                                                        )
                                                        order by s.student_user_id
                                                    )
                                                    from scores s
                                                    where s.assessment_id = a.id
                                                ),
                                                '[]'::jsonb
                                            )
                                        )
                                        order by a.created_at, a.id
                                    )
                                    from assessments a
                                    where a.class_id = c.id
                                ),
                                '[]'::jsonb
                            )
                        )
                        order by c.subject, c.section, c.id
                    )
                    from classes c
                    join terms t on t.id = c.term_id
                    join school_years sy on sy.id = t.school_year_id
                    where c.workspace_id = target_workspace_id
                      and can_teach_class(actor_user_id, c.id)
                ),
                '[]'::jsonb
            )
        )
        from workspaces w
        where w.id = target_workspace_id
    );
end;
$$;

revoke all on function get_teacher_workspace_data(uuid, uuid) from public;
grant execute on function get_teacher_workspace_data(uuid, uuid) to service_role;

commit;
