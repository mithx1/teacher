import { handlePilotStudentsRequest, type PilotStudentDependencies } from './index.ts';

const assert = (condition: boolean, message: string) => {
  if (!condition) throw new Error(message);
};
const id = '60000000-0000-4000-8000-000000000001';
const actor = '60000000-0000-4000-8000-000000000099';

async function run(body: unknown, upstream: () => Response = () => new Response('{}')) {
  const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
  const deps: PilotStudentDependencies = {
    resolveAppUser: async () => ({ id: actor, displayName: 'User', email: 'user@example.invalid' }),
    serviceRequest: () => ({
      supabaseUrl: 'https://project.example',
      headers: { apikey: 'key', authorization: 'Bearer key', 'content-type': 'application/json' },
    }),
    fetch: async (url, init) => {
      calls.push({ url: String(url), body: JSON.parse(String(init?.body)) });
      return upstream();
    },
    responseContext: () => ({ origin: null, headers: {}, forbiddenOrigin: false }),
  };
  const request = new Request('https://functions.example/pilot-students', {
    method: 'POST', body: JSON.stringify(body),
  });
  return { response: await handlePilotStudentsRequest(request, deps), calls };
}

Deno.test('uses the authenticated actor and forwards class-scoped profile requests', async () => {
  const { response, calls } = await run({ action: 'profile', studentId: id, classId: id, actor_id: id });
  assert(response.status === 200, 'expected success');
  assert(calls[0].url.endsWith('/rpc/pilot_get_student_profile'), 'expected profile operation');
  assert(calls[0].body.actor_id === actor, 'expected authenticated actor');
  assert(calls[0].body.class_id_value === id, 'expected class scope');
  assert(response.headers.get('cache-control') === 'no-store', 'expected private response');
});

Deno.test('rejects invalid medical and roster requests before database access', async () => {
  for (const body of [
    { action: 'medicalSave', studentId: id, record: { id: 'bad', kind: 'condition', description: 'x' } },
    { action: 'medicalSave', studentId: id, record: { documentId: 'bad', kind: 'condition', description: 'x' } },
    { action: 'medicalSave', studentId: id, record: { kind: 'other', description: 'x' } },
    { action: 'medicalDownload', studentId: id, recordId: 'bad' },
    { action: 'import', classId: id, students: [{ firstName: 1 }] },
    { action: 'updateProfile', studentId: id, profile: { firstName: {} } },
  ]) {
    const { response, calls } = await run(body);
    assert(response.status === 400 && calls.length === 0, 'expected invalid request rejection');
  }
});

Deno.test('forwards a document-specific authorized operation', async () => {
  const { response, calls } = await run({ action: 'medicalDeleteDocument', studentId: id, recordId: id, documentId: id });
  assert(response.status === 200, 'expected success');
  assert(calls[0].url.endsWith('/rpc/pilot_medical_delete_document'), 'expected document removal');
  assert(calls[0].body.actor_id === actor && calls[0].body.document_id === id, 'expected actor and document scope');
});

Deno.test('handles void enrollment and hides database error details', async () => {
  const enrollment = await run({ action: 'enroll', studentId: id, classId: id }, () => new Response(null, { status: 204 }));
  assert(enrollment.response.status === 200, 'expected void enrollment success');
  const logged: unknown[] = [];
  const previous = console.error;
  console.error = (...values: unknown[]) => logged.push(...values);
  try {
    const failure = await run({ action: 'medicalList', studentId: id }, () =>
      new Response(JSON.stringify({ code: '23514', details: 'SECRET-MEDICAL-DATA' }), { status: 400 }));
    assert(failure.response.status === 502, 'expected gateway error');
    assert(!(await failure.response.text()).includes('SECRET'), 'expected no sensitive response');
    assert(!JSON.stringify(logged).includes('SECRET'), 'expected no sensitive logs');
  } finally {
    console.error = previous;
  }
});
