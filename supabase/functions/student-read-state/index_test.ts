import { handleStudentReadStateRequest, type StudentReadStateDependencies } from './index.ts';
import { readJsonBody } from '../_shared/http.ts';

const assert = (condition: boolean, message: string) => {
  if (!condition) throw new Error(message);
};

const assessmentId = '40000000-0000-4000-8000-000000000401';

const request = (body: unknown) => new Request(
  'https://functions.example/student-read-state',
  {
    method: 'POST',
    headers: {
      authorization: 'Bearer test-token',
      'content-type': 'application/json',
      origin: 'https://mithx1.github.io',
    },
    body: JSON.stringify(body),
  },
);

const deps = (rpcResponse: Response): StudentReadStateDependencies => ({
  resolveAppUser: async () => ({
    id: '40000000-0000-4000-8000-000000000402',
    displayName: 'Ana Reyes',
    email: 'existing-student@example.invalid',
  }),
  serviceRequest: () => ({
    supabaseUrl: 'https://project.example',
    headers: {
      apikey: 'service-key',
      authorization: 'Bearer service-key',
      'content-type': 'application/json',
    },
  }),
  fetch: async () => rpcResponse,
  responseContext: () => ({
    origin: 'https://mithx1.github.io',
    headers: { 'access-control-allow-origin': 'https://mithx1.github.io' },
    forbiddenOrigin: false,
  }),
  readJsonBody,
});
Deno.test('marks valid released assessment IDs seen', async () => {
  let rpcBody: Record<string, unknown> | undefined;
  const response = await handleStudentReadStateRequest(
    request({ assessmentIds: [assessmentId] }),
    {
      ...deps(new Response(JSON.stringify([
        { assessmentId, seenAt: '2026-12-30T00:00:00Z' },
      ]), { status: 200 })),
      fetch: async (_input, init) => {
        rpcBody = JSON.parse(String(init?.body));
        return new Response(JSON.stringify([
          { assessmentId, seenAt: '2026-12-30T00:00:00Z' },
        ]), { status: 200 });
      },
    },
  );

  assert(response.status === 200, 'expected success');
  assert(rpcBody?.actor_user_id === '40000000-0000-4000-8000-000000000402', 'expected resolved student');
  assert(JSON.stringify(rpcBody?.assessment_ids) === JSON.stringify([assessmentId]), 'expected assessment IDs');
});

Deno.test('rejects malformed assessment IDs', async () => {
  const response = await handleStudentReadStateRequest(
    request({ assessmentIds: ['not-a-uuid'] }),
    deps(new Response('[]', { status: 200 })),
  );

  assert(response.status === 400, 'expected invalid input');
  const body = await response.json();
  assert(body.error === 'invalid_read_state_input', 'expected stable error');
});

Deno.test('rejects an assessment that is not visible to the student', async () => {
  const response = await handleStudentReadStateRequest(
    request({ assessmentIds: [assessmentId] }),
    deps(new Response('assessment_not_visible', { status: 400 })),
  );

  assert(response.status === 403, 'expected forbidden');
  const body = await response.json();
  assert(body.error === 'assessment_not_visible', 'expected stable error');
});
