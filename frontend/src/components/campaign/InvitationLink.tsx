// Added for Mistwarden on 2027-01-01.
/**
 * The invitation link of the Invite player window: one link for each campaign,
 * with Copy and a QR code, how long it is valid, for how many, how many have
 * joined with it, and Turn off.
 *
 * The server keeps only a hash of the link, so its address is here from the
 * moment it is made until the window closes. Later the window says that a link
 * is live, and a new one can be made to copy.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Copy, Link2 } from 'lucide-react';
import { useNavigate } from 'react-router';
import { useAuth } from '@/contexts/AuthContext';
import { api } from '@/services/api';
import type { InviteLinkState, MadeInviteLink } from '@/types';
import { PlatformRole } from '@/types/user.types';
import { Button, Hint, Input, Select } from '@/components/ui';
import { BlockRows } from '@/components/ui/Block';
import { RowGroup } from '@/components/ui/Row';
import { SettingsRow } from '@/components/ui/SettingsBlocks';
import { copyText } from '@/utils/clipboard';
import { apiErrorMessage } from '@/utils/errors';
import { dayText } from '@/utils/format';
import { inviteLinkCount } from '@/utils/inviteLinkText';
import { GHOST_IN_ROW } from './map/cardParts';

const DAYS = [1, 7, 30] as const;
const DEFAULT_DAYS = 7;
const MAX_PEOPLE = 20;
const DEFAULT_PEOPLE = 6;

/** How often the count is read again while the window is open. */
const RECOUNT_MS = 10_000;

export default function InvitationLink({ campaignId, onMade, onAccounts }: {
  campaignId: string;
  onMade?: () => void;
  /** Told whether the link lets somebody create an account. */
  onAccounts?: (canCreate: boolean) => void;
}) {
  const navigate = useNavigate();
  const { user } = useAuth();
  /** undefined until it has been read. */
  const [link, setLink] = useState<InviteLinkState | null | undefined>(undefined);
  const [waiting, setWaiting] = useState(0);
  /** Whether the server lets somebody with the link create an account. */
  const [accounts, setAccounts] = useState(true);
  const [made, setMade] = useState<MadeInviteLink | null>(null);
  const [days, setDays] = useState<number>(DEFAULT_DAYS);
  const [people, setPeople] = useState(DEFAULT_PEOPLE);
  const [busy, setBusy] = useState<'make' | 'end' | null>(null);
  const [copied, setCopied] = useState<'copied' | 'failed' | null>(null);
  const [error, setError] = useState('');
  const boxRef = useRef<HTMLDivElement>(null);
  // A phone's window is lower than the link and its QR code: bring them into sight once they are there.
  const madeAt = made?.link.createdAt;
  useEffect(() => {
    if (madeAt) boxRef.current?.scrollIntoView?.({ block: 'start' });
  }, [madeAt]);

  const read = useCallback(async (live: () => boolean) => {
    try {
      const { link: state, waiting: count, canCreateAccount } = await api.getInviteLink(campaignId);
      if (!live()) return;
      setWaiting(count);
      setAccounts(canCreateAccount);
      onAccounts?.(canCreateAccount);
      setLink(state);
      // Turned off or replaced from elsewhere: the address here is no longer the link.
      setMade((m) => (m && m.link.createdAt !== state?.createdAt ? null : m));
    } catch (err) {
      if (live()) setError(apiErrorMessage(err) || 'Could not read the invitation link.');
    }
  }, [campaignId, onAccounts]);

  useEffect(() => {
    // Not while one is being made or ended: the answer would be the state before.
    if (busy) return;
    let current = true;
    const again = () => void read(() => current);
    again();
    const timer = setInterval(again, RECOUNT_MS);
    return () => { current = false; clearInterval(timer); };
  }, [read, busy]);

  const run = async (what: 'make' | 'end') => {
    setBusy(what);
    setError('');
    setCopied(null);
    try {
      if (what === 'make') {
        const next = await api.createInviteLink(campaignId, days, people);
        setMade(next);
        setLink(next.link);
        onMade?.();
      } else {
        await api.endInviteLink(campaignId);
        setMade(null);
        setLink(null);
      }
    } catch (err) {
      setError(apiErrorMessage(err) || (what === 'make' ? 'Could not make the link.' : 'Could not turn the link off.'));
    } finally {
      setBusy(null);
    }
  };

  const isAdmin = user?.platformRole === PlatformRole.ADMIN;
  const usedUp = !!link && link.uses >= link.maxUses;

  return (
    <div ref={boxRef} className="-mt-4 shrink-0">
      <RowGroup title="Invitation link" icon={Link2} note={made
        ? `Send the link to your players, or let them scan the code with their phone's camera.${accounts ? '' : ' They need an account: the link creates none on this server.'} Neither is shown again once this window closes.`
        : accounts
          ? 'Anyone with the link can join as a player, with an account or by creating one. A campaign has one link at a time.'
          : 'Anyone who has an account can join as a player with the link. It creates no accounts on this server. A campaign has one link at a time.'}>
        {link && (
          <div className="mt-6 flex flex-col gap-4">
            {made && (
              <>
                <div className="flex gap-2">
                  <Input readOnly aria-label="Link address" value={made.url} onFocus={(e) => e.currentTarget.select()} className="h-11 min-w-0 flex-1 rounded-[10px]! bg-canvas! text-base" />
                  <Button type="button" variant="soft-accent" icon={copied === 'copied' ? Check : Copy} className="shrink-0" onClick={() => void copyText(made.url).then((ok) => setCopied(ok ? 'copied' : 'failed'))}>
                    {copied === 'copied' ? 'Copied' : 'Copy'}
                  </Button>
                </div>
                {copied === 'failed' && <Hint role="status" className="text-danger-ink!">Copy failed. Select the link and copy it by hand.</Hint>}
                <div className="self-center rounded-md bg-white p-2">
                  <img src={made.qrCode} alt="QR code of the invitation link" className="size-60" />
                </div>
              </>
            )}
            <p role="status" className="text-base text-ink [text-box:trim-both_cap_alphabetic]">
              {inviteLinkCount(link, waiting)}, {usedUp ? 'no place left' : `valid until ${dayText(link.expiresAt)}`}
            </p>
            {link.held > 0 && <Hint>{link.held === 1 ? 'A held place belongs to somebody whose account is approved and who has not come in yet.' : 'Held places belong to people whose accounts are approved and who have not come in yet.'}</Hint>}
            {usedUp && link.gone > 0 && <Hint>A place stays taken when somebody declines or their account is deleted.</Hint>}
            {!made && !usedUp && <Hint>A link is on. Its address is shown only when it is made. To copy one, make a new link.</Hint>}
          </div>
        )}

        {link !== undefined && (
          <>
            {/* On a touch screen a one-line row is 44 px tall: its own air counts toward the gaps around the list. */}
            <div className={link ? 'mt-3' : 'mt-6 pointer-coarse:mt-5'}>
              <BlockRows ruleFirst={!!link}>
                {waiting > 0 && (
                  <SettingsRow label={<span role="status">{waiting} {waiting === 1 ? 'waits' : 'wait'} for approval</span>} hint={isAdmin ? undefined : 'An administrator approves new accounts.'}>
                    {isAdmin && <Button type="button" variant="soft" onClick={() => navigate('/admin', { state: { tab: 'users' } })}>Open Users</Button>}
                  </SettingsRow>
                )}
                <SettingsRow label={link ? 'New link valid for' : 'Valid for'} hint={link ? 'A new link ends this one.' : undefined}>
                  <Select aria-label="Valid for" value={String(days)} disabled={busy !== null} onChange={(e) => setDays(Number(e.target.value))} className={GHOST_IN_ROW}>
                    {DAYS.map((d) => <option key={d} value={d}>{d === 1 ? '1 day' : `${d} days`}</option>)}
                  </Select>
                </SettingsRow>
                <SettingsRow label="For how many people">
                  <Select aria-label="For how many people" value={String(people)} disabled={busy !== null} onChange={(e) => setPeople(Number(e.target.value))} className={GHOST_IN_ROW}>
                    {Array.from({ length: MAX_PEOPLE }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
                  </Select>
                </SettingsRow>
              </BlockRows>
            </div>
            <div className="mt-4 flex gap-2 *:flex-1 pointer-coarse:mt-3">
              {link && <Button type="button" variant="soft" loading={busy === 'end'} disabled={busy !== null} onClick={() => void run('end')}>Turn off</Button>}
              <Button type="button" variant={link ? 'soft' : 'soft-accent'} loading={busy === 'make'} disabled={busy !== null} onClick={() => void run('make')}>{link ? 'New link' : 'Create link'}</Button>
            </div>
          </>
        )}
        {error && <Hint role="alert" className="mt-3 text-danger-ink!">{error}</Hint>}
      </RowGroup>
    </div>
  );
}
