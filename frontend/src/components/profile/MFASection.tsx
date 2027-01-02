// ============================================
// MFA Section
//
// ProfilePage's Security group: the MFA row (and the page's rows after it),
// the disable or new-codes form as a group of its own under it.
// ============================================

import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { useAuth } from '@/contexts/AuthContext';
import { Copy, Shield, Check } from 'lucide-react';
import Button from '@/components/ui/Button';
import { apiErrorMessage } from '@/utils/errors';
import { copyText } from '@/utils/clipboard';
import { BACKUP_CODE_COUNT } from '@/constants/accountLimits';
import { Row, RowGroup } from '@/components/ui/Row';
import { FIELD, SettingsField } from '@/components/ui/SettingsBlocks';
import PasswordInput from '@/components/profile/PasswordInput';
import { useRowMenu } from '@/components/campaign/panelList';
import ScenesMenu from '@/components/campaign/ScenesMenu';
import { EndMore, facts } from '@/components/common/rowParts';

// ============================================
// Inline Disable Form
// ============================================

function DisableForm({ onClose }: { onClose: () => void }) {
  const { disableMFA, user } = useAuth();
  const [password, setPassword] = useState('');
  const [token, setToken] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);

  const isAdmin = user?.platformRole === 'ADMIN';

  if (isAdmin) {
    return <p className="text-sm text-ink-muted">Admin accounts are required to keep two-factor authentication enabled and cannot disable it.</p>;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!password || !token) {
      setError('Password and authentication code are required.');
      return;
    }
    try {
      setSubmitting(true);
      await disableMFA(password, token);
      setSuccess(true);
      setTimeout(onClose, 1500);
    } catch (err) {
      setError(apiErrorMessage(err) || 'Failed to disable two-factor authentication.');
    } finally {
      setSubmitting(false);
    }
  };

  if (success) {
    return <p role="status" className="text-sm text-success-ink">Two-factor authentication disabled.</p>;
  }

  return (
    <form onSubmit={handleSubmit}>
      {error && <p role="alert" className="pb-6 text-sm text-danger-ink">{error}</p>}
      <SettingsField label="Current password" htmlFor="mfa-disable-password">
        <PasswordInput
          id="mfa-disable-password"
          what="current password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          disabled={submitting}
          placeholder="Enter your password"
          autoComplete="current-password"
        />
      </SettingsField>
      <SettingsField label="Authentication code" htmlFor="mfa-disable-code">
        <input
          id="mfa-disable-code"
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          maxLength={6}
          value={token}
          onChange={(e) => setToken(e.target.value.replace(/[^0-9]/g, ''))}
          disabled={submitting}
          className={`input-field ${FIELD}`}
          placeholder="000000"
          autoComplete="one-time-code"
        />
      </SettingsField>
      <div className="flex gap-2 pt-4 *:flex-1">
        <Button type="button" onClick={onClose} disabled={submitting} variant="soft">Cancel</Button>
        <Button type="submit" variant="soft" loading={submitting} disabled={!password || token.length !== 6} className={password && token.length === 6 ? 'text-danger-ink!' : ''}>
          {submitting ? 'Disabling' : 'Disable two-factor'}
        </Button>
      </div>
    </form>
  );
}

// ============================================
// Inline Regenerate Form
// ============================================

function RegenerateForm({ onClose }: { onClose: () => void }) {
  const { refreshUser } = useAuth();
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [newCodes, setNewCodes] = useState<string[]>([]);
  /** What the last press of Copy all did; a failure stays until the next press. */
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!password) {
      setError('Password is required.');
      return;
    }
    try {
      setSubmitting(true);
      // Call authService directly via api
      const { api } = await import('@/services/api');
      const result = await api.mfaRegenerateBackupCodes(password);
      setNewCodes(result.backupCodes);
      // The count of codes left, shown beside Enabled, starts again.
      void refreshUser();
    } catch (err) {
      setError(apiErrorMessage(err) || 'Failed to regenerate backup codes.');
    } finally {
      setSubmitting(false);
    }
  };

  const copyAll = async () => {
    const copied = await copyText(newCodes.join('\n'));
    setCopyState(copied ? 'copied' : 'failed');
    if (copied) setTimeout(() => setCopyState('idle'), 2000);
  };

  if (newCodes.length > 0) {
    return (
      <div>
        <p className="pb-6 text-sm text-warning-ink">Your old codes are now invalid. Save these new codes securely.</p>
        <div className="grid grid-cols-2 gap-y-3 rounded-xl bg-surface-dark px-4 py-4 text-center">
          {newCodes.map((code, i) => (
            <code key={i} className="font-mono text-sm text-ink">{code}</code>
          ))}
        </div>
        {copyState === 'failed' && <p role="status" className="pt-3 text-sm text-danger-ink">Copy failed. Select the codes and copy them by hand.</p>}
        <div className="flex flex-col gap-2 pt-4">
          <Button variant="soft" icon={copyState === 'copied' ? Check : Copy} onClick={copyAll}>
            {copyState === 'copied' ? 'Copied' : 'Copy all'}
          </Button>
          <Button onClick={onClose} variant="soft">Done</Button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit}>
      {error && <p role="alert" className="pb-6 text-sm text-danger-ink">{error}</p>}
      <SettingsField label="Current password" htmlFor="mfa-codes-password">
        <PasswordInput
          id="mfa-codes-password"
          what="current password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          disabled={submitting}
          placeholder="Enter your password"
          autoComplete="current-password"
        />
      </SettingsField>
      <div className="flex gap-2 pt-4 *:flex-1">
        <Button type="button" onClick={onClose} disabled={submitting} variant="soft">Cancel</Button>
        <Button type="submit" variant="soft-accent" loading={submitting} disabled={!password}>
          {submitting ? 'Regenerating' : 'Regenerate'}
        </Button>
      </div>
    </form>
  );
}

// ============================================
// MFA Section (main export)
// ============================================

export default function MFASection({ children }: { children?: ReactNode }) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [activeForm, setActiveForm] = useState<'disable' | 'regenerate' | null>(null);
  const { menu, setMenu, toggleMenu, handlers } = useRowMenu(true);

  const isEnabled = user?.mfaEnabled ?? false;
  const isAdmin = user?.platformRole === 'ADMIN';
  const left = user?.mfaBackupCodesRemaining;

  return (
    <>
      <RowGroup title="Security" icon={Shield} headAs="h2" {...handlers}>
        <Row
          data-menu={isEnabled ? 'mfa' : undefined}
          title={<span role="heading" aria-level={3}>Two-factor authentication</span>}
          line={(
            <>
              {isEnabled
                ? facts(
                  <span className="font-semibold text-ink">Enabled</span>,
                  typeof left === 'number' && (
                    <span className={left <= 3 ? 'font-semibold text-warning-ink' : undefined}>
                      {left} of {BACKUP_CODE_COUNT} backup codes left
                    </span>
                  ),
                )
                : 'Not enabled'}
              {isAdmin && (
                <span className="row-line block">
                  {isEnabled ? 'Required for admin accounts and cannot be disabled.' : 'Admin accounts must turn it on within 7 days.'}
                </span>
              )}
            </>
          )}
          trailing={isEnabled
            ? <EndMore name="two-factor authentication" menuKey="mfa" open={menu !== null} onPress={toggleMenu} />
            : <Button onClick={() => navigate('/auth/mfa-setup')} variant="soft-accent" className="touch-hit h-10!">Enable</Button>}
        />
        {children}
      </RowGroup>

      {activeForm && (
        <RowGroup title={activeForm === 'disable' ? 'Disable two-factor' : 'New backup codes'} icon={Shield} headAs="h2">
          {activeForm === 'disable'
            ? <DisableForm onClose={() => setActiveForm(null)} />
            : <RegenerateForm onClose={() => setActiveForm(null)} />}
        </RowGroup>
      )}

      {menu && (
        <ScenesMenu
          key={`${menu.key}:${menu.rect.left}:${menu.rect.top}`}
          label="More for two-factor authentication"
          sheetTitle="Two-factor authentication"
          asPanel
          items={[
            { kind: 'command', id: 'codes', label: 'New backup codes', run: () => setActiveForm('regenerate') },
            ...(isAdmin ? [] : [{ kind: 'command' as const, id: 'disable', label: 'Disable two-factor', tone: 'danger' as const, run: () => setActiveForm('disable') }]),
          ]}
          opened={menu}
          align={menu.align}
          onClose={() => setMenu(null)}
        />
      )}
    </>
  );
}
