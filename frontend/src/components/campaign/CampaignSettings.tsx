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
  ChevronRight,
  CirclePlay, Crown,
  Link2,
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
  User,
  Users,
  Info,
  Mail,
  Scale,
  Settings,
  Palette,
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
import type { AccessRevoked, AssignableCampaignRole, CampaignMembership, CampaignInvitationSummary, InviteLinkState, UpdateCampaignRequest } from '@/types';
import Button from '@/components/ui/Button';
import { ColourGrid } from './map/cardParts';
import { PLAYER_COLOR_NAMES, PLAYER_COLORS } from '@/utils/memberColors';
import { playerColor } from '@/utils/playerColor';
import { RingSymbol } from '@/components/common/ChangeList';
import OpenRow from '@/components/common/OpenRow';
import { facts } from '@/components/common/rowParts';
import RemoveMemberDialog, { LINK_OFF, removedWords } from './RemoveMemberDialog';
import { Row, RowGroup, RowText } from '@/components/ui/Row';
import IconButton from '@/components/ui/IconButton';
import { MEMBERS_LABEL } from './campaignNames';
import { GHOST_IN_ROW } from './map/cardParts';
import { Input, Select, Textarea } from '@/components/ui/Input';
import { FIELD, NEXT_COLUMN, OnOff, ROW, RowLabel, SettingsField, SettingsRow } from '@/components/ui/SettingsBlocks';
import PageFrame from '@/components/ui/PageFrame';
import HeadTabs, { type HeadTab } from '@/components/sheet-head/HeadTabs';
import { sheetTabPanel } from '@/components/character-sheets/SheetTabs';
import { CLOSE_BUTTON } from '@/components/ui/Modal';
import { apiErrorMessage } from '@/utils/errors';
import { formatRelativeTime, dayText } from '@/utils/format';
import { inviteLinkCount } from '@/utils/inviteLinkText';
import { CAMPAIGN_ROLE_LABEL as ROLE_FULL, CAMPAIGN_ROLE_SHORT as ROLE_SHORT, isCampaignOwner } from '@/utils/campaignRoles';
import { CAMPAIGN_LIMITS } from '@/constants/campaignLimits';
import { cn } from '@/utils/cn';
import { Avatar, RowPill, StaticLibraryRow } from './LibraryRow';
import { ListGroup, type ListRow } from '@/components/common/ChangeList';
import ScenesMenu from './ScenesMenu';
import HandOverDialog from './HandOverDialog';
import RulesSettings from './RulesSettings';
import { useCampaignSave } from './useCampaignSave';
import { useServerConfigQuery } from '@/hooks/queries';

interface CampaignSettingsProps {
  /** Back to the table. */
  onClose: () => void;
  /** The tab it opens on (an Automation hint opens Rules); Campaign by default. */
  initialTab?: SettingsTabId;
  /** The rule the Rules tab opens at, by its key. */
  initialRule?: string;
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
export const NUMBER_BOX = 'min-h-11 w-16! shrink-0 bg-surface-dark! px-2! text-center text-base font-semibold [font-variant-numeric:lining-nums_tabular-nums] [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none';
/** A member's and an invitation's trailing slots, in px: the role (a ghost picker or a pill), then one 44 px action. */
const ROLE_SLOT = 64;
const PILL_SLOT = 44;
const ACTION_SLOT = 44;
/** A member's colour as it stands in their row, and in the button that changes it. */
const colourName = (colour: string) => PLAYER_COLOR_NAMES[(PLAYER_COLORS as readonly string[]).indexOf(colour)] ?? 'Custom';
/** An icon slot's button: 44 px, no outline; 8 px of it given back above and below (an unfilled control never sets the row height). */
const SLOT_BUTTON = '-my-2 -mr-3 size-11! pointer-coarse:size-11! border-transparent!';
/** The role picker in its slot: a ghost select as wide as the slot, its words 8 px in (as a pill's beside it), 44 px high. */
const ROLE_PICKER = 'min-h-11! w-16 pl-2! text-base text-ink-secondary! aria-disabled:opacity-60';
/** The ⋯ button of a member's row (opens Make DM / Remove): the same 44 px slot, its overhang given back as SLOT_BUTTON's. */
const MORE_BUTTON = '-my-2 -mr-3 inline-flex size-11 shrink-0 items-center justify-center rounded-[10px] border border-transparent text-ink-muted hover:bg-ink/5 hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand aria-expanded:border-brand aria-expanded:bg-brand/20 aria-expanded:text-brand-ink';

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
  resetRow(Library, 'Saved tokens, items and spells', 'The campaign\'s own'),
  resetRow(Music, 'Moods and music'),
  resetRow(MessageSquare, 'Chat, dice log and initiative', 'The chat\'s messages are deleted'),
  resetRow(BookText, 'Handbook', 'Its text is put back'),
  resetRow(User, 'Practice Hero', 'The sample character\'s sheet is put back'),
];
const RESET_STAYS = [resetRow(Users, 'Members and their other characters'), resetRow(Radio, 'A session still open')];

export default function CampaignSettings({ onClose, onDeleted, initialTab = 'campaign', initialRule }: CampaignSettingsProps) {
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
  // What the form was filled with, or last saved. Until then its boxes are empty and closing saves nothing (it emptied the
  // description); after it only what was typed is saved, never an old text over one changed elsewhere meanwhile.
  const [seeded, setSeeded] = useState<{ id: string; name: string; description: string | null } | null>(null);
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
  const [memberToPromote, setMemberToPromote] = useState<CampaignMembership | null>(null);
  const [promotingMemberId, setPromotingMemberId] = useState<string | null>(null);
  // The role each Role picker shows while its change is on its way, by member;
  // the membership's own role otherwise.
  const [pendingRoles, setPendingRoles] = useState<Record<string, AssignableCampaignRole>>({});
  // Whose colors are open, under their row.
  const [colourOf, setColourOf] = useState<string | null>(null);
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [inviteKey, setInviteKey] = useState(0);
  // The invitations that still stand, for the GM to see and withdraw.
  const [invitations, setInvitations] = useState<CampaignInvitationSummary[]>([]);
  /** The invitation link while somebody can still join with it. */
  const [openLink, setOpenLink] = useState<(InviteLinkState & { waiting: number }) | null>(null);
  const [withdrawingId, setWithdrawingId] = useState<string | null>(null);

  // ── Export ────────────────────────────────────
  const [exporting, setExporting] = useState(false);
  const [exportIncludeNotes, setExportIncludeNotes] = useState(true);
  const [exportIncludeAudio, setExportIncludeAudio] = useState(false);
  /** Why the server would refuse the export as it is set, said before it is started. */
  const [exportRefusal, setExportRefusal] = useState<string | null>(null);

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
      setSeeded({ id: campaign.id, name: campaign.name, description: campaign.description ?? null });
      setSecondsText(String(campaign.chatCooldownSeconds));
      setDraftsText(String(campaign.aiDraftsPerDay ?? 10));
      setDeleteConfirmName('');
      setActiveTab(initialTab);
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
  const loadLink = useCallback(async () => {
    if (!campaign?.id) return;
    // Without an answer the row stays as it is; the Invite player window says what went wrong.
    const read = await api.getInviteLink(campaign.id).catch(() => null);
    if (read) setOpenLink(read.link && read.link.uses < read.link.maxUses ? { ...read.link, waiting: read.waiting } : null);
  }, [campaign?.id]);

  useEffect(() => {
    if (!isGmViewer || activeTab !== 'campaign' || !campaign?.id) return;
    let current = true;
    setExportRefusal(null);
    void (async () => {
      // Without an answer the export can still be started, and says itself what is wrong.
      const refusal = await api.checkCampaignExport(campaign.id, { includeAudio: exportIncludeAudio, includeNotes: exportIncludeNotes }).catch(() => null);
      if (current) setExportRefusal(refusal);
    })();
    return () => { current = false; };
  }, [campaign?.id, isGmViewer, activeTab, exportIncludeAudio, exportIncludeNotes]);

  useEffect(() => {
    if (!isGmViewer || activeTab !== 'campaign') return;
    void loadInvitations();
    void loadLink();
  }, [isGmViewer, activeTab, loadInvitations, loadLink]);
  const openInvite = () => { setInviteKey((k) => k + 1); setShowInviteModal(true); };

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
    // The index counts every row, so your own is left out only after the cut (its ⋯ holds your color only).
    const at = Math.max(removed.index, 0);
    const near = [...rows.slice(at), ...rows.slice(0, at).reverse()].filter((row) => row.dataset.memberRow !== user?.id);
    for (const row of near) {
      const control = firstControl(row);
      if (control) {
        control.focus();
        return;
      }
    }
    inviteButtonRef.current?.focus();
  }, [removingMemberId, user?.id]);

  // A name or description still being typed when the page closes (Escape does not leave the box) is saved too.
  const commitGeneralRef = useRef<() => void>(() => undefined);
  useEffect(() => () => commitGeneralRef.current(), []);

  if (!campaign) return null;

  const memberships: CampaignMembership[] = campaign.memberships ?? [];

  const handleWithdrawInvitation = async (invitation: CampaignInvitationSummary) => {
    setWithdrawingId(invitation.id);
    try {
      const { inviteLinkEnded } = await api.withdrawCampaignInvitation(campaign.id, invitation.id);
      setInvitations((prev) => prev.filter((i) => i.id !== invitation.id));
      showToast(`Withdrew the invitation to ${invitation.user.displayName}${inviteLinkEnded ? LINK_OFF : ''}`, 'success');
      if (inviteLinkEnded) setOpenLink(null);
    } catch (err) {
      showToast(apiErrorMessage(err) ?? 'Failed to withdraw the invitation.', 'error');
    } finally {
      setWithdrawingId(null);
    }
  };

  // ── Handlers ─────────────────────────────────

  /** Saves the name and the description when they differ from the campaign's; an emptied name is refused and put back. */
  const commitGeneral = () => {
    if (!isGmViewer || seeded?.id !== campaign.id) return;
    const patch: UpdateCampaignRequest = {};
    const trimmedName = name.trim();
    if (!trimmedName) {
      showToast('Campaign name cannot be empty.', 'error');
      setName(campaign.name);
    } else if (trimmedName !== seeded.name) {
      patch.name = trimmedName;
    }
    // An emptied box clears the description; leaving it out kept the old one.
    const nextDescription = description.trim() || null;
    if (nextDescription !== seeded.description) patch.description = nextDescription;
    const key = JSON.stringify(patch);
    if (key === '{}' || key === lastSent.current) return;
    lastSent.current = key;
    void save(patch, 'Failed to save settings.', 'Campaign settings saved').then((saved) => {
      if (saved) {
        setSeeded({ ...seeded, ...(patch.name && { name: patch.name }), ...('description' in patch && { description: nextDescription }) });
        return;
      }
      lastSent.current = '';
      if (patch.name) setName(campaign.name);
      if ('description' in patch) setDescription(campaign.description ?? '');
    });
  };
  commitGeneralRef.current = commitGeneral;

  const chatCooldownEnabled = shown.chatCooldownEnabled ?? campaign.chatCooldownEnabled;
  const playersMayUseAi = aiOnServer && (shown.playersMayUseAi ?? campaign.playersMayUseAi ?? false);
  const showOlderMessages = shown.showOlderMessages ?? campaign.showOlderMessages ?? false;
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
      const { inviteLinkEnded } = await api.removeCampaignMember(campaign.id, memberToRemove.userId);
      await refreshCampaign();
      showToast(removedWords(memberToRemove, inviteLinkEnded), 'success');
      if (inviteLinkEnded) setOpenLink(null);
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

  const handleColor = async (userId: string, color: string) => {
    try {
      await api.changeCampaignMemberColor(campaign.id, userId, color);
      await refreshCampaign();
      setColourOf(null);
    } catch (err) {
      showToast(apiErrorMessage(err) ?? 'Failed to change the color.', 'error');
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
        { includeAudio: exportIncludeAudio, includeNotes: exportIncludeNotes },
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
    if (isGmViewer || membership.userId === user?.id) {
      items.push({ kind: 'command', id: 'color', label: 'Color', icon: Palette, run: () => setColourOf((open) => (open === membership.userId ? null : membership.userId)) });
    }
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
  const tabs: HeadTab<SettingsTabId>[] = [
    { id: 'campaign', label: 'Campaign', icon: Settings },
    ...(isGmViewer ? [{ id: 'rules', label: 'Rules', icon: Scale } as const] : []),
  ];
  // A tab the viewer lost (the GM seat handed over) falls back to Campaign.
  const tab: SettingsTabId = tabs.some((t) => t.id === activeTab) ? activeTab : 'campaign';

  // Whether the viewer may do anything with a member (the GM, or an owner who may take the seat back): else no action column.

  return (
    <>
      <PageFrame
        floating
        icon={Settings}
        title={isGmViewer ? 'Campaign settings' : isOwner ? 'Owner settings' : MEMBERS_LABEL}
        subtitle={campaign.name}
        headActions={(
          <button type="button" onClick={onClose} aria-label="Back to the table" title="Back to the table." className={CLOSE_BUTTON}>
            <X aria-hidden="true" />
          </button>
        )}
        // One tab is no choice: a player gets the head's line instead of the bar.
        tabs={tabs.length > 1 ? <HeadTabs id="settings" label="Settings sections" flush tabs={tabs} active={tab} onSelect={setActiveTab} /> : undefined}
      >
      <div {...(tabs.length > 1 ? sheetTabPanel('settings', tab) : {})} className="pb-4">
        {tab === 'rules' && (
          <>
            <RulesSettings rule={initialRule} />
            <p className="mt-4 text-sm text-ink-muted">Changes apply at once for everyone in the campaign. Saved automatically.</p>
          </>
        )}

        {tab === 'campaign' && (
          <div className="md:grid md:grid-cols-2 md:items-start md:gap-x-8">
            {isGmViewer && (
              // Ends in a row, whose 12 px below its ink would add to the 28 over Delete campaign where this column is the longer one.
              <div className="flex min-w-0 flex-col md:-mb-3">
                {/* ════ GENERAL ════ */}
                <RowGroup title="General" icon={Info}>
                  <SettingsField label="Name" htmlFor="cs-name" className="fields-mid">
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
                  <SettingsField label="Description" htmlFor="cs-description" grow className="fields-mid" hint={<span className="flex justify-between gap-4"><span>Everyone in the campaign can read this.</span><span className="shrink-0">{description.length} of {CAMPAIGN_LIMITS.maxDescriptionLength}</span></span>}>
                    <Textarea
                      id="cs-description"
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      onBlur={commitGeneral}
                      maxLength={CAMPAIGN_LIMITS.maxDescriptionLength}
                      className={cn(FIELD, 'min-h-[12.3125rem] flex-1 py-2! leading-5')}
                      placeholder="Describe your campaign"
                    />
                  </SettingsField>
                </RowGroup>

                {/* ════ CHAT AND PLAYERS ════ */}
                <RowGroup title="Session" icon={CirclePlay}>
                  <SettingsRow label="End a forgotten session" hint="After this long without play.">
                    <Select className={GHOST_IN_ROW} aria-label="End a forgotten session" value={String(campaign.endSessionAfterHours ?? 24)}
                      onChange={(e) => void save({ endSessionAfterHours: Number(e.target.value) }, 'Failed to save the session setting.', 'Session setting saved')}>
                      <option value="0">Off</option>
                      <option value="12">12 hours</option>
                      <option value="24">24 hours</option>
                      <option value="48">48 hours</option>
                    </Select>
                  </SettingsRow>
                </RowGroup>

                <RowGroup title="Chat and players" icon={MessageSquare}>
                    <SettingsRow label="Show older messages to new players" hint="Off, they read chat and rolls from when they joined.">
                      <OnOff
                        label="Show older messages to new players"
                        checked={showOlderMessages}
                        onChange={(on) => void save({ showOlderMessages: on }, 'Failed to save chat settings.', 'Chat settings saved')}
                      />
                    </SettingsRow>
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
                </RowGroup>
              </div>
            )}

            <div className={isGmViewer ? NEXT_COLUMN : 'flex min-w-0 flex-col md:col-span-2'}>
            {/* ════ MEMBERS ════ */}
            {/* Rows with fixed trailing slots: the role (a ghost picker, or a pill where it cannot be changed), then one action; a slot nobody fills stays empty, so each kind keeps its column. */}
            <RowGroup title="Members" icon={Users}>
              <ul ref={memberListRef}>
                {memberships.map((membership) => {
                  const isSelf = membership.userId === user?.id;
                  const isGm = membership.role === 'GM';
                  const isRemoving = removingMemberId === membership.userId;
                  const pendingRole = pendingRoles[membership.userId];
                  const memberName = membership.user?.displayName ?? 'this member';
                  const line = memberLine(membership, isSelf);
                  const items = menuItems(membership);
                  // Their color at the table rings their picture; ⋯ › Color picks another.
                  const colour = membership.color ?? playerColor(membership.userId);
                  const mayColour = isSelf || isGmViewer;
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
                    <RowPill className="text-ink-secondary" full={ROLE_FULL[membership.role] === ROLE_SHORT[membership.role] ? undefined : ROLE_FULL[membership.role]}>{ROLE_SHORT[membership.role]}</RowPill>
                  );
                  return (
                    <StaticLibraryRow
                      key={membership.userId}
                      data-member-row={membership.userId}
                      symbol={<span className="size-10" title={`Color: ${colourName(colour)}.`}><Avatar name={membership.user?.displayName ?? '?'} ring={colour} /></span>}
                      name={membership.user?.displayName ?? 'Unknown'}
                      parts={line ? [line] : []}
                      slots={[
                        // A viewer with no picker anywhere sees pills only: the slot as wide as the widest pill, so they end at the row's edge.
                        { width: isGmViewer ? ROLE_SLOT : PILL_SLOT, node: role },
                        // One ⋯ menu: Color (your own, or anyone's to the DM), Make DM (anyone who is not the DM yet, a spectator included,
                        // to the DM or the owner) and Remove (not yourself, the GM or the owner).
                        {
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
                        },
                      ]}
                    >
                      {colourOf === membership.userId && mayColour && (
                        // Under the name, except where six 44 px swatches would touch.
                        <div data-card-body="" className="flex flex-col pb-3 pl-13 max-[389px]:pl-0">
                          <ColourGrid
                            label="Color"
                            custom={false}
                            valueName={colourName(colour)}
                            swatches={PLAYER_COLORS.map((value, i) => ({
                              name: PLAYER_COLOR_NAMES[i],
                              value,
                              taken: memberships.find((m) => m.color === value && m.userId !== membership.userId)?.user?.displayName,
                            }))}
                            value={colour}
                            onChange={(next) => { if (next !== colour) void handleColor(membership.userId, next); }}
                          />
                        </div>
                      )}
                    </StaticLibraryRow>
                  );
                })}
                {/* Invite: the list's last row, so it sits in the rows' rhythm instead of beside the title. */}
                {isGmViewer && (
                  <li data-row-item="">
                    <button
                      ref={inviteButtonRef}
                      type="button"
                      onClick={openInvite}
                      className="row row-lead w-full text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand"
                    >
                      <span className="row-ring"><span className="grid size-full place-items-center rounded-full border-[1.5px] border-ink/20 text-ink-secondary"><UserPlus className="size-5" aria-hidden="true" /></span></span>
                      <RowText title="Invite player" line="They join once they accept." />
                    </button>
                  </li>
                )}
              </ul>
            </RowGroup>

            {/* ════ INVITATIONS: who has been asked, and since when ════ */}
            {/* The members' slots: the role slot stays empty, so Withdraw sits in the column of the ⋯ menus. */}
            {isGmViewer && (
              <RowGroup title="Invitations" icon={Mail}>
                {openLink && (
                  <OpenRow
                    lead={<RingSymbol grey><Link2 aria-hidden="true" /></RingSymbol>}
                    title="Invitation link"
                    line={facts(inviteLinkCount(openLink, openLink.waiting), `Until ${dayText(openLink.expiresAt)}`)}
                    label="Invitation link, open Invite player"
                    trailing={<ChevronRight className="size-5 text-ink-muted" aria-hidden="true" />}
                    onOpen={openInvite}
                  />
                )}
                {invitations.length === 0 ? !openLink && (
                  <Row lead={<RingSymbol grey><Mail aria-hidden="true" /></RingSymbol>} title="No open invitations." off />
                ) : (
                  <ul>
                    {invitations.map((invitation) => (
                      <StaticLibraryRow
                        key={invitation.id}
                        symbol={<Avatar name={invitation.user.displayName} />}
                        name={invitation.user.displayName}
                        parts={[`Invited ${formatRelativeTime(invitation.createdAt, { words: true, dateAfterDays: 30 })}.`]}
                        title={invitation.expiresAt ? `Until ${dayText(invitation.expiresAt)}` : undefined}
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
                                className={cn(SLOT_BUTTON, '[&_svg]:size-5!')}
                              />
                            ),
                          },
                        ]}
                      />
                    ))}
                  </ul>
                )}
              </RowGroup>
            )}

            {/* ════ EXPORT ════ */}
            {isGmViewer && (
              <RowGroup
                title="Export"
                icon={Download}
                note={<>A .mistwarden archive with scenes, tokens, your own creatures, spells, items, options and tables, their files and the campaign’s settings. It is no full backup. Left out are characters, everyone else’s notes, handouts, sessions, chat and dice log, running effects and clocks, the initiative order, secrets of items, saved rolls, favorite creatures, members and invitations, the choice of books, and files nothing in the archive uses. Download notes in the Notes panel. Notes add yours and your lore, for whoever gets the file to read. Audio adds the tracks your atmosphere plays.</>}
              >
                <SettingsRow label="Include my notes" hint="Whoever gets the file can read them.">
                  <OnOff label="Include my notes" checked={exportIncludeNotes} onChange={setExportIncludeNotes} />
                </SettingsRow>
                <SettingsRow label="Include audio" hint="The atmosphere music, a larger file.">
                  <OnOff label="Include audio" checked={exportIncludeAudio} onChange={setExportIncludeAudio} />
                </SettingsRow>
                <div role="status" className="row-list-ruled">{exportRefusal && <Row title="Too large to export" line={exportRefusal} />}</div>
                {/* Style B's soft button: a flex box, so its words centre on their capitals beside the icon. */}
                <Button type="button" variant="soft" icon={Download} onClick={handleExport} loading={exporting} disabled={exportRefusal !== null} className="mt-3 h-11 w-full">
                  {exporting ? 'Exporting' : 'Export campaign'}
                </Button>
              </RowGroup>
            )}
            </div>

            {/* ════ PRACTICE, then DELETE CAMPAIGN: last, over both columns ════ */}
            {mayDelete && isGmViewer && campaign.isPractice && (
              <RowGroup
                title="Reset campaign"
                icon={RotateCcw}
                note="Puts the scenes, tokens, fog, notes, gallery, past sessions, saved tokens, campaign items and spells, atmosphere, handbook, chat, dice log and initiative order back as they were. Members and their characters stay. Invite a second account first, and the reset gives that player tokens, a picture and a whisper to try."
                className="md:col-span-2"
              >
                <Button type="button" variant="soft" icon={RotateCcw} onClick={() => setShowResetConfirm(true)} disabled={resettingPractice} className="h-11 w-full">
                  Reset campaign
                </Button>
              </RowGroup>
            )}

            {mayDelete && (
              <RowGroup
                title="Delete campaign"
                icon={Trash2}
                note="Removes scenes, tokens, chat, sessions, and everyone’s notes and handouts for good. Characters and uploads stay with their owners. To keep notes, download them in the Notes panel first."
                className="md:col-span-2 [&_.group-head]:text-danger-ink! [&_.group-head_svg]:text-danger-ink!"
              >
                <div className="md:grid md:grid-cols-2 md:items-end md:gap-x-8">
                  <SettingsField label={<>Type <b className="font-bold">{campaign.name}</b> to confirm</>} htmlFor="cs-delete-confirm" className="fields-mid">
                    <Input
                      id="cs-delete-confirm"
                      type="text"
                      value={deleteConfirmName}
                      onChange={(e) => setDeleteConfirmName(e.target.value)}
                      className={FIELD}
                      placeholder={campaign.name}
                      autoComplete="off"
                    />
                  </SettingsField>
                  <Button
                    type="button"
                    variant="soft"
                    icon={Trash2}
                    onClick={() => setShowDeleteConfirm(true)}
                    disabled={!deleteNameMatches || deletingCampaign}
                    className="h-11 w-full enabled:text-danger-ink! max-md:mt-4"
                  >
                    {deletingCampaign ? 'Deleting' : 'Delete campaign'}
                  </Button>
                </div>
              </RowGroup>
            )}
          </div>
        )}
      </div>
      </PageFrame>

      {/* Remove member confirm dialog, named for the member's role */}
      <RemoveMemberDialog campaign={campaign} member={memberToRemove} onConfirm={() => void handleConfirmRemoveMember()} onCancel={() => setMemberToRemove(null)} />

      <HandOverDialog campaign={campaign} member={memberToPromote} viewerId={user?.id} onConfirm={handleConfirmMakeGm} onCancel={() => setMemberToPromote(null)} />

      {/* Practice campaign reset confirm dialog */}
      <ConfirmDialog
        isOpen={showResetConfirm}
        title="Reset campaign"
        icon={RotateCcw}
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
        title="Delete campaign"
        icon={Trash2}
        message={`Are you absolutely sure you want to permanently delete "${campaign.name}", with everyone’s notes and handouts? This cannot be undone.`}
        confirmLabel="Delete forever"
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
          // The link may have been made or turned off in it.
          onClose={() => { setShowInviteModal(false); void loadLink(); }}
          // The invite dialog says it was sent. Nothing on the campaign
          // changes until it is accepted, which the roster hears about; the
          // new invitation joins the Invitations card.
          onSuccess={() => { setShowInviteModal(false); void loadInvitations(); void loadLink(); }}
        />
      )}
    </>
  );
}
