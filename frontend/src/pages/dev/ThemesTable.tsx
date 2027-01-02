// Added for Mistwarden on 2026-12-20.
// ============================================
// /dev/themes-table: the WHOLE table page (DesktopTable around the real MapCanvas, SessionPanels and the party panel) with sample
// data, for the theme check (draft-themes, dev only, never in a production build). The server is answered by panelHarness's adapter
// (plus the appearance, so the theme in the query is what ThemeProvider paints) and a small socket that plays the sample rolls,
// fog and spell areas. The grounds are self-drawn (pages/dev/themes/*.svg).
//   ?many=200        that many spells in the Library, for measuring
//   ?theme=<id>      a preset theme, set with applyThemeColors (all of it)
//   ?ground=dungeon|meadow
//   ?tab=<rail word>  which tab is open on the left (default party); handouts has the sketch's own content
//   ?quiet           no combat events in the log and no cards of them (dice-motion)
//   ?dice            the app's dice over the map (dice-motion)
//   ?scene=fight|night         the README's scenes (themes/readmeScenes.ts): their cast, map, areas and lights
//                    (the tavern stays dry; &sheltered=0: without its sheltered areas, so that the weather card offers them)
//   ?scene=travel&s=empty|route|stopped|arrived   a day's journey on a travel map (themes/travelScene.ts)
//   ?player          the table as a player sees it
//   ?rail=effects|gm|none   the map's right-rail card that is open (default effects)
//   ?reaction=0      without the reaction card
//   ?encounter=one|three|six|hidden|new|waiting|failed|ready, with ?player ask|several|rolled|failed   the encounter cards (encounterSample.tsx), no fight yet; &strip: first the banner at the top of the map
//   ?encounter=near|toofast|attack|night, ?pace=fast|normal|slow, ?hiding, ?canwatch[=broken]   what counts before a fight (encounterSample.tsx)
//   ?crowd=1         everything over the map at once: a second prompt with a countdown, an open stat block (add ?track= and ?name=)
//   ?art=figure|round|owl|shade|dragon|none   the ogre is a Bandit Captain with that picture (tokenArt/draw.mjs)
//   ?block=1         the ogre has its stat block, none is open: a press on it opens it
//   ?video=1         the YouTube player as a member sees it, without YouTube: no script and no video is loaded
//   ?layout=wide|tablet|phone|phone-landscape   the arrangement (default: by the window's size, as the page picks it)
//   ?sketch          the Notes, Sessions and time-of-day content of the leiste-neu sketches
//                    (=many: six periods, =off: time of day off, =error: starting and ending a session fail)
//   ?session=running|paused   an open session, the sketch's (number 13)
//   ?press=a,b       presses those buttons, tabs or rows one after another (sessionSample.pressThrough)
//   ?tab=sheet       the character sheet: Aldric, and Maren and Odo in the DM's chooser. &sheet=empty nobody's, =two a player with two,
//                    =reader another player's, =spectator what a spectator opened from a menu, =down Aldric at 0
//   ?target=one|several|rays|area   an action of Aria's whose targets are being chosen. &tab=sheet: with the bar, the action is Aldric's.
//                    &marks=ogre,goblin the creatures pressed then
//   ?offer           the notice that offers the tour
//   ?npc=<token id>  the DM's NPC editor open on that token (ogre), as the campaign page lays it over the table
// ============================================

import { atTable } from '@/utils/pageMarks';
import { COMPACT_LAYOUT_QUERY, PHONE_QUERY, SIDEWAYS_QUERY, type TableLayout } from '@/constants/layout';
import { useContext, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { CampaignRole, CampaignStatus, TokenDisposition, TokenLayer, TokenType, type Token } from '@/types';
import type { MapArea } from '@/types/areas';
import { LayoutProvider, useTableLayout } from '@/contexts/LayoutContext';
import { CampaignContext, useCampaign } from '@/contexts/CampaignContext';
import { useGameStore } from '@/stores/gameStore';
import { useAtmosphereStore } from '@/stores/atmosphereStore';
import { useWeatherStore } from '@/stores/weatherStore';
import type { WeatherKind } from '@/utils/weather';
import { WebSocketContext } from '@/contexts/WebSocketContext';
import { SymbolGlyph } from '@/components/campaign/TokenSymbol';
import { classPicture, itemSymbol, spellSymbol } from '@/utils/libraryRowContent';
import { chooseTargets, pressTarget, type TargetNeed } from '@/stores/targetStore';
import { useCombatEvents } from '@/stores/combatEventsStore';
import { SpellAreaCampaign } from '@/utils/spells';
import { queryKeys } from '@/hooks/queries';
import { queryClient } from '@/lib/queryClient';
import type { ReactionOffer } from '@/types/economy';
import { getThemeById, applyThemeColors, applyFont, getFontById, deriveReadableTokens, FONT_OPTIONS } from '@/themes';
import DesktopTable from '@/components/campaign/DesktopTable';
import { TableHosts, type TableParts } from '@/components/campaign/tableHosts';
import SheetHost from '@/components/sheet/SheetHost';
import { openSheet } from '@/stores/openSheetStore';
import SessionPanels from '@/components/campaign/SessionPanels';
import CampaignRoster from '@/components/campaign/CampaignRoster';
import TokenRoster from '@/components/campaign/TokenRoster';
import MapCanvas from '@/components/campaign/MapCanvas';
import { useStatBlockCards } from '@/components/campaign/map/statCardSlots';
import PreparingBanner from '@/components/campaign/PreparingBanner';
import AtmosphereYouTube from '@/components/campaign/AtmosphereYouTube';
import DiceOverlay from '@/components/campaign/DiceOverlay';
import { TableCharacterNotices, TableNoticeHost } from '@/components/campaign/DeathSaveTurnNotice';
import { useToast } from '@/contexts/ToastContext';
import { TableTurnPrompts } from '@/components/campaign/TurnPrompts';
import { api } from '@/services/api';
import { partRaster } from '@/utils/exploredParts';
import { LibraryBig } from 'lucide-react';
import MapManager from '@/components/campaign/MapManager';
import TokenManager from '@/components/campaign/TokenManager';
import SpellLibrary from '@/components/campaign/SpellLibrary';
import LibraryTabs from '@/components/campaign/LibraryTabs';
import { wideTabSubtitle } from '@/components/campaign/sessionTabs';
import { InPanelContext, PanelCloseContext, PanelTabsContext } from '@/components/ui/SlideOver';
import { closeLibrary, useTableChrome } from '@/stores/tableChromeStore';
import EncounterSample, { encounterTokens, keptFromPlayers, sampleBefore } from './encounterSample';
import { sampleEvents, sampleRolls } from './eventSample';
import { Table, token, noop, CAMPAIGN_ID, PLAYER, SAMPLE_MOODS } from './panelHarness';
import { EFFECTS, paladin, sheet as sampleSheet } from './sheet/aldric';
import { listed, PEOPLE } from './handoutsSample';
import NpcQuickEditor from '@/components/campaign/NpcQuickEditor';
import { pressThrough, sketchNote, sketchNotes, sketchSession, SKETCH_SESSIONS, sketchVibe, sketchDrafts } from './sessionSample';
import { GALLERY_VIEW_KEY, handoutFoldedKey } from '@/utils/handouts';
import dungeonUrl from './themes/dungeon.svg?url';
import meadowUrl from './themes/meadow.svg?url';
import { CAPTAIN_BLOCK, tokenArt } from './tokenArt/captain';
import { castSheet, INN_DOOR, INN_SHELTERED, readmeScene, SCENE_SPELLS } from './themes/readmeScenes';
import { answerTravel, campaignScenes, sceneOf, sceneSwitch, seenOnTheWay, startOnScene, TRAVEL_SCENE, travelMap, useJourney } from './themes/travelScene';

const Q = new URLSearchParams(window.location.search);
/** ?many=200: that many spells in the Library, for measuring how the panel opens and closes. */
const MANY = Array.from({ length: Number(Q.get('many') ?? 0) }, (_, i) => ({
  id: `many-${i}`, name: `Sample Ward ${String(i + 1).padStart(3, '0')}`, source: 'srd', gameSystem: null, campaignId: null, level: i % 10, school: 'abjuration',
  castingTime: '1 action', range: '60 feet', components: 'V, S', duration: 'Instantaneous', concentration: false, ritual: false, area: null, element: 'none',
}));
// The sheet's sample answers the campaign's spells from this cache (sheet/effects.ts).
if (MANY.length) queryClient.setQueryData(queryKeys.campaignSpells(CAMPAIGN_ID), MANY);
const THEME = Q.get('theme') ?? 'mistwarden';
const GROUND = Q.get('ground') === 'meadow' ? 'meadow' : 'dungeon';
const TAB = Q.get('tab') ?? 'party';
const CROWD = Q.has('crowd');
const RAIL = CROWD ? 'none' : Q.get('rail') ?? 'effects';
/** ?scene=travel: no fight, no areas, and the calendar and the map's journey change as it is walked. */
const TRAVEL = Q.get('scene') === 'travel';
if (TRAVEL) answerTravel();
const SCENE = TRAVEL ? TRAVEL_SCENE : readmeScene(Q.get('scene'));
const TURN = SCENE?.turn ?? 'aria';
const [COLUMNS, ROWS] = SCENE ? [SCENE.map.width, SCENE.map.height] : [16, 12];
const CELL = 70;
const SKETCH = Q.has('sketch');
const ENCOUNTER = Q.get('encounter');
const CASE = Q.get('sketch');
const SESSION = Q.get('session') === 'running' || Q.get('session') === 'paused' ? sketchSession() : null;
// The wide layout's saved choice: the panel open, on Party or on the session panel the page names.
localStorage.setItem('mistwarden.widePanel', JSON.stringify({ open: !ENCOUNTER, party: Q.get('tab') !== 'log' && Q.get('tab') !== 'initiative' }));
// ?tab=sheet: whose sheets there are, and the one last open here.
const SHEET = TAB === 'sheet' ? Q.get('sheet') ?? 'own' : null;
/** ?art: the picture of the one big figure; with ?tab=sheet of the sheet's own character. */
const ART = Q.get('art');
const hp = (current: number, maximum: number) => ({ hp: { current, maximum, temporary: 0 }, armorClass: 16 });
// A README scene (?scene=) shows the README's cast.
const SHEET_OF = SCENE ? 'Corvin' : 'Aldric';
const SHEETS = (SCENE ? ([['Corvin', 'p1'], ['Maren', 'p2'], ['Pell', 'p3']] as const).map(([name, userId]) => [castSheet(name), userId] as const) : ([
  [paladin(SHEET === 'down' ? 0 : 38), 'p1'],
  [sampleSheet('Maren', 'Fighter', 5, [16, 13, 14, 10, 12, 8], [0, 2], hp(27, 31)), SHEET === 'two' ? 'p1' : 'p2'],
  [sampleSheet('Odo', 'Rogue', 5, [10, 16, 12, 13, 11, 14], [1, 3], hp(9, 22)), 'p3'],
] as const)).map(([character, userId]) => ({ ...character, userId, campaignId: CAMPAIGN_ID, updatedAt: '1', ...(character.id === SHEET_OF && ART && { tokenImageUrl: tokenArt(ART) }) }));
if (SHEET) {
  const key = `mistwarden.sheet.${CAMPAIGN_ID}.${PLAYER ? 'p1' : 'dm'}`;
  if (SHEET === 'empty' || PLAYER) localStorage.removeItem(key);
  else localStorage.setItem(key, JSON.stringify({ characterId: SHEET_OF }));
}
// Handouts as the sketch opens them: by folder, the last two folded.
if (TAB === 'handouts') {
  localStorage.setItem(handoutFoldedKey(CAMPAIGN_ID), '["Chapel","Rules"]');
  localStorage.setItem(GALLERY_VIEW_KEY, 'folders');
}

// The theme the app would paint: set before the first render, and again whenever the page's own ThemeProvider repaints it.
const paintTheme = () => {
  const theme = getThemeById(THEME);
  if (theme) applyThemeColors(theme.colors);
  applyFont(getFontById(Q.get('font') ?? '') ?? FONT_OPTIONS[0]);
};
paintTheme();
(window as unknown as { __paintTheme: () => void }).__paintTheme = paintTheme;
/** The page's colours are the theme's: the base, the paper, one derived ink and the scheme, as the root carries them now. */
(window as unknown as { __themeCheck: () => string[] }).__themeCheck = () => {
  const theme = getThemeById(THEME);
  const root = document.documentElement;
  const read = (name: string) => root.style.getPropertyValue(name).trim();
  if (!theme) return [`no theme ${THEME}`];
  const wrong: string[] = [];
  if (read('--rgb-bg-base') !== theme.colors.bgBase) wrong.push('bg-base');
  if (read('--rgb-paper') !== theme.colors.paper) wrong.push('paper');
  if (read('--rgb-accent-ink') !== deriveReadableTokens(theme.colors)['--rgb-accent-ink']) wrong.push('accent-ink');
  if (!root.dataset.scheme) wrong.push('scheme');
  return wrong;
};

// ── The socket: a bus that plays the sample data to whoever listens ──

const handlers: Record<string, Array<(data: unknown) => void>> = {};
const listen = (key: string, cb: (data: unknown) => void) => { (handlers[key] ??= []).push(cb); };
const unlisten = (key: string, cb?: (data: unknown) => void) => { handlers[key] = cb ? (handlers[key] ?? []).filter((f) => f !== cb) : []; };
const fire = (key: string, data: unknown) => (handlers[key] ?? []).forEach((f) => f(data));
// /dev/dice-motion sends its rolls through the same bus.
Object.assign(window, { tableFire: fire });

const FOG_PX = TRAVEL ? CELL : 32, FOG_COLS = Math.ceil((COLUMNS * CELL) / FOG_PX), FOG_ROWS = Math.ceil((ROWS * CELL) / FOG_PX);
/** The lower right corner and the edge are still hidden. */
const fogState = (seen = TRAVEL && seenOnTheWay()) => ({
  fogCols: FOG_COLS, fogRows: FOG_ROWS, cellPx: FOG_PX,
  revealed: Array.from({ length: FOG_COLS * FOG_ROWS }, (_, i) => { const x = i % FOG_COLS, y = Math.floor(i / FOG_COLS); if (seen) return seen((x + 0.5) * FOG_PX, (y + 0.5) * FOG_PX); if (SCENE) return true; return x >= 1 && y >= 1 && !(x >= 27 && y >= 15); }),
});
const rawSocket = {
  on: (ev: string, cb: (data: unknown) => void) => listen(ev, cb),
  off: (ev: string, cb?: (data: unknown) => void) => unlisten(ev, cb),
  emit: (ev: string) => { if (ev === 'exploration:request' && SCENE) setTimeout(() => fire('exploration:state', { mapId: 'keep', userId: PLAYER ? 'p1' : null, whole: true, ...partRaster(SCENE.map), runs: [] }), 50);
    if (ev === 'fog:request_state') setTimeout(() => {
    const state = fogState();
    // As the server sends it: the DM the whole fog grid, a player the grid squares they may see (by their middles).
    const seen = (square: number) => state.revealed[Math.floor(((Math.floor(square / COLUMNS) + 0.5) * CELL) / FOG_PX) * FOG_COLS + Math.floor((((square % COLUMNS) + 0.5) * CELL) / FOG_PX)];
    if (PLAYER) fire('fog:cells', { mapId: 'keep', revealedCells: Array.from({ length: COLUMNS * ROWS }, (_, i) => i).filter(seen) });
    else fire('fog:updated', { mapId: 'keep', fogState: state });
  }, 50); },
  connected: true,
};
const SOCKET = new Proxy({}, {
  get: (_t, key) => {
    if (key === 'then') return undefined;
    if (key === 'getSocket') return () => rawSocket;
    if (key === 'isConnected') return () => true;
    if (key === 'off') return unlisten;
    if (key === 'requestAreas') return () => setTimeout(() => fire('onAreasState', { mapId: 'keep', areas: AREAS }), 50);
    if (typeof key === 'string' && /^on[A-Z]/.test(key)) return (cb: (data: unknown) => void) => listen(key, cb);
    return () => undefined;
  },
});

// The api reads the Log makes, answered here.
const stub = api as unknown as Record<string, unknown>;
stub.listMoods = async () => ({ moods: SAMPLE_MOODS });
stub.listPlaylists = stub.listOwnPlaylists = async () => ({ playlists: [] });
stub.listDiceMacros = async () => ({ macros: [] });
// The Log's history: the same rolls and events, newest first, and two messages.
stub.getCampaignLog = async () => {
  const rolls = sampleRolls('gm');
  const events = Q.has('quiet') ? [] : Object.values(sampleEvents('gm'));
  const said = (id: string, userId: string, name: string, type: string, minutes: number, content: string) =>
    ({ kind: 'message', message: { id, campaignId: CAMPAIGN_ID, userId, user: { id: userId, displayName: name }, type, content, metadata: null, createdAt: new Date(Date.now() - minutes * 60_000).toISOString() } });
  const items = [
    ...events.map((event) => ({ kind: 'event', event, rolls: rolls.filter((r) => r.combatEventId === event.id) })),
    ...rolls.filter((r) => !r.combatEventId).map((roll) => ({ kind: 'roll', roll })),
    said('m1', 'p2', 'Tomas', 'PLAYER', 9, 'Stay close. I take the bridge.'),
    said('m2', 'dm', 'Arlo', 'GM', 8, 'Something moves under the planks.'),
  ];
  const at = (i: (typeof items)[number]) => ('roll' in i ? i.roll.timestamp : 'event' in i ? i.event.createdAt : i.message.createdAt);
  return { items: items.sort((a, b) => (at(a) < at(b) ? 1 : -1)), pagination: { limit: items.length, hasMore: false, nextCursor: null } };
};
// ?conc=1: Aria is concentrating and owes the save, so the table asks for it.
stub.getCharacter = async (id: string) => (SHEET ? { character: SHEETS.find((c) => c.id === id) } : { character: { id: 'char-aria', name: 'Aria', userId: 'p1', gameSystem: 'FIFTH_EDITION', data: { inspiration: false, ...(Q.has('conc') && { concentration: { spell: 'Bless', pendingSaves: [{ dc: 10, damage: 9 }] } }) }, updatedAt: '' } });

// The reads the panels make that panelHarness's server does not answer yet.
const ROSTER = (SHEET ? SHEETS.map((c) => {
  const { hp } = c.data as unknown as { hp: { current: number; maximum: number; temporary: number } };
  return [c.userId, { p1: 'Ilse', p2: 'Tomas', p3: 'Mara' }[c.userId], c.id, c.name, hp.current, hp.maximum, hp.temporary];
}) : [
  ['p1', 'Ilse', 'char-aria', 'Aria', 27, 31, 0], ['p2', 'Tomas', 'char-borin', 'Borin', 38, 44, 5], ['p3', 'Mara', 'char-cael', 'Cael', 6, 22, 0],
]).map(([userId, userName, id, name, current, max, temp]) => ({
  userId, userName, userAvatar: null, role: CampaignRole.PLAYER, joinedAt: '2026-12-01T00:00:00.000Z',
  characters: [{ id, name, tokenImageUrl: null, gameSystem: 'FIFTH_EDITION', userId, hp: { current, max, temp } }],
}));
const client = (api as unknown as { client: { defaults: { adapter: (config: { url?: string; method?: string }) => Promise<unknown> } } }).client;
const baseAdapter = client.defaults.adapter;
client.defaults.adapter = (config) => {
  const url = (config.url ?? '').replace(/\?.*$/, '');
  const answer = (data: unknown) => Promise.resolve({ data, status: 200, statusText: '', headers: {}, config });
  if (CASE === 'error' && (url.endsWith('/sessions') && config.method === 'post' || url.endsWith('/end'))) return Promise.reject(Object.assign(new Error('failed'), { isAxiosError: true, response: { status: 500, data: {} } }));
  if (SKETCH && url.endsWith('/ai/session-summary')) return answer({ text: 'The party took the night ferry to the old chapel and found the salt mark on its door. Mayor Marsh pays for every sailor brought home.', left: 5, limit: 5 });
  if ((config.method ?? 'get') === 'get') {
    if (url === '/api/config') return answer({ uploadLimits: {}, maxUploadBytes: 10485760, smtp: { configured: false }, ai: { enabled: Q.has('ai') } });
    if (SKETCH && Q.has('ai') && url.endsWith('/ai/player-help')) return answer({ serverEnabled: true, allowed: true, limit: 5, used: 0, left: 5 });
    if (SKETCH && url.endsWith('/ai/drafts')) return answer({ drafts: CASE === 'empty' ? [] : sketchDrafts() });
    if (SKETCH && url.endsWith('/sessions')) return answer({ sessions: CASE === 'empty' ? [] : SKETCH_SESSIONS });
    // ?sketch=empty has no note at all, ?sketch=nosession none of the session kind.
    if (SKETCH && TAB !== 'handouts' && url.endsWith('/notes')) {
      const { notes, folders } = sketchNotes(!PLAYER);
      return answer(CASE === 'empty' ? { notes: [], folders: [] } : { notes: CASE === 'nosession' ? notes.filter((n) => n.kind !== 'session') : notes, folders });
    }
    const note = SKETCH && url.includes('/notes/') && sketchNote(!PLAYER, url.slice(url.lastIndexOf('/') + 1));
    if (note) return answer(note);
    const handouts = () => listed(PLAYER, (flag) => Q.has(flag));
    if (url.endsWith('/notes')) return answer({ notes: handouts().notes, folders: [] });
    if (url.endsWith('/gallery')) return answer({ pictures: handouts().pictures, folders: PLAYER ? undefined : ['Village', 'Chapel'] });
    if (url.endsWith('/documents')) return answer({ documents: handouts().documents });
    if (url.endsWith('/spells')) return answer({ spells: SCENE ? SCENE_SPELLS : [] });
    if (url === `/api/campaigns/${CAMPAIGN_ID}/characters`) return answer({ roster: [{ userId: 'dm', userName: 'Arlo', userAvatar: null, role: CampaignRole.GM, joinedAt: '2026-12-01T00:00:00.000Z', characters: [] }, ...ROSTER] });
  }
  return baseAdapter(config);
};

/** The rail's Scenes and Library entries, as CampaignPage mounts them (without the panels no entry opens first). */
function SampleLibrary() {
  const library = useTableChrome((s) => s.library ?? s.libraryLeaving);
  const close = useTableChrome((s) => s.libraryClose);
  return (
    <InPanelContext.Provider value>
      <PanelCloseContext.Provider value={close}>
        {!PLAYER && <MapManager isOpen={library === 'scenes'} onClose={closeLibrary} />}
        <PanelTabsContext.Provider value={{ title: 'Library', subtitle: wideTabSubtitle('library', !PLAYER), icon: LibraryBig, tabs: <LibraryTabs isGM={!PLAYER} /> }}>
          {!PLAYER && <TokenManager isOpen={library === 'tokens'} onClose={closeLibrary} />}
          <SpellLibrary isOpen={library === 'spells'} onClose={closeLibrary} />
        </PanelTabsContext.Provider>
      </PanelCloseContext.Provider>
    </InPanelContext.Provider>
  );
}

// ── The scene ──

const tk = (id: string, name: string, x: number, y: number, type: TokenType, disposition: TokenDisposition, extra: Partial<Token> = {}) =>
  token(id, name, type, disposition, { position: { x, y }, showHpBar: true, ...extra } as Partial<Token>);
const TABLE_TOKENS: Token[] = [
  tk('aria', 'Aria', 5, 6, TokenType.PLAYER, TokenDisposition.FRIENDLY, { characterId: 'char-aria', hp: { current: 27, max: 31, temp: 0 } } as Partial<Token>),
  tk('borin', 'Borin', 6, 8, TokenType.PLAYER, TokenDisposition.FRIENDLY, { characterId: 'char-borin', hp: { current: 38, max: 44, temp: 5 } } as Partial<Token>),
  tk('cael', 'Cael', 4, 8, TokenType.PLAYER, TokenDisposition.FRIENDLY, { characterId: 'char-cael', conditions: ['Prone'], hp: { current: 6, max: 22, temp: 0 } } as Partial<Token>),
  tk('ogre', 'Ogre', 11, 5, TokenType.NPC, TokenDisposition.HOSTILE, { size: { width: 2, height: 2 }, conditions: ['Poisoned'], hp: { current: 28, max: 59, temp: 0 } } as Partial<Token>),
  tk('goblin', 'Goblin', 10, 8, TokenType.NPC, TokenDisposition.HOSTILE, { hp: { current: 21, max: 21, temp: 0 } } as Partial<Token>),
  tk('merchant', 'Merchant', 3, 4, TokenType.NPC, TokenDisposition.NEUTRAL, { hp: { current: 9, max: 9, temp: 0 } } as Partial<Token>),
  tk('guide', 'Old Guide', 7, 4, TokenType.NPC, TokenDisposition.FRIENDLY, { hp: { current: 11, max: 11, temp: 0 } } as Partial<Token>),
  tk('crate', 'Supply crate', 8, 10, TokenType.OBJECT, TokenDisposition.NEUTRAL, { showHpBar: false }),
  tk('wisp', 'Wisp', 13, 9, TokenType.NPC, TokenDisposition.NEUTRAL, { layer: TokenLayer.SPIRIT, showHpBar: false }),
];
/** ?tab=sheet: the three figures are the three sheets. */
const TOKENS = SCENE ? SCENE.tokens : ENCOUNTER ? [
  ...TABLE_TOKENS.filter((t) => t.type === TokenType.PLAYER).map((t) => ({ ...t, conditions: [] })),
  ...encounterTokens(ENCOUNTER).filter(([id]) => !PLAYER || !keptFromPlayers(ENCOUNTER, id)).map(([id, name, x, y]) => tk(id, name, x, y, TokenType.NPC, TokenDisposition.HOSTILE, { showHpBar: false, visible: !keptFromPlayers(ENCOUNTER, id) })),
  ...(PLAYER && ENCOUNTER === 'several' ? [tk('owl', 'Owl', 3, 6, TokenType.NPC, TokenDisposition.FRIENDLY), tk('bear', 'Brown Bear', 5, 4, TokenType.NPC, TokenDisposition.FRIENDLY)] : []),
] : ART && !SHEET ? TABLE_TOKENS.map((t) => (t.id === 'ogre' ? { ...t, name: Q.get('name') ?? 'Bandit Captain', imageUrl: tokenArt(ART), position: { x: 8, y: 6 }, size: { width: 1, height: 1 }, conditions: [], hp: { current: 52, max: 65, temp: 0 }, showHpBar: true } as Token : t)) : !SHEET ? TABLE_TOKENS : TABLE_TOKENS.map((t, i) => {
  const its = SHEETS[i];
  if (!its) return t;
  const { hp } = its.data as unknown as { hp: { current: number; maximum: number; temporary: number } };
  // ?target: a square to the side, so that Maren's name plate does not lie on Aldric's temporary hit points.
  const position = Q.has('target') && its.name === 'Maren' ? { ...t.position, x: t.position.x + 1 } : t.position;
  return { ...t, position, name: its.name, characterId: its.id, ...(its.tokenImageUrl && { imageUrl: its.tokenImageUrl }), conditions: [], hp: { current: hp.current, max: hp.maximum, temp: hp.temporary } };
});

const area = (id: string, over: Partial<MapArea>): MapArea => ({
  id, authorId: null, audience: 'ALL', shape: 'sphere', anchorX: 0, anchorY: 0, angle: 0, sizeFt: 15, widthFt: null,
  exact: true, element: 'none', animated: false, label: null, spellId: null,
  followTokenId: null, remainingRounds: null, effect: 'none', damage: null, damageType: null, saveAbility: null, saveDc: null, blocksSight: false, blocksMovement: false, difficultTerrain: false,
  movementCost: null, damageWhen: 'enter', concentrationOf: null,
  kind: 'area', triggerFiresOn: null, triggerCreatureType: null, onceOnly: true, hiddenFromPlayers: false, triggerOn: 'enter', triggerDoorId: null, burstFt: null, storedSpellId: null, storedSpellName: null, storedSpellLevel: null, glyphSlotLevel: null,
  createdAt: '2026-12-14T00:00:00.000Z', ...over,
});
const AREAS: MapArea[] = SCENE ? SCENE.areas : SHEET || ENCOUNTER || Q.has('target') || ART ? [] : [
  area('fb', { spellId: 'fb', label: 'Fireball', element: 'fire', anchorX: 11 * CELL, anchorY: 6 * CELL, sizeFt: 20, damage: '8d6', damageType: 'fire', saveAbility: 'dex', saveDc: 15 }),
  area('cone', { label: 'Cone of Cold', element: 'cold', shape: 'cone', anchorX: 6.5 * CELL, anchorY: 5.5 * CELL, angle: 0.2, sizeFt: 30, damage: '8d8', damageType: 'cold', saveAbility: 'con' }),
];

const OFFER: ReactionOffer = {
  id: 'r2', kind: 'event', eventId: 'ev-1', reactorTokenId: 'aria', mapId: 'keep', reactorName: 'Aria', triggerTokenId: 'goblin', triggerName: 'Goblin',
  text: "Goblin's attack hits you.", mode: 'auto', expiresAt: null, options: [{ key: 'shield', name: 'Shield', slotLevels: [1, 2] }],
} as ReactionOffer;

const OGRE_BLOCK = {
  ac: 11, hpMax: 59, speed: '40 ft.', abilities: { str: 19, dex: 8, con: 16, int: 5, wis: 7, cha: 7 }, challengeRating: '2',
  senses: 'darkvision 60 ft., passive Perception 8', languages: 'Common, Giant',
  actions: [
    { name: 'Greatclub', description: 'Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 13 (2d8 + 4) bludgeoning damage.' },
    { name: 'Javelin', description: 'Melee or Ranged Weapon Attack: +6 to hit, reach 5 ft. or range 30/120 ft., one target. Hit: 11 (2d6 + 4) piercing damage.' },
  ],
};
/** The second question of ?crowd=1, the newer one: it has a countdown. */
const SECOND: () => ReactionOffer = () => ({
  id: 'r3', kind: 'opportunityAttack', reactorTokenId: 'borin', mapId: 'keep', reactorName: 'Borin', triggerTokenId: 'goblin', triggerName: 'Goblin',
  text: '', mode: 'auto', expiresAt: Date.now() + 24_000, options: [],
} as unknown as ReactionOffer);

// ?video=1: a player that does nothing stands in for YouTube's, which loadYouTubeApi takes as loaded.
if (Q.has('video')) window.YT = { Player: class { destroy() {} } } as never;

// ?scene=night, for the README's film (scripts/readme-pictures.mjs): puts the torch bearer on a square counted from the
// top left, and opens the inn's door.
if (SCENE) Object.assign(window, {
  readmeWalk: (column: number, row: number) => useGameStore.getState().applyTokenMove(TURN, { x: column, y: ROWS - row - 1 }),
  readmeDoor: () => fire('wall:updated', { mapId: 'keep', segment: { ...INN_DOOR, type: 'door-open' } }),
});

const seed = () => {
  // ?weather=rain: what falls on the map; ?mood=m3: the mood in force.
  useWeatherStore.setState({ scene: { mapId: 'keep', weather: { kind: (Q.get('weather') ?? 'none') as WeatherKind | 'none', wind: 0.5, direction: 135, density: 0.5 }, sheltered: SCENE && !TRAVEL && Q.get('sheltered') !== '0' ? INN_SHELTERED : [] } });
  if (Q.get('mood')) useAtmosphereStore.getState().setNowPlaying({ version: 1, assetId: null, source: null, pausedAt: null, mood: { id: Q.get('mood'), hue: SAMPLE_MOODS.find((m) => m.id === Q.get('mood'))?.hue } } as never, Date.now());
  if (Q.has('video')) useAtmosphereStore.getState().setNowPlaying({ version: 1, assetId: null, videoId: 'sample', title: 'Tavern night', source: 'youtube', startedAt: Date.now(), pausedAt: null } as never, Date.now());
  // ?track=name plays a track, for the top bar's widest look.
  if (Q.get('track')) useAtmosphereStore.getState().setNowPlaying({ version: 1, assetId: 'song', title: Q.get('track'), source: 'track', startedAt: Date.now(), pausedAt: null } as never, Date.now());
  useGameStore.getState().setTokens(CROWD || Q.has('block') ? TOKENS.map((t) => (t.id === 'ogre' ? { ...t, statBlock: ART ? CAPTAIN_BLOCK : OGRE_BLOCK } as Token : t)) : TOKENS, 'keep');
  if (TRAVEL) return;
  useGameStore.setState({
    selectedTokenId: ENCOUNTER ? null : TURN, selectedTokenIds: ENCOUNTER ? [] : [TURN],
    combat: {
      active: !ENCOUNTER, round: ENCOUNTER ? 0 : 2, currentTokenId: ENCOUNTER ? null : TURN,
      combatants: ENCOUNTER ? [] : TOKENS.filter((t) => t.hp).map((t, i) => ({
        tokenId: t.id, mapId: 'keep', name: t.name, imageUrl: '', initiative: 20 - i, hp: t.hp, type: t.type === TokenType.PLAYER ? 'player' : 'npc', disposition: t.disposition, characterId: t.characterId,
        economy: SHEET ? { action: false, bonus: false, reaction: false, movementFt: 0, budgetFt: 30 } : { action: false, bonus: true, reaction: false, movementFt: 10, budgetFt: 30 },
      })),
    },
    // In a scene the cast has one effect: Bless, which Corvin concentrates on.
    ...(SHEET && { effects: [...new Map(EFFECTS.filter((e) => !SCENE || e.id === 'Bless').map((e) => [e.id, SCENE ? { ...e, targetCharacterId: SHEET_OF, concentration: true, sourceCharacterId: SHEET_OF } : e])).values()] }),
  } as never);
  useCombatEvents.setState({ events: TAB === 'log' && !Q.has('quiet') ? sampleEvents('gm') : {}, offers: ENCOUNTER || Q.get('reaction') === '0' ? {} : { [OFFER.id]: OFFER } } as never);
};

/** ?target=: what the sheet hands over when an action is pressed, answered as sent. */
const TARGET_NEEDS: Record<string, [name: string, need: TargetNeed, near: number | null, side?: 'ally' | 'foe']> = {
  one: ['Glaive', { kind: 'one' }, 10],
  ally: ['Battle Call', { kind: 'one' }, 60, 'ally'],
  foe: ['Daunting Gaze', { kind: 'one' }, 30, 'foe'],
  several: ['Bless', { kind: 'several', max: 3 }, 30],
  rays: ['Scorching Ray', { kind: 'rays', count: 3 }, 120],
  area: ['Fireball', { kind: 'area', area: { shape: 'sphere', sizeFt: 10 } }, null],
};
const chooseSample = () => {
  const [name, need, near, side] = TARGET_NEEDS[Q.get('target') ?? ''] ?? [];
  if (!name || !need) return;
  chooseTargets({ mapId: 'keep', actorTokenId: 'aria', secret: false, source: { key: name, name, symbol: <SymbolGlyph src={side ? classPicture({ name: 'Paladin' })! : need.kind === 'one' ? itemSymbol('weapon', { name }).src : spellSymbol({ name }).src!} />, sheet: SHEET ? 'Aldric' : undefined }, need, mode: need.kind === 'one' && !side ? 'normal' : undefined, side, reachFt: near ? { near } : null, self: need.kind === 'several', send: async () => ({ ok: true, eventIds: [] }), without: side === 'ally' ? null : noop });
  for (const id of Q.get('marks')?.split(',') ?? []) pressTarget(id);
};

function Inner() {
  const { showToast } = useToast();
  const table = useCampaign();
  const { campaign } = table;
  const bus = useContext(WebSocketContext);
  const layout = useTableLayout();
  const { date, table: tableScene, prepared } = useJourney();
  // The fog opens along the trail.
  useEffect(() => (TRAVEL ? useJourney.subscribe(() => rawSocket.emit('fog:request_state')) : undefined), []);
  const [ready, setReady] = useState(false);
  const shownScene = useMemo(() => sceneOf(prepared ?? tableScene), [prepared, tableScene]);
  const scene = useMemo(() => sceneOf(tableScene), [tableScene]);
  useEffect(() => {
    seed();
    sampleBefore(Q);
    if (TRAVEL) startOnScene();
    if (SKETCH && campaign) campaign.vibeSettings = sketchVibe(CASE) as typeof campaign.vibeSettings;
    const pressed = Q.get('press') ? pressThrough(Q.get('press')!.split(',')) : noop;
    // Handouts names who sees what: the sketch's people, set before the panels mount.
    if (TAB === 'handouts' && campaign) campaign.memberships = [['dm', 'Arlo'], ...PEOPLE].map(([userId, displayName]) => ({ userId, campaignId: CAMPAIGN_ID, role: userId === 'dm' ? CampaignRole.GM : CampaignRole.PLAYER, characterIds: [], user: { id: userId, displayName } })) as unknown as typeof campaign.memberships;
    setReady(true);
    if (CROWD && campaign) campaign.automation = { ...campaign.automation, reactionTimeout: '30s' };
    // The stat block opens once the map has said how many it has room for, the second prompt after the first.
    if (Q.has('offer')) showToast('New here? The tour shows you around.', 'info', 0, { label: 'Take the tour', onClick: noop });
    const crowd = CROWD ? window.setTimeout(() => {
      useStatBlockCards.getState().open('ogre');
      // ?toast=0 leaves the permanent message out.
      if (Q.get('toast') !== '0') showToast('Someone is already standing there.', 'warning', 0);
      useCombatEvents.setState((s) => ({ offers: { ...s.offers, r3: SECOND() } }));
    }, 1200) : 0;
    // The sample rolls (as the server sends them) and the areas, once the panels listen.
    const id = TRAVEL ? 0 : window.setTimeout(() => {
      // With ?dice they would all be thrown: the log's history has them.
      if (!Q.has('dice')) for (const roll of sampleRolls('gm')) fire('onDiceRolled', roll);
      fire('onAreasState', { mapId: 'keep', areas: AREAS });
      // Selecting an own token brings its sheet forward: another player's stays only without that.
      if (SHEET !== 'reader' && !ENCOUNTER) useGameStore.getState().selectToken(TURN);
      if (SHEET === 'reader' || SHEET === 'spectator') openSheet({ characterId: PLAYER ? 'Maren' : SHEET_OF });
    }, 600);
    // The tab on the left: Party is the saved choice, any other is pressed once the tabs have drawn.
    const press = TAB === 'party' ? 0 : window.setTimeout(() => {
      const named = [...document.querySelectorAll<HTMLElement>('button')].filter((b) => b.getAttribute('aria-label')?.toLowerCase().startsWith(TAB) || b.textContent?.trim().toLowerCase() === TAB);
      // A tab of the bar before any other button of that name (a menu row, hidden).
      const tab = SHEET
        // The table's own entry carries the ring's letter; the open sheet has a tab "Sheet" too.
        ? [...document.querySelectorAll<HTMLElement>('[role="tab"]')].filter((b) => b.textContent?.endsWith('Sheet')).sort((a, b) => b.textContent!.length - a.textContent!.length)[0]
        : named.find((b) => b.hasAttribute('aria-selected')) ?? named[0];
      // Pressing the tab already on show would fold the panel away (the Log is the tab a new visit opens).
      if (tab?.getAttribute('aria-selected') !== 'true') tab?.click();
    }, 300);
    const rail = RAIL === 'none' ? 0 : window.setTimeout(() => {
      const names: Record<string, string> = { effects: 'Active effects', gm: 'DM tools' };
      [...document.querySelectorAll<HTMLElement>('button')].find((b) => b.getAttribute('aria-label') === names[RAIL])?.click();
    }, 900);
    // The selected token keeps its ring; its details card would cover the map.
    const choose = window.setTimeout(chooseSample, 1800);
    const close = window.setTimeout(() => document.querySelector<HTMLElement>('button[aria-label="Close details"]')?.click(), 1500);
    return () => { pressed(); window.clearTimeout(crowd); window.clearTimeout(id); window.clearTimeout(press); window.clearTimeout(rail); window.clearTimeout(close); window.clearTimeout(choose); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the sample table is set up once
  }, []);
  const parts: TableParts = useMemo(() => ({
    map: (
      <div className="flex h-full w-full flex-col">
        <PreparingBanner />
        <div className="min-h-0 flex-1"><MapCanvas onEditToken={noop} onShowShortcuts={noop} /></div>
      </div>
    ),
    session: <SessionPanels />,
    party: <div className="space-y-4"><CampaignRoster /><TokenRoster onEditToken={noop} /></div>,
    library: <SampleLibrary />,
    ...(SHEET && { sheet: <SheetHost /> }),
  }), []);
  if (!campaign || !ready) return null;
  const page = (
    <div ref={atTable} data-table-page="" className="flex h-dvh min-h-0 flex-col bg-canvas">
      <SpellAreaCampaign.Provider value={CAMPAIGN_ID}>
        <TableHosts parts={parts}>
          {/* ?offline=1 shows the top bar without its connection. */}
          <WebSocketContext.Provider value={(Q.has('offline') ? { ...bus, status: 'disconnected', connected: false, reconnect: noop } : bus) as never}>
          <DesktopTable layout={layout} campaign={{ ...campaign, name: Q.get('name') ?? campaign.name, currentVibe: (Q.get('vibe') as typeof campaign.currentVibe) ?? campaign.currentVibe }} isOwner={!PLAYER} onOpenTool={noop} onOpenShortcuts={noop} onLeft={noop} />
          </WebSocketContext.Provider>
        </TableHosts>
      </SpellAreaCampaign.Provider>
      {Q.get('npc') && <NpcQuickEditor token={useGameStore.getState().tokens[Q.get('npc')!]} campaignId={CAMPAIGN_ID} mapId="keep" onClose={noop} onTokenUpdate={noop} />}
      <TableNoticeHost />
      {Q.has('conc') && <WebSocketContext.Provider value={bus as never}><TableCharacterNotices userId="p1" mine={new Set(['char-aria'])} isGm={false} /></WebSocketContext.Provider>}
      <TableTurnPrompts userId={PLAYER ? 'p1' : 'dm'} isGm={!PLAYER} automation={campaign.automation} />
      {ENCOUNTER && <EncounterSample state={ENCOUNTER} player={PLAYER} strip={Q.has('strip')} />}
      {Q.has('dice') && <WebSocketContext.Provider value={bus as never}><DiceOverlay /></WebSocketContext.Provider>}
      {Q.has('video') && <WebSocketContext.Provider value={bus as never}><AtmosphereYouTube fromGM={false} /></WebSocketContext.Provider>}
    </div>
  );
  return TRAVEL ? (
    <CampaignContext.Provider value={{
      ...table, ...sceneSwitch, campaign: { ...campaign, calendar: date, maps: campaignScenes, currentMapId: tableScene ?? 'keep' },
      currentMap: scene ?? table.currentMap, viewedMap: shownScene ?? table.currentMap, isPreparing: prepared !== null,
    }}>{page}</CampaignContext.Provider>
  ) : SHEET ? (
    <CampaignContext.Provider value={{ ...table, campaign: { ...campaign, characters: (SHEET === 'empty' ? [] : SHEETS) as typeof campaign.characters }, ...(SHEET === 'spectator' && { userRole: CampaignRole.SPECTATOR }) }}>{page}</CampaignContext.Provider>
  ) : page;
}

const LAYOUTS: TableLayout[] = ['wide', 'tablet', 'phone', 'phone-landscape'];
const pageLayout = (): TableLayout => {
  const is = (query: string) => window.matchMedia(query).matches;
  return !is(COMPACT_LAYOUT_QUERY) ? 'wide' : is(SIDEWAYS_QUERY) ? 'phone-landscape' : is(PHONE_QUERY) ? 'phone' : 'tablet';
};

const onResize = (changed: () => void) => {
  window.addEventListener('resize', changed);
  return () => window.removeEventListener('resize', changed);
};

export default function ThemesTable() {
  // A turned iPad changes the arrangement, as at the table.
  const picked = useSyncExternalStore(onResize, pageLayout);
  const layout = LAYOUTS.find((l) => l === Q.get('layout')) ?? picked;
  const { travel } = useJourney();
  return (
    <Table tokens={Q.get('spirit') ? [...TOKENS, { ...TOKENS[0], id: 'ghost', layer: TokenLayer.SPIRIT }] : TOKENS} {...(SESSION && { activeSession: SESSION, status: Q.get('session') === 'paused' ? CampaignStatus.PAUSED : CampaignStatus.ACTIVE })} mapOverrides={{ id: 'keep', width: 16, height: 12, name: 'Lantern Road', imageUrl: GROUND === 'meadow' ? meadowUrl : dungeonUrl, fogEnabled: true, explorationEnabled: false, lightingEnabled: false, ...SCENE?.map, ...(TRAVEL && travelMap(travel)), ...(Q.has('conditions') && { sceneConditions: Q.get('conditions')!.split(', ').map((label) => ({ id: label, label, effects: [] })) }) }} socket={SOCKET}>
      <LayoutProvider compact={layout !== 'wide'} layout={layout}>
        <Inner />
      </LayoutProvider>
    </Table>
  );
}

export { CampaignRole };
