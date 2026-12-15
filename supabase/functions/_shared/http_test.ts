import { readJsonBody } from './http.ts';

const assert = (condition: boolean, message: string) => {
  if (!condition) throw new Error(message);
};

Deno.test('reads valid JSON within the request limit', async () => {
  const result = await readJsonBody(new Request('https://example.invalid', {
    method: 'POST',
    body: '{"ok":true}',
  }), 32);

  assert(result.ok && (result.value as { ok: boolean }).ok, 'expected parsed JSON');
});

Deno.test('rejects oversized JSON before parsing', async () => {
  const result = await readJsonBody(new Request('https://example.invalid', {
    method: 'POST',
    headers: { 'content-length': '33' },
    body: '{"value":"too long"}',
  }), 16);

  assert(!result.ok && result.error === 'payload_too_large', 'expected size rejection');
});
