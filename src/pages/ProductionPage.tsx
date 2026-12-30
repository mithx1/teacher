import { useEffect, useState, type FormEvent } from 'react';
import { Button } from 'react-aria-components';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { PageHeading, Status, usePageTitle } from '../components/common';
import {
  AUTH_SESSION_CHANGE_EVENT,
  loadAuthSession,
  requestPasswordRecovery,
  productionConnectionConfigured,
  resendConfirmation,
  signIn,
  signOut,
  signUp,
  type AuthSession,
} from '../api/auth';
import {
  loadProductionProfile,
  type ProductionProfile,
} from '../api/production';
import { useStore } from '../data/store';
import { errorMessage } from '../api/http';

export function ProductionPage() {
  usePageTitle('Sign in');
  const navigate = useNavigate();
  const { databaseStatus, databaseError, databaseWorkspaces } = useStore();
  const [session, setSession] = useState<AuthSession | null>(loadAuthSession);
  const [profile, setProfile] = useState<ProductionProfile | null>(null);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [loadingSession, setLoadingSession] = useState(Boolean(session));

  useEffect(() => {
    const syncSession = () => {
      const next = loadAuthSession();
      setSession(next);
      if (!next) {
        setProfile(null);
        setStatus('');
      }
    };
    window.addEventListener(AUTH_SESSION_CHANGE_EVENT, syncSession);
    return () => window.removeEventListener(AUTH_SESSION_CHANGE_EVENT, syncSession);
  }, []);

  useEffect(() => {
    if (!session) return;
    setLoadingSession(true);
    void loadProductionProfile(session)
      .then(setProfile)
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
        onRecover={requestPasswordRecovery}
        onSignIn={async (email, password) => {
          setError('');
          const nextSession = await signIn(email, password);
          setSession(nextSession);
          const nextProfile = await loadProductionProfile(nextSession);
          navigate(nextProfile.isStudent ? '/student' : '/teacher', { replace: true });
        }}
        onSignUp={async (displayName, email, password) => {
          setError('');
          const created = await signUp(displayName, email, password);
          if (!created) return false;
          setSession(created);
          const nextProfile = await loadProductionProfile(created);
          navigate(nextProfile.isStudent ? '/student' : '/teacher', { replace: true });
          return true;
        }}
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
                setStatus('');
              });
          }}
        >
          Sign out
        </Button>
      </div>
      <Status message={status} />
      {error && <p className="error-text" role="alert">{error}</p>}
      {profile?.isStudent ? (
        <section className="card">
          <h2>Student grade view is ready</h2>
          <p>See your released grades, feedback and running quarter totals.</p>
          <Link to="/student" className="react-aria-Button primary">
            Open my grades
          </Link>
        </section>
      ) : loadingSession || databaseStatus === 'loading' ? (
        <p>Loading workspace…</p>
      ) : databaseError ? (
        <p className="error-text" role="alert">{databaseError}</p>
      ) : databaseStatus === 'admin' ? (
        <section className="card">
          <h2>School admin access is ready</h2>
          <p>Review and amend scheduled attendance for the synthetic-data pilot school.</p>
          <Link to="/admin/attendance" className="react-aria-Button primary">
            Open school admin attendance
          </Link>
        </section>
      ) : databaseStatus === 'principal' ? (
        <section className="card">
          <h2>Principal access is ready</h2>
          <p>Review behavior referrals for the synthetic-data pilot school.</p>
          <Link to="/principal" className="react-aria-Button primary">
            Open behavior referrals
          </Link>
        </section>
      ) : databaseWorkspaces.length === 0 ? (
        <p className="warning">No teacher workspaces were returned for this account.</p>
      ) : (
        <section className="card">
          <h2>Your teacher workspace is ready</h2>
          <p>Create classes, add synthetic students, create assignments, and save scores.</p>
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
  onRecover,
  onSignIn,
  onSignUp,
}: {
  error: string;
  onRecover: (email: string) => Promise<void>;
  onSignIn: (email: string, password: string) => Promise<void>;
  /** Resolves true when the account was signed in immediately (no confirmation email). */
  onSignUp: (displayName: string, email: string, password: string) => Promise<boolean>;
}) {
  const [searchParams] = useSearchParams();
  const [register, setRegister] = useState(false);
  const [recover, setRecover] = useState(false);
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
  const [awaitingConfirmation, setAwaitingConfirmation] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setLocalError('');
    setMessage('');
    try {
      if (recover) {
        await onRecover(email);
        setMessage('If an account exists for that email, a reset link has been sent. Check your inbox and spam or junk folder.');
      } else if (register) {
        if (await onSignUp(displayName, email, password)) return;
        setMessage(
          'Account created. Check your inbox and spam or junk folder for the confirmation email, then sign in.',
        );
        setAwaitingConfirmation(true);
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
      <PageHeading sub="Your classes, roster, assignments and grades.">
        {recover ? 'Reset your password' : 'Sign in to Gradebook'}
      </PageHeading>
      <form className="card production-form" onSubmit={submit}>
        {register && !recover && (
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
        {!recover && (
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
        )}
        {localError && <p className="error-text" role="alert">{localError}</p>}
        {message && <p className="status" role="status">{message}</p>}
        {awaitingConfirmation && (
          <Button
            className="react-aria-Button"
            type="button"
            isDisabled={busy}
            onPress={() => {
              setBusy(true);
              setLocalError('');
              void resendConfirmation(email)
                .then(() => setMessage(
                  'Confirmation email sent again. Check your inbox and spam or junk folder.',
                ))
                .catch((caught: unknown) => setLocalError(errorMessage(caught)))
                .finally(() => setBusy(false));
            }}
          >
            Resend confirmation email
          </Button>
        )}
        <Button className="react-aria-Button primary" type="submit" isDisabled={busy}>
          {busy ? 'Working…' : recover ? 'Send reset link' : register ? 'Create account' : 'Sign in'}
        </Button>
        {!register && !recover && (
          <Button
            className="react-aria-Button"
            type="button"
            onPress={() => {
              setRecover(true);
              setLocalError('');
              setMessage('');
            }}
          >
            Forgot password?
          </Button>
        )}
        <Button
          className="react-aria-Button"
          type="button"
          onPress={() => {
            if (recover) {
              setRecover(false);
            } else {
              setRegister((value) => !value);
            }
            setLocalError('');
            setMessage('');
            setAwaitingConfirmation(false);
            setPassword('');
          }}
        >
          {recover ? 'Back to sign in' : register ? 'I already have an account' : 'Create a test account'}
        </Button>
      </form>
      <p className="muted small-text">
        Just looking around? <Link to="/teacher">Explore the fake-data demo</Link>.
      </p>
    </>
  );
}
