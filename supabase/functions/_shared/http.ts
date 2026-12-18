export const allowedOrigins = new Set([
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'https://mithx1.github.io',
]);

export const parseAllowedOrigins = (configured: string | undefined): Set<string> => {
  if (!configured?.trim()) return new Set(allowedOrigins);
  const origins = configured.split(',')
    .map((origin) => origin.trim())
    .filter((origin) =>
      origin.startsWith('https://') ||
      origin.startsWith('http://localhost') ||
      origin.startsWith('http://127.0.0.1'));
  return origins.length > 0 ? new Set(origins) : new Set(allowedOrigins);
};

export const getAllowedOrigins = (): Set<string> => {
  return parseAllowedOrigins(Deno.env.get('ALLOWED_APP_ORIGINS'));
};

export const fetchWithTimeout = (
  input: RequestInfo | URL,
  init: RequestInit = {},
): Promise<Response> =>
  fetch(input, { ...init, signal: AbortSignal.timeout(10_000) });

export const json = (body: unknown, init: ResponseInit = {}): Response => {
  const headers = new Headers(init.headers);
  headers.set('content-type', 'application/json');
  return new Response(JSON.stringify(body), { ...init, headers });
};

export const responseContext = (request: Request) => {
  const suppliedOrigin = request.headers.get('origin');
  const origin = suppliedOrigin && getAllowedOrigins().has(suppliedOrigin) ? suppliedOrigin : null;
  const headers: Record<string, string> = {
    ...(origin ? { 'access-control-allow-origin': origin } : {}),
    'access-control-allow-headers': 'authorization, content-type',
    'access-control-allow-methods': 'GET, POST, PUT, OPTIONS',
    vary: 'Origin',
  };
  return {
    origin,
    headers,
    forbiddenOrigin: Boolean(suppliedOrigin && !origin),
  };
};

export const requiredEnv = (name: string): string => {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
};

export async function readJsonBody(
  request: Request,
  maxBytes: number,
): Promise<
  { ok: true; value: unknown } |
  { ok: false; error: 'invalid_json' | 'payload_too_large'; status: 400 | 413 }
> {
  const contentLength = Number(request.headers.get('content-length'));
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    return { ok: false, error: 'payload_too_large', status: 413 };
  }
  if (!request.body) return { ok: false, error: 'invalid_json', status: 400 };

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        await reader.cancel();
        return { ok: false, error: 'payload_too_large', status: 413 };
      }
      chunks.push(value);
    }
    const combined = new Uint8Array(bytes);
    let offset = 0;
    for (const chunk of chunks) {
      combined.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return { ok: true, value: JSON.parse(new TextDecoder().decode(combined)) };
  } catch {
    return { ok: false, error: 'invalid_json', status: 400 };
  }
}
