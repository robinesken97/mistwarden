// ============================================
// Dashboard Page
// Campaign list and main navigation hub
// Protected route - requires authentication
// Modified for Mistwarden on 2026-11-24: Mistwarden name in the header; quiet
// card actions, icons in the text colours and a quiet logout (unslop pass).
// Modified for Mistwarden on 2026-12-05: Your Playlists, played in every
// campaign the user runs as GM.
// Modified for Mistwarden on 2026-12-25: the shared page frame and rows; the
// campaign cards became rows with their actions behind "...".
// ============================================

import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import { Copy, Crown, Ellipsis, Eye, FileText, Gamepad2, GraduationCap, Image, LayoutGrid, Library, Mail, Map as MapIcon, Plus, RefreshCw, Shield, Trash2, Upload, UserRound, Users } from 'lucide-react';
import { useTheme } from '@/contexts/ThemeContext';
import { useCampaignsQuery, useCharactersQuery, usePendingInvitationsQuery, queryKeys } from '@/hooks/queries';
import CreateCampaignModal from '@/components/CreateCampaignModal';
import CampaignImportDialog from '@/components/campaign/CampaignImportDialog';
import InvitationModal from '@/components/campaign/InvitationModal';
import LeftCampaignNotes from '@/components/LeftCampaignNotes';
import type { Campaign, CampaignInvitation, CampaignStatus } from '@/types';
import { CampaignRole, PlatformRole } from '@/types';
import Button from '@/components/ui/Button';
import PageFrame, { FRAME_BUTTON } from '@/components/ui/PageFrame';
import { Row, RowGroup } from '@/components/ui/Row';
import OpenRow, { ROW_CHEVRON } from '@/components/common/OpenRow';
import { RingSymbol } from '@/components/common/ChangeList';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import GameSystemBadge from '@/components/common/GameSystemBadge';
import { Avatar } from '@/components/common/Avatar';
import ScenesMenu from '@/components/campaign/ScenesMenu';
import { RowMore, useRowMenu } from '@/components/campaign/panelList';
import type { MenuItem } from '@/components/ui/menu';
import { apiErrorMessage } from '@/utils/errors';
import api from '@/services/api';
import campaignService from '@/services/campaign.service';
import { CAMPAIGN_ROLE_LABEL, CAMPAIGN_ROLE_SHORT, campaignGmName, campaignOwnerName, isCampaignOwner, ownerDiffersFromGm } from '@/utils/campaignRoles';
import { gameSystemName } from '@/constants/game-systems';
import { AboutButton } from '@/components/common/AboutDialog';
import { OwnPlaylists } from '@/components/campaign/AtmosphereMusic';

/** The symbol of one's own seat in a campaign, as the members list draws it. */
const SEAT = { [CampaignRole.GM]: Crown, [CampaignRole.PLAYER]: Gamepad2, [CampaignRole.SPECTATOR]: Eye };

const STATUS: Record<CampaignStatus, string> = {
  PREPARATION: 'Preparation',
  ACTIVE: 'Active',
  PAUSED: 'Paused',
  COMPLETED: 'Completed',
  ARCHIVED: 'Archived',
  INACTIVE: 'Inactive',
};

function lastPlayed(date: string | null): string {
  if (!date) return 'Never played';
  const days = Math.floor((Date.now() - new Date(date).getTime()) / 86_400_000);
  const ago = (n: number, unit: string) => `Last played ${n} ${unit}${n === 1 ? '' : 's'} ago`;
  if (days <= 0) return 'Last played today';
  if (days === 1) return 'Last played yesterday';
  if (days < 7) return ago(days, 'day');
  if (days < 30) return ago(Math.floor(days / 7), 'week');
  if (days < 365) return ago(Math.floor(days / 30), 'month');
  return ago(Math.floor(days / 365), 'year');
}

/** A row's second line: whole parts with a short hairline between them. */
const facts = (...parts: ReactNode[]) => (
  <span className="library-row-parts">{parts.filter(Boolean).map((part, i) => <span key={i}>{part}</span>)}</span>
);

/** The slot of a row's "...": 44 px, its dots on the row's right line, taking no height. Empty where a row has none, so that all lines break alike. */
const MORE_SLOT = 'relative z-10 -my-2 flex w-11 shrink-0 justify-end';

export default function DashboardPage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const { mascotUrl } = useTheme();

  const [selectedInvitation, setSelectedInvitation] = useState<CampaignInvitation | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showImportDialog, setShowImportDialog] = useState(false);
  const [openingPractice, setOpeningPractice] = useState(false);
  const [toDelete, setToDelete] = useState<Campaign | null>(null);
  const [deleting, setDeleting] = useState(false);
  const { menu, setMenu, toggleMenu, handlers } = useRowMenu(true);

  // Server resources via react-query — cached, deduped, refetched on
  // network reconnect (client defaults in lib/queryClient.ts).
  const queryClient = useQueryClient();
  const campaignsQuery = useCampaignsQuery();
  const charactersQuery = useCharactersQuery();
  const invitationsQuery = usePendingInvitationsQuery();

  // The practice campaign opens from its own row, never from the list.
  const campaigns = (campaignsQuery.data ?? []).filter((c) => !c.isPractice);
  const characters = charactersQuery.data ?? [];
  const invitations = invitationsQuery.data ?? [];
  const loading = campaignsQuery.isPending || charactersQuery.isPending || invitationsQuery.isPending;
  const queryError = campaignsQuery.error || charactersQuery.error || invitationsQuery.error;
  const error = queryError
    ? (apiErrorMessage(queryError) || 'Failed to load data.')
    : '';

  // Refresh + post-invitation-response resync
  const loadData = () => {
    campaignsQuery.refetch();
    charactersQuery.refetch();
    invitationsQuery.refetch();
    queryClient.invalidateQueries({ queryKey: queryKeys.leftCampaigns });
  };

  const handleCampaignCreated = (newCampaign: Campaign) => {
    queryClient.setQueryData<Campaign[]>(queryKeys.campaigns, (prev) => [newCampaign, ...(prev ?? [])]);
    showToast(`Campaign "${newCampaign.name}" created!`, 'success');
  };

  const deleteCampaign = async () => {
    if (!toDelete) return;
    setDeleting(true);
    try {
      await campaignService.deleteCampaign(toDelete.id);
      queryClient.setQueryData<Campaign[]>(queryKeys.campaigns, (prev) => prev?.filter((c) => c.id !== toDelete.id));
      showToast(`${toDelete.name} was deleted.`, 'success');
    } catch (err) {
      showToast(apiErrorMessage(err) ?? 'Failed to delete campaign.', 'error');
    } finally {
      setDeleting(false);
      setToDelete(null);
    }
  };

  // The user's practice campaign, made the first time (one per user).
  const openPracticeCampaign = async () => {
    setOpeningPractice(true);
    try {
      const { campaign } = await api.openPracticeCampaign();
      void queryClient.invalidateQueries({ queryKey: queryKeys.campaigns });
      navigate(`/campaigns/${campaign.id}`);
    } catch (err) {
      showToast(apiErrorMessage(err) ?? 'Failed to open the practice campaign.', 'error');
      setOpeningPractice(false);
    }
  };

  // Get user's role in a campaign
  const getUserRole = (campaign: Campaign): CampaignRole => {
    const membership = campaign.memberships?.find(m => m.userId === user?.id);
    return membership?.role || CampaignRole.PLAYER;
  };

  const more = (name: string, key: string) => (
    <span className={MORE_SLOT}>
      <span className="-mr-3.5"><RowMore name={name} menuKey={key} open={menu?.key === key} onPress={toggleMenu} /></span>
    </span>
  );

  // The menu that is open: a campaign's, or the one beside "Create campaign".
  const menuCampaign = campaigns.find((c) => `campaign:${c.id}` === menu?.key);
  const practiceLabel = openingPractice ? 'Opening practice campaign' : 'Practice campaign';
  const menuName = menuCampaign?.name ?? 'Create campaign';
  const menuItems: MenuItem[] | null = menuCampaign
    ? [{ kind: 'command', id: 'delete', label: 'Delete campaign', tone: 'danger', run: () => setToDelete(menuCampaign) }]
    : menu?.key === 'create'
      ? [
        { kind: 'command', id: 'import', label: 'Import campaign', run: () => setShowImportDialog(true) },
        { kind: 'command', id: 'practice', label: 'Practice campaign', disabled: openingPractice, busy: { active: openingPractice, label: practiceLabel }, run: () => void openPracticeCampaign() },
      ]
      : null;

  const isNew = campaigns.length === 0;

  return (
    <PageFrame
      icon={LayoutGrid}
      title="Dashboard"
      subtitle={user?.displayName ? `Welcome back, ${user.displayName}.` : 'Welcome back.'}
      name="Mistwarden"
      logo={<img src={mascotUrl} alt="" className="size-8 object-contain" />}
      actions={(
        <>
          {user?.platformRole === PlatformRole.ADMIN && (
            <button type="button" onClick={() => navigate('/admin')} className={FRAME_BUTTON} aria-label="Go to Admin Panel" title="Admin panel.">
              <Shield className="size-5" aria-hidden="true" />
            </button>
          )}
          <button type="button" onClick={() => navigate('/profile')} className={FRAME_BUTTON} aria-label={`View profile for ${user?.displayName ?? 'your account'}`} title="Your profile.">
            {user?.avatarUrl
              ? <img src={user.avatarUrl} alt="" className="size-8 rounded-full object-cover" />
              : <span aria-hidden="true" className="size-8 text-sm"><Avatar name={user?.displayName || '?'} /></span>}
          </button>
          <ScenesMenu
            label="More"
            title="More."
            buttonClassName={FRAME_BUTTON}
            items={[
              { kind: 'command', id: 'refresh', label: 'Refresh', disabled: loading, busy: { active: loading, label: 'Refreshing' }, run: loadData },
              { kind: 'command', id: 'logout', label: 'Log out', run: () => void logout() },
            ]}
          >
            <Ellipsis className="size-5" aria-hidden="true" />
          </ScenesMenu>
        </>
      )}
    >
      <div className="md:grid md:grid-cols-2 md:items-start md:gap-x-8">
        <div>
          {!invitationsQuery.isPending && invitations.length > 0 && (
            <RowGroup title="Pending invitations" icon={Mail} headAs="h2">
              {invitations.map((invitation) => {
                const name = invitation.campaign?.name ?? 'Campaign';
                const gm = invitation.campaign?.gm?.displayName;
                return (
                  <Row
                    key={invitation.id}
                    lead={<RingSymbol grey><Mail /></RingSymbol>}
                    title={name}
                    line={facts(gm && `${CAMPAIGN_ROLE_SHORT[CampaignRole.GM]}: ${gm}`, 'A campaign invitation')}
                    trailing={<Button variant="soft" className="touch-hit h-10!" aria-label={`View the invitation to ${name}`} onClick={() => setSelectedInvitation(invitation)}>View</Button>}
                  />
                );
              })}
            </RowGroup>
          )}

          <RowGroup title="Your campaigns" icon={MapIcon} headAs="h2" {...handlers}>
            {error && !loading && (
              <>
                <p role="alert" className="text-sm text-danger-ink">{error}</p>
                <Button variant="soft" className="mt-4 mb-3 w-full" icon={RefreshCw} onClick={loadData}>Try again</Button>
              </>
            )}
            {campaignsQuery.isPending && (
              <>
                <span role="status" className="sr-only">Loading campaigns</span>
                {[0, 1, 2].map((i) => (
                  <Row
                    key={i}
                    aria-hidden="true"
                    lead={<span className="size-10 rounded-full bg-fill" />}
                    title={<span className="block h-2.5 w-[52%] rounded-[5px] bg-fill" />}
                    line={<span className="block h-2.5 w-[74%] rounded-[5px] bg-fill" />}
                  />
                ))}
              </>
            )}
            {campaignsQuery.data && isNew && !error && (
              <div className="flex flex-col items-center gap-3 pb-4.5 text-center">
                <img src={mascotUrl} alt="" className="size-24 object-contain" />
                <p className="text-base font-bold text-ink [text-box:trim-both_cap_alphabetic]">No campaigns yet</p>
                <p className="max-w-105 text-sm leading-5 text-ink-muted [text-box:trim-both_cap_alphabetic]">
                  Create your first campaign to begin your adventure. As its Dungeon Master (DM), you'll be able
                  to invite players, create maps, and manage game sessions.
                </p>
              </div>
            )}
            {campaigns.map((campaign) => {
              const role = getUserRole(campaign);
              const Seat = SEAT[role] ?? Gamepad2;
              const members = campaign.memberships?.length ?? 0;
              // As Campaign Settings' Danger Zone: the owner, or an admin.
              const mayDelete = isCampaignOwner(campaign, user?.id) || user?.platformRole === PlatformRole.ADMIN;
              return (
                <OpenRow
                  key={campaign.id}
                  data-menu={mayDelete ? `campaign:${campaign.id}` : undefined}
                  lead={<RingSymbol grey><Seat /></RingSymbol>}
                  leadTitle={`Your role: ${CAMPAIGN_ROLE_LABEL[role]}`}
                  title={campaign.name}
                  line={facts(
                    role !== CampaignRole.GM && `${CAMPAIGN_ROLE_SHORT[CampaignRole.GM]}: ${campaignGmName(campaign)}`,
                    // Only worth saying once owner and DM have come apart.
                    ownerDiffersFromGm(campaign) && `Owner: ${campaignOwnerName(campaign)}`,
                    STATUS[campaign.status] ?? STATUS.PREPARATION,
                    <GameSystemBadge gameSystem={campaign.gameSystem} />,
                    role === CampaignRole.GM && `${members} ${members === 1 ? 'member' : 'members'}`,
                    lastPlayed(campaign.lastPlayedAt),
                  )}
                  label={`Open ${campaign.name}`}
                  onOpen={() => navigate(`/campaigns/${campaign.id}`)}
                  trailing={mayDelete ? more(campaign.name, `campaign:${campaign.id}`) : <span className={MORE_SLOT} />}
                />
              );
            })}
            {campaignsQuery.data && (
              <OpenRow
                data-menu={isNew ? undefined : 'create'}
                lead={<RingSymbol><Plus /></RingSymbol>}
                title="Create campaign"
                label="Create campaign"
                onOpen={() => setShowCreateModal(true)}
                trailing={isNew ? undefined : more('Create campaign', 'create')}
              />
            )}
            {/* A first visit sees all three ways in; afterwards the other two stand behind the "...". */}
            {campaignsQuery.data && isNew && (
              <>
                <OpenRow lead={<RingSymbol><Upload /></RingSymbol>} title="Import campaign" line="From a .mistwarden file." label="Import campaign" onOpen={() => setShowImportDialog(true)} />
                <OpenRow lead={<RingSymbol><GraduationCap /></RingSymbol>} title={practiceLabel} line="A ready scene to learn the table with." label={practiceLabel} disabled={openingPractice} onOpen={() => void openPracticeCampaign()} />
              </>
            )}
          </RowGroup>

          <RowGroup title="Files and sheets" icon={Library} headAs="h2">
            {([
              ['Asset Library', 'Maps, tokens, audio and avatars.', Image, '/assets'],
              ['Documents', 'Rulebooks and handouts.', FileText, '/documents'],
              ['Character Templates', 'Shared starter sheets.', Copy, '/character-templates'],
            ] as const).map(([name, line, Icon, path]) => (
              <OpenRow key={path} lead={<RingSymbol><Icon /></RingSymbol>} title={name} line={line} label={`Open ${name}`} onOpen={() => navigate(path)} trailing={ROW_CHEVRON} />
            ))}
          </RowGroup>
        </div>

        {/* In one column the first head here follows the left column's last row, whose air counts into the gap. */}
        <div className="max-md:[&>:first-child>.group-head]:[--sub-air:var(--row-air)]">
          {charactersQuery.data && (
            <RowGroup title="Your characters" icon={UserRound} headAs="h2">
              {characters.slice(0, 2).map((character) => (
                <OpenRow
                  key={character.id}
                  lead={character.tokenImageUrl
                    ? <img src={character.tokenImageUrl} alt="" className="size-10 rounded-full object-cover" />
                    : <RingSymbol><span className="font-bold uppercase [text-box:trim-both_cap_alphabetic]">{character.name[0]}</span></RingSymbol>}
                  title={character.name}
                  line={gameSystemName(character.gameSystem)}
                  label={`Open ${character.name}`}
                  onOpen={() => navigate('/characters')}
                  trailing={ROW_CHEVRON}
                />
              ))}
              {characters.length > 0 ? (
                <OpenRow
                  lead={<RingSymbol><Users /></RingSymbol>}
                  title="All characters"
                  line={characters.length > 2 ? `And ${characters.length - 2} more.` : undefined}
                  label="All characters"
                  onOpen={() => navigate('/characters')}
                  trailing={ROW_CHEVRON}
                />
              ) : (
                <>
                  <Row lead={<RingSymbol><UserRound /></RingSymbol>} title="No characters yet." line="Create one and bring it to any campaign." />
                  <OpenRow lead={<RingSymbol><Plus /></RingSymbol>} title="Create character" label="Create character" onOpen={() => navigate('/characters')} />
                </>
              )}
            </RowGroup>
          )}
          {/* Kept here, played from the Atmosphere panel of any campaign you run */}
          <OwnPlaylists userId={user?.id} />
          {/* Notes and saved rolls from campaigns the user was removed from */}
          <LeftCampaignNotes />
        </div>
      </div>

      {/* 16 px of ink under the last row, whose air the button's own 44 px reach into. */}
      <div className="-mt-3.25 flex justify-center">
        <AboutButton short />
      </div>

      {menu && menuItems && (
        <ScenesMenu
          key={`${menu.key}:${menu.rect.left}:${menu.rect.top}`}
          label={`More for ${menuName}`}
          sheetTitle={menuName}
          asPanel
          items={menuItems}
          opened={menu}
          align={menu.align}
          onClose={() => setMenu(null)}
        />
      )}
      <ConfirmDialog
        isOpen={toDelete !== null}
        title="Delete campaign"
        icon={Trash2}
        message={`Are you absolutely sure you want to permanently delete “${toDelete?.name ?? ''}”? This cannot be undone.`}
        confirmLabel="Delete forever"
        variant="danger"
        isLoading={deleting}
        onConfirm={deleteCampaign}
        onCancel={() => setToDelete(null)}
      />

      {/* Invitation Modal */}
      {selectedInvitation && (
        <InvitationModal
          invitation={selectedInvitation}
          onClose={() => setSelectedInvitation(null)}
          onAccept={() => {
            setSelectedInvitation(null);
            loadData(); // Refresh data to show new campaign membership
          }}
          onDecline={() => {
            setSelectedInvitation(null);
            loadData(); // Refresh data to remove invitation
          }}
        />
      )}

      {/* Campaign Import Dialog */}
      <CampaignImportDialog
        isOpen={showImportDialog}
        onClose={() => setShowImportDialog(false)}
        onSuccess={loadData}
      />

      {/* Create Campaign Modal */}
      <CreateCampaignModal
        isOpen={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        onSuccess={handleCampaignCreated}
      />
    </PageFrame>
  );
}
