/**
 * Invite Player Modal
 *
 * The campaign's invitation link (InvitationLink) first, which also brings in
 * somebody without an account; under it a person with one is found by
 * searching for their display name. The server
 * answers at most INVITE_SEARCH_MAX_RESULTS matches: INVITE_SEARCH_MIN_LENGTH
 * or more characters find names that contain them, and fewer find only names
 * that are exactly them, so running a campaign is not a way to list everyone
 * on the instance and a one-letter name can still be found. Renders through
 * the shared Modal's portal, so the sidebar does not clip it.
 */

import { useContext, useState, useEffect } from 'react';
import { Loader2, UserPlus } from 'lucide-react';
import { api } from '@/services/api';
import { useServerConfigQuery } from '@/hooks/queries';
import { AuthContext } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import { PlatformRole, type InvitableUser } from '@/types';
import CreateUserDialog from '@/components/admin/CreateUserDialog';
import { Block, BlockStack, Button, Hint, Modal, SCROLL_TO_EDGE, Field } from '@/components/ui';
import { SearchBox } from '@/components/ui/SearchBox';
import { BlockRows } from '@/components/ui/Block';
import { RowGroup } from '@/components/ui/Row';
import { scrollFade, useScrollMore } from '@/components/ui/ScrollCue';
import RadioRow, { RadioList } from '@/components/character/RadioRow';
import { cn } from '@/utils/cn';
import { apiErrorMessage, errorSummary } from '@/utils/errors';
import { INVITE_SEARCH_MIN_LENGTH, INVITE_SEARCH_MAX_RESULTS } from '@/constants/inviteSearchLimits';
import { OnOff, SettingsRow } from '@/components/ui/SettingsBlocks';
import InvitationLink from './InvitationLink';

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
  // A link made here stays on, so there is nothing left for "Cancel" to take back.
  const [linkMade, setLinkMade] = useState(false);
  // Opt-in, and deliberately not remembered between invitations: emailing
  // someone is a decision worth making each time rather than a setting that
  // quietly stays on.
  const [sendEmail, setSendEmail] = useState(false);
  // An administrator makes the account from here, over this window.
  const isAdmin = useContext(AuthContext)?.user?.platformRole === PlatformRole.ADMIN;
  const [creating, setCreating] = useState(false);
  const [linkMakesAccounts, setLinkMakesAccounts] = useState(true);

  const { ref: bodyRef, more } = useScrollMore<HTMLDivElement>(undefined, 'y', 12);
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
        setError(apiErrorMessage(err) || 'Failed to search for people to invite.');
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
      setError('Pick the person to invite.');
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
      setError(apiErrorMessage(err) || 'Failed to send invitation.');
    } finally {
      setSending(false);
    }
  };

  const showNoMatches = !searching && answered === term && users.length === 0;
  const wholeNameOnly = term.length < INVITE_SEARCH_MIN_LENGTH;

  return (
    <>
    <Modal
      open={open}
      onClose={onClose}
      title="Invite player"
      icon={UserPlus}
      size="sm"
      closeDisabled={sending}
      fitContent
      footer={
        <>
          <Button type="button" onClick={onClose} disabled={sending} variant="secondary">
            {linkMade ? 'Close' : 'Cancel'}
          </Button>
          {/* [C] From sm 8rem: as wide as "Sending", so Cancel stays where it is while it sends. Below sm the two share the row. */}
          <Button
            onClick={handleInvite}
            disabled={!selectedUserId}
            loading={sending}
            className="sm:min-w-32!"
          >
            {sending ? 'Sending' : 'Invite'}
          </Button>
        </>
      }
    >
      {/* The list of matches scrolls in itself (RadioList `scrolls`) at four rows, so the note about more matches and the email switch under it stay near; the outer box scrolls where the window is lower than all of it, as on a phone once a link is made, and nothing in it shrinks; 12 px of room each side for a row's fill, 4 above and below. */}
      <Block className="min-h-0 flex-1">
      <div ref={bodyRef} className={cn('-ml-3 -my-1 flex min-h-0 flex-1 flex-col scroll-py-12 overflow-y-auto pl-3 py-1', SCROLL_TO_EDGE, scrollFade(more, { axis: 'y' }))}>
        <BlockStack className="shrink-0">
          {/* First, since somebody new has no account to search for. */}
          <InvitationLink campaignId={campaignId} onMade={() => setLinkMade(true)} onAccounts={setLinkMakesAccounts} />

          <RowGroup title="By name" icon={UserPlus}>
          {/* The note under the search field is 12 px from the block's first row, whose own 12 px of air make the 24 px of ink to the first ring. */}
          <Block>
            <Field
              className="shrink-0"
              label="Search by display name"
              hint="Finds people who have an account on this server. Type at least 2 letters, or the whole name if it is one letter long."
            >
              {(field) => (
                <SearchBox
                  {...field}
                  well
                  value={search}
                  onChange={setSearch}
                  maxLength={50}
                  autoComplete="off"
                  disabled={sending}
                  placeholder="Display name"
                />
              )}
            </Field>

            {!searching && users.length > 0 && (
              <RowGroup title="People who match" count={users.length}>
                <RadioList label="People who match" scrolls="max-h-66">
                  {users.map((user) => (
                    <RadioRow
                      key={user.id}
                      name="invitee"
                      value={user.id}
                      checked={selectedUserId === user.id}
                      onChange={() => { setSelectedUserId(user.id); setError(''); }}
                      disabled={sending}
                      quiet
                      lead={user.avatarUrl ? (
                        <img src={user.avatarUrl} alt="" className="size-10 rounded-full object-cover" />
                      ) : (
                        <span className="grid size-10 place-items-center rounded-full bg-fill font-bold text-ink-secondary" aria-hidden="true">
                          {user.displayName.charAt(0).toUpperCase()}
                        </span>
                      )}
                      title={user.displayName}
                    />
                  ))}
                </RadioList>
              </RowGroup>
            )}

            {!searching && hasMore && (
              <Hint>
                Showing the first {INVITE_SEARCH_MAX_RESULTS} matches. Type more of the name to narrow it down.
              </Hint>
            )}

            {searching && (
              <div className="flex shrink-0 items-center justify-center py-4" aria-live="polite">
                <Loader2 className="w-6 h-6 text-brand-ink animate-spin" aria-label="Searching" />
              </div>
            )}

            {showNoMatches && wholeNameOnly && (
              <Hint>
                No one called &quot;{term}&quot; can be invited. Type {INVITE_SEARCH_MIN_LENGTH} or more letters to search for part of a name.
              </Hint>
            )}

            {showNoMatches && !wholeNameOnly && (
              <Hint>
                No one by that name can be invited. They need an account on this server, and cannot
                already be in this campaign or have an invitation waiting.
              </Hint>
            )}

            {/* A list of matches ends in its last row's own 12 px of air, a text in none. */}
            <BlockRows ruleFirst className={cn('shrink-0', !searching && users.length > 0 && !hasMore && '-mt-3!')}>
              <SettingsRow
                stacked={isAdmin ? 'phone' : undefined}
                label="No account yet?"
                hint={linkMakesAccounts
                  ? (isAdmin ? 'Send them the invitation link, or make the account for them here.' : 'Send them the invitation link, or ask the administrator for an account.')
                  : (isAdmin ? 'The invitation link creates no accounts on this server. Make one for them here, or switch on "Invitation links may create accounts" in the Admin Panel.' : 'The invitation link creates no accounts on this server. Ask the administrator for one.')}
              >
                {isAdmin && <Button type="button" variant="soft" icon={UserPlus} onClick={() => setCreating(true)} disabled={sending}>Create an account</Button>}
              </SettingsRow>
              {/* Email is opt-in. The invitation shows up on the player's dashboard
                  regardless, so most of the time telling them yourself is enough.
                  Note the label cannot name their email address — the invitable-users
                  endpoint withholds addresses so a DM cannot harvest them. */}
              <SettingsRow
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
            </BlockRows>
          </Block>
          </RowGroup>
        </BlockStack>
      </div>

      {/* Outside the scroller: a refusal shows wherever the list stands. */}
      {error && (
        <div role="alert" className="shrink-0 p-3 rounded-lg bg-danger/10 border border-danger/30">
          <p className="text-sm text-danger-ink">{error}</p>
        </div>
      )}
      </Block>
    </Modal>
    {isAdmin && (
      <CreateUserDialog
        open={open && creating}
        mode="create"
        smtp={emailAvailable}
        onClose={() => setCreating(false)}
        // The new account is looked up at once, so it stands in the list behind the window.
        onCreated={(user) => setSearch(user.displayName)}
        next="Next: pick them in the list and press Invite."
      />
    )}
    </>
  );
}
