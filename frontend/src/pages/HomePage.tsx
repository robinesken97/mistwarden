import { useEffect, useState } from 'react';
import { Navigate } from 'react-router';
import PageLoader from '@/components/common/PageLoader';
import { useAuth } from '@/contexts/AuthContext';
import { api } from '@/services/api';

/** The server's address: the dashboard signed in, the sign-in page signed out, the setup wizard on a new install. */
export default function HomePage() {
  const { authenticated } = useAuth();
  // null = still checking. On a brand-new install (no admin account yet) the
  // root URL must send the visitor straight to the setup wizard instead of a
  // login prompt they can't use.
  const [needsSetup, setNeedsSetup] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    api.checkSetupStatus()
      .then((data) => { if (!cancelled) setNeedsSetup(data.needsSetup); })
      // If the status check fails (backend unreachable), don't trap the visitor
      // on a spinner — fall through to the sign-in page.
      .catch(() => { if (!cancelled) setNeedsSetup(false); });
    return () => { cancelled = true; };
  }, []);

  if (authenticated) return <Navigate to="/dashboard" replace />;
  // Wait for the setup check, so a fresh install never flashes the sign-in page first.
  if (needsSetup === null) return <PageLoader />;
  return <Navigate to={needsSetup ? '/setup' : '/auth/login'} replace />;
}
