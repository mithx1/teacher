import { fetchWithTimeout, json, requiredEnv } from './http.ts';

export interface AuthenticatedAppUser {
  id: string;
  displayName: string;
  email: string;
}

export async function resolveAppUser(
  request: Request,
  headers: Record<string, string>,
): Promise<AuthenticatedAppUser | Response> {
  const authorization = request.headers.get('authorization');
  if (!authorization?.startsWith('Bearer ')) {
    return json({ error: 'authentication_required' }, { status: 401, headers });
  }

  const supabaseUrl = requiredEnv('SUPABASE_URL').replace(/\/$/, '');
  const serviceRoleKey = requiredEnv('SUPABASE_SERVICE_ROLE_KEY');
  const authUserResponse = await fetchWithTimeout(`${supabaseUrl}/auth/v1/user`, {
    headers: { apikey: serviceRoleKey, authorization },
  });
  if (!authUserResponse.ok) return json({ error: 'invalid_session' }, { status: 401, headers });

  const authUser = await authUserResponse.json() as {
    id?: string;
    email?: string;
    email_confirmed_at?: string | null;
    user_metadata?: { full_name?: string };
  };
  if (!authUser.id) return json({ error: 'invalid_session' }, { status: 401, headers });

  const profileUrl = new URL(`${supabaseUrl}/rest/v1/app_users`);
  profileUrl.searchParams.set('select', 'id,display_name,email');
  profileUrl.searchParams.set('auth_issuer', `eq.${supabaseUrl}/auth/v1`);
  profileUrl.searchParams.set('auth_subject', `eq.${authUser.id}`);
  profileUrl.searchParams.set('limit', '1');
  const profileResponse = await fetchWithTimeout(profileUrl, {
    headers: {
      apikey: serviceRoleKey,
      authorization: `Bearer ${serviceRoleKey}`,
      accept: 'application/json',
    },
  });
  if (!profileResponse.ok) {
    console.error('Failed to load application user', profileResponse.status);
    return json({ error: 'profile_lookup_failed' }, { status: 502, headers });
  }

  let profiles = await profileResponse.json() as Array<{
    id: string;
    display_name: string;
    email: string;
  }>;
  if (profiles.length === 0) {
    if (!authUser.email || !authUser.email_confirmed_at) {
      return json({ error: 'email_confirmation_required' }, { status: 403, headers });
    }
    const provisionResponse = await fetchWithTimeout(
      `${supabaseUrl}/rest/v1/rpc/provision_confirmed_user`,
      {
        method: 'POST',
        headers: {
          apikey: serviceRoleKey,
          authorization: `Bearer ${serviceRoleKey}`,
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify({
          auth_issuer_value: `${supabaseUrl}/auth/v1`,
          auth_subject_value: authUser.id,
          email_value: authUser.email,
          display_name_value: authUser.user_metadata?.full_name ?? authUser.email,
        }),
      },
    );
    if (!provisionResponse.ok) {
      const detail = await provisionResponse.text();
      if (detail.includes('account_invite_required')) {
        return json({ error: 'account_invite_required' }, { status: 403, headers });
      }
      console.error('Failed to provision application user', provisionResponse.status, detail);
      return json({ error: 'profile_provisioning_failed' }, { status: 502, headers });
    }
    const provisioned = await provisionResponse.json() as {
      id?: string;
      displayName?: string;
      email?: string;
    };
    if (provisioned.id && provisioned.displayName && provisioned.email) {
      profiles = [{
        id: provisioned.id,
        display_name: provisioned.displayName,
        email: provisioned.email,
      }];
    }
  }
  if (profiles.length !== 1) {
    return json({ error: 'application_profile_not_found' }, { status: 403, headers });
  }

  return {
    id: profiles[0].id,
    displayName: profiles[0].display_name,
    email: profiles[0].email,
  };
}

export const serviceRequest = () => {
  const supabaseUrl = requiredEnv('SUPABASE_URL').replace(/\/$/, '');
  const serviceRoleKey = requiredEnv('SUPABASE_SERVICE_ROLE_KEY');
  return {
    supabaseUrl,
    headers: {
      apikey: serviceRoleKey,
      authorization: `Bearer ${serviceRoleKey}`,
      'content-type': 'application/json',
    },
  };
};
