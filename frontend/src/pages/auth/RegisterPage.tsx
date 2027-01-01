// Modified for Mistwarden on 2026-11-24: Mistwarden name and night scene.
// ============================================
// Register Page
// Handles new user registration
// Includes password strength validation and confirmation
// ============================================

import { useState, FormEvent } from 'react';
import { Link, Navigate, useLocation } from 'react-router';
import { useAuth } from '@/contexts/AuthContext';
import {
  isValidEmail,
  isStrongPassword,
  getPasswordStrength,
} from '@/utils/validation';
import Button from '@/components/ui/Button';
import AuthPage, { AUTH_BODY, AUTH_BUTTON, AUTH_LINK, AUTH_LINK_BUTTON, AuthField, AuthLead, AuthLinks } from '@/components/common/AuthCard';
import { Hourglass, UserPlus } from 'lucide-react';
import PasswordStrengthIndicator from '@/components/PasswordStrengthIndicator';
import { apiErrorMessage, apiErrorStatus, apiErrorText } from '@/utils/errors';
import { AFTER_SIGN_IN, keepingReturnPath, returnPathFrom } from '@/utils/returnTo';
import { forgetInvite, rememberWaiting } from '@/utils/inviteLink';
import WaitingForApproval from './WaitingForApproval';
import type { SignInInvite } from './LoginPage';
import { DISPLAY_NAME_MIN_LENGTH, DISPLAY_NAME_MAX_LENGTH } from '@/constants/accountLimits';

export default function RegisterPage({ invite }: { invite?: SignInInvite & { token: string } }) {
  const { register, authenticated } = useAuth();
  // The page that asked for a sign-in, carried on from the sign-in page.
  const { search } = useLocation();
  const signIn = keepingReturnPath('/auth/login', search);

  // Form state
  const [displayName, setDisplayName] = useState(invite?.draft.displayName ?? '');
  const [email, setEmail] = useState(invite?.draft.email ?? '');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  // UI state
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingApproval, setPendingApproval] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{
    displayName?: string;
    email?: string;
    password?: string;
    confirmPassword?: string;
  }>({});

  // Password strength
  const passwordStrength = password ? getPasswordStrength(password) : null;

  // Redirect if already authenticated. <Navigate>, since a navigate()
  // during the first render is ignored and left a blank page.
  if (authenticated) {
    return <Navigate to={returnPathFrom(search) ?? AFTER_SIGN_IN} replace />;
  }

  /**
   * Validate form fields
   * Returns true if valid, false otherwise
   */
  const validateForm = (): boolean => {
    const errors: {
      displayName?: string;
      email?: string;
      password?: string;
      confirmPassword?: string;
    } = {};

    // Validate display name
    if (displayName.trim().length < DISPLAY_NAME_MIN_LENGTH) {
      errors.displayName = 'Display name is required.';
    } else if (displayName.trim().length > DISPLAY_NAME_MAX_LENGTH) {
      errors.displayName = `Display name must be ${DISPLAY_NAME_MAX_LENGTH} characters or fewer`;
    }

    // Validate email
    if (!email) {
      errors.email = 'Email is required.';
    } else if (!isValidEmail(email)) {
      errors.email = 'Please enter a valid email address.';
    }

    // Validate password
    if (!password) {
      errors.password = 'Password is required.';
    } else if (!isStrongPassword(password)) {
      errors.password =
        'Password must be at least 12 characters with uppercase, lowercase, number, and special character.';
    }

    // Validate confirm password
    if (!confirmPassword) {
      errors.confirmPassword = 'Please confirm your password.';
    } else if (password !== confirmPassword) {
      errors.confirmPassword = 'Passwords do not match.';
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
      const result = await register(email, password, displayName, invite?.token);

      if (result.pendingApproval) {
        // Account submitted — waiting for admin approval
        // The place is kept on the server; this tab has nothing left to do with the link.
        if (invite) {
          forgetInvite();
          rememberWaiting(invite.campaignName);
        }
        setPendingApproval(true);
        return;
      }
      // On success, user is logged in and will be redirected by auth check above
    } catch (err) {
      // The reply's sentence (`message`) says why, such as an email already
      // registered; its `error` is a short label, shown only without one.
      const serverError = apiErrorMessage(err) || apiErrorText(err);
      if (apiErrorStatus(err) === 403) {
        setError(apiErrorMessage(err) || 'Registration is currently disabled.');
      } else if (apiErrorStatus(err) === 429) {
        setError(apiErrorMessage(err) || 'Too many registration attempts. Please try again later.');
      } else if (serverError) {
        setError(serverError);
      } else if (apiErrorStatus(err) === 409) {
        setError('An account with this email already exists.');
      } else {
        setError('An error occurred during registration. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  if (pendingApproval && invite) return <WaitingForApproval campaignName={invite.campaignName} />;
  if (pendingApproval) {
    return (
      <AuthPage icon={Hourglass} title="Registration submitted">
        <div className={AUTH_BODY}>
          <AuthLead>
            Your account has been created and is <strong>pending admin approval</strong>. You will be able to sign in once an administrator approves your account.
          </AuthLead>
          <Link to={signIn} className={AUTH_LINK_BUTTON}>
            Back to sign in
          </Link>
        </div>
      </AuthPage>
    );
  }

  return (
    <AuthPage icon={UserPlus} title={invite ? 'Create account to join' : 'Create account'} subtitle={invite ? invite.campaignName : 'Join Mistwarden and start your adventure.'}>
      <form onSubmit={handleSubmit} className={AUTH_BODY}>
        {error && <AuthLead tone="bad" role="alert">{error}</AuthLead>}

        <AuthField
          id="displayName"
          label="Display name"
          type="text"
          autoComplete="name"
          placeholder="Your name"
          maxLength={DISPLAY_NAME_MAX_LENGTH}
          aria-required="true"
          value={displayName}
          onChange={(e) => {
            setDisplayName(e.target.value);
            if (invite) invite.draft.displayName = e.target.value;
            setFieldErrors((prev) => ({ ...prev, displayName: undefined }));
          }}
          error={fieldErrors.displayName}
          disabled={loading}
        />
        <AuthField
          id="email"
          label="Email"
          errorId="reg-email-error"
          type="email"
          autoComplete="email"
          placeholder="your@email.com"
          aria-required="true"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            if (invite) invite.draft.email = e.target.value;
            setFieldErrors((prev) => ({ ...prev, email: undefined }));
          }}
          error={fieldErrors.email}
          disabled={loading}
        />
        <AuthField
          id="password"
          label="Password"
          errorId="reg-password-error"
          describedBy={password ? 'password-strength' : undefined}
          type="password"
          autoComplete="new-password"
          placeholder="At least 12 characters"
          aria-required="true"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            setFieldErrors((prev) => ({ ...prev, password: undefined }));
          }}
          error={fieldErrors.password}
          disabled={loading}
        >
          <PasswordStrengthIndicator id="password-strength" aria-live="polite" password={password} strength={passwordStrength} />
        </AuthField>
        <AuthField
          id="confirmPassword"
          label="Confirm password"
          type="password"
          autoComplete="new-password"
          placeholder="Re-enter your password"
          value={confirmPassword}
          onChange={(e) => {
            setConfirmPassword(e.target.value);
            setFieldErrors((prev) => ({ ...prev, confirmPassword: undefined }));
          }}
          error={fieldErrors.confirmPassword}
          disabled={loading}
        />

        <Button type="submit" variant="soft-accent" loading={loading} className={AUTH_BUTTON}>
          {loading ? 'Creating account' : invite ? 'Create account and join' : 'Create account'}
        </Button>

        <AuthLinks>
          {invite
            ? <button type="button" className={AUTH_LINK} onClick={invite.onOther}>Already have an account? Sign in</button>
            : <Link to={signIn} className={AUTH_LINK}>Already have an account? Sign in</Link>}
        </AuthLinks>
      </form>
    </AuthPage>
  );
}
