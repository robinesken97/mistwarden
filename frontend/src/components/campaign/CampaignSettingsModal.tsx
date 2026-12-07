// Modified for Mistwarden on 2026-12-04: campaign archives are exported as .mistwarden; .cozyvtt still imports.
// ============================================
// CampaignSettingsModal
// GM-only slide-over panel for campaign settings
// General info, member management, danger zone
// ============================================

import { useState, useEffect, useCallback, useRef } from 'react';
import {
  X,
  Settings,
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
import { Select } from '@/components/ui';
import Button from '@/components/ui/Button';
import SlideOver, { SlideOverClose, SlideOverTitle } from '@/components/ui/SlideOver';
import { apiErrorMessage } from '@/utils/errors';
import { CAMPAIGN_ROLE_LABEL, isCampaignOwner } from '@/utils/campaignRoles';
import { CAMPAIGN_LIMITS } from '@/constants/campaignLimits';
import { RULES_PRESETS, rulesPreset } from '@/utils/inspiration';
import type { InspirationEffect } from '@/types';

type RulesPatch = { inspirationEffect?: InspirationEffect; inspirationAsPoints?: boolean };

interface CampaignSettingsModalProps {
  isOpen: boolean;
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

type SettingsTab = 'general' | 'chat' | 'members' | 'danger';

/** What the Role picker beside a member offers, in its order. */
const ROLE_CHOICES = [CampaignRole.PLAYER, CampaignRole.SPECTATOR] as const satisfies readonly AssignableCampaignRole[];

/** The picker's value as a role it offers. */
const roleChoice = (value: string): AssignableCampaignRole | undefined => ROLE_CHOICES.find((role) => role === value);

export default function CampaignSettingsModal({
  isOpen,
  onClose,
  onDeleted,
}: CampaignSettingsModalProps) {
  const { campaign, refreshCampaign, userRole } = useCampaign();

  /**
   * The panel is open to the GM and to the campaign's owner, who are not always
   * the same person once the game has been handed over.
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
  const mayDelete = isCampaignOwner(campaign, user?.id) || user?.platformRole === 'ADMIN';

  // ── Tab ─────────────────────────────────────
  const [activeTab, setActiveTab] = useState<SettingsTab>('general');

  // ── General settings form ────────────────────
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [savingGeneral, setSavingGeneral] = useState(false);

  // ── Players may draw ─────────────────────────
  // What the switch shows while its save is on its way; the campaign's own
  // value otherwise, which the settings broadcast keeps current.
  const [playersMayDrawShown, setPlayersMayDrawShown] = useState<boolean | null>(null);
  // The same for Creature size from stat block.
  const [creatureSizeShown, setCreatureSizeShown] = useState<boolean | null>(null);
  const [spellTextShown, setSpellTextShown] = useState<boolean | null>(null);
  const [levelUpApprovalShown, setLevelUpApprovalShown] = useState<boolean | null>(null);
  // The Rules parameters, as the preset or a parameter just chose them.
  const [rulesShown, setRulesShown] = useState<RulesPatch | null>(null);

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

  // Seed the form when the dialog opens, or for another campaign. Not on
  // every campaign object: the page fetches the same campaign again when
  // someone joins or leaves and after a reconnect, and re-seeding then threw
  // away what the GM was typing and jumped back to the first tab.
  useEffect(() => {
    if (isOpen && campaign) {
      setName(campaign.name);
      setDescription(campaign.description ?? '');
      setChatCooldownEnabled(campaign.chatCooldownEnabled);
      setChatCooldownSeconds(campaign.chatCooldownSeconds);
      setDeleteConfirmName('');
      setActiveTab(isGmViewer ? 'general' : 'members');
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- seeds the form on opening and for another campaign; a refetch of the same one must keep what the GM typed
  }, [isOpen, campaign?.id]);

  const loadInvitations = useCallback(async () => {
    if (!campaign?.id) return;
    try {
      setInvitations((await api.listCampaignInvitations(campaign.id)).invitations);
    } catch (err) {
      showToast(apiErrorMessage(err) ?? 'Could not load the pending invitations', 'error');
    }
  }, [campaign?.id, showToast]);

  useEffect(() => {
    if (isOpen && isGmViewer && activeTab === 'members') void loadInvitations();
  }, [isOpen, isGmViewer, activeTab, loadInvitations]);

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

  /** Players may draw: saved as soon as it is switched, so it reaches a table in play at once. */
  const handlePlayersMayDraw = async (next: boolean) => {
    setPlayersMayDrawShown(next);
    try {
      await campaignService.updateCampaign(campaign.id, { playersMayDraw: next });
      await refreshCampaign();
      showToast(next ? 'Players may draw on the map now' : 'Only you can draw on the map now', 'success');
    } catch (err) {
      showToast(apiErrorMessage(err) ?? 'Could not change who may draw on the map', 'error');
    } finally {
      setPlayersMayDrawShown(null);
    }
  };

  const handleUseCreatureSize = async (next: boolean) => {
    setCreatureSizeShown(next);
    try {
      await campaignService.updateCampaign(campaign.id, { useCreatureSize: next });
      await refreshCampaign();
      showToast(next ? 'Creatures are placed at their stat block size now' : 'Creatures are placed at one square now', 'success');
    } catch (err) {
      showToast(apiErrorMessage(err) ?? 'Could not change how creatures are sized', 'error');
    } finally {
      setCreatureSizeShown(null);
    }
  };

  const handlePlayersReadImportedTexts = async (next: boolean) => {
    setSpellTextShown(next);
    try {
      await campaignService.updateCampaign(campaign.id, { playersReadImportedTexts: next });
      await refreshCampaign();
      showToast(next ? 'Players can read imported spell texts now' : 'Only you can read imported spell texts now', 'success');
    } catch (err) {
      showToast(apiErrorMessage(err) ?? 'Could not change who reads imported spell texts', 'error');
    } finally {
      setSpellTextShown(null);
    }
  };

  const handleRequireLevelUpApproval = async (next: boolean) => {
    setLevelUpApprovalShown(next);
    try {
      await campaignService.updateCampaign(campaign.id, { requireLevelUpApproval: next });
      await refreshCampaign();
      showToast(
        next ? 'Players now need your approval before levelling up' : 'Players can level up freely now',
        'success'
      );
    } catch (err) {
      showToast(apiErrorMessage(err) ?? 'Could not change level-up approval', 'error');
    } finally {
      setLevelUpApprovalShown(null);
    }
  };

  // A preset sets both parameters in one save, so the table sees one change.
  const handleRules = async (next: RulesPatch) => {
    setRulesShown(next);
    try {
      await campaignService.updateCampaign(campaign.id, next);
      await refreshCampaign();
      showToast('Rules saved', 'success');
    } catch (err) {
      showToast(apiErrorMessage(err) ?? 'Could not change the rules', 'error');
    } finally {
      setRulesShown(null);
    }
  };
  const inspirationEffect = rulesShown?.inspirationEffect ?? campaign.inspirationEffect ?? 'reroll';
  const inspirationAsPoints = rulesShown?.inspirationAsPoints ?? campaign.inspirationAsPoints ?? false;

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
      // This panel is GM-only, and the caller has just stopped being the GM.
      onClose();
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

  return (
    <>
      <SlideOver
        open={isOpen}
        onClose={onClose}
        className="max-w-xl bg-paper-white shadow-2xl flex flex-col"
      >
        {/* ── Header ── */}
        <div className="sticky top-0 z-10 bg-moss-green/10 backdrop-blur-xs border-b border-moss-green/20 px-6 py-4 shrink-0">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <Settings className="w-6 h-6 text-brand-ink" />
              <div>
                <SlideOverTitle className="text-xl font-bold text-brand-ink">Campaign Settings</SlideOverTitle>
                <p className="text-xs text-stone-gray truncate max-w-[220px]">{campaign.name}</p>
              </div>
            </div>
            <SlideOverClose
              className="p-2 hover:bg-moss-green/10 rounded-lg transition-colors"
              iconClassName="w-5 h-5 text-stone-gray"
            />
          </div>

          {/* ── Tabs ── */}
          <div className="flex flex-wrap gap-1 mt-4">
            {(
              [
                ...(isGmViewer
                  ? [
                      { id: 'general', label: 'General' },
                      { id: 'chat', label: 'Chat' },
                    ]
                  : []),
                { id: 'members', label: 'Members' },
                // Only Delete Campaign is here, which the server leaves
                // to the owner or an administrator, whatever their role.
                ...(mayDelete ? [{ id: 'danger', label: 'Danger Zone' }] : []),
              ] as { id: SettingsTab; label: string }[]
            ).map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`touch-target whitespace-nowrap px-3 py-1.5 text-sm font-medium rounded-lg transition-colors ${
                  activeTab === tab.id
                    ? tab.id === 'danger'
                      ? 'bg-danger/10 text-danger-ink border border-danger/20'
                      : 'bg-moss-green/15 text-brand-ink border border-moss-green/20'
                    : 'text-stone-gray hover:bg-warm-gray/10'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* ── Content ── */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">

          {/* ════ GENERAL TAB ════ */}
          {activeTab === 'general' && (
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

              {/* ── Players may draw ── */}
              <div className="pt-4 mt-4 border-t border-moss-green/15">
                <ChoiceSegments
                  label="Players may draw"
                  value={(playersMayDrawShown ?? campaign.playersMayDraw ?? true) ? 'on' : 'off'}
                  onChange={(v) => void handlePlayersMayDraw(v === 'on')}
                  options={[['off', 'Off'], ['on', 'On']]}
                  describedBy="cs-players-may-draw-help"
                />
                <p id="cs-players-may-draw-help" className="text-xs text-warm-gray mt-1">
                  Players can draw on the map and point the laser, except while the session is paused or has ended. You can always draw. Saved at once.
                </p>
              </div>

              {/* ── Creature size ── */}
              <div className="pt-4 mt-4 border-t border-moss-green/15">
                <ChoiceSegments
                  label="Creature size from stat block"
                  value={(creatureSizeShown ?? campaign.useCreatureSize ?? false) ? 'on' : 'off'}
                  onChange={(v) => void handleUseCreatureSize(v === 'on')}
                  options={[['off', 'Off'], ['on', 'On']]}
                  describedBy="cs-creature-size-help"
                />
                <p id="cs-creature-size-help" className="text-xs text-warm-gray mt-1">
                  On, a token placed from a creature takes its stat block's size, such as 2 × 2 for a Large one. Off, it starts at one square. Saved at once.
                </p>
              </div>

              {/* ── Imported spell texts ── */}
              <div className="pt-4 mt-4 border-t border-moss-green/15">
                <ChoiceSegments
                  label="Players may read imported spell texts"
                  value={(spellTextShown ?? campaign.playersReadImportedTexts ?? false) ? 'on' : 'off'}
                  onChange={(v) => void handlePlayersReadImportedTexts(v === 'on')}
                  options={[['off', 'Off'], ['on', 'On']]}
                  describedBy="cs-spell-text-help"
                />
                <p id="cs-spell-text-help" className="text-xs text-warm-gray mt-1">
                  On, this campaign's players read the description of a spell imported from Markdown in the Spell Library. Off, only you and an administrator do. Imported items and creatures stay yours. Saved at once.
                </p>
              </div>

              {/* ── Level-up approval ── */}
              <div className="pt-4 mt-4 border-t border-moss-green/15">
                <ChoiceSegments
                  label="Require GM approval for level-ups"
                  value={(levelUpApprovalShown ?? campaign.requireLevelUpApproval ?? false) ? 'on' : 'off'}
                  onChange={(v) => void handleRequireLevelUpApproval(v === 'on')}
                  options={[['off', 'Off'], ['on', 'On']]}
                  describedBy="cs-level-up-approval-help"
                />
                <p id="cs-level-up-approval-help" className="text-xs text-warm-gray mt-1">
                  On, players wait until you approve their character in the Party overview before applying a level-up. You can always level up any character. Saved at once.
                </p>
              </div>

              {/* ── Rules: a preset, derived from the parameters below it ── */}
              <div className="pt-4 mt-4 border-t border-moss-green/15 space-y-3">
                <div className="text-sm font-semibold text-stone-gray">Rules</div>
                <div>
                  <label htmlFor="cs-rules-preset" className="block text-sm font-semibold text-stone-gray mb-1.5">Preset</label>
                  <Select
                    id="cs-rules-preset"
                    value={rulesPreset(inspirationEffect, inspirationAsPoints)}
                    onChange={(e) => {
                      const preset = RULES_PRESETS[e.target.value as keyof typeof RULES_PRESETS];
                      if (preset) void handleRules({ ...preset });
                    }}
                    aria-describedby="cs-rules-preset-help"
                  >
                    <option value="2014">2014 rules</option>
                    <option value="2024">2024 rules</option>
                    {/* Shown when the parameters match neither; picked by changing them. */}
                    <option value="custom" disabled>Custom</option>
                  </Select>
                  <p id="cs-rules-preset-help" className="text-xs text-warm-gray mt-1">
                    Sets the parameters below; changing one makes it Custom. Saved at once.
                  </p>
                </div>
                <div>
                  <ChoiceSegments
                    label="Inspiration effect"
                    value={inspirationEffect}
                    onChange={(v) => void handleRules({ inspirationEffect: v })}
                    options={[['advantage', 'Advantage'], ['reroll', 'Reroll'], ['both', 'Both']]}
                    describedBy="cs-inspiration-effect-help"
                  />
                  <p id="cs-inspiration-effect-help" className="text-xs text-warm-gray mt-1">
                    Advantage: spending inspiration rolls a d20 test with advantage, from the sheet's roll menu. Reroll: it rolls your last d20 roll again, from the Dice log. Both offers both.
                  </p>
                </div>
                <div>
                  <ChoiceSegments
                    label="Inspiration as points"
                    value={inspirationAsPoints ? 'on' : 'off'}
                    onChange={(v) => void handleRules({ inspirationAsPoints: v === 'on' })}
                    options={[['off', 'Off'], ['on', 'On']]}
                    describedBy="cs-inspiration-points-help"
                  />
                  <p id="cs-inspiration-points-help" className="text-xs text-warm-gray mt-1">
                    On, you give inspiration as points (up to 99) and players spend them one at a time. Off, a character has inspiration or not, the rules default. Saved at once.
                  </p>
                </div>
              </div>

              {/* ── Export ── */}
              <div className="pt-4 mt-4 border-t border-moss-green/15 space-y-3">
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
          {activeTab === 'chat' && (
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
          {activeTab === 'members' && (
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
                            not already the GM, including a spectator. */}
                        {!isGm && (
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

          {/* ════ DANGER ZONE TAB ════ */}
          {activeTab === 'danger' && (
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
      </SlideOver>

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
