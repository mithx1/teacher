import { handleStudentDataRequest, type StudentDataDependencies } from './index.ts';

const assert = (condition: boolean, message: string) => {
  if (!condition) throw new Error(message);
};

const request = () => new Request('https://functions.example/student-data', {
  method: 'GET',
  headers: { authorization: 'Bearer test-token', origin: 'https://mithx1.github.io' },
});

const deps = (rpcResponse: Response): StudentDataDependencies => ({
  resolveAppUser: async () => ({
    id: '40000000-0000-4000-8000-000000000401',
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
});

Deno.test('returns released student workspace data', async () => {
  const response = await handleStudentDataRequest(
    request(),
    deps(new Response(JSON.stringify({
      student: { id: '40000000-0000-4000-8000-000000000401' },
      classes: [],
    }), { status: 200 })),
  );

  assert(response.status === 200, 'expected success');
  const body = await response.json();
  assert(body.classes.length === 0, 'expected bounded student workspace');
});

Deno.test('returns 403 when the linked student has no enrollment', async () => {
  const response = await handleStudentDataRequest(
    request(),
    deps(new Response('student_enrollment_not_found', { status: 400 })),
  );

  assert(response.status === 403, 'expected forbidden');
  const body = await response.json();
  assert(body.error === 'student_access_not_found', 'expected stable error');
});
