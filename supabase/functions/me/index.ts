import { resolveAppUser, serviceRequest } from '../_shared/auth.ts';
import type { AuthenticatedAppUser } from '../_shared/auth.ts';
import { fetchWithTimeout, json, responseContext } from '../_shared/http.ts';

export interface MeDependencies {
  resolveAppUser: (
    request: Request,
    headers: Record<string, string>,
  ) => Promise<AuthenticatedAppUser | Response>;
  serviceRequest: typeof serviceRequest;
  fetch: typeof fetchWithTimeout;
  responseContext: typeof responseContext;
}

const dependencies: MeDependencies = {
  resolveAppUser,
  serviceRequest,
  fetch: fetchWithTimeout,
  responseContext,
};

export async function handleMeRequest(
  request: Request,
  deps: MeDependencies = dependencies,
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
    const result = await deps.resolveAppUser(request, headers);
    if (result instanceof Response) return result;
    const service = deps.serviceRequest();
    const membershipUrl = new URL(`${service.supabaseUrl}/rest/v1/school_members`);
    membershipUrl.searchParams.set('select', 'user_id,role');
    membershipUrl.searchParams.set('user_id', `eq.${result.id}`);
    membershipUrl.searchParams.set('role', 'in.(admin,principal)');
    const membershipResponse = await deps.fetch(membershipUrl, { headers: service.headers });
    if (!membershipResponse.ok) {
      console.error('Failed to load school membership', membershipResponse.status);
      return json({ error: 'profile_access_lookup_failed' }, { status: 502, headers });
    }
    let memberships: unknown;
    try {
      memberships = await membershipResponse.json();
    } catch (error) {
      console.error('Failed to parse school membership', error);
      return json({ error: 'profile_access_lookup_failed' }, { status: 502, headers });
    }
    if (
      !Array.isArray(memberships) ||
      !memberships.every((membership: unknown) =>
        typeof membership === 'object' && membership !== null &&
        'user_id' in membership && typeof membership.user_id === 'string' &&
        'role' in membership && typeof membership.role === 'string'
      )
    ) {
      console.error('Invalid school membership response');
      return json({ error: 'profile_access_lookup_failed' }, { status: 502, headers });
    }
    const studentUrl = new URL(`${service.supabaseUrl}/rest/v1/workspace_members`);
    studentUrl.searchParams.set('select', 'user_id');
    studentUrl.searchParams.set('user_id', `eq.${result.id}`);
    studentUrl.searchParams.set('role', 'eq.student');
    studentUrl.searchParams.set('limit', '1');
    const studentResponse = await deps.fetch(studentUrl, { headers: service.headers });
    if (!studentResponse.ok) {
      console.error('Failed to load student membership', studentResponse.status);
      return json({ error: 'profile_access_lookup_failed' }, { status: 502, headers });
    }
    let studentMemberships: unknown;
    try {
      studentMemberships = await studentResponse.json();
    } catch (error) {
      console.error('Failed to parse student membership', error);
      return json({ error: 'profile_access_lookup_failed' }, { status: 502, headers });
    }
    if (
      !Array.isArray(studentMemberships) ||
      !studentMemberships.every((membership: unknown) =>
        typeof membership === 'object' && membership !== null &&
        'user_id' in membership && typeof membership.user_id === 'string'
      )
    ) {
      console.error('Invalid student membership response');
      return json({ error: 'profile_access_lookup_failed' }, { status: 502, headers });
    }
    return json({
      ...result,
      isSchoolAdmin: memberships.some((membership) => membership.role === 'admin'),
      isPrincipal: memberships.some((membership) => membership.role === 'principal'),
      isStudent: studentMemberships.length > 0,
    }, { headers });
  } catch (error) {
    console.error('Unhandled /me request failure', error);
    return json({ error: 'internal_error' }, { status: 500, headers });
  }
}

if (import.meta.main) Deno.serve((request) => handleMeRequest(request));
