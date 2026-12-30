begin;

create table student_assessment_seen (
    student_user_id uuid not null references app_users(id),
    assessment_id uuid not null references assessments(id),
    seen_at timestamptz not null default now(),
    primary key (student_user_id, assessment_id)
);

create index student_assessment_seen_assessment_idx
    on student_assessment_seen(assessment_id);

alter table student_assessment_seen enable row level security;

create or replace function mark_student_assessment_seen(
    actor_user_id uuid,
    assessment_ids uuid[]
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    assessment_id_value uuid;
    unique_assessment_ids uuid[];
begin
    if actor_user_id is null
       or coalesce(cardinality(assessment_ids), 0) = 0
       or cardinality(assessment_ids) > 100
       or exists (
           select 1
           from unnest(assessment_ids) assessment_id
           where assessment_id is null
       ) then
        raise exception 'invalid_read_state_input';
    end if;

    if not exists (
        select 1
        from app_users u
        where u.id = actor_user_id
          and u.auth_subject is not null
    ) then
        raise exception 'student_profile_not_found';
    end if;

    select array_agg(distinct assessment_id)
    into unique_assessment_ids
    from unnest(assessment_ids) assessment_id;

    foreach assessment_id_value in array unique_assessment_ids
    loop
        if not exists (
            select 1
            from assessments a
            join class_enrollments ce on ce.class_id = a.class_id
            where a.id = assessment_id_value
              and a.released_at is not null
              and ce.student_user_id = actor_user_id
              and ce.status = 'active'
        ) then
            raise exception 'assessment_not_visible';
        end if;

        insert into student_assessment_seen (
            student_user_id,
            assessment_id
        )
        values (
            actor_user_id,
            assessment_id_value
        )
        on conflict (student_user_id, assessment_id) do nothing;
    end loop;

    return coalesce((
        select jsonb_agg(
            jsonb_build_object(
                'assessmentId', sas.assessment_id,
                'seenAt', sas.seen_at
            )
            order by sas.assessment_id
        )
        from student_assessment_seen sas
        where sas.student_user_id = actor_user_id
          and sas.assessment_id = any(unique_assessment_ids)
    ), '[]'::jsonb);
end;
$$;

create or replace function get_student_workspace_data(actor_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    student app_users%rowtype;
begin
    select u.* into student
    from app_users u
    where u.id = actor_user_id
      and u.auth_subject is not null;
    if not found then
        raise exception 'student_profile_not_found';
    end if;
    if not exists (
        select 1
        from class_enrollments ce
        where ce.student_user_id = actor_user_id
          and ce.status = 'active'
    ) then
        raise exception 'student_enrollment_not_found';
    end if;

    return jsonb_build_object(
        'student', jsonb_build_object(
            'id', student.id,
            'displayName', student.display_name,
            'email', student.email,
            'firstName', student.first_name,
            'middleName', student.middle_name,
            'lastName', student.last_name
        ),
        'classes', coalesce((
            select jsonb_agg(
                jsonb_build_object(
                    'id', c.id,
                    'subject', c.subject,
                    'section', c.section,
                    'schoolYear', sy.name,
                    'schemeId', c.scheme_id,
                    'schemeOverride', c.scheme_override,
                    'periods', coalesce((
                        select jsonb_agg(
                            jsonb_build_object('id', gp.id, 'name', gp.name)
                            order by gp.starts_on, gp.id
                        )
                        from grading_periods gp
                        where gp.term_id = c.term_id
                    ), '[]'::jsonb),
                    'assessments', coalesce((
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
                                'seenAt', (
                                    select sas.seen_at
                                    from student_assessment_seen sas
                                    where sas.assessment_id = a.id
                                      and sas.student_user_id = actor_user_id
                                ),
                                'score', (
                                    select jsonb_build_object(
                                        'points', s.points,
                                        'comment', s.comment,
                                        'updatedAt', s.updated_at,
                                        'updatedAfterReleaseAt', s.updated_after_release_at
                                    )
                                    from scores s
                                    where s.assessment_id = a.id
                                      and s.student_user_id = actor_user_id
                                )
                            )
                            order by a.created_at, a.id
                        )
                        from assessments a
                        where a.class_id = c.id
                          and a.released_at is not null
                    ), '[]'::jsonb)
                )
                order by c.subject, c.section, c.id
            )
            from class_enrollments ce
            join classes c on c.id = ce.class_id
            join terms t on t.id = c.term_id
            join school_years sy on sy.id = t.school_year_id
            where ce.student_user_id = actor_user_id
              and ce.status = 'active'
        ), '[]'::jsonb)
    );
end;
$$;

revoke all on function mark_student_assessment_seen(uuid, uuid[]) from public;
revoke all on function get_student_workspace_data(uuid) from public;
grant execute on function mark_student_assessment_seen(uuid, uuid[]) to service_role;
grant execute on function get_student_workspace_data(uuid) to service_role;

commit;
