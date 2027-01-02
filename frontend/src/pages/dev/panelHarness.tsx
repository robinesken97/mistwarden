// Added for Mistwarden on 2026-12-15.
// ============================================
// The table around the panels of /dev/scenes and /dev/combat: dev only
// (App.tsx loads those pages in dev builds only, so nothing here reaches a
// production build). It gives the real components what the campaign page
// gives them: the campaign, the layout, a socket that is never connected,
// and a server that answers from sample data (one axios adapter, so every
// request the components make is answered and none leaves the page).
// Names are SRD 5.1 or invented.
//
// Query: ?state=empty|filled|long|error (default filled), ?player (a player
// instead of the GM), ?c=<component> (one component alone), ?open=<dialog>;
// for the initiative panel's windows ?rate=step|below|refused (default: no encounter budget stored) and ?refuse (the server refuses each request).
// ============================================

import { useEffect, useState, type ReactNode } from 'react';
import type { AxiosAdapter, AxiosInstance, AxiosResponse } from 'axios';
import { CampaignRole, CampaignStatus, TokenDisposition, TokenLayer, TokenType, type Campaign, type CampaignMap, type Token } from '@/types';
import { api } from '@/services/api';
import { TURN_CARDS_OPEN } from '@/services/socket';
import { AuthContext } from '@/contexts/AuthContext';
import { CampaignContext } from '@/contexts/CampaignContext';
import { WebSocketContext } from '@/contexts/WebSocketContext';
import { LayoutProvider } from '@/contexts/LayoutContext';
import { COMPACT_LAYOUT_QUERY } from '@/constants/layout';
import { cn } from '@/utils/cn';

const query = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
export type DevState = 'empty' | 'filled' | 'long' | 'error';
export const STATE: DevState = (['empty', 'long', 'error'] as const).find((s) => s === query.get('state')) ?? 'filled';
export const PLAYER = query.has('player');
export const ONLY = query.get('c');
export const OPEN = query.get('open');
export const CAMPAIGN_ID = 'dev';
export const noop = () => {};

// ── Sample data ──────────────────────────────────────────

export const token = (id: string, name: string, type: TokenType, disposition: TokenDisposition, extra: Partial<Token> = {}): Token => ({
  id, name, imageUrl: '', position: { x: 3, y: 4 }, size: { width: 1, height: 1 }, layer: TokenLayer.TOKEN, visible: true,
  type, disposition, conditions: [], rotation: 0, controlledBy: null, characterId: null, ...extra,
}) as unknown as Token;

const NAMES = ['Wolf', 'Giant Spider', 'Skeleton', 'Zombie', 'Ghoul', 'Dire Wolf', 'Owlbear', 'Gnoll', 'Harpy', 'Wight', 'Ogre', 'Troll'];
/** 60 tokens whose names wrap in a 360 px column. */
const longTokens = (): Token[] => Array.from({ length: 60 }, (_, i) => token(
  `long-${i}`, i % 7 === 0 ? `Cultist Archer of the Frozen Lantern Order ${i}` : `${NAMES[i % NAMES.length]} ${Math.floor(i / NAMES.length) + 1}`,
  i < 4 ? TokenType.PLAYER : i % 11 === 0 ? TokenType.OBJECT : TokenType.NPC, i < 4 ? TokenDisposition.FRIENDLY : TokenDisposition.HOSTILE,
  { hp: { current: 30 - (i % 30), max: 30, temp: 0 }, visible: i % 5 !== 0 } as Partial<Token>,
));
const filledTokens = (): Token[] => [
  token('aria', 'Aria', TokenType.PLAYER, TokenDisposition.FRIENDLY, { characterId: 'char-aria', hp: { current: 27, max: 31, temp: 0 } } as Partial<Token>),
  token('borin', 'Borin', TokenType.PLAYER, TokenDisposition.FRIENDLY, { characterId: 'char-borin', hp: { current: 38, max: 38, temp: 0 } } as Partial<Token>),
  token('cael', 'Cael', TokenType.PLAYER, TokenDisposition.FRIENDLY, { characterId: 'char-cael', conditions: ['Unconscious', 'Prone'], hp: { current: 0, max: 22, temp: 0 } } as Partial<Token>),
  token('ogre', 'Ogre', TokenType.NPC, TokenDisposition.HOSTILE, { conditions: ['Poisoned'], hp: { current: 28, max: 59, temp: 0 } } as Partial<Token>),
  token('goblin', 'Hobgoblin', TokenType.NPC, TokenDisposition.HOSTILE, { hp: { current: 21, max: 21, temp: 0 } } as Partial<Token>),
  token('goblin2', 'Goblin', TokenType.NPC, TokenDisposition.HOSTILE, { visible: false, hp: { current: 7, max: 7, temp: 0 } } as Partial<Token>),
  token('crate', 'Supply crate', TokenType.OBJECT, TokenDisposition.NEUTRAL),
];
export const TOKENS: Token[] = STATE === 'empty' ? [] : STATE === 'long' ? longTokens() : filledTokens();

const map = (id: string, name: string, extra: Partial<CampaignMap> = {}): CampaignMap => ({
  id, campaignId: CAMPAIGN_ID, name, imageUrl: '', baseLayerUrl: '', spiritLayerUrl: null, width: 24, height: 18, gridSize: 70, feetPerSquare: 5, diagonalRule: 'flat',
  drawnBackground: null, tokens: [], annotations: [], createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', ...extra,
}) as CampaignMap;

const filledMaps = (): CampaignMap[] => [
  map('keep', 'Lantern Road', { pinnedAt: '2026-12-02T00:00:00.000Z' }),
  map('cellar', 'Cellar', { pinnedAt: '2026-12-03T00:00:00.000Z', width: 16, height: 12, gridSize: 50 }),
  map('road', 'Old road', { folder: 'Act I' }),
  map('ambush', 'Ambush at the ford', { folder: 'Act I', width: 30, height: 20 }),
  map('crypt', 'Crypt', { folder: 'Act I/Arc C', width: 18, height: 18 }),
  map('lair', 'Lair', { folder: 'Act II' }),
  map('tavern', 'Tavern', {}),
  map('t-inn', 'Roadside inn', { isTemplate: true, width: 20, height: 14 }),
  map('t-cave', 'Cave network', { isTemplate: true, width: 40, height: 30 }),
];
const longMaps = (): CampaignMap[] => [
  ...filledMaps(),
  ...Array.from({ length: 60 }, (_, i) => map(`m-${i}`, i % 6 === 0 ? `The abandoned watchtower above the three rivers, lower level ${i}` : `Scene ${i}`, { folder: i % 3 === 0 ? 'Act I' : i % 3 === 1 ? 'Act II' : null, pinnedAt: i < 4 ? `2026-12-0${i + 4}T00:00:00.000Z` : null })),
];
/** ?sketch: the content of the Scenes sketch (skizzen/bibliothek, state sc), for vergleich.mjs. Pictures are stand-ins. */
export const sketch = query.has('sketch');
const shade = (a: string, b: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="1400" height="980"><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient><rect width="1400" height="980" fill="url(#g)"/></svg>`)}`;
const sketchMap = (id: string, name: string, width: number, height: number, extra: Partial<CampaignMap> = {}) => map(id, name, { width, height, baseLayerUrl: shade('#4a5a3c', '#1f3137'), ...extra });
const sketchMaps = (): CampaignMap[] => [
  sketchMap('quay', 'North Quay at dusk', 30, 20),
  sketchMap('tower', 'Lighthouse, lower floor', 18, 18, { folder: 'Act I', pinnedAt: '2026-12-02T00:00:00.000Z' }),
  sketchMap('inn', 'The Salt Cellar inn', 16, 12, { pinnedAt: '2026-12-03T00:00:00.000Z' }),
  sketchMap('crypt', 'Flooded crypt', 24, 24, { folder: 'Act I' }),
  sketchMap('road', 'Coast road ambush', 40, 30, { folder: 'Act I' }),
  sketchMap('a', 'Harbour office', 20, 20), sketchMap('b', 'Old well', 20, 20),
  map('t1', 'Roadside inn', { isTemplate: true }), map('t2', 'Cave network', { isTemplate: true }),
];
const CONDITIONS: CampaignMap['sceneConditions'] = [
  { id: 'rain', label: 'Heavy rain', shown: true, effects: ['sightPerceptionDisadvantage', 'hearingPerceptionDisadvantage'] },
  { id: 'cold', label: 'Cold of the deep', shown: false, effects: [], save: { ability: 'con', dc: 10, everyMinutes: 60 } },
];
/** ?many=334: that many more scenes, for measuring (scripts/measure-library.mjs). */
const manyMaps = (count: number) => Array.from({ length: count }, (_, i) => map(`many-${i}`, `Scene ${i}`, { folder: i % 3 === 0 ? 'Act I' : i % 3 === 1 ? 'Act II' : null }));
const MAPS = query.has('many') ? [...filledMaps(), ...manyMaps(Number(query.get('many')))] : sketch ? sketchMaps() : STATE === 'empty' ? [] : STATE === 'long' ? longMaps() : filledMaps();
export const FOLDERS = sketch ? ['Act I'] : STATE === 'empty' ? [] : ['Act I', 'Act I/Arc C', 'Act II'];
export const ACTIVE_MAP = MAPS.find((m) => !m.isTemplate) ?? null;

const member = (userId: string, displayName: string, role: CampaignRole, characterIds: string[] = []) => ({
  id: `m-${userId}`, userId, campaignId: CAMPAIGN_ID, role, characterIds, joinedAt: '2026-12-01T00:00:00.000Z', user: { id: userId, displayName },
});
const CHARACTERS = [{ id: 'char-aria', name: 'Aria', userId: 'p1' }, { id: 'char-borin', name: 'Borin', userId: 'p2' }, { id: 'char-cael', name: 'Cael', userId: 'p3' }, { id: 'char-smith', name: 'Smith', userId: 'p3' }];
const RATE = query.get('rate');
const REFUSE = query.has('refuse');
const campaignOf = (status: CampaignStatus): Campaign => ({
  id: CAMPAIGN_ID, name: 'The Lantern Road', description: 'A practice campaign for the panels. The party holds a ruined keep against whatever the road sends.',
  ownerId: 'dm', gameSystem: 'FIFTH_EDITION', status, currentMapId: ACTIVE_MAP?.id ?? null, edition: '2014', requireLevelUpApproval: true, inspirationAsPoints: false,
  createdAt: '2026-11-20T00:00:00.000Z', rules: {}, automation: {},
  ...(ONLY === 'initiative' && { advancement: 'xp', characters: CHARACTERS.slice(0, 3).map((c) => ({ ...c, gameSystem: 'FIFTH_EDITION' })) }),
  memberships: [member('dm', 'Arlo', CampaignRole.GM), member('p1', 'Ilse', CampaignRole.PLAYER, ['char-aria']), member('p2', 'Tomas', CampaignRole.PLAYER, ['char-borin']), member('p3', 'Mara', CampaignRole.PLAYER, ['char-cael'])],
  currentVibe: new URLSearchParams(window.location.search).get('vibe') ?? 'Dusk', vibeSettings: { enabled: true, periods: ['Dawn', 'Day', 'Dusk', 'Night'].map((name) => ({ name, hue: '#000000', filter: 'none', audio: null })) },
}) as unknown as Campaign;

/** Sessions: ended ones with a recap, a long recap, one without notes. */
export const SESSIONS = STATE === 'empty' ? [] : Array.from({ length: STATE === 'long' ? 60 : 3 }, (_, i) => ({
  id: `s-${i}`, sessionNumber: (STATE === 'long' ? 60 : 3) - i, startedAt: `2026-11-${String(28 - (i % 27)).padStart(2, '0')}T18:00:00.000Z`, endedAt: i === 2 ? null : `2026-11-${String(28 - (i % 27)).padStart(2, '0')}T21:30:00.000Z`,
  notes: i === 1 ? null : i === 0 ? 'The party crossed the ford, met a gnoll scout and learned of the lantern order. Borin was nearly lost to a snare; Aria set fire to the bridge behind them, which the table agreed was both clever and a mistake.' : `Notes of session ${i}.`,
}));

// ── The server: every request answered from the sample data ──

const unhandled: string[] = [];
(window as unknown as { __devUnhandled: string[] }).__devUnhandled = unhandled;
const client = (api as unknown as { client: AxiosInstance }).client;
const adapter: AxiosAdapter = (config) => {
  const url = (config.url ?? '').replace(/\?.*$/, '');
  const answer = (data: unknown, status = 200) => Promise.resolve({ data, status, statusText: '', headers: {}, config } as AxiosResponse);
  const fail = (status: number, message: string) => Promise.reject(Object.assign(new Error(message), { isAxiosError: true, config, response: { status, data: { error: message, message }, headers: {}, config, statusText: '' } }));
  const method = config.method ?? 'get';
  // /dev/themes-table: the theme in the query is the instance's, so ThemeProvider's own fetch paints it again, not Mistwarden.
  if (url === '/api/auth/appearance') return answer({ themeId: query.get('theme') ?? 'mistwarden', fontId: query.get('font') ?? 'mistwarden', customThemeColors: null, customLogoUrl: null, customMascotUrl: null, customFaviconUrl: null, instanceName: 'Mistwarden' });
  if (url === `/api/campaigns/${CAMPAIGN_ID}/maps` && method === 'get') return STATE === 'error' ? fail(500, 'Failed to load scenes.') : answer({ maps: MAPS, folders: FOLDERS });
  // The scene Edit scene opens has two conditions (?sketch has none: the sketch draws none).
  if (/\/maps\/[^/]+$/.test(url) && method === 'get') return answer({ map: { ...(MAPS.find((m) => url.endsWith(`/${m.id}`)) ?? MAPS[0]), ...(!sketch && { sceneConditions: CONDITIONS }) } });
  if (url === `/api/campaigns/${CAMPAIGN_ID}/sessions` && method === 'get') return STATE === 'error' ? fail(500, 'Could not load past sessions.') : answer({ sessions: SESSIONS });
  if (url.endsWith('/characters/overview') && method === 'get') return STATE === 'error' ? fail(500, 'Could not load the party overview') : answer({ characters: OVERVIEW() });
  if (url.startsWith('/api/assets') && method === 'get') return answer({ assets: [], total: 0, page: 1, pageSize: 20, hasMore: false });
  if (method === 'post' && url.endsWith('/encounter/rate')) return RATE === null ? answer('', 204) : RATE === 'refused' ? fail(400, 'No character of the party has a level to rate by.') : answer({
    adjustedXp: RATE === 'below' ? 40 : 1350, thresholds: [{ name: 'Calm', xp: 300 }, { name: 'Tense', xp: 600 }, { name: 'Rough', xp: 1100 }, { name: 'Grim', xp: 1700 }], step: RATE === 'below' ? null : { index: 2, name: 'Rough' }, creatures: [{ name: 'Ogre' }], withoutXp: RATE === 'step' ? [{ name: 'Goblin' }] : [],
  });
  if (method === 'post' && url.endsWith('/xp/preview')) {
    const asked = JSON.parse(config.data as string) as { tokenIds: string[]; characterIds: string[] };
    const creatures = asked.tokenIds.map((tokenId) => ({ tokenId, name: TOKENS.find((t) => t.id === tokenId)?.name ?? tokenId, points: ({ ogre: 450, goblin: 200, goblin2: null } as Record<string, number | null>)[tokenId] ?? null }));
    const sum = creatures.reduce((n, c) => n + (c.points ?? 0), 0);
    const taking = asked.characterIds.filter((id) => id !== 'char-smith');
    return answer({ creatures, unknownTokenIds: [], sum, unknown: 0, share: taking.length ? { each: Math.floor(sum / taking.length), rest: sum % taking.length, characterIds: taking } : null, skipped: asked.characterIds.includes('char-smith') ? [{ characterId: 'char-smith', name: 'Smith', reason: 'An NPC sheet' }] : [] });
  }
  if (method === 'post' && url.endsWith('/xp/award')) return REFUSE ? fail(409, 'That requestId was already used for another award.') : answer({ each: 216, rest: 2, awarded: [{ characterId: 'char-aria', name: 'Aria', experiencePoints: 6600, reachesLevel: 5 }], skipped: [] });
  if (url === `/api/campaigns/${CAMPAIGN_ID}/characters` && method === 'get') return answer({ roster: CHARACTERS.map((c) => ({ userId: c.userId, userName: c.name, userAvatar: null, role: 'PLAYER', joinedAt: '', characters: [{ ...c, tokenImageUrl: null, gameSystem: 'FIFTH_EDITION', hp: null }] })) });
  if (method !== 'get') return answer({ message: 'ok' });
  unhandled.push(`${method} ${config.url}`);
  return answer({});
};
client.defaults.adapter = adapter;

// ── Characters for the party overview (invented, 5E sheet shape) ──

const score = (n: number) => ({ score: n, modifier: Math.floor((n - 10) / 2) });
const character = (id: string, name: string, userId: string, owner: string, klass: string, level: number, hp: number, maxHp: number, extra: Record<string, unknown> = {}) => ({
  id, name, userId, gameSystem: 'FIFTH_EDITION', campaignId: CAMPAIGN_ID, updatedAt: '1', levelUpApproved: false,
  owner: { id: userId, displayName: owner, avatarUrl: null, role: CampaignRole.PLAYER },
  data: {
    characterName: name, class: klass, level, race: 'Human', proficiencyBonus: 2 + Math.floor((level - 1) / 4), acMode: 'computed', speed: 30,
    hp: { maximum: maxHp, current: hp, temporary: 0 },
    stats: { strength: score(14), dexterity: score(14), constitution: score(14), intelligence: score(10), wisdom: score(12), charisma: score(10) },
    skills: { perception: { proficient: true, bonus: 3 } }, armorClass: 15,
    hitDice: [{ die: klass === 'Wizard' ? 'd6' : 'd8', total: `${level}d8`, remaining: Math.max(0, level - 1) }],
    ...extra,
  },
});
const OVERVIEW = () => STATE === 'empty' ? [] : [
  character('char-aria', 'Aria', 'p1', 'Ilse', 'Wizard', 5, 27, 31, { spellcasting: { slots: { '1': { total: 4, expended: 1 }, '2': { total: 3, expended: 3 }, '3': { total: 2, expended: 0 } } }, inspiration: true }),
  // Exhaustion and temporary hit points, and a level-up already approved.
  { ...character('char-borin', 'Borin', 'p2', 'Tomas', 'Fighter', 5, 38, 44, { exhaustionLevel: 2, hp: { maximum: 44, current: 38, temporary: 5 } }), levelUpApproved: true },
  character('char-cael', 'Cael Ashwick-Thornbury of the Seven Lanterns', 'p3', 'Mara', 'Cleric', 4, 0, 22, { conditions: ['Unconscious', 'Prone', 'Poisoned'] }),
  // ?worst: three-digit hit points with temporary ones, two kinds of hit die, and unknown hit points (round 14c).
  ...(query.has('worst') ? [
    character('char-w1', 'Hrothgar', 'p4', 'Jonas', 'Barbarian', 17, 138, 144, { hp: { maximum: 144, current: 138, temporary: 12 } }),
    character('char-w2', 'Mixed dice', 'p5', 'Lena', 'Fighter', 8, 30, 70, { hitDice: [{ die: 'd10', total: '5d10', remaining: 4 }, { die: 'd6', total: '3d6', remaining: 3 }] }),
    character('char-w3', 'Unknown', 'p6', 'Kai', 'Rogue', 3, 0, 0, { hp: {} }),
  ] : []),
  // ?temp3: three-digit temporary hit points (round 14c-2).
  ...(query.has('temp3') ? [character('char-t1', 'Titan', 'p7', 'Ben', 'Barbarian', 20, 280, 300, { hp: { maximum: 300, current: 280, temporary: 120 } })] : []),
  // ?hpmax: the widest hit points (999 / 999 and 99 temporary), one with none, one with a few (temporary-hit-points round).
  ...(query.has('hpmax') ? [
    character('char-m1', 'Widest', 'p8', 'Ben', 'Barbarian', 20, 999, 999, { hp: { maximum: 999, current: 999, temporary: 99 } }),
    character('char-m2', 'Plain', 'p9', 'Ben', 'Fighter', 5, 38, 44),
    character('char-m3', 'Few', 'p10', 'Ben', 'Fighter', 5, 38, 44, { hp: { maximum: 44, current: 38, temporary: 5 } }),
  ] : []),
  ...(STATE === 'long' ? Array.from({ length: 12 }, (_, i) => character(`char-x${i}`, `Wanderer ${i + 1}`, 'p1', 'Ilse', 'Rogue', 3, 20, 20)) : []),
];

// ── The table ────────────────────────────────────────────

const refused = { ok: false, error: 'No answer from the server.' };
/** What the server answers the initiative panel's windows. */
const ASKED: Record<string, object> = {
  suggestSurprise: { ok: true, surprised: ['ogre'], unknown: ['goblin'], byHearingOnly: ['aria'], reasons: ['Heavy rain'] },
  compareStealth: STATE === 'empty' ? { ok: true, hidden: [] } : {
    ok: true, hints: ['Storm: disadvantage on Perception by hearing, not counted here'],
    hidden: [
      { tokenId: 'aria', name: 'Aria', total: 17, opponents: [{ tokenId: 'ogre', name: 'Ogre', passive: 8, mode: 'disadvantage', reasons: ['Heavy rain'], hiddenBy: 'Naturally Stealthy: behind Cael', notices: false }, { tokenId: 'goblin', name: 'Hobgoblin', passive: null, mode: 'normal', notices: null }] },
      { tokenId: 'goblin2', name: 'Goblin', total: 9, opponents: [{ tokenId: 'aria', name: 'Aria', passive: 13, mode: 'normal', inView: true, notices: true }, { tokenId: 'borin', name: 'Borin', passive: 11, mode: 'normal', byHearingOnly: true, notices: true }, { tokenId: 'cael', name: 'Cael', passive: 14, mode: 'normal', unaware: true, notices: false }] },
    ],
  },
  clearStealth: { ok: true },
  rollInitiativeGroup: { ok: true, rolls: [] },
  requestCheck: { ok: true, request: { requestId: 'r1', label: 'Wisdom (Perception) Check', creatures: [{}, {}, {}] } },
};
/** The moods of the top bar's card, and of Now playing. */
export const SAMPLE_MOODS = ([['m1', 'Dusk harbour', '#8a5a3c', 'mist', 'pl1'], ['m2', 'Sewer', '#3e5a47', null, 'pl2'], ['m3', 'Storm at sea', '#3b4a6b', 'rain', null], ['m4', 'Lantern night', '#6b5a2a', 'sparkles', null], ['m5', 'Winter road', '#586a78', 'snow', 'pl3']] as const)
  .map(([id, name, hue, effect, playlistId]) => ({ id, name, hue, effect, playlistId }));
/** A socket that is never connected: it answers every call and sends nothing. */
const SOCKET = new Proxy({}, {
  // ?open=skip: the server refuses every pass because a reaction card of the turn is open, which opens the GM's Skip and pass dialog.
  get: (_t, key) => (key === 'then' ? undefined : key === 'emitInitiativeNext' && OPEN === 'skip' ? () => Promise.resolve({ ok: false, error: TURN_CARDS_OPEN }) : key in ASKED ? () => Promise.resolve(REFUSE ? refused : ASKED[key as string]) : () => undefined),
});

export function Table({ children, gm = !PLAYER, status = CampaignStatus.ACTIVE, activeSession = null, tokens = TOKENS, mapOverrides = {}, socket = SOCKET }: {
  children: ReactNode; socket?: unknown; gm?: boolean; status?: CampaignStatus; activeSession?: { id: string; sessionNumber: number; startedAt: string } | null; tokens?: Token[]; mapOverrides?: Partial<CampaignMap>;
}) {
  const [campaign] = useState(() => campaignOf(status));
  const current = ACTIVE_MAP ? { ...ACTIVE_MAP, tokens, ...mapOverrides } : null;
  const user = { id: gm ? 'dm' : 'p1', displayName: gm ? 'Arlo' : 'Ilse' };
  const value = {
    campaign: { ...campaign, status }, currentMap: current, viewedMap: current, isPreparing: false, userRole: gm ? 'GM' : 'PLAYER', trackEncumbrance: false, currentVibe: campaign.currentVibe,
    activeSession, setActiveSession: noop, updateCampaignStatus: noop, refreshCampaign: async () => {},
    updateMap: noop, upsertCampaignMap: noop, removeCampaignMap: noop, openToPrepare: async () => true, backToTable: async () => true, mayChangeViewedMap: async () => true,
    setCurrentMap: noop, showTableMap: noop, registerViewedMapGuard: () => noop,
  } as never;
  return (
    <AuthContext.Provider value={{ user } as never}>
      <CampaignContext.Provider value={value}>
        <WebSocketContext.Provider value={{ socket, status: 'connected', connected: true, joinedEpoch: 1 } as never}>
          {children}
        </WebSocketContext.Provider>
      </CampaignContext.Provider>
    </AuthContext.Provider>
  );
}

/** Whether the page is drawn as the campaign page's wide layout (the shared compact query) or a phone's sheet. */
export function useWide(): boolean {
  const [wide, setWide] = useState(() => !window.matchMedia(COMPACT_LAYOUT_QUERY).matches);
  useEffect(() => {
    const query = window.matchMedia(COMPACT_LAYOUT_QUERY);
    const on = () => setWide(!query.matches);
    query.addEventListener('change', on);
    return () => query.removeEventListener('change', on);
  }, []);
  return wide;
}

/**
 * The rail of the wide layout (DesktopTable: 384 px) beside the map, or the phone's sheet (BottomSheet:
 * full width, rounded top). Its body is the box SessionPanels draws into: `relative`, a height of its own.
 */
export function Rail({ label, children, height = 'h-[44rem]' }: { label: string; children: ReactNode; height?: string }) {
  const wide = useWide();
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <p className="text-sm text-ink-muted">{label}</p>
      <LayoutProvider compact={!wide} layout={wide ? 'wide' : 'phone'}>
        {wide ? (
          <div className={cn('flex overflow-hidden rounded-xl border border-ink/10 bg-canvas', height)}>
            <div className="relative w-96 shrink-0 overflow-hidden border-r border-hairline bg-surface">{children}</div>
            <div className="min-w-0 flex-1 bg-[#14161b]" aria-hidden="true" />
          </div>
        ) : (
          <div className={cn('relative mx-auto w-full max-w-2xl overflow-hidden rounded-t-2xl border-t border-float-edge bg-surface', height)}>{children}</div>
        )}
      </LayoutProvider>
    </section>
  );
}

/** The padded, scrolling box a session panel is drawn into (SessionPanels). */
export function PanelBody({ children, className, scrolls = false }: { children: ReactNode; className?: string; /** Initiative and Session, which scroll as a whole: 16 px at the phone's top too. */ scrolls?: boolean }) {
  const wide = useWide();
  return <div className={cn('absolute inset-0 overflow-y-auto scroll-py-u8', wide || scrolls ? 'p-4' : 'px-4 py-2', className)}>{children}</div>;
}

/** Presses what a dialog's state needs, once the panel has drawn: a button by its name, then optionally a menu row by its name. */
export function usePress(steps: Array<{ name: string; row?: string; in?: string; value?: string }> | null) {
  useEffect(() => {
    if (!steps) return undefined;
    let cancelled = false;
    (async () => {
      for (const step of steps) {
        if (step.value !== undefined) {
          // A step with a value types it into the field of that label, as React hears it.
          const label = [...document.querySelectorAll('label')].find((l) => l.textContent?.trim() === step.name);
          const input = label && document.getElementById(label.htmlFor);
          if (input) {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, step.value);
            input.dispatchEvent(new Event('input', { bubbles: true }));
          }
          continue;
        }
        let target: HTMLElement | null = null;
        for (let i = 0; i < 60 && !target && !cancelled; i++) {
          target = [...(step.in ? document.querySelector(step.in) ?? document : document).querySelectorAll<HTMLElement>('button,[role=tab],[role=menuitem]')].find((b) => b.getAttribute('aria-label') === step.name || b.getAttribute('title') === step.name || b.textContent?.trim() === step.name) ?? null;
          if (!target) await new Promise((r) => setTimeout(r, 100));
        }
        if (!target || cancelled) return;
        target.click();
        await new Promise((r) => setTimeout(r, 250));
        if (step.row) {
          const row = [...document.querySelectorAll<HTMLElement>('[role=menuitem],[role=dialog] button,[role=menu] button')].find((b) => b.textContent?.trim() === step.row);
          row?.click();
          await new Promise((r) => setTimeout(r, 250));
        }
      }
    })();
    return () => { cancelled = true; };
  // The steps are fixed for the page's life.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

export function Page({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="min-h-page bg-canvas p-4 text-ink">
      <h1 className="mb-4 text-xl font-semibold">{title}</h1>
      <div className="grid gap-6 min-[820px]:grid-cols-2 min-[820px]:items-start">{children}</div>
    </main>
  );
}
