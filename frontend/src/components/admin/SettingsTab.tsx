// Added for Mistwarden on 2026-12-25: the Settings tab of the Admin page, out of pages/AdminPage.
/** The server's settings, and what its environment variables set, read only. */

import { useState, useEffect, type Dispatch, type SetStateAction } from 'react';
import { Clock, Mail, Settings, Upload } from 'lucide-react';
import { useToast } from '@/contexts/ToastContext';
import { useTheme } from '@/contexts/ThemeContext';
import { adminService } from '@/services/admin.service';
import type { AdminSystemSettings, AdminServerConfig, ServerUploadLimits } from '@/types';
import { apiErrorMessage } from '@/utils/errors';
import { formatDuration, formatFileSize } from '@/utils/format';
import { cn } from '@/utils/cn';
import Button from '@/components/ui/Button';
import { Row, RowGroup } from '@/components/ui/Row';
import { OnOff, SettingsField, SettingsRow } from '@/components/ui/SettingsBlocks';
import { GHOST_IN_ROW, Input, Select } from '@/components/ui/Input';
import SheetFormPanel from './SheetFormPanel';
import SettingsLoadFailed from './SettingsLoadFailed';
import { ADMIN_SIZES, LoadingRows } from './adminShared';
import { PartsLine } from '@/components/ui/TermParts';

/**
 * Body size a reverse proxy must accept: the largest upload limit plus a few MB
 * of multipart overhead (mirrors UPLOAD_OVERHEAD_BYTES in the backend).
 */
function requiredProxyBodyMB(uploadLimits: ServerUploadLimits): number {
  const largest = Math.max(...Object.values(uploadLimits));
  return Math.ceil((largest + 5 * 1024 * 1024) / (1024 * 1024));
}


interface SettingsTabProps {
  active: boolean;
  settings: AdminSystemSettings | null;
  setSettings: Dispatch<SetStateAction<AdminSystemSettings | null>>;
  settingsLoading: boolean;
  settingsLoadError: string;
  onRetry: () => void;
  serverConfig: AdminServerConfig | null;
  configLoading: boolean;
}

export default function SettingsTab({ active, settings, setSettings, settingsLoading, settingsLoadError, onRetry, serverConfig, configLoading }: SettingsTabProps) {
  const { showToast } = useToast();
  const { refreshAppearance } = useTheme();
  const [settingsForm, setSettingsForm] = useState({
    instanceName: '',
    allowRegistration: false,
    requireAdminApproval: true,
    inviteLinksCreateAccounts: true,
    usersCreateCampaigns: true,
  });
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsError, setSettingsError] = useState('');
  // Why the settings could not be loaded. Until they are, the Settings and
  const [smtpTesting, setSmtpTesting] = useState(false);
  const [smtpTestResult, setSmtpTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  // Fill the form when the settings arrive.
  useEffect(() => {
    if (!settings) return;
    setSettingsForm({
      instanceName: settings.instanceName,
      allowRegistration: settings.allowRegistration,
      requireAdminApproval: settings.requireAdminApproval,
      inviteLinksCreateAccounts: settings.inviteLinksCreateAccounts,
      usersCreateCampaigns: settings.usersCreateCampaigns,
    });
  }, [settings]);

  const handleSmtpTest = async () => {
    setSmtpTesting(true);
    setSmtpTestResult(null);
    try {
      const message = await adminService.testSmtp();
      setSmtpTestResult({ ok: true, message });
    } catch (err: unknown) {
      const e = err as { response?: { data?: { message?: string } } };
      setSmtpTestResult({ ok: false, message: apiErrorMessage(e) ?? 'Test failed' });
    } finally {
      setSmtpTesting(false);
    }
  };

  // ============================================
  // Backup actions
  // ============================================


  const handleSaveSettings = async () => {
    setSettingsSaving(true);
    setSettingsError('');
    try {
      const updated = await adminService.updateSettings(settingsForm);
      setSettings(updated);
      showToast('Settings saved!', 'success');
      // The instance name is the browser tab's title.
      void refreshAppearance();
    } catch (err: unknown) {
      const e = err as { response?: { data?: { message?: string } } };
      setSettingsError(apiErrorMessage(e) ?? 'Failed to save settings.');
    } finally {
      setSettingsSaving(false);
    }
  };

  // ============================================

  if (!active) return null;

  const mono = (text: string) => <span className="font-mono text-xs break-words">{text}</span>;
  const value = (text: string) => <span className="text-sm whitespace-nowrap text-ink-secondary">{text}</span>;
  const READ_ONLY = 'Read only, set by environment variables.';
  const configLost = (words: string) => <p className="text-sm text-ink-muted">{words}</p>;
  const smtp = serverConfig?.smtp;
  const proxyMB = serverConfig ? requiredProxyBodyMB(serverConfig.uploadLimits) : 0;

  return (
    <div className="md:grid md:grid-cols-2 md:items-start md:gap-x-8">
      <div>
        <RowGroup title="Server" icon={Settings} headAs="h2">
          {settingsLoading && !settings ? (
            <LoadingRows label="Loading settings" />
          ) : !settings ? (
            <SettingsLoadFailed message={settingsLoadError} onRetry={onRetry} />
          ) : (
            <>
              <SettingsField label="Server name" htmlFor="admin-instance-name" hint="Shown in the browser tab and in the emails the server sends." className="fields-mid mb-3">
                <Input id="admin-instance-name" className="h-11 text-base" value={settingsForm.instanceName} maxLength={100} onChange={(e) => setSettingsForm((f) => ({ ...f, instanceName: e.target.value }))} placeholder="Mistwarden" />
              </SettingsField>
              <SettingsRow label="Allow public registration" hint="Anyone can create an account on the registration page." hintId="allowRegistration-help">
                <OnOff label="Allow public registration" checked={settingsForm.allowRegistration} onChange={(v) => setSettingsForm((f) => ({ ...f, allowRegistration: v }))} describedBy="allowRegistration-help" />
              </SettingsRow>
              <SettingsRow label="Require admin approval" hint="New accounts must be approved by an admin before they can sign in." hintId="requireAdminApproval-help">
                <OnOff label="Require admin approval" checked={settingsForm.requireAdminApproval} onChange={(v) => setSettingsForm((f) => ({ ...f, requireAdminApproval: v }))} describedBy="requireAdminApproval-help" />
              </SettingsRow>
              <SettingsRow label="Invitation links may create accounts" hint="A new player with a DM's invitation link can create an account even while public registration is off." hintId="inviteLinksCreateAccounts-help">
                <OnOff label="Invitation links may create accounts" checked={settingsForm.inviteLinksCreateAccounts} onChange={(v) => setSettingsForm((f) => ({ ...f, inviteLinksCreateAccounts: v }))} describedBy="inviteLinksCreateAccounts-help" />
              </SettingsRow>
              <SettingsRow label="Who can create campaigns" hint="Whoever creates a campaign is its DM. The practice campaign is open to everyone." hintId="usersCreateCampaigns-help">
                <Select
                  aria-label="Who can create campaigns"
                  aria-describedby="usersCreateCampaigns-help"
                  value={settingsForm.usersCreateCampaigns ? 'everyone' : 'admins'}
                  onChange={(e) => setSettingsForm((f) => ({ ...f, usersCreateCampaigns: e.target.value === 'everyone' }))}
                  className={GHOST_IN_ROW}
                >
                  <option value="everyone">Everyone</option>
                  <option value="admins">Admins only</option>
                </Select>
              </SettingsRow>
              {settingsError && <p role="alert" className="mt-3 text-sm text-danger-ink">{settingsError}</p>}
              <Button variant="primary" className="mt-3 h-11 w-full" onClick={() => void handleSaveSettings()} loading={settingsSaving} disabled={settingsSaving}>Save settings</Button>
            </>
          )}
        </RowGroup>

        <RowGroup title="Email" icon={Mail} headAs="h2" note={READ_ONLY}>
          {configLoading ? <LoadingRows label="Loading server configuration" count={1} /> : !smtp ? configLost('Could not load the email settings.') : (
            <>
              <Row
                title={smtp.configured ? 'Configured' : 'Not configured'}
                line={smtp.configured
                  ? <PartsLine spoken parts={[`${smtp.host}:${smtp.port}${smtp.secure ? ' (TLS)' : ' (STARTTLS)'}`, smtp.user].filter(Boolean).map((part) => mono(part as string))} />
                  : <>Set {mono('SMTP_HOST')}, {mono('SMTP_USER')}, and {mono('SMTP_PASS')} in your {mono('.env')} to enable email delivery.</>}
                trailing={value(smtp.configured ? 'Yes' : 'No')}
              />
              {smtp.configured && (
                <>
                  <Button variant="soft" className="mt-2 h-11 w-full" icon={Mail} loading={smtpTesting} disabled={smtpTesting} onClick={() => void handleSmtpTest()}>Send test email</Button>
                  {smtpTestResult && <p role="status" className={cn('mt-3 text-sm', smtpTestResult.ok ? 'text-success-ink' : 'text-danger-ink')}>{smtpTestResult.message}</p>}
                </>
              )}
            </>
          )}
        </RowGroup>

        <RowGroup title="Session timeouts" icon={Clock} headAs="h2" note={READ_ONLY}>
          {configLoading ? <LoadingRows label="Loading server configuration" count={2} /> : !serverConfig ? configLost('Could not load session configuration.') : (
            <>
              <Row title="Session timeout" line={mono('SESSION_MAX_AGE')} trailing={value(formatDuration(serverConfig.sessionTimeoutMs, 'largest'))} />
              <Row title="Remember me" line={mono('REMEMBER_ME_MAX_AGE')} trailing={value(formatDuration(serverConfig.rememberMeTimeoutMs, 'largest'))} />
            </>
          )}
        </RowGroup>
      </div>

      <div>
        <RowGroup
          title="Upload size limits"
          icon={Upload}
          headAs="h2"
          note={serverConfig && (
            <>
              Your reverse proxy must allow requests of at least <strong>{proxyMB}&nbsp;MB</strong>, or larger uploads fail. With the bundled Nginx, set{' '}
              {mono(`NGINX_MAX_BODY_SIZE=${proxyMB}M`)} in {mono('.env')} and run {mono('docker compose up -d')}. Cloudflare&apos;s Free and Pro plans cap requests at 100&nbsp;MB.
            </>
          )}
        >
          {configLoading ? <LoadingRows label="Loading server configuration" /> : !serverConfig ? configLost('Could not load upload limits.') : (
            (Object.entries(serverConfig.uploadLimits) as [string, number][]).map(([type, bytes]) => (
              <Row key={type} title={type.charAt(0) + type.slice(1).toLowerCase()} line={mono(`MAX_${type}_SIZE_MB`)} trailing={value(formatFileSize(bytes, ADMIN_SIZES))} />
            ))
          )}
        </RowGroup>
        <SheetFormPanel />
      </div>
    </div>
  );
}
