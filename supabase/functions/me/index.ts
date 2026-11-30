import { resolveAppUser } from '../_shared/auth.ts';
import { json, responseContext } from '../_shared/http.ts';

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
    return result instanceof Response ? result : json(result, { headers });
  } catch (error) {
    console.error('Unhandled /me request failure', error);
    return json({ error: 'internal_error' }, { status: 500, headers });
  }
});
