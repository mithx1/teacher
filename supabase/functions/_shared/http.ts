export const allowedOrigins = new Set([
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'https://mithx1.github.io',
]);

export const json = (body: unknown, init: ResponseInit = {}): Response => {
  const headers = new Headers(init.headers);
  headers.set('content-type', 'application/json');
  return new Response(JSON.stringify(body), { ...init, headers });
};

export const responseContext = (request: Request) => {
  const suppliedOrigin = request.headers.get('origin');
  const origin = suppliedOrigin && allowedOrigins.has(suppliedOrigin) ? suppliedOrigin : null;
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
