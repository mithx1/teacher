import { handleMeRequest, type MeDependencies } from './index.ts';

const assert = (condition: boolean, message: string) => {
  if (!condition) throw new Error(message);
};

const appUser = {
  id: '30000000-0000-4000-8000-000000000102',
  displayName: 'School Admin',
  email: 'school-admin@example.invalid',
};

const request = () => new Request('https://functions.example/me', {
  method: 'GET',
  headers: { authorization: 'Bearer test-token', origin: 'https://mithx1.github.io' },
});

const deps = (
  membershipResponse: Response,
  studentMembershipResponse: Response = new Response(JSON.stringify([]), { status: 200 }),
  membershipUrlSeen: (url: URL) => void = () => {},
): MeDependencies => ({
  resolveAppUser: async () => appUser,
  serviceRequest: () => ({
    supabaseUrl: 'https://project.example',
    headers: {
      apikey: 'service-key',
      authorization: 'Bearer service-key',
      'content-type': 'application/json',
    },
  }),
  fetch: async (input) => {
    const url = input instanceof URL
      ? input
      : input instanceof Request
      ? new URL(input.url)
      : new URL(input);
    membershipUrlSeen(url);
    return url.pathname.endsWith('/school_members')
      ? membershipResponse
      : studentMembershipResponse;
  },
  responseContext: () => ({
    origin: 'https://mithx1.github.io',
    headers: { 'access-control-allow-origin': 'https://mithx1.github.io' },
    forbiddenOrigin: false,
  }),
});

Deno.test('returns school admin status for an admin membership', async () => {
  let membershipUrl: URL | undefined;
  const response = await handleMeRequest(
    request(),
    deps(
      new Response(JSON.stringify([{ user_id: appUser.id, role: 'admin' }]), { status: 200 }),
      new Response(JSON.stringify([]), { status: 200 }),
      (url) => {
        if (url.pathname.endsWith('/school_members')) membershipUrl = url;
      },
    ),
  );

  assert(response.status === 200, 'expected success');
  const body = await response.json();
  assert(body.isSchoolAdmin === true, 'expected admin status');
  assert(body.isPrincipal === false, 'expected an admin not to be a principal');
  assert(membershipUrl?.searchParams.get('user_id') === `eq.${appUser.id}`, 'expected user filter');
});

Deno.test('returns principal status without admin status for a principal membership', async () => {
  const response = await handleMeRequest(
    request(),
    deps(new Response(JSON.stringify([{ user_id: appUser.id, role: 'principal' }]), { status: 200 })),
  );

  assert(response.status === 200, 'expected success');
  const body = await response.json();
  assert(body.isPrincipal === true, 'expected principal status');
  assert(body.isSchoolAdmin === false, 'expected a principal not to be an admin');
});

Deno.test('returns false for a user without an admin membership', async () => {
  const response = await handleMeRequest(
    request(),
    deps(new Response(JSON.stringify([]), { status: 200 })),
  );

  assert(response.status === 200, 'expected success');
  const body = await response.json();
  assert(body.isSchoolAdmin === false, 'expected non-admin status');
});

Deno.test('returns student status for a student membership', async () => {
  const response = await handleMeRequest(
    request(),
    deps(
      new Response(JSON.stringify([]), { status: 200 }),
      new Response(JSON.stringify([{ user_id: appUser.id }]), { status: 200 }),
    ),
  );

  assert(response.status === 200, 'expected success');
  const body = await response.json();
  assert(body.isSchoolAdmin === false, 'expected non-admin status');
  assert(body.isStudent === true, 'expected student status');
});

Deno.test('returns 502 when the membership lookup fails', async () => {
  const response = await handleMeRequest(
    request(),
    deps(new Response(null, { status: 500 })),
  );

  assert(response.status === 502, 'expected lookup failure');
  const body = await response.json();
  assert(body.error === 'profile_access_lookup_failed', 'expected stable error');
});

Deno.test('returns 502 when a successful membership lookup returns invalid JSON', async () => {
  const response = await handleMeRequest(
    request(),
    deps(new Response('{', { status: 200 })),
  );

  assert(response.status === 502, 'expected lookup failure');
  const body = await response.json();
  assert(body.error === 'profile_access_lookup_failed', 'expected stable error');
});

Deno.test('returns 502 when a successful membership lookup returns invalid membership data', async () => {
  for (const data of [{}, [null], [{ user_id: 123 }]]) {
    const response = await handleMeRequest(
      request(),
      deps(new Response(JSON.stringify(data), { status: 200 })),
    );

    assert(response.status === 502, 'expected lookup failure');
    const body = await response.json();
    assert(body.error === 'profile_access_lookup_failed', 'expected stable error');
  }
});
