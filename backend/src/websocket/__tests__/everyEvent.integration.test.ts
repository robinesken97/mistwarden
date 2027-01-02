// Added for Mistwarden on 2027-01-01.
/**
 * Every event the server listens for has a decision about who may send it.
 *
 * The list is read from a live connection, not from a document, so an event
 * added to a handler fails this file until it is one of:
 *
 * - the DM's alone: gmOnlyEvents.integration.test.ts sends it as everyone else;
 * - of the families in playerEvents.integration.test.ts, which does the same;
 * - a row below, sent with one payload by everyone it is not for: someone who
 *   has joined no campaign, the DM of another campaign, a spectator, another
 *   player. Nothing stored changes and nobody at the table hears of it. Then
 *   those it is for send the same, which shows that the refusal was for who asked;
 * - a request for what the table shows (REQUESTS), answered to members alone.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { backgroundWork } from '../../utils/backgroundWork';
import { siegeTokenBody } from '../../utils/rules/siegeWeapons';
import { toJson } from '../../utils/prisma-json';
import { withMapsLocked } from '../../utils/mapTokens';
import { createWsTestServer, type WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { sees } from '../../__tests__/helpers/exploredParts';
import { clearState, getState, setState, type CombatantEntry } from '../initiativeState';
import { forgetSentOrders } from '../../services/initiative';
import { clearOffers, offerReaction } from '../../services/reactions';
import { clearRestOffers, offerRests, openRestOffers } from '../../services/restOffers';
import { writeChase, type HeldChase } from '../../services/chaseState';
import { clearTurnings } from '../../services/turnUndead';
import { propose } from '../../services/deathSaveProposals';
import { getSocketInstance } from '../utils';
import { RateLimiter } from '../shared';

jest.setTimeout(30000);

/** The player is the one whose character, token or card each payload is about. */
const CALLERS = ['nobody', 'stranger', 'spectator', 'otherPlayer', 'dm', 'player'] as const;
type Caller = (typeof CALLERS)[number];
const MEMBERS = ['spectator', 'otherPlayer', 'dm', 'player'] as const;
const OWN: readonly Caller[] = ['player', 'dm'];
const PLAYING: readonly Caller[] = ['player', 'otherPlayer', 'dm'];

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
const ids = {} as Record<Caller, string>;
const sockets = {} as Record<Caller, ClientSocket>;
let campaignId: string;
let elsewhereId: string;
let mapId: string;
let heroId: string;
let allyId: string;
const doorId = randomUUID();

const FRAME = { width: 20, height: 20, gridSize: 50 };
const base = { imageUrl: '', size: { width: 1, height: 1 }, rotation: 0, metadata: {}, visible: true, layer: 'token', conditions: [] as string[], showHpBar: false };
const tokens = () => [
  { ...base, id: 'hero', name: 'Fern', position: { x: 5, y: 5 }, characterId: heroId, controlledBy: ids.player, type: 'player', hp: null },
  { ...base, id: 'ally', name: 'Wren', position: { x: 5, y: 7 }, characterId: allyId, controlledBy: ids.otherPlayer, type: 'player', hp: null },
  { ...base, id: 'foe', name: 'Bandit', position: { x: 9, y: 5 }, controlledBy: null, type: 'npc', disposition: 'hostile', hp: { current: 50, max: 50, temp: 0 } },
];
const door = { id: doorId, x1: 250, y1: 200, x2: 300, y2: 200, type: 'door-closed' };
const uses = { max: 2, used: 0, recharge: 'long' };
const sheet = (characterName: string, more: object = {}) => ({
  characterName, class: 'Cleric', classes: [{ name: 'Cleric', level: 10 }, { name: 'Fighter', level: 5 }, { name: 'Bard', level: 5 }], level: 20, race: 'Human', proficiencyBonus: 6,
  stats: Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((a) => [a, { score: 14, modifier: 2 }])),
  hp: { current: 10, maximum: 20, temporary: 0 }, deathSaves: { successes: 0, failures: 0 },
  hitDice: [{ class: 'Fighter', die: 'd10', maximum: 4, remaining: 4 }],
  spellcasting: { class: 'Cleric', ability: 'Wisdom', slots: { 3: { total: 2, expended: 0 } } },
  featuresAndTraits: [
    { name: 'Bardic Inspiration', description: '', uses, grant: { die: { class: 'bard', steps: [{ level: 1, value: 6 }] } } },
    { name: 'Second Wind', description: '', uses },
    { name: 'Divine Intervention', description: '', uses },
    { name: 'Channel Divinity', description: '', uses },
  ],
  ...more,
});
const heroSheet = (more: object) => prisma.character.update({ where: { id: heroId }, data: { data: toJson(sheet('Fern', more)) } });
const DOWN = { hp: { current: 0, maximum: 20, temporary: 0 } };
const OWING = { concentration: { spell: 'Bless', pendingSaves: [{ dc: 10, damage: 5 }] } };
const entry = (tokenId: string, characterId: string | null, initiative: number | null = 10): CombatantEntry => ({
  tokenId, mapId, name: tokenId, imageUrl: '', initiative, hp: null, type: characterId ? 'player' : 'npc', disposition: null, characterId,
});

const putEffect = async (effect: object = {}, row: object = {}) => (await prisma.activeEffect.create({ data: {
  campaignId, targetCharacterId: heroId, appliedById: ids.dm,
  effect: toJson({ name: 'Bless', source: { kind: 'spell', name: 'Bless' }, modifiers: [], ...effect }), ...row,
} })).id;
const putDrawing = async (authorId: string) => (await prisma.mapDrawing.create({ data: { mapId, authorId, kind: 'line', color: '#1a1a1a', width: 2, points: [[0, 0], [50, 50]] } })).id;
const proposal = async () => {
  await heroSheet(DOWN);
  return propose(campaignId, heroId, { kind: 'hp', reason: 'damage' }, { current: { successes: 0, failures: 0 }, proposed: { successes: 0, failures: 1 }, reason: 'damage' } as never);
};
const automation = (value: object) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: toJson(value) } });

/** A chase (services/chase.ts) at the turn of the hero, who flees from the bandit, or hunts them as `side` says. */
const chaseTurn = randomUUID();
const [heroIn, foeIn] = [randomUUID(), randomUUID()];
async function chase(side: 'flees' | 'follows' = 'flees', moved?: true): Promise<void> {
  const taking = (id: string, tokenId: string, characterId: string | null, on: string) => ({ id, side: on, tokenId, characterId, name: tokenId, state: 'in', initiative: null, speeds: {}, speed: { kind: 'walk', feet: 30, byHand: true }, freeSprints: 3, sprints: 0, turn: { moved: 0, sprints: 0, lost: 0 }, exhaustion: 0 });
  const now = {
    id: randomUUID(), round: 1, participants: [taking(heroIn, 'hero', heroId, side), taking(foeIn, 'foe', null, side === 'flees' ? 'follows' : 'flees')],
    distances: [side === 'flees' ? { flees: heroIn, follows: foeIn, feet: 60 } : { flees: foeIn, follows: heroIn, feet: 60 }], currentId: heroIn, turnId: chaseTurn, steps: [], tableId: null,
  };
  await writeChase(campaignId, { now: now as unknown as HeldChase['now'], back: moved ? [{ chase: now as unknown as HeldChase['now'], what: 'move', by: ids.player, did: [] }] : [], dropped: 0 });
  // The map written before this test is looked at a moment later (services/chase.ts registerChaseHooks), which sends a chase put in place without a send.
  await backgroundWork.finished();
}
/** A siege weapon beside the hero (services/siege.ts). */
const putEngine = (more: object = {}) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([...tokens(), { ...base, id: 'engine', position: { x: 3, y: 5 }, ...siegeTokenBody('ballista'), ...more }]) } });

interface EventRow {
  event: string;
  what?: string;
  /** Whom the event is for, besides nobody else. */
  may: readonly Caller[];
  /** Puts in place what the payload names, and gives the payload. */
  payload: () => unknown;
  /** The event is never answered: a refusal is an `error` or nothing, and going through shows in what is stored or heard. */
  unanswered?: true;
  /** Who is told nothing when refused; the others are told with an `error`. */
  silentTo?: readonly Caller[];
  /** The payload names nothing of this campaign, so the DM of another does it at their own table. */
  atOwnTable?: true;
  /** What a refused sender alone is sent, to put their page back as it was. */
  putBack?: string;
  /** The test file that sends it as those it is for, where what it takes is too much to set up here. */
  takenIn?: string;
}

const ROWS: EventRow[] = [
  // Said and rolled
  { event: 'chat.message', may: MEMBERS, atOwnTable: true, payload: () => ({ content: 'Good evening' }) },
  { event: 'dice.roll', may: PLAYING, atOwnTable: true, payload: () => ({ expression: '1d20' }) },
  // Kept for the sender's own connection; it counts only for a character they play (realDiceSaves).
  { event: 'dice.hand', may: MEMBERS, atOwnTable: true, payload: () => ({ characterIds: [] }) },
  { event: 'map.ping', may: MEMBERS, unanswered: true, silentTo: ['stranger'], payload: () => ({ mapId, x: 100, y: 100 }) },

  // The sheet
  { event: 'character.hp.update', may: OWN, unanswered: true, payload: () => ({ characterId: heroId, delta: -1 }) },
  { event: 'character.hp.temporary', may: OWN, unanswered: true, payload: () => ({ characterId: heroId, temporary: 5 }) },
  { event: 'character.hitdice.spend', may: OWN, payload: () => ({ characterId: heroId, index: 0 }) },
  { event: 'character.die.grant', may: OWN, payload: () => ({ fromCharacterId: heroId, featureIndex: 0, featureName: 'Bardic Inspiration', toCharacterId: allyId }) },
  { event: 'feature.heal', may: OWN, payload: () => ({ requestId: randomUUID(), characterId: heroId, featureIndex: 1, featureName: 'Second Wind' }) },
  { event: 'feature.chance', may: OWN, payload: () => ({ requestId: randomUUID(), characterId: heroId, featureIndex: 2, featureName: 'Divine Intervention' }) },
  { event: 'feature.use', may: OWN, payload: async () => {
    const trade = { name: 'Test Trade', description: '', uses, effects: [{ name: 'Test Trade', source: { kind: 'feature', name: 'Test Trade' }, modifiers: [{ kind: 'slotTrade', slot: { costs: [1] } }] }] };
    await heroSheet({ featuresAndTraits: [trade] });
    return { requestId: randomUUID(), characterId: heroId, featureIndex: 0, featureName: 'Test Trade', do: 'trade', way: 'slot', level: 1 };
  } },
  { event: 'concentration.roll', may: OWN, unanswered: true, payload: async () => { await heroSheet(OWING); return { characterId: heroId }; } },
  { event: 'concentration.dismiss', may: OWN, unanswered: true, payload: async () => { await heroSheet(OWING); return { characterId: heroId }; } },
  { event: 'deathSave.roll', may: OWN, unanswered: true, payload: async () => { await heroSheet(DOWN); return { characterId: heroId, result: 12 }; } },
  { event: 'deathSave.propose', may: OWN, unanswered: true, payload: async () => { await automation({ deathSaves: 'suggest' }); await heroSheet(DOWN); return { characterId: heroId, reason: 'damage' }; } },
  { event: 'deathSave.accept', may: OWN, unanswered: true, payload: async () => ({ characterId: heroId, proposalId: await proposal() }) },
  { event: 'deathSave.dismiss', may: OWN, unanswered: true, payload: async () => ({ characterId: heroId, proposalId: await proposal() }) },
  { event: 'deathSave.turn', may: OWN, takenIn: 'fortuneSave.integration.test.ts', payload: async () => { await heroSheet(DOWN); return { characterId: heroId }; } },
  { event: 'rest.wake', may: OWN, takenIn: 'beforeFight.integration.test.ts', payload: async () => ({ characterId: heroId }) },
  { event: 'rest.decline', may: ['player'], payload: async () => {
    await offerRests(getSocketInstance(), campaignId, 'short');
    return { offerId: (await openRestOffers(campaignId, 'PLAYER', ids.player))[0].offerId };
  } },

  // Effects
  { event: 'effect.apply', may: OWN, payload: () => ({ targets: [{ characterId: heroId }], sourceCharacterId: heroId, effect: { name: 'Bless', source: { kind: 'spell', name: 'Bless' }, modifiers: [] } }) },
  { event: 'effect.end', may: OWN, payload: async () => ({ id: await putEffect() }) },
  { event: 'effect.dispel', may: OWN, payload: async () => ({ id: await putEffect(), slotLevel: 3, casterCharacterId: heroId, spellLevel: 1 }) },
  { event: 'effect.mark', may: OWN, payload: async () => ({
    id: await putEffect({ name: "Hunter's Mark", modifiers: [{ kind: 'rider', rider: { dice: { count: 1, sides: 6 }, onlyMarked: true } }], duration: { rounds: 600 } }, { sourceCharacterId: heroId }),
    target: { tokenId: 'foe' },
  }) },
  { event: 'effect.giveBack', may: OWN, payload: async () => ({ id: await putEffect({ name: 'Dominate Person' }, { targetCharacterId: null, targetTokenId: 'foe', control: { controlledBy: ids.player, returnsTo: null, endsOnDamage: false, held: true } }) }) },
  { event: 'effect.escape', may: OWN, payload: async () => ({
    effectId: await putEffect({ name: 'Net', source: { kind: 'item', name: 'Net' }, modifiers: [{ kind: 'condition', condition: 'restrained' }], tone: 'harmful', escape: { dc: 10, ability: 'str' } }),
    tokenId: 'hero', requestId: randomUUID(),
  }) },

  // The fight
  { event: 'initiative.roll', may: OWN, unanswered: true, payload: () => {
    setState(campaignId, { active: false, round: 0, currentTokenId: null, combatants: [entry('hero', heroId, null), entry('foe', null)] });
    return { tokenId: 'hero', mapId };
  } },
  { event: 'initiative.endTurn', may: OWN, payload: () => ({ tokenId: 'hero', turnId: 't1' }) },
  { event: 'reaction.resolve', may: OWN, payload: async () => {
    const card = await offerReaction(getSocketInstance(), campaignId, { characterId: heroId, controlledBy: ids.player }, {
      kind: 'opportunityAttack', reactorTokenId: 'hero', mapId, reactorName: 'Fern', triggerTokenId: null, triggerName: null, text: 'A creature leaves your reach.', mode: 'auto', options: [{ key: 'attack', name: 'Attack' }],
    }, null);
    return { id: card!.id, choice: 'skip' };
  } },
  { event: 'undead.turn', may: OWN, payload: () => ({ mapId, tokenId: 'hero' }) },

  // A chase
  { event: 'chase.move', may: OWN, payload: async () => { await chase(); return { participantId: heroIn, turnId: chaseTurn }; } },
  { event: 'chase.endTurn', may: OWN, payload: async () => { await chase(); return { turnId: chaseTurn }; } },
  { event: 'chase.search', may: OWN, payload: async () => { await chase('follows'); return { participantId: heroIn, turnId: chaseTurn }; } },
  { event: 'chase.initiative', may: OWN, payload: async () => { await chase(); return { participantId: heroIn }; } },
  { event: 'chase.undo', may: OWN, payload: async () => { await chase('flees', true); return {}; } },

  // The map
  { event: 'token.move.start', may: OWN, unanswered: true, payload: () => ({ tokenId: 'hero', mapId }) },
  { event: 'token.move', may: OWN, unanswered: true, silentTo: ['nobody', 'stranger', 'spectator', 'otherPlayer'], payload: () => ({ tokenId: 'hero', mapId, x: 6, y: 5 }) },
  { event: 'token.move.end', may: OWN, unanswered: true, putBack: 'token.moved', payload: () => ({ tokenId: 'hero', mapId, x: 6, y: 5 }) },
  { event: 'drawing:add', may: PLAYING, payload: () => ({ mapId, drawing: { kind: 'line', color: '#1a1a1a', width: 2, points: [[0, 0], [50, 50]] } }) },
  { event: 'drawing:remove', may: OWN, payload: async () => ({ mapId, drawingId: await putDrawing(ids.player) }) },
  // Only what the sender drew themselves, whoever sends it.
  { event: 'drawing:clear_mine', may: PLAYING, payload: () => ({ mapId }) },
  { event: 'drawing:preview', may: PLAYING, unanswered: true, silentTo: ['nobody', 'stranger', 'spectator'], payload: () => ({ mapId, preview: { previewId: 'stroke-1', kind: 'pen', color: '#1a1a1a', width: 2, points: [[1, 1]] } }) },
  { event: 'wall:update', what: 'a door opened', may: PLAYING, unanswered: true, silentTo: ['nobody'], payload: () => ({ mapId, segment: { ...door, type: 'door-open' } }) },
  { event: 'door.try', may: ['player'], takenIn: 'doorLocks.integration.test.ts', unanswered: true, silentTo: ['nobody'], payload: async () => {
    await prisma.map.update({ where: { id: mapId }, data: { wallSegments: toJson([{ ...door, type: 'door-locked', lockDc: 15 }]) } });
    return { doorId, how: 'force' };
  } },
  { event: 'siege.step', may: OWN, payload: async () => { await putEngine(); return { mapId, tokenId: 'engine', crewTokenId: 'hero', step: 0 }; } },
  { event: 'siege.undo', may: OWN, payload: async () => {
    await putEngine({ siegeLog: [{ id: 'step-1', done: 0, mapId, userId: ids.player, crewTokenId: 'hero' }], siege: { ...siegeTokenBody('ballista').siege, done: 1 } });
    return { mapId, tokenId: 'engine' };
  } },
  { event: 'wall.attack', may: OWN, takenIn: 'siege.integration.test.ts', payload: () => ({ kind: 'attack', mapId, actorTokenId: 'hero', wallId: doorId, roll: { expression: '1d20+5' }, weapon: { name: 'Club' } }) },
  { event: 'wall.attack.damage', may: OWN, takenIn: 'siege.integration.test.ts', payload: () => ({ strikeId: randomUUID(), typed: [3] }) },
  { event: 'exploration:reveal', what: 'in the player\'s memory', may: OWN, takenIn: 'exploration.integration.test.ts', unanswered: true, silentTo: ['nobody', 'stranger', 'spectator', 'otherPlayer'], payload: () => ({ mapId, ...sees(FRAME, [0, 1, 2]), userId: ids.player }) },

  // Each takes back what they did themselves, and nobody else's (services/tableUndo.ts).
  { event: 'undo.take', may: ['player'], payload: async () => {
    const step = new Promise<{ id: string }>((resolve) => sockets.player.once('undo.step', resolve));
    sockets.player.emit('character.hp.update', { characterId: heroId, delta: -1 });
    const { id } = await step;
    return { id };
  } },

  // The music
  { event: 'atmosphere.queue', what: 'opened to the players', may: ['dm'], unanswered: true, silentTo: ['nobody'], atOwnTable: true, payload: () => ({ action: 'players', value: true }) },
  // Counted for the table the sender has joined; the server goes on only from the track it plays itself.
  { event: 'atmosphere.listening', may: MEMBERS, takenIn: 'nowPlaying.integration.test.ts', unanswered: true, silentTo: ['nobody'], atOwnTable: true, payload: () => ({ unlocked: true }) },
  { event: 'atmosphere.track.ended', may: MEMBERS, takenIn: 'nowPlaying.integration.test.ts', unanswered: true, silentTo: ['nobody'], atOwnTable: true, payload: () => ({ version: 1, assetId: randomUUID() }) },
];

/** Requests for the table as it stands: what each sends, and the event a member is answered with (null where there may be nothing to say). */
const REQUESTS: Record<string, { payload: () => unknown; answer: string | null }> = {
  'areas:request': { payload: () => ({ mapId }), answer: 'areas:state' },
  'atmosphere.state.request': { payload: () => undefined, answer: null },
  'chase.request_state': { payload: () => undefined, answer: 'chase.state' },
  'deathSave.proposals.request': { payload: () => ({ characterId: heroId }), answer: 'deathSave.proposals' },
  'drawings:request': { payload: () => ({ mapId }), answer: 'drawings:state' },
  'effects.request_state': { payload: () => undefined, answer: 'effects.state' },
  'exploration:request': { payload: () => ({ mapId }), answer: null },
  'fog:request_state': { payload: () => ({ mapId }), answer: null },
  'initiative.request_state': { payload: () => undefined, answer: 'initiative.state' },
  'lights:request': { payload: () => ({ mapId }), answer: 'lights:replaced' },
  'presence.request': { payload: () => undefined, answer: 'presence.state' },
  'reactions.request_state': { payload: () => undefined, answer: null },
  'walls:request': { payload: () => ({ mapId }), answer: 'walls:replaced' },
  'weather:request': { payload: () => ({ mapId }), answer: 'weather:state' },
};

/** The join itself and the heartbeat: campaignAccessRevoked.integration.test.ts and gmOnlyEvents.integration.test.ts. */
const CONNECTION = ['authenticate', 'ping'];

/** Everything a refused event could have changed, as stored. */
async function stored(): Promise<string> {
  const of = { where: { campaignId }, orderBy: { id: 'asc' as const } };
  return JSON.stringify(await Promise.all([
    prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } }),
    prisma.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { chase: true } }),
    prisma.map.findUniqueOrThrow({ where: { id: mapId } }),
    prisma.character.findMany(of),
    prisma.activeEffect.findMany(of),
    prisma.deathSaveProposal.findMany(of),
    prisma.mapDrawing.findMany({ where: { mapId }, orderBy: { id: 'asc' } }),
    prisma.diceRoll.count({ where: { campaignId } }),
    prisma.message.count({ where: { campaignId } }),
    Promise.resolve(getState(campaignId)),
    openRestOffers(campaignId, 'PLAYER', ids.player),
  ]));
}

/** What each member is sent from now on, an `error` aside: that goes to who sent the event, with the refusal. */
function listen(): { heard: string[]; stop: () => void } {
  const heard: string[] = [];
  const stops = MEMBERS.map((who) => {
    const note = (event: string, sent?: { y?: number }) => {
      if (event === 'error' || event === 'pong' || (event === 'map.pinged' && sent?.y === MARKER_Y)) return;
      heard.push(`${who}: ${event}`);
    };
    sockets[who].onAny(note);
    return () => sockets[who].offAny(note);
  });
  return { heard, stop: () => stops.forEach((s) => s()) };
}
/**
 * Waits until what was under way has been sent: the DM pings the map, which stores nothing, and the ping has reached
 * every member. It is read from the database and sent to each like any other event, so it arrives after them.
 */
let pings = 0;
async function marker(): Promise<void> {
  const x = 1 + (pings++ % 900);
  const heard = MEMBERS.map((who) => new Promise<void>((resolve) => {
    const note = (ping: { x: number; y: number }) => {
      if (ping.y !== MARKER_Y || ping.x !== x) return;
      sockets[who].off('map.pinged', note);
      resolve();
    };
    sockets[who].on('map.pinged', note);
  }));
  sockets.dm.emit('map.ping', { mapId, x, y: MARKER_Y });
  await Promise.all(heard);
}
const MARKER_Y = 777;
/** The `error` a refusal without an acknowledgement is told with. */
const refusal = (caller: Caller) => new Promise<void>((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error(`${caller} was told nothing`)), 5000);
  sockets[caller].once('error', () => { clearTimeout(timer); resolve(); });
});
/** A handler that drops an event in silence has read at most what this asks for, twice over. */
const dropped = async (caller: Caller) => {
  await new Promise((resolve) => { sockets[caller].once('pong', resolve); sockets[caller].emit('ping'); });
  for (let i = 0; i < 2; i++) await marker();
};
type Answer = { ok: boolean; error?: string };
const ask = (caller: Caller, event: string, payload: unknown) => sockets[caller].timeout(10000).emitWithAck(event, payload) as Promise<Answer>;

beforeAll(async () => {
  for (const name of CALLERS) {
    ids[name] = (await prisma.user.create({ data: { email: `everyevent-${name}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: name } })).id;
  }
  const campaign = async (name: string, ownerId: string) => (await prisma.campaign.create({ data: { name: `${name} ${runId}`, ownerId, vibeSettings: {}, gameSystem: 'FIFTH_EDITION', status: 'ACTIVE', playersMayDraw: true } })).id;
  campaignId = await campaign('Every event', ids.dm);
  elsewhereId = await campaign('Elsewhere', ids.stranger);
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
  mapId = (await prisma.map.create({ data: {
    campaignId, name: 'Hall', imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none', ...FRAME, fogEnabled: false, explorationEnabled: true, annotations: [], tokens: toJson(tokens()),
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });

  server = await createWsTestServer();
  sockets.nobody = await server.connectClient(await server.loginAs(ids.nobody));
  sockets.stranger = await server.connectAndAuth(await server.loginAs(ids.stranger), elsewhereId);
  for (const name of MEMBERS) sockets[name] = await server.connectAndAuth(await server.loginAs(ids[name]), campaignId);
});

beforeEach(async () => {
  // No limit is what this file is about.
  jest.spyOn(RateLimiter.prototype, 'checkAll').mockReturnValue(true);
  jest.spyOn(RateLimiter.prototype, 'check').mockReturnValue(true);
  clearOffers();
  clearRestOffers();
  clearTurnings();
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.deathSaveProposal.deleteMany({ where: { campaignId } });
  await prisma.mapDrawing.deleteMany({ where: { mapId } });
  // Under the map's lock: a write of the row before, still on its way, would put its own copy back.
  await withMapsLocked([mapId], (tx) => tx.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()), wallSegments: toJson([door]) } }));
  await automation({});
  await writeChase(campaignId, null);
  for (const [id, name] of [[heroId, 'Fern'], [allyId, 'Wren']]) await prisma.character.update({ where: { id }, data: { data: toJson(sheet(name)) } });
  forgetSentOrders();
  setState(campaignId, { active: true, round: 1, currentTokenId: 'hero', turnId: 't1', combatants: [entry('hero', heroId), entry('ally', allyId), entry('foe', null)] });
});

afterEach(() => { jest.restoreAllMocks(); });

afterAll(async () => {
  for (const s of Object.values(sockets)) s?.disconnect();
  await server?.close();
  clearOffers();
  clearRestOffers();
  clearTurnings();
  clearState(campaignId);
  const mine = { campaignId: { in: [campaignId, elsewhereId] } };
  await prisma.activeEffect.deleteMany({ where: mine });
  await prisma.diceRoll.deleteMany({ where: mine });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: mine });
  await prisma.character.deleteMany({ where: mine });
  await prisma.campaign.deleteMany({ where: { id: { in: [campaignId, elsewhereId] } } });
  await prisma.user.deleteMany({ where: { id: { in: Object.values(ids) } } });
  await prisma.$disconnect();
});

const sourceOf = (name: string) => fs.readFileSync(path.resolve(__dirname, name), 'utf8');

it('has a decision for every event the server listens for', () => {
  const live = getSocketInstance().sockets.sockets.get(sockets.player.id!)!;
  const listened = live.eventNames().map(String).filter((e) => !['disconnect', 'disconnecting', 'error'].includes(e));
  expect(listened.length).toBeGreaterThan(100);

  // The two other files, by what each says of itself: the payload table of one, the families of the other.
  const dmOnly = [...sourceOf('gmOnlyEvents.integration.test.ts').matchAll(/^ {2}'([^']+)': \(\) => /gm)].map((m) => m[1]);
  const families = new RegExp(/^const FAMILIES = \/(.+)\/;$/m.exec(sourceOf('playerEvents.integration.test.ts'))![1]);
  const here = new Set([...ROWS.map((r) => r.event), ...Object.keys(REQUESTS), ...CONNECTION]);

  // An event here is new. Decide who may send it: see the top of this file.
  const undecided = listened.filter((e) => !dmOnly.includes(e) && !families.test(e) && !here.has(e));
  expect(undecided).toEqual([]);
  expect([...here].filter((e) => !listened.includes(e))).toEqual([]);
});

it('names files that send the event', () => {
  for (const row of ROWS) if (row.takenIn) expect([row.event, sourceOf(row.takenIn).includes(`'${row.event}'`)]).toEqual([row.event, true]);
});

describe.each(ROWS.map((r) => [r.what ? `${r.event} (${r.what})` : r.event, r] as const))('%s', (_name, row) => {
  it('refuses everyone it is not for, changes nothing and tells nobody', async () => {
    const payload = await row.payload();
    await marker();
    const { heard, stop } = listen();
    const before = await stored();
    const others = CALLERS.filter((c) => !row.may.includes(c));
    for (const caller of others) {
      if (row.unanswered) {
        const silent = row.silentTo?.includes(caller) || (caller === 'stranger' && row.atOwnTable);
        const done = silent ? null : refusal(caller);
        sockets[caller].emit(row.event, payload);
        await (done ?? dropped(caller));
      } else expect([caller, (await ask(caller, row.event, payload)).ok]).toEqual([caller, caller === 'stranger' && row.atOwnTable === true]);
    }
    await marker();
    stop();
    expect(heard.filter((h) => !others.some((c) => row.putBack && h === `${c}: ${row.putBack}`))).toEqual([]);
    expect(await stored()).toBe(before);
  });

  if (row.takenIn) return;
  it.each(row.may)('takes it from the %s', async (caller) => {
    const payload = await row.payload();
    if (!row.unanswered) {
      expect(await ask(caller, row.event, payload)).toMatchObject({ ok: true });
      return;
    }
    await marker();
    const { heard, stop } = listen();
    const before = await stored();
    sockets[caller].emit(row.event, payload);
    let through = false;
    for (let i = 0; i < 40 && !through; i++) {
      await new Promise((r) => setTimeout(r, 50));
      through = heard.length > 0 || (await stored()) !== before;
    }
    // The handler may still be sending: what comes late would be counted against the next test.
    for (let said = -1; said !== heard.length;) {
      said = heard.length;
      await new Promise((r) => setTimeout(r, 100));
      await marker();
    }
    stop();
    expect(through).toBe(true);
  });
});

it('drawing:clear_mine leaves what others drew', async () => {
  const [mine, theirs] = [await putDrawing(ids.player), await putDrawing(ids.otherPlayer)];
  expect((await ask('otherPlayer', 'drawing:clear_mine', { mapId })).ok).toBe(true);
  expect((await prisma.mapDrawing.findMany({ where: { mapId } })).map((d) => d.id)).toEqual([mine]);
  expect(theirs).not.toBe(mine);
});

describe.each(Object.entries(REQUESTS))('%s', (event, { payload, answer }) => {
  it('tells someone without a seat at the table nothing of it', async () => {
    for (const caller of ['nobody', 'stranger'] as const) {
      const told: string[] = [];
      const note = (name: string, sent: unknown) => told.push(`${name} ${JSON.stringify(sent)}`);
      sockets[caller].onAny(note);
      sockets[caller].emit(event, payload());
      await dropped(caller);
      // The stranger's own table answers them; a roll there, answered once stored, comes after it.
      if (caller === 'stranger') expect(await ask(caller, 'dice.roll', { expression: '1d4' })).toMatchObject({ ok: true });
      sockets[caller].offAny(note);
      const ofTheTable = [campaignId, mapId, heroId, allyId, doorId, '"hero"', '"foe"', ids.player, ids.dm];
      expect(told.filter((line) => ofTheTable.some((id) => line.includes(id)))).toEqual([]);
    }
  });

  if (answer) it('is answered to the player', async () => {
    const answered = new Promise((resolve) => sockets.player.once(answer, resolve));
    sockets.player.emit(event, payload());
    await answered;
  });
});
