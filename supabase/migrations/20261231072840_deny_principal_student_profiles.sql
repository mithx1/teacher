SET local check_function_bodies = off;

CREATE OR REPLACE FUNCTION public.pilot_student_access (
  actor_id         uuid,
  school_id_value  uuid,
  student_id_value uuid
)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public'
  AS $function$
  select exists (
    select 1 from school_members m
    where m.user_id = actor_id and m.school_id = school_id_value and m.role = 'admin'
  ) or (
    not exists (
      select 1 from school_members m
      where m.user_id = actor_id and m.school_id = school_id_value and m.role = 'principal'
    )
    and exists (
      select 1
      from class_enrollments e
      join classes c on c.id = e.class_id
      join workspaces w on w.id = c.workspace_id
      where e.student_user_id = student_id_value and w.school_id = school_id_value and e.status = 'active'
        and can_teach_class(actor_id, c.id)
    )
  );
$function$;
