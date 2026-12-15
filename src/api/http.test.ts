import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchWithTimeout } from './http';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('fetchWithTimeout', () => {
  it('times out when headers arrive but the response body stalls', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn((_input: RequestInfo | URL, init: RequestInit) => {
      const body = new ReadableStream({
        start(controller) {
          init.signal?.addEventListener('abort', () => controller.error(new Error('aborted')));
        },
      });
      return Promise.resolve(new Response(body, { status: 200 }));
    }));

    const request = fetchWithTimeout('https://example.invalid');
    const assertion = expect(request).rejects.toThrow('connection took too long');
    await vi.advanceTimersByTimeAsync(15_000);
    await assertion;
  });
});
