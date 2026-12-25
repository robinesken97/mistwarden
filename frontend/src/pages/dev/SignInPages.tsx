// Added for Mistwarden on 2026-12-25.
// ============================================
// The sign-in, setup and error pages with sample data: a dev-only route
// (/dev/signin, App.tsx, never in a production build). Each page is the real
// component; nothing is sent. Query: ?s=login|register|forgot|reset|invite|
// change|mfa|unreachable|denied|setup|crash|sheetcrash|toasts.
// The welcome page is "/". Names are invented.
// ============================================

import { useEffect, type ReactNode } from 'react';
import api from '@/services/api';
import { AuthContext } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import ProtectedRoute from '@/components/ProtectedRoute';
import ErrorBoundary from '@/components/common/ErrorBoundary';
import { CharacterSheetErrorBoundary as SheetErrorBoundary } from '@/components/character-sheets/ErrorBoundary';
import LoginPage from '@/pages/auth/LoginPage';
import RegisterPage from '@/pages/auth/RegisterPage';
import ForgotPasswordPage from '@/pages/auth/ForgotPasswordPage';
import ResetPasswordPage from '@/pages/auth/ResetPasswordPage';
import ChangePasswordPage from '@/pages/auth/ChangePasswordPage';
import MFAVerifyPage from '@/pages/auth/MFAVerifyPage';
import SetupWizardPage from '@/pages/SetupWizardPage';

const STATE = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('s') ?? 'login' : 'login';
const never = () => new Promise<never>(() => {});

const stub = api as unknown as Record<string, unknown>;
stub.getRegistrationStatus = async () => ({ allowRegistration: true });

const AUTH = {
  user: STATE === 'change' || STATE === 'denied' ? { id: 'u', displayName: 'Arlo', platformRole: 'USER', mustChangePassword: STATE === 'change' } : null,
  authenticated: STATE === 'change' || STATE === 'denied',
  loading: STATE === 'unreachable',
  serverUnreachable: STATE === 'unreachable',
  mfaPending: STATE === 'mfa',
  retryAuthCheck: () => {},
  login: never, register: never, logout: never, changePassword: never, forgotPassword: never, resetPassword: never,
  verifyMFA: never, verifyMFAWithBackupCode: never, cancelMFA: never,
} as never;

function Crash(): ReactNode {
  throw new Error('Cannot read the sample sheet.');
}

function Toasts() {
  const { showToast } = useToast();
  useEffect(() => {
    showToast('Campaign saved.', 'success', 60000);
    showToast('Could not reach the server.', 'error', 60000);
  }, [showToast]);
  return null;
}

const PAGES: Record<string, ReactNode> = {
  login: <LoginPage />,
  register: <RegisterPage />,
  forgot: <ForgotPasswordPage />,
  reset: <ResetPasswordPage />,
  invite: <ResetPasswordPage invite />,
  change: <ChangePasswordPage />,
  mfa: <MFAVerifyPage />,
  unreachable: <ProtectedRoute><span /></ProtectedRoute>,
  denied: <ProtectedRoute requireRole={'ADMIN' as never}><span /></ProtectedRoute>,
  setup: <SetupWizardPage />,
  crash: <ErrorBoundary><Crash /></ErrorBoundary>,
  sheetcrash: <div className="mx-auto max-w-md p-u16"><SheetErrorBoundary><Crash /></SheetErrorBoundary></div>,
  toasts: <Toasts />,
};

export default function SignInPages() {
  return <AuthContext.Provider value={AUTH}>{PAGES[STATE]}</AuthContext.Provider>;
}
