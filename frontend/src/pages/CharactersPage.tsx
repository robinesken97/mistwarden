// Modified for Mistwarden on 2026-11-24: Mistwarden name.
// Modified for Mistwarden on 2026-12-06: New character asks how to start (guided builder, blank sheet, import).
// ============================================
// Characters Page
// Character library management for players
// ============================================

import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import { Ellipsis, Plus, RefreshCw, Upload, UserRound } from 'lucide-react';
import characterService from '@/services/character.service';
import { useCampaignsQuery, useCharactersQuery, queryKeys, toCharacterSummary } from '@/hooks/queries';
import ScenesMenu from '@/components/campaign/ScenesMenu';
import { useRowMenu } from '@/components/campaign/panelList';
import { Row, RowGroup } from '@/components/ui/Row';
import OpenRow from '@/components/common/OpenRow';
import { EndMore, facts, since } from '@/components/common/rowParts';
import PageFrame, { FRAME_BUTTON } from '@/components/ui/PageFrame';
import { characterRing, classFacts } from '@/components/character/characterFacts';
import type { MenuItem } from '@/components/ui/menu';
import { gameSystemName, playedGameSystem } from '@/constants/game-systems';
import { systemsCompatible } from '@/utils/gameSystemCompatibility';
import NewCharacterModal, { type TemplatePublishFailure } from '@/components/character/NewCharacterModal';
import DeleteCharacterModal from '@/components/character/DeleteCharacterModal';
import AssignCharacterModal from '@/components/character/AssignCharacterModal';
import ImportCharacterModal from '@/components/character/ImportCharacterModal';
import NewCharacterChooser from '@/components/character/builder/NewCharacterChooser';
import CharacterBuilder from '@/components/character/builder/CharacterBuilder';
import CharacterSheetViewerModal from '@/components/character/CharacterSheetViewerModal';
import EmptyState from '@/components/common/EmptyState';
import type { Character, CharacterSummary, Campaign } from '@/types';
import Button from '@/components/ui/Button';
import { useTable, type CharacterRoute } from '@/hooks/useTable';
import { draftKey, dropDraft, readDraft } from '@/utils/builderDraft';
import { apiErrorMessage } from '@/utils/errors';
import { canEditCharacterIn } from '@/services/permissions';
import { onSheetEntry } from '@/components/campaign/compact/sheetHistory';
import type { CharacterData } from '@/types';

export default function CharactersPage() {
  const { logout, user } = useAuth();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const { menu, setMenu, toggleMenu, handlers } = useRowMenu(true);
  const { route, back } = useTable();
  /** "New character": open while the route says so, so other pages open it with a link. */
  const showChooser = (create: boolean) => navigate('/characters', { replace: true, state: { ...route, create } });
  /** The guided builder, open while the route says so, so a reload comes back to it. */
  const showBuilder = (build: CharacterRoute['build']) => navigate('/characters', { replace: true, state: { ...route, create: false, build } });

  // Modal states
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [showAssignModal, setShowAssignModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  /** The campaign the chooser left for a blank sheet. */
  const [chosenCampaign, setChosenCampaign] = useState<Campaign | null>(null);
  const [selectedCharacter, setSelectedCharacter] = useState<CharacterSummary | null>(null);

  // Server resources via react-query (shared cache with DashboardPage)
  const queryClient = useQueryClient();
  const charactersQuery = useCharactersQuery();
  const campaignsQuery = useCampaignsQuery();

  const characters = charactersQuery.data ?? [];
  const campaigns = campaignsQuery.data ?? [];
  const loading = charactersQuery.isPending || campaignsQuery.isPending;
  const refreshing = charactersQuery.isFetching || campaignsQuery.isFetching;
  const queryError = charactersQuery.error || campaignsQuery.error;
  const error = queryError
    ? (apiErrorMessage(queryError) || 'Failed to load characters.')
    : '';

  const loadData = () => {
    charactersQuery.refetch();
    campaignsQuery.refetch();
  };

  // Local cache mutations mirror the previous setState behavior. The list
  // holds no sheets, as the server lists it.
  const setCharactersData = (updater: (prev: CharacterSummary[]) => CharacterSummary[]) => {
    queryClient.setQueryData<CharacterSummary[]>(queryKeys.characters, (prev) => updater(prev ?? []));
  };

  const handleCharacterCreated = (newCharacter: Character, templateFailure?: TemplatePublishFailure) => {
    setCharactersData((prev) => [toCharacterSummary(newCharacter), ...prev]);
    if (templateFailure) {
      // The dialog has closed, so the page says the half that did not happen.
      const reason = templateFailure.reason?.trim();
      let because = '.';
      if (reason) because = /[.!?]$/.test(reason) ? `: ${reason}` : `: ${reason}.`;
      showToast(
        `${newCharacter.name} was created, but it was not published as a template${because} You can retry with "Save as Template" in the editor.`,
        'warning'
      );
    } else showSuccess('Character created successfully!');
    void handleView(newCharacter);
  };

  const [viewingCharacter, setViewingCharacter] = useState<Character | null>(null);

  // Clicking a card opens the sheet to READ. Editing is a deliberate second
  // step from the Edit button on the sheet — the same shape as opening a
  // character from the campaign roster, and it means glancing at your own
  // character can no longer drop you into a form you have to back out of.
  //
  // The list carries no sheets, so the sheet is fetched each time it opens,
  // which also means it always shows the character as last saved.
  const handleView = async (character: Pick<CharacterSummary, 'id' | 'gameSystem'>) => {
    // A 5E sheet is read and played on its own page; the window keeps the other systems.
    if (character.gameSystem === 'FIFTH_EDITION') { handlePlay(character); return; }
    try {
      setViewingCharacter(await characterService.getCharacter(character.id));
    } catch (err) {
      showToast(apiErrorMessage(err) || 'Failed to open the character.', 'error');
    }
  };

  const handleEdit = (character: CharacterSummary) => {
    navigate(`/characters/${character.id}/edit`, { replace: onSheetEntry(), state: { table: route.table } });
  };

  const handlePlay = (character: { id: string }) => {
    navigate(`/characters/${character.id}/play`, { replace: onSheetEntry(), state: { table: route.table } });
  };

  const handleCopy = async (character: CharacterSummary) => {
    try {
      const copiedCharacter = await characterService.copyCharacter(character.id);
      setCharactersData((prev) => [toCharacterSummary(copiedCharacter), ...prev]);
      showSuccess(`${character.name} copied successfully`);
    } catch (err) {
      showToast(apiErrorMessage(err) || 'Failed to copy character.', 'error');
    }
  };

  const handleDeleteClick = (character: CharacterSummary) => {
    setSelectedCharacter(character);
    setShowDeleteModal(true);
  };

  const handleDeleteConfirm = async (characterId: string) => {
    // Errors propagate to the modal, which handles the display
    await characterService.deleteCharacter(characterId);
    setCharactersData((prev) => prev.filter((c) => c.id !== characterId));
    showSuccess('Character deleted successfully');
    setShowDeleteModal(false);
    setSelectedCharacter(null);
  };

  const handleAssignClick = (character: CharacterSummary) => {
    setSelectedCharacter(character);
    setShowAssignModal(true);
  };

  const handleAssignConfirm = async (characterId: string, campaignId: string | null) => {
    // Errors propagate to the modal, which handles the display
    let updatedCharacter: Character;

    if (campaignId) {
      updatedCharacter = await characterService.assignCharacter(characterId, campaignId);
      const campaign = campaigns.find((c) => c.id === campaignId);
      showSuccess(`Assigned to ${campaign?.name || 'campaign'}`);
    } else {
      updatedCharacter = await characterService.unassignCharacter(characterId);
      showSuccess('Character unassigned');
    }

    // Update character in list
    setCharactersData((prev) =>
      prev.map((c) => (c.id === characterId ? toCharacterSummary(updatedCharacter) : c))
    );

    setShowAssignModal(false);
    setSelectedCharacter(null);
  };

  // The sheet is fetched for the export, since the list carries none.
  const handleExport = async (character: CharacterSummary) => {
    try {
      characterService.exportCharacterJSON(await characterService.getCharacter(character.id));
      showSuccess(`Exported ${character.name}`);
    } catch (err) {
      showToast(apiErrorMessage(err) || 'Failed to export the character.', 'error');
    }
  };

  const handleImport = async (data: { name: string; gameSystem: string | null; data: CharacterData }) => {
    // Errors propagate to the modal, which handles the display
    const table = campaigns.find((c) => c.id === route.table);
    const importedCharacter = await characterService.createCharacter({
      name: data.name,
      // Imported on the way from a table, it joins that campaign, where the server takes its system.
      ...(table && systemsCompatible(data.gameSystem as import('@/types').GameSystem | null, playedGameSystem(table.gameSystem)) && { campaignId: table.id }),
      data: data.data,
      gameSystem: data.gameSystem as import('@/types').GameSystem | null,
    });

    setCharactersData((prev) => [toCharacterSummary(importedCharacter), ...prev]);
    showSuccess(`${data.name} imported successfully`);
    void handleView(importedCharacter);
  };

  const handleLogout = async () => {
    await logout();
  };

  const { build } = route;
  const buildCampaign = campaigns.find((c) => c.id === build?.campaignId) ?? null;

  const showSuccess = (message: string) => {
    showToast(message, 'success');
  };

  // Get campaign for a character
  const getCharacterCampaign = (character: CharacterSummary): Campaign | null => {
    if (!character.campaignId) return null;
    return campaigns.find((c) => c.id === character.campaignId) || null;
  };

  // One group per campaign, in the order the list first names it; the characters in none come last.
  const groups = new Map<string, { title: string; members: CharacterSummary[] }>();
  for (const character of [...characters].sort((a, b) => Number(!a.campaignId) - Number(!b.campaignId))) {
    const key = character.campaignId ?? '';
    const group = groups.get(key) ?? {
      title: character.campaignId ? (getCharacterCampaign(character)?.name ?? character.campaign?.name ?? 'Campaign') : 'Not in a campaign',
      members: [],
    };
    group.members.push(character);
    groups.set(key, group);
  }

  const menuCharacter = characters.find((c) => c.id === menu?.key);
  const menuItems: MenuItem[] = !menuCharacter ? [] : [
    ...(user && canEditCharacterIn(user, menuCharacter, getCharacterCampaign(menuCharacter))
      ? [{ kind: 'command' as const, id: 'edit', label: 'Edit', run: () => handleEdit(menuCharacter) }]
      : []),
    { kind: 'command', id: 'copy', label: 'Duplicate', run: () => void handleCopy(menuCharacter) },
    { kind: 'command', id: 'assign', label: menuCharacter.campaignId ? 'Change campaign' : 'Assign to campaign', run: () => handleAssignClick(menuCharacter) },
    // The print view is the 5E sheet's.
    ...(menuCharacter.gameSystem === 'FIFTH_EDITION'
      ? [{ kind: 'command' as const, id: 'print', label: 'Print', run: () => { window.open(`/characters/${menuCharacter.id}/print`, '_blank', 'noopener'); } }]
      : []),
    { kind: 'command', id: 'export', label: 'Export as JSON', run: () => void handleExport(menuCharacter) },
    { kind: 'command', id: 'delete', label: 'Delete character', tone: 'danger', run: () => handleDeleteClick(menuCharacter) },
  ];

  return (
    <PageFrame
      rowsEnd
      icon={UserRound}
      title="My characters"
      subtitle="Manage your character library."
      name={back ? 'Table' : 'Dashboard'}
      back={back ?? { label: 'Dashboard', onClick: () => navigate('/dashboard') }}
      actions={(
        <ScenesMenu
          label="More"
          title="More."
          buttonClassName={FRAME_BUTTON}
          items={[
            { kind: 'command', id: 'refresh', label: 'Refresh', disabled: refreshing, busy: { active: refreshing, label: 'Refreshing' }, run: loadData },
            { kind: 'command', id: 'logout', label: 'Sign out', run: () => void handleLogout() },
          ]}
        >
          <Ellipsis className="size-5" aria-hidden="true" />
        </ScenesMenu>
      )}
    >
      {/* Import and Create stand here for an empty list too, so the empty state below repeats neither. */}
      {!loading && (
        <div className="flex justify-end gap-2 pt-4 max-md:*:flex-1">
          <Button variant="soft" icon={Upload} onClick={() => setShowImportModal(true)}>Import</Button>
          <Button variant="soft-accent" icon={Plus} onClick={() => showChooser(true)}>Create character</Button>
        </div>
      )}

      {error && (
        <RowGroup title="Characters" headAs="h2">
          <p role="alert" className="text-sm text-danger-ink">{error}</p>
          <Button variant="soft" className="mt-4 mb-3 w-full" icon={RefreshCw} onClick={loadData}>Try again</Button>
        </RowGroup>
      )}

      {loading && (
        <RowGroup title="Characters" headAs="h2">
          <span role="status" data-page-loading="" className="sr-only">Loading your characters</span>
          {[0, 1, 2].map((i) => (
            <Row
              key={i}
              aria-hidden="true"
              lead={<span className="size-10 rounded-full bg-fill" />}
              title={<span className="block h-2.5 w-[52%] rounded-[5px] bg-fill" />}
              line={<span className="block h-2.5 w-[74%] rounded-[5px] bg-fill" />}
            />
          ))}
        </RowGroup>
      )}

      {!loading && !error && characters.length === 0 && (
        <EmptyState title="No characters yet." />
      )}

      {!loading && [...groups].map(([key, group]) => (
        // The count in the words, so it follows the last word of a campaign name that wraps.
        <RowGroup key={key} title={<>{group.title}{'\u00a0'}<span className="ml-1 whitespace-nowrap font-normal text-ink-muted">{group.members.length}</span></>} headAs="h2" {...handlers}>
          {group.members.map((character) => {
            const classes = classFacts(character.classes);
            return (
              <OpenRow
                key={character.id}
                data-menu={character.id}
                lead={characterRing(character)}
                title={character.name}
                line={facts(...(classes.length ? classes : [gameSystemName(character.gameSystem)]), since('Updated', character.updatedAt))}
                label={`Open ${character.name}`}
                onOpen={() => void handleView(character)}
                trailing={(
                  <EndMore tight name={character.name} menuKey={character.id} open={menu?.key === character.id} onPress={toggleMenu} />
                )}
              />
            );
          })}
        </RowGroup>
      ))}

      {menu && menuCharacter && (
        <ScenesMenu
          key={`${menu.key}:${menu.rect.left}:${menu.rect.top}`}
          label={`More for ${menuCharacter.name}`}
          sheetTitle={menuCharacter.name}
          asPanel
          items={menuItems}
          opened={menu}
          align={menu.align}
          onClose={() => setMenu(null)}
        />
      )}

      {/* Modals */}
      {viewingCharacter && (
        <CharacterSheetViewerModal
          character={viewingCharacter}
          campaign={getCharacterCampaign(viewingCharacter)}
          onClose={() => setViewingCharacter(null)}
          onCharacterChanged={(stored) =>
            setCharactersData((prev) => prev.map((c) => (c.id === stored.id ? toCharacterSummary(stored) : c)))
          }
        />
      )}

      {/* Waits for a campaign just joined, which a list read before does not hold yet. */}
      {route.create && !loading && (!route.table || !campaignsQuery.isFetching || campaigns.some((c) => c.id === route.table)) && (
        <NewCharacterChooser
          campaigns={campaigns}
          campaignId={route.table}
          draftOf={(id) => readDraft(draftKey(user?.id ?? '', id))}
          onClose={back?.onClick ?? (() => showChooser(false))}
          onChoose={(way, campaign, join) => {
            setChosenCampaign(join ? campaign : null);
            if (way === 'over') dropDraft(draftKey(user?.id ?? '', campaign?.id ?? null));
            if (way === 'guided' || way === 'over') { showBuilder({ campaignId: campaign?.id ?? null, join }); return; }
            showChooser(false);
            setShowCreateModal(true);
          }}
        />
      )}

      {/* After a reload the campaigns come first: without its own the builder has nothing to read. */}
      {build && !loading && (!build.campaignId || buildCampaign) && (
        <CharacterBuilder
          campaign={buildCampaign}
          join={build.join}
          draft={draftKey(user?.id ?? '', build.campaignId)}
          toTable={!!back}
          onClose={(kept) => {
            // First, so that the browser's own Back does not open the builder again.
            showBuilder(undefined);
            back?.onClick();
            if (kept) showToast('Draft kept on this device. Create character brings you back to it.', 'success');
          }}
          onCreated={(character) => {
            showBuilder(undefined);
            handleCharacterCreated(character);
          }}
        />
      )}

      {showCreateModal && (
        <NewCharacterModal
          isOpen
          initialCampaign={chosenCampaign}
          onClose={() => setShowCreateModal(false)}
          onSuccess={handleCharacterCreated}
        />
      )}

      <DeleteCharacterModal
        isOpen={showDeleteModal}
        character={selectedCharacter}
        campaign={selectedCharacter ? getCharacterCampaign(selectedCharacter) : null}
        onClose={() => {
          setShowDeleteModal(false);
          setSelectedCharacter(null);
        }}
        onConfirm={handleDeleteConfirm}
      />

      <AssignCharacterModal
        isOpen={showAssignModal}
        character={selectedCharacter}
        currentCampaign={selectedCharacter ? getCharacterCampaign(selectedCharacter) : null}
        onClose={() => {
          setShowAssignModal(false);
          setSelectedCharacter(null);
        }}
        onConfirm={handleAssignConfirm}
      />

      {showImportModal && (
        <ImportCharacterModal
          onClose={() => setShowImportModal(false)}
          onImport={handleImport}
          existingCharacterNames={characters.map((c) => c.name)}
        />
      )}
    </PageFrame>
  );
}
