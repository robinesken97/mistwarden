// Added for Mistwarden on 2026-12-11.
// ============================================
// Character Play Page (/characters/:id/play)
// A 5E character's sheet as a play surface of its own, for a player at a table
// without the VTT: rolls, hit points, rests, slots, items, all saved as the
// sheet's other taps are. The sheet is the table's own (components/sheet), in
// the app's frame: its blocks side by side from 1100 px. A character in a campaign rolls at its table and
// says its casts in the chat; one without a campaign rolls here and keeps a
// roll log in this browser.
// ============================================

import { EditionContext } from '@/hooks/useOriginWords';
import { hitDieSpendAtTable } from '@/utils/hitDice';
import { useCallback, useEffect, useEffectEvent, useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import { useOptionalWebSocket, WebSocketProvider } from '@/contexts/WebSocketContext';
import { useAmmoOffers } from '@/hooks/useAmmoOffers';
import { useCombatEventsSync } from '@/hooks/useCombatEventsSync';
import { useInitiativeSync } from '@/hooks/useInitiativeSync';
import { useEffectsSync } from '@/hooks/useEffectsSync';
import { TableNoticeHost } from '@/components/campaign/DeathSaveTurnNotice';
import { CombatSavePrompts } from '@/components/campaign/combat/CombatPrompts';
import TableEncounters from '@/components/campaign/combat/TableEncounters';
import { useCombatEvents } from '@/stores/combatEventsStore';
import characterService from '@/services/character.service';
import campaignService from '@/services/campaign.service';
import { characterEditRefusal } from '@/services/permissions';
import { api } from '@/services/api';
import { MessageType, GameSystem, CampaignStatus, type Campaign, type CampaignMembership, type CampaignSettingsUpdatedBroadcast, type Character } from '@/types';
import type { Advancement, CampaignAutomation, RuleParams } from '@/types/librarySources';
import { errorMessage, errorSummary } from '@/utils/errors';
import { useTable } from '@/hooks/useTable';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import Sheet from '@/components/sheet/Sheet';
import { useSheetHost } from '@/components/sheet/useSheetHost';
import { FrameTop } from '@/components/ui/PageFrame';
import { cn } from '@/utils/cn';
import { CAP } from '@/components/character-sheets/fifth-edition/sheetStyle';
import { InstanceLibraryContext } from '@/components/character-sheets/fifth-edition/components/LibraryLink';
import { CharacterSheetErrorBoundary } from '@/components/character-sheets/ErrorBoundary';
import { usePlayRolls } from '@/components/character/play/usePlayRolls';
import { useSheetRollTerms } from '@/components/sheet/useSheetRollTerms';
import { storeCharacterInList, useCampaignSpellsQuery } from '@/hooks/queries';
import { PlayLog } from '@/components/character/play/PlayLog';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { useStandIns } from '@/utils/standIns';

export default function CharacterPlayPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const [loaded, setLoaded] = useState<{ character: Character; campaign: Campaign | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Read anew where the viewer begins or ends to stand in for its owner: what they may see and do is another. Another character's stand-in leaves the page, and what is typed in its editor, alone.
  const standInChanges = useStandIns((s) => (id ? s.changesOf[id] : undefined));

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    setLoaded(null);
    setError(null);
    (async () => {
      const character = await characterService.getCharacter(id);
      // The campaign says who the user is there (a spectator may not play) and how it levels; without it the owner alone decides.
      const campaign = character.campaignId
        ? await campaignService.getCampaign(character.campaignId).catch((err: unknown) => { console.warn('Failed to fetch campaign:', errorSummary(err)); return null; })
        : null;
      if (!cancelled) setLoaded({ character, campaign });
    })().catch((err: unknown) => { if (!cancelled) setError(errorMessage(err) || 'Failed to load character.'); });
    return () => { cancelled = true; };
  }, [id, user?.id, standInChanges]);

  if (error) return <Notice>{error}</Notice>;
  if (!loaded || !user) {
    return <Notice><Loader2 className="size-6 animate-spin" aria-hidden="true" /> <span>Loading character.</span></Notice>;
  }
  if (loaded.character.gameSystem !== GameSystem.FIFTH_EDITION) return <Notice>The play page is available for 5E characters.</Notice>;
  const view = <PlayView initial={loaded.character} campaign={loaded.campaign} />;
  // The page joins the campaign's table to roll at it and to hear the GM's changes; the provider reads the campaign from the route otherwise.
  // It follows the initiative order too, for the death save prompt on the character's turn.
  return loaded.character.campaignId ? <WebSocketProvider campaignId={loaded.character.campaignId}><TableMirror campaignId={loaded.character.campaignId} />{view}</WebSocketProvider> : view;
}

/** The initiative order, the table's effects and its combat events mirrored into the stores, as the table page does. */
function TableMirror({ campaignId }: { campaignId: string }) {
  useInitiativeSync();
  useEffectsSync();
  useCombatEventsSync(campaignId);
  // After each join the events still open and the round's, for the roll log (the table page asks in TableTurnPrompts, which is not on this page).
  const ws = useOptionalWebSocket();
  const socket = ws?.socket;
  const joinedEpoch = ws?.joinedEpoch;
  useEffect(() => { if (joinedEpoch) socket?.emitReactionsRequestState(); }, [socket, joinedEpoch]);
  return null;
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <main id="main-content" className="min-h-page flex flex-col items-center justify-center gap-4 p-6 text-ink">
      <p className="flex items-center gap-2">{children}</p>
      <BackLink />
    </main>
  );
}

function BackLink({ className = '' }: { className?: string }) {
  const { table } = useTable().route;
  return (
    <Link to={table ? `/campaigns/${table}` : '/characters'} className={`touch-target ${className} inline-flex min-h-11 items-center gap-2 rounded-lg px-3 text-brand-ink hover:bg-ink/10 focus-visible:outline-2 focus-visible:outline-brand`}>
      <ArrowLeft className="size-4 translate-y-0.5" aria-hidden="true" />
      <span className={CAP}>{table ? 'Back to the table' : 'Characters'}</span>
    </Link>
  );
}

function PlayView({ initial, campaign: loadedCampaign }: { initial: Character; campaign: Campaign | null }) {
  const { user } = useAuth();
  // The campaign's rules as the GM changes them, without a reload: automation and rule parameters (campaign.settings.updated).
  const [campaign, setCampaign] = useState(loadedCampaign);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { route, back } = useTable();
  const ws = useOptionalWebSocket();
  const socket = ws?.socket;
  const held = useState(initial);
  const [character, setCharacter]: [Character, Dispatch<SetStateAction<Character>>] = held;
  const me = user!;

  const campaignId = character.campaignId ?? null;
  const role = campaign ? (campaign.userRole ?? campaign.memberships?.find((m) => m.userId === me.id)?.role) : undefined;
  const gmUserIds = useMemo(() => new Set((campaign?.memberships ?? []).filter((m) => m.role === 'GM').map((m) => m.userId)), [campaign?.memberships]);
  const membership = role ? ({ role } as CampaignMembership) : undefined;
  const paused = campaign?.status === CampaignStatus.PAUSED && role !== 'GM';
  const joined = ws?.status === 'connected';

  const events = useCombatEvents((s) => s.events);
  const termsOf = useSheetRollTerms(character);
  const rolls = usePlayRolls({ character, user: me, campaignId, socket, joined, joinedEpoch: ws?.joinedEpoch, paused, termsOf });

  // What a second tab or a GM away from the table changed meanwhile: read again when the page is shown again (the host listens to the socket). A version not newer than the one held is ignored.
  const refresh = useCallback(() => {
    api.getCharacter(character.id)
      .then(({ character: fresh }) => setCharacter((previous) => (fresh.updatedAt > previous.updatedAt ? { ...fresh, user: fresh.user ?? previous.user } : previous)))
      .catch((error: unknown) => console.error('Error refreshing the character:', errorSummary(error)));
  }, [character.id, setCharacter]);
  useEffect(() => {
    const shown = () => { if (document.visibilityState === 'visible') refresh(); };
    document.addEventListener('visibilitychange', shown);
    window.addEventListener('focus', shown);
    return () => { document.removeEventListener('visibilitychange', shown); window.removeEventListener('focus', shown); };
  }, [refresh]);

  useEffect(() => {
    if (!socket) return;
    const settings = (data: CampaignSettingsUpdatedBroadcast) => {
      if (data?.campaignId !== character.campaignId) return;
      setCampaign((previous) => (previous ? {
        ...previous, name: data.name, inspirationAsPoints: data.inspirationAsPoints, inspirationEffect: data.inspirationEffect, requireLevelUpApproval: data.requireLevelUpApproval, trackEncumbrance: data.trackEncumbrance,
        advancement: data.advancement as Advancement, automation: data.automation as CampaignAutomation, rules: data.rules as Partial<RuleParams>,
      } : previous));
    };
    socket.on('campaign.settings.updated', settings);
    return () => { socket.off('campaign.settings.updated', settings); };
  }, [socket, character.campaignId]);

  useEffect(() => {
    const before = document.title;
    document.title = `${character.name} – Play`;
    return () => { document.title = before; };
  }, [character.name]);

  // The sheet's taps and rolls, as in the table's panel, but rolled by the page: at the table or, off it, here.
  const host = useSheetHost({
    character: initial,
    state: held,
    // The Characters page's list would otherwise go on naming the version from before an edit made here.
    onCharacterChanged: (changed) => storeCharacterInList(queryClient, changed),
    membership,
    campaign,
    own: {
      ...rolls,
      socket: joined ? socket ?? null : null,
      // At the table the server rolls the die and heals, Song of Rest included; off it the page rolls and saves.
      spendHitDie: rolls.atTable && joined && socket
        ? (index) => socket.emitHitDiceSpend(hitDieSpendAtTable(character.id, index, { characterName: character.name }))
        : undefined,
      // A cast is a line in the roll log, and at a campaign's table in its chat as well (never a roll).
      logLine: async (text, secret) => {
        rolls.addLine(`${character.name} ${text}`, character.name);
        if (!campaignId) return true;
        if (!socket || !joined) return false;
        return (await socket.sendChatMessage({
          content: text,
          sheet: { characterId: character.id, ...(secret && { secret }) },
          type: MessageType.PLAYER,
          clientId: `cast-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
        })).ok;
      },
    },
  });
  // Sent here to edit: the window opens once, and a reload does not bring it back.
  const openEditor = useEffectEvent(() => {
    if (!route.edit) return;
    host.onEdit?.();
    navigate('.', { replace: true, state: { ...route, edit: undefined } });
  });
  useEffect(() => openEditor(), []);
  const { showToast } = useToast();
  useAmmoOffers(joined ? socket : null, showToast);
  const { sheetProps } = host.actions;
  const data = character.data as FifthEditionCharacterData;
  const library = useCampaignSpellsQuery(campaignId, rolls.entries.some((entry) => entry.kind === 'line'));
  const where = campaignId
    ? rolls.atTable ? `Rolls go to the table of ${campaign?.name ?? 'the campaign'}.`
      : paused ? 'The session is paused. Rolls stay on this page.'
        : 'Not joined to the table. Rolls stay on this page.'
    : 'No campaign. Rolls stay on this page and in this browser.';
  const wide = useMediaQuery('(min-width: 1000px)');
  const phone = useMediaQuery('(max-width: 639px)');
  // A phone at an analog table: everything in one column until the player chooses otherwise.
  const narrow = useMediaQuery('(max-width: 699px)');

  return (
    <div data-page-frame="" className="flex min-h-0 flex-1 flex-col bg-canvas" onClickCapture={host.onClickCapture}>
      {/* The log's list opens under the whole row on a phone, under its own card from 640 px. */}
      <FrameTop className="relative z-20" name={phone ? null : back ? 'Table' : 'Characters'} back={back ?? { label: 'Characters', onClick: () => navigate('/characters') }}
        end={
          <div className="min-w-0 flex-1 sm:relative sm:max-w-96">
            <PlayLog entries={rolls.entries} events={campaignId ? events : undefined} viewerIsGm={!campaignId || role === 'GM'} userId={me.id} sheetName={character.name} sheet={data} spells={library.data} ownerId={character.userId} gmUserIds={gmUserIds} where={where} problem={host.actions.sheetProblem} onClear={campaignId ? undefined : rolls.clear} />
          </div>
        } />
      <main id="main-content" className={cn('flex min-h-0 flex-1 flex-col max-md:pt-2', wide ? 'px-2 pb-2' : 'sm:pb-2')}>
        {!host.canEdit && <p className="mx-auto pb-2 text-sm text-ink-secondary">{characterEditRefusal(me, character)} The sheet is read only here.</p>}
        <div data-play-sheet className={cn('min-h-0 w-full flex-1', wide ? 'overflow-hidden rounded-2xl border border-float-edge' : 'mx-auto max-w-[30rem] overflow-hidden border-float-edge sm:rounded-2xl sm:border')}>
          <EditionContext.Provider value={campaign?.edition}>
          <InstanceLibraryContext.Provider value={!campaignId}>
            <CharacterSheetErrorBoundary key={character.id} resetKey={character.updatedAt}>
              <Sheet
                oneColumnByDefault={narrow && !character.campaignId}
                character={character}
                wide={wide}
                printable
                onEdit={host.onEdit}
                onRoll={host.rollHandler}
                onRollForResult={host.onRollForResult}
                rollTerms={host.rollTerms}
                {...sheetProps}
                onRollModeChange={host.offersRollMode ? host.actions.setRollMode : undefined}
                // A sheet without a campaign tracks XP when it holds some; its owner may add to it.
                advancement={campaignId ? sheetProps.advancement : data.experiencePoints !== undefined ? 'xp' : undefined}
              />
            </CharacterSheetErrorBoundary>
            {host.dialogs}
          </InstanceLibraryContext.Provider>
          </EditionContext.Provider>
        </div>
      </main>
      {/* A save the table asks of this player's creature (a Fireball), whoever's sheet is open: the table page's card. A GM is sent every one and answers at the table. */}
      {role === 'PLAYER' && socket && joined && (
        <>
          <TableNoticeHost />
          <TableEncounters isGm={false} campaign={campaign} />
          <CombatSavePrompts socket={socket} automation={campaign?.automation} onRefused={(error) => showToast(error, 'error')} />
        </>
      )}
    </div>
  );
}
