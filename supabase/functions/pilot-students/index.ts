import { resolveAppUser, serviceRequest } from '../_shared/auth.ts';
import type { AuthenticatedAppUser } from '../_shared/auth.ts';
import { fetchWithTimeout, json, readJsonBody, responseContext } from '../_shared/http.ts';
import { isSyntheticStudentInput, isUuid } from '../_shared/teacher_operations_input.ts';

export interface PilotStudentDependencies {
  resolveAppUser: (request: Request, headers: Record<string, string>) => Promise<AuthenticatedAppUser | Response>;
  serviceRequest: typeof serviceRequest;
  fetch: typeof fetchWithTimeout;
  responseContext: typeof responseContext;
}

const dependencies: PilotStudentDependencies = { resolveAppUser, serviceRequest, fetch: fetchWithTimeout, responseContext };

function operation(value: unknown): { name: string; args: Record<string, unknown> } | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  const student = isUuid(input.studentId) ? input.studentId : null;
  const classId = isUuid(input.classId) ? input.classId : null;
  const recordId = isUuid(input.recordId) ? input.recordId : null;
  const documentId = isUuid(input.documentId) ? input.documentId : null;
  const profile = input.profile;
  const record = input.record;
  const object = (item: unknown): item is Record<string, unknown> =>
    Boolean(item) && typeof item === 'object' && !Array.isArray(item);
  const optionalText = (item: unknown, limit: number) =>
    item == null || typeof item === 'string' && item.length <= limit;
  switch (input.action) {
    case 'list':
      return { name: 'pilot_admin_students', args: {} };
    case 'import':
      return classId && Array.isArray(input.students) && input.students.length > 0 &&
          input.students.length <= 100 && input.students.every(isSyntheticStudentInput)
        ? { name: 'pilot_admin_import_students', args: { class_id_value: classId, students_value: input.students } }
        : null;
    case 'enroll':
      return classId && student
        ? { name: 'pilot_admin_enroll_student', args: { class_id_value: classId, student_id_value: student } }
        : null;
    case 'profile':
    case 'medicalList':
      return student && (input.classId == null || classId)
        ? {
          name: input.action === 'profile' ? 'pilot_get_student_profile' : 'pilot_medical_list',
          args: { student_id_value: student, class_id_value: classId },
        }
        : null;
    case 'updateProfile':
      return student && object(profile) &&
          ['firstName', 'middleName', 'lastName', 'birthDate', 'address', 'studentPhone',
            'primaryName', 'primaryRelationship', 'primaryPhone', 'secondaryName',
            'secondaryRelationship', 'secondaryPhone'].every((key) => optionalText(profile[key], 500))
        ? { name: 'pilot_admin_update_profile', args: { student_id_value: student, profile_value: profile } }
        : null;
    case 'medicalDownload':
      return student && recordId && documentId && (input.classId == null || classId)
        ? { name: 'pilot_medical_download', args: { student_id_value: student, class_id_value: classId, record_id: recordId, document_id: documentId } }
        : null;
    case 'medicalSave':
      return student && object(record) &&
          (record.id == null || isUuid(record.id)) &&
          (record.documentId == null || isUuid(record.documentId)) &&
          (record.kind === 'condition' || record.kind === 'allergy') &&
          typeof record.description === 'string' && record.description.length <= 500 &&
          optionalText(record.fileName, 255) && optionalText(record.fileType, 100) &&
          optionalText(record.data, 6_990_508)
        ? { name: 'pilot_medical_save', args: { student_id_value: student, input_value: record } }
        : null;
    case 'medicalDelete':
      return student && recordId
        ? { name: 'pilot_medical_delete', args: { student_id_value: student, record_id: recordId } }
        : null;
    case 'medicalDeleteDocument':
      return student && recordId && documentId
        ? { name: 'pilot_medical_delete_document', args: { student_id_value: student, record_id: recordId, document_id: documentId } }
        : null;
    default:
      return null;
  }
}

const errors: Record<string, number> = {
  school_admin_forbidden: 403,
  student_not_found_or_forbidden: 404,
  student_or_class_not_found: 404,
  document_not_found_or_forbidden: 404,
  medical_record_not_found: 404,
  student_email_not_available: 409,
  student_workspace_role_conflict: 409,
  invalid_students_input: 422,
  invalid_student_input: 422,
  invalid_student_profile: 422,
  invalid_medical_record: 422,
  invalid_medical_document: 422,
  medical_document_required: 422,
};

export async function handlePilotStudentsRequest(request: Request, deps: PilotStudentDependencies = dependencies) {
  const { headers, forbiddenOrigin } = deps.responseContext(request);
  if (forbiddenOrigin) return json({ error: 'origin_not_allowed' }, { status: 403, headers });
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (request.method !== 'POST') {
    return json({ error: 'method_not_allowed' }, { status: 405, headers: { ...headers, allow: 'POST, OPTIONS' } });
  }
  try {
    const user = await deps.resolveAppUser(request, headers);
    if (user instanceof Response) return user;
    const parsed = await readJsonBody(request, 7_100_000);
    if (!parsed.ok) return json({ error: parsed.error }, { status: parsed.status, headers });
    const action = operation(parsed.value);
    if (!action) return json({ error: 'invalid_request' }, { status: 400, headers });
    const service = deps.serviceRequest();
    const response = await deps.fetch(`${service.supabaseUrl}/rest/v1/rpc/${action.name}`, {
      method: 'POST',
      headers: service.headers,
      body: JSON.stringify({ actor_id: user.id, ...action.args }),
    });
    if (!response.ok) {
      const failure = await response.json().catch(() => null) as { code?: string; message?: string } | null;
      const known = failure?.code === 'P0001' ? failure.message ?? '' : '';
      if (Object.hasOwn(errors, known)) return json({ error: known }, { status: errors[known], headers });
      console.error('Pilot student operation failed', action.name, response.status, failure?.code);
      return json({ error: 'student_operation_failed' }, { status: 502, headers });
    }
    const result = response.status === 204 ? null : await response.json();
    return json(result, { headers: { ...headers, 'cache-control': 'no-store' } });
  } catch (error) {
    console.error('Unhandled pilot student operation failure', error instanceof Error ? error.name : '');
    return json({ error: 'internal_error' }, { status: 500, headers });
  }
}

if (import.meta.main) Deno.serve((request) => handlePilotStudentsRequest(request));
