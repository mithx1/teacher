import { handleBehaviorReferralsRequest, type BehaviorReferralDependencies } from './index.ts';

const assert = (condition: boolean, message: string) => {
  if (!condition) throw new Error(message);
};

const id = '50000000-0000-4000-8000-000000000001';
const userId = '50000000-0000-4000-8000-000000000099';
const report = {
  operation: 'submit',
  referralId: id,
  classId: id,
  studentId: id,
  category: 'disruption',
  occurredAt: '2026-12-30T01:00:00.000Z',
  location: 'Room 1',
  description: 'SECRET-REPORT',
  immediateAction: '',
  sendToOffice: true,
};
const close = { operation: 'act', referralId: id, eventId: id, action: 'close', note: 'Done', lastEventId: id };

const run = async (
  request: Request,
  upstream: () => Response = () => new Response('[]', { status: 200 }),
) => {
  const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
  const deps: BehaviorReferralDependencies = {
    resolveAppUser: async () => ({ id: userId, displayName: 'User', email: 'user@example.invalid' }),
    serviceRequest: () => ({
      supabaseUrl: 'https://project.example',
      headers: { apikey: 'key', authorization: 'Bearer key', 'content-type': 'application/json' },
    }),
    fetch: async (input, init) => {
      calls.push({ url: String(input), body: JSON.parse(String(init?.body)) });
      return upstream();
    },
    responseContext: () => ({ origin: null, headers: {}, forbiddenOrigin: false }),
  };
  return { response: await handleBehaviorReferralsRequest(request, deps), calls };
};
const get = (view: string) => new Request(`https://functions.example/behavior-referrals?view=${view}`);
const post = (body: unknown) => new Request('https://functions.example/behavior-referrals', {
  method: 'POST',
  body: JSON.stringify(body),
});

Deno.test('routes each view to its function as the signed-in user', async () => {
  for (
    const [view, rpc] of [
      ['teacher', 'list_behavior_referrals'],
      ['principal', 'list_behavior_referrals'],
      ['student', 'student_office_notice'],
    ]
  ) {
    const { response, calls } = await run(get(view));
    assert(response.status === 200, `expected success for ${view}`);
    assert(calls[0].url.endsWith(`/rpc/${rpc}`), `expected ${rpc}`);
    assert(calls[0].body.actor_user_id === userId, 'expected the authenticated actor');
  }
  assert((await run(get('admin'))).response.status === 400, 'expected unknown view rejection');
});

Deno.test('ignores a caller-supplied actor', async () => {
  const { calls } = await run(post({ ...report, actor_user_id: id }));
  assert(calls[0].body.actor_user_id === userId, 'expected the authenticated actor');
  assert(!('actor_user_id' in (calls[0].body.input_value as object)), 'expected actor to be dropped');
});

Deno.test('rejects invalid input before calling the database', async () => {
  for (
    const body of [
      null,
      { ...report, category: 'unknown' },
      { ...report, location: '   ' },
      { ...report, location: '' },
      { ...report, otherCategory: 'Wrong category' },
      { ...report, category: 'other', otherCategory: 'x'.repeat(121) },
      { ...report, description: '   ' },
      { ...report, description: 'x'.repeat(4001) },
      { ...report, occurredAt: '2026-12-30T01:00' },
      { ...report, sendToOffice: 'yes' },
      { ...close, action: 'submitted' },
      { ...close, lastEventId: undefined },
      { ...close, eventId: 'not-an-id' },
    ]
  ) {
    const { response, calls } = await run(post(body));
    assert(response.status === 400 && calls.length === 0, `expected rejection of ${JSON.stringify(body)}`);
  }
});

Deno.test('accepts and forwards an optional other behavior description', async () => {
  const { response, calls } = await run(post({ ...report, category: 'other', otherCategory: 'Late arrival' }));
  assert(response.status === 200, 'expected success');
  assert((calls[0].body.input_value as Record<string, unknown>).otherCategory === 'Late arrival', 'expected detail');
  assert((await run(post({ ...report, category: 'other' }))).response.status === 200, 'expected optional detail');
});

Deno.test('returns known conflicts and hides and never logs database details', async () => {
  const conflict = await run(post(close), () =>
    new Response(JSON.stringify({ code: 'P0001', message: 'referral_changed' }), { status: 400 }));
  assert(conflict.response.status === 409, 'expected conflict');
  assert((await conflict.response.json()).error === 'referral_changed', 'expected stable error');

  const logged: unknown[] = [];
  const original = console.error;
  console.error = (...values: unknown[]) => logged.push(...values);
  try {
    const failure = await run(post(report), () =>
      new Response(JSON.stringify({
        code: '23514',
        message: 'check failed',
        details: 'Failing row contains (SECRET-REPORT)',
      }), { status: 400 }));
    assert(failure.response.status === 502, 'expected gateway failure');
    assert(!(await failure.response.text()).includes('SECRET'), 'expected no report text in response');
    assert(!JSON.stringify(logged).includes('SECRET'), 'expected no report text in logs');
  } finally {
    console.error = original;
  }
});
