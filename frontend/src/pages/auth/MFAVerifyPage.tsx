// Modified for Mistwarden on 2026-11-24: the page shows the night scene behind it.
// ============================================
// MFA Verify Page
// Handles MFA verification during login
// Supports both TOTP tokens and backup codes
// ============================================

import { useState, FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { useAuth } from '@/contexts/AuthContext';
import Button from '@/components/ui/Button';
import AuthPage, { AUTH_BODY, AUTH_BUTTON, AUTH_LINK, AuthField, AuthLead, AuthLinks } from '@/components/common/AuthCard';
import { Hint } from '@/components/ui/Block';
import { ShieldCheck } from 'lucide-react';
import { cn } from '@/utils/cn';
import { apiErrorMessage, apiErrorStatus, apiErrorText, errorSummary } from '@/utils/errors';
import { AFTER_SIGN_IN, keepingReturnPath, returnPathFrom } from '@/utils/returnTo';

export default function MFAVerifyPage() {
  const navigate = useNavigate();
  // The page that started the sign-in, to go back to once the code is accepted.
  const { search } = useLocation();
  const { verifyMFA, verifyMFAWithBackupCode, cancelMFA, mfaPending, authenticated } =
    useAuth();

  // Form state
  const [token, setToken] = useState('');
  const [backupCode, setBackupCode] = useState('');
  const [useBackupCode, setUseBackupCode] = useState(false);

  // UI state
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Redirect if authenticated (check this first!). <Navigate>, since a
  // navigate() during the first render is ignored and left a blank page.
  if (authenticated) {
    return <Navigate to={returnPathFrom(search) ?? AFTER_SIGN_IN} replace />;
  }

  // Redirect if not in MFA flow
  if (!mfaPending) {
    return <Navigate to={keepingReturnPath('/auth/login', search)} replace />;
  }

  /**
   * Handle TOTP token verification
   */
  const handleTokenSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);

    if (!token) {
      setError('Please enter your authentication code.');
      return;
    }

    if (token.length !== 6) {
      setError('Authentication code must be 6 digits.');
      return;
    }

    try {
      setLoading(true);
      await verifyMFA(token);

      // On success, user is logged in and will be redirected
    } catch (err) {
      console.error('MFA verification error:', errorSummary(err));

      // The reply's sentence (`message`) is for the person, such as the one
      // for a code step that timed out; its `error` is a short label, shown
      // only when there is no sentence. The same in the backup-code handler.
      const serverError = apiErrorMessage(err) || apiErrorText(err);
      if (serverError) {
        setError(serverError);
      } else if (apiErrorStatus(err) === 401) {
        setError('Invalid authentication code. Please try again.');
      } else if (apiErrorStatus(err) === 429) {
        setError('Too many attempts. Please try again later.');
      } else {
        setError('An error occurred during verification. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  /**
   * Handle backup code verification
   */
  const handleBackupCodeSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);

    if (!backupCode) {
      setError('Please enter your backup code.');
      return;
    }

    // Remove any dashes or spaces from backup code
    const cleanedCode = backupCode.replace(/[-\s]/g, '');

    if (cleanedCode.length !== 8) {
      setError('Backup code must be 8 characters.');
      return;
    }

    try {
      setLoading(true);
      await verifyMFAWithBackupCode(cleanedCode);

      // On success, user is logged in and will be redirected
    } catch (err) {
      console.error('Backup code verification error:', errorSummary(err));

      const serverError = apiErrorMessage(err) || apiErrorText(err);
      if (serverError) {
        setError(serverError);
      } else if (apiErrorStatus(err) === 401) {
        setError('Invalid backup code. Please try again.');
      } else if (apiErrorStatus(err) === 429) {
        setError('Too many attempts. Please try again later.');
      } else {
        setError('An error occurred during verification. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  /**
   * Toggle between token and backup code input
   */
  const toggleInputMode = () => {
    setUseBackupCode(!useBackupCode);
    setToken('');
    setBackupCode('');
    setError(null);
  };

  const linkClass = cn(AUTH_LINK, 'disabled:opacity-60');
  const refusal = error && <AuthLead tone="bad" role="alert">{error}</AuthLead>;
  return (
    <AuthPage
      icon={ShieldCheck}
      title="Two-factor authentication"
      subtitle={useBackupCode ? 'Enter one of your backup codes.' : 'Enter the 6-digit code from your authenticator app.'}
    >
      {!useBackupCode && (
        <form onSubmit={handleTokenSubmit} className={AUTH_BODY}>
          {refusal}
          <AuthField
            id="token"
            label="Authentication code"
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={6}
            value={token}
            onChange={(e) => {
              // Only allow numbers
              const value = e.target.value.replace(/[^0-9]/g, '');
              setToken(value);
              setError(null);
            }}
            placeholder="000000"
            disabled={loading}
            autoFocus
          />
          <Button type="submit" variant="soft-accent" loading={loading} disabled={token.length !== 6} className={AUTH_BUTTON}>
            {loading ? 'Verifying' : 'Verify code'}
          </Button>
        </form>
      )}

      {useBackupCode && (
        <form onSubmit={handleBackupCodeSubmit} className={AUTH_BODY}>
          {refusal}
          <AuthField
            id="backupCode"
            label="Backup code"
            type="text"
            maxLength={9} // 8 chars + 1 dash
            value={backupCode}
            onChange={(e) => {
              // Allow alphanumeric and dashes
              let value = e.target.value.replace(/[^a-zA-Z0-9-]/g, '');

              // The dash goes in once a fifth character is typed. Adding
              // it at four put it back as soon as Backspace removed it.
              if (value.length > 4 && !value.includes('-')) {
                value = `${value.slice(0, 4)}-${value.slice(4)}`;
              }

              setBackupCode(value);
              setError(null);
            }}
            placeholder="XXXX-XXXX"
            disabled={loading}
            autoFocus
          >
            <Hint>Each code has 8 characters and works once.</Hint>
          </AuthField>
          <Button type="submit" variant="soft-accent" loading={loading} disabled={backupCode.replace(/[-\s]/g, '').length !== 8} className={AUTH_BUTTON}>
            {loading ? 'Verifying' : 'Verify backup code'}
          </Button>
        </form>
      )}

      <AuthLinks>
        <button type="button" onClick={toggleInputMode} disabled={loading} className={linkClass}>
          {useBackupCode ? 'Use authenticator app instead' : "Can't access your app? Use a backup code"}
        </button>
        {/* The waiting sign-in is ended first: while it is set, the
            sign-in page sends the user straight back here. */}
        <button
          type="button"
          onClick={async () => {
            setLoading(true);
            await cancelMFA();
            navigate(keepingReturnPath('/auth/login', search), { replace: true });
          }}
          disabled={loading}
          className={linkClass}
        >
          Back to sign in
        </button>
      </AuthLinks>
    </AuthPage>
  );
}
