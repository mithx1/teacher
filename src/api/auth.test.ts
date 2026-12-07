import { beforeEach, describe, expect, it, vi } from 'vitest';

class MemoryStorage implements Storage {
  private values = new Map<string, string>();

  get length() {
    return this.values.size;
  }

  clear() {
    this.values.clear();
  }

  getItem(key: string) {
    return this.values.get(key) ?? null;
  }

  key(index: number) {
    return [...this.values.keys()][index] ?? null;
  }

  removeItem(key: string) {
    this.values.delete(key);
  }

  setItem(key: string, value: string) {
    this.values.set(key, value);
  }
}

beforeEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
  vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co');
  vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'public-key');
  vi.stubGlobal('sessionStorage', new MemoryStorage());
});

describe('production auth', () => {
  it('sends the app base URL as the signup confirmation redirect', async () => {
    vi.stubEnv('BASE_URL', './');
    vi.stubGlobal('window', { location: new URL('https://mithx1.github.io/teacher/#/production') });
    const fetchMock = vi.fn().mockResolvedValue(new Response('', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const { signUp } = await import('./auth');

    await signUp('Teacher', 'test@example.com', 'password');

    const requestUrl = new URL(fetchMock.mock.calls[0][0]);
    expect(requestUrl.pathname).toBe('/auth/v1/signup');
    expect(requestUrl.searchParams.get('redirect_to')).toBe('https://mithx1.github.io/teacher/');
  });

  it.each([
    ['#access_token=secret&refresh_token=secret&type=signup', 'success'],
    ['#error=access_denied&error_code=otp_expired', 'error'],
  ])('routes confirmation callbacks to sign-in without retaining credentials', async (hash, result) => {
    const replaceState = vi.fn();
    vi.stubGlobal('window', {
      location: new URL(`https://mithx1.github.io/teacher/${hash}`),
      history: { replaceState },
    });
    const { handleConfirmationRedirect } = await import('./auth');

    handleConfirmationRedirect();

    expect(replaceState).toHaveBeenCalledWith(
      null, '', `/teacher/#/production?confirmation=${result}`,
    );
  });

  it('leaves normal hash routes unchanged', async () => {
    const replaceState = vi.fn();
    vi.stubGlobal('window', {
      location: new URL('https://mithx1.github.io/teacher/#/production'),
      history: { replaceState },
    });
    const { handleConfirmationRedirect } = await import('./auth');

    handleConfirmationRedirect();

    expect(replaceState).not.toHaveBeenCalled();
  });

  it('rotates an expiring refresh token before the next request', async () => {
    const { refreshAuthSession } = await import('./auth');
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      access_token: 'new-access',
      refresh_token: 'new-refresh',
      expires_in: 3600,
    }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const session = {
      accessToken: 'old-access',
      refreshToken: 'old-refresh',
      expiresAt: Date.now() + 10,
    };

    await refreshAuthSession(session);

    expect(session.accessToken).toBe('new-access');
    expect(session.refreshToken).toBe('new-refresh');
    expect(fetchMock).toHaveBeenCalledWith(
      'https://example.supabase.co/auth/v1/token?grant_type=refresh_token',
      expect.objectContaining({
        body: JSON.stringify({ refresh_token: 'old-refresh' }),
      }),
    );
  });

  it('clears local sign-in state when remote sign-out fails', async () => {
    const { signOut } = await import('./auth');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 500 })));
    sessionStorage.setItem('gradebook-production-auth', '{"saved":true}');

    await expect(signOut({
      accessToken: 'access',
      refreshToken: 'refresh',
      expiresAt: Date.now() + 3600_000,
    })).rejects.toThrow('server could not complete sign-out');

    expect(sessionStorage.getItem('gradebook-production-auth')).toBeNull();
  });
});
