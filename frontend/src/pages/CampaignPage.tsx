// ============================================
// Campaign Page
// The game table: the map, the session panels and the Party content, drawn
// once (components/campaign/tableHosts.tsx) and arranged by the table
// (components/campaign/DesktopTable.tsx) in one of four ways: wide from
// 1024 px (COMPACT_LAYOUT_QUERY), and below it a tablet's, a phone's upright
// (PHONE_QUERY) or a phone's on its side (SIDEWAYS_QUERY), each with the map
// under one top bar and its panel tabs in a dock, a column or the bar.
// Everything an arrangement change must keep
// stays here: the page's listeners, every window and slide-over and whether
// it is open, the Library panel's content (a table part, shown in the panel
// slot or a sheet), and the token quick editor.
// ============================================

import { useState, useEffect, useCallback, useMemo, lazy, memo, Suspense, type ComponentProps } from 'react';
import { useAfterPaint } from '@/hooks/useAfterPaint';
import CreatureConcentrationNotices from '@/components/campaign/CreatureConcentrationNotices';
import { TableCharacterNotices, TableNoticeHost } from '@/components/campaign/DeathSaveTurnNotice';
import { TableTurnPrompts } from '@/components/campaign/TurnPrompts';
import { TableTriggerPrompts } from '@/components/campaign/map/TriggerPrompts';
import TableEncounters from '@/components/campaign/combat/TableEncounters';
import { isCampaignOwner } from '@/utils/campaignRoles';
import { useAuth } from '@/contexts/AuthContext';
import { useLocation, useNavigate } from 'react-router';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { COMPACT_LAYOUT_QUERY, PHONE_QUERY, SIDEWAYS_QUERY, type TableLayout } from '@/constants/layout';
import { CampaignProvider, useCampaign } from '@/contexts/CampaignContext';
import { WebSocketProvider, useWebSocket } from '@/contexts/WebSocketContext';
import { LayoutProvider, useTableLayout } from '@/contexts/LayoutContext';
import { useGameStore } from '@/stores/gameStore';
import { useInitiativeSync } from '@/hooks/useInitiativeSync';
import { useUndoSteps } from '@/hooks/useTableUndo';
import { useCombatEventsSync } from '@/hooks/useCombatEventsSync';
import { useEffectsSync } from '@/hooks/useEffectsSync';
import { usePresenceSync } from '@/hooks/usePresenceSync';
import { ArrowLeft, LibraryBig, Loader2, RefreshCw } from 'lucide-react';

// Campaign components
import PreparingBanner from '@/components/campaign/PreparingBanner';
import CampaignRoster from '@/components/campaign/CampaignRoster';
import SheetHost from '@/components/sheet/SheetHost';
// Lazy-loaded — MapCanvas is by far the largest component in the app; splitting
// it into its own chunk keeps the CampaignPage shell fast to load and paints
// the sidebars while the canvas code downloads.
const MapCanvas = lazy(() => import('@/components/campaign/MapCanvas'));
import MapManager from '@/components/campaign/MapManager';
import { wideTabSubtitle } from '@/components/campaign/sessionTabs';
import TokenManager from '@/components/campaign/TokenManager';
import AtmospherePanel from '@/components/campaign/AtmospherePanel';
import AtmospherePlayer from '@/components/campaign/AtmospherePlayer';
import GalleryPopup from '@/components/campaign/GalleryPopup';
import DiceOverlay from '@/components/campaign/DiceOverlay';
import TableRefusals from '@/components/campaign/TableRefusals';
import NpcQuickEditor from '@/components/campaign/NpcQuickEditor';
import CreatureLibrary from '@/components/campaign/CreatureLibrary';
import SpellLibrary from '@/components/campaign/SpellLibrary';
import ItemLibrary from '@/components/campaign/ItemLibrary';
import OptionsLibrary from '@/components/campaign/OptionsLibrary';
import TablesLibrary from '@/components/campaign/TablesLibrary';
import { SpellAreaCampaign } from '@/utils/spells';
import TokenTemplateLibrary from '@/components/campaign/TokenTemplateLibrary';
import TokenRoster from '@/components/campaign/TokenRoster';
import LibraryTabs from '@/components/campaign/LibraryTabs';
import ShortcutsPanel from '@/components/campaign/ShortcutsPanel';
import PracticeTour from '@/components/campaign/PracticeTour';
import TableTour from '@/components/campaign/TableTour';
import SessionPanels from '@/components/campaign/SessionPanels';
import DesktopTable from '@/components/campaign/DesktopTable';
import { TableHosts, type TableParts } from '@/components/campaign/tableHosts';
import { InPanelContext, PanelCloseContext, PanelTabsContext } from '@/components/ui/SlideOver';
import { closeLibrary, openLibrary, useTableChrome } from '@/stores/tableChromeStore';
import { type SessionToolKey } from '@/components/campaign/sessionTools';
import { CampaignStatus } from '@/types';
import type { Token } from '@/types';
import Button from '@/components/ui/Button';
import { useOnRejoin } from '@/hooks/useOnRejoin';
import { useAccessRevoked } from '@/hooks/useAccessRevoked';
import CampaignSettingsLayer from '@/components/campaign/CampaignSettingsLayer';
import { useStandInMenu } from '@/components/campaign/useStandInMenu';
import FirstCharacter from '@/components/campaign/FirstCharacter';
import { playsSheet, useStandIns } from '@/utils/standIns';
import { atTable } from '@/utils/pageMarks';

// ============================================
// The table's parts. A tab, a window opened or a tool must not draw all of them anew, so each reads what it shows by
// itself and renders again only with its own props.
// ============================================

/** The map, under the banner of one the GM is preparing. */
const TableMap = memo(function TableMap({ onEditToken, onShowShortcuts }: { onEditToken: (token: Token) => void; onShowShortcuts: () => void }) {
  return (
    <div className="flex h-full w-full flex-col">
      <PreparingBanner />
      <div className="min-h-0 flex-1">
        <Suspense
          fallback={
            <div className="w-full h-full flex items-center justify-center" aria-live="polite" aria-label="Loading map">
              <Loader2 className="w-8 h-8 text-brand-ink animate-spin" aria-hidden="true" />
            </div>
          }
        >
          <MapCanvas onEditToken={onEditToken} onShowShortcuts={onShowShortcuts} />
        </Suspense>
      </div>
    </div>
  );
});

/** The Party tab, for the GM with the map's tokens. */
const PartyPart = memo(function PartyPart({ isGM, standIn, onEditToken }: { isGM: boolean; standIn: ComponentProps<typeof CampaignRoster>['standIn']; onEditToken: (token: Token) => void }) {
  return (
    // The token roster is one more group of this list, its head 28 px under the last row as the others' are.
    <div className="flex flex-col">
      <CampaignRoster standIn={standIn} />
      {/* Token Roster — GM only */}
      {isGM && <TokenRoster onEditToken={onEditToken} />}
    </div>
  );
});

/** Each library renders only as it opens or closes, not for another one's press: a real campaign lists hundreds of scenes and creatures. */
const Library = {
  MapManager: memo(MapManager),
  TokenManager: memo(TokenManager),
  CreatureLibrary: memo(CreatureLibrary),
  TokenTemplateLibrary: memo(TokenTemplateLibrary),
  ItemLibrary: memo(ItemLibrary),
  TablesLibrary: memo(TablesLibrary),
  SpellLibrary: memo(SpellLibrary),
  OptionsLibrary: memo(OptionsLibrary),
};

/** The Library panel: each library's content, drawn in the panel slot (wide) or a sheet (compact). */
const LibraryPart = memo(function LibraryPart({ isGM }: { isGM: boolean }) {
  // After the tab pressed shows chosen: a library can take a while to draw.
  const library = useAfterPaint(useTableChrome((s) => s.library ?? s.libraryLeaving));
  const libraryClose = useTableChrome((s) => s.libraryClose);
  const tabbed = useMemo(() => ({ title: 'Library', subtitle: wideTabSubtitle('library', isGM), icon: LibraryBig, tabs: <LibraryTabs isGM={isGM} /> }), [isGM]);
  return (
    <InPanelContext.Provider value={true}>
      <PanelCloseContext.Provider value={libraryClose}>
        {isGM && <Library.MapManager isOpen={library === 'scenes'} onClose={closeLibrary} />}
        {/* The Library tab: one header, its sub-tabs under it (LibraryTabs). */}
        <PanelTabsContext.Provider value={tabbed}>
          {isGM && (
            <>
              <Library.TokenManager isOpen={library === 'tokens'} onClose={closeLibrary} />
              <Library.CreatureLibrary isOpen={library === 'creatures'} onClose={closeLibrary} />
              <Library.TokenTemplateLibrary isOpen={library === 'templates'} onClose={closeLibrary} />
              {/* The GM's alone: players reach the items they may see from a sheet's Add from library. */}
              <Library.ItemLibrary isOpen={library === 'items'} onClose={closeLibrary} />
              <Library.TablesLibrary isOpen={library === 'tables'} onClose={closeLibrary} />
            </>
          )}
          {/* Every member reads the Spell Library. */}
          <Library.SpellLibrary isOpen={library === 'spells'} onClose={closeLibrary} />
          {/* Every member browses what the character builder offers. */}
          <Library.OptionsLibrary isOpen={library === 'options'} onClose={closeLibrary} />
        </PanelTabsContext.Provider>
      </PanelCloseContext.Provider>
    </InPanelContext.Provider>
  );
});

/** Made once, as they take nothing from the page. */
const SHEET_PART = <SheetHost />;
const SESSION_PART = <SessionPanels />;

// ============================================
// Campaign Page Content (inside provider)
// ============================================

function CampaignPageContent() {
  const navigate = useNavigate();
  const { campaign, viewedMap, loading, error, retryLoad, userRole, updateCampaignStatus, setActiveSession, refreshCurrentMap, catchUpAfterReconnect } = useCampaign();
  const { user } = useAuth();

  /**
   * Owning a campaign and running it are different things once the GM seat can
   * move. The owner keeps the powers that are theirs — deleting the campaign,
   * and taking the seat back — so they need a way into the settings panel even
   * when somebody else is the GM. Without this, handing the game over left the
   * campaign with nobody able to delete it: the owner had the permission and no
   * route to it, the new GM had the route and no permission.
   */
  const isOwner = isCampaignOwner(campaign, user?.id);
  const standInMenu = useStandInMenu();
  const standIns = useStandIns((s) => s.held);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- playsSheet reads them
  const myCharacterIds = useMemo(() => new Set((campaign?.characters ?? []).filter((c) => playsSheet(user?.id, c)).map((c) => c.id)), [campaign?.characters, user?.id, standIns]);
  const { socket, joinedEpoch, status } = useWebSocket();
  // Joined by an invitation link a moment ago (JoinPage): the character chooser opens over the table.
  const location = useLocation();
  const choosesCharacter = (location.state as { chooseCharacter?: boolean } | null)?.chooseCharacter === true;

  // Mirror combat/initiative state into the game store. Owned here rather than
  // by the initiative panel so both the tracker and the map's active-token
  // ring read one source, and so the subscription survives the panel being
  // collapsed or unmounted.
  useInitiativeSync();
  useCombatEventsSync(campaign?.id);
  // The effects on characters and tokens this member is sent, the same way.
  useEffectsSync();
  // Who is online, for the roster's dots and the chat's To list, the same way.
  usePresenceSync(campaign?.id);
  // What this member did and may take back, the same way.
  useUndoSteps(campaign?.id);

  // After a WebSocket reconnect, catch up via REST. The real-time stream
  // only pushes deltas; moves, wall edits and fog ops, a pause or an end, a
  // member's new role and a switch to another map that broadcast while this
  // client was offline are not replayed, so without this the page stays on
  // its pre-disconnect state until the next live event arrives (or a hard
  // refresh). Once the connection has joined the campaign again, so nothing
  // sent while the read is in flight is missed.
  useOnRejoin(joinedEpoch, catchUpAfterReconnect);

  // Removed from the campaign, left it, the campaign deleted, or the sign-in
  // ended elsewhere: say why and leave the table. Leave campaign, in ⋯ and
  // in Campaign info, is told the same way.
  const endTable = useAccessRevoked();

  // A player changing their character's token image rewrites the image on every
  // token bound to that character, server-side — tokens hold their own copy. The
  // map has to refetch to show it, but only when tokens really changed: this
  // event also fires for every HP tweak and sheet save.
  useEffect(() => {
    if (!socket) return;
    const handleCharacterUpdated = (data: { tokensChanged?: boolean }) => {
      if (data?.tokensChanged) refreshCurrentMap();
    };
    socket.on('character.updated', handleCharacterUpdated);
    return () => {
      socket.off('character.updated', handleCharacterUpdated);
    };
    // refreshCurrentMap MUST be a dependency. It is a useCallback keyed on the
    // campaign and map ids, so its identity changes once they load. Keyed on
    // `socket` alone this effect would run once and capture the version built
    // before either existed — whose body returns immediately — and the refresh
    // would silently never happen. (`socket` is a module singleton, so it never
    // changes identity and cannot re-trigger this on its own.)
  }, [socket, refreshCurrentMap]);
  const [isAtmospherePanelOpen, setIsAtmospherePanelOpen] = useState(false);
  // The keyboard shortcuts window, opened from the header or by ? on the map.
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);
  const showShortcuts = useCallback(() => setIsShortcutsOpen(true), []);
  // The token in the quick editor, with the map it was opened on, which its
  // saves name: the map on screen can change under it (the table moved from
  // elsewhere, the map being prepared deleted).
  const [quickEdit, setQuickEdit] = useState<{ token: Token; mapId: string } | null>(null);
  const viewedMapId = viewedMap?.id;
  const editToken = useCallback((token: Token) => {
    if (viewedMapId) setQuickEdit({ token, mapId: viewedMapId });
  }, [viewedMapId]);
  const layout = useTableLayout();

  // The table reports which tool was clicked; the open/close state
  // for each slide-over stays here.
  const sessionPanelOpeners: Record<SessionToolKey, () => void> = {
    maps: () => openLibrary('scenes'),
    tokens: () => openLibrary('tokens'),
    creatures: () => openLibrary('creatures'),
    templates: () => openLibrary('templates'),
    // The Spirit Layer is a card beside the map's rail (MapCanvas).
    spirit: () => undefined,
    atmosphere: () => setIsAtmospherePanelOpen(true),
    // A full-screen layer over the table, which stays as it is (CampaignSettingsLayer).
    settings: () => navigate(`/campaigns/${campaign?.id}/settings`, { state: { fromTable: true } }),
  };

  // ============================================
  // Session WebSocket listeners
  // All clients (GM + Players) listen so campaign status stays in sync
  // ============================================
  useEffect(() => {
    // Register on the live socket only once it is actually connected. The socket
    // wrapper is a stable singleton whose underlying connection is created
    // asynchronously, so registering before the connection exists would silently
    // no-op. Re-running when `status` flips to 'connected' — including after a
    // reconnect that recreates the socket — (re)registers on the live socket.
    if (!socket || status !== 'connected') return;

    const handleStarted = (data: { sessionId: string; sessionNumber: number; startedAt: string }) => {
      updateCampaignStatus(CampaignStatus.ACTIVE);
      setActiveSession({ id: data.sessionId, sessionNumber: data.sessionNumber, startedAt: data.startedAt });
    };
    const handlePaused = () => {
      updateCampaignStatus(CampaignStatus.PAUSED);
    };
    const handleEnded = () => {
      updateCampaignStatus(CampaignStatus.INACTIVE);
      setActiveSession(null);
    };
    const handleResumed = ({ sessionId, ...session }: { sessionId: string; sessionNumber: number; startedAt: string; closedMs?: number; notes?: string | null }) => {
      updateCampaignStatus(CampaignStatus.ACTIVE);
      setActiveSession({ id: sessionId, ...session });
    };

    socket.onSessionStarted(handleStarted);
    socket.onSessionPaused(handlePaused);
    socket.onSessionEnded(handleEnded);
    socket.onSessionResumed(handleResumed);

    return () => {
      // Through the client, not the raw io instance. The client keeps a registry
      // so listeners survive a reconnect, and `getSocket().off()` only detaches
      // from the current instance — the registry entry would survive and be
      // re-attached on the next reconnect, stacking up four more stale handlers
      // every time this effect re-ran.
      socket.off('session.started', handleStarted);
      socket.off('session.paused', handlePaused);
      socket.off('session.ended', handleEnded);
      socket.off('session.resumed', handleResumed);
    };
  }, [socket, status, updateCampaignStatus, setActiveSession]);

  // Loading state
  if (loading) {
    return (
      <div className="min-h-page flex items-center justify-center bg-linear-to-br/srgb from-soft-cream via-parchment to-warm-amber/20">
        <div className="text-center space-y-4">
          <Loader2 className="w-12 h-12 text-brand-ink animate-spin mx-auto" />
          <p className="text-stone-gray">Loading campaign.</p>
        </div>
      </div>
    );
  }

  // Error state
  if (error) {
    return (
      <div className="min-h-page flex items-center justify-center bg-linear-to-br/srgb from-soft-cream via-parchment to-warm-amber/20">
        <div className="card-panel max-w-md text-center space-y-4">
          <p role="alert" className="text-danger-ink font-medium">{error}</p>
          <div className="flex flex-wrap justify-center gap-2">
            <Button icon={RefreshCw} onClick={retryLoad}>Try again</Button>
            <Button variant="secondary" icon={ArrowLeft} onClick={() => navigate('/dashboard')}>Back to Dashboard</Button>
          </div>
        </div>
      </div>
    );
  }

  // No campaign loaded
  if (!campaign) {
    return (
      <div className="min-h-page flex items-center justify-center bg-linear-to-br/srgb from-soft-cream via-parchment to-warm-amber/20">
        <div className="card-panel max-w-md text-center space-y-4">
          <p className="text-stone-gray">Campaign not found</p>
          <Button onClick={() => navigate('/dashboard')}>
            <ArrowLeft className="w-4 h-4 inline mr-2" />
            Back to Dashboard
          </Button>
        </div>
      </div>
    );
  }

  // The map, the session panels and the Party content, each drawn once here
  // and moved into the slots of the arrangement on screen, so a change of
  // arrangement remounts none of them.
  const tableParts: TableParts = {
    sheet: SHEET_PART,
    map: <TableMap onEditToken={editToken} onShowShortcuts={showShortcuts} />,
    session: SESSION_PART,
    party: <PartyPart isGM={userRole === 'GM'} standIn={standInMenu.standIn} onEditToken={editToken} />,
    library: <LibraryPart isGM={userRole === 'GM'} />,
  };

  return (
    // What the shell leaves under the signed-in banners (index.css): the
    // shell is the dynamic viewport height, since on a phone or a tablet the
    // browser's toolbar comes and goes and h-screen (100vh) is the height
    // without it. The shell clears a notch or a home-screen app's status bar.
    <div ref={atTable} data-table-page="" className="flex-1 min-h-0 flex flex-col bg-linear-to-br/srgb from-soft-cream via-parchment to-warm-amber/20">
      {/* A sheet's Place area places on the map shown (utils/spells.ts). */}
      <SpellAreaCampaign.Provider value={viewedMap && campaign ? campaign.id : null}>
      <TableHosts parts={tableParts}>
        <DesktopTable
          layout={layout}
          campaign={campaign}
          isOwner={isOwner}
          onOpenTool={(key) => sessionPanelOpeners[key]()}
          onOpenShortcuts={showShortcuts}
          onLeft={endTable}
        />
      </TableHosts>
      </SpellAreaCampaign.Provider>

      {/* Atmosphere Panel slide-over (a player's: the music and the queue, Mistwarden) */}
      <AtmospherePanel
        isOpen={isAtmospherePanelOpen}
        onClose={() => setIsAtmospherePanelOpen(false)}
      />

      {/* NPC Quick Editor — GM only */}
      {userRole === 'GM' && quickEdit && campaign && (
        <NpcQuickEditor
          token={quickEdit.token}
          campaignId={campaign.id}
          mapId={quickEdit.mapId}
          onClose={() => setQuickEdit(null)}
          onTokenUpdate={(updated) => {
            // A stat block saves when the editor closes, so its answer often
            // arrives after the GM closed the editor or opened another token.
            // Update the editor only while it still shows this token.
            setQuickEdit((open) => (open?.token.id === updated.id ? { ...open, token: updated } : open));
            useGameStore.getState().replaceToken(updated, quickEdit.mapId);
          }}
        />
      )}

      <CampaignSettingsLayer onDeleted={endTable} />

      <ShortcutsPanel open={isShortcutsOpen} onClose={() => setIsShortcutsOpen(false)} role={userRole} />

      {/* Atmosphere Player — mounts for ALL users, manages ambient audio sync */}
      <AtmospherePlayer />
      <GalleryPopup />
      <DiceOverlay />
      {standInMenu.dialog}
      {choosesCharacter && userRole === 'PLAYER' && (
        // Done or put off, the entry in the history forgets it, so a reload does not ask again.
        <FirstCharacter campaign={campaign} onDone={() => navigate(location.pathname, { replace: true, state: null })} />
      )}

      {/* What the server refuses, shown as a message */}
      <TableRefusals />

      {/* A character of this user's: the death save prompt on its turn at 0 hit points, a concentration save owed; with no sheet open */}
      <TableNoticeHost />
      {user && <TableCharacterNotices userId={user.id} mine={myCharacterIds} isGm={userRole === 'GM'} />}
      {/* A creature's concentration save, asked of the DM */}
      {userRole === 'GM' && <CreatureConcentrationNotices />}
      {user && <TableTurnPrompts userId={user.id} isGm={userRole === 'GM'} automation={campaign?.automation} />}
      {/* p10: a creature stepped on a trigger: the DM's card, Resolve or Skip */}
      {userRole === 'GM' && <TableTriggerPrompts />}
      {/* An encounter in sight for the DM, and a player asked for initiative */}
      {(userRole === 'GM' || userRole === 'PLAYER') && <TableEncounters isGm={userRole === 'GM'} campaign={campaign} />}

      {/* Mistwarden, 2026-11-28: the guided tour, started from its Tour button; the DM chooses a chapter. */}
      {userRole === 'GM' ? <PracticeTour campaign={campaign} userId={user?.id} /> : (
        <TableTour
          campaignId={campaign.id}
          kind="player"
          practice={campaign.isPractice === true}
          live={campaign.status === CampaignStatus.ACTIVE}
          userId={user?.id}
          role={userRole}
        />
      )}
    </div>
  );
}

// ============================================
// Campaign Page (with provider wrapper)
// ============================================

export default function CampaignPage() {
  // The page's questions of the screen: below 1024 px the compact
  // arrangements, on any device, a narrow desktop window included.
  const compact = useMediaQuery(COMPACT_LAYOUT_QUERY);
  const sideways = useMediaQuery(SIDEWAYS_QUERY);
  const phone = useMediaQuery(PHONE_QUERY);
  const layout: TableLayout = !compact ? 'wide' : sideways ? 'phone-landscape' : phone ? 'phone' : 'tablet';
  return (
    <CampaignProvider>
      <WebSocketProvider>
        <LayoutProvider compact={compact} layout={layout}>
          <CampaignPageContent />
        </LayoutProvider>
      </WebSocketProvider>
    </CampaignProvider>
  );
}
