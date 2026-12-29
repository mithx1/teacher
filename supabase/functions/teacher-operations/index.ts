import { resolveAppUser, serviceRequest } from '../_shared/auth.ts';
import { fetchWithTimeout, json, readJsonBody, responseContext } from '../_shared/http.ts';
import {
  isTeacherOperationInput,
  isUuid,
  type TeacherOperationInput,
} from '../_shared/teacher_operations_input.ts';

type RpcResult = { response: Response; payload?: unknown };

const rpc = async (name: string, body: Record<string, unknown>): Promise<RpcResult> => {
  const service = serviceRequest();
  const response = await fetchWithTimeout(`${service.supabaseUrl}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: service.headers,
    body: JSON.stringify(body),
  });
  if (!response.ok) return { response };
  return { response, payload: await response.json() };
};

const operation = (
  actorUserId: string,
  input: TeacherOperationInput,
) => {
  switch (input.action) {
    case 'createClass':
      return rpc('create_teacher_class', {
        actor_user_id: actorUserId,
        target_workspace_id: input.workspaceId,
        subject_value: input.subject,
        section_value: input.section,
        school_year_value: input.schoolYear,
        scheme_id_value: input.schemeId,
        auto_release_value: input.autoRelease ?? false,
        operation_id: input.operationId,
      });
    case 'addStudents':
      return rpc('add_teacher_students', {
        actor_user_id: actorUserId,
        target_class_id: input.classId,
        students_value: input.students,
      });
    case 'createAssessment':
      return rpc('create_teacher_assessment', {
        actor_user_id: actorUserId,
        target_class_id: input.classId,
        target_period_id: input.periodId,
        title_value: input.title,
        category_id_value: input.categoryId,
        max_points_value: input.maxPoints,
        operation_id: input.operationId,
      });
    case 'releaseAssessment':
      return rpc('release_teacher_assessment', {
        actor_user_id: actorUserId,
        target_assessment_id: input.assessmentId,
      });
    case 'setAutoRelease':
      return rpc('set_teacher_class_auto_release', {
        actor_user_id: actorUserId,
        target_class_id: input.classId,
        auto_release_value: input.autoRelease,
      });
    case 'setGradingScheme':
      return rpc('set_teacher_grading_scheme', {
        actor_user_id: actorUserId,
        target_class_id: input.classId,
        scheme_id_value: input.schemeId,
        scheme_value: input.scheme,
      });
    case 'listSchoolAttendanceClasses':
      return rpc('school_attendance_classes', {
        actor_user_id: actorUserId,
      });
    case 'loadAttendance':
    case 'setAttendanceRoom':
    case 'saveAttendanceSchedule':
    case 'deleteAttendanceSchedule':
    case 'markAttendance':
    case 'markUnmarkedPresent':
    case 'clearAttendance':
      return rpc('teacher_attendance', {
        actor_user_id: actorUserId,
        action_value: input.action,
        input_value: input,
      });
  }
};

Deno.serve(async (request) => {
  const { headers, forbiddenOrigin } = responseContext(request);
  if (forbiddenOrigin) return json({ error: 'origin_not_allowed' }, { status: 403, headers });
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (request.method !== 'GET' && request.method !== 'POST') {
    return json(
      { error: 'method_not_allowed' },
      { status: 405, headers: { ...headers, allow: 'GET, POST, OPTIONS' } },
    );
  }

  try {
    const user = await resolveAppUser(request, headers);
    if (user instanceof Response) return user;

    if (request.method === 'GET') {
      const workspaceId = new URL(request.url).searchParams.get('workspaceId');
      if (!isUuid(workspaceId)) {
        return json({ error: 'invalid_request' }, { status: 400, headers });
      }
      const result = await rpc('get_teacher_workspace_data', {
        actor_user_id: user.id,
        target_workspace_id: workspaceId,
      });
      if (!result.response.ok) {
        const detail = await result.response.text();
        console.error('Failed to load teacher workspace', result.response.status, detail);
        return json(
          { error: detail.includes('forbidden') ? 'workspace_forbidden' : 'workspace_load_failed' },
          { status: detail.includes('forbidden') ? 403 : 502, headers },
        );
      }
      return json(result.payload, { headers });
    }

    const parsed = await readJsonBody(request, 128 * 1024);
    if (!parsed.ok) return json({ error: parsed.error }, { status: parsed.status, headers });
    const body = parsed.value;
    if (!isTeacherOperationInput(body)) {
      return json({ error: 'invalid_request' }, { status: 400, headers });
    }

    const result = await operation(user.id, body);
    if (!result.response.ok) {
      const detail = await result.response.text();
      console.error(`Failed teacher operation ${body.action}`, result.response.status, detail);
      if (detail.includes('operation_target_mismatch')) {
        return json({ error: 'operation_target_mismatch' }, { status: 409, headers });
      }
      if (detail.includes('attendance_schedule_locked') || detail.includes('attendance_room_locked')) {
        return json({ error: 'attendance_locked' }, { status: 409, headers });
      }
      if (detail.includes('attendance_room_required')) {
        return json({ error: 'attendance_room_required' }, { status: 422, headers });
      }
      if (detail.includes('attendance_date_outside_term')) {
        return json({ error: 'attendance_date_outside_term' }, { status: 422, headers });
      }
      if (detail.includes('attendance_date_not_today')) {
        return json({ error: 'attendance_date_not_today' }, { status: 422, headers });
      }
      if (detail.includes('school_admin_forbidden')) {
        return json({ error: 'school_admin_forbidden' }, { status: 403, headers });
      }
      if (detail.includes('school_admin_action_forbidden')) {
        return json({ error: 'school_admin_action_forbidden' }, { status: 403, headers });
      }
      if (detail.includes('excused_requires_school_admin')) {
        return json({ error: 'excused_requires_school_admin' }, { status: 403, headers });
      }
      if (detail.includes('attendance_schedule_missing')) {
        return json({ error: 'attendance_schedule_missing' }, { status: 409, headers });
      }
      if (detail.includes('class_schedules_class_id_weekday_starts_at_key')) {
        return json({ error: 'attendance_schedule_duplicate' }, { status: 409, headers });
      }
      if (detail.includes('student_email_not_available')) {
        return json({ error: 'student_email_not_available' }, { status: 409, headers });
      }
      if (detail.includes('invalid_student_input')) {
        return json({ error: 'invalid_student_input' }, { status: 422, headers });
      }
      if (detail.includes('forbidden')) {
        return json({ error: 'teacher_operation_forbidden' }, { status: 403, headers });
      }
      return json(
        { error: result.response.status >= 400 && result.response.status < 500
          ? 'teacher_operation_rejected'
          : 'teacher_operation_failed' },
        { status: result.response.status >= 400 && result.response.status < 500 ? 422 : 502, headers },
      );
    }
    return json(result.payload, { headers });
  } catch (error) {
    console.error('Unhandled teacher operations request failure', error);
    return json({ error: 'internal_error' }, { status: 500, headers });
  }
});
