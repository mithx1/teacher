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
    const user = await resolveAppUser(request, headers);
    if (user instanceof Response) return user;

    const service = serviceRequest();
    const response = await fetchWithTimeout(`${service.supabaseUrl}/rest/v1/rpc/get_teacher_workspaces`, {
      method: 'POST',
      headers: service.headers,
      body: JSON.stringify({ actor_user_id: user.id }),
    });
    if (!response.ok) {
      console.error('Failed to load workspaces', response.status);
      return json({ error: 'workspace_lookup_failed' }, { status: 502, headers });
    }
    return json(await response.json(), { headers });
  } catch (error) {
    console.error('Unhandled /workspaces request failure', error);
    return json({ error: 'internal_error' }, { status: 500, headers });
  }
});
