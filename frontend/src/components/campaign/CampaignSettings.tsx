// Modified for Mistwarden on 2026-12-04: campaign archives are exported as .mistwarden; .cozyvtt still imports.
// Modified for Mistwarden on 2026-12-11: a page with tabs (boards Campaign, CampaignTablet, CampaignPhone)
// instead of a slide-over; the table's switches moved to the Rules tab, Export got its own tab.
// ============================================
// CampaignSettings
// The campaign settings page's body: General, Rules, Chat, Members, Export
// and Danger zone. A member who is not the GM sees Members (and Danger zone
// when they may delete the campaign).
// ============================================

import { useState, useEffect, useCallback, useRef } from 'react';
import {
  X,
  Save,
  Loader2,
  Users,
  Trash2,
  UserMinus,
  UserPlus,
  AlertTriangle,
  ShieldCheck,
  Crown,
  MessageCircle,
  Download,
  RotateCcw,
} from 'lucide-react';
import { useCampaign } from '@/contexts/CampaignContext';
import { useToast } from '@/contexts/ToastContext';
import { useAuth } from '@/contexts/AuthContext';
import api from '@/services/api';
import campaignService from '@/services/campaign.service';
import InvitePlayerModal from './InvitePlayerModal';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import { CampaignRole } from '@/types';
import type { AccessRevoked, AssignableCampaignRole, CampaignMembership, CampaignInvitationSummary } from '@/types';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import Button from '@/components/ui/Button';
import { apiErrorMessage } from '@/utils/errors';
import { CAMPAIGN_ROLE_LABEL, isCampaignOwner } from '@/utils/campaignRoles';
import { CAMPAIGN_LIMITS } from '@/constants/campaignLimits';
import { cn } from '@/utils/cn';
import RulesSettings from './RulesSettings';

interface CampaignSettingsProps {
  /** Back to the table. */
  onClose: () => void;
  /**
   * Told once the campaign is deleted, with the notice every tab of the
   * campaign is sent too (useAccessRevoked says it once, whichever comes
   * first, and goes to the dashboard).
   */
  onDeleted: (revoked: AccessRevoked) => void;
}

// ============================================
// Tab type
// ============================================

type SettingsTab = 'general' | 'rules' | 'chat' | 'members' | 'export' | 'danger';

/** What the Role picker beside a member offers, in its order. */
const ROLE_CHOICES = [CampaignRole.PLAYER, CampaignRole.SPECTATOR] as const satisfies readonly AssignableCampaignRole[];

/** The picker's value as a role it offers. */
const roleChoice = (value: string): AssignableCampaignRole | undefined => ROLE_CHOICES.find((role) => role === value);

/** On a phone the tabs fill equal columns of a six-column grid, every row flush: 1 to 3 in one row, 4 as 2 and 2, 5 as 3 and 2. */
function tabSpan(count: number, index: number): string {
  if (count === 1) return 'col-span-6 md:col-span-1';
  if (count === 2) return 'col-span-3 md:col-span-1';
  if (count === 4 || (count === 5 && index >= 3)) return 'col-span-3 md:col-span-1';
  return 'col-span-2 md:col-span-1';
}

export default function CampaignSettings({ onClose, onDeleted }: CampaignSettingsProps) {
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
  const isOwner = isCampaignOwner(campaign, user?.id);
  const mayDelete = isOwner || user?.platformRole === 'ADMIN';

  // ── Tab ─────────────────────────────────────
  const [activeTab, setActiveTab] = useState<SettingsTab>('general');

  // ── General settings form ────────────────────
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [savingGeneral, setSavingGeneral] = useState(false);

  // ── Chat settings ────────────────────────────
  const [chatCooldownEnabled, setChatCooldownEnabled] = useState(false);
  const [chatCooldownSeconds, setChatCooldownSeconds] = useState(5);
  const [savingChat, setSavingChat] = useState(false);

  // ── Members ──────────────────────────────────
  const [removingMemberId, setRemovingMemberId] = useState<string | null>(null);
  const [memberToRemove, setMemberToRemove] = useState<CampaignMembership | null>(null);
  // The member just removed and where their row stood, so the focus can stay
  // in the list once the removal has finished.
  const removedMember = useRef<{ userId: string; index: number } | null>(null);
  const memberListRef = useRef<HTMLDivElement>(null);
  const inviteButtonRef = useRef<HTMLButtonElement>(null);
  // What Remove's question calls the member asked about.
  const removingRole = memberToRemove ? CAMPAIGN_ROLE_LABEL[memberToRemove.role] : CAMPAIGN_ROLE_LABEL[CampaignRole.PLAYER];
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

  // ── Danger zone ──────────────────────────────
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
      setChatCooldownEnabled(campaign.chatCooldownEnabled);
      setChatCooldownSeconds(campaign.chatCooldownSeconds);
      setDeleteConfirmName('');
      setActiveTab(isGmViewer ? 'general' : 'members');
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- seeds the form for another campaign; a refetch of the same one must keep what the GM typed
  }, [campaign?.id]);

  const loadInvitations = useCallback(async () => {
    if (!campaign?.id) return;
    try {
      setInvitations((await api.listCampaignInvitations(campaign.id)).invitations);
    } catch (err) {
      showToast(apiErrorMessage(err) ?? 'Could not load the pending invitations', 'error');
    }
  }, [campaign?.id, showToast]);

  useEffect(() => {
    if (isGmViewer && activeTab === 'members') void loadInvitations();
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
      (stayed.querySelector<HTMLElement>('[data-remove-member]') ?? firstControl(stayed))?.focus();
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

  if (!campaign) return null;

  const memberships: CampaignMembership[] = campaign.memberships ?? [];

  const handleWithdrawInvitation = async (invitation: CampaignInvitationSummary) => {
    setWithdrawingId(invitation.id);
    try {
      await api.withdrawCampaignInvitation(campaign.id, invitation.id);
      setInvitations((prev) => prev.filter((i) => i.id !== invitation.id));
      showToast(`Withdrew the invitation to ${invitation.user.displayName}`, 'success');
    } catch (err) {
      showToast(apiErrorMessage(err) ?? 'Failed to withdraw the invitation', 'error');
    } finally {
      setWithdrawingId(null);
    }
  };

  // ── Handlers ─────────────────────────────────

  const handleSaveGeneral = async () => {
    const trimmedName = name.trim();
    if (!trimmedName) {
      showToast('Campaign name cannot be empty', 'error');
      return;
    }
    setSavingGeneral(true);
    try {
      await campaignService.updateCampaign(campaign.id, {
        name: trimmedName,
        // An emptied box clears the description; leaving it out kept the old one.
        description: description.trim() || null,
      });
      await refreshCampaign();
      showToast('Campaign settings saved', 'success');
    } catch (err) {
      showToast(apiErrorMessage(err) ?? 'Failed to save settings', 'error');
    } finally {
      setSavingGeneral(false);
    }
  };

  const handleSaveChat = async () => {
    setSavingChat(true);
    try {
      await campaignService.updateCampaign(campaign.id, {
        chatCooldownEnabled,
        chatCooldownSeconds,
      });
      await refreshCampaign();
      showToast('Chat settings saved', 'success');
    } catch (err) {
      showToast(apiErrorMessage(err) ?? 'Failed to save chat settings', 'error');
    } finally {
      setSavingChat(false);
    }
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
      showToast(`${CAMPAIGN_ROLE_LABEL[memberToRemove.role]} removed from campaign`, 'success');
    } catch (err) {
      showToast(apiErrorMessage(err) ?? 'Failed to remove member', 'error');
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
      showToast(`${membership.user?.displayName ?? 'The member'} is now a ${CAMPAIGN_ROLE_LABEL[role].toLowerCase()}`, 'success');
    } catch (err) {
      showToast(apiErrorMessage(err) ?? 'Failed to change the role', 'error');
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
      showToast(`${promoted.user?.displayName ?? 'They'} is now the GM`, 'success');
      // The caller is no longer the GM: the page falls back to Members.
    } catch (err) {
      showToast(apiErrorMessage(err) ?? 'Failed to transfer the GM role', 'error');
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
      showToast(apiErrorMessage(err) ?? 'Failed to delete campaign', 'error');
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
      showToast(apiErrorMessage(err) ?? 'Failed to reset the practice campaign', 'error');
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
      showToast(apiErrorMessage(err) ?? 'Failed to export campaign', 'error');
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

  const tabs: { id: SettingsTab; label: string }[] = [
    ...(isGmViewer
      ? [
          { id: 'general', label: 'General' },
          { id: 'rules', label: 'Rules' },
          { id: 'chat', label: 'Chat' },
        ] as const
      : []),
    { id: 'members', label: 'Members' },
    ...(isGmViewer ? [{ id: 'export', label: 'Export' }] as const : []),
    // Only Delete Campaign is here, which the server leaves
    // to the owner or an administrator, whatever their role.
    ...(mayDelete ? [{ id: 'danger', label: 'Danger zone' }] as const : []),
  ];
  // A tab the viewer lost (the GM seat handed over) falls back to Members.
  const tab = tabs.some((t) => t.id === activeTab) ? activeTab : 'members';
  const pagePad = 'px-4 md:px-6 xl:px-[max(24px,calc((100%-1360px)/2))]';

  return (
    <>
      <div className="min-h-page bg-canvas text-ink">
        <header className={cn('flex h-14 items-center gap-3 border-b border-ink/10 xl:h-16 xl:gap-3.5', pagePad)}>
          <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-brand/18 font-bold text-brand-ink">M</span>
          <span className="min-w-0 truncate font-heading text-lg font-semibold xl:shrink-0 xl:text-xl">{campaign.name}</span>
          <span className="hidden text-[15px] text-ink-muted xl:inline">Campaign settings</span>
          <span className="flex-1" />
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-11 shrink-0 items-center rounded-[10px] border border-ink/15 bg-surface-light px-4 text-[15px] font-medium text-ink hover:bg-ink/5 focus-visible:outline-2 focus-visible:outline-brand"
          >
            <span className="md:hidden">Back</span>
            <span className="hidden md:inline">Back to the table</span>
          </button>
        </header>

        <nav aria-label="Settings sections" className={cn('grid grid-cols-6 gap-1.5 border-b border-ink/10 py-2.5 md:flex md:flex-wrap xl:py-3', pagePad)}>
          {tabs.map((t, i) => (
            <button
              key={t.id}
              type="button"
              aria-pressed={tab === t.id}
              onClick={() => setActiveTab(t.id)}
              className={cn(
                'inline-flex h-11 shrink-0 items-center justify-center whitespace-nowrap rounded-[10px] px-2 text-[15px] md:justify-start md:px-4 focus-visible:outline-2 focus-visible:outline-brand',
                tabSpan(tabs.length, i),
                tab === t.id ? 'bg-brand/16 font-semibold text-ink ring-1 ring-inset ring-brand/55' : 'text-ink-secondary hover:bg-ink/5',
              )}
            >
              {t.label}
            </button>
          ))}
        </nav>

        <main className={cn('flex flex-col gap-4 pt-5 pb-8 xl:gap-5 xl:pt-6', pagePad)}>
          <div>
            <h1 className="font-heading text-2xl font-semibold xl:text-[28px]">{tabs.find((t) => t.id === tab)?.label}</h1>
            {tab === 'rules' && <p className="mt-1 text-sm text-ink-muted">Changes apply at once for everyone in the campaign. Saved automatically.</p>}
          </div>

          {tab === 'rules' && <RulesSettings />}

        <div className={cn('max-w-2xl space-y-6', tab === 'rules' && 'hidden')}>

          {/* ════ GENERAL TAB ════ */}
          {tab === 'general' && (
            <div className="space-y-5">
              <div>
                <label
                  htmlFor="cs-name"
                  className="block text-sm font-semibold text-stone-gray mb-1.5"
                >
                  Campaign Name <span className="text-danger-ink">*</span>
                </label>
                <input
                  id="cs-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={CAMPAIGN_LIMITS.maxNameLength}
                  className="input-field w-full"
                  placeholder="My Campaign"
                />
              </div>

              <div>
                <label
                  htmlFor="cs-description"
                  className="block text-sm font-semibold text-stone-gray mb-1.5"
                >
                  Description <span className="text-warm-gray font-normal">(optional)</span>
                </label>
                <textarea
                  id="cs-description"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={4}
                  maxLength={CAMPAIGN_LIMITS.maxDescriptionLength}
                  className="input-field w-full resize-none"
                  placeholder="Describe your campaign…"
                />
                <p className="mt-1 text-xs text-warm-gray text-right">
                  {description.length}/{CAMPAIGN_LIMITS.maxDescriptionLength}
                </p>
              </div>

              <div className="flex justify-end">
                <Button
                  type="button"
                  onClick={handleSaveGeneral}
                  disabled={savingGeneral || !name.trim()}
                  className="flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {savingGeneral ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Saving…
                    </>
                  ) : (
                    <>
                      <Save className="w-4 h-4" />
                      Save Changes
                    </>
                  )}
                </Button>
              </div>

              {/* ── Practice campaign ── */}
              {campaign.isPractice && (
                <div className="pt-4 mt-4 border-t border-moss-green/15 space-y-3">
                  <div className="flex items-center gap-2 text-sm font-semibold text-stone-gray">
                    <RotateCcw className="w-4 h-4 text-brand-ink" />
                    Practice campaign
                  </div>
                  <p className="text-xs text-warm-gray">
                    Puts the scenes, tokens, fog, notes, gallery, past sessions, token templates, campaign items and spells, atmosphere, handbook, chat, dice log and initiative order back as they were. Members and their characters stay. Invite a second account first, and the reset gives that player tokens, a picture and a whisper to try.
                  </p>
                  <Button
                    type="button"
                    onClick={() => setShowResetConfirm(true)}
                    disabled={resettingPractice}
                    variant="secondary" className="w-full flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <RotateCcw className="w-4 h-4" />
                    Reset practice campaign
                  </Button>
                </div>
              )}
            </div>
          )}

          {/* ════ CHAT TAB ════ */}
          {tab === 'chat' && (
            <div className="space-y-5">
              <div className="flex items-start gap-3 p-4 rounded-lg bg-moss-green/5 border border-moss-green/15">
                <MessageCircle className="w-5 h-5 text-brand-ink shrink-0 mt-0.5" />
                <p className="text-sm text-stone-gray">
                  A message cooldown prevents players from sending messages too quickly.
                  When enabled, each player must wait the configured number of seconds
                  before sending their next message.
                </p>
              </div>

              {/* Enable toggle */}
              <div>
                <ChoiceSegments
                  label="Message cooldown"
                  value={chatCooldownEnabled ? 'on' : 'off'}
                  onChange={(v) => setChatCooldownEnabled(v === 'on')}
                  options={[['off', 'Off'], ['on', 'On']]}
                  describedBy="cs-chat-cooldown-help"
                />
                <p id="cs-chat-cooldown-help" className="text-xs text-warm-gray mt-1">Off by default — players can chat freely</p>
              </div>

              {/* Cooldown duration */}
              {chatCooldownEnabled && (
                <div>
                  <label
                    htmlFor="cs-cooldown-seconds"
                    className="block text-sm font-semibold text-stone-gray mb-1.5"
                  >
                    Cooldown duration <span className="font-normal text-warm-gray">(seconds)</span>
                  </label>
                  <div className="flex items-center gap-3">
                    <input
                      id="cs-cooldown-seconds"
                      type="number"
                      min={1}
                      max={300}
                      value={chatCooldownSeconds}
                      onChange={(e) => {
                        const v = Math.max(1, Math.min(300, Number(e.target.value)));
                        setChatCooldownSeconds(v);
                      }}
                      className="input-field w-28"
                    />
                    <span className="text-sm text-warm-gray">
                      {chatCooldownSeconds === 1
                        ? '1 second between messages'
                        : `${chatCooldownSeconds} seconds between messages`}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-warm-gray">Between 1 and 300 seconds.</p>
                </div>
              )}

              <div className="flex justify-end">
                <Button
                  type="button"
                  onClick={handleSaveChat}
                  disabled={savingChat}
                  className="flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {savingChat ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Saving…
                    </>
                  ) : (
                    <>
                      <Save className="w-4 h-4" />
                      Save Changes
                    </>
                  )}
                </Button>
              </div>
            </div>
          )}

          {/* ════ MEMBERS TAB ════ */}
          {tab === 'members' && (
            <div className="space-y-4">
              {/* Invite button */}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm text-stone-gray">
                  <Users className="w-4 h-4" />
                  <span>{memberships.length} member{memberships.length !== 1 ? 's' : ''}</span>
                </div>
                {isGmViewer && (
                <Button
                  ref={inviteButtonRef}
                  type="button"
                  onClick={() => { setInviteKey((k) => k + 1); setShowInviteModal(true); }}
                  variant="secondary" className="flex items-center gap-2 text-sm"
                >
                  <UserPlus className="w-4 h-4" />
                  Invite Player
                </Button>
                )}
              </div>

              {/* Member list */}
              <div ref={memberListRef} className="space-y-2">
                {memberships.map((membership) => {
                  const isSelf = membership.userId === user?.id;
                  const isGm = membership.role === 'GM';
                  const isRemoving = removingMemberId === membership.userId;
                  const pendingRole = pendingRoles[membership.userId];
                  const memberName = membership.user?.displayName ?? 'this member';

                  // The controls go under the name when they do not fit beside it.
                  return (
                    <div
                      key={membership.userId}
                      data-member-row={membership.userId}
                      className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 p-3 rounded-lg bg-parchment/50 border border-moss-green/10"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1 basis-40">
                        <div className="w-8 h-8 rounded-full bg-moss-green/15 flex items-center justify-center shrink-0">
                          <span className="text-sm font-bold text-brand-ink uppercase">
                            {(membership.user?.displayName ?? '?')[0]}
                          </span>
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-stone-gray truncate">
                            {membership.user?.displayName ?? 'Unknown'}
                            {isSelf && (
                              <span className="ml-1.5 text-xs font-normal text-warm-gray">(you)</span>
                            )}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 ml-auto">
                        {/* Role: a picker for the GM beside everyone but
                            themselves, the campaign's owner included; a
                            badge otherwise */}
                        {isGmViewer && !isGm ? (
                          // Left enabled while busy: a browser moves the
                          // focus off a control disabled under it, and a
                          // change from the keyboard is sent at once. A
                          // change made meanwhile is ignored, and the
                          // controlled value puts the choice back.
                          <select
                            aria-label={`Role of ${memberName}`}
                            value={pendingRole ?? membership.role}
                            aria-busy={pendingRole !== undefined || undefined}
                            aria-disabled={pendingRole !== undefined || isRemoving || undefined}
                            onChange={(e) => {
                              if (pendingRole !== undefined || isRemoving) return;
                              const role = roleChoice(e.target.value);
                              if (role) void handleChangeRole(membership, role);
                            }}
                            className="touch-target rounded-ui border border-ink-muted/30 bg-paper/80 px-2 py-1 text-xs font-medium text-ink focus:outline-hidden focus:ring-2 focus:ring-brand aria-disabled:opacity-60"
                          >
                            {ROLE_CHOICES.map((role) => (
                              <option key={role} value={role}>{CAMPAIGN_ROLE_LABEL[role]}</option>
                            ))}
                          </select>
                        ) : (
                          <span
                            className={`text-xs font-medium px-2 py-0.5 rounded-full border ${
                              isGm
                                ? 'bg-spirit-purple/10 text-spirit-ink border-spirit-purple/20'
                                : membership.role === 'SPECTATOR'
                                ? 'bg-stone-gray/10 text-stone-gray border-stone-gray/20'
                                : 'bg-moss-green/10 text-brand-ink border-moss-green/20'
                            }`}
                          >
                            {isGm ? (
                              <span className="flex items-center gap-1">
                                <ShieldCheck className="w-3 h-3" />
                                {CAMPAIGN_ROLE_LABEL[membership.role]}
                              </span>
                            ) : (
                              CAMPAIGN_ROLE_LABEL[membership.role]
                            )}
                          </span>
                        )}

                        {/* Hand over the game. Offered on anyone who is
                            not already the GM, including a spectator, to the
                            GM or the owner: a player reaching this page by
                            its address sees the members only. */}
                        {!isGm && (isGmViewer || isOwner) && (
                          <button
                            type="button"
                            onClick={() => setMemberToPromote(membership)}
                            disabled={promotingMemberId === membership.userId}
                            title={`Make ${membership.user?.displayName ?? 'this player'} the GM`}
                            className="touch-target inline-flex items-center justify-center p-1.5 rounded-lg text-spirit-ink hover:bg-spirit-purple/10 transition-colors disabled:opacity-40"
                            aria-label={`Make ${membership.user?.displayName} the GM`}
                          >
                            {promotingMemberId === membership.userId ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <Crown className="w-4 h-4" />
                            )}
                          </button>
                        )}

                        {/* Remove button: not for yourself, the GM or the owner */}
                        {isGmViewer && mayRemove(membership) && (
                          <button
                            type="button"
                            onClick={() => handleRemoveMemberClick(membership)}
                            disabled={isRemoving}
                            data-remove-member
                            className="touch-target inline-flex items-center justify-center p-1.5 rounded-lg text-danger-ink hover:text-danger-ink hover:bg-danger/10 transition-colors disabled:opacity-40"
                            aria-label={`Remove ${membership.user?.displayName} from campaign`}
                          >
                            {isRemoving ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <UserMinus className="w-4 h-4" />
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Invitations that still stand: who has been asked, until when */}
              {isGmViewer && invitations.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-stone-gray uppercase tracking-wide">Invited</h3>
                  {invitations.map((invitation) => (
                    <div
                      key={invitation.id}
                      className="flex items-center justify-between p-3 rounded-lg bg-parchment/30 border border-dashed border-moss-green/20"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-ink-black truncate">{invitation.user.displayName}</p>
                        <p className="text-xs text-stone-gray">
                          {invitation.expiresAt
                            ? `Invited, until ${new Date(invitation.expiresAt).toLocaleDateString()}`
                            : 'Invited'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleWithdrawInvitation(invitation)}
                        disabled={withdrawingId === invitation.id}
                        className="touch-target inline-flex items-center justify-center p-1.5 rounded-lg text-danger-ink hover:bg-danger/10 transition-colors disabled:opacity-40"
                        aria-label={`Withdraw the invitation to ${invitation.user.displayName}`}
                        title="Withdraw the invitation"
                      >
                        {withdrawingId === invitation.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <X className="w-4 h-4" />}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ════ EXPORT TAB ════ */}
          {tab === 'export' && (
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-stone-gray">
                <Download className="w-4 h-4 text-brand-ink" />
                Export Campaign
              </div>
              <p className="text-xs text-warm-gray">
                Download a <span className="font-mono">.mistwarden</span> archive containing maps, creatures,
                token templates, and all associated assets. Character data is not included for privacy.
              </p>

              <div>
                <ChoiceSegments
                  label="Include audio assets"
                  value={exportIncludeAudio ? 'on' : 'off'}
                  onChange={(v) => setExportIncludeAudio(v === 'on')}
                  options={[['off', 'Off'], ['on', 'On']]}
                  describedBy="cs-export-audio-help"
                />
                <p id="cs-export-audio-help" className="text-xs text-warm-gray mt-1">The tracks your atmosphere plays</p>
              </div>

              <Button
                type="button"
                onClick={handleExport}
                disabled={exporting}
                variant="secondary" className="w-full flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {exporting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Exporting…
                  </>
                ) : (
                  <>
                    <Download className="w-4 h-4" />
                    Export Campaign
                  </>
                )}
              </Button>
            </div>
          )}

          {/* ════ DANGER ZONE TAB ════ */}
          {tab === 'danger' && (
            <div className="space-y-4">
              <div className="p-4 rounded-lg bg-danger/10 border border-danger/30">
                <div className="flex items-start gap-3 mb-4">
                  <AlertTriangle className="w-5 h-5 text-danger-ink shrink-0 mt-0.5" />
                  <div>
                    <h3 className="text-sm font-bold text-danger-ink mb-1">Delete Campaign</h3>
                    <p className="text-sm text-danger-ink">
                      Permanently deletes this campaign and all associated maps, tokens, chat
                      history, and session records. Characters and uploaded assets are{' '}
                      <strong>not</strong> deleted: characters stay with their owners, and each
                      uploaded file moves to the personal library of whoever uploaded it.
                    </p>
                    <p className="text-sm text-danger-ink mt-2">
                      This action <strong>cannot be undone</strong>.
                    </p>
                  </div>
                </div>

                <div className="space-y-3">
                  <div>
                    <label
                      htmlFor="cs-delete-confirm"
                      className="block text-sm font-semibold text-danger-ink mb-1.5"
                    >
                      Type <span className="font-mono bg-danger/10 px-1 rounded-sm">{campaign.name}</span> to confirm:
                    </label>
                    <input
                      id="cs-delete-confirm"
                      type="text"
                      value={deleteConfirmName}
                      onChange={(e) => setDeleteConfirmName(e.target.value)}
                      className="input-field w-full border-danger/30 focus:border-danger/60 focus:ring-danger/20"
                      placeholder={campaign.name}
                      autoComplete="off"
                    />
                  </div>

                  <Button
                    type="button"
                    onClick={() => setShowDeleteConfirm(true)}
                    disabled={!deleteNameMatches || deletingCampaign}
                    variant="danger" className="w-full flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    {deletingCampaign ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Deleting…
                      </>
                    ) : (
                      <>
                        <Trash2 className="w-4 h-4" />
                        Delete Campaign
                      </>
                    )}
                  </Button>
                </div>
              </div>
            </div>
          )}
        </div>
        </main>
      </div>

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

      {/* Transfer GM confirm dialog */}
      <ConfirmDialog
        isOpen={!!memberToPromote}
        title="Hand over the GM role"
        message={`Make ${memberToPromote?.user?.displayName ?? 'this player'} the GM of "${campaign.name}"? They get the GM's controls and you become a player. You stay in the campaign, and this does not change who owns it — you can be made GM again later.`}
        confirmLabel="Make them GM"
        cancelLabel="Cancel"
        onConfirm={handleConfirmMakeGm}
        onCancel={() => setMemberToPromote(null)}
      />

      {/* Practice campaign reset confirm dialog */}
      <ConfirmDialog
        isOpen={showResetConfirm}
        title="Reset practice campaign"
        message={`Reset "${campaign.name}"? Its scenes, tokens, drawings, spell areas, notes, gallery, past sessions, token templates, campaign items and spells, atmosphere, chat, dice log and initiative order start over (the chat's messages are deleted), and the handbook's text is put back. Members and their characters stay; a session still open stays too.`}
        confirmLabel="Reset"
        cancelLabel="Cancel"
        variant="danger"
        isLoading={resettingPractice}
        onConfirm={handleResetPractice}
        onCancel={() => setShowResetConfirm(false)}
      />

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
          // new invitation joins the Invited list.
          onSuccess={() => { setShowInviteModal(false); void loadInvitations(); }}
        />
      )}
    </>
  );
}
