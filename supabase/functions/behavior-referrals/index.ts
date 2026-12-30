import { resolveAppUser, serviceRequest } from '../_shared/auth.ts';
import type { AuthenticatedAppUser } from '../_shared/auth.ts';
import { parseBehaviorReferralInput } from '../_shared/behavior_referral_input.ts';
import { fetchWithTimeout, json, readJsonBody, responseContext } from '../_shared/http.ts';

export interface BehaviorReferralDependencies {
  resolveAppUser: (
    request: Request,
    headers: Record<string, string>,
  ) => Promise<AuthenticatedAppUser | Response>;
  serviceRequest: typeof serviceRequest;
  fetch: typeof fetchWithTimeout;
  responseContext: typeof responseContext;
}

const dependencies: BehaviorReferralDependencies = {
  resolveAppUser,
  serviceRequest,
  fetch: fetchWithTimeout,
  responseContext,
};

const errorStatuses: Record<string, number> = {
  invalid_referral: 400,
  referral_note_required: 400,
  principal_forbidden: 403,
  referral_action_forbidden: 403,
  class_not_found_or_forbidden: 404,
  referral_not_found_or_forbidden: 404,
  student_not_enrolled: 409,
  principal_not_configured: 409,
  referral_changed: 409,
  referral_visit_open: 409,
  operation_target_mismatch: 409,
};

export async function handleBehaviorReferralsRequest(
  request: Request,
  deps: BehaviorReferralDependencies = dependencies,
) {
  const { headers, forbiddenOrigin } = deps.responseContext(request);
  if (forbiddenOrigin) return json({ error: 'origin_not_allowed' }, { status: 403, headers });
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });

  let rpc: string;
  let input: Record<string, unknown>;
  if (request.method === 'GET') {
    const view = new URL(request.url).searchParams.get('view');
    if (view === 'student') {
      rpc = 'student_office_notice';
      input = {};
    } else if (view === 'teacher' || view === 'principal') {
      rpc = 'list_behavior_referrals';
      input = { view_value: view };
    } else {
      return json({ error: 'invalid_referral' }, { status: 400, headers });
    }
  } else if (request.method === 'POST') {
    const body = await readJsonBody(request, 32_768);
    if (!body.ok) return json({ error: body.error }, { status: body.status, headers });
    const parsed = parseBehaviorReferralInput(body.value);
    if (!parsed) return json({ error: 'invalid_referral' }, { status: 400, headers });
    rpc = parsed.operation === 'submit' ? 'submit_behavior_referral' : 'act_on_behavior_referral';
    input = { input_value: parsed.input };
  } else {
    return json(
      { error: 'method_not_allowed' },
      { status: 405, headers: { ...headers, allow: 'GET, POST, OPTIONS' } },
    );
  }

  try {
    const user = await deps.resolveAppUser(request, headers);
    if (user instanceof Response) return user;
    const service = deps.serviceRequest();
    const response = await deps.fetch(`${service.supabaseUrl}/rest/v1/rpc/${rpc}`, {
      method: 'POST',
      headers: service.headers,
      body: JSON.stringify({ actor_user_id: user.id, ...input }),
    });
    if (!response.ok) {
      const failure = await response.json().catch(() => null) as
        { code?: string; message?: string } | null;
      const known = failure?.code === 'P0001' ? failure.message ?? '' : '';
      if (Object.hasOwn(errorStatuses, known)) {
        return json({ error: known }, { status: errorStatuses[known], headers });
      }
      // Database error details can contain report text, so log only the codes.
      console.error('Behavior referral request failed', rpc, response.status, failure?.code);
      return json({ error: 'referral_request_failed' }, { status: 502, headers });
    }
    return json(await response.json(), { headers });
  } catch (error) {
    console.error('Unhandled behavior referral failure', rpc, error instanceof Error ? error.name : '');
    return json({ error: 'internal_error' }, { status: 500, headers });
  }
}

if (import.meta.main) Deno.serve((request) => handleBehaviorReferralsRequest(request));
