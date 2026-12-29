import { resolveAppUser, serviceRequest } from '../_shared/auth.ts';
import type { AuthenticatedAppUser } from '../_shared/auth.ts';
import { fetchWithTimeout, json, responseContext } from '../_shared/http.ts';

export interface StudentDataDependencies {
  resolveAppUser: (
    request: Request,
    headers: Record<string, string>,
  ) => Promise<AuthenticatedAppUser | Response>;
  serviceRequest: typeof serviceRequest;
  fetch: typeof fetchWithTimeout;
  responseContext: typeof responseContext;
}

const dependencies: StudentDataDependencies = {
  resolveAppUser,
  serviceRequest,
  fetch: fetchWithTimeout,
  responseContext,
};

export async function handleStudentDataRequest(
  request: Request,
  deps: StudentDataDependencies = dependencies,
) {
  const { headers, forbiddenOrigin } = deps.responseContext(request);
  if (forbiddenOrigin) return json({ error: 'origin_not_allowed' }, { status: 403, headers });
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (request.method !== 'GET') {
    return json(
      { error: 'method_not_allowed' },
      { status: 405, headers: { ...headers, allow: 'GET, OPTIONS' } },
    );
  }

  try {
    const user = await deps.resolveAppUser(request, headers);
    if (user instanceof Response) return user;
    const service = deps.serviceRequest();
    const response = await deps.fetch(
      `${service.supabaseUrl}/rest/v1/rpc/get_student_workspace_data`,
      {
        method: 'POST',
        headers: service.headers,
        body: JSON.stringify({ actor_user_id: user.id }),
      },
    );
    if (!response.ok) {
      const detail = await response.text();
      console.error('Failed to load student data', response.status, detail);
      if (detail.includes('student_profile_not_found') || detail.includes('student_enrollment_not_found')) {
        return json({ error: 'student_access_not_found' }, { status: 403, headers });
      }
      return json({ error: 'student_data_load_failed' }, { status: 502, headers });
    }
    return json(await response.json(), { headers });
  } catch (error) {
    console.error('Unhandled student data request failure', error);
    return json({ error: 'internal_error' }, { status: 500, headers });
  }
}

if (import.meta.main) Deno.serve((request) => handleStudentDataRequest(request));
