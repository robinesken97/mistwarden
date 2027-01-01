// Modified for Mistwarden on 2026-11-24: the page shows the night scene behind it.
// ============================================
// Protected Route Component
// Wrapper for routes that require authentication
// Supports role-based access control (RBAC)
// ============================================

import { Link, Navigate, useLocation } from 'react-router';
import { useAuth } from '@/contexts/AuthContext';
import { PlatformRole } from '@/types/user.types';
import Button from '@/components/ui/Button';
import { Loader2, Lock } from 'lucide-react';
import { Row } from '@/components/ui/Row';
import AuthPage, { AUTH_BODY, AUTH_BUTTON, AUTH_LINK, AuthLead } from '@/components/common/AuthCard';
import { cn } from '@/utils/cn';
import { signInPath } from '@/utils/returnTo';
import ServerUnreachablePanel from './ServerUnreachablePanel';
import { dayText } from '@/utils/format';

interface ProtectedRouteProps {
  children: React.ReactNode;
  requireRole?: PlatformRole;
}

export default function ProtectedRoute({
  children,
  requireRole,
}: ProtectedRouteProps) {
  const {
    user,
    loading,
    authenticated,
    mustChangePassword,
    serverUnreachable,
    retryAuthCheck,
    backupCodesLeft,
    dismissBackupCodesLeft,
  } = useAuth();
  const location = useLocation();

  // The sign-in check got no answer: a restart or an upgrade under way.
  if (loading && serverUnreachable) return <ServerUnreachablePanel onRetry={retryAuthCheck} />;

  // Show loading state while checking authentication
  if (loading) {
    return (
      <div className="min-h-page flex items-center justify-center">
        <div className="text-center">
          <Loader2 className="mx-auto mb-4 size-8 animate-spin text-brand-ink" aria-hidden="true" />
          <p className="text-ink-muted">Loading.</p>
        </div>
      </div>
    );
  }

  if (!authenticated || !user) {
    return <Navigate to={signInPath(`${location.pathname}${location.search}`)} replace />;
  }

  // Account still has to replace an admin-issued password. The server rejects
  // every other API call until it does, so send them somewhere that works.
  if (mustChangePassword) {
    return <Navigate to="/auth/change-password" replace />;
  }

  // Check role-based access if required
  if (requireRole && user.platformRole !== requireRole) {
    return (
      <AuthPage icon={Lock} title="Access denied">
        <div className={AUTH_BODY}>
          <AuthLead>You don't have permission to access this page. Ask an admin for access.</AuthLead>
          <div className="mt-4">
            <Row title="Required role" trailing={<span className="text-sm capitalize text-ink-muted">{requireRole.toLowerCase()}</span>} />
            <Row title="Your role" trailing={<span className="text-sm capitalize text-ink-muted">{user.platformRole.toLowerCase()}</span>} />
          </div>
          <Button variant="soft" onClick={() => window.history.back()} className={AUTH_BUTTON}>
            Go back
          </Button>
        </div>
      </AuthPage>
    );
  }

  return (
    <>
      {(user.adminMfaDeadline || typeof backupCodesLeft === 'number') && (
        <div ref={noticeHeight} className="shrink-0">
          {user.adminMfaDeadline && <AdminMfaBanner deadline={user.adminMfaDeadline} />}
          {typeof backupCodesLeft === 'number' && <BackupCodesLeftBanner left={backupCodesLeft} onDismiss={dismissBackupCodesLeft} />}
        </div>
      )}
      {children}
    </>
  );
}

/** Says in --notice-h how much of the screen the lines over the page take, for what hangs from its top and is as tall as the rest. */
function noticeHeight(el: HTMLDivElement) {
  const root = document.documentElement;
  const measure = () => root.style.setProperty('--notice-h', `${el.offsetHeight}px`);
  measure();
  const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
  watch?.observe(el);
  return () => { watch?.disconnect(); root.style.removeProperty('--notice-h'); };
}

/** A line over every signed-in page: what to know, and the one thing to do about it. */
function Banner({ warn, children }: { warn?: boolean; children: React.ReactNode }) {
  return (
    <div role="status" className={cn('flex min-h-11 flex-wrap items-center justify-center gap-x-3 border-b border-hairline bg-surface px-4 py-[7px] text-center text-sm', warn ? 'text-warning-ink' : 'text-ink')}>
      {children}
    </div>
  );
}

/** The link style of the card pages, without making the line taller. */
const BANNER_ACTION = cn(AUTH_LINK, '-my-[7px]');

/**
 * Administrator accounts must use two-factor authentication. Until the
 * deadline the server gives, every signed-in page carries this; after it the
 * server refuses everything but enrolment and the API client sends the
 * administrator to the setup page.
 */
function AdminMfaBanner({ deadline }: { deadline: string }) {
  const when = new Date(deadline);
  const date = Number.isNaN(when.getTime()) ? deadline : dayText(when);
  return (
    <Banner warn>
      <span>Administrator accounts must use two-factor authentication. Yours has none. Set it up by {date}, or you will be asked to before you can continue.</span>
      <Link to="/auth/mfa-setup" className={BANNER_ACTION}>Set it up now</Link>
    </Banner>
  );
}

/**
 * After a sign-in with a backup code: how many are left, and where new ones
 * are made once they run low. A spent code cannot be used again, and the
 * last one gone leaves only the authenticator app.
 */
function BackupCodesLeftBanner({ left, onDismiss }: { left: number; onDismiss: () => void }) {
  const profileLink = <Link to="/profile" className="font-semibold underline">Profile page</Link>;
  const low = left <= 3;
  let text: React.ReactNode;
  if (left === 0) {
    text = <>You signed in with your last backup code: make new ones with New backup codes on your {profileLink}.</>;
  } else if (low) {
    const codes = left === 1 ? '1 backup code is' : `${left} backup codes are`;
    text = <>You signed in with a backup code. Only {codes} left: make new ones with New backup codes on your {profileLink}.</>;
  } else {
    text = <>You signed in with a backup code. {left} backup codes are left.</>;
  }
  return (
    <Banner warn={low}>
      <span>{text}</span>
      <button type="button" onClick={onDismiss} className={BANNER_ACTION}>Dismiss</button>
    </Banner>
  );
}
