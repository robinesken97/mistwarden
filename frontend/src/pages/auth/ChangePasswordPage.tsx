// Modified for Mistwarden on 2026-11-24: the page shows the night scene behind it.
// ============================================
// Forced Change Password Page
// Shown when an account is flagged `mustChangePassword` — an admin created it,
// or an admin reset its password. Until the password is replaced the server
// rejects every other API call, so this page has no way out except finishing.
// Accessed via /auth/change-password
// ============================================

import { useState, FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { heldInvite, JOIN_PATH } from '@/utils/inviteLink';
import { KeyRound } from 'lucide-react';
import AuthPage, { AUTH_BODY, AUTH_BUTTON, AUTH_LINK, AuthField, AuthLead, AuthLinks, PasswordRequirements } from '@/components/common/AuthCard';
import { useAuth } from '@/contexts/AuthContext';
import Button from '@/components/ui/Button';
import { PASSWORD_REQUIREMENTS } from '@/utils/validation';

export default function ChangePasswordPage() {
  const navigate = useNavigate();
  const { changePassword, logout, user } = useAuth();

  const [currentPassword, setCurrentPassword] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{
    current?: string;
    password?: string;
    confirm?: string;
  }>({});

  const requirementsMet = PASSWORD_REQUIREMENTS.map((r) => r.test(password));
  const allRequirementsMet = requirementsMet.every(Boolean);

  const validate = (): boolean => {
    const errors: typeof fieldErrors = {};
    if (!currentPassword) {
      errors.current = 'Enter the password you just signed in with';
    }
    if (!password) {
      errors.password = 'Password is required.';
    } else if (!allRequirementsMet) {
      errors.password = 'Password does not meet requirements.';
    } else if (password === currentPassword) {
      errors.password = 'New password must differ from your current one.';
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
    if (!validate()) return;

    setError('');
    setLoading(true);
    try {
      await changePassword(currentPassword, password);
      // Somebody who came by an invitation link goes on to the campaign.
      navigate(heldInvite()?.joining ? JOIN_PATH : '/dashboard', { replace: true });
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } }).response?.data?.message;
      setError(msg || 'Failed to change password. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleSignOut = async () => {
    await logout();
    navigate('/auth/login', { replace: true });
  };

  return (
    <AuthPage icon={KeyRound} title="Choose your password" subtitle="Your account was set up with a temporary password.">
      <form onSubmit={handleSubmit} className={AUTH_BODY}>
        <AuthLead>
          {user?.displayName ? `Welcome, ${user.displayName}. ` : ''}
          Pick your own to continue. Whoever created the account can&apos;t see this one.
        </AuthLead>
        {error && <AuthLead tone="bad" role="alert">{error}</AuthLead>}
        <AuthField
          id="current-password"
          errorId="current-error"
          label="Temporary password"
          type="password"
          autoComplete="current-password"
          autoFocus
          value={currentPassword}
          onChange={(e) => {
            setCurrentPassword(e.target.value);
            setFieldErrors((prev) => ({ ...prev, current: undefined }));
          }}
          error={fieldErrors.current}
          disabled={loading}
          aria-required="true"
        />
        <AuthField
          id="new-password"
          errorId="new-error"
          label="New password"
          type="password"
          autoComplete="new-password"
          describedBy="password-requirements"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            setFieldErrors((prev) => ({ ...prev, password: undefined }));
          }}
          error={fieldErrors.password}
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
          {loading ? 'Saving' : 'Set password and continue'}
        </Button>
        <AuthLinks>
          <button type="button" onClick={handleSignOut} className={AUTH_LINK}>Sign out instead</button>
        </AuthLinks>
      </form>
    </AuthPage>
  );
}
