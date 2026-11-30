import { resolveAppUser, serviceRequest } from '../_shared/auth.ts';
import { json, responseContext } from '../_shared/http.ts';
import { isWorkspaceStateInput } from '../_shared/workspace_state_input.ts';

const validUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

Deno.serve(async (request) => {
  const { headers, forbiddenOrigin } = responseContext(request);
  if (forbiddenOrigin) return json({ error: 'origin_not_allowed' }, { status: 403, headers });
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (request.method !== 'GET' && request.method !== 'PUT') {
    return json(
      { error: 'method_not_allowed' },
      { status: 405, headers: { ...headers, allow: 'GET, PUT, OPTIONS' } },
    );
  }

  try {
    const user = await resolveAppUser(request, headers);
    if (user instanceof Response) return user;
    const service = serviceRequest();

    if (request.method === 'GET') {
      const workspaceId = new URL(request.url).searchParams.get('workspaceId');
      if (!workspaceId || !validUuid.test(workspaceId)) {
        return json({ error: 'invalid_request' }, { status: 400, headers });
      }
      const response = await fetch(`${service.supabaseUrl}/rest/v1/rpc/get_workspace_state`, {
        method: 'POST',
        headers: service.headers,
        body: JSON.stringify({
          actor_user_id: user.id,
          target_workspace_id: workspaceId,
        }),
      });
      if (!response.ok) {
        console.error('Failed to load workspace state', response.status);
        return json({ error: 'workspace_state_load_failed' }, { status: 502, headers });
      }
      return json(await response.json(), { headers });
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return json({ error: 'invalid_json' }, { status: 400, headers });
    }
    if (!isWorkspaceStateInput(body)) {
      return json({ error: 'invalid_request' }, { status: 400, headers });
    }

    const response = await fetch(`${service.supabaseUrl}/rest/v1/rpc/save_workspace_state`, {
      method: 'POST',
      headers: service.headers,
      body: JSON.stringify({
        actor_user_id: user.id,
        target_workspace_id: body.workspaceId,
        new_state: body.state,
        expected_updated_at: body.expectedUpdatedAt,
      }),
    });
    if (!response.ok) {
      const detail = await response.text();
      if (detail.includes('workspace_state_conflict')) {
        return json({ error: 'workspace_state_conflict' }, { status: 409, headers });
      }
      console.error('Failed to save workspace state', response.status);
      return json({ error: 'workspace_state_save_failed' }, { status: 502, headers });
    }
    return json(await response.json(), { headers });
  } catch (error) {
    console.error('Unhandled /workspace-state request failure', error);
    return json({ error: 'internal_error' }, { status: 500, headers });
  }
});
