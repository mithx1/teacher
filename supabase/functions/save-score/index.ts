import { resolveAppUser, serviceRequest } from '../_shared/auth.ts';
import { fetchWithTimeout, json, readJsonBody, responseContext } from '../_shared/http.ts';
import { isSaveScoreInput } from '../_shared/save_score_input.ts';

Deno.serve(async (request) => {
  const { headers, forbiddenOrigin } = responseContext(request);
  if (forbiddenOrigin) return json({ error: 'origin_not_allowed' }, { status: 403, headers });
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (request.method !== 'POST') {
    return json(
      { error: 'method_not_allowed' },
      { status: 405, headers: { ...headers, allow: 'POST, OPTIONS' } },
    );
  }

  try {
    const user = await resolveAppUser(request, headers);
    if (user instanceof Response) return user;

    const parsed = await readJsonBody(request, 8 * 1024);
    if (!parsed.ok) return json({ error: parsed.error }, { status: parsed.status, headers });
    const body = parsed.value;
    if (!isSaveScoreInput(body)) {
      return json({ error: 'invalid_request' }, { status: 400, headers });
    }

    const service = serviceRequest();
    const response = await fetchWithTimeout(`${service.supabaseUrl}/rest/v1/rpc/save_score`, {
      method: 'POST',
      headers: service.headers,
      body: JSON.stringify({
        actor_user_id: user.id,
        target_assessment_id: body.assessmentId,
        target_student_user_id: body.studentUserId,
        new_points: body.points,
        new_comment: body.comment,
        change_note: body.note ?? '',
      }),
    });
    if (!response.ok) {
      const detail = await response.text();
      console.error('Failed to save score', response.status, detail);
      const status = response.status >= 400 && response.status < 500 ? 422 : 502;
      return json({ error: 'score_save_rejected' }, { status, headers });
    }
    return json(await response.json(), { headers });
  } catch (error) {
    console.error('Unhandled /save-score request failure', error);
    return json({ error: 'internal_error' }, { status: 500, headers });
  }
});
