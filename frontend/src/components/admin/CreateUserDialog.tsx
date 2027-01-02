// Added for Mistwarden on 2027-01-01: out of UsersTab, so a campaign's Invite player opens the same window.
/**
 * An administrator makes an account: with a temporary password to pass on (`create`), or by an emailed link the person
 * chooses their own password with (`invite`). What is passed on by hand is shown with the address to open.
 */

import { useState } from 'react';
import { Check, Copy, Mail, UserPlus } from 'lucide-react';
import { useToast } from '@/contexts/ToastContext';
import { adminService } from '@/services/admin.service';
import type { User } from '@/types';
import { apiErrorMessage } from '@/utils/errors';
import { copyText } from '@/utils/clipboard';
import { cn } from '@/utils/cn';
import Button from '@/components/ui/Button';
import Modal, { DIALOG_ACTIONS, ModalLead } from '@/components/ui/Modal';
import { FieldLabel } from '@/components/ui/SettingsBlocks';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import { Input } from '@/components/ui/Input';
import { useUnsaved } from '@/components/common/useUnsaved';

export const SHOWN_ONCE = 'Share this temporary password securely. It is shown only once, and they will be asked to change it at their first sign-in.';

/** A value to pass on, in a well with its Copy button. */
export function CopyBox({ value, what, small = false }: { value: string; /** What it is, in the sentence said when copying fails: "password". */ what: string; small?: boolean }) {
  const { showToast } = useToast();
  const [done, setDone] = useState(false);
  // copyText also works over plain HTTP, where navigator.clipboard is missing.
  const copy = async () => {
    if (await copyText(value)) {
      setDone(true);
      setTimeout(() => setDone(false), 2000);
    } else {
      showToast(`Could not copy the ${what}. Select it and copy it yourself.`, 'warning');
    }
  };
  return (
    <div className="flex items-center gap-2 rounded-ui bg-surface-dark p-2 pl-4">
      <code className={cn('min-w-0 flex-1 font-mono break-all text-ink select-all', small ? 'text-base' : 'text-xl')}>{value}</code>
      <Button variant="soft" icon={done ? Check : Copy} aria-label={`${done ? 'Copied' : 'Copy'} ${what}`} onClick={() => void copy()}>{done ? 'Copied' : 'Copy'}</Button>
    </div>
  );
}

interface CreateUserDialogProps {
  open: boolean;
  mode: 'create' | 'invite';
  /** Whether the server sends email: a new account's details then go out by themselves. */
  smtp: boolean;
  onClose: () => void;
  onCreated: (user: User) => void;
  /** What to do once the account stands. */
  next?: string;
}

export default function CreateUserDialog({ open, mode, smtp, onClose, onCreated, next = 'Next: invite them in the campaign.' }: CreateUserDialogProps) {
  const [form, setForm] = useState({ email: '', displayName: '', platformRole: 'USER' });
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState<{ email: string; password: string } | null>(null);
  // Said after an invitation, or an account whose details were emailed.
  const [success, setSuccess] = useState('');

  const close = () => {
    setForm({ email: '', displayName: '', platformRole: 'USER' });
    setError('');
    setCreated(null);
    setSuccess('');
    onClose();
  };

  const unsaved = useUnsaved(open && !success && !created && (form.email !== '' || form.displayName !== ''), close, { busy: creating });

  const create = async () => {
    setCreating(true);
    setError('');
    try {
      const payload = {
        email: form.email.trim(),
        displayName: form.displayName.trim() || undefined,
        platformRole: form.platformRole,
      };
      if (mode === 'invite') {
        const { user, expiresInDays } = await adminService.inviteUser(payload);
        setSuccess(`Invitation sent to ${user.email}. The link expires in ${expiresInDays} days.`);
        onCreated(user);
      } else {
        const { user, emailSent, temporaryPassword } = await adminService.createUser(payload);
        // The user has their password by email; the admin doesn't need it.
        if (emailSent) setSuccess(`User created. Sign-in details were emailed to ${user.email}.`);
        else setCreated({ email: user.email, password: temporaryPassword ?? '' });
        onCreated(user);
      }
    } catch (err: unknown) {
      setError(apiErrorMessage(err) ?? (mode === 'invite' ? 'Failed to send invitation.' : 'Failed to create user.'));
    } finally {
      setCreating(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={unsaved.close}
      title={mode === 'invite' ? 'Invite user' : 'Create user'}
      icon={mode === 'invite' ? Mail : UserPlus}
      closeDisabled={!!created || creating}
    >
      {unsaved.dialog}
      {success ? (
        /* Invited, or created with the details emailed: no password to show */
        <>
          <p role="status" className="text-sm text-ink">{success}</p>
          <p className="mt-2 text-sm text-ink-muted">
            {mode === 'invite'
              ? 'They choose their own password, so no one else ever sees it.'
              : 'They are asked to replace the temporary password at their first sign-in.'}
          </p>
          <p className="mt-2 text-sm text-ink-muted">{next}</p>
          <Button variant="primary" className="mt-4 w-full" onClick={close}>Done</Button>
        </>
      ) : created ? (
        <>
          <ModalLead>{SHOWN_ONCE}</ModalLead>
          <CopyBox value={created.password} what="password" />
          <p className="mt-4 mb-3 text-sm text-ink-muted">They open this address and sign in as {created.email}.</p>
          <CopyBox value={window.location.origin} what="address" small />
          <p className="mt-4 text-sm text-ink">{next}</p>
          <Button variant="primary" className="mt-4 w-full" onClick={close}>Done</Button>
        </>
      ) : (
        <>
          <ModalLead>
            {mode === 'invite'
              ? 'They receive an email with a link to choose their own password. No password is created, so nobody else ever sees one.'
              : smtp
                ? 'A temporary password is generated and emailed to them. They must replace it before they can use the account.'
                : 'A temporary password is generated for you to pass on. They must replace it before they can use the account.'}
          </ModalLead>
          {error && <p role="alert" className="mb-3 text-sm text-danger-ink">{error}</p>}
          <FieldLabel htmlFor="create-user-email">Email</FieldLabel>
          <Input id="create-user-email" type="email" className="mt-3 h-11 text-base" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} placeholder="new.player@example.org" data-autofocus />
          <FieldLabel htmlFor="create-user-name" className="mt-6">Display name <span className="font-normal text-ink-muted">(optional)</span></FieldLabel>
          <Input id="create-user-name" className="mt-3 h-11 text-base" value={form.displayName} onChange={(e) => setForm((f) => ({ ...f, displayName: e.target.value }))} placeholder="Defaults to email username" maxLength={50} />
          <div className="mt-6">
            <ChoiceSegments label="Role" value={form.platformRole} options={[['USER', 'User'], ['ADMIN', 'Admin']] as const} onChange={(platformRole) => setForm((f) => ({ ...f, platformRole }))} />
          </div>
          <div className={cn(DIALOG_ACTIONS, 'pt-4')}>
            <Button variant="soft" onClick={unsaved.close} disabled={creating}>Cancel</Button>
            <Button variant="primary" onClick={() => void create()} loading={creating} disabled={creating || !form.email.trim()}>
              {mode === 'invite' ? 'Send invitation' : 'Create user'}
            </Button>
          </div>
        </>
      )}
    </Modal>
  );
}
