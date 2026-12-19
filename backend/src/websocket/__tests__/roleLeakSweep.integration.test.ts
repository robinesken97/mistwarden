// Added for Mistwarden on 2026-12-19.
/**
 * A leak sweep before a live deploy: one realistic stretch of a session, driven over real sockets, with every emit each
 * member's socket receives captured (onAny, attached before `authenticate`) and checked per role.
 *
 * Roles: the GM; Alice, a player who owns token A (her wizard, Shield prepared); Bob, a player who owns another token;
 * Carl, a player who owns nothing; a spectator.
 *
 * The stretch: initiative (added, set, rolled by the player, started), a player's attack, a GM's NPC attack (an open one
 * and a secret one), a GM's area save spell with a DC (Fireball), a hidden trigger the GM's creature walks into and the GM
 * resolves, secret dice rolls (the GM's and a player's), a reaction offer (Shield), then every socket reconnects and asks
 * for what a page asks for on load (`reactions.request_state` among them). Then the GM turns `playersSeeTargetNumbers`
 * on and attacks and casts again.
 *
 * Checked for each player and the spectator:
 * - every event, and every field path of every payload, is on that role's allowlist (ALLOWED below): a new event or
 *   field fails here until it is listed, so it is looked at before it reaches a player;
 * - no NPC Armor Class or DC while `playersSeeTargetNumbers` is off (the DC only on their own save), both once it is on;
 *   never an NPC's save bonus or hit points (its bar is off);
 * - never a hidden token's name, token id or sheet; never an NPC sheet's id or own name;
 * - no secret event, no secret roll, no `trigger.fired` / `trigger.resolved` (the GM's open trigger cards,
 *   services/areaTriggers.ts openTriggers, are re-sent through `trigger.fired`);
 * - the REST reads a page makes on load: the campaign, the roster, the map, its areas, the dice history, another
 *   player's sheet (read by all members, by design: services/sheetHp.ts), NPC sheets and another's choices (404).
 * The GM is checked to receive each sentinel, so a sentinel that never left the server cannot make a check pass.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { toJson } from '../../utils/prisma-json';
import { tokenCentre } from '../../utils/tokenCentre';
import { clearState } from '../initiativeState';
import { clearOffers, type ReactionOffer } from '../../services/reactions';
import type { CombatEventSent } from '../../utils/rules/effects/combatEvent';

jest.setTimeout(120000);

const app = createTestApp();
const runId = randomUUID().slice(0, 8);
const email = (name: string) => `leaksweep-${name}-${runId}@test.mistwarden.local`;

type Who = 'gm' | 'alice' | 'bob' | 'carl' | 'spec';
type Member = Exclude<Who, 'gm'>;
const WHO: Who[] = ['gm', 'alice', 'bob', 'carl', 'spec'];
const MEMBERS: Member[] = ['alice', 'bob', 'carl', 'spec'];

// Sentinels: values no payload a player or the spectator receives may hold (unless a check says otherwise).
const NPC_AC = 87;
const DC = 39;
/** The orc's Dexterity save bonus (its stat block). */
const NPC_SAVE = 23;
/** The orc's hit points; its bar is off. */
const NPC_HP = 9887;
/** The NPC sheet the GM keeps, bound to the visible Warden token. */
const NPC_NAME = 'Orvane Thistle';
/** The hidden token's own name, and the NPC sheet bound to it. */
const HIDDEN_NAME = 'Gravemaw';
const HIDDEN_SHEET_NAME = 'Sable Quillon';
const HIDDEN_TOKEN = `lurker-${runId}`;
const SECRET_LABEL = `Hushed ${runId}`;
const TRIGGER_NAME = `Glyph ${runId}`;
/** The hidden trigger's save DC (an area's DC is at most 30). */
const TRIGGER_DC = 27;

const AC_LEAK = new RegExp(`"ac":${NPC_AC}\\b|"armorClass":${NPC_AC}\\b|AC ${NPC_AC}\\b`);
const DC_LEAK = new RegExp(`"dc":${DC}\\b|DC ${DC}\\b`);
const TRIGGER_DC_LEAK = new RegExp(`"dc":${TRIGGER_DC}\\b|"saveDc":${TRIGGER_DC}\\b|DC ${TRIGGER_DC}\\b`);
const SAVE_LEAK = new RegExp(`"savingThrows"|"saveBonus"|"dex":${NPC_SAVE}\\b|\\+ ?${NPC_SAVE}\\b|"value":${NPC_SAVE}\\b`);
// Bounded as sheetHpPrivacy's are: a bare number can sit inside a UUID.
const HP_LEAK = new RegExp(`[^\\w-]${NPC_HP}[^\\w-]`);
const HIDDEN_LEAK = new RegExp(`${HIDDEN_NAME}|${HIDDEN_SHEET_NAME}|${HIDDEN_TOKEN}`);

/**
 * What each member may be sent: event → every field path (paths() below) its payloads may hold. Built from a run of this
 * stretch and read through field by field; a path is here because it is the member's to know (their own creature, what
 * the map shows them, a PC every member reads, the table's dice), never because it was seen.
 */
const SHARED: Record<string, string[]> = {
  authenticated: ['campaignId', 'role', 'timestamp', 'userId'],
  'presence.state': ['campaignId', 'onlineUserIds[]'],
  'user.joined': ['timestamp', 'userId'],
  'user.left': ['timestamp', 'userId'],
  'atmosphere.state': [
    'serverNow', 'state.assetId', 'state.crossfadeSeconds', 'state.duration', 'state.fromQueue', 'state.loop', 'state.mood',
    'state.nextAssetId', 'state.order', 'state.pausedAt', 'state.playSince', 'state.playersMayQueue', 'state.playlistId',
    'state.playlistName', 'state.queue', 'state.resume', 'state.setBy', 'state.shuffle', 'state.source', 'state.startedAt',
    'state.title', 'state.trackId', 'state.trackIndex', 'state.version', 'state.videoId', 'state.volume',
  ],
  'effects.state': ['effects'],
  'areas:state': ['areas', 'mapId'],
  'walls:replaced': ['mapId', 'segments'],
  'lights:replaced': ['lights', 'mapId'],
  'fog:cells': ['cellPx', 'fogCols', 'fogRows', 'mapId', 'revealedCells'],
  'drawings:state': ['drawings', 'mapId'],
  'exploration:state': ['cells', 'mapId', 'userId'],
  'token.move.start': ['mapId', 'movedBy', 'tokenId'],
  'token.moved': ['mapId', 'movedBy', 'tokenId', 'x', 'y'],
  // A PC's hit points: every member reads a PC sheet (services/sheetHp.ts).
  'character.hp.updated': ['characterId', 'hp.current', 'hp.max', 'hp.temp'],
  'initiative.state': [
    'active', 'combatants', 'combatants[].characterId', 'combatants[].disposition', 'combatants[].economy.action',
    'combatants[].economy.bonus', 'combatants[].economy.budgetFt', 'combatants[].economy.movementFt',
    'combatants[].economy.reaction', 'combatants[].hp', 'combatants[].imageUrl', 'combatants[].initiative',
    'combatants[].mapId', 'combatants[].name', 'combatants[].tokenId', 'combatants[].type', 'currentTokenId', 'round', 'turnId',
  ],
  // The map as tokenForRecipient sends it: no stat block, no hit points on a creature whose bar is off.
  'map.changed': [
    'mapData.annotations', 'mapData.baseLayerUrl', 'mapData.campaignId', 'mapData.createdAt', 'mapData.diagonalRule',
    'mapData.difficultCells', 'mapData.drawnBackground', 'mapData.explorationEnabled', 'mapData.feetPerSquare',
    'mapData.fogData', 'mapData.fogEnabled', 'mapData.folder', 'mapData.globalIllumination', 'mapData.gridColor',
    'mapData.gridLineWidth', 'mapData.gridLinesHidden', 'mapData.gridOffsetX', 'mapData.gridOffsetY', 'mapData.gridOpacity',
    'mapData.gridSize', 'mapData.gridType', 'mapData.height', 'mapData.id', 'mapData.imageUrl', 'mapData.isTemplate',
    'mapData.lightingEnabled', 'mapData.lights', 'mapData.name', 'mapData.nightImageUrl', 'mapData.pictureHeight',
    'mapData.pictureWidth', 'mapData.pinnedAt', 'mapData.snapTokens', 'mapData.sortIndex', 'mapData.spiritLayerUrl',
    'mapData.tokens[].characterId', 'mapData.tokens[].conditions', 'mapData.tokens[].controlledBy',
    'mapData.tokens[].disposition', 'mapData.tokens[].hp', 'mapData.tokens[].icon', 'mapData.tokens[].id',
    'mapData.tokens[].imageUrl', 'mapData.tokens[].initiative', 'mapData.tokens[].layer', 'mapData.tokens[].metadata',
    'mapData.tokens[].name', 'mapData.tokens[].position.x', 'mapData.tokens[].position.y', 'mapData.tokens[].rotation',
    'mapData.tokens[].showHpBar', 'mapData.tokens[].size.height', 'mapData.tokens[].size.width', 'mapData.tokens[].type',
    'mapData.tokens[].visible', 'mapData.updatedAt', 'mapData.wallSegments', 'mapData.width', 'mapId', 'spiritVisible',
  ],
  'dice.rolled': [
    'breakdown.expression', 'breakdown.formula', 'breakdown.parts[].expression', 'breakdown.parts[].type',
    'breakdown.rolls[].count', 'breakdown.rolls[].kept[]', 'breakdown.rolls[].notation', 'breakdown.rolls[].results[]',
    'breakdown.rolls[].sides', 'breakdown.rolls[].total', 'breakdown.rolls[].type', 'breakdown.rolls[].value',
    'breakdown.total', 'characterName', 'combatEventId', 'expression', 'id', 'kind', 'label', 'purpose', 'result', 'secret',
    'timestamp', 'userId', 'userName',
  ],
  // services/combatEventView.ts projectCombatEvent: no `ac`, no `against.dc`, no `added`, no `realName`, no `breakdown`.
  // A target's `roll` is a PC's (read by all) or the viewer's own creature's; a plain creature's or an NPC sheet's is
  // checked absent below. `damage.amount` and `defenses` on a PC once applied.
  'combat.event': [
    'actor', 'actor.characterId', 'actor.mapId', 'actor.name', 'actor.tokenId', 'against.ability', 'against.kind',
    'createdAt', 'damage.parts[].amount', 'damage.parts[].type', 'damage.rollId', 'damage.total', 'damage.traits.magical',
    'groupId', 'id', 'kind', 'onSuccess.damage', 'onSuccess.from', 'roll.face', 'roll.rollId', 'roll.total', 'round',
    'secret', 'spell.id', 'spell.name', 'spell.slotLevel', 'stage', 'targets[].creature.characterId',
    'targets[].creature.mapId', 'targets[].creature.name', 'targets[].creature.tokenId', 'targets[].damage.amount',
    'targets[].damage.applied', 'targets[].damage.defenses', 'targets[].damage.half', 'targets[].outcome',
    'targets[].pending', 'targets[].roll.face', 'targets[].roll.rollId', 'targets[].roll.total', 'turn.mapId', 'turn.name',
    'turn.tokenId',
    // A creature the viewer is not sent, as its placeholder (CombatMaskedCreature): `name` is "Unknown creature".
    'turn.masked',
  ],
  // A refusal the page's own requests may draw.
  error: ['message'],
};
/** A DC on their own save, and the save prompt itself: Alice's and Bob's creatures stand in the Fireball. */
const OWN_SAVE: Record<string, string[]> = {
  'combat.event': ['against.dc'],
  'combat.save.prompt': ['ability', 'by', 'dc', 'eventId', 'mapId', 'name', 'spell', 'tokenId'],
};
/** Their own sheet's open death save proposals (services/deathSaveProposals.ts: the owner and the GM). */
const OWN_SHEET: Record<string, string[]> = { 'deathSave.proposals': ['characterId', 'proposals'] };
/** Alice's Shield card, and its close once she skips it. */
const OWN_REACTION: Record<string, string[]> = {
  'reaction.offer': [
    'eventId', 'expiresAt', 'id', 'kind', 'mapId', 'mode', 'options[].key', 'options[].name', 'options[].slotLevels[]',
    'reactorName', 'reactorTokenId', 'text', 'triggerName', 'triggerTokenId',
  ],
  'reaction.resolved': ['by', 'choice', 'id'],
};
/** With playersSeeTargetNumbers on: the Armor Class and the DC to every member. */
const TARGET_NUMBERS: Record<string, string[]> = { 'combat.event': ['against.dc', 'targets[].ac'] };

function merged(...lists: Array<Record<string, string[]>>): Record<string, Set<string>> {
  const out: Record<string, Set<string>> = {};
  for (const list of lists) for (const [event, ps] of Object.entries(list)) out[event] = new Set([...(out[event] ?? []), ...ps]);
  return out;
}
const ALLOWED = (switchOn: boolean): Record<Member, Record<string, Set<string>>> => {
  const numbers = switchOn ? [TARGET_NUMBERS] : [];
  return {
    alice: merged(SHARED, OWN_SHEET, OWN_SAVE, OWN_REACTION, ...numbers),
    bob: merged(SHARED, OWN_SHEET, OWN_SAVE, ...numbers),
    carl: merged(SHARED, ...numbers),
    spec: merged(SHARED, ...numbers),
  };
};

/**
 * Every field path of a payload, array positions as `[]`: `targets[].creature.name`. A key that is an id (a UUID) or a
 * number is written `*`, so a record keyed by id is one path; an empty array or object is its own path.
 */
function paths(value: unknown, prefix = ''): string[] {
  if (Array.isArray(value)) return value.length === 0 ? [prefix] : [...new Set(value.flatMap((v) => paths(v, `${prefix}[]`)))];
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) return [prefix];
    return [...new Set(entries.flatMap(([k, v]) => paths(v, `${prefix ? `${prefix}.` : ''}${/^[0-9a-f]{8}-[0-9a-f]{4}-|^\d+$/.test(k) ? '*' : k}`)))];
  }
  return [prefix];
}

/** Every event, and every path, received that the allowlist does not hold: `event` or `event: path`. */
function outsideAllowlist(heardThen: Array<[string, unknown]>, allowed: Record<string, Set<string>>): string[] {
  const out = new Set<string>();
  for (const [event, payload] of heardThen) {
    const list = allowed[event];
    if (!list) out.add(event);
    else for (const p of paths(payload)) if (!list.has(p)) out.add(`${event}: ${p}`);
  }
  return [...out].sort();
}

let server: WsTestServer;
const ids = {} as Record<Who, string>;
const cookies = {} as Record<Who, string>;
let campaignId: string, mapId: string, wizardId: string, bobPcId: string, npcId: string, hiddenSheetId: string;
const sockets = {} as Record<Who, ClientSocket>;
const heard: Record<Who, Array<[string, unknown]>> = { gm: [], alice: [], bob: [], carl: [], spec: [] };

const stats = {
  strength: { score: 10, modifier: 0 }, dexterity: { score: 12, modifier: 1 }, constitution: { score: 14, modifier: 2 },
  intelligence: { score: 16, modifier: 3 }, wisdom: { score: 12, modifier: 1 }, charisma: { score: 8, modifier: -1 },
};
const sheet = (name: string, extra: Record<string, unknown> = {}) => ({
  characterName: name, class: 'Wizard', classes: [{ name: 'Wizard', level: 3 }], level: 3, race: 'Human', proficiencyBonus: 2,
  spellcastingAbility: 'intelligence', acMode: 'manual', armorClass: 12, stats,
  hp: { maximum: 300, current: 300, temporary: 0 }, deathSaves: { successes: 0, failures: 0 }, ...extra,
});
const wizard = () => sheet('Aldra', {
  spellcasting: { slots: { 1: { total: 2, expended: 0 } }, spells: [{ name: 'Shield', level: 1, prepared: true, ritual: false, concentration: false }] },
});

const FRAME = { width: 12, height: 12, gridSize: 50, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0 };
const base = { imageUrl: '', size: { width: 1, height: 1 }, rotation: 0, metadata: {}, visible: true, layer: 'token', conditions: [] as string[], showHpBar: false };
const block = { ac: NPC_AC, savingThrows: { dex: NPC_SAVE }, abilities: { str: 14, dex: 12, con: 14, int: 8, wis: 10, cha: 8 }, creatureType: 'Medium humanoid' };
const tokens = () => [
  { ...base, id: 'pc', name: 'Aldra', position: { x: 1, y: 1 }, characterId: wizardId, controlledBy: ids.alice, type: 'player', hp: null },
  { ...base, id: 'bob', name: 'Brannoc', position: { x: 2, y: 1 }, characterId: bobPcId, controlledBy: ids.bob, type: 'player', hp: null },
  { ...base, id: 'orc', name: 'Orc', position: { x: 3, y: 6 }, controlledBy: null, type: 'npc', disposition: 'hostile', hp: { current: NPC_HP, max: NPC_HP, temp: 0 }, statBlock: block },
  { ...base, id: 'warden', name: 'Warden', position: { x: 9, y: 1 }, characterId: npcId, controlledBy: null, type: 'npc', disposition: 'hostile', hp: null },
  { ...base, id: HIDDEN_TOKEN, name: HIDDEN_NAME, visible: false, position: { x: 4, y: 2 }, characterId: hiddenSheetId, controlledBy: null, type: 'npc', disposition: 'hostile', hp: null },
];
const NPC_TOKENS = new Set(['orc', 'warden', HIDDEN_TOKEN]);

const ask = (who: Who, event: string, payload?: unknown) =>
  sockets[who].timeout(10000).emitWithAck(event, payload) as Promise<{ ok: boolean; error?: string; eventId?: string; id?: string }>;
const combatEvents = (list: Array<[string, unknown]>, id: string) => list.filter(([e, p]) => e === 'combat.event' && (p as CombatEventSent).id === id).map(([, p]) => p as CombatEventSent);
const last = (who: Who, id: string) => combatEvents(heard[who], id).at(-1);
const of = (who: Who, event: string) => heard[who].filter(([e]) => e === event).map(([, p]) => p);
async function until(check: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 150; i++) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`timed out waiting for ${what}`);
}
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const quiet = () => sleep(500);

/** Connect and authenticate, capturing every emit from the first one after the server's `connected`. */
async function join(who: Who): Promise<void> {
  const client = await server.connectClient(cookies[who]);
  client.onAny((event: string, payload: unknown) => { heard[who].push([event, payload]); });
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${who}: no "authenticated" within 5s`)), 5000);
    client.once('authenticated', () => { clearTimeout(timer); resolve(); });
    client.emit('authenticate', { campaignId });
  });
  sockets[who] = client;
}

/** What a page asks for once it has joined (frontend: the stores' request events). */
function loadPage(who: Who): void {
  const s = sockets[who];
  s.emit('presence.request');
  s.emit('initiative.request_state');
  s.emit('effects.request_state');
  s.emit('reactions.request_state');
  s.emit('atmosphere.state.request');
  s.emit('areas:request', { mapId });
  s.emit('walls:request', { mapId });
  s.emit('lights:request', { mapId });
  s.emit('fog:request_state', { mapId });
  s.emit('drawings:request', { mapId });
  s.emit('exploration:request', { mapId });
  for (const characterId of [wizardId, bobPcId]) s.emit('deathSave.proposals.request', { characterId });
}

async function move(tokenId: string, x: number, y: number): Promise<void> {
  const moved = new Promise<void>((resolve) => sockets.gm.once('token.moved', () => resolve()));
  sockets.gm.emit('token.move.start', { tokenId, mapId });
  sockets.gm.emit('token.move.end', { tokenId, mapId, x, y });
  await moved;
}

const attack = (actorTokenId: string, targetTokenId: string, total: number, extra: Record<string, unknown> = {}) => ({
  kind: 'attack', mapId, actorTokenId, targetTokenId, roll: { expression: `1d1+${total - 1}` },
  damage: { expression: '1d1+4', parts: [{ expression: '1d1+4', type: 'slashing' }] }, ...extra,
});

/** The hidden trigger's save on the orc: rolled by services/effectClock.ts rollRowSave (see the last describe). */
const isTriggerSave = ([event, payload]: [string, unknown]) =>
  event === 'dice.rolled' && (payload as { kind?: string }).kind === 'save' && !!(payload as { purpose?: string }).purpose?.includes(TRIGGER_NAME);

const made = { secretEvent: '', openNpcAttack: '', playerAttack: '', fireball: '', shieldAttack: '', gmSecretRoll: '', aliceSecretRoll: '' };
/** Each member's emits up to the end of the switch-off stretch, the reload included. */
const firstStretch = {} as Record<Who, Array<[string, unknown]>>;

beforeAll(async () => {
  for (const who of WHO) ids[who] = (await createTestUser({ email: email(who), displayName: `Sweep ${who}` })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Sweep ${runId}`, ownerId: ids.gm, vibeSettings: {}, status: 'ACTIVE', gameSystem: 'FIFTH_EDITION' } })).id;
  wizardId = (await prisma.character.create({ data: { userId: ids.alice, campaignId, name: 'Aldra', gameSystem: 'FIFTH_EDITION', data: toJson(wizard()) } })).id;
  bobPcId = (await prisma.character.create({ data: { userId: ids.bob, campaignId, name: 'Brannoc', gameSystem: 'FIFTH_EDITION', data: toJson(sheet('Brannoc')) } })).id;
  npcId = (await prisma.character.create({ data: { userId: ids.gm, campaignId, name: NPC_NAME, gameSystem: 'FIFTH_EDITION', data: toJson(sheet(NPC_NAME)) } })).id;
  hiddenSheetId = (await prisma.character.create({ data: { userId: ids.gm, campaignId, name: HIDDEN_SHEET_NAME, gameSystem: 'FIFTH_EDITION', data: toJson(sheet(HIDDEN_SHEET_NAME)) } })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: ids.gm, campaignId, role: 'GM', characterIds: [npcId, hiddenSheetId] },
      { userId: ids.alice, campaignId, role: 'PLAYER', characterIds: [wizardId] },
      { userId: ids.bob, campaignId, role: 'PLAYER', characterIds: [bobPcId] },
      { userId: ids.carl, campaignId, role: 'PLAYER', characterIds: [] },
      { userId: ids.spec, campaignId, role: 'SPECTATOR', characterIds: [] },
    ],
  });
  mapId = (await prisma.map.create({
    data: { campaignId, name: 'Hall', imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none', width: FRAME.width, height: FRAME.height, gridSize: FRAME.gridSize, annotations: [], tokens: toJson(tokens()) },
  })).id;
  // Effects auto: the GM's own events apply themselves; attacks and damage suggest (a trigger's card waits for Resolve).
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId, automation: { effects: 'auto', attackDamage: 'suggest' } } });
  server = await createWsTestServer();
  for (const who of WHO) cookies[who] = await server.loginAs(ids[who]);

  for (const who of WHO) await join(who);
  for (const who of WHO) loadPage(who);
  await quiet();

  // Initiative: the GM adds everyone (the hidden creature too) and sets the NPCs', Alice rolls her own, the GM starts.
  for (const tokenId of ['orc', 'pc', 'bob', 'warden', HIDDEN_TOKEN]) sockets.gm.emit('initiative.add', { tokenId, mapId });
  await sleep(300);
  sockets.gm.emit('initiative.set', { tokenId: 'orc', mapId, value: 20 });
  sockets.gm.emit('initiative.set', { tokenId: 'bob', mapId, value: 12 });
  sockets.gm.emit('initiative.set', { tokenId: 'warden', mapId, value: 8 });
  sockets.gm.emit('initiative.roll', { tokenId: HIDDEN_TOKEN, mapId });
  sockets.alice.emit('initiative.roll', { tokenId: 'pc', mapId });
  await sleep(500);
  // The hidden creature's roll was rolled (secret, for a hidden token); its place is set so the orc acts first.
  sockets.gm.emit('initiative.set', { tokenId: HIDDEN_TOKEN, mapId, value: 3 });
  await sleep(300);
  expect(await ask('gm', 'initiative.start', {})).toMatchObject({ ok: true });
  await quiet();

  // A player's attack on the orc.
  const playerAttack = await ask('alice', 'combat.request', attack('pc', 'orc', 110));
  expect(playerAttack).toMatchObject({ ok: true });
  made.playerAttack = playerAttack.eventId!;

  // The GM's NPC attacks on Bob: the Warden's (an NPC sheet), open; the orc's, secret.
  const open = await ask('gm', 'combat.request', attack('warden', 'bob', 2));
  expect(open).toMatchObject({ ok: true });
  made.openNpcAttack = open.eventId!;
  const secret = await ask('gm', 'combat.request', attack('orc', 'bob', 2, { secret: true }));
  expect(secret).toMatchObject({ ok: true });
  made.secretEvent = secret.eventId!;
  await until(() => !!last('gm', made.secretEvent) && !!last('gm', made.openNpcAttack), 'the GM\'s attacks');

  // The GM's Fireball (DC 39) over everyone: the players' saves wait, the rest are rolled, the hidden one is added.
  const fireball = await ask('gm', 'combat.request', {
    kind: 'save', mapId, actorTokenId: null, targetTokenIds: ['pc', 'bob', 'orc', 'warden'], ability: 'dex', dc: DC,
    area: { shape: 'sphere', anchorX: 250, anchorY: 300, sizeFt: 500 },
    damage: { expression: '1d1+19', parts: [{ expression: '1d1+19', type: 'fire' }] }, spell: { name: 'Fireball', slotLevel: 3 },
  });
  expect(fireball).toMatchObject({ ok: true });
  made.fireball = fireball.eventId!;
  await until(() => of('alice', 'combat.save.prompt').length > 0 && of('bob', 'combat.save.prompt').length > 0, 'the save prompts');
  expect(await ask('alice', 'combat.save', { eventId: made.fireball, tokenId: 'pc', choice: 'roll' })).toMatchObject({ ok: true });
  // Bob's is rolled by the GM's Resolve; effects auto applies the GM's own event once resolved.
  expect(await ask('gm', 'combat.resolve', { eventId: made.fireball })).toMatchObject({ ok: true });
  await until(() => last('carl', made.fireball)?.stage === 'applied', 'the applied Fireball');

  // A hidden trigger (once only) the orc walks into; the GM resolves its card.
  const { x, y } = tokenCentre({ position: { x: 5, y: 6 }, size: { width: 1, height: 1 } }, FRAME);
  const placed = await ask('gm', 'area:add', {
    mapId, area: {
      kind: 'trigger', shape: 'cube', sizeFt: 5, anchorX: x, anchorY: y, exact: false, element: 'fire', label: TRIGGER_NAME,
      damage: '2d6', damageType: 'fire', saveAbility: 'dex', saveDc: TRIGGER_DC, hiddenFromPlayers: true,
    },
  });
  expect(placed).toMatchObject({ ok: true });
  await move('orc', 7, 6);
  await until(() => of('gm', 'trigger.fired').length > 0, 'trigger.fired');
  expect(await ask('gm', 'trigger.resolve', { id: (of('gm', 'trigger.fired')[0] as { id: string }).id, choice: 'resolve' })).toMatchObject({ ok: true });
  await until(() => heard.gm.some(isTriggerSave), 'the trigger\'s save');

  // Secret rolls: the GM's, and Alice's own.
  const gmRoll = await ask('gm', 'dice.roll', { expression: '1d20+5', secret: true, label: SECRET_LABEL });
  expect(gmRoll).toMatchObject({ ok: true });
  made.gmSecretRoll = gmRoll.id!;
  const aliceRoll = await ask('alice', 'dice.roll', { expression: '1d20+3', secret: true, label: SECRET_LABEL });
  expect(aliceRoll).toMatchObject({ ok: true });
  made.aliceSecretRoll = aliceRoll.id!;

  // A reaction offer: the orc's attack (15) hits Alice's wizard (Armor Class 12), who has Shield prepared.
  const shield = await ask('gm', 'combat.request', attack('orc', 'pc', 15));
  expect(shield).toMatchObject({ ok: true });
  made.shieldAttack = shield.eventId!;
  await until(() => of('alice', 'reaction.offer').length > 0, 'Alice\'s Shield card');
  await quiet();

  // Everyone reloads: a fresh socket and the page's requests; the open card and events are sent again.
  for (const who of WHO) {
    sockets[who].disconnect();
    await join(who);
    loadPage(who);
  }
  await until(() => of('alice', 'reaction.offer').length > 1, 'Alice\'s Shield card again');
  await sleep(1000);
  for (const who of WHO) firstStretch[who] = [...heard[who]];
});

afterAll(async () => {
  for (const s of Object.values(sockets)) s?.disconnect();
  await server?.close();
  clearOffers();
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.triggerCard.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.mapArea.deleteMany({ where: { mapId } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: Object.values(ids) } } });
});

/** What the sentinel checks read: the stretch, without the trigger's save roll (its own describe, at the end). */
const sweepText = (who: Who) => JSON.stringify(firstStretch[who].filter((e) => !isTriggerSave(e)));
/** The part of a capture from the last `authenticated` on: what the reload sent. */
const afterReload = (list: Array<[string, unknown]>) => list.slice(list.map(([e]) => e).lastIndexOf('authenticated'));

describe('a session with playersSeeTargetNumbers off', () => {
  it('sends the GM every sentinel the other checks look for, so their absence is meaningful', () => {
    const gm = JSON.stringify(firstStretch.gm);
    for (const re of [AC_LEAK, DC_LEAK, TRIGGER_DC_LEAK, SAVE_LEAK, HP_LEAK, HIDDEN_LEAK]) expect(gm).toMatch(re);
    for (const text of [NPC_NAME, npcId, hiddenSheetId, SECRET_LABEL, TRIGGER_NAME, made.gmSecretRoll, made.aliceSecretRoll]) expect(gm).toContain(text);
    const events = new Set(firstStretch.gm.map(([e]) => e));
    for (const e of ['trigger.fired', 'trigger.resolved', 'dice.rolled.secret', 'reaction.offer']) expect({ e, got: events.has(e) }).toEqual({ e, got: true });
    expect(combatEvents(firstStretch.gm, made.secretEvent).length).toBeGreaterThan(0);
    expect(last('gm', made.fireball)?.targets.some((t) => 'tokenId' in t.creature && t.creature.tokenId === HIDDEN_TOKEN)).toBe(true);
  });

  it('sends every member something of each step, so an empty capture cannot pass', () => {
    for (const who of MEMBERS) {
      const events = new Set(firstStretch[who].map(([e]) => e));
      for (const e of ['authenticated', 'initiative.state', 'combat.event', 'dice.rolled', 'token.moved', 'map.changed']) expect({ who, e, got: events.has(e) }).toEqual({ who, e, got: true });
      expect(combatEvents(firstStretch[who], made.fireball).at(-1)?.stage).toBe('applied');
      expect(combatEvents(firstStretch[who], made.playerAttack).length).toBeGreaterThan(0);
    }
  });

  it.each(MEMBERS)('%s receives no event and no field outside their allowlist', (who) => {
    expect(outsideAllowlist(firstStretch[who], ALLOWED(false)[who])).toEqual([]);
  });

  it.each(MEMBERS)('%s receives no NPC Armor Class, save bonus, hit points or hidden creature; the DC only on their own save', (who) => {
    const all = sweepText(who);
    expect(all).not.toMatch(AC_LEAK);
    expect(all).not.toMatch(SAVE_LEAK);
    expect(all).not.toMatch(HP_LEAK);
    expect(all).not.toMatch(HIDDEN_LEAK);
    expect(all).not.toContain(hiddenSheetId);
    expect(all).not.toContain(NPC_NAME);
    expect(all).not.toContain(npcId);
    if (who === 'carl' || who === 'spec') expect(all).not.toMatch(DC_LEAK);
    else expect(all).toMatch(DC_LEAK);
  });

  it.each(MEMBERS)('%s receives no secret event, no secret roll but their own, and no GM-only trigger data', (who) => {
    expect(combatEvents(firstStretch[who], made.secretEvent)).toEqual([]);
    const events = new Set(firstStretch[who].map(([e]) => e));
    for (const e of ['trigger.fired', 'trigger.resolved', 'dice.rolled.secret', 'area:added', 'area:removed', 'area.damage', 'token.damaged']) expect({ e, got: events.has(e) }).toEqual({ e, got: false });
    const all = sweepText(who);
    expect(all).not.toMatch(TRIGGER_DC_LEAK);
    expect(all).not.toContain(made.gmSecretRoll);
    expect(all).not.toContain('openTriggers');
    if (who === 'alice') {
      expect(all).toContain(made.aliceSecretRoll);
    } else {
      expect(all).not.toContain(made.aliceSecretRoll);
      expect(all).not.toContain(SECRET_LABEL);
    }
  });

  it.each(MEMBERS)('%s is sent no NPC target\'s save roll, ability pick or Armor Class in any combat event', (who) => {
    for (const [event, payload] of firstStretch[who]) {
      if (event !== 'combat.event') continue;
      for (const t of (payload as CombatEventSent).targets) {
        if (!('tokenId' in t.creature) || !NPC_TOKENS.has(t.creature.tokenId)) continue;
        expect(t).not.toHaveProperty('roll');
        expect(t).not.toHaveProperty('ability');
        expect(t).not.toHaveProperty('ac');
      }
    }
  });

  it('answers a sheet\'s death save proposals to its owner alone', () => {
    const own: Record<Member, string[]> = { alice: [wizardId], bob: [bobPcId], carl: [], spec: [] };
    for (const who of MEMBERS) {
      const named = firstStretch[who].filter(([e]) => e === 'deathSave.proposals').map(([, p]) => (p as { characterId: string }).characterId);
      expect(new Set(named)).toEqual(new Set(own[who]));
    }
  });

  it('offers the reaction to the creature\'s player and the GM alone, again after the reload', () => {
    const offers = (who: Who) => firstStretch[who].filter(([e]) => e === 'reaction.offer').map(([, p]) => p as ReactionOffer);
    expect(offers('alice').length).toBeGreaterThanOrEqual(2);
    expect(new Set(offers('alice').map((o) => o.eventId))).toEqual(new Set([made.shieldAttack]));
    expect(afterReload(firstStretch.alice).some(([e]) => e === 'reaction.offer')).toBe(true);
    for (const who of ['bob', 'carl', 'spec'] as const) expect(offers(who)).toEqual([]);
  });

  it('re-sends the open events after the reload to the GM with the secret one, to no member with it', () => {
    const resent = (who: Who) => afterReload(firstStretch[who]).filter(([e]) => e === 'combat.event').map(([, p]) => (p as CombatEventSent).id);
    expect(resent('gm')).toContain(made.secretEvent);
    for (const who of MEMBERS) {
      expect(resent(who)).toContain(made.shieldAttack);
      expect(resent(who)).not.toContain(made.secretEvent);
    }
  });
});

describe('the same table once the GM turns playersSeeTargetNumbers on', () => {
  const second = {} as Record<Who, Array<[string, unknown]>>;
  let secretAgain = '';
  beforeAll(async () => {
    expect(await ask('alice', 'reaction.resolve', { id: (of('alice', 'reaction.offer')[0] as ReactionOffer).id, choice: 'skip' })).toMatchObject({ ok: true });
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: true } });
    await quiet();
    for (const who of WHO) heard[who] = [];
    const hit = await ask('alice', 'combat.request', attack('pc', 'orc', 110));
    expect(hit).toMatchObject({ ok: true });
    const save = await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: null, targetTokenIds: ['orc', 'warden'], ability: 'dex', dc: DC });
    expect(save).toMatchObject({ ok: true });
    const secret = await ask('gm', 'combat.request', attack('orc', 'bob', 2, { secret: true }));
    expect(secret).toMatchObject({ ok: true });
    secretAgain = secret.eventId!;
    await until(() => MEMBERS.every((who) => !!last(who, hit.eventId!) && !!last(who, save.eventId!)) && !!last('gm', secretAgain), 'the events');
    for (const who of MEMBERS) loadPage(who);
    await sleep(1000);
    for (const who of WHO) second[who] = [...heard[who]];
  });

  it.each(MEMBERS)('%s now reads the Armor Class and the DC, and still no field outside their allowlist', (who) => {
    expect(outsideAllowlist(second[who], ALLOWED(true)[who])).toEqual([]);
    const all = JSON.stringify(second[who]);
    expect(all).toMatch(AC_LEAK);
    expect(all).toMatch(DC_LEAK);
  });

  it.each(MEMBERS)('%s still receives no save bonus, hit points, hidden creature, NPC sheet or secret event', (who) => {
    const all = JSON.stringify(second[who]);
    expect(all).not.toMatch(SAVE_LEAK);
    expect(all).not.toMatch(HP_LEAK);
    expect(all).not.toMatch(HIDDEN_LEAK);
    expect(all).not.toContain(NPC_NAME);
    expect(all).not.toContain(npcId);
    expect(combatEvents(second[who], secretAgain)).toEqual([]);
    for (const [event, payload] of second[who]) {
      if (event !== 'combat.event') continue;
      for (const t of (payload as CombatEventSent).targets) {
        if ('tokenId' in t.creature && NPC_TOKENS.has(t.creature.tokenId)) expect(t).not.toHaveProperty('roll');
      }
    }
  });
});

describe('the REST reads a page makes on load', () => {
  const agents = {} as Record<Who, ReturnType<typeof request.agent>>;
  beforeAll(async () => {
    for (const who of WHO) {
      agents[who] = request.agent(app);
      expect((await agents[who].post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    }
  });
  const get = (who: Who, url: string) => agents[who].get(url);
  const loadUrls = () => ({
    campaign: `/api/campaigns/${campaignId}`,
    roster: `/api/campaigns/${campaignId}/characters`,
    map: `/api/campaigns/${campaignId}/maps/${mapId}`,
    areas: `/api/campaigns/${campaignId}/maps/${mapId}/areas`,
    dice: `/api/campaigns/${campaignId}/dice-rolls?limit=100`,
  });

  it.each(MEMBERS)('%s reads the campaign, the roster, the map, its areas and the dice history without an NPC sheet, a hidden creature or a secret', async (who) => {
    const bodies: Record<string, unknown> = {};
    for (const [name, url] of Object.entries(loadUrls())) {
      const res = await get(who, url);
      expect({ url, status: res.status }).toEqual({ url, status: 200 });
      bodies[name] = res.body;
    }
    // The trigger's save roll is the last describe's.
    const rolls = (bodies.dice as { rolls: Array<{ kind: string; purpose: string | null }> }).rolls;
    expect(rolls.length).toBeGreaterThan(0);
    bodies.dice = rolls.filter((r) => !(r.kind === 'save' && r.purpose?.includes(TRIGGER_NAME)));
    const all = JSON.stringify(bodies);
    expect(all).not.toMatch(SAVE_LEAK);
    expect(all).not.toMatch(HP_LEAK);
    expect(all).not.toMatch(HIDDEN_LEAK);
    expect(all).not.toMatch(TRIGGER_DC_LEAK);
    expect(all).not.toContain(hiddenSheetId);
    expect(all).not.toContain(npcId);
    expect(all).not.toContain(NPC_NAME);
    expect(all).not.toContain(made.gmSecretRoll);
    expect(all).not.toMatch(/"statBlock"|"realName"|@test\.mistwarden\.local|"email"|"passwordHash"/);
    if (who === 'alice') expect(all).toContain(made.aliceSecretRoll);
    else expect(all).not.toContain(made.aliceSecretRoll);
    // The campaign lists only the PCs; the GM's membership names no NPC sheet.
    const { campaign } = bodies.campaign as { campaign: { characters: Array<{ id: string }>; memberships: Array<{ role: string; characterIds: string[] }> } };
    expect(campaign.characters.map((c) => c.id).sort()).toEqual([wizardId, bobPcId].sort());
    expect(campaign.memberships.find((m) => m.role === 'GM')?.characterIds).toEqual([]);
    expect((bodies.roster as { tokenSheets: unknown[] }).tokenSheets).toEqual([]);
    const { map } = bodies.map as { map: { tokens: Array<{ id: string; characterId?: string | null }> } };
    expect(map.tokens.map((t) => t.id).sort()).toEqual(['bob', 'orc', 'pc', 'warden']);
    expect(map.tokens.find((t) => t.id === 'warden')?.characterId ?? null).toBeNull();
  });

  it('answers the GM the sentinels the checks above look for', async () => {
    const all = JSON.stringify(await Promise.all(Object.values(loadUrls()).map(async (url) => (await get('gm', url)).body)));
    expect(all).toMatch(HIDDEN_LEAK);
    expect(all).toMatch(HP_LEAK);
    expect(all).toContain(npcId);
    expect(all).toContain(hiddenSheetId);
    expect(all).toContain(made.gmSecretRoll);
    for (const id of [npcId, hiddenSheetId, wizardId, bobPcId]) expect((await get('gm', `/api/characters/${id}`)).status).toBe(200);
    expect((await get('gm', `/api/characters/${wizardId}/choices`)).status).toBe(200);
  });

  it.each(MEMBERS)('%s is answered 404 for an NPC sheet, the hidden creature\'s sheet, and the choices of a sheet not theirs', async (who) => {
    for (const id of [npcId, hiddenSheetId]) {
      expect((await get(who, `/api/characters/${id}`)).status).toBe(404);
      expect((await get(who, `/api/characters/${id}/choices`)).status).toBe(404);
    }
    expect((await get(who, `/api/characters/${who === 'alice' ? bobPcId : wizardId}/choices`)).status).toBe(404);
  });

  it('answers a player their own choices', async () => {
    expect((await get('alice', `/api/characters/${wizardId}/choices`)).status).toBe(200);
    expect((await get('bob', `/api/characters/${bobPcId}/choices`)).status).toBe(200);
  });

  it.each(MEMBERS)('%s reads another player\'s character sheet with the allowlisted fields alone', async (who) => {
    const res = await get(who, `/api/characters/${who === 'bob' ? wizardId : bobPcId}`);
    expect(res.status).toBe(200);
    expect(Object.keys(res.body).sort()).toEqual(['character']);
    expect(Object.keys(res.body.character).sort()).toEqual([
      'campaign', 'campaignId', 'createdAt', 'data', 'gameSystem', 'id', 'levelUpApproved', 'name', 'npc', 'tokenImageUrl', 'updatedAt', 'user', 'userId',
    ]);
    expect(Object.keys(res.body.character.user).sort()).toEqual(['avatarUrl', 'displayName', 'id']);
    expect(Object.keys(res.body.character.campaign).sort()).toEqual([
      'advancement', 'automation', 'id', 'inspirationAsPoints', 'inspirationEffect', 'name', 'optionalRules', 'requireLevelUpApproval', 'rules', 'trackEncumbrance',
    ]);
    expect(JSON.stringify(res.body)).not.toMatch(/@test\.mistwarden\.local|"passwordHash"|"email"|"foretold"/);
  });
});

/**
 * LEAK (found by this sweep, 2026-12-19): a GM trigger's or zone's save on a plain creature (a stat block, no sheet) is
 * rolled in the open. services/effectClock.ts saveRoller marks only an NPC sheet's save secret, so rollRowSave sends
 * the orc's roll to every member: its save bonus in the expression ("1d20+23") and the trigger's DC in the label
 * ("Glyph · DC 27"), with `playersSeeTargetNumbers` off. A combat event keeps the same roll to the GM and the creature's
 * controller (services/combatEventView.ts readsSave). Marked `failing` until the service is fixed: it then passes, and
 * Jest fails it, which is the cue to turn it back into a plain `it`.
 */
describe('a hidden trigger\'s save on a plain creature', () => {
  it.failing.each(MEMBERS)('%s is sent neither its roll nor its DC, live or in the dice history', async (who) => {
    const live = firstStretch[who].filter(isTriggerSave);
    expect(firstStretch.gm.filter(isTriggerSave).length).toBeGreaterThan(0);
    expect(live.map(([, p]) => JSON.stringify(p))).toEqual([]);
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    const { rolls } = (await agent.get(`/api/campaigns/${campaignId}/dice-rolls?limit=100`)).body as { rolls: Array<{ kind: string; purpose: string | null }> };
    expect(rolls.filter((r) => r.kind === 'save' && r.purpose?.includes(TRIGGER_NAME))).toEqual([]);
  });
});
