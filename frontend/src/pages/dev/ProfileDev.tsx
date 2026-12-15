// Added for Mistwarden on 2026-12-15.
// ============================================
// The profile page with a sample account: a dev-only route (/dev/profile,
// App.tsx, never in a production build). The real ProfilePage; the one request
// it makes on opening is answered here, nothing is saved. Query states:
//   ?mfa     two-factor on, with backup codes left
//   ?admin   an administrator (with ?mfa: the notice that it stays on)
//   ?avatar  an account with a picture
// ============================================

import { AuthContext } from '@/contexts/AuthContext';
import ProfilePage from '@/pages/ProfilePage';
import api from '@/services/api';

const QUERY = new URLSearchParams(window.location.search);

const CONTEXT = {
  user: {
    id: 'dev', email: 'arlo@example.com', displayName: 'Arlo', bio: 'Runs the table on Fridays.',
    avatarUrl: QUERY.has('avatar') ? '/default-mascot.png' : null,
    platformRole: QUERY.has('admin') ? 'ADMIN' : 'USER', mfaEnabled: QUERY.has('mfa'), mfaBackupCodesRemaining: 8,
  },
  logout: async () => {}, refreshUser: async () => {}, changePassword: async () => {}, disableMFA: async () => {},
} as never;

(api as unknown as Record<string, unknown>).getUserPreferences = async () => ({});

export default function ProfileDev() {
  return <AuthContext.Provider value={CONTEXT}><ProfilePage /></AuthContext.Provider>;
}
