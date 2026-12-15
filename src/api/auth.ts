export interface AuthSession {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
}

const SESSION_KEY = 'gradebook-production-auth';
export const AUTH_SESSION_CHANGE_EVENT = 'gradebook-production-auth-change';
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.replace(/\/$/, '');
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

const requireConfiguration = () => {
  if (!supabaseUrl || !publishableKey) {
    throw new Error('Production connection is not configured.');
  }
  return { supabaseUrl, publishableKey };
};

const notifySessionChanged = () => {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(AUTH_SESSION_CHANGE_EVENT));
  }
};

const clearStoredSession = () => {
  sessionStorage.removeItem(SESSION_KEY);
  notifySessionChanged();
};

let refreshInFlight: { refreshToken: string; promise: Promise<AuthSession> } | null = null;

export function loadAuthSession(): AuthSession | null {
  if (typeof sessionStorage === 'undefined') return null;
  const raw = sessionStorage.getItem(SESSION_KEY);
  if (!raw) return null;
  try {
    const session = JSON.parse(raw) as Partial<AuthSession>;
    if (
      typeof session.accessToken !== 'string' ||
      typeof session.refreshToken !== 'string' ||
      typeof session.expiresAt !== 'number' ||
      !session.refreshToken
    ) {
      sessionStorage.removeItem(SESSION_KEY);
      return null;
    }
    return {
      accessToken: session.accessToken,
      refreshToken: session.refreshToken,
      expiresAt: session.expiresAt,
    };
  } catch {
    sessionStorage.removeItem(SESSION_KEY);
    return null;
  }
}

export async function signIn(email: string, password: string): Promise<AuthSession> {
  const config = requireConfiguration();
  const response = await fetch(`${config.supabaseUrl}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: {
      apikey: config.publishableKey,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ email, password }),
  });
  if (!response.ok) throw new Error('Sign-in failed. Check your email and password.');

  const result = await response.json() as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
  };
  if (
    !result.access_token ||
    !result.refresh_token ||
    typeof result.expires_in !== 'number'
  ) {
    throw new Error('The authentication service returned an invalid response.');
  }
  const session = {
    accessToken: result.access_token,
    refreshToken: result.refresh_token,
    expiresAt: Date.now() + result.expires_in * 1000,
  };
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
  notifySessionChanged();
  return session;
}

export async function signUp(
  displayName: string,
  email: string,
  password: string,
): Promise<void> {
  if (displayName.trim().length === 0 || displayName.length > 100) {
    throw new Error('Enter a name of at most 100 characters.');
  }
  if (email.length > 320 || password.length > 128) {
    throw new Error('Email or password is too long.');
  }
  const config = requireConfiguration();
  const redirectTo = new URL(import.meta.env.BASE_URL, window.location.href).href;
  const params = new URLSearchParams({ redirect_to: redirectTo });
  const response = await fetch(`${config.supabaseUrl}/auth/v1/signup?${params}`, {
    method: 'POST',
    headers: {
      apikey: config.publishableKey,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      email,
      password,
      data: { full_name: displayName },
    }),
  });
  if (!response.ok) throw new Error('Sign-up failed. Use a different email or check the password.');
}

export async function resendConfirmation(email: string): Promise<void> {
  const config = requireConfiguration();
  const redirectTo = new URL(import.meta.env.BASE_URL, window.location.href).href;
  const response = await fetch(`${config.supabaseUrl}/auth/v1/resend`, {
    method: 'POST',
    headers: {
      apikey: config.publishableKey,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      type: 'signup',
      email,
      options: { email_redirect_to: redirectTo },
    }),
  });
  if (!response.ok) {
    throw new Error('Confirmation email could not be sent. Try again in a moment.');
  }
}

export function handleConfirmationRedirect(): void {
  const params = new URLSearchParams(window.location.hash.slice(1));
  const success = params.get('type') === 'signup' && params.has('access_token');
  const error = params.has('error') && params.has('error_code');
  if (!success && !error) return;
  const result = success && !error ? 'success' : 'error';
  window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#/production?confirmation=${result}`);
}

export async function refreshAuthSession(session: AuthSession): Promise<AuthSession> {
  if (session.expiresAt - Date.now() > 60_000) return session;
  const inFlight =
    refreshInFlight?.refreshToken === session.refreshToken
      ? refreshInFlight.promise
      : refreshRemoteSession(session);
  refreshInFlight ??= { refreshToken: session.refreshToken, promise: inFlight };
  if (refreshInFlight.refreshToken !== session.refreshToken) {
    refreshInFlight = { refreshToken: session.refreshToken, promise: inFlight };
  }
  try {
    const refreshed = await inFlight;
    session.accessToken = refreshed.accessToken;
    session.refreshToken = refreshed.refreshToken;
    session.expiresAt = refreshed.expiresAt;
    return session;
  } finally {
    if (refreshInFlight?.promise === inFlight) refreshInFlight = null;
  }
}

async function refreshRemoteSession(session: AuthSession): Promise<AuthSession> {
  const config = requireConfiguration();
  const response = await fetch(`${config.supabaseUrl}/auth/v1/token?grant_type=refresh_token`, {
    method: 'POST',
    headers: {
      apikey: config.publishableKey,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ refresh_token: session.refreshToken }),
  });
  if (!response.ok) {
    if (response.status === 400 || response.status === 401 || response.status === 403) {
      clearStoredSession();
      throw new Error('Your session expired. Sign in again.');
    }
    throw new Error(`The authentication service is unavailable (${response.status}). Try again.`);
  }
  try {
    const result = await response.json() as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
    };
    if (
      !result.access_token ||
      !result.refresh_token ||
      typeof result.expires_in !== 'number'
    ) {
      throw new Error('The authentication service returned an invalid response.');
    }
    const refreshed = {
      accessToken: result.access_token,
      refreshToken: result.refresh_token,
      expiresAt: Date.now() + result.expires_in * 1000,
    };
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(refreshed));
    return refreshed;
  } catch (error) {
    clearStoredSession();
    throw error;
  }
}

export async function signOut(session: AuthSession): Promise<void> {
  const config = requireConfiguration();
  try {
    await refreshAuthSession(session);
    const response = await fetch(`${config.supabaseUrl}/auth/v1/logout`, {
      method: 'POST',
      headers: {
        apikey: config.publishableKey,
        authorization: `Bearer ${session.accessToken}`,
      },
    });
    if (!response.ok) throw new Error('The server could not complete sign-out.');
  } finally {
    sessionStorage.removeItem(SESSION_KEY);
    notifySessionChanged();
  }
}

export const productionConnectionConfigured = Boolean(supabaseUrl && publishableKey);
