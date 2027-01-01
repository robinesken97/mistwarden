// ============================================
// Login Page
// Handles user authentication with email/password
// Supports MFA flow and "Remember Me" functionality
// Modified for Mistwarden on 2026-11-24: lantern, wordmark and night scene.
// ============================================

import { useState, useEffect, FormEvent } from 'react';
import { Link, Navigate, useLocation } from 'react-router';
import { useAuth } from '@/contexts/AuthContext';
import { isValidEmail } from '@/utils/validation';
import { api } from '@/services/api';
import Button from '@/components/ui/Button';
import { AboutButton } from '@/components/common/AboutDialog';
import { apiErrorMessage, apiErrorStatus, apiErrorText } from '@/utils/errors';
import { readSignInNotice, forgetSignInNotice } from '@/services/signInNotice';
import { AFTER_SIGN_IN, keepingReturnPath, returnPathFrom } from '@/utils/returnTo';
import AuthPage, { AUTH_BODY, AUTH_LINK, AuthField, AuthLead, AuthLinks } from '@/components/common/AuthCard';
import { LogIn } from 'lucide-react';
import { Row } from '@/components/ui/Row';
import { OnOff } from '@/components/ui/SettingsBlocks';

/** On an invitation link's page (JoinPage): what is joined, and the way to making an account instead, where there is one. */
export interface SignInInvite {
  campaignName: string;
  onOther?: () => void;
  /** What was typed before on this page, kept when Back is pressed. Never a password. */
  draft: { email: string; displayName: string };
}

export default function LoginPage({ invite }: { invite?: SignInInvite }) {
  const { login, authenticated, mfaPending } = useAuth();
  // The page that sent the visitor here, to go back to once signed in.
  const { search, state } = useLocation();

  // Form state
  // Filled in after a password was chosen from an invitation.
  const invited: unknown = (state as { email?: unknown } | null)?.email;
  const [email, setEmail] = useState(invite?.draft.email ?? (typeof invited === 'string' ? invited : ''));
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);

  // UI state
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Why this page was opened, when the server said, such as a sign-in that
  // reached its 30-day limit. Shown once: read as the page first renders,
  // and forgotten after.
  const [notice] = useState<string | null>(readSignInNotice);
  useEffect(() => {
    forgetSignInNotice();
  }, []);
  const [fieldErrors, setFieldErrors] = useState<{
    email?: string;
    password?: string;
  }>({});

  // Registration availability — fetched once on mount
  const [registrationAllowed, setRegistrationAllowed] = useState(false);
  useEffect(() => {
    api.getRegistrationStatus()
      .then((data) => setRegistrationAllowed(data.allowRegistration))
      .catch(() => setRegistrationAllowed(false));
  }, []);

  // Redirect if already authenticated (use <Navigate> not navigate() to avoid render-phase state update)
  if (authenticated) {
    return <Navigate to={returnPathFrom(search) ?? AFTER_SIGN_IN} replace />;
  }

  // Redirect to MFA verification if MFA is pending
  if (mfaPending) {
    return <Navigate to={keepingReturnPath('/auth/mfa-verify', search)} replace />;
  }

  /**
   * Validate form fields
   * Returns true if valid, false otherwise
   */
  const validateForm = (): boolean => {
    const errors: { email?: string; password?: string } = {};

    // Validate email
    if (!email) {
      errors.email = 'Email is required.';
    } else if (!isValidEmail(email)) {
      errors.email = 'Please enter a valid email address.';
    }

    // Validate password
    if (!password) {
      errors.password = 'Password is required.';
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  /**
   * Handle form submission
   */
  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    setFieldErrors({});

    // Validate form
    if (!validateForm()) {
      return;
    }

    try {
      setLoading(true);
      await login(email, password, rememberMe);

      // If MFA is not required, user is logged in and will be redirected by auth check above
      // If MFA is required, mfaPending will be true and user will be redirected to MFA page
    } catch (err) {
      // The reply's sentence (`message`) is for the person; its `error` is a
      // short label, shown only when there is no sentence.
      const serverError = apiErrorMessage(err) || apiErrorText(err);
      if (apiErrorStatus(err) === 429) {
        // The limiter's answer says what happened and when to come back.
        setError(apiErrorMessage(err) || 'Too many login attempts. Please try again later.');
      } else if (serverError) {
        setError(serverError);
      } else if (apiErrorStatus(err) === 401) {
        setError('Invalid email or password');
      } else {
        setError('An error occurred during login. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthPage
      icon={LogIn}
      title={invite ? 'Sign in to join' : 'Welcome back'}
      subtitle={invite ? invite.campaignName : 'Sign in to your Mistwarden account.'}
      foot={<AboutButton className="mt-3 min-h-11 gap-1.5 text-ink-muted [&>svg]:size-4.5" />}
    >
      <form onSubmit={handleSubmit} className={AUTH_BODY}>
        {/* Why the sign-in page was opened */}
        {notice && !error && <AuthLead tone="ink" role="status">{notice}</AuthLead>}
        {error && <AuthLead tone="bad" role="alert">{error}</AuthLead>}

        <AuthField
          id="email"
          label="Email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            if (invite) invite.draft.email = e.target.value;
            setFieldErrors((prev) => ({ ...prev, email: undefined }));
          }}
          error={fieldErrors.email}
          placeholder="your@email.com"
          disabled={loading}
          aria-required="true"
        />
        <AuthField
          id="password"
          label="Password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            setFieldErrors((prev) => ({ ...prev, password: undefined }));
          }}
          error={fieldErrors.password}
          placeholder="Enter your password"
          disabled={loading}
          aria-required="true"
        />

        <div className="mt-3">
          <Row
            flush
            title={<span aria-hidden="true">Remember me</span>}
            trailing={<OnOff label="Remember me" checked={rememberMe} onChange={setRememberMe} disabled={loading} />}
          />
        </div>

        <Button type="submit" variant="soft-accent" loading={loading} className="mt-1 w-full">
          {loading ? 'Signing in' : invite ? 'Sign in and join' : 'Sign in'}
        </Button>

        <AuthLinks>
          <Link to="/auth/forgot-password" className={AUTH_LINK}>Forgot password?</Link>
          {/* Only shown when public registration is enabled */}
          {invite?.onOther && <button type="button" className={AUTH_LINK} onClick={invite.onOther}>Create account</button>}
          {!invite && registrationAllowed && <Link to={keepingReturnPath('/auth/register', search)} className={AUTH_LINK}>Create account</Link>}
        </AuthLinks>
      </form>
    </AuthPage>
  );
}
