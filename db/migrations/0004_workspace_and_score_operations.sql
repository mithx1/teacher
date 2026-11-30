begin;

create function get_teacher_workspaces(actor_user_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
    with accessible_workspaces as (
        select w.*
        from workspaces w
        where w.owner_user_id = actor_user_id
           or exists (
                select 1
                from workspace_members wm
                where wm.workspace_id = w.id
                  and wm.user_id = actor_user_id
                  and wm.role = 'teacher'
           )
    )
    select coalesce(
        jsonb_agg(
            jsonb_build_object(
                'id', w.id,
                'name', w.name,
                'classes', coalesce(
                    (
                        select jsonb_agg(
                            jsonb_build_object(
                                'id', c.id,
                                'subject', c.subject,
                                'section', c.section,
                                'students', coalesce(
                                    (
                                        select jsonb_agg(
                                            jsonb_build_object(
                                                'id', student.id,
                                                'displayName', student.display_name
                                            )
                                            order by student.display_name
                                        )
                                        from class_enrollments ce
                                        join app_users student on student.id = ce.student_user_id
                                        where ce.class_id = c.id
                                          and ce.status = 'active'
                                    ),
                                    '[]'::jsonb
                                ),
                                'assessments', coalesce(
                                    (
                                        select jsonb_agg(
                                            jsonb_build_object(
                                                'id', a.id,
                                                'title', a.title,
                                                'maxPoints', a.max_points,
                                                'releasedAt', a.released_at
                                            )
                                            order by a.created_at
                                        )
                                        from assessments a
                                        where a.class_id = c.id
                                    ),
                                    '[]'::jsonb
                                )
                            )
                            order by c.subject, c.section
                        )
                        from classes c
                        where c.workspace_id = w.id
                          and c.teacher_user_id = actor_user_id
                    ),
                    '[]'::jsonb
                )
            )
            order by w.name
        ),
        '[]'::jsonb
    )
    from accessible_workspaces w;
$$;

create function save_score(
    actor_user_id uuid,
    target_assessment_id uuid,
    target_student_user_id uuid,
    new_points numeric,
    new_comment text,
    change_note text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    assessment_row assessments%rowtype;
    old_score scores%rowtype;
    saved_score scores%rowtype;
    event_type text;
begin
    select a.*
    into assessment_row
    from assessments a
    join classes c on c.id = a.class_id
    where a.id = target_assessment_id
      and c.teacher_user_id = actor_user_id
      and (
          exists (
              select 1
              from workspaces w
              where w.id = c.workspace_id
                and w.owner_user_id = actor_user_id
          )
          or exists (
              select 1
              from workspace_members wm
              where wm.workspace_id = c.workspace_id
                and wm.user_id = actor_user_id
                and wm.role = 'teacher'
          )
      )
    for update of a;

    if not found then
        raise exception 'assessment_not_found_or_forbidden' using errcode = 'P0002';
    end if;

    if not exists (
        select 1
        from class_enrollments ce
        where ce.class_id = assessment_row.class_id
          and ce.student_user_id = target_student_user_id
          and ce.status = 'active'
    ) then
        raise exception 'student_not_enrolled' using errcode = 'P0002';
    end if;

    if new_points is not null and (new_points < 0 or new_points > assessment_row.max_points) then
        raise exception 'score_out_of_range' using errcode = '22003';
    end if;

    select s.*
    into old_score
    from scores s
    where s.assessment_id = target_assessment_id
      and s.student_user_id = target_student_user_id
    for update;

    event_type := case when found then 'updated' else 'created' end;

    insert into scores (
        assessment_id,
        student_user_id,
        points,
        comment,
        updated_after_release_at,
        updated_by_user_id
    )
    values (
        target_assessment_id,
        target_student_user_id,
        new_points,
        coalesce(new_comment, ''),
        case when assessment_row.released_at is not null then now() else null end,
        actor_user_id
    )
    on conflict (assessment_id, student_user_id)
    do update set
        points = excluded.points,
        comment = excluded.comment,
        updated_after_release_at = case
            when assessment_row.released_at is not null then now()
            else scores.updated_after_release_at
        end,
        updated_by_user_id = excluded.updated_by_user_id,
        updated_at = now()
    returning * into saved_score;

    insert into score_audit_events (
        assessment_id,
        student_user_id,
        actor_user_id,
        event_type,
        old_points,
        new_points,
        old_comment,
        new_comment,
        note
    )
    values (
        target_assessment_id,
        target_student_user_id,
        actor_user_id,
        event_type,
        case when event_type = 'created' then null else old_score.points end,
        new_points,
        case when event_type = 'created' then null else old_score.comment end,
        coalesce(new_comment, ''),
        coalesce(change_note, '')
    );

    return jsonb_build_object(
        'assessmentId', saved_score.assessment_id,
        'studentUserId', saved_score.student_user_id,
        'points', saved_score.points,
        'comment', saved_score.comment,
        'updatedAfterReleaseAt', saved_score.updated_after_release_at,
        'updatedAt', saved_score.updated_at
    );
end;
$$;

revoke all on function get_teacher_workspaces(uuid) from public;
revoke all on function save_score(uuid, uuid, uuid, numeric, text, text) from public;
grant execute on function get_teacher_workspaces(uuid) to service_role;
grant execute on function save_score(uuid, uuid, uuid, numeric, text, text) to service_role;

commit;
