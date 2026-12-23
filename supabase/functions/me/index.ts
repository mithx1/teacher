import { resolveAppUser, serviceRequest } from '../_shared/auth.ts';
import { fetchWithTimeout, json, responseContext } from '../_shared/http.ts';

Deno.serve(async (request) => {
  const { headers, forbiddenOrigin } = responseContext(request);
  if (forbiddenOrigin) return json({ error: 'origin_not_allowed' }, { status: 403, headers });
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (request.method !== 'GET') {
    return json(
      { error: 'method_not_allowed' },
      { status: 405, headers: { ...headers, allow: 'GET, OPTIONS' } },
    );
  }

  try {
    const result = await resolveAppUser(request, headers);
    if (result instanceof Response) return result;
    const service = serviceRequest();
    const membershipUrl = new URL(`${service.supabaseUrl}/rest/v1/school_members`);
    membershipUrl.searchParams.set('select', 'user_id');
    membershipUrl.searchParams.set('user_id', `eq.${result.id}`);
    membershipUrl.searchParams.set('role', 'eq.admin');
    membershipUrl.searchParams.set('limit', '1');
    const membershipResponse = await fetchWithTimeout(membershipUrl, { headers: service.headers });
    if (!membershipResponse.ok) {
      console.error('Failed to load school admin membership', membershipResponse.status);
      return json({ error: 'profile_access_lookup_failed' }, { status: 502, headers });
    }
    const memberships = await membershipResponse.json() as Array<{ user_id: string }>;
    return json({ ...result, isSchoolAdmin: memberships.length > 0 }, { headers });
  } catch (error) {
    console.error('Unhandled /me request failure', error);
    return json({ error: 'internal_error' }, { status: 500, headers });
  }
});
