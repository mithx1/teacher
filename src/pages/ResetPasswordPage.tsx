import { useState, type FormEvent } from 'react';
import { Button } from 'react-aria-components';
import { Link } from 'react-router';
import { hasPasswordRecoverySession, updatePassword } from '../api/auth';
import { PageHeading, usePageTitle } from '../components/common';

export function ResetPasswordPage() {
  usePageTitle('Reset password');
  const [recoveryAvailable, setRecoveryAvailable] = useState(hasPasswordRecoverySession);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [complete, setComplete] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      await updatePassword(password);
      setRecoveryAvailable(false);
      setComplete(true);
    } catch (caught) {
      const stillValid = hasPasswordRecoverySession();
      setRecoveryAvailable(stillValid);
      if (stillValid) {
        setError(caught instanceof Error ? caught.message : 'Password update failed.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeading sub="Choose a new password for your account.">Reset password</PageHeading>
      <form className="card production-form" onSubmit={submit}>
        {recoveryAvailable ? (
          <>
            <label className="field">
              New password
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
                minLength={6}
                maxLength={128}
                autoComplete="new-password"
              />
            </label>
            <label className="field">
              Confirm new password
              <input
                type="password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                required
                minLength={6}
                maxLength={128}
                autoComplete="new-password"
              />
            </label>
          </>
        ) : complete ? (
          <p className="status" role="status">Password updated. Sign in with your new password.</p>
        ) : (
          <p className="error-text" role="alert">This reset link is invalid or expired. Request a new one.</p>
        )}
        {error && <p className="error-text" role="alert">{error}</p>}
        {recoveryAvailable ? (
          <Button className="react-aria-Button primary" type="submit" isDisabled={busy}>
            {busy ? 'Updating…' : 'Update password'}
          </Button>
        ) : (
          <Link to="/production" className="react-aria-Button primary">
            Return to sign in
          </Link>
        )}
      </form>
    </>
  );
}
