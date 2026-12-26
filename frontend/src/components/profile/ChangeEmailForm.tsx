// ============================================
// Change Email
//
// The Email row of ProfilePage > Profile information; its form stands in the row's place.
// The server asks for the current password, refuses an address another
// account has, tells the old address when it can send email, and caps the
// attempts an hour; its refusals are shown as they come.
// ============================================

import { useEffect, useId, useRef, useState } from 'react';
import Button from '@/components/ui/Button';
import { Row } from '@/components/ui/Row';
import { FIELD, SettingsField } from '@/components/ui/SettingsBlocks';
import { profileService } from '@/services/profile.service';
import { apiErrorMessage } from '@/utils/errors';
import { isValidEmail, MAX_EMAIL_LENGTH } from '@/utils/validation';

interface ChangeEmailFormProps {
  userId: string;
  currentEmail: string;
  /** Whether this server sends email; undefined while that is not known. */
  sendsEmail: boolean | undefined;
  /** Called once the address has changed, to read the account again. */
  onChanged: () => Promise<void> | void;
  /** The form stands alone in its group: the page hides the rows around it. */
  onOpenChange?: (open: boolean) => void;
}

/** What the form says about the notice to the old address. */
function noticeText(sendsEmail: boolean | undefined, currentEmail: string): string {
  if (sendsEmail === true) return `A notice that the address changed goes to ${currentEmail}.`;
  if (sendsEmail === false) return 'This server does not send email, so no notice goes to your current address.';
  return 'If this server sends email, a notice that the address changed goes to your current address.';
}

export default function ChangeEmailForm({ userId, currentEmail, sendsEmail, onChanged, onOpenChange }: ChangeEmailFormProps) {
  const [open, setOpen] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [password, setPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const openButtonRef = useRef<HTMLButtonElement>(null);
  const emailInputRef = useRef<HTMLInputElement>(null);
  const returnFocus = useRef(false);
  const successTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const emailId = useId();
  const passwordId = useId();
  const noticeId = useId();

  useEffect(() => () => {
    if (successTimer.current) clearTimeout(successTimer.current);
  }, []);

  // Closing the form puts the focus back on the button that opened it.
  useEffect(() => {
    if (!open && returnFocus.current) {
      returnFocus.current = false;
      openButtonRef.current?.focus();
    }
  }, [open]);

  const show = (next: boolean) => {
    setOpen(next);
    onOpenChange?.(next);
  };

  const close = () => {
    returnFocus.current = true;
    show(false);
    setNewEmail('');
    setPassword('');
    setError('');
  };

  // A refusal leaves the focus on the address, where the fix usually is; the
  // submit button it was on is disabled while the request runs.
  const refuse = (message: string) => {
    setError(message);
    emailInputRef.current?.focus();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const address = newEmail.trim();
    if (!isValidEmail(address)) {
      refuse('Enter a valid email address.');
      return;
    }
    if (address.toLowerCase() === currentEmail.toLowerCase()) {
      refuse('That is already your email address.');
      return;
    }

    setSaving(true);
    try {
      const updated = await profileService.changeEmail(userId, address, password);
      await onChanged();
      close();
      setSuccess(`Email changed to ${updated.email}.`);
      if (successTimer.current) clearTimeout(successTimer.current);
      successTimer.current = setTimeout(() => setSuccess(''), 6000);
    } catch (err) {
      refuse(apiErrorMessage(err) || 'Failed to change email.');
    } finally {
      setSaving(false);
    }
  };

  // Escape cancels as Cancel does, and like Cancel not while the change is
  // being sent.
  const handleKeyDown = (e: React.KeyboardEvent<HTMLFormElement>) => {
    if (e.key !== 'Escape' || e.nativeEvent.isComposing || saving) return;
    e.preventDefault();
    close();
  };

  const formElement = (
    <form onSubmit={handleSubmit} onKeyDown={handleKeyDown} noValidate>
      <p id={noticeId} className="pb-6 text-sm text-ink-muted">{noticeText(sendsEmail, currentEmail)}</p>
      {error && <p role="alert" className="pb-6 text-sm text-danger-ink">{error}</p>}
      <SettingsField label="New email address" htmlFor={emailId}>
        <input
          ref={emailInputRef}
          id={emailId}
          type="email"
          value={newEmail}
          onChange={(e) => setNewEmail(e.target.value)}
          maxLength={MAX_EMAIL_LENGTH}
          className={`input-field ${FIELD}`}
          autoComplete="email"
          aria-describedby={noticeId}
          autoFocus
        />
      </SettingsField>
      <SettingsField label="Current password" htmlFor={passwordId}>
        <input
          id={passwordId}
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className={`input-field ${FIELD}`}
          autoComplete="current-password"
        />
      </SettingsField>
      <div className="flex gap-2 pb-3 pt-4 *:flex-1">
        <Button type="button" variant="soft" onClick={close} disabled={saving}>
          Cancel
        </Button>
        <Button type="submit" variant={newEmail.trim() && password ? 'soft-accent' : 'soft'} loading={saving} disabled={!newEmail.trim() || !password}>
          {saving ? 'Changing' : 'Change email'}
        </Button>
      </div>
    </form>
  );

  return (
    // data-row: the hairline to the rows around it, with the announcement inside.
    <div data-row="">
      {/* Always on the page, so a screen reader announces the text when it
          is set, in the same moment the form closes. */}
      <p role="status" className={success ? 'pt-3 text-sm text-success-ink' : 'sr-only'}>{success}</p>
      {open ? formElement : (
        <Row
          title="Email"
          line={<span className="break-all">{currentEmail}</span>}
          trailing={(
            <Button ref={openButtonRef} type="button" variant="soft" className="h-10! touch-hit" onClick={() => { setSuccess(''); show(true); }}>
              Change
            </Button>
          )}
        />
      )}
    </div>
  );
}
