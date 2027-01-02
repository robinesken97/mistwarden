/**
 * Every live-table event a player may send whose rule lives in a service:
 * areas, the turn economy, contests, a token's teleport and push, combat
 * events, items, a check's answer, hiding and a character's form.
 *
 * The handler of each lets any player in, and the service decides whose
 * creature, character or area it is about. So each is sent, with one payload
 * that would do something, by someone who has joined no campaign, the DM of
 * another campaign, a spectator, another player, the DM, and the player whose
 * it is. Whoever is refused changes nothing that is stored, and the table
 * hears nothing of it. The DM or the player going through with the very same
 * payload shows that the refusal was for who asked.
 *
 * The events are those of the WebSocket guide's event table in these families
 * (FAMILIES), so a new one fails here until it has a row. The DM's own events
 * are gmOnlyEvents.integration.test.ts.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { toJson } from '../../utils/prisma-json';
import { tokenCentre } from '../../utils/tokenCentre';
import { createWsTestServer, type WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { clearState, getState, setState, type CombatantEntry } from '../initiativeState';
import { forgetSentOrders } from '../../services/initiative';
import { openContests, startContest } from '../../services/turnEconomy';
import { requestCombat } from '../../services/combatEvents';
import { clearOffers } from '../../services/reactions';
import { clearRollRequests, openRollRequests, requestCheck } from '../../services/rollRequests';
import { clearStealth, compareStealth, rollStealth } from '../../services/stealth';
import { fireTrigger, openTriggers } from '../../services/areaTriggers';
import { clearRammed } from '../../services/areaMove';
import { getSocketInstance } from '../utils';
import { RateLimiter } from '../shared';

jest.setTimeout(30000);

/** The player is the one whose token, character, area or roll each payload is about. */
const CALLERS = ['nobody', 'stranger', 'spectator', 'otherPlayer', 'dm', 'player'] as const;
type Caller = (typeof CALLERS)[number];
const MEMBERS = ['spectator', 'otherPlayer', 'dm', 'player'] as const;

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
const ids = {} as Record<Caller, string>;
const sockets = {} as Record<Caller, ClientSocket>;
let campaignId: string;
let elsewhereId: string;
let mapId: string;
let heroId: string;
let allyId: string;
let wolfId: string;

const FRAME = { width: 20, height: 20, gridSize: 50, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0 };
const centre = (x: number, y: number) => tokenCentre({ position: { x, y }, size: { width: 1, height: 1 } }, FRAME);
const base = { imageUrl: '', size: { width: 1, height: 1 }, rotation: 0, metadata: {}, visible: true, layer: 'token', conditions: [] as string[], showHpBar: false };
const blockStats = { ac: 10, abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, creatureType: 'Medium humanoid' };
const tokens = () => [
  { ...base, id: 'hero', name: 'Fern', position: { x: 5, y: 5 }, characterId: heroId, controlledBy: ids.player, type: 'player', hp: null },
  { ...base, id: 'ally', name: 'Wren', position: { x: 5, y: 7 }, characterId: allyId, controlledBy: ids.otherPlayer, type: 'player', hp: null },
  { ...base, id: 'foe', name: 'Bandit', position: { x: 6, y: 5 }, controlledBy: null, type: 'npc', disposition: 'hostile', hp: { current: 50, max: 50, temp: 0 }, statBlock: blockStats },
  // Kept from the players, and in the fight.
  { ...base, id: 'lurker', name: 'Lurker', visible: false, position: { x: 9, y: 9 }, controlledBy: null, type: 'npc', disposition: 'hostile', hp: { current: 50, max: 50, temp: 0 }, statBlock: blockStats },
];
const stats = Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((a) => [a, { score: 14, modifier: 2 }]));
const sheet = (characterName: string) => ({
  characterName, class: 'Druid', classes: [{ name: 'Druid', level: 4 }], level: 4, race: 'Human', proficiencyBonus: 2, stats,
  hp: { current: 20, maximum: 20, temporary: 0 }, deathSaves: { successes: 0, failures: 0 },
  spellcasting: { class: 'Druid', ability: 'Wisdom', slots: { 1: { total: 4, expended: 0 }, 2: { total: 3, expended: 0 } } },
  featuresAndTraits: [{ name: 'Wild Shape', uses: { max: 2, used: 0, recharge: 'short' } }],
  inventory: [
    { name: 'Longbow', quantity: 1, properties: ['Ammunition (range 150/600)', 'Heavy', 'Two-handed'] },
    { name: 'Arrows', quantity: 4, ammoSpent: 4 },
    { name: 'Wand of Fireballs', quantity: 1, charges: { max: 7, used: 0, recharge: 'dawn', rechargeRoll: '1d6+1' } },
    { name: 'Spell Scroll (Cure Wounds)', quantity: 1 },
    { name: 'Antitoxin', quantity: 1 },
  ],
});
const entry = (tokenId: string, characterId: string | null = null): CombatantEntry => ({
  tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: characterId ? 'player' : 'npc', disposition: null, characterId,
});
/** An area as it is stored, in the middle of a square. */
const areaAt = (x: number, y: number, over: Record<string, unknown> = {}) => ({ shape: 'sphere' as const, anchorX: centre(x, y).x, anchorY: centre(x, y).y, sizeFt: 5, ...over });
const putArea = async (over: Record<string, unknown> = {}) =>
  (await prisma.mapArea.create({ data: { mapId, authorId: ids.player, exact: true, label: 'Moonbeam', ...areaAt(12, 12), ...over } })).id;
const asDm = () => ({ campaignId, userId: ids.dm, role: 'GM' });
const done = <T extends { ok: boolean; error?: string }>(outcome: T): Extract<T, { ok: true }> => {
  if (!outcome.ok) throw new Error(outcome.error);
  return outcome as Extract<T, { ok: true }>;
};
async function until<T>(read: () => Promise<T | undefined | false | null>, what: string): Promise<T> {
  for (let i = 0; i < 100; i++) {
    const value = await read();
    if (value) return value;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`timed out waiting for ${what}`);
}

/** A hit of `actorTokenId` on the bandit that waits for its damage (`combat.damage`). */
async function waitingHit(actorTokenId: string): Promise<string> {
  const { eventId } = done(await requestCombat(getSocketInstance(), asDm(), {
    kind: 'attack', mapId, actorTokenId, targetTokenId: 'foe', roll: { expression: '1d1+49' }, damage: { expression: '1d1+4', parts: [{ expression: '1d1+4', type: 'slashing' }] }, stopAfterHit: true,
  }));
  await until(async () => ((await prisma.combatEvent.findUnique({ where: { id: eventId } }))?.data as { awaitsDamage?: boolean } | undefined)?.awaitsDamage, 'the hit to wait for its damage');
  return eventId;
}
/** A save the hero still owes. */
async function pendingSave(): Promise<string> {
  const id = randomUUID();
  await prisma.combatEvent.create({ data: { id, campaignId, data: toJson({
    id, kind: 'save', stage: 'rolled', groupId: null, actor: null, against: { kind: 'dc', dc: 10, ability: 'dex' }, round: null, turn: null, secret: false,
    createdAt: new Date().toISOString(), targets: [{ creature: { tokenId: 'hero', mapId, characterId: heroId, name: 'Fern' }, pending: true }],
  }) } });
  return id;
}

interface EventRow {
  event: string;
  what?: string;
  /** Whom the event is for, besides nobody else. */
  may: readonly Caller[];
  /** The payload names nothing of this campaign, so a DM elsewhere does it at their own table: taken, and nothing changes here. */
  atOwnTable?: true;
  /** Puts in place what the payload names, and gives the payload. */
  payload: () => unknown;
}
const OWN: readonly Caller[] = ['player', 'dm'];
const DM: readonly Caller[] = ['dm'];

const ROWS: EventRow[] = [
  // Areas
  { event: 'area:add', what: 'following the player\'s token', may: OWN, payload: () => ({ mapId, area: areaAt(5, 5, { followTokenId: 'hero' }) }) },
  { event: 'area:add', what: 'that blocks movement', may: DM, payload: () => ({ mapId, area: { shape: 'line', anchorX: 100, anchorY: 100, sizeFt: 20, widthFt: 5, blocksMovement: true } }) },
  { event: 'area:add', what: 'a trap with its DC', may: DM, payload: () => ({ mapId, area: areaAt(3, 3, { kind: 'trigger', hiddenFromPlayers: true, detectDc: 15 }) }) },
  { event: 'area:remove', may: OWN, payload: async () => ({ mapId, areaId: await putArea() }) },
  { event: 'area:remove', what: 'one of the DM\'s', may: DM, payload: async () => ({ mapId, areaId: await putArea({ authorId: ids.dm }) }) },
  { event: 'area.move', may: OWN, payload: async () => ({ mapId, areaId: await putArea(), to: centre(12, 10) }) },
  { event: 'area.move', what: 'held by the player\'s character, placed by the DM', may: OWN, payload: async () => ({ mapId, areaId: await putArea({ authorId: ids.dm, concentrationOf: heroId }), to: centre(12, 10) }) },
  { event: 'area.move', what: 'held by the player\'s character, placed by the other player', may: OWN, payload: async () => ({ mapId, areaId: await putArea({ authorId: ids.otherPlayer, concentrationOf: heroId }), to: centre(12, 10) }) },
  { event: 'area.move', what: 'for the DM alone', may: DM, payload: async () => ({ mapId, areaId: await putArea({ audience: 'GM' }), to: centre(12, 10) }) },
  { event: 'trigger.fire', may: DM, payload: async () => ({ mapId, areaId: await putArea({ kind: 'trigger', label: 'Glyph' }), tokenId: 'foe' }) },
  {
    event: 'trigger.resolve', may: DM,
    payload: async () => {
      const areaId = await putArea({ kind: 'trigger', label: 'Glyph', damage: '1d4', damageType: 'fire' });
      done(await fireTrigger(getSocketInstance(), { campaignId, role: 'GM' }, mapId, areaId, 'foe'));
      return { id: (await openTriggers(campaignId, mapId))[0].id, choice: 'skip' };
    },
  },

  // The turn economy
  { event: 'economy.use', may: OWN, payload: () => ({ tokenId: 'hero', action: 'disengage' }) },
  { event: 'economy.set', may: OWN, payload: () => ({ tokenId: 'hero', patch: { bonus: true } }) },
  { event: 'economy.set', what: 'surprised', may: DM, payload: () => ({ tokenId: 'hero', patch: { surprised: true } }) },
  { event: 'economy.set', what: 'the feet moved, counted by the server', may: DM, payload: async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { movement: 'auto' } } });
    return { tokenId: 'hero', patch: { movementFt: 0 } };
  } },
  { event: 'economy.equip', may: OWN, payload: () => ({ tokenId: 'hero', change: 'weapon' }) },

  // Contests
  { event: 'contest.start', may: OWN, payload: () => ({ tokenId: 'hero', targetTokenId: 'foe', mapId, kind: 'grapple' }) },
  { event: 'contest.roll', what: 'the attacker\'s side', may: OWN, payload: async () => {
    const { contest } = done(await startContest(getSocketInstance(), asDm(), { tokenId: 'hero', targetTokenId: 'foe', mapId, kind: 'grapple' }));
    return { contestId: contest.id, side: 'attacker', skill: 'athletics', expression: '1d20+2' };
  } },
  { event: 'contest.roll', what: 'the target\'s side', may: OWN, payload: async () => {
    const { contest } = done(await startContest(getSocketInstance(), asDm(), { tokenId: 'ally', targetTokenId: 'hero', mapId, kind: 'shove' }));
    return { contestId: contest.id, side: 'target', skill: 'acrobatics', expression: '1d20+2' };
  } },

  // A token moved by a spell
  { event: 'token.teleport', may: OWN, payload: () => ({ tokenId: 'hero', mapId, to: { x: 8, y: 5 }, spell: 'Misty Step' }) },
  { event: 'token.teleport', what: 'an enemy', may: DM, payload: () => ({ tokenId: 'foe', mapId, to: { x: 8, y: 5 }, spell: 'Misty Step' }) },
  { event: 'token.push', what: 'with no spell that grants it', may: DM, payload: () => ({ tokenId: 'foe', mapId, fromTokenId: 'hero', feet: 5, direction: 'away' }) },
  { event: 'token.push', what: 'where the table lets players push freely', may: OWN, payload: async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { rules: { playersPushFreely: true } } });
    return { tokenId: 'foe', mapId, fromTokenId: 'hero', feet: 5, direction: 'away' };
  } },

  // Combat events
  { event: 'combat.request', what: 'an attack', may: OWN, payload: () => ({ kind: 'attack', mapId, actorTokenId: 'hero', targetTokenId: 'foe', roll: { expression: '1d20+4' }, damage: { expression: '1d8+2' } }) },
  { event: 'combat.request', what: 'a save with a DC named', may: DM, payload: () => ({ kind: 'save', mapId, actorTokenId: 'hero', targetTokenIds: ['foe'], ability: 'dex', dc: 12, action: { name: 'Trick' } }) },
  { event: 'combat.request', what: 'a save with nobody behind it', may: DM, payload: () => ({ kind: 'save', mapId, actorTokenId: null, targetTokenIds: ['hero'], ability: 'dex', dc: 12 }) },
  { event: 'combat.save', may: OWN, payload: async () => ({ eventId: await pendingSave(), tokenId: 'hero', choice: 'roll' }) },
  { event: 'combat.damage', may: OWN, payload: async () => ({ eventId: await waitingHit('hero'), additions: [] }) },

  // Items
  { event: 'item.ammo.spend', may: OWN, payload: () => ({ characterId: heroId, weaponIndex: 0 }) },
  { event: 'item.ammo.recover', may: OWN, payload: () => ({ characterId: heroId }) },
  { event: 'item.charges.cast', may: OWN, payload: () => ({ characterId: heroId, itemIndex: 2, spell: 'Fireball' }) },
  { event: 'item.scroll.read', may: OWN, payload: () => ({ characterId: heroId, itemIndex: 3 }) },
  { event: 'item.use', may: OWN, payload: () => ({ characterId: heroId, itemIndex: 4 }) },
  { event: 'item.drunk', may: OWN, payload: () => ({ characterId: heroId, itemName: 'Potion of Healing' }) },
  { event: 'item.burning', may: OWN, payload: () => ({ characterId: heroId }) },
  // A question to the DM, who has nobody to ask.
  { event: 'item.identify.ask', may: ['player'], payload: () => ({ characterId: heroId, inventoryIndex: 4, name: 'Antitoxin' }) },

  // Checks and hiding
  { event: 'check.roll', may: OWN, payload: () => ({ tokenId: 'hero', skill: 'survival' }) },
  { event: 'check.roll', what: 'with its bonus named', may: DM, payload: () => ({ tokenId: 'hero', skill: 'survival', bonus: 20 }) },
  { event: 'check.answer', may: OWN, payload: async () => ({ requestId: await askedCheck(), creatureId: heroId }) },
  { event: 'check.answer', what: 'with its bonus named', may: DM, payload: async () => ({ requestId: await askedCheck(), creatureId: heroId, bonus: 20 }) },
  { event: 'stealth.roll', may: OWN, payload: () => ({ tokenId: 'hero' }) },
  { event: 'stealth.roll', what: 'with its bonus named', may: DM, payload: () => ({ tokenId: 'hero', bonus: 20 }) },
  { event: 'stealth.clear', may: OWN, payload: async () => {
    done(await rollStealth(getSocketInstance(), asDm(), { tokenId: 'hero' }));
    return { tokenId: 'hero' };
  } },
  { event: 'stealth.clear', what: 'every one', may: DM, atOwnTable: true, payload: () => ({}) },

  // A character's form
  { event: 'character.form.options', may: OWN, payload: () => ({ characterId: heroId }) },
  { event: 'character.form.start', may: OWN, payload: () => ({ characterId: heroId, creatureId: wolfId, source: { kind: 'feature' } }) },
  { event: 'character.form.start', what: 'by a spell', may: DM, payload: () => ({ characterId: heroId, creatureId: wolfId, source: { kind: 'spell', name: 'Polymorph' } }) },
  { event: 'character.form.revert', may: OWN, payload: () => ({ characterId: heroId }) },
  // Whoever reads the sheet whole: every member, for a player's character.
  { event: 'character.form.view', may: MEMBERS, payload: () => ({ characterId: heroId }) },
];

/** Events of these families that ask who may in another way: tested below. */
const BELOW = ['area:clear'];
const FAMILIES = /^(area[:.]|trigger\.|economy\.|contest\.|token\.(teleport|push)|combat\.|item\.|check\.|stealth\.|character\.form\.)/;

async function askedCheck(): Promise<string> {
  return done(await requestCheck(getSocketInstance(), asDm(), { targets: [{ tokenId: 'hero' }], check: { kind: 'ability', ability: 'str' } })).request.requestId;
}

/** Everything a refused event could have changed, as stored. */
async function stored(): Promise<string> {
  const of = { where: { campaignId }, orderBy: { id: 'asc' as const } };
  return JSON.stringify(await Promise.all([
    prisma.map.findUniqueOrThrow({ where: { id: mapId } }),
    prisma.mapArea.findMany({ where: { mapId }, orderBy: { id: 'asc' } }),
    prisma.character.findMany(of),
    prisma.activeEffect.findMany(of),
    prisma.combatEvent.findMany(of),
    prisma.diceRoll.count({ where: { campaignId } }),
    prisma.message.count({ where: { campaignId } }),
    prisma.triggerCard.findMany({ where: { campaignId }, orderBy: { id: 'asc' }, select: { id: true } }),
    // Held in memory: the fight, the open contests, the checks asked, the Stealth totals.
    Promise.resolve([getState(campaignId), openContests(campaignId, 'GM', undefined)]),
    openRollRequests(campaignId, 'GM', ids.dm),
    compareStealth(asDm(), {}),
  ]));
}

type Answer = { ok: boolean; error?: string } & Record<string, unknown>;
const ask = (caller: Caller, event: string, payload: unknown) => sockets[caller].timeout(10000).emitWithAck(event, payload) as Promise<Answer>;

/** What each member is sent from now on. */
function listen(): { heard: string[]; stop: () => void } {
  const heard: string[] = [];
  const stops = MEMBERS.map((who) => {
    // An `error` goes to who sent the event, with the refusal.
    const note = (event: string) => { if (event !== 'error' && event !== 'pong') heard.push(`${who}: ${event}`); };
    sockets[who].onAny(note);
    return () => sockets[who].offAny(note);
  });
  return { heard, stop: () => stops.forEach((s) => s()) };
}
/** Long enough for what the last change sent to have arrived. */
const quiet = () => new Promise((r) => setTimeout(r, 150));

beforeAll(async () => {
  for (const name of CALLERS) {
    ids[name] = (await prisma.user.create({ data: { email: `playerevents-${name}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: name } })).id;
  }
  campaignId = (await prisma.campaign.create({ data: { name: `Player events ${runId}`, ownerId: ids.dm, vibeSettings: {}, gameSystem: 'FIFTH_EDITION', status: 'ACTIVE' } })).id;
  elsewhereId = (await prisma.campaign.create({ data: { name: `Elsewhere ${runId}`, ownerId: ids.stranger, vibeSettings: {}, gameSystem: 'FIFTH_EDITION', status: 'ACTIVE' } })).id;
  const character = async (userId: string, name: string) => (await prisma.character.create({ data: { userId, campaignId, name, gameSystem: 'FIFTH_EDITION', npc: false, data: toJson(sheet(name)) } })).id;
  heroId = await character(ids.player, 'Fern');
  allyId = await character(ids.otherPlayer, 'Wren');
  await prisma.campaignMembership.createMany({ data: [
    { userId: ids.dm, campaignId, role: 'GM' as const, characterIds: [] },
    { userId: ids.player, campaignId, role: 'PLAYER' as const, characterIds: [heroId] },
    { userId: ids.otherPlayer, campaignId, role: 'PLAYER' as const, characterIds: [allyId] },
    { userId: ids.spectator, campaignId, role: 'SPECTATOR' as const, characterIds: [] },
    { userId: ids.stranger, campaignId: elsewhereId, role: 'GM' as const, characterIds: [] },
  ] });
  // The campaign's own spells, which a name finds before the instance's.
  await prisma.spellTemplate.createMany({ data: [
    { name: 'Fireball', level: 3, campaignId, classes: ['Sorcerer', 'Wizard'] },
    { name: 'Cure Wounds', level: 1, campaignId, classes: ['Bard', 'Cleric', 'Druid', 'Paladin', 'Ranger'] },
  ] });
  wolfId = (await prisma.creatureTemplate.create({ data: {
    name: `Wolf ${runId}`, gameSystem: 'FIFTH_EDITION', source: 'srd', challengeRating: '1/4', creatureType: 'Medium beast', size: { width: 1, height: 1 },
    statBlock: { ac: 13, hpMax: 11, speed: '40 ft.', abilities: { str: 12, dex: 15, con: 12, int: 3, wis: 12, cha: 6 } },
  } })).id;
  mapId = (await prisma.map.create({ data: {
    campaignId, name: 'Hall', imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none', width: 20, height: 20, gridSize: 50, fogEnabled: false, annotations: [], tokens: toJson(tokens()),
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });

  server = await createWsTestServer();
  sockets.nobody = await server.connectClient(await server.loginAs(ids.nobody));
  sockets.stranger = await server.connectAndAuth(await server.loginAs(ids.stranger), elsewhereId);
  for (const name of MEMBERS) sockets[name] = await server.connectAndAuth(await server.loginAs(ids[name]), campaignId);
});

beforeEach(async () => {
  // Every row sends more in a second than one user may, and no limit is what this file is about.
  jest.spyOn(RateLimiter.prototype, 'checkAll').mockReturnValue(true);
  clearOffers();
  clearRollRequests();
  clearStealth(campaignId);
  clearRammed();
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await prisma.mapArea.deleteMany({ where: { mapId } });
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { automation: {}, rules: {} } });
  for (const [id, name] of [[heroId, 'Fern'], [allyId, 'Wren']]) await prisma.character.update({ where: { id }, data: { data: toJson(sheet(name)) } });
  forgetSentOrders();
  setState(campaignId, { active: true, round: 1, currentTokenId: 'hero', turnId: 't1', combatants: [entry('hero', heroId), entry('ally', allyId), entry('foe'), entry('lurker')] });
});

afterEach(() => { jest.restoreAllMocks(); });

afterAll(async () => {
  for (const s of Object.values(sockets)) s?.disconnect();
  await server?.close();
  clearOffers();
  clearRollRequests();
  clearStealth(campaignId);
  clearState(campaignId);
  const mine = { campaignId: { in: [campaignId, elsewhereId] } };
  await prisma.activeEffect.deleteMany({ where: mine });
  await prisma.diceRoll.deleteMany({ where: mine });
  await prisma.combatEvent.deleteMany({ where: mine });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: mine });
  await prisma.character.deleteMany({ where: mine });
  await prisma.spellTemplate.deleteMany({ where: mine });
  await prisma.creatureTemplate.deleteMany({ where: { id: wolfId } });
  await prisma.campaign.deleteMany({ where: { id: { in: [campaignId, elsewhereId] } } });
  await prisma.user.deleteMany({ where: { id: { in: Object.values(ids) } } });
  await prisma.$disconnect();
});

it('has a row for every event of these families a player may send', () => {
  const guide = fs.readFileSync(path.resolve(__dirname, '../../../docs/WEBSOCKET_DOCUMENTATION.md'), 'utf8');
  const open = [...guide.matchAll(/^\| `([^`]+)` \| (?:GM and players|Any member) \|/gm)].map((m) => m[1]).filter((event) => FAMILIES.test(event));
  expect([...new Set([...ROWS.map((r) => r.event), ...BELOW])].sort()).toEqual([...new Set(open)].sort());
});

describe.each(ROWS.map((r) => [r.what ? `${r.event} (${r.what})` : r.event, r] as const))('%s', (_name, row) => {
  it('refuses everyone it is not for, changes nothing and tells nobody', async () => {
    const payload = await row.payload();
    await quiet();
    const { heard, stop } = listen();
    const before = await stored();
    const others = CALLERS.filter((c) => !row.may.includes(c));
    const answered: Record<string, boolean> = {};
    for (const caller of others) answered[caller] = (await ask(caller, row.event, payload)).ok;
    await quiet();
    stop();
    expect(answered).toEqual(Object.fromEntries(others.map((c) => [c, c === 'stranger' && row.atOwnTable === true])));
    expect(heard).toEqual([]);
    expect(await stored()).toBe(before);
  });

  it.each(row.may)('takes it from the %s', async (caller) => {
    expect(await ask(caller, row.event, await row.payload())).toMatchObject({ ok: true });
  });
});

describe('area:clear', () => {
  it('takes a player\'s own areas alone, every one for the DM, and none for anyone else', async () => {
    const all = [await putArea(), await putArea({ authorId: ids.otherPlayer }), await putArea({ authorId: ids.dm })];
    const left = async () => (await prisma.mapArea.findMany({ where: { mapId }, select: { id: true } })).map((a) => a.id).sort();
    for (const caller of ['nobody', 'stranger', 'spectator'] as const) {
      expect((await ask(caller, 'area:clear', { mapId })).ok).toBe(false);
      expect(await left()).toEqual([...all].sort());
    }
    expect((await ask('otherPlayer', 'area:clear', { mapId })).ok).toBe(true);
    expect(await left()).toEqual([all[0], all[2]].sort());
    expect((await ask('dm', 'area:clear', { mapId })).ok).toBe(true);
    expect(await left()).toEqual([]);
  });
});

describe('a creature kept from the players', () => {
  /** Each event naming a creature, by the id given. */
  const NAMING: Array<[string, (tokenId: string) => unknown]> = [
    ['economy.use', (tokenId) => ({ tokenId, action: 'dodge' })],
    ['economy.set', (tokenId) => ({ tokenId, patch: { bonus: true } })],
    ['economy.equip', (tokenId) => ({ tokenId, change: 'weapon' })],
    ['contest.start', (tokenId) => ({ tokenId, targetTokenId: 'hero', mapId, kind: 'grapple' })],
    ['contest.start', (tokenId) => ({ tokenId: 'hero', targetTokenId: tokenId, mapId, kind: 'grapple' })],
    ['token.teleport', (tokenId) => ({ tokenId, mapId, to: { x: 8, y: 8 }, spell: 'Misty Step' })],
    ['token.push', (tokenId) => ({ tokenId, mapId, fromTokenId: 'hero', feet: 5, direction: 'away' })],
    ['token.push', (tokenId) => ({ tokenId: 'foe', mapId, fromTokenId: tokenId, feet: 5, direction: 'away' })],
    ['area:add', (tokenId) => ({ mapId, area: areaAt(9, 9, { followTokenId: tokenId }) })],
    ['combat.request', (tokenId) => ({ kind: 'attack', mapId, actorTokenId: 'hero', targetTokenId: tokenId, roll: { expression: '1d20' } })],
    ['combat.request', (tokenId) => ({ kind: 'attack', mapId, actorTokenId: tokenId, targetTokenId: 'hero', roll: { expression: '1d20' } })],
    ['item.use', (tokenId) => ({ characterId: heroId, itemIndex: 4, targetTokenId: tokenId })],
    ['check.roll', (tokenId) => ({ tokenId, skill: 'survival' })],
    ['stealth.roll', (tokenId) => ({ tokenId })],
    ['stealth.clear', (tokenId) => ({ tokenId })],
  ];

  it.each(NAMING)('%s answers a player as for one that is not there', async (event, payload) => {
    const hidden = await ask('player', event, payload('lurker'));
    expect(hidden.ok).toBe(false);
    expect(hidden).toEqual(await ask('player', event, payload('nothing-there')));
  });
});

it('an area held by a sheet the player is not shown is refused as for an id that is nobody', async () => {
  const npc = await prisma.character.create({ data: { userId: ids.dm, campaignId, name: 'Mage', gameSystem: 'FIFTH_EDITION', npc: true, data: toJson(sheet('Mage')) } });
  const place = (concentrationOf: string) => ask('player', 'area:add', { mapId, area: areaAt(3, 3, { label: 'Moonbeam', concentrationOf }) });
  try {
    const kept = await place(npc.id);
    expect(kept.ok).toBe(false);
    expect(kept).toEqual(await place(randomUUID()));
    expect(await place(allyId)).toEqual({ ok: false, error: 'An area can be held only by your own character\'s concentration' });
  } finally {
    await prisma.character.delete({ where: { id: npc.id } });
  }
});

it('a creature the player is shown and does not play is refused as not theirs', async () => {
  const own = { ok: false, error: 'You can only act for your own token' };
  expect(await ask('player', 'economy.use', { tokenId: 'foe', action: 'dodge' })).toEqual(own);
  expect(await ask('player', 'contest.start', { tokenId: 'foe', targetTokenId: 'hero', mapId, kind: 'grapple' })).toEqual(own);
});

describe('a request for a map\'s areas', () => {
  it('is answered to members alone, without what the DM keeps', async () => {
    const shown = await putArea();
    const kept = await putArea({ audience: 'GM' });
    const sent = async (caller: Caller) => {
      let areas: string[] | null = null;
      const note = (state: { areas: Array<{ id: string }> }) => { areas = state.areas.map((a) => a.id).sort(); };
      sockets[caller].on('areas:state', note);
      sockets[caller].emit('areas:request', { mapId });
      await quiet();
      sockets[caller].off('areas:state', note);
      return areas;
    };
    expect(await sent('nobody')).toBeNull();
    expect(await sent('stranger')).toBeNull();
    for (const member of ['spectator', 'otherPlayer', 'player'] as const) expect(await sent(member)).toEqual([shown]);
    expect(await sent('dm')).toEqual([shown, kept].sort());
  });
});
