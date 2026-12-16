/**
 * Invite Player Modal
 *
 * Finds the person to invite by searching for their display name. The server
 * answers at most INVITE_SEARCH_MAX_RESULTS matches: INVITE_SEARCH_MIN_LENGTH
 * or more characters find names that contain them, and fewer find only names
 * that are exactly them, so running a campaign is not a way to list everyone
 * on the instance and a one-letter name can still be found. Renders through
 * the shared Modal's portal, so the sidebar does not clip it.
 */

import { useState, useEffect } from 'react';
import { Mail, Loader2, Check, User as UserIcon } from 'lucide-react';
import { api } from '@/services/api';
import { useServerConfigQuery } from '@/hooks/queries';
import { useToast } from '@/contexts/ToastContext';
import type { InvitableUser } from '@/types';
import { Block, BlockStack, Button, Hint, Modal, Field, Input } from '@/components/ui';
import { Row } from '@/components/ui/Row';
import { cn } from '@/utils/cn';
import { apiErrorMessage, errorSummary } from '@/utils/errors';
import { INVITE_SEARCH_MIN_LENGTH, INVITE_SEARCH_MAX_RESULTS } from '@/constants/inviteSearchLimits';
import { OnOff, SettingsRow } from '@/components/ui/SettingsBlocks';

/**
 * The people who match, as rows: the row is a label over a real radio, hidden, so a click anywhere, the arrows and a screen
 * reader work as on any radio group. The chosen row is filled, as the menu's chosen row is, and keeps its check in the
 * trailing slot; the fill and the focus ring reach 12 px past the text, inside the list's own 12 px of room (-mx-3 px-3),
 * which the scrolling list would cut. The hairlines beside a filled row go, as a select row's do.
 */
const INVITEE_LIST = 'max-h-64 overflow-y-auto -mx-3 px-3 pointer-fine:[&:not(:has(.row-line))>.row>.row-text]:min-h-0! [&>:is(:hover,:has(:checked))]:border-t-transparent! [&>:is(:hover,:has(:checked))+*]:border-t-transparent!';
const INVITEE_ROW = cn(
  'relative isolate cursor-pointer before:absolute before:-inset-x-3 before:inset-y-0 before:-z-10 before:rounded-lg before:content-[""]',
  'hover:before:bg-ink/[.08] has-[:checked]:before:bg-ink/[.08]',
  'has-[:focus-visible]:before:outline-2 has-[:focus-visible]:before:-outline-offset-2 has-[:focus-visible]:before:outline-brand',
  'has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50 has-[:disabled]:hover:before:bg-transparent',
);

/** How long typing has to pause before a search goes out. */
const SEARCH_DELAY_MS = 300;

/**
 * How long an invitation from the app stands before it runs out. The GM can
 * withdraw one sooner from Campaign Settings → Members.
 */
const INVITATION_EXPIRY_DAYS = 14;

interface InvitePlayerModalProps {
  /**
   * Whether it is open. A parent keeps it mounted and changes its `key` on
   * each opening, so it fades out on close and opens with an empty search.
   */
  open?: boolean;
  campaignId: string;
  onClose: () => void;
  onSuccess: () => void;
}

export default function InvitePlayerModal({
  open = true,
  campaignId,
  onClose,
  onSuccess,
}: InvitePlayerModalProps) {
  const [search, setSearch] = useState('');
  const [users, setUsers] = useState<InvitableUser[]>([]);
  const [hasMore, setHasMore] = useState(false);
  /** The search the listed matches answer, once one has come back. */
  const [answered, setAnswered] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [selectedUserId, setSelectedUserId] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  // Opt-in, and deliberately not remembered between invitations: emailing
  // someone is a decision worth making each time rather than a setting that
  // quietly stays on.
  const [sendEmail, setSendEmail] = useState(false);

  const { showToast } = useToast();
  const { data: serverConfig } = useServerConfigQuery();
  const emailAvailable = serverConfig?.smtp?.configured ?? false;

  const term = search.trim();

  useEffect(() => {
    if (term.length === 0) {
      setUsers([]);
      setHasMore(false);
      setAnswered(null);
      setSearching(false);
      return;
    }
    let current = true;
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const response = await api.listInvitableUsers(campaignId, term);
        if (!current) return;
        setUsers(response.users);
        setHasMore(response.hasMore);
        setAnswered(term);
        setError('');
      } catch (err) {
        if (!current) return;
        setError(apiErrorMessage(err) || 'Failed to search for people to invite');
      } finally {
        if (current) setSearching(false);
      }
    }, SEARCH_DELAY_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [campaignId, term]);

  // A pick that a new search no longer lists is no longer a pick.
  useEffect(() => {
    if (selectedUserId && !users.some((user) => user.id === selectedUserId)) setSelectedUserId('');
  }, [users, selectedUserId]);

  const handleInvite = async () => {
    if (!selectedUserId) {
      setError('Pick the person to invite');
      return;
    }
    try {
      setSending(true);
      setError('');
      const { emailSent } = await api.inviteUserToCampaign(
        campaignId,
        selectedUserId,
        sendEmail && emailAvailable,
        INVITATION_EXPIRY_DAYS
      );
      // Say what actually happened. Asking for an email and not getting one is
      // worth knowing about, and the server is the only thing that can tell us.
      showToast(
        emailSent ? 'Invitation sent, and emailed to them.' : 'Invitation sent.',
        'success'
      );
      onSuccess();
      onClose();
    } catch (err) {
      console.error('Error sending invitation:', errorSummary(err));
      setError(apiErrorMessage(err) || 'Failed to send invitation');
    } finally {
      setSending(false);
    }
  };

  const showNoMatches = !searching && answered === term && users.length === 0;
  const wholeNameOnly = term.length < INVITE_SEARCH_MIN_LENGTH;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Invite Player"
      icon={Mail}
      size="sm"
      closeDisabled={sending}
      footer={
        <>
          <Button type="button" onClick={onClose} disabled={sending} variant="secondary">
            Cancel
          </Button>
          <Button
            onClick={handleInvite}
            disabled={!selectedUserId}
            loading={sending}
            icon={Mail}
          >
            {sending ? 'Sending...' : 'Send Invitation'}
          </Button>
        </>
      }
    >
      <BlockStack>
        {/* Error */}
        {error && (
          <div role="alert" className="p-3 rounded-lg bg-danger/10 border border-danger/30">
            <p className="text-sm text-danger-ink">{error}</p>
          </div>
        )}

        <Field
          label="Search by display name"
          hint="Type at least 2 letters of their display name, or the whole name if it is one letter long."
        >
          {(field) => (
            <Input
              {...field}
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              maxLength={50}
              autoComplete="off"
              data-autofocus
              disabled={sending}
            />
          )}
        </Field>

        {searching && (
          <div className="flex items-center justify-center py-4" aria-live="polite">
            <Loader2 className="w-6 h-6 text-brand-ink animate-spin" aria-label="Searching" />
          </div>
        )}

        {!searching && (users.length > 0 || hasMore) && (
          <Block>
            {users.length > 0 && (
              <div role="radiogroup" aria-label="People who match" className={INVITEE_LIST}>
                {users.map((user) => (
                  <Row
                    key={user.id}
                    as="label"
                    // The picture is how two people with the same name are told apart.
                    lead={user.avatarUrl ? (
                      <img src={user.avatarUrl} alt="" className="size-10 rounded-full object-cover" />
                    ) : (
                      <span className="grid size-10 place-items-center rounded-full bg-moss-green/20" aria-hidden="true">
                        <UserIcon className="size-5 text-brand-ink" />
                      </span>
                    )}
                    title={user.displayName}
                    className={INVITEE_ROW}
                    trailing={<span className="row-slot -my-1" aria-hidden="true">{selectedUserId === user.id && <Check className="size-5 text-brand-ink" />}</span>}
                  >
                    <input
                      type="radio"
                      name="invitee"
                      value={user.id}
                      aria-label={user.displayName}
                      checked={selectedUserId === user.id}
                      onChange={() => { setSelectedUserId(user.id); setError(''); }}
                      disabled={sending}
                      className="absolute inset-0 m-0 size-full appearance-none opacity-0 focus:outline-none"
                    />
                  </Row>
                ))}
              </div>
            )}

            {hasMore && (
              <Hint>
                Showing the first {INVITE_SEARCH_MAX_RESULTS} matches. Type more of the name to narrow it down.
              </Hint>
            )}
          </Block>
        )}

        {showNoMatches && wholeNameOnly && (
          <Hint>
            No one called “{term}” can be invited. Type {INVITE_SEARCH_MIN_LENGTH} or more letters to search for part of a name.
          </Hint>
        )}

        {showNoMatches && !wholeNameOnly && (
          <Hint>
            No one by that name can be invited. They need an account on this server, and cannot
            already be in this campaign or have an invitation waiting.
          </Hint>
        )}

        {/* Email is opt-in. The invitation shows up on the player's dashboard
            regardless, so most of the time telling them yourself is enough.
            Note the label cannot name their email address — the invitable-users
            endpoint withholds addresses so a DM cannot harvest them. */}
        <SettingsRow
          bare
          label="Also email them an invitation"
          hint={emailAvailable
            ? "They'll see the invitation on their dashboard either way."
            : 'Email is not set up on this server, so only the dashboard invitation will appear.'}
          hintId="invite-email-hint"
        >
          <OnOff
            label="Also email them an invitation"
            checked={sendEmail && emailAvailable}
            onChange={setSendEmail}
            disabled={sending || !emailAvailable}
            describedBy="invite-email-hint"
          />
        </SettingsRow>
      </BlockStack>
    </Modal>
  );
}
