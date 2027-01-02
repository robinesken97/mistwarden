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

import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import { useTheme } from '@/contexts/ThemeContext';
import { BookOpen, Copy, Crown, Ellipsis, Eye, FileText, Gamepad2, GraduationCap, Image, LayoutGrid, Library, Mail, Map as MapIcon, Plus, RefreshCw, Swords, Trash2, Upload, UserRound, Users } from 'lucide-react';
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
import { enterCampaign } from '@/hooks/useTable';
import OpenRow, { ROW_CHEVRON } from '@/components/common/OpenRow';
import { RingSymbol } from '@/components/common/ChangeList';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import EmptyState from '@/components/common/EmptyState';
import GameSystemBadge from '@/components/common/GameSystemBadge';
import { Avatar } from '@/components/common/Avatar';
import ScenesMenu from '@/components/campaign/ScenesMenu';
import { useRowMenu } from '@/components/campaign/panelList';
import { EndMore, facts, since } from '@/components/common/rowParts';
import { characterRing, classFacts } from '@/components/character/characterFacts';
import type { MenuItem } from '@/components/ui/menu';
import { apiErrorMessage } from '@/utils/errors';
import api from '@/services/api';
import campaignService from '@/services/campaign.service';
import { CAMPAIGN_ROLE_LABEL, CAMPAIGN_ROLE_SHORT, campaignGmName, campaignOwnerName, isCampaignOwner, ownerDiffersFromGm } from '@/utils/campaignRoles';
import { gameSystemName } from '@/constants/game-systems';
import { AboutButton, FOOT_LINK } from '@/components/common/AboutDialog';
import { DM_GUIDE, PLAYER_GUIDE } from '@/constants/guides';
import AdminShield from '@/components/dashboard/AdminShield';
import { OwnPlaylists } from '@/components/campaign/AtmosphereMusic';
import CampaignTile from '@/components/dashboard/CampaignTile';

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

const lastPlayed = (date: string | null) => (date ? since('Last played', date) : 'Never played');

/** What stands in place of "Create campaign" where the server lets only administrators create one. */
const ASK_DM = 'Ask your DM for an invitation.';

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
  // Until it has been opened once it stands as a row of its own; then it is behind the "...".
  const practiceOpened = (campaignsQuery.data ?? []).some((c) => c.isPractice);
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

  const more = (name: string, key: string) => <EndMore name={name} menuKey={key} open={menu?.key === key} onPress={toggleMenu} />;

  // The menu that is open: a campaign's, or the one beside "Create campaign".
  const menuCampaign = campaigns.find((c) => `campaign:${c.id}` === menu?.key);
  const practiceLabel = openingPractice ? 'Opening practice campaign' : 'Practice campaign';
  const menuName = menuCampaign?.name ?? 'Create campaign';
  const menuItems: MenuItem[] | null = menuCampaign
    ? [{ kind: 'command', id: 'delete', label: 'Delete campaign', tone: 'danger', run: () => setToDelete(menuCampaign) }]
    : menu?.key === 'create'
      ? [
        { kind: 'command', id: 'import', label: 'Import campaign', run: () => setShowImportDialog(true) },
        ...(practiceOpened ? [{ kind: 'command' as const, id: 'practice', label: 'Practice campaign', disabled: openingPractice, busy: { active: openingPractice, label: practiceLabel }, run: () => void openPracticeCampaign() }] : []),
      ]
      : null;

  const campaignFacts = (campaign: Campaign) => {
    const role = getUserRole(campaign);
    const members = campaign.memberships?.length ?? 0;
    return {
      role,
      Seat: SEAT[role] ?? Gamepad2,
      // As Campaign Settings' Danger Zone: the owner, or an admin.
      mayDelete: isCampaignOwner(campaign, user?.id) || user?.platformRole === PlatformRole.ADMIN,
      line: facts(
        role !== CampaignRole.GM && `${CAMPAIGN_ROLE_SHORT[CampaignRole.GM]}: ${campaignGmName(campaign)}`,
        // Only worth saying once owner and DM have come apart.
        ownerDiffersFromGm(campaign) && `Owner: ${campaignOwnerName(campaign)}`,
        STATUS[campaign.status] ?? STATUS.PREPARATION,
        <GameSystemBadge gameSystem={campaign.gameSystem} />,
        role === CampaignRole.GM && `${members} ${members === 1 ? 'member' : 'members'}`,
        lastPlayed(campaign.lastPlayedAt),
      ),
    };
  };

  // The campaign last played stands large; the others stay rows.
  const latest = [...campaigns].sort((a, b) => (b.lastPlayedAt ?? '').localeCompare(a.lastPlayedAt ?? ''))[0];
  const listed = campaigns.filter((c) => c !== latest);

  const isNew = campaigns.length === 0;
  // The server's setting: then only an administrator makes a campaign, by hand or from a file. The practice campaign is everybody's.
  const mayCreate = user?.mayCreateCampaigns !== false;
  // With no campaign the empty state holds "Create campaign"; the row would be the same button twice.
  const emptyCampaigns = Boolean(campaignsQuery.data) && isNew && !error;

  const files = (
    <RowGroup title="Files and sheets" icon={Library} headAs="h2">
      {([
        ['Asset library', 'Maps, tokens, audio and avatars.', Image, '/assets'],
        ['Documents', 'Rulebooks and handouts.', FileText, '/documents'],
        ['Character templates', 'Shared starter sheets.', Copy, '/character-templates'],
      ] as const).map(([name, line, Icon, path]) => (
        <OpenRow key={path} lead={<RingSymbol><Icon /></RingSymbol>} title={name} line={line} label={`Open ${name}`} onOpen={() => navigate(path)} trailing={ROW_CHEVRON} />
      ))}
    </RowGroup>
  );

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
            <AdminShield onOpen={() => navigate('/admin')} />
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
              { kind: 'command', id: 'logout', label: 'Sign out', run: () => void logout() },
            ]}
          >
            <Ellipsis className="size-5" aria-hidden="true" />
          </ScenesMenu>
        </>
      )}
    >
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
                    trailing={<Button variant="soft-accent" className="touch-hit h-10!" aria-label={`View the invitation to ${name}`} onClick={() => setSelectedInvitation(invitation)}>View</Button>}
                  />
                );
              })}
            </RowGroup>
          )}

          <RowGroup title="Your campaigns" icon={MapIcon} headAs="h2" {...handlers}>
            {(campaignsQuery.isPending || charactersQuery.isPending) && <span role="status" data-page-loading="" className="sr-only">Loading campaigns</span>}
            {error && !loading && (
              <>
                <p role="alert" className="text-sm text-danger-ink">{error}</p>
                <Button variant="soft" className="mt-4 mb-3 w-full" icon={RefreshCw} onClick={loadData}>Try again</Button>
              </>
            )}
            {campaignsQuery.isPending && (
              <>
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
            {emptyCampaigns && (
              <EmptyState
                title={mayCreate ? 'Create a campaign to be its Dungeon Master (DM).' : ASK_DM}
                line={user?.displayName && invitationsQuery.data && invitations.length === 0
                  ? <>{mayCreate && 'Playing? '}Tell your DM your name here: <strong className="font-semibold text-ink">{user.displayName}</strong>. The invitation appears on this page.</>
                  : undefined}
                // Somebody invited is here for that: the invitation above is the lit button.
                action={mayCreate && <Button variant={invitations.length > 0 ? 'soft' : 'soft-accent'} icon={Plus} onClick={() => setShowCreateModal(true)}>Create campaign</Button>}
              />
            )}
            {latest && (() => {
              const { role, Seat, mayDelete, line } = campaignFacts(latest);
              return (
                <div data-menu={mayDelete ? `campaign:${latest.id}` : undefined}>
                  <CampaignTile
                    campaign={latest}
                    role={role}
                    seat={<RingSymbol grey><Seat /></RingSymbol>}
                    seatTitle={`Your role: ${CAMPAIGN_ROLE_LABEL[role]}`}
                    line={line}
                    more={mayDelete ? more(latest.name, `campaign:${latest.id}`) : null}
                    onOpen={() => navigate(`/campaigns/${latest.id}`)}
                  />
                </div>
              );
            })()}
            {listed.map((campaign) => {
              const { role, Seat, mayDelete, line } = campaignFacts(campaign);
              return (
                <OpenRow
                  key={campaign.id}
                  data-menu={mayDelete ? `campaign:${campaign.id}` : undefined}
                  lead={<RingSymbol grey><Seat /></RingSymbol>}
                  leadTitle={`Your role: ${CAMPAIGN_ROLE_LABEL[role]}`}
                  title={campaign.name}
                  line={line}
                  label={`Open ${campaign.name}`}
                  onOpen={() => navigate(`/campaigns/${campaign.id}`)}
                  trailing={mayDelete ? more(campaign.name, `campaign:${campaign.id}`) : <EndMore />}
                />
              );
            })}
            {campaignsQuery.data && !isNew && !mayCreate && <p className="py-3 text-sm text-ink-muted">{ASK_DM}</p>}
            {campaignsQuery.data && !emptyCampaigns && mayCreate && (
              <OpenRow
                data-menu={isNew ? undefined : 'create'}
                lead={<RingSymbol><Plus /></RingSymbol>}
                title="Create campaign"
                label="Create campaign"
                onOpen={() => setShowCreateModal(true)}
                trailing={isNew ? undefined : more('Create campaign', 'create')}
              />
            )}
            {/* A first visit sees all three ways in; afterwards Import stands behind the "...", and Practice once it has been opened. */}
            {campaignsQuery.data && (isNew || !practiceOpened || !mayCreate) && (
              <>
                {isNew && mayCreate && <OpenRow lead={<RingSymbol><Upload /></RingSymbol>} title="Import campaign" line="From a .mistwarden file." label="Import campaign" onOpen={() => setShowImportDialog(true)} />}
                <OpenRow lead={<RingSymbol><GraduationCap /></RingSymbol>} title={practiceLabel} line="A ready scene to learn the table with." label={practiceLabel} disabled={openingPractice} onOpen={() => void openPracticeCampaign()} />
              </>
            )}
          </RowGroup>


        {/* Each column's first head follows the campaigns' last row, whose air counts into the gap. */}
        <div className="md:grid md:grid-cols-2 md:items-start md:gap-x-8 [&>*>.row-group:first-child>.group-head]:[--sub-air:var(--row-air)]">
        <div>
          {/* Also while the list is loading or could not be read: the way to My Characters stays. */}
          <RowGroup title="Your characters" icon={UserRound} headAs="h2">
            {characters.slice(0, 2).map((character) => {
              const classes = classFacts(character.classes);
              return (
                <OpenRow
                  key={character.id}
                  lead={characterRing(character)}
                  title={character.name}
                  line={classes.length ? facts(...classes) : gameSystemName(character.gameSystem)}
                  label={`Open ${character.name}`}
                  // A 5E sheet has its own page; the other systems open from the list.
                  onOpen={() => navigate(character.gameSystem === 'FIFTH_EDITION' ? `/characters/${character.id}/play` : '/characters')}
                  trailing={ROW_CHEVRON}
                />
              );
            })}
            {characters.length > 0 || !charactersQuery.data ? (
              <OpenRow
                lead={<RingSymbol><Users /></RingSymbol>}
                title="All characters"
                line={characters.length > 2 ? `And ${characters.length - 2} more.` : undefined}
                label="All characters"
                onOpen={() => navigate('/characters')}
                trailing={ROW_CHEVRON}
              />
            ) : (
              <EmptyState
                title="No characters yet."
                action={<Button variant="soft" icon={Plus} onClick={() => navigate('/characters', { state: { create: true } })}>Create character</Button>}
              />
            )}
          </RowGroup>
          {/* Kept here, played from the Atmosphere panel of any campaign you run */}
          <OwnPlaylists userId={user?.id} />
          {/* Notes and saved rolls from campaigns the user was removed from */}
          <LeftCampaignNotes />
        </div>
        <div>{files}</div>
        </div>

      {/* 24 px of ink under the last row, so the foot stands apart from the list; the row's air and the button's own 44 px count. */}
      <div className="-mt-1.25 flex flex-wrap justify-center md:mb-0.5">
        {[PLAYER_GUIDE, DM_GUIDE].map(({ label, url }) => (
          <a key={label} href={url} target="_blank" rel="noopener noreferrer" className={FOOT_LINK}>
            <BookOpen className="size-4.5" aria-hidden="true" />
            {label}
          </a>
        ))}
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
        thing={toDelete ? { symbol: <Swords aria-hidden="true" />, title: toDelete.name } : undefined}
        icon={Trash2}
        message="The campaign is deleted for good, with everyone’s notes and handouts. This cannot be undone."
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
          onAccept={(create) => {
            const { campaignId } = selectedInvitation;
            setSelectedInvitation(null);
            loadData(); // Refresh data to show new campaign membership
            enterCampaign(navigate, campaignId, create);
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
