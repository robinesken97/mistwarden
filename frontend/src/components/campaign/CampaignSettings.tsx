// Modified for Mistwarden on 2026-12-04: campaign archives are exported as .mistwarden; .cozyvtt still imports.
// Modified for Mistwarden on 2026-12-11: a page with tabs (boards Campaign, CampaignTablet, CampaignPhone)
// instead of a slide-over; the table's switches moved to the Rules tab, Export got its own tab.
// Modified for Mistwarden on 2026-12-12: two tabs, Campaign and Rules; Campaign holds General, Chat, Export, Members,
// Invitations and Delete in cards; everything saves at once; built from the shared settings blocks.
// Modified for Mistwarden on 2026-12-15: Chat and Players are one section; the sections stand in the shared BLOCKS rhythm.
// Modified for Mistwarden on 2026-12-14: a row that depends on a switch shows only while it is on, AI help without a server is
// words; Members and Invitations on the row slots (a ghost role picker, pills, one action column); Invite is the list's last row.
// ============================================
// CampaignSettings
// The campaign settings page's body. Tab Campaign: General, Chat and players, Export,
// Members and Invitations, Delete campaign. Tab Rules: RulesSettings. A
// member who is not the GM sees Members (and Delete campaign when they may
// delete the campaign).
// ============================================

import { useState, useEffect, useCallback, useRef } from 'react';
import {
  X,
  Crown,
  Download,
  Ellipsis,
  RotateCcw,
  Trash2,
  UserMinus,
  UserPlus,
  BookText,
  Library,
  Map as MapIcon,
  MessageSquare,
  Music,
  NotebookPen,
  Radio,
  ScrollText,
  User,
  Users,
} from 'lucide-react';
import { useCampaign } from '@/contexts/CampaignContext';
import { useToast } from '@/contexts/ToastContext';
import { useAuth } from '@/contexts/AuthContext';
import api from '@/services/api';
import campaignService from '@/services/campaign.service';
import InvitePlayerModal from './InvitePlayerModal';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import { CampaignRole } from '@/types';
import type { MenuItem } from '@/components/ui/menu';
import type { AccessRevoked, AssignableCampaignRole, CampaignMembership, CampaignInvitationSummary, UpdateCampaignRequest } from '@/types';
import Button from '@/components/ui/Button';
import { Row, RowText } from '@/components/ui/Row';
import IconButton from '@/components/ui/IconButton';
import { Input, Select, Textarea } from '@/components/ui/Input';
import { BLOCKS, CAP, FIELD, OnOff, ROW, RowLabel, SettingsCard, SettingsField, SettingsPage, SettingsRow, SettingsSplitRow, SUB_LINE } from '@/components/ui/SettingsBlocks';
import { apiErrorMessage } from '@/utils/errors';
import { formatRelativeTime } from '@/utils/format';
import { CAMPAIGN_ROLE_LABEL as ROLE_FULL, CAMPAIGN_ROLE_SHORT as ROLE_SHORT, isCampaignOwner } from '@/utils/campaignRoles';
import { CAMPAIGN_LIMITS } from '@/constants/campaignLimits';
import { cn } from '@/utils/cn';
import { Avatar, RowPill, StaticLibraryRow } from './LibraryRow';
import { Change, ListGroup, PictureGroup, type ListRow } from '@/components/common/ChangeList';
import ScenesMenu from './ScenesMenu';
import RulesSettings from './RulesSettings';
import { useCampaignSave } from './useCampaignSave';
import { useServerConfigQuery } from '@/hooks/queries';

interface CampaignSettingsProps {
  /** Back to the table. */
  onClose: () => void;
  /** The tab it opens on (an Automation hint opens Rules); Campaign by default. */
  initialTab?: SettingsTabId;
  /**
   * Told once the campaign is deleted, with the notice every tab of the
   * campaign is sent too (useAccessRevoked says it once, whichever comes
   * first, and goes to the dashboard).
   */
  onDeleted: (revoked: AccessRevoked) => void;
}

type SettingsTabId = 'campaign' | 'rules';

/** What the Role picker beside a member offers, in its order. */
const ROLE_CHOICES = [CampaignRole.PLAYER, CampaignRole.SPECTATOR] as const satisfies readonly AssignableCampaignRole[];

/** The picker's value as a role it offers. */
const roleChoice = (value: string): AssignableCampaignRole | undefined => ROLE_CHOICES.find((role) => role === value);

const MAX_COOLDOWN = 300;
/** A number box at a row's end: 44 px high, as wide as three figures (300 seconds, 100 drafts), never stretched. */
export const NUMBER_BOX = 'min-h-11 w-16! shrink-0 bg-canvas! px-2! text-center text-base [font-variant-numeric:lining-nums_tabular-nums] [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none';
/** A member's and an invitation's trailing slots, in px: the role (a ghost picker or a pill), then one 44 px action. */
const ROLE_SLOT = 64;
const PILL_SLOT = 44;
const ACTION_SLOT = 44;
/** An icon slot's button: 44 px, no outline; 8 px of it given back above and below (an unfilled control never sets the row height). */
const SLOT_BUTTON = '-my-2 size-11! pointer-coarse:size-11! border-transparent!';
/** The role picker in its slot: a ghost select as wide as the slot, its words 8 px in (as a pill's beside it), 44 px high. */
const ROLE_PICKER = 'min-h-11! w-16 pl-2! text-base aria-disabled:opacity-60';
/** The ⋯ button of a member's row (opens Make DM / Remove): the same 44 px slot, its overhang given back as SLOT_BUTTON's. */
const MORE_BUTTON = '-my-2 inline-flex size-11 shrink-0 items-center justify-center rounded-[10px] border border-transparent text-ink-muted hover:bg-ink/5 hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand aria-expanded:border-brand aria-expanded:bg-brand/20 aria-expanded:text-brand-ink';

/** What a member's line 2 says, short enough for a phone: "You", or how many character sheets they bring. The DM's pill says the rest. */
function memberLine(membership: CampaignMembership, isSelf: boolean): string {
  if (isSelf) return 'You';
  if (membership.role === 'GM') return '';
  const count = membership.characterIds?.length ?? 0;
  return count === 0 ? 'No sheet' : count === 1 ? '1 sheet' : `${count} sheets`;
}

const resetRow = (Icon: typeof MapIcon, title: string, line?: string): ListRow => ({ id: title, symbol: <Icon aria-hidden="true" />, title, parts: line ? [line] : undefined });
/** What "Reset campaign" does to a practice campaign, as its question lists it. */
const RESET_STARTS_OVER = [
  resetRow(MapIcon, 'Scenes and tokens', 'With drawings and spell areas'),
  resetRow(NotebookPen, 'Notes, gallery and past sessions'),
  resetRow(Library, 'Token templates, items and spells', 'The campaign\'s own'),
  resetRow(Music, 'Atmosphere'),
  resetRow(MessageSquare, 'Chat, dice log and initiative', 'The chat\'s messages are deleted'),
  resetRow(BookText, 'Handbook', 'Its text is put back'),
  resetRow(User, 'Practice Hero', 'The sample character\'s sheet is put back'),
];
const RESET_STAYS = [resetRow(Users, 'Members and their other characters'), resetRow(Radio, 'A session still open')];

export default function CampaignSettings({ onClose, onDeleted, initialTab = 'campaign' }: CampaignSettingsProps) {
  const { campaign, refreshCampaign, userRole } = useCampaign();

  /**
   * The table opens the page to the GM and to the campaign's owner, who are
   * not always the same person once the game has been handed over; any other
   * member reaching its address sees Members only.
   *
   * An owner who is no longer the GM keeps exactly two powers, and the server
   * agrees with this list: they can delete the campaign, and they can take the
   * GM seat back. Everything else here — renaming, chat settings, exporting,
   * inviting, removing members — is gated on being the GM, so offering it would
   * only produce refusals.
   */
  const isGmViewer = userRole === 'GM';
  const { showToast } = useToast();
  const { user } = useAuth();
  const { shown, save } = useCampaignSave();
  const isOwner = isCampaignOwner(campaign, user?.id);
  const mayDelete = isOwner || user?.platformRole === 'ADMIN';

  // ── Tab ─────────────────────────────────────
  const [activeTab, setActiveTab] = useState<SettingsTabId>(initialTab);

  // ── General: what is typed, saved when the box is left ──
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  // The last patch General sent, so leaving the box and then the page does not send it twice.
  const lastSent = useRef('');

  // ── Chat: the seconds as typed, saved when the box is left ──
  const [secondsText, setSecondsText] = useState('5');
  // ── Players' AI help: the drafts a day as typed, saved when the box is left ──
  const { data: serverConfig } = useServerConfigQuery();
  const aiOnServer = serverConfig?.ai?.enabled === true;
  const [draftsText, setDraftsText] = useState('10');

  // ── Members ──────────────────────────────────
  const [removingMemberId, setRemovingMemberId] = useState<string | null>(null);
  const [memberToRemove, setMemberToRemove] = useState<CampaignMembership | null>(null);
  // The member just removed and where their row stood, so the focus can stay
  // in the list once the removal has finished.
  const removedMember = useRef<{ userId: string; index: number } | null>(null);
  const memberListRef = useRef<HTMLUListElement>(null);
  const inviteButtonRef = useRef<HTMLButtonElement>(null);
  // What Remove's question calls the member asked about.
  const removingRole = memberToRemove ? ROLE_FULL[memberToRemove.role] : ROLE_FULL[CampaignRole.PLAYER];
  const [memberToPromote, setMemberToPromote] = useState<CampaignMembership | null>(null);
  const [promotingMemberId, setPromotingMemberId] = useState<string | null>(null);
  // The role each Role picker shows while its change is on its way, by member;
  // the membership's own role otherwise.
  const [pendingRoles, setPendingRoles] = useState<Record<string, AssignableCampaignRole>>({});
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [inviteKey, setInviteKey] = useState(0);
  // The invitations that still stand, for the GM to see and withdraw.
  const [invitations, setInvitations] = useState<CampaignInvitationSummary[]>([]);
  const [withdrawingId, setWithdrawingId] = useState<string | null>(null);

  // ── Export ────────────────────────────────────
  const [exporting, setExporting] = useState(false);
  const [exportIncludeAudio, setExportIncludeAudio] = useState(false);

  // ── Practice campaign ────────────────────────
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [resettingPractice, setResettingPractice] = useState(false);

  // ── Delete campaign ──────────────────────────
  const [deleteConfirmName, setDeleteConfirmName] = useState('');
  const [deletingCampaign, setDeletingCampaign] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  // Seed the form for the campaign shown. Not on
  // every campaign object: the page fetches the same campaign again when
  // someone joins or leaves and after a reconnect, and re-seeding then threw
  // away what the GM was typing and jumped back to the first tab.
  useEffect(() => {
    if (campaign) {
      setName(campaign.name);
      setDescription(campaign.description ?? '');
      setSecondsText(String(campaign.chatCooldownSeconds));
      setDraftsText(String(campaign.aiDraftsPerDay ?? 10));
      setDeleteConfirmName('');
      setActiveTab('campaign');
      lastSent.current = '';
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- seeds the form for another campaign; a refetch of the same one must keep what the GM typed
  }, [campaign?.id]);

  const loadInvitations = useCallback(async () => {
    if (!campaign?.id) return;
    try {
      setInvitations((await api.listCampaignInvitations(campaign.id)).invitations);
    } catch (err) {
      showToast(apiErrorMessage(err) ?? 'Could not load the pending invitations.', 'error');
    }
  }, [campaign?.id, showToast]);

  useEffect(() => {
    if (isGmViewer && activeTab === 'campaign') void loadInvitations();
  }, [isGmViewer, activeTab, loadInvitations]);

  // Remove is disabled while the member is removed, so the confirmation
  // cannot hand the focus back to it. Once the removal has finished the focus
  // goes to Remove again if the row is still there, or else to the first
  // control of the next row that has one, the one before when there is none
  // after, or Invite Player.
  useEffect(() => {
    const removed = removedMember.current;
    const list = memberListRef.current;
    if (removingMemberId !== null || !removed || !list) return;
    removedMember.current = null;
    const rows = Array.from(list.querySelectorAll<HTMLElement>('[data-member-row]'));
    const firstControl = (row: HTMLElement) =>
      row.querySelector<HTMLElement>('select:not([disabled]), button:not([disabled])');
    const stayed = rows.find((row) => row.dataset.memberRow === removed.userId);
    if (stayed) {
      (stayed.querySelector<HTMLElement>('[aria-haspopup="menu"]') ?? firstControl(stayed))?.focus();
      return;
    }
    const after = rows.slice(Math.max(removed.index, 0));
    const before = rows.slice(0, Math.max(removed.index, 0)).reverse();
    for (const row of [...after, ...before]) {
      const control = firstControl(row);
      if (control) {
        control.focus();
        return;
      }
    }
    inviteButtonRef.current?.focus();
  }, [removingMemberId]);

  // A name or description still being typed when the page closes (Escape does not leave the box) is saved too.
  const commitGeneralRef = useRef<() => void>(() => undefined);
  useEffect(() => () => commitGeneralRef.current(), []);

  if (!campaign) return null;

  const memberships: CampaignMembership[] = campaign.memberships ?? [];

  const handleWithdrawInvitation = async (invitation: CampaignInvitationSummary) => {
    setWithdrawingId(invitation.id);
    try {
      await api.withdrawCampaignInvitation(campaign.id, invitation.id);
      setInvitations((prev) => prev.filter((i) => i.id !== invitation.id));
      showToast(`Withdrew the invitation to ${invitation.user.displayName}`, 'success');
    } catch (err) {
      showToast(apiErrorMessage(err) ?? 'Failed to withdraw the invitation.', 'error');
    } finally {
      setWithdrawingId(null);
    }
  };

  // ── Handlers ─────────────────────────────────

  /** Saves the name and the description when they differ from the campaign's; an emptied name is refused and put back. */
  const commitGeneral = () => {
    if (!isGmViewer) return;
    const patch: UpdateCampaignRequest = {};
    const trimmedName = name.trim();
    if (!trimmedName) {
      showToast('Campaign name cannot be empty.', 'error');
      setName(campaign.name);
    } else if (trimmedName !== campaign.name) {
      patch.name = trimmedName;
    }
    // An emptied box clears the description; leaving it out kept the old one.
    const nextDescription = description.trim() || null;
    if (nextDescription !== (campaign.description ?? null)) patch.description = nextDescription;
    const key = JSON.stringify(patch);
    if (key === '{}' || key === lastSent.current) return;
    lastSent.current = key;
    void save(patch, 'Failed to save settings.', 'Campaign settings saved').then((saved) => {
      if (saved) return;
      lastSent.current = '';
      if (patch.name) setName(campaign.name);
      if ('description' in patch) setDescription(campaign.description ?? '');
    });
  };
  commitGeneralRef.current = commitGeneral;

  const chatCooldownEnabled = shown.chatCooldownEnabled ?? campaign.chatCooldownEnabled;
  const playersMayUseAi = aiOnServer && (shown.playersMayUseAi ?? campaign.playersMayUseAi ?? false);
  const chatCooldownSeconds = shown.chatCooldownSeconds ?? campaign.chatCooldownSeconds;

  /** The seconds, one to 300, saved when the box is left or Enter is pressed. */
  const commitSeconds = () => {
    const parsed = Math.trunc(Number(secondsText));
    if (secondsText.trim() === '' || !Number.isFinite(parsed)) {
      setSecondsText(String(chatCooldownSeconds));
      return;
    }
    const seconds = Math.max(1, Math.min(MAX_COOLDOWN, parsed));
    setSecondsText(String(seconds));
    if (seconds === campaign.chatCooldownSeconds) return;
    void save({ chatCooldownSeconds: seconds }, 'Failed to save chat settings.', 'Chat settings saved').then((saved) => {
      if (!saved) setSecondsText(String(campaign.chatCooldownSeconds));
    });
  };

  /** The drafts a player gets a day, one to 100, saved when the box is left or Enter is pressed. */
  const commitDrafts = () => {
    const parsed = Math.trunc(Number(draftsText));
    const stored = campaign.aiDraftsPerDay ?? 10;
    if (draftsText.trim() === '' || !Number.isFinite(parsed)) {
      setDraftsText(String(stored));
      return;
    }
    const drafts = Math.max(1, Math.min(100, parsed));
    setDraftsText(String(drafts));
    if (drafts === stored) return;
    void save({ aiDraftsPerDay: drafts }, 'Failed to save the draft limit.', 'Draft limit saved').then((saved) => {
      if (!saved) setDraftsText(String(stored));
    });
  };

  const handleRemoveMemberClick = (membership: CampaignMembership) => {
    setMemberToRemove(membership);
  };

  const handleConfirmRemoveMember = async () => {
    if (!memberToRemove) return;
    removedMember.current = {
      userId: memberToRemove.userId,
      index: memberships.findIndex((m) => m.userId === memberToRemove.userId),
    };
    setRemovingMemberId(memberToRemove.userId);
    setMemberToRemove(null);
    try {
      await api.removeCampaignMember(campaign.id, memberToRemove.userId);
      await refreshCampaign();
      showToast(`${ROLE_FULL[memberToRemove.role]} removed from campaign`, 'success');
    } catch (err) {
      showToast(apiErrorMessage(err) ?? 'Failed to remove member.', 'error');
    } finally {
      setRemovingMemberId(null);
    }
  };

  /**
   * Make a member a player or a spectator. The picker shows the role chosen
   * while the server is asked, and the campaign is read again once it has
   * answered, so the row keeps it; a refusal puts the row back and says why.
   * The member's own page follows through `campaign.role.changed`.
   */
  const handleChangeRole = async (membership: CampaignMembership, role: AssignableCampaignRole) => {
    if (role === membership.role) return;
    const { userId } = membership;
    setPendingRoles((prev) => ({ ...prev, [userId]: role }));
    try {
      await api.changeCampaignMemberRole(campaign.id, userId, role);
      await refreshCampaign();
      showToast(`${membership.user?.displayName ?? 'The member'} is now a ${ROLE_FULL[role].toLowerCase()}`, 'success');
    } catch (err) {
      showToast(apiErrorMessage(err) ?? 'Failed to change the role.', 'error');
    } finally {
      setPendingRoles((prev) => {
        const next = { ...prev };
        delete next[userId];
        return next;
      });
    }
  };

  /**
   * Hand the game to someone else. One action on the server: they become GM and
   * you become a player. Ownership of the campaign does not move, so if you own
   * it you still do.
   */
  const handleConfirmMakeGm = async () => {
    if (!memberToPromote) return;
    const promoted = memberToPromote;
    setPromotingMemberId(promoted.userId);
    setMemberToPromote(null);
    try {
      await api.transferGM(campaign.id, promoted.userId);
      await refreshCampaign();
      showToast(`${promoted.user?.displayName ?? 'They'} is now the ${ROLE_FULL[CampaignRole.GM]}`, 'success');
      // The caller is no longer the GM: the page falls back to the read-only Members.
    } catch (err) {
      showToast(apiErrorMessage(err) ?? `Failed to transfer the ${ROLE_FULL[CampaignRole.GM]} role`, 'error');
    } finally {
      setPromotingMemberId(null);
    }
  };

  // The server also tells this tab, before it answers; the page's handler
  // says whichever comes first, once, as for Leave Campaign.
  const handleDeleteCampaign = async () => {
    setShowDeleteConfirm(false);
    setDeletingCampaign(true);
    try {
      await campaignService.deleteCampaign(campaign.id);
      onDeleted({ campaignId: campaign.id, reason: 'campaign-deleted', message: `${campaign.name} was deleted.` });
    } catch (err) {
      showToast(apiErrorMessage(err) ?? 'Failed to delete campaign.', 'error');
      setDeletingCampaign(false);
    }
  };

  // Every panel shows what the reset made: the page loads again.
  const handleResetPractice = async () => {
    setResettingPractice(true);
    try {
      await api.resetPracticeCampaign(campaign.id);
      window.location.reload();
    } catch (err) {
      showToast(apiErrorMessage(err) ?? 'Failed to reset the practice campaign.', 'error');
      setResettingPractice(false);
      setShowResetConfirm(false);
    }
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      const safeName = campaign.name.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 50);
      const outcome = await api.downloadCampaignExport(
        campaign.id,
        { includeAudio: exportIncludeAudio },
        `${safeName}-export.mistwarden`
      );
      if (outcome === 'saved') showToast('Campaign exported successfully', 'success');
    } catch (err) {
      showToast(apiErrorMessage(err) ?? 'Failed to export campaign.', 'error');
    } finally {
      setExporting(false);
    }
  };

  // Nobody the server refuses to remove: yourself, the GM, and the
  // campaign's owner, who keeps their place at the table whoever runs it.
  const mayRemove = (membership: CampaignMembership) =>
    membership.userId !== user?.id && membership.role !== 'GM' && membership.userId !== campaign.ownerId;

  const deleteNameMatches = deleteConfirmName.trim() === campaign.name;

  // ── Render ───────────────────────────────────

  /** A member's ⋯ menu: what the viewer may do with them. */
  const menuItems = (membership: CampaignMembership): MenuItem[] => {
    const name = membership.user?.displayName ?? 'this player';
    const items: MenuItem[] = [];
    if (membership.role !== 'GM' && (isGmViewer || isOwner)) {
      items.push({
        kind: 'command', id: 'make-dm', label: 'Make DM', icon: Crown, title: `Make ${name} the DM`,
        busy: { active: promotingMemberId === membership.userId, label: 'Handing over' },
        run: () => setMemberToPromote(membership),
      });
    }
    if (isGmViewer && mayRemove(membership)) {
      items.push({
        kind: 'command', id: 'remove', label: 'Remove', icon: UserMinus, tone: 'danger', title: 'Remove from campaign',
        busy: { active: removingMemberId === membership.userId, label: 'Removing' },
        run: () => handleRemoveMemberClick(membership),
      });
    }
    return items;
  };

  // A GM sees both tabs; anyone else the Campaign tab, with Members (and Delete campaign) only.
  const tabs: { id: SettingsTabId; label: string }[] = [
    { id: 'campaign', label: 'Campaign' },
    ...(isGmViewer ? [{ id: 'rules', label: 'Rules' } as const] : []),
  ];
  // A tab the viewer lost (the GM seat handed over) falls back to Campaign.
  const tab: SettingsTabId = tabs.some((t) => t.id === activeTab) ? activeTab : 'campaign';

  // Whether the viewer may do anything with a member (the GM, or an owner who may take the seat back): else no action column.
  const mayActOnMembers = isGmViewer || isOwner;

  return (
    <>
      <SettingsPage
        title={campaign.name}
        onBack={onClose}
        tabs={tabs}
        tab={tab}
        onTab={(id) => setActiveTab(id as SettingsTabId)}
        heading={tab === 'rules' ? 'Rules' : 'Campaign'}
        note={tab === 'rules' ? 'Changes apply at once for everyone in the campaign. Saved automatically.' : undefined}
      >
        {tab === 'rules' && <RulesSettings />}

        {tab === 'campaign' && (
          <div className={cn(BLOCKS, 'md:grid md:grid-cols-2')}>
            {isGmViewer && (
              <>
                {/* ════ GENERAL ════ */}
                <SettingsCard title="General">
                  <SettingsField label="Name" htmlFor="cs-name">
                    <Input
                      id="cs-name"
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      onBlur={commitGeneral}
                      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                      maxLength={CAMPAIGN_LIMITS.maxNameLength}
                      className={FIELD}
                      placeholder="My Campaign"
                    />
                  </SettingsField>
                  <SettingsField label="Description" htmlFor="cs-description" grow hint={<span className="block text-right">{description.length} of {CAMPAIGN_LIMITS.maxDescriptionLength}</span>}>
                    <Textarea
                      id="cs-description"
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      onBlur={commitGeneral}
                      maxLength={CAMPAIGN_LIMITS.maxDescriptionLength}
                      className={cn(FIELD, 'min-h-[11.25rem] flex-1 leading-normal')}
                      placeholder="Describe your campaign"
                    />
                  </SettingsField>
                </SettingsCard>

                <div className={BLOCKS}>
                  {/* ════ CHAT AND PLAYERS ════ */}
                  <SettingsCard title="Chat and players">
                    <SettingsRow label="Message cooldown" hint="Stops players from sending messages too quickly.">
                      <OnOff
                        label="Message cooldown"
                        checked={chatCooldownEnabled}
                        onChange={(on) => void save({ chatCooldownEnabled: on }, 'Failed to save chat settings.', 'Chat settings saved')}
                      />
                    </SettingsRow>
                    {/* Depends on the switch: shown only while the cooldown is on, never a greyed box. */}
                    {chatCooldownEnabled && (
                      <div className={ROW}>
                        <RowLabel label={<label htmlFor="cs-cooldown-seconds">Seconds between messages</label>} />
                        <Input
                          id="cs-cooldown-seconds"
                          type="number"
                          inputMode="numeric"
                          min={1}
                          max={MAX_COOLDOWN}
                          value={secondsText}
                          onChange={(e) => setSecondsText(e.target.value)}
                          onBlur={commitSeconds}
                          onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                          className={NUMBER_BOX}
                        />
                      </div>
                    )}
                    {/* Without AI on the server there is nothing to switch: the switch stays in its slot, off and disabled, the reason on the second line (Robin 14.12.). */}
                    <SettingsRow
                      label="Players may use AI writing help"
                      hint={aiOnServer ? "Uses the DM's AI access on this server. Sends the player's text to the AI provider. You see every draft in the Notes panel." : 'You see every draft in the Notes panel. Not set up on this server.'}
                    >
                      <OnOff
                        label="Players may use AI writing help"
                        checked={playersMayUseAi}
                        disabled={!aiOnServer}
                        onChange={(on) => void save({ playersMayUseAi: on }, 'Failed to save the AI setting.', 'AI setting saved')}
                      />
                    </SettingsRow>
                    {/* Depends on the switch: shown only while players may use the AI help. */}
                    {playersMayUseAi && (
                      <div className={ROW}>
                        <RowLabel label={<label htmlFor="cs-ai-drafts">Drafts per player per day</label>} hint="Resets at midnight UTC." />
                        <Input
                          id="cs-ai-drafts"
                          type="number"
                          inputMode="numeric"
                          min={1}
                          max={100}
                          value={draftsText}
                          onChange={(e) => setDraftsText(e.target.value)}
                          onBlur={commitDrafts}
                          onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                          className={NUMBER_BOX}
                        />
                      </div>
                    )}
                  </SettingsCard>

                  {/* ════ EXPORT ════ */}
                  <SettingsCard
                    title="Export"
                    className="flex-1"
                    note={<>A <span className="font-mono">.mistwarden</span> archive with maps, creatures, tokens and their files. Characters stay private. Audio adds the tracks your atmosphere plays.</>}
                  >
                    <SettingsRow label="Include audio" hint="The atmosphere music, a larger file">
                      <OnOff label="Include audio" checked={exportIncludeAudio} onChange={setExportIncludeAudio} />
                    </SettingsRow>
                    {/* The card's action under its rows, the last row's 12 px of air above it and no hairline (ROWS). */}
                    {/* Style B's soft button: a flex box, so its words centre on their capitals beside the icon. */}
                    <Button type="button" variant="soft" icon={Download} onClick={handleExport} loading={exporting} className="w-full">
                      {exporting ? 'Exporting' : 'Export campaign'}
                    </Button>
                  </SettingsCard>
                </div>
              </>
            )}

            {/* ════ MEMBERS ════ */}
            {/* Rows with fixed trailing slots: the role (a ghost picker, or a pill where it cannot be changed), then one action; a slot nobody fills stays empty, so each kind keeps its column. */}
            <SettingsCard title="Members" className={cn(!isGmViewer && 'md:col-span-2')}>
              <ul ref={memberListRef}>
                {memberships.map((membership) => {
                  const isSelf = membership.userId === user?.id;
                  const isGm = membership.role === 'GM';
                  const isRemoving = removingMemberId === membership.userId;
                  const pendingRole = pendingRoles[membership.userId];
                  const memberName = membership.user?.displayName ?? 'this member';
                  const line = memberLine(membership, isSelf);
                  const items = menuItems(membership);
                  // Role: a picker for the GM beside everyone but the GM, the campaign's owner included; otherwise the same words without a chevron.
                  const role = isGmViewer && !isGm ? (
                    // Left enabled while busy: a browser moves the focus off a
                    // control disabled under it, and a change from the keyboard
                    // is sent at once. A change made meanwhile is ignored, and
                    // the controlled value puts the choice back.
                    <Select
                      aria-label={`Role of ${memberName}`}
                      title={ROLE_FULL[pendingRole ?? membership.role]}
                      value={pendingRole ?? membership.role}
                      aria-busy={pendingRole !== undefined || undefined}
                      aria-disabled={pendingRole !== undefined || isRemoving || undefined}
                      onChange={(e) => {
                        if (pendingRole !== undefined || isRemoving) return;
                        const next = roleChoice(e.target.value);
                        if (next) void handleChangeRole(membership, next);
                      }}
                      // The closed picker shows the short form; its menu reads the full words.
                      display={ROLE_SHORT[pendingRole ?? membership.role]}
                      className={ROLE_PICKER}
                    >
                      {ROLE_CHOICES.map((choice) => (
                        <option key={choice} value={choice}>{ROLE_FULL[choice]}</option>
                      ))}
                    </Select>
                  ) : (
                    <RowPill full={ROLE_FULL[membership.role] === ROLE_SHORT[membership.role] ? undefined : ROLE_FULL[membership.role]}>{ROLE_SHORT[membership.role]}</RowPill>
                  );
                  return (
                    <StaticLibraryRow
                      key={membership.userId}
                      data-member-row={membership.userId}
                      symbol={<Avatar name={membership.user?.displayName ?? '?'} />}
                      name={membership.user?.displayName ?? 'Unknown'}
                      parts={line ? [line] : []}
                      slots={[
                        // A viewer with no picker anywhere sees pills only: the slot as wide as the widest pill, so they end at the row's edge.
                        { width: isGmViewer ? ROLE_SLOT : PILL_SLOT, node: role },
                        // One ⋯ menu: Make DM (anyone who is not the DM yet, a spectator included, to the DM or the owner) and Remove (not yourself, the GM or the owner).
                        // A viewer who may do nothing with anyone (a player) has no action column.
                        ...(mayActOnMembers ? [{
                          width: ACTION_SLOT,
                          node: items.length > 0 && (
                            <ScenesMenu
                              label={`More for ${memberName}`}
                              sheetTitle={memberName}
                              title="More"
                              items={items}
                              buttonClassName={MORE_BUTTON}
                            >
                              <Ellipsis className="size-5" aria-hidden="true" />
                            </ScenesMenu>
                          ),
                        }] : []),
                      ]}
                    />
                  );
                })}
                {/* Invite: the list's last row, so it sits in the rows' rhythm instead of beside the title. */}
                {isGmViewer && (
                  <li data-row-item="">
                    <button
                      ref={inviteButtonRef}
                      type="button"
                      onClick={() => { setInviteKey((k) => k + 1); setShowInviteModal(true); }}
                      className="row row-lead w-full text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand"
                    >
                      <span className="row-ring"><span className="grid size-full place-items-center rounded-full bg-fill text-ink-secondary"><UserPlus className="size-5" aria-hidden="true" /></span></span>
                      <RowText title="Invite player" line="They join once they accept." />
                    </button>
                  </li>
                )}
              </ul>
            </SettingsCard>

            {/* ════ INVITATIONS: who has been asked, and since when ════ */}
            {/* The members' slots: the role slot stays empty, so Withdraw sits in the column of the ⋯ menus. */}
            {isGmViewer && (
              <SettingsCard title="Invitations">
                {invitations.length === 0 ? (
                  <Row title="No open invitations" off />
                ) : (
                  <ul>
                    {invitations.map((invitation) => (
                      <StaticLibraryRow
                        key={invitation.id}
                        symbol={<Avatar name={invitation.user.displayName} />}
                        name={invitation.user.displayName}
                        parts={[`Invited ${formatRelativeTime(invitation.createdAt, { words: true, dateAfterDays: 30 })}`]}
                        title={invitation.expiresAt ? `Until ${new Date(invitation.expiresAt).toLocaleDateString()}` : undefined}
                        slots={[
                          { width: ROLE_SLOT },
                          {
                            width: ACTION_SLOT,
                            node: (
                              <IconButton
                                icon={X}
                                tone="danger"
                                label={`Withdraw the invitation to ${invitation.user.displayName}`}
                                title="Withdraw the invitation"
                                onClick={() => handleWithdrawInvitation(invitation)}
                                disabled={withdrawingId === invitation.id}
                                className={SLOT_BUTTON}
                              />
                            ),
                          },
                        ]}
                      />
                    ))}
                  </ul>
                )}
              </SettingsCard>
            )}

            {/* ════ DELETE CAMPAIGN: last, full width ════ */}
            {mayDelete && (
              <SettingsCard
                tone="danger"
                title="Delete campaign"
                className="md:col-span-2"
                note="Removes maps, tokens, chat and sessions for good. Characters and uploads stay with their owners."
              >
                {isGmViewer && campaign.isPractice && (
                  <SettingsSplitRow
                    action={
                      <Button type="button" variant="secondary" onClick={() => setShowResetConfirm(true)} disabled={resettingPractice} className="h-11 w-full">
                        <RotateCcw className="mr-2 inline-block size-4" aria-hidden="true" />
                        <span className={CAP}>Reset campaign</span>
                      </Button>
                    }
                  >
                    <p className={cn(SUB_LINE, CAP)}>
                      Puts the scenes, tokens, fog, notes, gallery, past sessions, token templates, campaign items and spells, atmosphere, handbook, chat, dice log and initiative order back as they were. Members and their characters stay. Invite a second account first, and the reset gives that player tokens, a picture and a whisper to try.
                    </p>
                  </SettingsSplitRow>
                )}
                <SettingsSplitRow
                  align="end"
                  action={
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => setShowDeleteConfirm(true)}
                      disabled={!deleteNameMatches || deletingCampaign}
                      className="h-12 w-full border-[rgb(var(--rgb-danger)/0.6)]! text-danger-ink! hover:bg-danger/10! hover:text-danger-ink!"
                    >
                      <Trash2 className="mr-2 inline-block size-4" aria-hidden="true" />
                      <span className={CAP}>{deletingCampaign ? 'Deleting' : 'Delete campaign'}</span>
                    </Button>
                  }
                >
                  <SettingsField label={<>Type <b className="font-bold">{campaign.name}</b> to confirm</>} htmlFor="cs-delete-confirm">
                    <Input
                      id="cs-delete-confirm"
                      type="text"
                      value={deleteConfirmName}
                      onChange={(e) => setDeleteConfirmName(e.target.value)}
                      className={cn(FIELD, 'border-danger/30 focus:border-danger/60 focus:ring-danger/20')}
                      placeholder={campaign.name}
                      autoComplete="off"
                    />
                  </SettingsField>
                </SettingsSplitRow>
              </SettingsCard>
            )}
          </div>
        )}
      </SettingsPage>

      {/* Remove member confirm dialog, named for the member's role */}
      <ConfirmDialog
        isOpen={!!memberToRemove}
        title={`Remove ${removingRole}`}
        message={`Remove ${memberToRemove?.user?.displayName ?? `this ${removingRole.toLowerCase()}`} from "${campaign.name}"? They will lose access to the campaign immediately.`}
        confirmLabel="Remove"
        cancelLabel="Cancel"
        variant="danger"
        onConfirm={handleConfirmRemoveMember}
        onCancel={() => setMemberToRemove(null)}
      />

      {/* Hand over the Dungeon Master role: confirm dialog */}
      <ConfirmDialog
        isOpen={!!memberToPromote}
        title={`Hand over the ${ROLE_FULL[CampaignRole.GM]} role`}
        message={`Make ${memberToPromote?.user?.displayName ?? 'this player'} the ${ROLE_FULL[CampaignRole.GM]} of "${campaign.name}"? They get the ${ROLE_FULL[CampaignRole.GM]}'s controls.`}
        confirmLabel="Make them DM"
        cancelLabel="Cancel"
        onConfirm={handleConfirmMakeGm}
        onCancel={() => setMemberToPromote(null)}
        list
      >
        {memberToPromote && (
          <>
          <PictureGroup
            name="Roles"
            note={`You stay in the campaign and can be made ${ROLE_FULL[CampaignRole.GM]} again later.`}
            rows={[memberToPromote, ...memberships.filter((m) => m.role === CampaignRole.GM)].map((m) => ({
              id: m.userId,
              lead: <span className="size-10"><Avatar name={m.user?.displayName ?? '?'} /></span>,
              title: m.userId === user?.id ? 'You' : m.user?.displayName ?? 'Unknown',
              trailing: <Change words from={ROLE_SHORT[m.role]} to={ROLE_SHORT[m.userId === memberToPromote.userId ? CampaignRole.GM : CampaignRole.PLAYER]} />,
            }))}
          />
          {/* The server moves them with the seat (PUT members, role transfer). */}
          <ListGroup name="Goes with the role" rows={[{ id: 'npcs', symbol: <ScrollText aria-hidden="true" />, title: 'NPC sheets', parts: ['Move to the new DM'] }]} />
          <ListGroup name="Stays" rows={[{ id: 'owner', symbol: <Crown aria-hidden="true" />, title: 'Campaign ownership', parts: ['Does not change'] }]} />
          </>
        )}
      </ConfirmDialog>

      {/* Practice campaign reset confirm dialog */}
      <ConfirmDialog
        isOpen={showResetConfirm}
        title="Reset campaign"
        message={`Reset "${campaign.name}"?`}
        confirmLabel="Reset"
        cancelLabel="Cancel"
        variant="danger"
        isLoading={resettingPractice}
        onConfirm={handleResetPractice}
        onCancel={() => setShowResetConfirm(false)}
        list
      >
        <ListGroup name="Starts over" rows={RESET_STARTS_OVER} />
        <ListGroup name="Stays" rows={RESET_STAYS} />
      </ConfirmDialog>

      {/* Final delete confirm dialog */}
      <ConfirmDialog
        isOpen={showDeleteConfirm}
        title="Delete Campaign"
        message={`Are you absolutely sure you want to permanently delete "${campaign.name}"? This cannot be undone.`}
        confirmLabel="Delete Forever"
        cancelLabel="Cancel"
        variant="danger"
        isLoading={deletingCampaign}
        onConfirm={handleDeleteCampaign}
        onCancel={() => setShowDeleteConfirm(false)}
      />

      {/* Invite player modal */}
      {/* Mounted from its first opening on, so it fades out on close. */}
      {inviteKey > 0 && (
        <InvitePlayerModal
          key={inviteKey}
          open={showInviteModal}
          campaignId={campaign.id}
          onClose={() => setShowInviteModal(false)}
          // The invite dialog says it was sent. Nothing on the campaign
          // changes until it is accepted, which the roster hears about; the
          // new invitation joins the Invitations card.
          onSuccess={() => { setShowInviteModal(false); void loadInvitations(); }}
        />
      )}
    </>
  );
}
