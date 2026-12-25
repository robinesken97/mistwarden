// Modified for Mistwarden on 2026-11-24: the page shows the night scene behind it.
// ============================================
// Forgot Password Page
// Allows unauthenticated users to request a password reset email
// ============================================

import { useState, FormEvent } from 'react';
import { Link, Navigate } from 'react-router';
import { CircleCheckBig, Mail } from 'lucide-react';
import AuthPage, { AUTH_BODY, AUTH_BUTTON, AUTH_LINK, AuthField, AuthLead, AuthLinks } from '@/components/common/AuthCard';
import { useAuth } from '@/contexts/AuthContext';
import { isValidEmail } from '@/utils/validation';
import authService from '@/services/auth.service';
import Button from '@/components/ui/Button';
import { apiErrorMessage, apiErrorStatus } from '@/utils/errors';
import { useServerConfigQuery } from '@/hooks/queries';

/** Shown for a failure that is not a refusal for too many requests. */
const NOT_COMPLETED = 'Your request could not be completed, so no email was sent. Please try again in a few minutes.';

export default function ForgotPasswordPage() {
  const { authenticated } = useAuth();
  // Whether this instance can send email at all, from its public settings.
  const smtpConfigured = useServerConfigQuery().data?.smtp?.configured;

  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [emailError, setEmailError] = useState('');
  const [serverMessage, setServerMessage] = useState('');
  /** A refusal or a failure: shown on the form, since no email was sent. */
  const [refusal, setRefusal] = useState('');

  if (authenticated) {
    return <Navigate to="/dashboard" replace />;
  }

  const validate = (): boolean => {
    if (!email) {
      setEmailError('Email is required.');
      return false;
    }
    if (!isValidEmail(email)) {
      setEmailError('Please enter a valid email address.');
      return false;
    }
    setEmailError('');
    return true;
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!validate()) return;

    setLoading(true);
    setRefusal('');
    try {
      setServerMessage(await authService.forgotPassword(email.trim().toLowerCase()));
      setSubmitted(true);
    } catch (err) {
      // Nothing was sent: too many requests from this address, a failure on
      // the server, or no answer at all. Say so and keep the form. None of
      // these depends on whether the address has an account, so this tells
      // nobody which addresses do.
      if (apiErrorStatus(err) === 429) {
        setRefusal(apiErrorMessage(err) || 'Too many requests. Please try again later.');
        return;
      }
      const status = apiErrorStatus(err);
      setRefusal(status !== undefined && status < 500 ? apiErrorMessage(err) || NOT_COMPLETED : NOT_COMPLETED);
    } finally {
      setLoading(false);
    }
  };

  const back = (
    <AuthLinks>
      <Link to="/auth/login" className={AUTH_LINK}>Back to sign in</Link>
    </AuthLinks>
  );

  // This instance cannot send email, so there is nothing to request.
  if (smtpConfigured === false) {
    return (
      <AuthPage icon={Mail} title="Password reset by email is not available">
        <div className={AUTH_BODY}>
          <AuthLead>
            This server cannot send email, so it cannot send you a reset link. To get back into your account, ask your
            platform administrator, who can give you a temporary password from the Admin panel.
          </AuthLead>
          {back}
        </div>
      </AuthPage>
    );
  }

  if (submitted) {
    return (
      <AuthPage icon={CircleCheckBig} title={smtpConfigured ? 'Check your inbox' : 'Request received'}>
        <div className={AUTH_BODY}>
          <AuthLead>
            {serverMessage || (smtpConfigured
              ? 'If an account with that email address exists, we\'ve sent a password reset link. The link expires in 1 hour.'
              : 'Your request was received.')}
          </AuthLead>
          <AuthLead>
            {smtpConfigured
              ? "Didn't receive it? Check your spam folder, or contact your administrator."
              : 'If no email arrives, contact your administrator.'}
          </AuthLead>
          {back}
        </div>
      </AuthPage>
    );
  }

  return (
    <AuthPage icon={Mail} title="Forgot your password?" subtitle="Enter your email address and we'll send you a link to reset your password.">
      <form onSubmit={handleSubmit} noValidate className={AUTH_BODY}>
        {refusal && <AuthLead tone="bad" role="alert">{refusal}</AuthLead>}
        <AuthField
          id="email"
          label="Email address"
          type="email"
          autoComplete="email"
          autoFocus
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            setEmailError('');
          }}
          error={emailError}
          placeholder="your@email.com"
          disabled={loading}
          aria-required="true"
        />
        <Button type="submit" variant="soft-accent" loading={loading} className={AUTH_BUTTON}>
          {loading ? 'Sending' : 'Send reset link'}
        </Button>
        {back}
      </form>
    </AuthPage>
  );
}
