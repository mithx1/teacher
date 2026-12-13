import { useEffect, useState, type FormEvent } from 'react';
import { Button } from 'react-aria-components';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { PageHeading, Status, usePageTitle } from '../components/common';
import {
  AUTH_SESSION_CHANGE_EVENT,
  loadAuthSession,
  productionConnectionConfigured,
  signIn,
  signOut,
  signUp,
  type AuthSession,
} from '../api/auth';
import {
  loadProductionProfile,
  loadProductionWorkspaces,
  type ProductionProfile,
  type ProductionWorkspace,
} from '../api/production';

export function ProductionPage() {
  usePageTitle('Sign in');
  const navigate = useNavigate();
  const [session, setSession] = useState<AuthSession | null>(loadAuthSession);
  const [profile, setProfile] = useState<ProductionProfile | null>(null);
  const [workspaces, setWorkspaces] = useState<ProductionWorkspace[]>([]);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [loadingSession, setLoadingSession] = useState(Boolean(session));

  useEffect(() => {
    const syncSession = () => {
      const next = loadAuthSession();
      setSession(next);
      if (!next) {
        setProfile(null);
        setWorkspaces([]);
        setStatus('');
      }
    };
    window.addEventListener(AUTH_SESSION_CHANGE_EVENT, syncSession);
    return () => window.removeEventListener(AUTH_SESSION_CHANGE_EVENT, syncSession);
  }, []);

  useEffect(() => {
    if (!session) return;
    setLoadingSession(true);
    void Promise.all([loadProductionProfile(session), loadProductionWorkspaces(session)])
      .then(([nextProfile, nextWorkspaces]) => {
        setProfile(nextProfile);
        setWorkspaces(nextWorkspaces);
      })
      .catch((caught: unknown) => {
        setError(errorMessage(caught));
      })
      .finally(() => setLoadingSession(false));
  }, [session]);

  if (!productionConnectionConfigured) {
    return (
      <>
        <PageHeading sub="The fake-data demo still works without these settings.">
          Production connection
        </PageHeading>
        <p className="warning">
          Add <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_PUBLISHABLE_KEY</code> to your
          local environment before using this page.
        </p>
      </>
    );
  }

  if (!session) {
    return (
      <SignInForm
        error={error}
        onSignIn={async (email, password) => {
          setError('');
          setSession(await signIn(email, password));
          navigate('/teacher', { replace: true });
        }}
        onSignUp={signUp}
      />
    );
  }

  return (
    <>
      <PageHeading sub="Signed in: open your own database-backed teacher workspace.">
        Teacher pilot
      </PageHeading>
      <div className="production-profile card">
        <div>
          <p><strong>{profile?.displayName ?? 'Loading profile…'}</strong></p>
          <p className="muted small-text">{profile?.email}</p>
        </div>
        <Button
          className="react-aria-Button"
          onPress={() => {
            void signOut(session)
              .catch((caught: unknown) => setError(errorMessage(caught)))
              .finally(() => {
                setSession(null);
                setProfile(null);
                setWorkspaces([]);
                setStatus('');
              });
          }}
        >
          Sign out
        </Button>
      </div>
      <Status message={status} />
      {error && <p className="error-text" role="alert">{error}</p>}
      {loadingSession ? (
        <p>Loading workspace…</p>
      ) : workspaces.length === 0 ? (
        <p className="warning">No teacher workspaces were returned for this account.</p>
      ) : (
        <section className="card">
          <h2>Your teacher workspace is ready</h2>
          <p>Create classes, add synthetic students, create assessments, and save scores.</p>
          <p className="warning">Do not enter real student information during this pilot.</p>
          <Link to="/teacher" className="react-aria-Button primary">
            Open my classes
          </Link>
        </section>
      )}
    </>
  );
}

function SignInForm({
  error,
  onSignIn,
  onSignUp,
}: {
  error: string;
  onSignIn: (email: string, password: string) => Promise<void>;
  onSignUp: (displayName: string, email: string, password: string) => Promise<void>;
}) {
  const [searchParams] = useSearchParams();
  const [register, setRegister] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState(
    searchParams.get('confirmation') === 'error'
      ? 'Email confirmation failed. The link may be invalid or expired.'
      : error,
  );
  const [message, setMessage] = useState(
    searchParams.get('confirmation') === 'success'
      ? 'Email confirmed. Sign in to continue.'
      : '',
  );

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setLocalError('');
    setMessage('');
    try {
      if (register) {
        await onSignUp(displayName, email, password);
        setMessage('Account created. Confirm the email, then sign in.');
        setRegister(false);
      } else {
        await onSignIn(email, password);
      }
      setPassword('');
    } catch (caught) {
      setLocalError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeading sub="Your classes, roster, assessments and grades.">
        Sign in to Gradebook
      </PageHeading>
      <form className="card production-form" onSubmit={submit}>
        {register && (
          <label className="field">
            Name
            <input
              value={displayName}
              onChange={(event) => setDisplayName(event.target.value)}
              required
              maxLength={100}
              autoComplete="name"
            />
          </label>
        )}
        <label className="field">
          Email
          <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required maxLength={320} autoComplete="username" />
        </label>
        <label className="field">
          Password
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
            minLength={6}
            maxLength={128}
            autoComplete={register ? 'new-password' : 'current-password'}
          />
        </label>
        {localError && <p className="error-text" role="alert">{localError}</p>}
        {message && <p className="status">{message}</p>}
        <Button className="react-aria-Button primary" type="submit" isDisabled={busy}>
          {busy ? 'Working…' : register ? 'Create account' : 'Sign in'}
        </Button>
        <Button
          className="react-aria-Button"
          type="button"
          onPress={() => {
            setRegister((value) => !value);
            setLocalError('');
            setMessage('');
          }}
        >
          {register ? 'I already have an account' : 'Create a test account'}
        </Button>
      </form>
      <p className="muted small-text">
        Just looking around? <Link to="/teacher">Explore the fake-data demo</Link>.
      </p>
    </>
  );
}

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : 'Something went wrong.';
