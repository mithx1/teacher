import { useEffect, useState, type FormEvent } from 'react';
import { Button } from 'react-aria-components';
import { useSearchParams } from 'react-router';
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
  saveProductionScore,
  type ProductionProfile,
  type ProductionWorkspace,
  type SavedScore,
} from '../api/production';

export function ProductionPage() {
  usePageTitle('Production connection');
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
        }}
        onSignUp={signUp}
      />
    );
  }

  return (
    <>
      <PageHeading sub="Signed in: every demo change now autosaves to your development workspace.">
        Production connection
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
        <WorkspaceTester
          session={session}
          workspaces={workspaces}
          onSaved={(score) => setStatus(`Saved score ${score.points ?? '—'} at ${score.updatedAt}.`)}
        />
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
      <PageHeading sub="Sign in or create a development Supabase account.">
        Production connection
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
    </>
  );
}

function WorkspaceTester({
  session,
  workspaces,
  onSaved,
}: {
  session: AuthSession;
  workspaces: ProductionWorkspace[];
  onSaved: (score: SavedScore) => void;
}) {
  const [workspaceId, setWorkspaceId] = useState(workspaces[0]?.id ?? '');
  const [classId, setClassId] = useState('');
  const [assessmentId, setAssessmentId] = useState('');
  const [studentId, setStudentId] = useState('');
  const [points, setPoints] = useState('');
  const [comment, setComment] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const workspace = workspaces.find((item) => item.id === workspaceId);
  const selectedClass = workspace?.classes.find((item) => item.id === classId);
  const assessment = selectedClass?.assessments.find((item) => item.id === assessmentId);
  const pointNumber = points.trim() === '' ? null : Number(points);
  const validPoints =
    pointNumber === null ||
    (Number.isFinite(pointNumber) && pointNumber >= 0 && pointNumber <= (assessment?.maxPoints ?? Infinity));

  useEffect(() => {
    setClassId('');
    setAssessmentId('');
    setStudentId('');
  }, [workspaceId]);
  useEffect(() => {
    setAssessmentId('');
    setStudentId('');
  }, [classId]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!assessmentId || !studentId || !validPoints) return;
    setBusy(true);
    setError('');
    try {
      onSaved(await saveProductionScore(session, {
        assessmentId,
        studentUserId: studentId,
        points: pointNumber,
        comment: comment.trim(),
        note: note.trim(),
      }));
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="card production-form" onSubmit={submit}>
      <h2>Test the relational score endpoint</h2>
      <label className="field">
        Workspace
        <select value={workspaceId} onChange={(event) => setWorkspaceId(event.target.value)}>
          {workspaces.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>
      <label className="field">
        Class
        <select value={classId} onChange={(event) => setClassId(event.target.value)} required>
          <option value="">Choose a class</option>
          {workspace?.classes.map((item) => (
            <option key={item.id} value={item.id}>{item.subject} – {item.section}</option>
          ))}
        </select>
      </label>
      <label className="field">
        Assessment
        <select value={assessmentId} onChange={(event) => setAssessmentId(event.target.value)} required>
          <option value="">Choose an assessment</option>
          {selectedClass?.assessments.map((item) => (
            <option key={item.id} value={item.id}>{item.title} ({item.maxPoints})</option>
          ))}
        </select>
      </label>
      <label className="field">
        Student
        <select value={studentId} onChange={(event) => setStudentId(event.target.value)} required>
          <option value="">Choose a student</option>
          {selectedClass?.students.map((item) => (
            <option key={item.id} value={item.id}>{item.displayName}</option>
          ))}
        </select>
      </label>
      <label className="field">
        Points {assessment ? `(out of ${assessment.maxPoints})` : ''}
        <input value={points} onChange={(event) => setPoints(event.target.value)} inputMode="decimal" required />
      </label>
      {!validPoints && <p className="error-text">Enter a number within the assessment range.</p>}
      <label className="field">
        Comment
        <textarea value={comment} onChange={(event) => setComment(event.target.value)} rows={3} maxLength={2000} />
      </label>
      <label className="field">
        Change note
        <input value={note} onChange={(event) => setNote(event.target.value)} maxLength={500} />
      </label>
      {error && <p className="error-text" role="alert">{error}</p>}
      <Button
        className="react-aria-Button primary"
        type="submit"
        isDisabled={busy || !assessmentId || !studentId || !validPoints}
      >
        {busy ? 'Saving…' : 'Save score to database'}
      </Button>
    </form>
  );
}

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : 'Something went wrong.';
