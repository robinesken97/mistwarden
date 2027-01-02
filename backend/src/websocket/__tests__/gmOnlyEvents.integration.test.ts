/**
 * Every live-table event that is the GM's alone refuses a player and a
 * spectator: they are told no, nobody else hears of it, and nothing is
 * stored.
 *
 * The events are those the WebSocket guide's event table marks "GM only".
 * That table is generated from the handlers and checked against them by
 * scripts/websocket-events.py, so an event the handlers make the GM's alone
 * appears here, and this file fails until it has a payload below.
 *
 * The payloads name real things (the map, a wall, a light, a combatant), and
 * the GM sending each of them is shown to reach the table, so a refusal is
 * the role check and not a payload the handler would refuse from anyone. The
 * DM of another campaign holds the role too, so they send each of them as well:
 * what the payload names is another table's, and stays as it was.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { toJson } from '../../utils/prisma-json';
import { createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { createWsTestServer, waitForEvent, expectNoEvent, type WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { lastingEntry } from '../../utils/rules/effects/lasting';
import { setState as putState, getState, clearState, type CombatantEntry } from '../initiativeState';
import { forgetSentOrders } from '../../services/initiative';
import { getSocketInstance } from '../utils';
import { clearTurnings, openTurnCards, turnUndead } from '../../services/turnUndead';
import { tellDeath } from '../../services/deathNotice';
import { tellCurses } from '../../services/itemCurses';
import { tellSecretsChanged } from '../../services/itemSecrets';
import { writeChase, type HeldChase } from '../../services/chaseState';
import { clearEventPrompts } from '../../services/eventPrompts';
import { clearRollRequests, openRollRequests, requestCheck } from '../../services/rollRequests';
import { RateLimiter } from '../shared';

/** A fight put in place without a send: what each was sent before says nothing of it. */
const setState: typeof putState = (...of) => { forgetSentOrders(); putState(...of); };

jest.setTimeout(30000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let campaignId: string;
/** A campaign of another DM, who has no seat at the first. */
let elsewhereId: string;
let mapId: string;
const userIds: string[] = [];
const cookies: Record<'GM' | 'PLAYER' | 'SPECTATOR' | 'STRANGER', string> = { GM: '', PLAYER: '', SPECTATOR: '', STRANGER: '' };

const wallId = randomUUID();
const lightId = randomUUID();
const tokenA = randomUUID();
const tokenB = randomUUID();
/** On the map and not in the fight, so the GM can add it. */
const tokenC = randomUUID();
/** On the token layer, so the player is sent it: the target of the combat events below. */
const tokenD = randomUUID();
/** A player's proposed effect waiting for the GM, made fresh before each test (the GM's accept uses it up). */
let pendingEffectId = '';
let geasId = '';
/** A cleric's token, and the card of its Turn Undead that waits for the GM (services/turnUndead.ts), made fresh before each test. */
const tokenE = randomUUID();
/** Rides token D. */
const tokenF = randomUUID();
let clericId = '';
let turnCardId = '';
/** A check asked of token D (services/rollRequests.ts) that waits for its roll, made fresh before each test. */
let checkId = '';
/** A hidden trap (services/trapDetection.ts), made fresh before each test. */
const trapId = randomUUID();
/** A disease on token C for affliction.advance, made fresh before each test. */
let afflictionRowId = '';
/** Combat events (services/combatEvents.ts), made fresh before each test: one waiting for a save (combat.resolve), one resolved (combat.apply), each on token D. */
const waitingEventId = randomUUID();
const resolvedEventId = randomUUID();
const sparedEventId = randomUUID();
const appliedEventId = randomUUID();
/** The player's character with one lasting change (services/lastingChanges.ts), as before each test. */
let characterId = '';
const lasting = lastingEntry({ kind: 'hpMax', reduceBy: 2 }, { id: randomUUID(), source: 'Wraith', ends: 'removeCurse', givenAt: '2026-12-21T10:00:00.000Z' });
const playerSheet = () => toJson({ characterName: 'Aria', hp: { current: 10, maximum: 20, temporary: 0 }, activeEffects: [lasting] });
const wall = { id: wallId, x1: 100, y1: 100, x2: 200, y2: 100, type: 'wall' };
/** A door with a mundane lock, for Knock: players are sent it as a closed door. */
const lockedDoorId = randomUUID();
const lockedDoor = { id: lockedDoorId, x1: 300, y1: 100, x2: 400, y2: 100, type: 'door-locked', lockDc: 15 };
/** A secret door (services/trapDetection.ts noticeDoor): players are sent it as a wall. */
const secretDoorId = randomUUID();
const secretDoor = { id: secretDoorId, x1: 500, y1: 100, x2: 600, y2: 100, type: 'door-locked', secret: true, findDc: 15 };
const light = { id: lightId, x: 300, y: 300, brightRadius: 2, dimRadius: 4, color: '#ffcc66', enabled: true };
const token = (id: string) => ({ id, name: id, x: 1, y: 1, size: 1, imageUrl: '', type: 'npc', visible: true });
/** Token B is a stat block creature with legendary actions, for the GM's own creature events. */
const creatureB = () => ({
  ...token(tokenB),
  // The scene is its lair, with one effect to roll (services/regionalEffects.ts).
  creatureState: { lair: true },
  statBlock: {
    regionalEffects: [{ name: 'Sour wells', description: 'For 1d4 days.' }],
    ac: 10, speed: '30 ft.', abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    legendaryDescription: 'The creature can take 3 legendary actions, choosing from the options below.',
    legendaryActions: [{ name: 'Detect', description: 'The creature makes a Wisdom (Perception) check.' }],
  },
});
/** Token C is an undead that running water harms, beside the cleric. */
const undeadC = () => ({
  ...token(tokenC), layer: 'token', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, hp: { current: 9, max: 9, temp: 0 },
  statBlock: { creatureType: 'Medium undead', traits: [{ name: 'Vampire Weaknesses', description: 'SRD 5.1' }] },
});
const clericE = () => ({ ...token(tokenE), type: 'player', layer: 'token', position: { x: 2, y: 1 }, size: { width: 1, height: 1 }, characterId: clericId });
const entry = (tokenId: string, initiative: number): CombatantEntry => ({
  tokenId, mapId, name: tokenId, imageUrl: '', initiative, hp: null, type: 'npc', disposition: null, characterId: null,
});

/** What the map holds at the start of every test, with one drawing (below). */
const MAP_CONTENTS = {
  tokens: toJson([token(tokenA), creatureB(), undeadC()]),
  wallSegments: toJson([wall, lockedDoor, secretDoor]),
  lights: toJson([light]),
  fogData: Prisma.DbNull,
};

/** A chase (services/chase.ts) put in place before each test: token A, the player's, flees from token B, and something on the chase's table waits for A. */
const [fleeingId, huntingId, stepId, chaseTableId] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
const taking = (id: string, tokenId: string, side: 'flees' | 'follows') => ({ id, side, tokenId, characterId: null, name: tokenId, state: 'in', initiative: null, speeds: {}, speed: { kind: 'walk', feet: 30, byHand: true }, freeSprints: 3, sprints: 0, turn: { moved: 0, sprints: 0, lost: 0 }, exhaustion: 0 });
const chase = () => ({ back: [], dropped: 0, now: {
  id: randomUUID(), round: 1, participants: [taking(fleeingId, tokenA, 'flees'), taking(huntingId, tokenB, 'follows')], distances: [{ flees: fleeingId, follows: huntingId, feet: 60 }],
  currentId: fleeingId, turnId: randomUUID(), steps: [{ id: stepId, kind: 'hazard', for: fleeingId, coming: true, text: 'A cart', cost: { feet: 5 } }], tableId: chaseTableId,
} }) as unknown as HeldChase;

/** One payload per GM-only event, naming things that exist. */
const PAYLOADS: Record<string, () => unknown> = {
  'affliction.advance': () => ({ id: afflictionRowId, result: 'failure' }),
  'affliction.apply': () => ({ affliction: 'sewer-plague', targets: [{ tokenId: tokenB }] }),
  'atmosphere.audio.set': () => ({ assetId: null }),
  'atmosphere.control': () => ({ action: 'volume', value: 0.3 }),
  'breath.out': () => ({ tokenId: tokenB }),
  'character.lasting.end': () => ({ characterId, id: lasting.id }),
  'character.lasting.give': () => ({ characterId, change: { kind: 'hpMax', reduceBy: 1 }, source: 'Vampire bite', ends: 'manual' }),
  'chase.add': () => ({ participants: [{ tokenId: tokenC, side: 'follows' }], distance: 90 }),
  'chase.complication': () => ({ total: 1 }),
  'chase.edit': () => ({ participantId: fleeingId, patch: { state: 'caught' } }),
  'chase.end': () => ({}),
  'chase.escape': () => ({ participantId: fleeingId }),
  'chase.remove': () => ({ participantId: huntingId }),
  'chase.settle': () => ({ stepId, skip: true }),
  'chase.start': () => ({ participants: [{ tokenId: tokenA, side: 'flees' }, { tokenId: tokenB, side: 'follows' }], distance: 60 }),
  'dice.clearHistory': () => undefined,
  'door.knock': () => ({ mapId, doorId: lockedDoorId }),
  'door.notice': () => ({ mapId, wallId: secretDoorId }),
  'drawing:clear': () => ({ mapId, layer: 'MARKUP' }),
  'check.close': () => ({ requestId: checkId }),
  'check.request': () => ({ targets: [{ tokenId: tokenD }], check: { kind: 'ability', ability: 'str' } }),
  'combat.apply': () => ({ eventId: resolvedEventId }),
  'combat.resolve': () => ({ eventId: waitingEventId }),
  'combat.spare': () => ({ eventId: sparedEventId, tokenId: tokenD, on: true }),
  'combat.undo': () => ({ eventId: appliedEventId }),
  'condition.source': () => ({ tokenId: tokenB, condition: 'frightened', sourceTokenId: null }),
  'effect.accept': () => ({ id: pendingEffectId }),
  'effect.defied': () => ({ id: geasId }),
  'effect.hide': () => ({ id: pendingEffectId, hidden: false }),
  'encounter.dismiss': () => ({ encounterId: randomUUID() }),
  'encounter.join': () => ({ mapId, tokenIds: [tokenD] }),
  'encounter.reset': () => ({}),
  'encounter.start': () => ({ mapId, tokenIds: [tokenD] }),
  'event.prompt.close': () => ({ id: randomUUID() }),
  'exploration:reset': () => ({ mapId }),
  'fog:operation': () => ({ mapId, operation: { op: 'reveal_all' } }),
  'initiative.add': () => ({ tokenId: tokenC, mapId }),
  'initiative.ask.all': () => ({}),
  'initiative.end': () => undefined,
  'initiative.lair.set': () => ({ tokenId: tokenB, inLair: true }),
  'lair.regional.get': () => ({ mapId }),
  'lair.regional.roll': () => ({ mapId, tokenId: tokenB, effect: 0, roll: 0 }),
  'initiative.lair.use': () => ({ tokenId: tokenB, action: 'Soot falls' }),
  'initiative.next': () => undefined,
  'initiative.nextRound': () => undefined,
  'initiative.previous': () => undefined,
  'initiative.remove': () => ({ tokenId: tokenA }),
  'initiative.reorder': () => ({ orderedTokenIds: [tokenB, tokenA] }),
  'initiative.set': () => ({ tokenId: tokenA, mapId, value: 20 }),
  'initiative.rollGroup': () => ({ mapId, tokenIds: [tokenA, tokenB] }),
  'initiative.start': () => undefined,
  'light:add': () => ({ mapId, light: { ...light, id: randomUUID() } }),
  'light:remove': () => ({ mapId, lightId }),
  'light:update': () => ({ mapId, light: { ...light, brightRadius: 3, dimRadius: 6 } }),
  'lights:replace': () => ({ mapId, lights: [] }),
  'map.change': () => ({ mapId }),
  'ready.fire': () => ({ tokenId: tokenA }),
  'spirit_layer.style_change': () => ({ style: 'ethereal' }),
  'spirit_layer.toggle': () => ({ visible: true }),
  'spirit_layer.token.toggle': () => ({ mapId, tokenId: tokenA, visible: false }),
  'stealth.ask.party': () => ({}),
  'antimagic.list': () => ({}),
  'stealth.compare': () => ({}),
  'stealth.roll.group': () => ({ tokenIds: [tokenA] }),
  'surprise.suggest': () => ({}),
  'time.pass': () => ({ minutes: 1 }),
  'token.creature.get': () => ({ mapId, tokenId: tokenB }),
  'token.fact.share': () => ({ mapId, tokenId: tokenD, fact: { kind: 'ac' }, shared: true }),
  'token.facts.get': () => ({ mapId, tokenId: tokenB }),
  'token.creature.update': () => ({ mapId, tokenId: tokenB, legendary: { spend: 'Detect' } }),
  'travel.pace.clear': () => ({}),
  'token.damage': () => ({ mapId, tokenId: tokenC, parts: [{ amount: 1, type: 'fire' }] }),
  'trap.disarm': () => ({ areaId: trapId, tokenId: tokenA, total: 20, how: 'tools' }),
  'trap.notice': () => ({ areaId: trapId }),
  'trap.sense': () => ({ tokenId: tokenA }),
  'trap.state': () => ({ areaId: trapId, disabled: true }),
  'token.fall': () => ({ mapId, tokenId: tokenA, feet: 10 }),
  'token.unseat': () => ({ mapId, tokenId: tokenF }),
  'undead.turn.resolve': () => ({ id: turnCardId, choice: 'skip' }),
  'undead.weakness': () => ({ mapId, tokenId: tokenC, weakness: 'runningWater' }),
  'vibe.update': () => ({ period: 'night' }),
  'wall:add': () => ({ mapId, segment: { ...wall, id: randomUUID(), x2: 250 } }),
  'wall:remove': () => ({ mapId, segmentId: wallId }),
  'walls:replace': () => ({ mapId, segments: [] }),
  'wall.damage': () => ({ mapId, wallId: lockedDoorId, parts: [{ amount: 3, type: 'bludgeoning' }] }),
  'wall.dismiss': () => ({ strikeId: randomUUID() }),
};

/**
 * What a player hears when the GM sends each payload. Every GM-only event is
 * here, so a payload that the handler refuses from the GM too fails below.
 */
const REACHES_TABLE_AS: Record<string, string> = {
  'affliction.advance': 'effects.state',
  'affliction.apply': 'effects.state',
  'atmosphere.audio.set': 'atmosphere.audio.updated',
  'atmosphere.control': 'atmosphere.state',
  'character.lasting.end': 'character.updated',
  'character.lasting.give': 'character.updated',
  ...Object.fromEntries(['add', 'complication', 'edit', 'end', 'escape', 'remove', 'settle', 'start'].map((what) => [`chase.${what}`, 'chase.state'])),
  'dice.clearHistory': 'dice.historyCleared',
  'drawing:clear': 'drawings:cleared',
  // Token D is the player's too: its player is sent the prompt, and told that it is over.
  'check.close': 'check.over',
  'check.request': 'check.prompt',
  'token.fall': 'effects.state',
  'token.unseat': 'map.changed',
  'stealth.ask.party': 'check.prompt',
  'combat.apply': 'combat.event',
  'combat.resolve': 'combat.event',
  'combat.spare': 'combat.event',
  'combat.undo': 'combat.event',
  'condition.source': 'effects.state',
  'effect.accept': 'effects.state',
  'effect.hide': 'effects.state',
  'exploration:reset': 'exploration:state',
  'fog:operation': 'fog:cells',
  'encounter.join': 'initiative.state',
  'encounter.start': 'initiative.state',
  'initiative.add': 'initiative.state',
  'initiative.end': 'initiative.state',
  'initiative.next': 'initiative.state',
  'initiative.nextRound': 'initiative.state',
  'initiative.previous': 'initiative.state',
  'initiative.remove': 'initiative.state',
  'initiative.reorder': 'initiative.state',
  'initiative.set': 'initiative.state',
  'initiative.rollGroup': 'initiative.state',
  'initiative.start': 'initiative.state',
  'light:add': 'light:added',
  'light:remove': 'light:removed',
  'light:update': 'light:updated',
  'lights:replace': 'lights:replaced',
  'map.change': 'map.changed',
  // Before spirit_layer.toggle, which leaves the player on a plane without tokens.
  'token.fact.share': 'map.changed',
  // Token A is the player's and has readied an action (beforeEach): its player gets the reaction card.
  'ready.fire': 'reaction.offer',
  'spirit_layer.style_change': 'spirit_layer.style_changed',
  'spirit_layer.toggle': 'spirit_layer.toggled',
  'spirit_layer.token.toggle': 'map.changed',
  'time.pass': 'effects.state',
  'token.damage': 'map.changed',
  'undead.weakness': 'map.changed',
  'vibe.update': 'vibe.updated',
  'wall:add': 'wall:added',
  'wall:remove': 'wall:removed',
  'walls:replace': 'walls:replaced',
};

/**
 * GM-only events the table never hears of: the GM's own view and change of a
 * stat block creature's state (handlers/creatureCombat.ts), which no player is
 * ever sent, and Knock on a locked door, which players were sent as closed
 * before and still see closed after (services/doorLocks.ts), who notices a
 * hidden creature or would be surprised (services/stealth.ts), and a Turn
 * Undead card let pass (services/turnUndead.ts), a stat block creature out of breath (services/suffocating.ts), what the DM asks and changes of a trap the players do not have
 * or of a secret door (services/trapDetection.ts), and which creature is in its lair and what the lair did (services/lairTurn.ts, regionalEffects.ts), what of a stat block may be shared (services/sharedFacts.ts), and the pace the group travelled at (services/travelPace.ts). Answered to the
 * GM and sent to the GM's pages alone.
 */
const GM_ALONE = ['antimagic.list', 'effect.defied', 'wall.damage', 'wall.dismiss', 'breath.out', 'door.knock', 'door.notice', 'encounter.dismiss', 'encounter.reset', 'event.prompt.close', 'initiative.ask.all', 'initiative.lair.set', 'initiative.lair.use', 'stealth.compare', 'stealth.roll.group', 'surprise.suggest', 'token.creature.get', 'token.creature.update', 'undead.turn.resolve', 'trap.disarm', 'trap.notice', 'trap.sense', 'trap.state', 'travel.pace.clear', 'lair.regional.get', 'lair.regional.roll', 'token.facts.get'];

/** What the guide's event table marks "GM only". */
function gmOnlyInGuide(): string[] {
  const guide = fs.readFileSync(path.resolve(__dirname, '../../../docs/WEBSOCKET_DOCUMENTATION.md'), 'utf8');
  return [...guide.matchAll(/^\| `([^`]+)` \| GM only \|/gm)].map((m) => m[1]);
}

/** Everything the refusals could have changed, as stored. */
async function snapshot(): Promise<string> {
  const [campaign, map, rolls, drawings, events, character] = await Promise.all([
    prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } }),
    prisma.map.findUniqueOrThrow({ where: { id: mapId } }),
    prisma.diceRoll.count({ where: { campaignId } }),
    prisma.mapDrawing.count({ where: { mapId } }),
    prisma.combatEvent.findMany({ where: { campaignId }, orderBy: { id: 'asc' }, select: { id: true, data: true } }),
    prisma.character.findUniqueOrThrow({ where: { id: characterId } }),
  ]);
  return JSON.stringify({ character, campaign, map, rolls, drawings, events, combat: getState(campaignId), checks: await openRollRequests(campaignId, 'GM', userIds[0]), chase: await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { chase: true } }) });
}

/** Who is at the table, sent as sockets join; not anyone's action. */
const PRESENCE = new Set(['user.joined', 'user.left', 'presence.state']);

/** A joined socket. This file joins more often than one user may in a short while: on a fast machine a join waits for its turn. */
async function join(cookie: string, into = campaignId): Promise<ClientSocket> {
  for (let tries = 0; ; tries++) {
    try {
      return await server.connectAndAuth(cookie, into);
    } catch (error) {
      if (tries >= 20 || !/Too many attempts to join/.test(String(error))) throw error;
      await new Promise((r) => setTimeout(r, 500));
    }
  }
}

/** Every event a socket receives from now on, presence aside. */
function record(client: ClientSocket): string[] {
  const heard: string[] = [];
  client.onAny((event: string) => {
    if (!PRESENCE.has(event)) heard.push(event);
  });
  return heard;
}

beforeAll(async () => {
  const roles = ['GM', 'PLAYER', 'SPECTATOR'] as const;
  const users = await Promise.all(
    roles.map((role) =>
      prisma.user.create({ data: { email: `dmonly-${role}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: role } })
    )
  );
  userIds.push(...users.map((u) => u.id));
  campaignId = (await prisma.campaign.create({ data: { name: `GM only ${runId}`, ownerId: users[0].id, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
  await prisma.campaignMembership.createMany({
    data: roles.map((role, i) => ({ userId: users[i].id, campaignId, role, characterIds: [] })),
  });
  characterId = (await prisma.character.create({ data: { userId: users[1].id, campaignId, name: 'Aria', gameSystem: 'FIFTH_EDITION', data: playerSheet() } })).id;
  clericId = (await prisma.character.create({
    data: { userId: users[0].id, campaignId, name: 'Cleric', gameSystem: 'FIFTH_EDITION', data: { class: 'Cleric', level: 2, hp: { maximum: 9, current: 9, temporary: 0 } } },
  })).id;
  mapId = (await prisma.map.create({
    data: {
      campaignId, name: 'GM only', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x',
      width: 20, height: 20, gridSize: 50, annotations: [], fogEnabled: true,
      ...MAP_CONTENTS,
    },
  })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });

  const stranger = await prisma.user.create({ data: { email: `dmonly-STRANGER-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: 'STRANGER' } });
  userIds.push(stranger.id);
  elsewhereId = (await prisma.campaign.create({ data: { name: `Elsewhere ${runId}`, ownerId: stranger.id, vibeSettings: {} } })).id;
  await prisma.campaignMembership.create({ data: { userId: stranger.id, campaignId: elsewhereId, role: 'GM', characterIds: [] } });

  server = await createWsTestServer();
  for (const [i, role] of roles.entries()) cookies[role] = await server.loginAs(users[i].id);
  cookies.STRANGER = await server.loginAs(stranger.id);
});

beforeEach(async () => {
  // Every case joins anew: more joins in ten seconds than one user is allowed, and no limit is what this file is about.
  jest.spyOn(RateLimiter.prototype, 'checkAll').mockReturnValue(true);
  // Token A is the player's, for the reaction card ready.fire offers.
  await prisma.map.update({ where: { id: mapId }, data: { ...MAP_CONTENTS, tokens: toJson([{ ...token(tokenA), controlledBy: userIds[1], layer: 'token', position: { x: 5, y: 5 }, size: { width: 1, height: 1 } }, creatureB(), undeadC(), clericE(), { ...token(tokenD), controlledBy: userIds[1], layer: 'token', position: { x: 3, y: 3 } }, { ...token(tokenF), layer: 'token', position: { x: 8, y: 8 }, size: { width: 1, height: 1 }, mountedOn: tokenD }]) } });
  // One drawing for everyone, which only the GM may clear.
  await prisma.mapDrawing.deleteMany({ where: { mapId } });
  await prisma.mapDrawing.create({ data: { mapId, authorId: null, kind: 'line', color: '#1a1a1a', width: 2, points: [[0, 0], [50, 50]] } });
  await prisma.mapArea.deleteMany({ where: { mapId } });
  await prisma.mapArea.create({ data: { id: trapId, mapId, authorId: userIds[0], shape: 'cube', anchorX: 525, anchorY: 525, sizeFt: 5, kind: 'trigger', hiddenFromPlayers: true, detectDc: 15, disableDc: 15 } });
  await prisma.campaignTable.deleteMany({ where: { campaignId } });
  await prisma.campaignTable.create({ data: { id: chaseTableId, campaignId, name: 'In the way', die: 'd4', rows: toJson([{ from: 1, to: 4, text: 'A cart' }]) } });
  await writeChase(campaignId, chase());
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  pendingEffectId = (await prisma.activeEffect.create({
    data: { campaignId, targetTokenId: tokenA, pending: true, effect: { name: 'Bane', source: { kind: 'spell', name: 'Bane' }, modifiers: [] } },
  })).id;
  geasId = (await prisma.activeEffect.create({
    data: { campaignId, targetTokenId: tokenA, effect: { name: 'Geas', source: { kind: 'spell', name: 'Geas' }, modifiers: [] } },
  })).id;
  await prisma.character.update({ where: { id: characterId }, data: { data: playerSheet() } });
  afflictionRowId = (await prisma.activeEffect.create({
    data: { campaignId, targetTokenId: tokenC, hidden: true, effect: { name: 'Sewer Plague', source: { kind: 'condition', name: 'Sewer Plague', id: 'aff:sewer-plague;x=1' }, modifiers: [] } },
  })).id;
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  const combatEvent = (id: string, stage: string, target: object) => ({
    id, kind: 'save', stage, groupId: null, actor: null, against: { kind: 'dc', dc: 10, ability: 'dex' }, round: null, turn: null, secret: false,
    createdAt: new Date().toISOString(), targets: [{ creature: { tokenId: tokenD, mapId, name: tokenD }, ...target }],
  });
  await prisma.combatEvent.createMany({ data: [
    { id: waitingEventId, campaignId, data: combatEvent(waitingEventId, 'rolled', { pending: true }) },
    { id: resolvedEventId, campaignId, data: combatEvent(resolvedEventId, 'resolved', { outcome: 'fail', damage: { amount: 0, applied: false, defenses: [] } }) },
    { id: sparedEventId, campaignId, data: { ...combatEvent(sparedEventId, 'resolved', { outcome: 'fail' }), spares: 2 } },
    { id: appliedEventId, campaignId, data: combatEvent(appliedEventId, 'applied', { outcome: 'fail', damage: { amount: 1, applied: true, defenses: [] } }) },
  ] });
  // What it changed (services/appliedChanges.ts), for the undo.
  await prisma.appliedChange.create({ data: { campaignId, eventId: appliedEventId, kind: 'token', rowId: tokenA, mapId, change: { differences: [] } } });
  clearState(campaignId);
  setState(campaignId, { active: true, round: 1, currentTokenId: tokenA, combatants: [
    { ...entry(tokenA, 15), economy: { action: true, bonus: false, reaction: false, movementFt: 0, readied: { trigger: 'When the door opens' } } },
    entry(tokenB, 10),
  ], lairs: { [tokenB]: {} }, lairRound: 1 });
  clearTurnings();
  await turnUndead(getSocketInstance(), { campaignId, userId: userIds[0], role: 'GM' }, { mapId, tokenId: tokenE }, () => {});
  turnCardId = openTurnCards(campaignId, 'GM')[0].id!;
  clearRollRequests();
  const asked = await requestCheck(getSocketInstance(), { campaignId, userId: userIds[0], role: 'GM' }, { targets: [{ tokenId: tokenD }], check: { kind: 'ability', ability: 'str' } });
  if (!asked.ok) throw new Error(asked.error);
  checkId = asked.request.requestId;
});

afterAll(async () => {
  await server.close();
  clearTurnings();
  clearRollRequests();
  clearState(campaignId);
  clearState(elsewhereId);
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: { in: [campaignId, elsewhereId] } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.$disconnect();
});

it('has a payload for every event the guide marks DM only, and none for any other', () => {
  expect(Object.keys(PAYLOADS).sort()).toEqual(gmOnlyInGuide().sort());
});

it('knows what the table hears from the DM for every one of those events', () => {
  expect([...Object.keys(REACHES_TABLE_AS), ...GM_ALONE].sort()).toEqual(Object.keys(PAYLOADS).sort());
});

describe.each(['PLAYER', 'SPECTATOR'] as const)('a %s', (role) => {
  it('is refused every DM-only event, and nobody else hears of it or sees it stored', async () => {
    const gm = await join(cookies.GM);
    const otherRole = role === 'PLAYER' ? 'SPECTATOR' : 'PLAYER';
    const other = await join(cookies[otherRole]);
    const sender = await join(cookies[role]);
    const heardByGm = record(gm);
    const heardByOther = record(other);
    const before = await snapshot();

    const notRefused: string[] = [];
    for (const [event, payload] of Object.entries(PAYLOADS)) {
      const told = waitForEvent<{ message: string }>(sender, 'error', 2000).then(() => true, () => false);
      sender.emit(event, payload());
      if (!(await told)) notRefused.push(event);
    }
    // Long enough for a broadcast that a refusal let through to arrive.
    await expectNoEvent(gm, 'never-sent', 400);

    expect(notRefused).toEqual([]);
    expect(heardByGm).toEqual([]);
    expect(heardByOther).toEqual([]);
    expect(await snapshot()).toBe(before);

    for (const client of [gm, other, sender]) client.disconnect();
  });
});

describe.each([['the DM of another campaign', true], ['someone signed in who has joined no campaign', false]] as const)('%s', (_who, joined) => {
  it('changes nothing with any DM-only event, is told nothing of this table, and nobody at it hears of it', async () => {
    const gm = await join(cookies.GM);
    const player = await join(cookies.PLAYER);
    const sender = joined ? await join(cookies.STRANGER, elsewhereId) : await server.connectClient(cookies.STRANGER);
    const heardByGm = record(gm);
    const told: string[] = [];
    sender.onAny((event: string, payload: unknown) => told.push(`${event} ${JSON.stringify(payload)}`));
    // Who knows of a creature in the chase is kept as they are first sent it: now, not as some write has the map looked at again.
    const chaseSent = waitForEvent(player, 'chase.state');
    player.emit('chase.request_state');
    await chaseSent;
    const ofTheTable = async () => JSON.stringify([
      await snapshot(),
      await prisma.activeEffect.findMany({ where: { campaignId }, orderBy: { id: 'asc' } }),
      await prisma.mapArea.findMany({ where: { mapId }, orderBy: { id: 'asc' } }),
      openTurnCards(campaignId, 'GM'),
    ]);
    const before = await ofTheTable();
    const heardByPlayer = record(player);

    for (const [event, payload] of Object.entries(PAYLOADS)) {
      const sent = payload();
      // `failed` says back which of the tokens the sender named is not on their own map: no news to them, any other id would be.
      const named = (id: unknown) => typeof id === 'string' && JSON.stringify(sent).includes(id);
      const news = (key: string, value: unknown) => (key === 'failed' && Array.isArray(value) ? value.map((f: { tokenId?: unknown; error?: unknown }) => (named(f.tokenId) ? f.error : f)) : value);
      sender.emit(event, sent, (answer: unknown) => told.push(`${event} answered ${JSON.stringify(answer, news)}`));
      // One at a time, so that what each sets going is done before the next.
      await new Promise((r) => setTimeout(r, 40));
    }
    await expectNoEvent(gm, 'never-sent', 400);

    expect(heardByGm).toEqual([]);
    expect(heardByPlayer).toEqual([]);
    expect(await ofTheTable()).toBe(before);
    // An event about no creature or map of this table, such as the time of day, is done at the sender's own.
    const ids = [campaignId, mapId, tokenA, tokenB, tokenC, tokenD, tokenE, trapId, lightId, wallId, lockedDoorId, secretDoorId, characterId, clericId, ...userIds.slice(0, 3)];
    expect(told.filter((line) => ids.some((id) => line.includes(id)))).toEqual([]);
    // Each was sent and read: the handlers answer or refuse most of them.
    expect(told.length).toBeGreaterThan(20);

    for (const client of [gm, player, sender]) client.disconnect();
  });
});

describe('the DM, sending the same payloads', () => {
  /** These make a fight ready and are refused in one that runs. Nobody in it is a player's, so nobody is asked to roll. */
  const beforeTheFight = (event: string) => {
    if (event === 'encounter.start' || event === 'initiative.ask.all') setState(campaignId, { ...getState(campaignId), active: false });
  };
  let gm: ClientSocket;
  let player: ClientSocket;

  beforeEach(async () => {
    gm = await join(cookies.GM);
    player = await join(cookies.PLAYER);
  });

  afterEach(() => {
    gm.disconnect();
    player.disconnect();
  });

  it.each(Object.entries(REACHES_TABLE_AS))('%s reaches the table as %s, with no error', async (event, broadcast) => {
    // The fight stands at its first turn, which has none before it.
    if (event === 'initiative.previous') setState(campaignId, { ...getState(campaignId), currentTokenId: tokenB });
    // Asks characters with a sheet alone.
    if (event === 'stealth.ask.party') await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([{ ...token(tokenD), controlledBy: userIds[1], characterId, layer: 'token' }]) } });
    // Of a creature the player is sent, as only their own copy of the map tells them (changedOnly.ts).
    if (event === 'token.fact.share') await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([{ ...token(tokenD), controlledBy: userIds[1], layer: 'token', position: { x: 5, y: 5 }, size: { width: 1, height: 1 }, statBlock: { ac: 12 } }]) } });
    beforeTheFight(event);
    if (event === 'chase.start') { await writeChase(campaignId, null); clearState(campaignId); }
    // Nobody is told of the end of a chase they were sent nothing of.
    if (event === 'chase.end') { const told = waitForEvent(player, 'chase.state'); player.emit('chase.request_state'); await told; }
    // Whichever comes first: the table hearing it, or the GM being told no.
    const outcome = new Promise<string>((resolve) => {
      const timer = setTimeout(() => resolve('neither'), 3000);
      player.once(broadcast, () => { clearTimeout(timer); resolve(broadcast); });
      gm.once('error', (e: { message?: unknown }) => { clearTimeout(timer); resolve(`error: ${String(e?.message)}`); });
    });
    gm.emit(event, PAYLOADS[event]());
    expect(await outcome).toBe(broadcast);
  });

  /** A hit on the door that the DM has still to put on: the campaign leaves damage to them. */
  const hitThatWaits = async () => {
    const struck = waitForEvent<{ strikeId: string }>(gm, 'wall.struck');
    gm.emit('wall.attack', { kind: 'attack', mapId, actorTokenId: tokenA, wallId: lockedDoorId, roll: { expression: '1d1+40' }, damage: { expression: '1d1' }, weapon: { name: 'Club' } });
    const { strikeId } = await struck;
    // The attack took an action, which the table hears of before it listens.
    await expectNoEvent(gm, 'never-sent', 400);
    return { strikeId };
  };

  it.each(GM_ALONE)('%s is answered to the DM, and the table hears nothing of it', async (event) => {
    beforeTheFight(event);
    const payload = event === 'wall.dismiss' ? await hitThatWaits() : PAYLOADS[event]();
    const heard = record(player);
    const answer = await new Promise<{ ok: boolean }>((resolve) => gm.emit(event, payload, resolve));
    expect(answer).toMatchObject({ ok: true });
    await expectNoEvent(player, 'never-sent', 400);
    expect(heard).toEqual([]);
  });

  it('initiative.reorder puts the combatants in the order sent', async () => {
    const state = waitForEvent<{ combatants: Array<{ tokenId: string }> }>(gm, 'initiative.state');
    gm.emit('initiative.reorder', PAYLOADS['initiative.reorder']());
    expect((await state).combatants.map((c) => c.tokenId)).toEqual([tokenB, tokenA]);
  });
});

describe('door.noticed', () => {
  it('reaches the DM as a character passes a secret door, and neither the player nor a spectator', async () => {
    const [gm, player, spectator] = [await server.connectAndAuth(cookies.GM, campaignId), await server.connectAndAuth(cookies.PLAYER, campaignId), await server.connectAndAuth(cookies.SPECTATOR, campaignId)];
    const heard = [record(player), record(spectator)];
    const noticed = waitForEvent(gm, 'door.noticed');
    // Token D is the player's; its passive cannot be read, so the DM is asked to judge.
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([{ ...token(tokenD), controlledBy: userIds[1], layer: 'token', position: { x: 10, y: 14 }, size: { width: 1, height: 1 } }]) } });
    player.emit('token.move.start', { tokenId: tokenD, mapId });
    player.emit('token.move.end', { tokenId: tokenD, mapId, x: 10, y: 15 });
    expect(await noticed).toMatchObject({ mapId, wallId: secretDoorId, characters: [{ tokenId: tokenD, notices: null }] });
    await expectNoEvent(player, 'never-sent', 400);
    for (const events of heard) expect(events.filter((e) => e.startsWith('door.'))).toEqual([]);
    for (const client of [gm, player, spectator]) client.disconnect();
  });
});

/** Events the server sends to the DMs alone, whoever set them off (services/itemSecrets.ts). */
describe('what only the DM is sent of an item its player does not know', () => {
  it('a player\'s question and a changed list reach the DM, and neither the player nor a spectator', async () => {
    // Members of their own: the tests above come close to how often one user may join a campaign in ten seconds.
    const [dmId, ownerId, watcherId] = await Promise.all((['GM', 'PLAYER', 'SPECTATOR'] as const).map(async (role) => {
      const { id } = await prisma.user.create({ data: { email: `itemonly-${role}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: role } });
      userIds.push(id);
      await prisma.campaignMembership.create({ data: { userId: id, campaignId, role, characterIds: [] } });
      return id;
    }));
    const hero = await prisma.character.create({
      data: { userId: ownerId, campaignId, name: 'Hero', gameSystem: 'FIFTH_EDITION', data: { inventory: [{ name: 'Odd ring' }] } },
    });
    const gm = await server.connectAndAuth(await server.loginAs(dmId), campaignId);
    const player = await server.connectAndAuth(await server.loginAs(ownerId), campaignId);
    const spectator = await server.connectAndAuth(await server.loginAs(watcherId), campaignId);
    const heard = [record(player), record(spectator)];

    const asked = waitForEvent(gm, 'item.identify.asked');
    expect(await player.timeout(3000).emitWithAck('item.identify.ask', { characterId: hero.id, inventoryIndex: 0, name: 'Odd ring' })).toEqual({ ok: true, asked: true });
    expect(await asked).toMatchObject({ characterId: hero.id, name: 'Odd ring', secretIds: [] });
    const changed = waitForEvent(gm, 'item.secrets.changed');
    await tellSecretsChanged(campaignId, hero.id);
    expect(await changed).toEqual({ characterId: hero.id });
    const notice = waitForEvent(gm, 'item.curse.notice');
    await tellCurses(campaignId, hero, [{ event: 'notice', payload: { name: 'Odd ring', secretId: hero.id, revealOn: 'attune', why: 'unclear' } }]);
    expect(await notice).toMatchObject({ characterId: hero.id, name: 'Odd ring' });
    const died = waitForEvent(gm, 'character.died');
    const attuned = { inventory: [{ name: 'Odd ring', attuned: true }] };
    await tellDeath(campaignId, hero.id, attuned, { ...attuned, exhaustionLevel: 6 });
    expect(await died).toEqual({ characterId: hero.id, attuned: 1 });
    await expectNoEvent(player, 'never-sent', 300);
    expect(heard).toEqual([[], []]);

    for (const client of [gm, player, spectator]) client.disconnect();
    await prisma.character.delete({ where: { id: hero.id } });
  });
});

/** After a save of a scene's conditions (routes/maps.ts tellGmsScene). */
describe('what only the DM is sent of the conditions of a scene', () => {
  it('a changed list with an entry kept from the players reaches the DM, and neither the player nor a spectator', async () => {
    // Members of their own, as above.
    const [dmId, ...others] = await Promise.all((['GM', 'PLAYER', 'SPECTATOR'] as const).map(async (role) => {
      const { id } = await createTestUser({ email: `sceneonly-${role.toLowerCase()}-${runId}@test.mistwarden.local`, displayName: role });
      userIds.push(id);
      await prisma.campaignMembership.create({ data: { userId: id, campaignId, role, characterIds: [] } });
      return id;
    }));
    const agent = request.agent(createTestApp());
    expect((await agent.post('/api/auth/login').send({ email: `sceneonly-gm-${runId}@test.mistwarden.local`, password: TEST_PASSWORD })).status).toBe(200);
    const gm = await server.connectAndAuth(await server.loginAs(dmId), campaignId);
    const members = await Promise.all(others.map(async (id) => server.connectAndAuth(await server.loginAs(id), campaignId)));
    const heard = members.map(record);
    const sceneConditions = [{ id: 'a', label: 'Ashfall', shown: false, effects: ['hotWeather'] }];
    const told = waitForEvent(gm, 'map:scene:updated');
    expect((await agent.put(`/api/campaigns/${campaignId}/maps/${mapId}`).send({ sceneConditions })).status).toBe(200);
    expect(await told).toEqual({ mapId, sceneConditions });
    await expectNoEvent(members[0], 'never-sent', 300);
    expect(heard).toEqual([[], []]);
    await prisma.map.update({ where: { id: mapId }, data: { sceneConditions: [] } });
    for (const client of [gm, ...members]) client.disconnect();
  });
});

describe('event.prompt', () => {
  it('reaches the DM as a creature falls, and neither the player nor a spectator', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { eventPrompts: [{ id: 'p', label: 'Falls', when: 'zero', who: 'both', on: true }] } });
    const members = await Promise.all((['GM', 'PLAYER', 'SPECTATOR'] as const).map(async (role) => {
      const { id } = await prisma.user.create({ data: { email: `prompt-${role}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: role } });
      userIds.push(id);
      await prisma.campaignMembership.create({ data: { userId: id, campaignId, role, characterIds: [] } });
      return id;
    }));
    const clients: ClientSocket[] = [];
    for (const id of members) clients.push(await server.connectAndAuth(await server.loginAs(id), campaignId));
    const [gm, player, spectator] = clients;
    const heard = [record(player), record(spectator)];
    const card = waitForEvent<{ id: string }>(gm, 'event.prompt');
    gm.emit('token.damage', { mapId, tokenId: tokenC, parts: [{ amount: 50, type: 'slashing' }] });
    expect(await card).toMatchObject({ labels: ['Falls'], who: { tokenId: tokenC } });
    const closed = waitForEvent(gm, 'event.prompt.close');
    gm.emit('event.prompt.close', { id: (await card).id });
    expect(await closed).toEqual({ id: (await card).id });
    await expectNoEvent(player, 'never-sent', 400);
    for (const events of heard) expect(events.filter((e) => e.startsWith('event.prompt'))).toEqual([]);
    clearEventPrompts();
    await prisma.campaign.update({ where: { id: campaignId }, data: { eventPrompts: [] } });
    for (const client of clients) client.disconnect();
  });
});

describe('ping', () => {
  it('is answered to the socket that sent it, and to nobody else', async () => {
    const gm = await join(cookies.GM);
    const player = await join(cookies.PLAYER);
    const heardByGm = record(gm);

    const pong = waitForEvent<{ timestamp: string }>(player, 'pong');
    player.emit('ping');
    expect(typeof (await pong).timestamp).toBe('string');
    await expectNoEvent(gm, 'pong', 300);
    expect(heardByGm).toEqual([]);

    gm.disconnect();
    player.disconnect();
  });
});
