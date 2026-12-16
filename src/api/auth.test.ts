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

  it('signs in immediately when signup returns a session', async () => {
    vi.stubEnv('BASE_URL', './');
    vi.stubGlobal('window', {
      location: new URL('https://mithx1.github.io/teacher/#/production'),
      dispatchEvent: vi.fn(),
    });
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response(JSON.stringify({
      access_token: 'access', refresh_token: 'refresh', expires_in: 3600,
    }), { status: 200 })));
    const { signUp, loadAuthSession, resendConfirmation } = await import('./auth');

    const session = await signUp('Teacher', 'test@example.com', 'password');

    expect(session?.accessToken).toBe('access');
    expect(loadAuthSession()?.refreshToken).toBe('refresh');
    // No confirmation email was sent, so no resend cooldown applies.
    await expect(resendConfirmation('test@example.com')).resolves.toBeUndefined();
  });

  it('resends signup confirmation to the entered email', async () => {
    vi.stubEnv('BASE_URL', './');
    vi.stubGlobal('window', { location: new URL('https://mithx1.github.io/teacher/#/production') });
    const fetchMock = vi.fn().mockResolvedValue(new Response('', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const { resendConfirmation } = await import('./auth');

    await resendConfirmation('test@example.com');

    expect(fetchMock).toHaveBeenCalledWith(
      'https://example.supabase.co/auth/v1/resend',
      expect.objectContaining({
        body: JSON.stringify({
          type: 'signup',
          email: 'test@example.com',
          options: { email_redirect_to: 'https://mithx1.github.io/teacher/' },
        }),
      }),
    );
  });

  it('sends password recovery to the app base URL', async () => {
    vi.stubEnv('BASE_URL', './');
    vi.stubGlobal('window', { location: new URL('https://mithx1.github.io/teacher/#/production') });
    const fetchMock = vi.fn().mockResolvedValue(new Response('', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const { requestPasswordRecovery } = await import('./auth');

    await requestPasswordRecovery('test@example.com');

    const requestUrl = new URL(fetchMock.mock.calls[0][0]);
    expect(requestUrl.pathname).toBe('/auth/v1/recover');
    expect(requestUrl.searchParams.get('redirect_to')).toBe('https://mithx1.github.io/teacher/');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ email: 'test@example.com' });
  });

  it('limits repeated email actions in one browser session', async () => {
    vi.stubEnv('BASE_URL', './');
    vi.stubGlobal('window', { location: new URL('https://mithx1.github.io/teacher/#/production') });
    const fetchMock = vi.fn().mockResolvedValue(new Response('', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const { requestPasswordRecovery } = await import('./auth');

    await requestPasswordRecovery('test@example.com');
    await expect(requestPasswordRecovery('test@example.com')).rejects.toThrow('before sending another email');

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('counts signup towards the confirmation resend cooldown', async () => {
    vi.useFakeTimers();
    try {
      vi.stubEnv('BASE_URL', './');
      vi.stubGlobal('window', { location: new URL('https://mithx1.github.io/teacher/#/production') });
      const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(new Response('', { status: 200 })));
      vi.stubGlobal('fetch', fetchMock);
      const { signUp, resendConfirmation } = await import('./auth');

      await signUp('Teacher', 'test@example.com', 'password');
      await expect(resendConfirmation('TEST@example.com')).rejects.toThrow('before sending another email');
      expect(fetchMock).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(60_000);
      await resendConfirmation('test@example.com');
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('stores recovery tokens in session storage and removes them from the URL', async () => {
    const replaceState = vi.fn();
    vi.stubGlobal('window', {
      location: new URL('https://mithx1.github.io/teacher/#access_token=recovery-token&expires_in=3600&type=recovery'),
      history: { replaceState },
    });
    const { handleConfirmationRedirect, hasPasswordRecoverySession } = await import('./auth');

    handleConfirmationRedirect();

    expect(hasPasswordRecoverySession()).toBe(true);
    expect(replaceState).toHaveBeenCalledWith(
      null, '', '/teacher/#/reset-password',
    );
    expect(sessionStorage.getItem('gradebook-password-recovery')).not.toContain('refresh_token');
  });

  it('updates the password using the recovery token, then clears it', async () => {
    sessionStorage.setItem('gradebook-password-recovery', JSON.stringify({
      accessToken: 'recovery-token',
      expiresAt: Date.now() + 60_000,
    }));
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const { updatePassword, hasPasswordRecoverySession } = await import('./auth');

    await updatePassword('new-password');

    expect(fetchMock).toHaveBeenCalledWith(
      'https://example.supabase.co/auth/v1/user',
      expect.objectContaining({
        method: 'PUT',
        headers: expect.objectContaining({ authorization: 'Bearer recovery-token' }),
        body: JSON.stringify({ password: 'new-password' }),
      }),
    );
    expect(hasPasswordRecoverySession()).toBe(false);
  });

  it('rejects an expired recovery token', async () => {
    sessionStorage.setItem('gradebook-password-recovery', JSON.stringify({
      accessToken: 'expired-token',
      expiresAt: Date.now() - 1,
    }));
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const { updatePassword, hasPasswordRecoverySession } = await import('./auth');

    await expect(updatePassword('new-password')).rejects.toThrow('Reset link is invalid or expired');

    expect(hasPasswordRecoverySession()).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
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

  it('shares one refresh across concurrent requests', async () => {
    const { refreshAuthSession } = await import('./auth');
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      access_token: 'new-access',
      refresh_token: 'new-refresh',
      expires_in: 3600,
    }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const sessions = [
      {
        accessToken: 'old-access-a',
        refreshToken: 'old-refresh-a',
        expiresAt: Date.now() + 10,
      },
      {
        accessToken: 'old-access-b',
        refreshToken: 'old-refresh-a',
        expiresAt: Date.now() + 10,
      },
    ];

    await Promise.all(sessions.map((session) => refreshAuthSession(session)));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sessions.map((session) => session.accessToken)).toEqual(['new-access', 'new-access']);
    expect(sessions.map((session) => session.refreshToken)).toEqual(['new-refresh', 'new-refresh']);
  });

  it('notifies the UI when token refresh ends the session', async () => {
    const dispatchEvent = vi.fn();
    vi.stubGlobal('window', { dispatchEvent });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 401 })));
    sessionStorage.setItem('gradebook-production-auth', '{"saved":true}');
    const { refreshAuthSession } = await import('./auth');

    await expect(refreshAuthSession({
      accessToken: 'access',
      refreshToken: 'refresh',
      expiresAt: Date.now() + 10,
    })).rejects.toThrow('session expired');

    expect(sessionStorage.getItem('gradebook-production-auth')).toBeNull();
    expect(dispatchEvent).toHaveBeenCalledTimes(1);
  });

  it('keeps sign-in state during a temporary refresh network failure', async () => {
    const { refreshAuthSession } = await import('./auth');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Offline')));
    sessionStorage.setItem('gradebook-production-auth', '{"saved":true}');

    await expect(refreshAuthSession({
      accessToken: 'access',
      refreshToken: 'refresh',
      expiresAt: Date.now() + 10,
    })).rejects.toThrow('Offline');

    expect(sessionStorage.getItem('gradebook-production-auth')).toBe('{"saved":true}');
  });

  it.each([429, 500, 503])(
    'keeps sign-in state when refresh returns %s',
    async (status) => {
      const { refreshAuthSession } = await import('./auth');
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status })));
      sessionStorage.setItem('gradebook-production-auth', '{"saved":true}');

      await expect(refreshAuthSession({
        accessToken: 'access',
        refreshToken: 'refresh',
        expiresAt: Date.now() + 10,
      })).rejects.toThrow(`unavailable (${status})`);

      expect(sessionStorage.getItem('gradebook-production-auth')).toBe('{"saved":true}');
    },
  );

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
