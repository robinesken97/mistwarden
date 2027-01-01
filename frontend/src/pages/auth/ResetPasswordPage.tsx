// Modified for Mistwarden on 2026-11-24: Mistwarden name and night scene.
// ============================================
// Reset Password Page
// Allows users to set a new password via a valid reset token
// Accessed via /reset-password?token=<uuid>
//
// Also serves invitations at /accept-invite?token=<uuid> (`invite` prop). Same
// token, same endpoint — an invited account has no password yet, so "set one"
// and "reset yours" are the same operation with different wording.
// ============================================

import { useState, FormEvent, useEffect } from 'react';
import { Link, useSearchParams } from 'react-router';
import { CircleCheckBig, KeyRound, TriangleAlert } from 'lucide-react';
import AuthPage, { AUTH_BODY, AUTH_BUTTON, AUTH_LINK, AUTH_LINK_BUTTON, AuthField, AuthLead, AuthLinks, PasswordRequirements } from '@/components/common/AuthCard';
import authService from '@/services/auth.service';
import Button from '@/components/ui/Button';
import { PASSWORD_REQUIREMENTS } from '@/utils/validation';

interface ResetPasswordPageProps {
  /** Render invitation copy instead of password-reset copy (route: /accept-invite) */
  invite?: boolean;
}

export default function ResetPasswordPage({ invite = false }: ResetPasswordPageProps) {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token');

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  /** An invited account's email, for the sign-in page. */
  const [email, setEmail] = useState<string | undefined>();
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{ password?: string; confirm?: string }>({});

  useEffect(() => {
    if (!token) {
      setError(
        invite
          ? 'This invitation link is invalid. Ask your administrator to send a new one.'
          : 'This password reset link is invalid. Please request a new one.'
      );
    }
  }, [token, invite]);

  const requirementsMet = PASSWORD_REQUIREMENTS.map((r) => r.test(password));
  const allRequirementsMet = requirementsMet.every(Boolean);

  const validate = (): boolean => {
    const errors: typeof fieldErrors = {};
    if (!password) {
      errors.password = 'Password is required.';
    } else if (!allRequirementsMet) {
      errors.password = 'Password does not meet requirements.';
    }
    if (!confirmPassword) {
      errors.confirm = 'Please confirm your password.';
    } else if (password !== confirmPassword) {
      errors.confirm = 'Passwords do not match.';
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!token) return;
    if (!validate()) return;

    setError('');
    setLoading(true);
    try {
      setEmail(await authService.resetPassword(token, password));
      setSuccess(true);
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } }).response?.data?.message;
      setError(
        msg ||
          (invite
            ? 'Failed to set your password. This invitation may have expired.'
            : 'Failed to reset password. This link may have expired.')
      );
    } finally {
      setLoading(false);
    }
  };

  if (success) {
    return (
      <AuthPage icon={CircleCheckBig} title={invite ? "You're all set!" : 'Password updated!'}>
        <div className={AUTH_BODY}>
          <AuthLead>
            {invite
              ? 'Your account is ready. Sign in with the password you just chose.'
              : 'Your password has been reset successfully. You can now sign in with your new password.'}
          </AuthLead>
          <Link to="/auth/login" state={email ? { email } : undefined} className={AUTH_LINK_BUTTON}>Sign in</Link>
        </div>
      </AuthPage>
    );
  }

  if (!token) {
    return (
      <AuthPage icon={TriangleAlert} title="Invalid link">
        <div className={AUTH_BODY}>
          <AuthLead role="alert">{error}</AuthLead>
          {invite
            ? <Link to="/auth/login" className={AUTH_LINK_BUTTON}>Sign in</Link>
            : <Link to="/auth/forgot-password" className={AUTH_LINK_BUTTON}>Request a new reset link</Link>}
        </div>
      </AuthPage>
    );
  }

  return (
    <AuthPage
      icon={KeyRound}
      title={invite ? 'Welcome to Mistwarden' : 'Set new password'}
      subtitle={invite ? 'Choose a password to finish setting up your account.' : 'Choose a strong password for your account.'}
    >
      <form onSubmit={handleSubmit} className={AUTH_BODY}>
        {error && <AuthLead tone="bad" role="alert">{error}</AuthLead>}
        <AuthField
          id="password"
          label="New password"
          type="password"
          autoComplete="new-password"
          autoFocus
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            setFieldErrors((prev) => ({ ...prev, password: undefined }));
          }}
          error={fieldErrors.password}
          describedBy="password-requirements"
          disabled={loading}
          aria-required="true"
        >
          <PasswordRequirements password={password} />
        </AuthField>
        <AuthField
          id="confirm-password"
          errorId="confirm-error"
          label="Confirm new password"
          type="password"
          autoComplete="new-password"
          value={confirmPassword}
          onChange={(e) => {
            setConfirmPassword(e.target.value);
            setFieldErrors((prev) => ({ ...prev, confirm: undefined }));
          }}
          error={fieldErrors.confirm}
          disabled={loading}
          aria-required="true"
        />
        <Button type="submit" variant="soft-accent" loading={loading} disabled={!allRequirementsMet || password !== confirmPassword} className={AUTH_BUTTON}>
          {loading ? 'Updating' : invite ? 'Create my account' : 'Set new password'}
        </Button>
        <AuthLinks>
          <Link to="/auth/login" className={AUTH_LINK}>Back to sign in</Link>
        </AuthLinks>
      </form>
    </AuthPage>
  );
}
