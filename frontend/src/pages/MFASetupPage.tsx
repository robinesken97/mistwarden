// Modified for Mistwarden on 2026-11-24: the page shows the night scene behind it.
// ============================================
// MFA Setup Page
//
// Three-step flow:
//   Step 1: Confirm the current password (the server asks for it before it
//           issues a secret)
//   Step 2: Scan QR code → enter 6-digit TOTP to verify
//   Step 3: Save backup codes (shown once)
// ============================================

import { useState, useEffect } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { useAuth } from '@/contexts/AuthContext';
import ServerUnreachablePanel from '@/components/ServerUnreachablePanel';
import { Check, Copy, Loader2, ShieldCheck } from 'lucide-react';
import Button from '@/components/ui/Button';
import { DIALOG_ACTIONS, DIALOG_CARD, DIALOG_HEAD_LINE, DialogHeading } from '@/components/ui/Modal';
import { RowGroup } from '@/components/ui/Row';
import { apiErrorMessage } from '@/utils/errors';
import { copyText } from '@/utils/clipboard';
import { Block } from '@/components/ui/Block';
import { CAP, FIELD, FieldLabel, OnOff, SettingsRow } from '@/components/ui/SettingsBlocks';
import { cn } from '@/utils/cn';

type Step = 'password' | 'scan' | 'backup-codes';

/** What the last press of a Copy button did; 'idle' once its note has gone. */
type CopyState = 'idle' | 'copied' | 'failed';

/** `sample`: the page on a later step with sample data, for the dev page only (/dev/profile?setup=scan). */
export default function MFASetupPage({ sample }: { sample?: { step: Step; qrCodeUrl: string; secret: string; backupCodes: string[] } }) {
  const navigate = useNavigate();
  const { authenticated, loading, serverUnreachable, retryAuthCheck, setupMFA, completeMFASetup } = useAuth();

  // Setup data
  const [qrCodeUrl, setQrCodeUrl] = useState(sample?.qrCodeUrl ?? '');
  const [secret, setSecret] = useState(sample?.secret ?? '');
  const [backupCodes, setBackupCodes] = useState<string[]>(sample?.backupCodes ?? []);

  // UI state
  const [step, setStep] = useState<Step>(sample?.step ?? 'password');
  const [password, setPassword] = useState('');
  const [starting, setStarting] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const [token, setToken] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [tokenError, setTokenError] = useState('');
  const [secretCopy, setSecretCopy] = useState<CopyState>('idle');
  const [codesCopy, setCodesCopy] = useState<CopyState>('idle');
  const [codesAcknowledged, setCodesAcknowledged] = useState(false);

  // The backup codes exist only on this page once two-factor authentication
  // is on, so leaving before they are marked saved asks first.
  const codesUnsaved = step === 'backup-codes' && !codesAcknowledged;
  useEffect(() => {
    if (!codesUnsaved) return undefined;
    const askFirst = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      // Older browsers show the dialog only when this is set.
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', askFirst);
    return () => window.removeEventListener('beforeunload', askFirst);
  }, [codesUnsaved]);

  // ============================================
  // Handlers
  // ============================================

  const handleStart = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError('');

    if (!password) {
      setPasswordError('Enter your current password');
      return;
    }

    try {
      setStarting(true);
      const data = await setupMFA(password);
      setQrCodeUrl(data.qrCodeUrl);
      setSecret(data.secret);
      setPassword('');
      setStep('scan');
    } catch (err) {
      setPasswordError(apiErrorMessage(err) || 'Failed to start the two-factor setup.');
    } finally {
      setStarting(false);
    }
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setTokenError('');

    if (token.length !== 6) {
      setTokenError('Code must be 6 digits.');
      return;
    }

    try {
      setVerifying(true);
      const result = await completeMFASetup(token);
      setBackupCodes(result.backupCodes);
      setStep('backup-codes');
    } catch (err) {
      setTokenError(apiErrorMessage(err) || 'Invalid code. Please try again.');
    } finally {
      setVerifying(false);
    }
  };

  // A failed copy stays on screen until the next press: the codes are shown
  // once, and the person has to know to copy them by hand.
  const copySecret = async () => {
    const copied = await copyText(secret);
    setSecretCopy(copied ? 'copied' : 'failed');
    if (copied) setTimeout(() => setSecretCopy('idle'), 2000);
  };

  const copyBackupCodes = async () => {
    const copied = await copyText(backupCodes.join('\n'));
    setCodesCopy(copied ? 'copied' : 'failed');
    if (copied) setTimeout(() => setCodesCopy('idle'), 2000);
  };

  const handleDone = () => {
    navigate('/profile');
  };

  // ============================================
  // Render
  // ============================================

  // Wait for the sign-in check a page load starts before deciding: a reload
  // during setup went to the sign-in page, and on to the dashboard, before it
  // had answered.
  if (loading && serverUnreachable) return <ServerUnreachablePanel onRetry={retryAuthCheck} />;
  if (loading) {
    return (
      <div className="min-h-page flex items-center justify-center" aria-live="polite">
        <Loader2 className="w-8 h-8 text-brand-ink animate-spin" aria-label="Loading" />
      </div>
    );
  }

  if (!authenticated) {
    return <Navigate to="/auth/login" replace />;
  }

  return (
    <div className="min-h-page flex items-center justify-center px-4 py-6">
      {/* The dialogs' own card and head (approved sketch anmelden-sicherheit 4 to 6). */}
      <div data-narrow="" className={cn(DIALOG_CARD, 'w-full max-w-md border-float-edge bg-surface p-u16')}>
        <div data-modal-head-box="" className={DIALOG_HEAD_LINE}>
          <DialogHeading
            icon={ShieldCheck}
            title="Set up two-factor authentication"
            subtitle={step === 'backup-codes' ? 'Two-factor authentication is on.' : 'Add an extra layer of security to your account.'}
          />
        </div>

        {/* ── Step 1: Confirm the password ── */}
        {step === 'password' && (
          <form onSubmit={handleStart} className="space-y-4 pt-4">
            <p className={cn('text-sm text-ink-muted', CAP)}>
              Enter your current password to begin. This stops anyone else who has your
              account open from setting up an authenticator of their own.
            </p>
            {/* 24 above a field's label, 16 everywhere else (the sketch). */}
            <Block className="pt-2">
              <FieldLabel htmlFor="mfa-setup-password">Current password</FieldLabel>
              <input
                id="mfa-setup-password"
                type="password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setPasswordError('');
                }}
                disabled={starting}
                className={cn('input-field', FIELD, passwordError && 'border-danger/60 focus:ring-danger')}
                autoFocus
                autoComplete="current-password"
              />
              {passwordError && (
                <p className={cn('text-sm text-danger-ink', CAP)}>{passwordError}</p>
              )}
            </Block>

            <div className={DIALOG_ACTIONS}>
              <Button type="button" variant="soft" onClick={() => navigate('/profile')} disabled={starting}>
                Cancel
              </Button>
              <Button type="submit" variant={password ? 'soft-accent' : 'soft'} disabled={!password} loading={starting}>
                Continue
              </Button>
            </div>
          </form>
        )}

        {/* ── Step 2: Scan QR code ── */}
        {step === 'scan' && (
          <div className="space-y-4 pt-4">
            <ol className={cn('list-decimal space-y-1 pl-5 text-sm text-ink-muted', CAP)}>
              <li>Install an authenticator app (Google Authenticator, Authy, etc.).</li>
              <li>Scan the QR code below, or enter the secret key manually.</li>
              <li>Enter the 6-digit code from your app to verify.</li>
            </ol>

            <div className="flex justify-center">
              <div className="inline-block rounded-md bg-white p-2">
                <img src={qrCodeUrl} alt="Two-factor QR code" className="h-48 w-48" />
              </div>
            </div>

            <Block>
              <FieldLabel as="div">Manual entry key</FieldLabel>
              <div className={cn('input-field flex items-center gap-2 py-0! pr-1!', FIELD)}>
                <code className={cn('flex min-w-0 flex-1 flex-wrap gap-x-2 py-2 font-mono text-base text-ink', CAP)}>
                  {/* Groups of four that wrap whole, to be typed by hand. The copy button takes the key without the gaps. */}
                  {secret.match(/.{1,4}/g)?.map((group, i) => <span key={i} className="whitespace-nowrap">{group}</span>)}
                </code>
                <Button
                  type="button"
                  variant="ghost"
                  iconOnly
                  icon={secretCopy === 'copied' ? Check : Copy}
                  onClick={copySecret}
                  aria-label="Copy secret"
                  title="Copy secret"
                />
              </div>
              {secretCopy === 'failed' && (
                <p role="status" className={cn('text-sm text-danger-ink', CAP)}>
                  Copy failed. Select the key and copy it by hand.
                </p>
              )}
            </Block>

            <form onSubmit={handleVerify} className="space-y-4 pt-2">
              <Block>
                <FieldLabel htmlFor="mfa-setup-code">Authentication code</FieldLabel>
                <input
                  id="mfa-setup-code"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={6}
                  value={token}
                  onChange={(e) => {
                    setToken(e.target.value.replace(/[^0-9]/g, ''));
                    setTokenError('');
                  }}
                  placeholder="000000"
                  className={cn('input-field', FIELD, tokenError && 'border-danger/60 focus:ring-danger')}
                  autoFocus
                  autoComplete="one-time-code"
                />
                {tokenError && (
                  <p className={cn('text-sm text-danger-ink', CAP)}>{tokenError}</p>
                )}
              </Block>

              <div className={DIALOG_ACTIONS}>
                <Button type="button" variant="soft" onClick={() => navigate('/profile')} disabled={verifying}>
                  Cancel
                </Button>
                <Button type="submit" variant={token.length === 6 ? 'soft-accent' : 'soft'} disabled={token.length !== 6} loading={verifying}>
                  Verify and enable
                </Button>
              </div>
            </form>
          </div>
        )}

        {/* ── Step 3: Backup codes ── */}
        {step === 'backup-codes' && (
          <div className="space-y-4 pt-4">
            <p className={cn('text-sm text-ink-muted', CAP)}>
              <span className="font-semibold text-ink">Save these backup codes now.</span> They will not
              be shown again. Each code can only be used once to access your account if you lose
              your authenticator device.
            </p>

            <RowGroup title="Backup codes" count="10 single-use">
              <div className="grid grid-cols-2 gap-y-3 text-center">
                {backupCodes.map((code, i) => (
                  <code key={i} className={cn('font-mono text-sm text-ink', CAP)}>{code}</code>
                ))}
              </div>
            </RowGroup>

            <Button variant="soft" className="w-full" icon={codesCopy === 'copied' ? Check : Copy} onClick={copyBackupCodes}>
              {codesCopy === 'copied' ? 'Copied!' : 'Copy all'}
            </Button>
            {codesCopy === 'failed' && (
              <p role="status" className="text-sm text-danger-ink">
                Copy failed. Select the codes and copy them by hand.
              </p>
            )}

            <SettingsRow bare label="I have saved my backup codes in a secure location">
              <OnOff label="I have saved my backup codes in a secure location" checked={codesAcknowledged} onChange={setCodesAcknowledged} />
            </SettingsRow>

            <Button variant={codesAcknowledged ? 'soft-accent' : 'soft'} onClick={handleDone} disabled={!codesAcknowledged} className="w-full">
              Done, return to profile
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
