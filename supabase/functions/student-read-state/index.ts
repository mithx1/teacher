import { resolveAppUser, serviceRequest } from '../_shared/auth.ts';
import type { AuthenticatedAppUser } from '../_shared/auth.ts';
import { fetchWithTimeout, json, readJsonBody, responseContext } from '../_shared/http.ts';
import { isUuid } from '../_shared/teacher_operations_input.ts';

export interface StudentReadStateDependencies {
  resolveAppUser: (
    request: Request,
    headers: Record<string, string>,
  ) => Promise<AuthenticatedAppUser | Response>;
  serviceRequest: typeof serviceRequest;
  fetch: typeof fetchWithTimeout;
  responseContext: typeof responseContext;
  readJsonBody: typeof readJsonBody;
}

const dependencies: StudentReadStateDependencies = {
  resolveAppUser,
  serviceRequest,
  fetch: fetchWithTimeout,
  responseContext,
  readJsonBody,
};

export async function handleStudentReadStateRequest(
  request: Request,
  deps: StudentReadStateDependencies = dependencies,
) {
  const { headers, forbiddenOrigin } = deps.responseContext(request);
  if (forbiddenOrigin) return json({ error: 'origin_not_allowed' }, { status: 403, headers });
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (request.method !== 'POST') {
    return json(
      { error: 'method_not_allowed' },
      { status: 405, headers: { ...headers, allow: 'POST, OPTIONS' } },
    );
  }

  const body = await deps.readJsonBody(request, 16_384);
  if (!body.ok) return json({ error: body.error }, { status: body.status, headers });
  const value = body.value as { assessmentIds?: unknown };
  const assessmentIds = value.assessmentIds;
  if (
    !Array.isArray(assessmentIds)
    || assessmentIds.length === 0
    || assessmentIds.length > 100
    || !assessmentIds.every(isUuid)
  ) {
    return json({ error: 'invalid_read_state_input' }, { status: 400, headers });
  }

  try {
    const user = await deps.resolveAppUser(request, headers);
    if (user instanceof Response) return user;
    const service = deps.serviceRequest();
    const response = await deps.fetch(
      `${service.supabaseUrl}/rest/v1/rpc/mark_student_assessment_seen`,
      {
        method: 'POST',
        headers: service.headers,
        body: JSON.stringify({
          actor_user_id: user.id,
          assessment_ids: assessmentIds,
        }),
      },
    );
    if (!response.ok) {
      const detail = await response.text();
      console.error('Failed to save student read state', response.status, detail);
      if (detail.includes('assessment_not_visible')) {
        return json({ error: 'assessment_not_visible' }, { status: 403, headers });
      }
      if (detail.includes('student_profile_not_found')) {
        return json({ error: 'student_access_not_found' }, { status: 403, headers });
      }
      return json({ error: 'student_read_state_save_failed' }, { status: 502, headers });
    }
    return json(await response.json(), { headers });
  } catch (error) {
    console.error('Unhandled student read state failure', error);
    return json({ error: 'internal_error' }, { status: 500, headers });
  }
}

if (import.meta.main) Deno.serve((request) => handleStudentReadStateRequest(request));
