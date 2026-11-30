export interface AuthSession {
  accessToken: string;
  expiresAt: number;
}

const SESSION_KEY = 'gradebook-production-auth';
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.replace(/\/$/, '');
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

const requireConfiguration = () => {
  if (!supabaseUrl || !publishableKey) {
    throw new Error('Production connection is not configured.');
  }
  return { supabaseUrl, publishableKey };
};

export function loadAuthSession(): AuthSession | null {
  const raw = sessionStorage.getItem(SESSION_KEY);
  if (!raw) return null;
  try {
    const session = JSON.parse(raw) as Partial<AuthSession>;
    if (
      typeof session.accessToken !== 'string' ||
      typeof session.expiresAt !== 'number' ||
      session.expiresAt <= Date.now()
    ) {
      sessionStorage.removeItem(SESSION_KEY);
      return null;
    }
    return { accessToken: session.accessToken, expiresAt: session.expiresAt };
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
    expires_in?: number;
  };
  if (!result.access_token || typeof result.expires_in !== 'number') {
    throw new Error('The authentication service returned an invalid response.');
  }
  const session = {
    accessToken: result.access_token,
    expiresAt: Date.now() + result.expires_in * 1000,
  };
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
  return session;
}

export async function signOut(session: AuthSession): Promise<void> {
  const config = requireConfiguration();
  const response = await fetch(`${config.supabaseUrl}/auth/v1/logout`, {
    method: 'POST',
    headers: {
      apikey: config.publishableKey,
      authorization: `Bearer ${session.accessToken}`,
    },
  });
  sessionStorage.removeItem(SESSION_KEY);
  if (!response.ok) throw new Error('The server could not complete sign-out.');
}

export const productionConnectionConfigured = Boolean(supabaseUrl && publishableKey);
