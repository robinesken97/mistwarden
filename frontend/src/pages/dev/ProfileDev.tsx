// Added for Mistwarden on 2026-12-15.
// ============================================
// The profile page with a sample account: a dev-only route (/dev/profile,
// App.tsx, never in a production build). The real ProfilePage; the one request
// it makes on opening is answered here, nothing is saved. Query states:
//   ?mfa     two-factor on, with backup codes left
//   ?admin   an administrator (with ?mfa: the notice that it stays on)
//   ?avatar  an account with a picture
//   ?open=edit|email|regenerate|disable|delete   that form open (regenerate and disable with ?mfa)
//   ?setup, ?setup=scan, ?setup=backup-codes     the two-factor setup page on that step
// ============================================

import { useEffect } from 'react';
import { AuthContext } from '@/contexts/AuthContext';
import MFASetupPage from '@/pages/MFASetupPage';
import ProfilePage from '@/pages/ProfilePage';
import api from '@/services/api';

const QUERY = new URLSearchParams(window.location.search);

const CONTEXT = {
  user: {
    id: 'dev', email: 'arlo@example.com', displayName: 'Arlo', bio: 'Runs the table on Fridays.',
    avatarUrl: QUERY.has('avatar') ? '/default-mascot.png' : null,
    platformRole: QUERY.has('admin') ? 'ADMIN' : 'USER', mfaEnabled: QUERY.has('mfa'), mfaBackupCodesRemaining: 8,
  },
  authenticated: true, loading: false, serverUnreachable: false,
  logout: async () => {}, refreshUser: async () => {}, changePassword: async () => {}, disableMFA: async () => {},
} as never;

(api as unknown as Record<string, unknown>).getUserPreferences = async () => ({});

/** The words of the button that opens each form. */
const OPENS: Record<string, string> = { edit: 'Edit', email: 'Change Email', regenerate: 'Backup Codes', disable: 'Disable', delete: 'Delete Account' };
const SETUP = QUERY.get('setup');
const QR = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><path d="M0 0h3v3H0zM5 0h3v3H5zM0 5h3v3H0zM4 4h1v1H4zM6 5h1v2H6z"/></svg>')}`;
const SAMPLE = {
  qrCodeUrl: QR, secret: 'SAMPLE SAMPLE SAMPLE SAMPLE',
  backupCodes: Array.from({ length: 10 }, (_, i) => `SAMPLE-${String(i).padStart(2, '0')}`),
};

export default function ProfileDev() {
  useEffect(() => {
    const words = OPENS[QUERY.get('open') ?? ''];
    if (words) [...document.querySelectorAll('main button')].find((b): b is HTMLButtonElement => b.textContent?.trim() === words)?.click();
  }, []);
  return (
    <AuthContext.Provider value={CONTEXT}>
      {SETUP === null ? <ProfilePage /> : <MFASetupPage sample={SETUP === 'scan' || SETUP === 'backup-codes' ? { step: SETUP, ...SAMPLE } : undefined} />}
    </AuthContext.Provider>
  );
}
