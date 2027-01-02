// Added for Mistwarden on 2026-12-18.
/**
 * Combat events resolved on the server (services/combatEvents.ts) and sent through one filter
 * (services/combatEventView.ts), end to end over real sockets:
 * - a player's attack: hit against the creature's Armor Class on the server, its damage after the creature's
 *   resistance, waiting under `suggest` for the GM's combat.apply;
 * - a GM's save with an area: the players' creatures wait (prompt, reload, roll in the app, a d20 from the table), the
 *   creatures are rolled at once, a hidden creature inside the area is added for the GM alone;
 * - refusals that must not tell a player a hidden creature is there.
 *
 * Sentinels: the creatures' Armor Class (87), the GM's DC (39), the hidden creature ("Lurker", "lurker"), the
 * creatures' hit points (9887) and the NPC sheet's form hit points (7713). No payload a player or spectator socket hears, and no dice history they GET, holds an
 * Armor Class or a hidden creature; the DC only reaches the players whose own save it is.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import * as diceService from '../../services/dice';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { readTokens, toJson } from '../../utils/prisma-json';
import { clearState, freshEconomy, getState, setState } from '../initiativeState';
import type { CombatAreaMoment, CombatEvent, CombatEventSent } from '../../utils/rules/effects/combatEvent';
import { FACE_REFUSAL } from '../../services/typedRolls';
import { endOpportunity, giveOpportunityBack, offerReaction } from '../../services/reactions';
import { pastCombatEvents } from '../../services/combatEvents';
import { closeUnanswered } from '../../services/unansweredCards';
import { visibleLog } from '../../services/playerAi';

jest.setTimeout(40000);

const app = createTestApp();
const runId = randomUUID().slice(0, 8);
const email = (name: string) => `combat-${name}-${runId}@test.mistwarden.local`;
const AC_LEAK = /"ac":87\b|AC 87\b/;
const DC_LEAK = /"dc":39\b|DC 39\b/;
// The numbers bounded as sheetHpPrivacy's are: a bare 9887 or 7713 can sit inside a random UUID.
const HIDDEN_LEAK = /Lurker|"lurker"|[^\w-]9887[^\w-]/;

type Who = 'gm' | 'alice' | 'bob' | 'carl' | 'spec';
const WHO: Who[] = ['gm', 'alice', 'bob', 'carl', 'spec'];
const PLAYERS: Who[] = ['alice', 'bob', 'carl', 'spec'];
let server: WsTestServer;
const ids = {} as Record<Who, string>;
let campaignId: string, mapId: string, pcId: string, bobPcId: string, npcId: string;
let carlAgent: ReturnType<typeof request.agent>;
const sockets = {} as Record<Who, ClientSocket>;
const heard: Record<Who, Array<[string, unknown]>> = { gm: [], alice: [], bob: [], carl: [], spec: [] };

const sheet = (name: string) => ({
  characterName: name, class: 'Wizard', level: 5, race: 'Human', proficiencyBonus: 3, spellcastingAbility: 'intelligence', armorClass: 12,
  stats: {
    strength: { score: 10, modifier: 0 }, dexterity: { score: 12, modifier: 1 }, constitution: { score: 14, modifier: 2 },
    intelligence: { score: 16, modifier: 3 }, wisdom: { score: 12, modifier: 1 }, charisma: { score: 8, modifier: -1 },
  },
  hp: { maximum: 400, current: 300, temporary: 0 },
  deathSaves: { successes: 0, failures: 0 },
});

const base = { imageUrl: '', size: { width: 1, height: 1 }, rotation: 0, metadata: {}, visible: true, layer: 'token', conditions: [] as string[], showHpBar: false };
const block = { ac: 87, savingThrows: { dex: 1 }, damageResistances: 'fire' };
const tokens = () => [
  { ...base, id: 'pc', name: 'Aldra', position: { x: 1, y: 1 }, characterId: pcId, controlledBy: ids.alice, type: 'player', hp: null },
  { ...base, id: 'bob', name: 'Brannoc', position: { x: 2, y: 1 }, characterId: bobPcId, controlledBy: ids.bob, type: 'player', hp: null },
  { ...base, id: 'orc', name: 'Orc', position: { x: 4, y: 4 }, controlledBy: null, type: 'npc', disposition: 'hostile', hp: { current: 9887, max: 9887, temp: 0 }, statBlock: block },
  { ...base, id: 'golem', name: 'Golem', position: { x: 8, y: 8 }, controlledBy: null, type: 'npc', disposition: 'hostile', hp: { current: 500, max: 500, temp: 0 }, statBlock: { ac: 87, damageResistances: 'bludgeoning, piercing, and slashing from nonmagical attacks' } },
  { ...base, id: 'warden', name: 'Warden', position: { x: 9, y: 1 }, characterId: npcId, controlledBy: null, type: 'npc', disposition: 'hostile', hp: null },
  { ...base, id: 'lurker', name: 'Lurker', visible: false, position: { x: 5, y: 5 }, controlledBy: null, type: 'npc', disposition: 'hostile', hp: { current: 9887, max: 9887, temp: 0 }, statBlock: block },
];

/** The board with some tokens changed. */
const place = (changes: Record<string, object>) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => ({ ...t, ...changes[t.id] }))) } });

type Answer = { ok: boolean; error?: string; eventId?: string };
/** One request; past the server's ceiling per second (ten attacks, across tests) it waits that second and asks again. */
const ask = async (who: Who, event: string, payload: unknown): Promise<Answer> => {
  const answer = await sockets[who].timeout(10000).emitWithAck(event, payload) as Answer;
  if (!answer.error?.startsWith('Too many')) return answer;
  await new Promise((r) => setTimeout(r, 1000));
  return ask(who, event, payload);
};
const eventsOf = (who: Who, id: string) => heard[who].filter(([e, p]) => e === 'combat.event' && (p as CombatEventSent).id === id).map(([, p]) => p as CombatEventSent);
const last = (who: Who, id: string) => eventsOf(who, id).at(-1);
async function until(check: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 100; i++) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`timed out waiting for ${what}`);
}
const quiet = () => new Promise((resolve) => setTimeout(resolve, 400));
const tokenOnMap = async (id: string) => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === id)!;
const sheetHp = async (id: string) => ((await prisma.character.findUniqueOrThrow({ where: { id } })).data as { hp: { current: number } }).hp.current;

beforeAll(async () => {
  for (const who of WHO) ids[who] = (await createTestUser({ email: email(who), displayName: `Combat ${who}` })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Combat ${runId}`, ownerId: ids.gm, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
  pcId = (await prisma.character.create({ data: { userId: ids.alice, campaignId, name: 'Aldra', gameSystem: 'FIFTH_EDITION', data: toJson(sheet('Aldra')) } })).id;
  bobPcId = (await prisma.character.create({ data: { userId: ids.bob, campaignId, name: 'Brannoc', gameSystem: 'FIFTH_EDITION', data: toJson(sheet('Brannoc')) } })).id;
  // An NPC sheet the GM keeps: players do not read it whole (services/sheetHp.ts sheetReadRule).
  npcId = (await prisma.character.create({ data: { userId: ids.gm, campaignId, name: NPC_NAME, gameSystem: 'FIFTH_EDITION', data: toJson(sheet(NPC_NAME)) } })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: ids.gm, campaignId, role: 'GM', characterIds: [] },
      { userId: ids.alice, campaignId, role: 'PLAYER', characterIds: [pcId] },
      { userId: ids.bob, campaignId, role: 'PLAYER', characterIds: [bobPcId] },
      { userId: ids.carl, campaignId, role: 'PLAYER', characterIds: [] },
      { userId: ids.spec, campaignId, role: 'SPECTATOR', characterIds: [] },
    ],
  });
  mapId = (await prisma.map.create({
    data: { campaignId, name: 'Hall', imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none', width: 10, height: 10, gridSize: 50, fogEnabled: false, annotations: [], tokens: toJson(tokens()) },
  })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  for (const who of WHO) {
    sockets[who] = await server.connectAndAuth(await server.loginAs(ids[who]), campaignId);
    sockets[who].onAny((event: string, payload: unknown) => { heard[who].push([event, payload]); });
  }
  carlAgent = request.agent(app);
  expect((await carlAgent.post('/api/auth/login').send({ email: email('carl'), password: TEST_PASSWORD })).status).toBe(200);
});

afterAll(async () => {
  for (const s of Object.values(sockets)) s?.disconnect();
  await server?.close();
  clearState(campaignId);
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: Object.values(ids) } } });
});

beforeEach(async () => {
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
  await prisma.character.update({ where: { id: pcId }, data: { data: toJson(sheet('Aldra')) } });
  await prisma.character.update({ where: { id: bobPcId }, data: { data: toJson(sheet('Brannoc')) } });
  await prisma.character.update({ where: { id: npcId }, data: { data: toJson(sheet(NPC_NAME)), npc: null } });
  await prisma.character.update({ where: { id: pcId }, data: { npc: null } });
  await prisma.character.update({ where: { id: bobPcId }, data: { npc: null } });
  // The tests written before squares counted read areas by a creature's centre; touched squares have their own block.
  await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: false, playersSeeDefenses: false, automation: {}, rules: { areaHit: 'centre' } } });
  await quiet();
  for (const who of WHO) heard[who] = [];
});

// The NPC sheet's own name: players read it off no roll, event or history line, only the Warden token's (L3c, #413).
const NPC_NAME = 'Orvane Thistle';

const attack = { kind: 'attack', mapId: '', actorTokenId: 'pc', targetTokenId: 'orc', roll: { expression: '1d1+109' }, damage: { expression: '1d1+19', parts: [{ expression: '1d1+19', type: 'fire' }] } };

describe('a character handed to another player while its own is away', () => {
  const lucky = () => ({ ...sheet('Aldra'), featuresAndTraits: [{ name: 'Lucky', description: '', reroll: { type: 'reroll', on: ['attack', 'check', 'save'], atMost: 1 } }] });
  beforeEach(() => place({ pc: { controlledBy: ids.carl } }));

  it('attacks and deals its damage for who controls it now, and no longer for its owner', async () => {
    const answer = await ask('carl', 'combat.request', { ...attack, mapId });
    expect(answer).toMatchObject({ ok: true });
    await until(() => last('gm', answer.eventId!)?.stage === 'resolved', 'the resolved event');
    expect(last('gm', answer.eventId!)).toMatchObject({ actor: { tokenId: 'pc' }, roll: { total: 110 }, targets: [{ outcome: 'hit', damage: { amount: 10 } }] });
    expect(await ask('alice', 'combat.request', { ...attack, mapId })).toMatchObject({ ok: false });
  });

  it('casts a spell that asks for a save, against the DC of its sheet', async () => {
    const { eventId, ...answer } = await ask('carl', 'combat.request', { kind: 'save', mapId, actorTokenId: 'pc', targetTokenIds: ['orc'], ability: 'dex', damage: { expression: '1d1+19', parts: [{ expression: '1d1+19', type: 'fire' }] }, spell: { name: 'Burning Hands', slotLevel: 1 } });
    expect(answer).toMatchObject({ ok: true });
    await until(() => last('gm', eventId!)?.stage === 'resolved', 'the resolved save');
    expect(last('gm', eventId!)).toMatchObject({ against: { kind: 'dc', dc: expect.any(Number) }, damage: { total: 20 } });
  });

  it('rolls its save for who controls it now', async () => {
    const { eventId } = await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: 'orc', targetTokenIds: ['pc'], ability: 'dex', dc: 12 });
    await ask('carl', 'combat.save', { eventId, tokenId: 'pc', choice: 'roll' });
    await until(() => typeof last('gm', eventId!)?.targets[0].roll?.total === 'number', 'the save');
  });

  it('keeps its reroll rules, and lets nobody but its owner and the DM spend from the sheet', async () => {
    await prisma.character.update({ where: { id: pcId }, data: { data: toJson(lucky()) } });
    const roll = (who: Who, extra: object) => ask(who, 'dice.roll', { expression: '1d20', kind: 'attack', purpose: 'Longsword Attack', characterId: pcId, ...extra });
    const dice = jest.spyOn(Math, 'random').mockReturnValue(0);
    try {
      const { eventId } = await ask('carl', 'combat.request', { ...attack, mapId, roll: { expression: '1d20+109' } });
      const [stored] = await prisma.diceRoll.findMany({ where: { combatEventId: eventId, kind: 'attack' } });
      expect((stored.breakdown as { rolls: Array<{ rerolls?: unknown[] }> }).rolls[0].rerolls).toHaveLength(1);
    } finally { dice.mockRestore(); }
    const refused = 'of your own character only';
    // Without the token it is another player's sheet, and so is every use of a feature.
    expect((await roll('carl', {})).error).toContain(refused);
    expect((await roll('bob', { tokenId: 'pc', mapId })).error).toContain(refused);
    expect((await roll('carl', { tokenId: 'pc', mapId, extraD20: { characterId: pcId, featureIndex: 0, featureName: 'Lucky' } })).error).toContain(refused);
  });
});

describe('a player\'s attack', () => {
  it('is resolved on the server against the Armor Class the player never sees; its resisted damage waits for the GM under suggest', async () => {
    const answer = await ask('alice', 'combat.request', { ...attack, mapId });
    expect(answer).toMatchObject({ ok: true });
    const id = answer.eventId!;
    await until(() => PLAYERS.every((who) => last(who, id)?.stage === 'resolved') && last('gm', id)?.stage === 'resolved', 'the resolved event');

    const gm = last('gm', id) as CombatEvent;
    expect(gm.targets[0]).toMatchObject({ ac: 87, outcome: 'hit', damage: { amount: 10, applied: false, defenses: ['resistance'] } });
    expect(gm.roll).toMatchObject({ total: 110 });
    expect(gm.roll).not.toHaveProperty('mode');
    const alice = last('alice', id)!;
    expect(alice.targets[0]).toMatchObject({ outcome: 'hit', damage: { applied: false } });
    expect(alice.targets[0].ac).toBeUndefined();
    expect(alice.targets[0].damage?.amount).toBeUndefined();
    expect(last('carl', id)?.targets[0].outcome).toBe('hit');
    // The attack and its damage are this event's rolls, stored with it.
    expect(await prisma.diceRoll.count({ where: { combatEventId: id } })).toBe(2);

    expect(await ask('gm', 'combat.apply', { eventId: id })).toMatchObject({ ok: true });
    await until(() => last('gm', id)?.stage === 'applied', 'the applied event');
    expect((await tokenOnMap('orc')).hp?.current).toBe(9877);
    expect(last('gm', id)?.targets[0].damage).toMatchObject({ amount: 10, applied: true });
    await quiet();
    for (const who of PLAYERS) {
      expect(JSON.stringify(heard[who])).not.toMatch(AC_LEAK);
      expect(JSON.stringify(heard[who])).not.toMatch(HIDDEN_LEAK);
    }
    expect(JSON.stringify(heard.gm)).toMatch(AC_LEAK);
    expect(JSON.stringify(heard.gm)).toMatch(HIDDEN_LEAK);
  });

  it('carries the mode of a roll with advantage or disadvantage, to everyone who is sent the roll', async () => {
    const adv = await ask('alice', 'combat.request', { ...attack, mapId, roll: { expression: '2d20kh1+109' }, weapon: { name: 'Longsword' } });
    const dis = await ask('alice', 'combat.request', { ...attack, mapId, roll: { expression: '2d20kl1+109' } });
    await until(() => !!last('carl', adv.eventId!)?.roll && !!last('carl', dis.eventId!)?.roll, 'both events');
    for (const who of ['gm', 'alice', 'carl'] as const) {
      expect(last(who, adv.eventId!)!.roll).toMatchObject({ mode: 'advantage' });
      expect(last(who, dis.eventId!)!.roll).toMatchObject({ mode: 'disadvantage' });
    }
    expect(last('gm', adv.eventId!)).toMatchObject({ weapon: { name: 'Longsword' } });
  });

  it('is sent again after a reload while it waits for the GM, each member their own copy; once applied outside a fight only to the DM, whose card has Undo', async () => {
    const { eventId } = await ask('alice', 'combat.request', { ...attack, mapId });
    await until(() => last('gm', eventId!)?.stage === 'resolved' && last('carl', eventId!)?.stage === 'resolved', 'the resolved event');
    const count = (who: Who) => eventsOf(who, eventId!).length;
    const before = { gm: count('gm'), carl: count('carl') };
    sockets.gm.emit('reactions.request_state');
    sockets.carl.emit('reactions.request_state');
    await until(() => count('gm') > before.gm && count('carl') > before.carl, 'the event again');
    expect(last('gm', eventId!)).toMatchObject({ stage: 'resolved', targets: [{ ac: 87 }] });
    expect(last('carl', eventId!)?.targets[0].ac).toBeUndefined();
    expect(JSON.stringify(heard.carl)).not.toMatch(AC_LEAK);

    expect(await ask('gm', 'combat.apply', { eventId })).toMatchObject({ ok: true });
    await until(() => last('gm', eventId!)?.stage === 'applied' && last('carl', eventId!)?.stage === 'applied', 'the applied event');
    const applied = { gm: count('gm'), carl: count('carl') };
    sockets.gm.emit('reactions.request_state');
    sockets.carl.emit('reactions.request_state');
    await until(() => count('gm') > applied.gm, 'the applied event again');
    await quiet();
    expect(count('carl')).toBe(applied.carl);
  });

  describe('that nobody answered', () => {
    const DAY = 24 * 3_600_000;
    const stored = async (id: string) => (await prisma.combatEvent.findUniqueOrThrow({ where: { id } }));
    const forDm = async () => {
      const { eventId } = await ask('alice', 'combat.request', { ...attack, mapId });
      await until(() => last('gm', eventId!)?.stage === 'resolved' && last('carl', eventId!)?.stage === 'resolved', 'the resolved event');
      return eventId!;
    };

    it('closes after a day: the table hears it, no amount with it, nothing lands, and it does not come back', async () => {
      const eventId = await forDm();
      await closeUnanswered(new Date(Date.now() + DAY - 60_000), campaignId);
      expect((await stored(eventId)).unansweredAt).toBeNull();
      const { updatedAt } = await stored(eventId);
      await closeUnanswered(new Date(Date.now() + DAY + 1000), campaignId);
      await until(() => WHO.filter((w) => w !== 'spec').every((w) => last(w, eventId)?.unanswered === true), 'the closed event');
      expect(last('gm', eventId)).toMatchObject({ stage: 'resolved', targets: [{ damage: { applied: false } }] });
      expect(last('carl', eventId)?.targets[0].damage?.amount).toBeUndefined();
      expect(JSON.stringify(heard.carl)).not.toMatch(AC_LEAK);
      // Closing is no play at the table: a quiet session still ends in time.
      expect((await stored(eventId)).updatedAt).toEqual(updatedAt);
      expect(await ask('gm', 'combat.apply', { eventId })).toEqual({ ok: false, error: 'That event is over' });
      expect((await tokenOnMap('orc')).hp).toMatchObject({ current: 9887 });
      for (const who of WHO) heard[who] = [];
      sockets.gm.emit('reactions.request_state');
      await quiet();
      expect(eventsOf('gm', eventId)).toEqual([]);
    });

    it('closes with the end of its session, a save and its prompt too; one made after that end stays', async () => {
      const { eventId } = await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: 'golem', targetTokenIds: ['pc'], ability: 'dex', dc: 12 });
      await until(() => heard.alice.some(([e]) => e === 'combat.save.prompt'), 'the prompt');
      const session = await prisma.session.create({ data: { campaignId, sessionNumber: 1, endedAt: new Date() } });
      try {
        const after = await forDm();
        // One made this minute may still be on its way.
        await closeUnanswered(new Date(), campaignId);
        expect((await stored(eventId!)).unansweredAt).toBeNull();
        await closeUnanswered(new Date(Date.now() + 61_000), campaignId);
        await until(() => last('alice', eventId!)?.unanswered === true, 'the closed save');
        expect((await stored(after)).unansweredAt).toBeNull();
        expect(await ask('alice', 'combat.save', { eventId, tokenId: 'pc', choice: 'roll' })).toEqual({ ok: false, error: 'That save is not yours to answer' });
        heard.alice = [];
        sockets.alice.emit('reactions.request_state');
        await quiet();
        expect(heard.alice.filter(([e]) => e === 'combat.save.prompt')).toEqual([]);
      } finally {
        await prisma.session.delete({ where: { id: session.id } });
      }
    });

    it('closes at once where the whole table is reset: an attack just made, a save with its prompt, and every open reaction', async () => {
      const attacked = await forDm();
      const { eventId } = await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: 'golem', targetTokenIds: ['pc'], ability: 'dex', dc: 12 });
      await until(() => heard.alice.some(([e]) => e === 'combat.save.prompt'), 'the prompt');
      const card = (await offerReaction(server.io, campaignId, { controlledBy: ids.alice }, {
        kind: 'opportunityAttack', reactorTokenId: 'pc', mapId, reactorName: 'Aldra', triggerTokenId: 'orc', triggerName: 'Orc', text: 'Orc leaves your reach.', mode: 'suggest',
      }, null))!;
      await closeUnanswered(new Date(), campaignId, true);
      await until(() => last('gm', attacked)?.unanswered === true && last('alice', eventId!)?.unanswered === true, 'the closed cards');
      await until(() => heard.alice.some(([e, p]) => e === 'reaction.resolved' && (p as { id: string }).id === card.id), 'the closed reaction');
    });

    /** What a member's log says of the event. */
    const logged = async (who: Who, id: string) => (await combatEventsPast(who, id)).get(id);
    const combatEventsPast = async (who: Who, id: string) =>
      (await pastCombatEvents(campaignId, { userId: ids[who], role: who === 'gm' ? 'GM' : 'PLAYER' }, [await stored(id)])).sent;
    const close = () => closeUnanswered(new Date(Date.now() + DAY + 1000), campaignId);

    it('is told as each was told it then: a creature revealed since is named by no old line, live or in the log', async () => {
      const { eventId } = await ask('gm', 'combat.request', { ...attack, mapId, actorTokenId: 'lurker', targetTokenId: 'bob', secret: false });
      await until(() => last('gm', eventId!)?.stage === 'resolved' && last('bob', eventId!)?.stage === 'resolved', 'the resolved event');
      const before = last('bob', eventId!)!;
      expect(before.actor).toMatchObject({ masked: true });
      const { told, data } = await stored(eventId!);
      await place({ lurker: { visible: true } });
      await close();
      await until(() => !!last('bob', eventId!)?.unanswered && !!last('gm', eventId!)?.unanswered, 'the closed event');
      expect(last('bob', eventId!)).toEqual({ ...before, unanswered: true });
      expect(await logged('bob', eventId!)).toEqual({ ...before, unanswered: true });
      expect(JSON.stringify(heard.bob)).not.toMatch(HIDDEN_LEAK);
      expect(await logged('gm', eventId!)).toMatchObject({ actor: { tokenId: 'lurker' }, unanswered: true });
      // What an older version reads stays as it was.
      expect(await stored(eventId!)).toMatchObject({ told, data });
    });

    it('tells a player whose save is done no more of a save they are not sent than of an open reaction', async () => {
      await place({ bob: { visible: false } });
      const { eventId } = await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: 'golem', targetTokenIds: ['pc', 'bob'], ability: 'dex', dc: 12 });
      expect(await ask('alice', 'combat.save', { eventId, tokenId: 'pc', choice: 'roll' })).toMatchObject({ ok: true });
      await until(() => last('alice', eventId!)?.targets[0].roll !== undefined, 'her save');
      expect(last('gm', eventId!)).toMatchObject({ stage: 'rolled', targets: [{}, { pending: true }] });
      expect(last('alice', eventId!)!.targets).toHaveLength(1);
      const count = eventsOf('alice', eventId!).length;
      await close();
      await until(() => last('gm', eventId!)?.unanswered === true, 'the closed event');
      await quiet();
      expect(eventsOf('alice', eventId!)).toHaveLength(count);
      expect(await logged('alice', eventId!)).toMatchObject({ stage: 'rolled' });
      expect(await logged('alice', eventId!)).not.toHaveProperty('unanswered');
    });

    it('keeps a player\'s own hit in their line once the table is on another map', async () => {
      const eventId = await forDm();
      const before = last('alice', eventId)!;
      const elsewhere = await prisma.map.create({
        data: { campaignId, name: 'Cellar', imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none', width: 10, height: 10, gridSize: 50, fogEnabled: false, annotations: [], tokens: [] },
      });
      await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: elsewhere.id } });
      try {
        await close();
        await until(() => !!last('alice', eventId)?.unanswered, 'the closed event');
        expect(last('alice', eventId)).toEqual({ ...before, unanswered: true });
        expect(await logged('alice', eventId)).toEqual({ ...before, unanswered: true });
      } finally {
        await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
        await prisma.map.delete({ where: { id: elsewhere.id } });
      }
    });

    it('says nothing to who has no copy: one who joined since, and one it was never sent to', async () => {
      const eventId = await forDm();
      const told = (await stored(eventId)).told as Record<string, unknown>;
      const { [ids.carl]: _joined, ...rest } = told;
      await prisma.combatEvent.update({ where: { id: eventId }, data: { told: toJson({ ...rest, [ids.bob]: null }) } });
      const count = { bob: eventsOf('bob', eventId).length, carl: eventsOf('carl', eventId).length };
      await close();
      await until(() => !!last('alice', eventId)?.unanswered, 'the closed event');
      await quiet();
      expect({ bob: eventsOf('bob', eventId).length, carl: eventsOf('carl', eventId).length }).toEqual(count);
      expect(await logged('bob', eventId)).toBeUndefined();
    });

    it('tells who has a copy that it closed, though they would be sent nothing of it today', async () => {
      const { eventId } = await ask('gm', 'combat.request', { ...attack, mapId, actorTokenId: 'golem' });
      await until(() => last('gm', eventId!)?.stage === 'resolved' && last('carl', eventId!)?.stage === 'resolved', 'the resolved event');
      const before = last('carl', eventId!)!;
      await place({ golem: { visible: false }, orc: { visible: false } });
      await close();
      await until(() => !!last('carl', eventId!)?.unanswered, 'the closed event');
      expect(last('carl', eventId!)).toEqual({ ...before, unanswered: true });
    });
  });

  it('is sent again once applied while its fight is in the round it was made in, not to a player once the round has passed', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto' } } });
    setState(campaignId, { active: true, round: 4, currentTokenId: 'golem', combatants: [{ tokenId: 'golem', mapId, name: 'Golem', imageUrl: '', initiative: 10, hp: null, type: 'npc', disposition: 'hostile', characterId: null }] });
    try {
      const { eventId } = await ask('gm', 'combat.request', { ...attack, mapId, actorTokenId: 'golem', targetTokenId: 'orc' });
      await until(() => last('gm', eventId!)?.stage === 'applied', 'the applied event');
      expect(last('gm', eventId!)?.round).toBe(4);
      await until(() => last('carl', eventId!)?.stage === 'applied', 'the player\'s applied event');
      const count = () => eventsOf('carl', eventId!).length;
      let before = count();
      sockets.carl.emit('reactions.request_state');
      await until(() => count() > before, 'the round\'s event again');

      setState(campaignId, { ...getState(campaignId), round: 5 });
      before = count();
      sockets.carl.emit('reactions.request_state');
      await quiet();
      expect(count()).toBe(before);
    } finally {
      clearState(campaignId);
    }
  });

  it('is not sent again once applied before the GM cleared the roll history, while one still open stays, and one made after the clear comes back', async () => {
    const { eventId: open } = await ask('alice', 'combat.request', { ...attack, mapId });
    await until(() => last('gm', open!)?.stage === 'resolved', 'the open event');
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto' } } });
    setState(campaignId, { active: true, round: 4, currentTokenId: 'golem', combatants: [{ tokenId: 'golem', mapId, name: 'Golem', imageUrl: '', initiative: 10, hp: null, type: 'npc', disposition: 'hostile', characterId: null }] });
    try {
      const gmAttack = () => ask('gm', 'combat.request', { ...attack, mapId, actorTokenId: 'golem', targetTokenId: 'orc' });
      const { eventId: before } = await gmAttack();
      await until(() => last('gm', before!)?.stage === 'applied', 'the applied event');
      await quiet();
      expect(await new Promise((resolve) => sockets.gm.emit('dice.clearHistory', resolve))).toMatchObject({ ok: true });
      await quiet();
      const { eventId: after } = await gmAttack();
      await until(() => last('gm', after!)?.stage === 'applied', 'the event after the clear');
      const seen = () => [open, before, after].map((id) => eventsOf('gm', id!).length);
      const counts = seen();
      sockets.gm.emit('reactions.request_state');
      await until(() => seen()[0] > counts[0], 'the open event again');
      await quiet();
      expect(seen()).toEqual([counts[0] + 1, counts[1], counts[2] + 1]);
    } finally {
      clearState(campaignId);
      await prisma.campaign.update({ where: { id: campaignId }, data: { rollHistoryClearedAt: null } });
    }
  });

  it('marks the attack roll of a secret event as secret for the GM, and a public one not', async () => {
    const secret = await ask('gm', 'combat.request', { ...attack, mapId, actorTokenId: 'golem', targetTokenId: 'orc', secret: true });
    const open = await ask('gm', 'combat.request', { ...attack, mapId, actorTokenId: 'golem', targetTokenId: 'orc' });
    await until(() => !!last('gm', secret.eventId!)?.roll && !!last('gm', open.eventId!)?.roll, 'both events');
    expect(last('gm', secret.eventId!)!.roll).toMatchObject({ secret: true });
    expect(last('gm', open.eventId!)!.roll).not.toHaveProperty('secret');
  });

  it('is not sent again to a player who was never sent it: a secret one, one on a creature they do not see', async () => {
    // The open event carl is sent stands for the re-send itself: a request the limiter dropped would pass the rest.
    const { eventId: shown } = await ask('alice', 'combat.request', { ...attack, mapId });
    const { eventId: secret } = await ask('gm', 'combat.request', { ...attack, mapId, actorTokenId: 'golem', targetTokenId: 'orc', secret: true });
    const { eventId: unseen } = await ask('gm', 'combat.request', { ...attack, mapId, actorTokenId: 'golem', targetTokenId: 'lurker' });
    await until(() => [shown, secret, unseen].every((id) => last('gm', id!)?.stage === 'resolved') && last('carl', shown!)?.stage === 'resolved', 'the resolved events');
    const before = eventsOf('carl', shown!).length;
    sockets.carl.emit('reactions.request_state');
    await until(() => eventsOf('carl', shown!).length > before, 'the open event again');
    await quiet();
    expect(eventsOf('carl', secret!)).toEqual([]);
    expect(eventsOf('carl', unseen!)).toEqual([]);
    expect(JSON.stringify(heard.carl)).not.toMatch(HIDDEN_LEAK);
    expect(JSON.stringify(heard.carl)).not.toMatch(AC_LEAK);
  });

  it('is judged as the member stands at the re-send: the Armor Class once playersSeeTargetNumbers is on, though it was off when made', async () => {
    const { eventId } = await ask('alice', 'combat.request', { ...attack, mapId });
    await until(() => last('carl', eventId!)?.stage === 'resolved', 'the resolved event');
    expect(last('carl', eventId!)?.targets[0].ac).toBeUndefined();
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: true } });
    const before = eventsOf('carl', eventId!).length;
    sockets.carl.emit('reactions.request_state');
    await until(() => eventsOf('carl', eventId!).length > before, 'the event again');
    expect(last('carl', eventId!)?.targets[0].ac).toBe(87);
  });

  it('shows players the Armor Class once the GM turns playersSeeTargetNumbers on', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: true } });
    const { eventId } = await ask('alice', 'combat.request', { ...attack, mapId });
    await until(() => last('carl', eventId!)?.stage === 'resolved', 'the resolved event');
    expect(last('carl', eventId!)?.targets[0].ac).toBe(87);
  });

  it('waits for the GM even where the effects automation is auto: a player never lowers a creature\'s hit points alone', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto' } } });
    const { eventId } = await ask('alice', 'combat.request', { ...attack, mapId });
    await until(() => last('gm', eventId!)?.stage === 'resolved', 'the resolved event');
    await quiet();
    expect(last('gm', eventId!)?.stage).toBe('resolved');
    expect((await tokenOnMap('orc')).hp?.current).toBe(9887);
    expect(await ask('gm', 'combat.apply', { eventId })).toMatchObject({ ok: true });
    await until(() => last('gm', eventId!)?.stage === 'applied', 'the applied event');
    expect((await tokenOnMap('orc')).hp?.current).toBe(9877);
  });

  it('applies the GM\'s own event at once where the effects automation is auto', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto' } } });
    const { eventId } = await ask('gm', 'combat.request', { ...attack, mapId, actorTokenId: 'golem', targetTokenId: 'orc' });
    await until(() => last('gm', eventId!)?.stage === 'applied', 'the applied event');
    expect((await tokenOnMap('orc')).hp?.current).toBe(9877);
  });

  it('keeps the event and the roll for the caster when they name a creature they see only masked: the target masked, outcome only', async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => (t.id === 'orc' ? { ...t, obscured: true } : t))) } });
    const { eventId } = await ask('alice', 'combat.request', { ...attack, mapId });
    await until(() => last('alice', eventId!)?.stage === 'resolved', 'Alice\'s copy');
    expect(last('alice', eventId!)?.targets).toEqual([{ creature: { masked: true, name: 'Unknown creature' }, outcome: 'hit' }]);
    expect(heard.alice.some(([e, p]) => e === 'dice.rolled' && (p as { id: string }).id === last('gm', eventId!)?.roll?.rollId)).toBe(true);
    // Nobody else who sees it only masked is sent the event.
    await quiet();
    expect(last('carl', eventId!)).toBeUndefined();
  });

  it('credits a kill of a creature the attacker\'s player sees only masked: Dark One\'s Blessing fires, and the player learns no more than their masked copy says', async () => {
    const warlock = { ...sheet('Aldra'), classes: [{ name: 'Warlock', level: 5 }], stats: { ...sheet('Aldra').stats, charisma: { score: 16, modifier: 3 } }, featuresAndTraits: [{ name: "Dark One's Blessing" }] };
    await prisma.character.update({ where: { id: pcId }, data: { data: toJson(warlock) } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => (t.id === 'orc' ? { ...t, obscured: true, hp: { current: 5, max: 9887, temp: 0 } } : t))) } });
    const { eventId } = await ask('alice', 'combat.request', { ...attack, mapId });
    await until(() => last('gm', eventId!)?.stage === 'resolved', 'the resolved event');
    expect(await ask('gm', 'combat.apply', { eventId })).toMatchObject({ ok: true });
    await until(() => last('alice', eventId!)?.stage === 'applied', 'Alice\'s applied copy');
    expect((await tokenOnMap('orc')).hp?.current).toBe(0);
    // SRD 5.1: "When you reduce a hostile creature to 0 hit points": Charisma modifier + warlock level.
    await until(() => heard.alice.some(([e]) => e === 'effect.hook'), 'the hook\'s line');
    expect(heard.alice.filter(([e]) => e === 'effect.hook').map(([, p]) => p)).toEqual([{ effect: "Dark One's Blessing", text: "Dark One's Blessing: gains 8 temporary hit points", characterId: pcId }]);
    expect(((await prisma.character.findUniqueOrThrow({ where: { id: pcId } })).data as { hp: { temporary: number } }).hp.temporary).toBe(8);
    expect(heard.gm.some(([e, p]) => e === 'creature.reducedToZero' && (p as { targetTokenId?: string }).targetTokenId === 'orc')).toBe(true);
    // Alice: no kill told (her map has the orc only masked: no `down`, no disposition), her copy of the event keeps it
    // masked with its outcome only, its name never.
    await quiet();
    expect(heard.alice.filter(([e]) => e === 'creature.reducedToZero')).toEqual([]);
    expect(last('alice', eventId!)?.targets).toEqual([{ creature: { masked: true, name: 'Unknown creature' }, outcome: 'hit' }]);
    expect(JSON.stringify(heard.alice.filter(([e]) => e === 'combat.event' || e === 'effect.hook'))).not.toMatch(/"orc"|Orc/);
    expect(JSON.stringify(heard.alice)).not.toMatch(/"Orc"/);
  });

  it('credits no kill of a creature the player does not see while the table rule unseenKillFeatures is off: no hook, no temporary hit points', async () => {
    const warlock = { ...sheet('Aldra'), classes: [{ name: 'Warlock', level: 5 }], stats: { ...sheet('Aldra').stats, charisma: { score: 16, modifier: 3 } }, featuresAndTraits: [{ name: "Dark One's Blessing" }] };
    await prisma.character.update({ where: { id: pcId }, data: { data: toJson(warlock) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { rules: { unseenKillFeatures: false } } });
    try {
      await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => (t.id === 'orc' ? { ...t, obscured: true, hp: { current: 5, max: 9887, temp: 0 } } : t))) } });
      const { eventId } = await ask('alice', 'combat.request', { ...attack, mapId });
      await until(() => last('gm', eventId!)?.stage === 'resolved', 'the resolved event');
      expect(await ask('gm', 'combat.apply', { eventId })).toMatchObject({ ok: true });
      await until(() => last('alice', eventId!)?.stage === 'applied', 'Alice\'s applied copy');
      expect((await tokenOnMap('orc')).hp?.current).toBe(0);
      await quiet();
      expect(heard.alice.filter(([e]) => e === 'effect.hook')).toEqual([]);
      expect(((await prisma.character.findUniqueOrThrow({ where: { id: pcId } })).data as { hp: { temporary: number } }).hp.temporary).toBe(0);
    } finally {
      await prisma.campaign.update({ where: { id: campaignId }, data: { rules: {} } });
    }
  });

  it('still waits for the GM when the player\'s creature is gone by the time the last save is answered', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto' } } });
    const { eventId } = await ask('alice', 'combat.request', { kind: 'save', mapId, actorTokenId: 'pc', targetTokenIds: ['bob', 'orc'], ability: 'dex' });
    await until(() => last('gm', eventId!)?.targets.find((t) => 'tokenId' in t.creature && t.creature.tokenId === 'bob')?.pending === true, 'Brannoc\'s waiting save');
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().filter((t) => t.id !== 'pc')) } });
    expect(await ask('bob', 'combat.save', { eventId, tokenId: 'bob', choice: 'fail' })).toMatchObject({ ok: true });
    await until(() => last('gm', eventId!)?.stage === 'resolved', 'the resolved event');
    await quiet();
    expect(last('gm', eventId!)?.stage).toBe('resolved');
    expect((await tokenOnMap('orc')).hp?.current).toBe(9887);
  });

  it('names an NPC sheet\'s attack by its token to players, by its sheet to the GM, live and in the history', async () => {
    const { eventId } = await ask('gm', 'combat.request', { ...attack, mapId, actorTokenId: 'warden', targetTokenId: 'orc' });
    await until(() => last('carl', eventId!)?.stage === 'resolved' && last('gm', eventId!)?.stage === 'resolved', 'the resolved event');
    await quiet();
    type Rolled = { id: string; characterName: string | null; breakdown?: Record<string, unknown>; combatEventId?: string };
    const rolledTo = (who: Who) => heard[who].filter(([e, p]) => e === 'dice.rolled' && (p as Rolled).combatEventId === eventId).map(([, p]) => p as Rolled);
    expect(rolledTo('carl').length).toBeGreaterThan(0);
    for (const r of rolledTo('carl')) {
      expect(r.characterName).toBe('Warden');
      expect(r.breakdown).not.toHaveProperty('sheet');
    }
    expect(last('carl', eventId!)?.actor).toMatchObject({ name: 'Warden' });
    expect(rolledTo('gm').length).toBeGreaterThan(0);
    expect(rolledTo('gm').map((r) => r.characterName)).toEqual(rolledTo('gm').map(() => NPC_NAME));
    expect(JSON.stringify(heard.carl)).not.toContain(NPC_NAME);

    const mine = (body: { rolls: Rolled[] }) => body.rolls.filter((r) => r.combatEventId === eventId);
    const carlLog = mine((await carlAgent.get(`/api/campaigns/${campaignId}/dice-rolls?limit=100`)).body);
    expect(carlLog.length).toBeGreaterThan(0);
    for (const r of carlLog) {
      expect(r.characterName).toBe('Warden');
      expect(r.breakdown).not.toHaveProperty('sheet');
    }
    const gmAgent = request.agent(app);
    expect((await gmAgent.post('/api/auth/login').send({ email: email('gm'), password: TEST_PASSWORD })).status).toBe(200);
    expect(mine((await gmAgent.get(`/api/campaigns/${campaignId}/dice-rolls?limit=100`)).body).map((r) => r.characterName)).toEqual(carlLog.map(() => NPC_NAME));
  });

  it('keeps a plain creature\'s save roll to the GM and its controller: the other players learn the outcome only, live and in the history', async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => (t.id === 'golem' ? { ...t, controlledBy: ids.carl, statBlock: { ac: 87, savingThrows: { dex: 0 } } } : t))) } });
    const { eventId } = await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: null, targetTokenIds: ['orc', 'golem'], ability: 'dex', dc: 39 });
    await until(() => !!last('carl', eventId!)?.targets.find((t) => t.pending), 'the golem\'s waiting save');
    expect(await ask('carl', 'combat.save', { eventId, tokenId: 'golem', choice: 'roll' })).toMatchObject({ ok: true });
    await until(() => last('alice', eventId!)?.stage === 'resolved' && last('carl', eventId!)?.stage === 'resolved' && last('gm', eventId!)?.stage === 'resolved', 'the resolved event');
    await quiet();
    const rollOf = (who: Who, tokenId: string) => last(who, eventId!)!.targets.find((t) => 'tokenId' in t.creature && t.creature.tokenId === tokenId)!;
    const orcRoll = rollOf('gm', 'orc').roll!.rollId;
    const golemRoll = rollOf('gm', 'golem').roll!.rollId;
    const rolledIds = (who: Who) => heard[who].filter(([e]) => e === 'dice.rolled').map(([, p]) => (p as { id: string }).id);
    // Alice: both outcomes, neither roll.
    for (const id of ['orc', 'golem']) {
      expect(rollOf('alice', id).outcome).toBe('fail');
      expect(rollOf('alice', id)).not.toHaveProperty('roll');
    }
    expect(rolledIds('alice')).not.toEqual(expect.arrayContaining([orcRoll]));
    expect(rolledIds('alice')).not.toEqual(expect.arrayContaining([golemRoll]));
    // Carl controls the golem: its roll, not the orc's.
    expect(rollOf('carl', 'golem').roll?.rollId).toBe(golemRoll);
    expect(rollOf('carl', 'orc')).not.toHaveProperty('roll');
    expect(rolledIds('carl')).toContain(golemRoll);
    expect(rolledIds('carl')).not.toContain(orcRoll);
    const carlLog = JSON.stringify((await carlAgent.get(`/api/campaigns/${campaignId}/dice-rolls?limit=100`)).body);
    expect(carlLog).toContain(golemRoll);
    expect(carlLog).not.toContain(orcRoll);
  });

  it('keeps the same rolls from a player\'s AI summary as from their dice history (a plain creature\'s save: its controller and the GM only)', async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => (t.id === 'golem' ? { ...t, controlledBy: ids.carl, statBlock: { ac: 87, savingThrows: { dex: 0 } } } : t))) } });
    const { eventId } = await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: null, targetTokenIds: ['orc', 'golem'], ability: 'dex', dc: 39 });
    await until(() => !!last('carl', eventId!)?.targets.find((t) => t.pending), 'the golem\'s waiting save');
    expect(await ask('carl', 'combat.save', { eventId, tokenId: 'golem', choice: 'roll' })).toMatchObject({ ok: true });
    await until(() => last('alice', eventId!)?.stage === 'resolved' && last('carl', eventId!)?.stage === 'resolved', 'the resolved event');
    const log = (who: Who, isGM = false) => visibleLog(campaignId, ids[who], isGM, new Date(0), new Date());
    // Alice: neither save. Carl: the golem's, not the orc's. The GM: both.
    expect(await log('alice')).not.toMatch(/(Orc|Golem) rolled [^\n]*Save/);
    expect(await log('carl')).toMatch(/Golem rolled [^\n]*Save/);
    expect(await log('carl')).not.toMatch(/Orc rolled [^\n]*Save/);
    expect(await log('gm', true)).toMatch(/Orc rolled [^\n]*Save/);
    expect(await log('gm', true)).toMatch(/Golem rolled [^\n]*Save/);
  });

  it('tells a player no damage amount until the GM applies it, then their own creature\'s', async () => {
    const { eventId } = await ask('gm', 'combat.request', { ...attack, mapId, actorTokenId: 'orc', targetTokenId: 'pc', damage: { expression: '1d1+4' } });
    await until(() => last('alice', eventId!)?.stage === 'resolved', 'Alice\'s resolved copy');
    expect(last('gm', eventId!)?.targets[0].damage?.amount).toBe(5);
    // Her character's defenses are the table's (none here), its amount not yet.
    expect(last('alice', eventId!)?.targets[0].damage).toEqual({ applied: false, defenses: [] });
    expect(await ask('gm', 'combat.apply', { eventId })).toMatchObject({ ok: true });
    await until(() => last('alice', eventId!)?.stage === 'applied', 'Alice\'s applied copy');
    expect(last('alice', eventId!)?.targets[0].damage).toMatchObject({ applied: true, amount: 5 });
  });

  it('a critical hit on a character at 0 hit points is two death save failures, a plain hit one, and so is any on who wears adamantine armor', async () => {
    const down = { ...sheet('Aldra'), hp: { maximum: 400, current: 0, temporary: 0 } };
    await place({ pc: { conditions: ['Unconscious'] }, orc: { position: { x: 2, y: 2 } } });
    const armored = { ...down, inventory: [{ name: 'Ring Mail', quantity: 1, equipped: true, armor: { kind: 'heavy', base: 10, adamantine: true } }] };
    for (const [autoCrit, failures, worn] of [[true, 2, down], [false, 1, down], [true, 1, armored]] as const) {
      await prisma.character.update({ where: { id: pcId }, data: { data: toJson(worn) } });
      const { eventId } = await ask('gm', 'combat.request', { ...attack, mapId, actorTokenId: 'orc', targetTokenId: 'pc', autoCrit, damage: { expression: '1d1' } });
      await until(() => last('gm', eventId!)?.stage === 'resolved', 'the resolved event');
      expect(last('gm', eventId!)?.targets[0]).toMatchObject({ outcome: 'hit' });
      expect(!!last('gm', eventId!)?.targets[0].critical).toBe(failures === 2);
      expect(await ask('gm', 'combat.apply', { eventId })).toMatchObject({ ok: true });
      await until(() => last('gm', eventId!)?.stage === 'applied', 'the applied event');
      const data = (await prisma.character.findUniqueOrThrow({ where: { id: pcId } })).data as { deathSaves: { failures: number } };
      expect(data.deathSaves.failures).toBe(failures);
    }
  });
});

describe('what 0 hit points does to a sheet', () => {
  /** An orc's hit takes `target`'s sheet from 5 hit points to 0: what the GM's event proposes for it. */
  async function dropped(sheetId: string, target: string, npc: boolean | null): Promise<string | undefined> {
    await prisma.character.update({ where: { id: sheetId }, data: { npc, data: toJson({ ...sheet('Any'), hp: { maximum: 400, current: 5, temporary: 0 } }) } });
    const { eventId } = await ask('gm', 'combat.request', { ...attack, mapId, actorTokenId: 'orc', targetTokenId: target });
    await until(() => last('gm', eventId!)?.stage === 'resolved', 'the resolved event');
    return last('gm', eventId!)?.targets[0].consequences?.[0]?.kind;
  }

  it('reads the mark: a GM\'s sheet marked a PC goes down (death saves), a player\'s sheet marked an NPC is killed', async () => {
    expect(await dropped(npcId, 'warden', false)).toBe('down');
    expect(await dropped(pcId, 'pc', true)).toBe('killed');
  });

  it('judges a sheet not marked yet by its owner\'s role, as before', async () => {
    expect(await dropped(npcId, 'warden', null)).toBe('killed');
    expect(await dropped(pcId, 'pc', null)).toBe('down');
  });
});

describe('a magical weapon', () => {
  it('meets a resistance to nonmagical attacks the same when it is resolved and when the GM applies it', async () => {
    const { eventId } = await ask('alice', 'combat.request', {
      ...attack, mapId, targetTokenId: 'golem', traits: { magical: true },
      damage: { expression: '1d1+19', parts: [{ expression: '1d1+19', type: 'slashing' }] },
    });
    await until(() => last('gm', eventId!)?.stage === 'resolved', 'the resolved event');
    expect(last('gm', eventId!)?.targets[0].damage).toMatchObject({ amount: 20, defenses: [] });
    expect(await ask('gm', 'combat.apply', { eventId })).toMatchObject({ ok: true });
    await until(() => last('gm', eventId!)?.stage === 'applied', 'the applied event');
    expect(last('gm', eventId!)?.targets[0].damage).toMatchObject({ amount: 20, applied: true });
    expect((await tokenOnMap('golem')).hp?.current).toBe(480);
  });
});

describe('refusals', () => {
  it('answers an id the player is not sent as a token that is not there, and refuses a player\'s DC and another\'s creature', async () => {
    const hidden = await ask('alice', 'combat.request', { ...attack, mapId, targetTokenId: 'lurker' });
    const none = await ask('alice', 'combat.request', { ...attack, mapId, targetTokenId: 'nobody' });
    expect(hidden).toEqual({ ok: false, error: 'Token not found' });
    expect(none).toEqual(hidden);
    expect(await ask('alice', 'combat.request', { kind: 'save', mapId, actorTokenId: 'pc', targetTokenIds: ['orc'], ability: 'dex', dc: 20 }))
      .toMatchObject({ ok: false, error: 'Only the DM sets a DC or what a passed save does' });
    // Only the actor token's controller acts with it: not another player's character, not the GM's creature.
    expect(await ask('alice', 'combat.request', { ...attack, mapId, actorTokenId: 'bob' })).toEqual({ ok: false, error: 'Only the creature\'s player or the DM can act with it' });
    expect(await ask('alice', 'combat.request', { ...attack, mapId, actorTokenId: 'orc', targetTokenId: 'pc' })).toEqual({ ok: false, error: 'Only the creature\'s player or the DM can act with it' });
    // Owning the sheet is not enough: a token of Alice's character that she does not control.
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => (t.id === 'pc' ? { ...t, controlledBy: null } : t))) } });
    expect(await ask('alice', 'combat.request', { ...attack, mapId })).toEqual({ ok: false, error: 'Only the creature\'s player or the DM can act with it' });
    expect(await ask('spec', 'combat.request', { ...attack, mapId })).toMatchObject({ ok: false });
  });

  it('refuses a save with no DC and an attack that cannot be rolled, and stores nothing for them', async () => {
    const before = await prisma.combatEvent.count({ where: { campaignId } });
    expect(await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: null, targetTokenIds: ['orc'], ability: 'dex' })).toMatchObject({ ok: false });
    expect(await ask('alice', 'combat.request', { ...attack, mapId, roll: { expression: '1d20+' } })).toMatchObject({ ok: false });
    expect(await prisma.combatEvent.count({ where: { campaignId } })).toBe(before);
  });

  it('answers a caster whose area holds only a creature they are not sent as one whose area is empty: the id, and where the area went off', async () => {
    const cast = (anchorX: number, anchorY: number) => ask('alice', 'combat.request', {
      kind: 'save', mapId, actorTokenId: 'pc', targetTokenIds: [], ability: 'dex', spell: { name: 'Fireball', slotLevel: 3 },
      area: { shape: 'sphere', anchorX, anchorY, sizeFt: 5, exact: true }, damage: { expression: '1d1+19', parts: [{ expression: '1d1+19', type: 'fire' }] },
    });
    // The lurker's centre: (5 + 0.5) * 50 across, (10 - 5 - 0.5) * 50 down.
    const hidden = await cast(275, 225);
    await quiet();
    const heardHidden = heard.alice.map(([e]) => e);
    heard.alice = [];
    const empty = await cast(475, 25);
    await quiet();
    expect(Object.keys(hidden).sort()).toEqual(Object.keys(empty).sort());
    expect(hidden).toMatchObject({ ok: true, groupId: null });
    expect(heardHidden).toEqual(['combat.area']);
    expect(heard.alice.map(([e]) => e)).toEqual(['combat.area']);
    // The GM got the hidden one.
    expect(last('gm', hidden.eventId!)?.targets.map((t) => ('tokenId' in t.creature ? t.creature.tokenId : '?'))).toEqual(['lurker']);
  });
});

describe('a save\'s area by the squares it touches (table rule areaHit)', () => {
  // A 5 ft sphere placed freely in the empty square (3, 4): it covers part of the orc's square beside it, (4, 4), not its centre, 60 px off.
  const cast = () => ask('gm', 'combat.request', {
    kind: 'save', mapId, actorTokenId: null, targetTokenIds: [], ability: 'dex', dc: 39,
    area: { shape: 'sphere', anchorX: 165, anchorY: 275, sizeFt: 5, exact: true },
  });

  it('adds a creature whose square the area touches; under the centre rule the area is empty', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { rules: { areaHit: 'touch' } } });
    const touched = await cast();
    expect(touched).toMatchObject({ ok: true });
    await until(() => !!last('gm', touched.eventId!), 'the event');
    const targets = last('gm', touched.eventId!)!.targets;
    expect(targets.map((t) => ('tokenId' in t.creature ? t.creature.tokenId : '?'))).toEqual(['orc']);
    expect(targets[0]).toMatchObject({ added: true });

    await prisma.campaign.update({ where: { id: campaignId }, data: { rules: { areaHit: 'centre' } } });
    const centre = await cast();
    await quiet();
    expect(centre).toMatchObject({ ok: true, groupId: null });
    expect(last('gm', centre.eventId!)).toBeUndefined();
  });
});

describe('the shape of a cast on everyone\'s map', () => {
  const BURST = { shape: 'sphere' as const, anchorX: 225, anchorY: 275, sizeFt: 5, exact: true };
  const FIRE = { expression: '1d1+19', parts: [{ expression: '1d1+19', type: 'fire' }] };
  /** Over the orc (4, 4) alone, by Alice's character unless said otherwise. */
  const cast = (over: object = {}, who: Who = 'alice') => ask(who, 'combat.request', {
    kind: 'save', mapId, actorTokenId: 'pc', targetTokenIds: [], ability: 'dex', spell: { name: 'Fireball', slotLevel: 3 }, area: BURST, damage: FIRE, ...over,
  });
  const moments = (who: Who, id?: string) => heard[who].filter(([e, p]) => e === 'combat.area' && (p as CombatAreaMoment).eventId === id).map(([, p]) => p as CombatAreaMoment);
  const shape = { ...BURST, mapId: expect.any(String), damageType: 'fire' };

  it('goes to everyone who sees the caster: the moment once, the outline with the event until its damage is applied, whether the caster\'s page is open or not', async () => {
    const { eventId } = await cast();
    await until(() => WHO.every((who) => last(who, eventId!)?.stage === 'resolved'), 'the event on every socket');
    for (const who of WHO) {
      expect(moments(who, eventId)).toEqual([{ eventId, area: { ...BURST, mapId, damageType: 'fire' }, spell: expect.objectContaining({ name: 'Fireball' }), secret: false, ...(who === 'gm' && { actorTokenId: 'pc' }) }]);
      expect(last(who, eventId!)?.area).toEqual({ ...BURST, mapId, damageType: 'fire' });
    }
    // Before the event, so that it bursts first and stands then.
    expect(heard.carl.findIndex(([e]) => e === 'combat.area')).toBeLessThan(heard.carl.findIndex(([e]) => e === 'combat.event'));
    // A page that loads now has the outline, no second burst.
    sockets.carl.emit('reactions.request_state');
    await until(() => eventsOf('carl', eventId!).length > 1, 'the event again');
    expect(last('carl', eventId!)?.area).toEqual(shape);
    sockets.alice.disconnect();
    try {
      expect(await ask('gm', 'combat.apply', { eventId })).toMatchObject({ ok: true });
      await until(() => last('carl', eventId!)?.stage === 'applied', 'the applied event');
      for (const who of ['gm', 'bob', 'carl', 'spec'] as const) {
        expect(last(who, eventId!)).not.toHaveProperty('area');
        expect(moments(who, eventId)).toHaveLength(1);
      }
    } finally {
      sockets.alice = await server.connectAndAuth(await server.loginAs(ids.alice), campaignId);
      sockets.alice.onAny((event: string, payload: unknown) => { heard.alice.push([event, payload]); });
    }
  });

  it('stands no longer than its saves where it deals no damage', async () => {
    const { eventId } = await cast({ damage: undefined, targetTokenIds: ['bob'], spell: { name: 'Color Spray', slotLevel: 1 } });
    await until(() => last('carl', eventId!)?.stage === 'rolled', 'the event');
    expect(last('carl', eventId!)?.area).toEqual({ ...BURST, mapId });
    expect(await ask('bob', 'combat.save', { eventId, tokenId: 'bob', choice: 'fail' })).toMatchObject({ ok: true });
    await until(() => last('carl', eventId!)?.stage === 'resolved', 'the resolved event');
    for (const who of WHO) expect(last(who, eventId!)).not.toHaveProperty('area');
  });

  it('looks the same over nobody and over a creature nobody is sent: the moment alone, never the caster\'s only', async () => {
    const empty = await cast({ area: { ...BURST, anchorX: 475, anchorY: 25 } });
    const hidden = await cast({ area: { ...BURST, anchorX: 275, anchorY: 225 } });
    await until(() => last('gm', hidden.eventId!)?.stage === 'resolved', 'the hidden creature\'s event');
    await quiet();
    for (const who of PLAYERS) {
      const [first, second] = [empty, hidden].map(({ eventId }) => moments(who, eventId).map(({ eventId: _id, area: { anchorX: _x, anchorY: _y, ...area }, ...rest }) => ({ ...rest, area })));
      expect(first).toHaveLength(1);
      expect(second).toEqual(first);
      expect(eventsOf(who, hidden.eventId!)).toEqual([]);
      expect(JSON.stringify(heard[who])).not.toMatch(HIDDEN_LEAK);
    }
    expect(await ask('gm', 'combat.apply', { eventId: hidden.eventId })).toMatchObject({ ok: true });
    await quiet();
    for (const who of PLAYERS) expect(eventsOf(who, hidden.eventId!)).toEqual([]);
  });

  it('keeps the area of a caster a player is not sent, and of a secret cast, to who may know it', async () => {
    await place({ golem: { visible: false } });
    const unseen = await cast({ actorTokenId: 'golem', dc: 39, secret: false }, 'gm');
    await until(() => PLAYERS.every((who) => last(who, unseen.eventId!)?.stage === 'resolved'), 'the event with its caster masked');
    const secret = await cast({ actorTokenId: 'orc', dc: 39, secret: true, targetTokenIds: ['pc'], area: { ...BURST, anchorX: 75, anchorY: 425 } }, 'gm');
    const nobody = await cast({ actorTokenId: 'golem', dc: 39, secret: false, area: { ...BURST, anchorX: 475, anchorY: 25 } }, 'gm');
    await until(() => last('gm', secret.eventId!)?.stage === 'resolved', 'the secret event');
    await quiet();
    for (const who of PLAYERS) {
      expect(heard[who].filter(([e]) => e === 'combat.area')).toEqual([]);
      expect(last(who, unseen.eventId!)).not.toHaveProperty('area');
      expect(JSON.stringify(heard[who])).not.toMatch(/anchorX|"sizeFt"/);
    }
    for (const { eventId } of [unseen, secret, nobody]) expect(moments('gm', eventId)).toHaveLength(1);
    expect(moments('gm', secret.eventId)[0].secret).toBe(true);
    expect(last('gm', secret.eventId!)?.area).toMatchObject({ anchorX: 75, anchorY: 425 });
  });

  describe('with its caster under the map\'s manual fog, which the players\' pages hold and do not draw', () => {
    const fog = (...under: Array<[number, number]>) => {
      const revealed = new Array(100).fill(true);
      for (const [x, y] of under) revealed[(9 - y) * 10 + x] = false;
      return prisma.map.update({ where: { id: mapId }, data: { fogEnabled: true, fogData: toJson({ fogCols: 10, fogRows: 10, cellPx: 50, revealed }) } });
    };
    afterEach(async () => { await prisma.map.update({ where: { id: mapId }, data: { fogEnabled: false, fogData: Prisma.DbNull } }); });
    /** All a member hears of this cast, prompts and rolls too, without what is its own each time. */
    const told = (who: Who, eventId: string) => heard[who].filter(([, p]) => JSON.stringify(p).includes(eventId))
      .map(([e, p]) => [e, JSON.stringify(p).replaceAll(eventId, 'ID').replace(/"(createdAt|rollId|id|timestamp|messageId)":"[^"]*"/g, '"$1":"*"').replace(/"(total|face|natural|result)":-?\d+/g, '"$1":0')]);
    const AT_BOB = { targetTokenIds: ['bob'], area: { ...BURST, anchorX: 125, anchorY: 425 } };

    it('tells no player a thing over nobody, and the GM all', async () => {
      await fog([8, 8]);
      const { eventId } = await cast({ actorTokenId: 'golem', dc: 39, secret: false, area: { ...BURST, anchorX: 475, anchorY: 25 } }, 'gm');
      await until(() => moments('gm', eventId).length === 1, 'the GM\'s moment');
      await quiet();
      for (const who of PLAYERS) expect(told(who, eventId!)).toEqual([]);
    });

    it('reads over a creature they see as the cast of one they are not sent, its save\'s card and a reload with it', async () => {
      const run = async () => {
        const { eventId } = await cast({ actorTokenId: 'golem', dc: 39, secret: false, ...AT_BOB }, 'gm');
        await until(() => PLAYERS.every((who) => !!last(who, eventId!)) && heard.bob.some(([e, p]) => e === 'combat.save.prompt' && (p as { eventId: string }).eventId === eventId), 'the event and the prompt');
        await quiet();
        for (const who of PLAYERS) sockets[who].emit('reactions.request_state');
        await until(() => PLAYERS.every((who) => eventsOf(who, eventId!).length > 1), 'the event again');
        await quiet();
        expect(last('gm', eventId!)).toMatchObject({ area: { anchorX: 125 }, actor: { tokenId: 'golem' } });
        const heardThen = PLAYERS.map((who) => told(who, eventId!));
        // Closed, so that the next one's reload does not send it again.
        await prisma.combatEvent.delete({ where: { id: eventId } });
        return heardThen;
      };
      await fog([8, 8]);
      const fogged = await run();
      expect(JSON.stringify(fogged)).not.toMatch(/Golem|golem|Fireball|anchorX|sizeFt/);
      await prisma.map.update({ where: { id: mapId }, data: { fogEnabled: false } });
      await place({ golem: { visible: false } });
      // The roll of a token hidden by hand is the GM's alone; a fogged one's names nobody.
      const said = (all: typeof fogged) => all.map((list) => list.filter(([e]) => e !== 'dice.rolled'));
      expect(said(await run())).toEqual(said(fogged));
    });

    it('still shows everyone the shape of one that is drawn, and a player the one of their own creature under it', async () => {
      await fog([8, 8], [1, 1]);
      const drawn = await cast({ actorTokenId: 'orc', dc: 39, secret: false, ...AT_BOB }, 'gm');
      const own = await cast({ area: { ...BURST, anchorX: 475, anchorY: 25 } });
      await until(() => WHO.every((who) => !!last(who, drawn.eventId!)?.area), 'the outline');
      await until(() => moments('alice', own.eventId).length === 1, 'her own moment');
      await quiet();
      for (const who of WHO) expect(moments(who, drawn.eventId)).toHaveLength(1);
      for (const who of ['bob', 'carl', 'spec'] as const) expect(moments(who, own.eventId)).toEqual([]);
      await prisma.combatEvent.delete({ where: { id: drawn.eventId } });
    });
  });

  it('ends once, with their own last copy, for who is no more sent the event, and says nothing to who never had it', async () => {
    const { eventId } = await cast();
    await until(() => WHO.every((who) => !!last(who, eventId!)?.area), 'the outline');
    const before = last('carl', eventId!)!;
    await place({ orc: { visible: false }, pc: { visible: false } });
    expect(await ask('gm', 'combat.apply', { eventId })).toMatchObject({ ok: true });
    await until(() => last('gm', eventId!)?.stage === 'applied' && !last('carl', eventId!)?.area, 'the end of the outline');
    await quiet();
    const { area: _area, ...rest } = before;
    expect(eventsOf('carl', eventId!)).toEqual([before, rest]);
    // Never sent anything: nothing now either.
    const unseen = await cast({ actorTokenId: 'golem', dc: 39, secret: false, area: { ...BURST, anchorX: 275, anchorY: 225 } }, 'gm');
    expect(await ask('gm', 'combat.apply', { eventId: unseen.eventId })).toMatchObject({ ok: true });
    await until(() => last('gm', unseen.eventId!)?.stage === 'applied', 'the applied event');
    await quiet();
    for (const who of PLAYERS) expect(eventsOf(who, unseen.eventId!)).toEqual([]);
  });

  it('is gone from a kept copy where the event has none any more, and from one that is ten minutes old', async () => {
    const { eventId } = await cast();
    await until(() => !!last('carl', eventId!)?.area, 'the outline');
    const row = await prisma.combatEvent.findUniqueOrThrow({ where: { id: eventId } });
    const past = async () => (await pastCombatEvents(campaignId, { userId: ids.carl, role: 'PLAYER' }, await prisma.combatEvent.findMany({ where: { id: eventId } }))).sent.get(eventId!);
    expect(await past()).toMatchObject({ stage: 'resolved', area: { anchorX: 225 } });
    const { area: _area, ...without } = row.data as Record<string, unknown>;
    await prisma.combatEvent.update({ where: { id: eventId }, data: { data: toJson(without) } });
    expect(await past()).not.toHaveProperty('area');
    await prisma.combatEvent.update({ where: { id: eventId }, data: { data: toJson({ ...(row.data as object), createdAt: new Date(Date.now() - 11 * 60_000).toISOString() }) } });
    expect(await past()).not.toHaveProperty('area');
    heard.carl = [];
    sockets.carl.emit('reactions.request_state');
    await until(() => !!last('carl', eventId!), 'the event again');
    expect(last('carl', eventId!)).not.toHaveProperty('area');
  });

  it('is told once for a request sent twice, and nothing for one without an area, as an older page sends it', async () => {
    const requestId = randomUUID();
    const [a, b] = await Promise.all([cast({ requestId }), cast({ requestId })]);
    expect(b.eventId).toBe(a.eventId);
    const plain = await cast({ area: undefined, targetTokenIds: ['orc'] });
    await until(() => last('carl', plain.eventId!)?.stage === 'resolved', 'the event without an area');
    expect(moments('carl', a.eventId)).toHaveLength(1);
    expect(moments('carl', plain.eventId)).toEqual([]);
    for (const who of WHO) expect(last(who, plain.eventId!)).not.toHaveProperty('area');
  });

  it('leaves the maps when the cast is taken back, by its own creature only', async () => {
    setState(campaignId, { active: true, round: 1, currentTokenId: 'pc', turnId: 't1', combatants: ['pc', 'bob'].map((tokenId, i) => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 20 - i, hp: null, type: 'player', disposition: null, characterId: null })) });
    try {
      const { eventId } = await cast({ spend: true });
      await until(() => !!last('carl', eventId!)?.area, 'the outline');
      const undo = (who: Who, tokenId: string) => ask(who, 'economy.set', { tokenId, patch: { undo: { event: eventId } } });
      expect((await undo('bob', 'bob')).ok).toBe(false);
      expect(last('carl', eventId!)?.area).toBeDefined();
      expect(await undo('alice', 'pc')).toMatchObject({ ok: true });
      await until(() => !last('carl', eventId!)?.area, 'the outline gone');
      expect(last('carl', eventId!)?.stage).toBe('resolved');
      for (const who of WHO) expect(moments(who, eventId)).toHaveLength(1);
    } finally {
      clearState(campaignId);
    }
  });
});

describe('a save with an area', () => {
  it('names a creature\'s action on its save prompt, to a player only where they are told its name', async () => {
    for (const [actorTokenId, told, nameHidden] of [['orc', 'Acid Breath'], ['lurker', undefined], ['orc', undefined, true]] as const) {
      if (nameHidden) await place({ orc: { nameHidden: true } });
      heard.alice = [];
      const { eventId } = await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId, targetTokenIds: ['pc'], ability: 'dex', dc: 39, secret: false, action: { name: 'Acid Breath' } });
      await until(() => heard.alice.some(([e]) => e === 'combat.save.prompt'), 'the prompt');
      expect(heard.alice.find(([e]) => e === 'combat.save.prompt')![1]).toMatchObject({ eventId });
      expect((heard.alice.find(([e]) => e === 'combat.save.prompt')![1] as { action?: string }).action).toBe(told);
      expect(await ask('alice', 'combat.save', { eventId, tokenId: 'pc', choice: 'fail' })).toMatchObject({ ok: true });
    }
  });

  it('asks no dead creature in the area: a character at 0 hit points still is asked', async () => {
    await place({ orc: { hp: { current: 0, max: 9887, temp: 0 } } });
    await prisma.character.update({ where: { id: pcId }, data: { data: toJson({ ...sheet('Aldra'), hp: { maximum: 400, current: 0, temporary: 0 } }) } });
    const { eventId } = await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: null, targetTokenIds: [], ability: 'dex', dc: 39, secret: true, area: { shape: 'sphere', anchorX: 250, anchorY: 250, sizeFt: 500 } });
    await until(() => !!last('gm', eventId!), 'the event');
    const asked = last('gm', eventId!)!.targets.map((t) => ('tokenId' in t.creature ? t.creature.tokenId : '?'));
    expect(asked).not.toContain('orc');
    expect(asked).toEqual(expect.arrayContaining(['pc', 'bob', 'lurker']));
  });

  it('rolls a secret save of a player\'s creature on the server: no prompt its player could not answer, none again on a reload', async () => {
    const { eventId } = await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: null, targetTokenIds: ['pc', 'orc'], ability: 'dex', dc: 39, secret: true });
    await until(() => last('gm', eventId!)?.stage === 'resolved', 'the resolved event');
    const pc = last('gm', eventId!)!.targets.find((t) => 'tokenId' in t.creature && t.creature.tokenId === 'pc');
    expect(pc?.pending).toBeUndefined();
    expect(pc?.outcome).toMatch(/^(success|fail)$/);
    sockets.alice.emit('reactions.request_state');
    await quiet();
    expect(heard.alice.some(([e]) => e === 'combat.save.prompt')).toBe(false);
    expect(eventsOf('alice', eventId!)).toEqual([]);
    // The GM's secret: the server's roll of Alice's save reaches her in no form.
    expect(heard.alice.some(([e]) => e === 'dice.rolled' || e === 'dice.rolled.secret')).toBe(false);
  });

  it('sends no player the prompt of a secret save stored waiting from before, refuses their answer to it, and the GM\'s resolve rolls it', async () => {
    const { eventId } = await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: null, targetTokenIds: ['pc'], ability: 'dex', dc: 39 });
    await until(() => heard.alice.some(([e]) => e === 'combat.save.prompt'), 'Alice\'s prompt');
    // As a secret event stored before the server rolled those itself: Alice's creature still waiting.
    const row = await prisma.combatEvent.findUniqueOrThrow({ where: { id: eventId! } });
    await prisma.combatEvent.update({ where: { id: eventId! }, data: { secret: true, data: toJson({ ...(row.data as object), secret: true }) } });
    heard.alice = [];
    sockets.alice.emit('reactions.request_state');
    const gmPrompt = new Promise<void>((resolve) => { sockets.gm.once('combat.save.prompt', () => resolve()); });
    sockets.gm.emit('reactions.request_state');
    await gmPrompt;
    await quiet();
    expect(heard.alice.some(([e]) => e === 'combat.save.prompt')).toBe(false);
    // Her old prompt still in hand: the answer is refused as any save not hers.
    expect(await ask('alice', 'combat.save', { eventId, tokenId: 'pc', choice: 'roll' })).toEqual({ ok: false, error: 'That save is not yours to answer' });
    expect(await ask('gm', 'combat.resolve', { eventId })).toMatchObject({ ok: true });
    await until(() => last('gm', eventId!)?.stage === 'resolved', 'the resolved event');
  });

  it('waits for the players\' creatures, rolls the others, adds a hidden one for the GM alone, and keeps the DC to whose save it is', async () => {
    const answer = await ask('gm', 'combat.request', {
      kind: 'save', mapId, actorTokenId: null, targetTokenIds: ['pc', 'bob'], ability: 'dex', dc: 39,
      area: { shape: 'sphere', anchorX: 250, anchorY: 250, sizeFt: 500 },
      damage: { expression: '1d1+19', parts: [{ expression: '1d1+19', type: 'fire' }] },
      spell: { name: 'Fireball', slotLevel: 3 },
    });
    expect(answer).toMatchObject({ ok: true });
    const id = answer.eventId!;
    await until(() => !!last('gm', id), 'the event');

    const gm = last('gm', id) as CombatEvent;
    expect(gm.stage).toBe('rolled');
    const byId = (e: CombatEventSent, t: string) => e.targets.find((x) => 'tokenId' in x.creature && x.creature.tokenId === t);
    expect(byId(gm, 'pc')).toMatchObject({ pending: true });
    expect(byId(gm, 'bob')).toMatchObject({ pending: true });
    expect(byId(gm, 'orc')).toMatchObject({ outcome: 'fail', added: true, damage: { amount: 10 } });
    expect(byId(gm, 'lurker')).toMatchObject({ outcome: 'fail', added: true });

    // The prompt, without the DC: the campaign shows its players no target numbers.
    await until(() => heard.alice.some(([e]) => e === 'combat.save.prompt'), 'Alice\'s prompt');
    expect(heard.alice.find(([e]) => e === 'combat.save.prompt')?.[1]).toMatchObject({ eventId: id, tokenId: 'pc', dc: null, ability: 'dex', spell: 'Fireball' });
    expect(heard.carl.some(([e]) => e === 'combat.save.prompt')).toBe(false);
    // A reload sends it again.
    const before = heard.alice.filter(([e]) => e === 'combat.save.prompt').length;
    sockets.alice.emit('reactions.request_state');
    await until(() => heard.alice.filter(([e]) => e === 'combat.save.prompt').length > before, 'the prompt again');

    const carl = last('carl', id)!;
    expect(carl.against).toEqual({ kind: 'dc', ability: 'dex' });
    expect(carl.targets.map((t) => ('tokenId' in t.creature ? t.creature.tokenId : 'masked')).sort()).toEqual(['bob', 'golem', 'orc', 'pc', 'warden']);
    expect(last('alice', id)?.against).toEqual({ kind: 'dc', dc: 39, ability: 'dex' });

    // Only the creature's player answers it.
    expect(await ask('carl', 'combat.save', { eventId: id, tokenId: 'pc', choice: 'fail' })).toMatchObject({ ok: false });
    expect(await ask('alice', 'combat.save', { eventId: id, tokenId: 'pc', choice: 'roll' })).toMatchObject({ ok: true });
    await until(() => !byId(last('gm', id)!, 'pc')?.pending, 'Alice\'s save');
    expect(last('gm', id)?.stage).toBe('rolled');
    expect(await ask('alice', 'combat.save', { eventId: id, tokenId: 'pc', choice: 'roll' })).toMatchObject({ ok: false, error: 'That save is answered already' });
    // A d20 face rolled at the table is taken only where the campaign rolls its dice there.
    expect(await ask('bob', 'combat.save', { eventId: id, tokenId: 'bob', choice: 'face', face: 20 })).toEqual({ ok: false, error: FACE_REFUSAL });
    expect(byId(last('gm', id)!, 'bob')).toMatchObject({ pending: true });
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { dice: 'table' } } });
    expect(await ask('bob', 'combat.save', { eventId: id, tokenId: 'bob', choice: 'face', face: 20 })).toMatchObject({ ok: true });
    await until(() => last('gm', id)?.stage === 'resolved', 'the resolved event');
    expect(byId(last('gm', id)!, 'bob')).toMatchObject({ outcome: 'fail', roll: { face: 20 }, damage: { amount: 20, applied: false } });

    expect(await ask('gm', 'combat.apply', { eventId: id })).toMatchObject({ ok: true });
    await until(() => last('gm', id)?.stage === 'applied', 'the applied event');
    expect(await sheetHp(bobPcId)).toBe(280);
    expect((await tokenOnMap('lurker')).hp?.current).toBe(9877);

    // The history a player reads holds none of the hidden creature's rolls.
    const lurkerRoll = byId(last('gm', id)!, 'lurker')?.roll?.rollId;
    expect(lurkerRoll).toBeDefined();
    const history = await carlAgent.get(`/api/campaigns/${campaignId}/dice-rolls?limit=100`);
    expect(history.status).toBe(200);
    expect(JSON.stringify(history.body)).not.toContain(lurkerRoll!);
    expect(JSON.stringify(history.body)).not.toMatch(HIDDEN_LEAK);

    await quiet();
    for (const who of ['carl', 'spec'] as const) expect(JSON.stringify(heard[who])).not.toMatch(DC_LEAK);
    for (const who of PLAYERS) {
      expect(JSON.stringify(heard[who])).not.toMatch(HIDDEN_LEAK);
      expect(JSON.stringify(heard[who])).not.toMatch(AC_LEAK);
    }
    expect(JSON.stringify(heard.gm)).toMatch(/Lurker/);
  });

  it('keeps an NPC sheet\'s save roll from players who do not read the sheet whole, and tells them the outcome', async () => {
    const { eventId } = await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: null, targetTokenIds: ['warden'], ability: 'dex', dc: 39 });
    await until(() => last('gm', eventId!)?.stage === 'resolved' && last('carl', eventId!)?.stage === 'resolved', 'the resolved event');
    const rollId = last('gm', eventId!)?.targets[0].roll?.rollId;
    expect(rollId).toBeDefined();
    expect(last('carl', eventId!)?.targets[0]).toMatchObject({ outcome: 'fail' });
    expect(last('carl', eventId!)?.targets[0].roll).toBeUndefined();
    await quiet();
    for (const who of PLAYERS) expect(JSON.stringify(heard[who])).not.toContain(rollId!);
  });

  it('a choice of ability: the player\'s pick, checked against the list; the best bonus where the server rolls', async () => {
    // Str 10 (+0), Con 14 (+2) on every sheet here; Dexterity is not offered.
    const choice = { kind: 'save', mapId, actorTokenId: null, ability: 'str', abilities: ['str', 'con'], dc: 39 };
    const npc = await ask('gm', 'combat.request', { ...choice, targetTokenIds: ['warden'] });
    await until(() => last('gm', npc.eventId!)?.stage === 'resolved', 'the NPC\'s save');
    const warden = last('gm', npc.eventId!)!.targets[0];
    expect(warden.ability).toBe('con');
    expect(warden.roll!.total - warden.roll!.face!).toBe(2);
    expect(last('gm', npc.eventId!)?.against).toEqual({ kind: 'dc', dc: 39, ability: 'str', abilities: ['str', 'con'] });

    // A typed d20 face is taken only where the campaign rolls its dice at the table.
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { dice: 'table' } } });
    const { eventId } = await ask('gm', 'combat.request', { ...choice, targetTokenIds: ['pc', 'bob'] });
    await until(() => heard.alice.some(([e, p]) => e === 'combat.save.prompt' && (p as { eventId: string }).eventId === eventId), 'Alice\'s prompt');
    expect(heard.alice.find(([e]) => e === 'combat.save.prompt')?.[1]).toMatchObject({ ability: 'str', abilities: ['str', 'con'] });
    expect(await ask('alice', 'combat.save', { eventId, tokenId: 'pc', choice: 'face', face: 10, ability: 'dex' })).toEqual({ ok: false, error: 'That save is not made with that ability' });
    expect(await ask('alice', 'combat.save', { eventId, tokenId: 'pc', choice: 'face', face: 10, ability: 'str' })).toMatchObject({ ok: true });
    expect(await ask('gm', 'combat.resolve', { eventId })).toMatchObject({ ok: true });
    await until(() => last('gm', eventId!)?.stage === 'resolved', 'the resolved event');
    const [pc, bob] = last('gm', eventId!)!.targets;
    expect(pc).toMatchObject({ ability: 'str', roll: { total: 10, face: 10 }, outcome: 'fail' });
    expect(bob.ability).toBe('con');
    expect(bob.roll!.total - bob.roll!.face!).toBe(2);
    // The DC stays with whose save it is; the choice goes to all.
    expect(last('carl', eventId!)?.against).toEqual({ kind: 'dc', ability: 'str', abilities: ['str', 'con'] });
  });

  describe('a save rolled with real dice, its total typed', () => {
    // Strength 10: a d20's face is the total too, so a roll and a typed total are compared at the same number.
    const asked = async (extra: object = {}) => {
      const { eventId } = await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: null, targetTokenIds: ['pc'], ability: 'str', dc: 15, damage: { expression: '20' }, ...extra });
      await until(() => !!last('alice', eventId!), 'the event');
      return eventId!;
    };
    const result = async (answer: object, extra: object = {}) => {
      const eventId = await asked(extra);
      expect(await ask('alice', 'combat.save', { eventId, tokenId: 'pc', ...answer })).toEqual({ ok: true });
      await until(() => last('gm', eventId)?.stage === 'resolved', 'the resolved event');
      return { eventId, target: last('gm', eventId)!.targets[0] };
    };
    const shape = ({ outcome, damage }: { outcome?: unknown; damage?: unknown }) => ({ outcome, damage });
    beforeEach(async () => { await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { dice: 'table' } } }); });

    it('sends its roller the d20 to throw by ability, after a reload too: kept low for a condition, less 2024 exhaustion, nothing only the GMs know', async () => {
      await prisma.campaign.update({ where: { id: campaignId }, data: { rules: { areaHit: 'centre', exhaustion: '2024-stacking' } } });
      await prisma.character.update({ where: { id: pcId }, data: { data: toJson({ ...sheet('Aldra'), conditions: ['restrained'], exhaustionLevel: 2 }) } });
      const prompt = () => heard.alice.filter(([e]) => e === 'combat.save.prompt').map(([, p]) => p as { eventId: string; d20?: object });
      const eventId = await asked({ abilities: ['str', 'dex'] });
      await until(() => prompt().length > 0, 'the prompt');
      const d20 = { str: { modifier: -4 }, dex: { mode: 'disadvantage', modifier: -4 } };
      expect(prompt().at(-1)).toMatchObject({ eventId });
      expect(prompt().at(-1)!.d20).toEqual(d20);
      heard.alice = [];
      sockets.alice.emit('reactions.request_state');
      await until(() => prompt().some((p) => p.eventId === eventId), 'the prompt again');
      expect(prompt().find((p) => p.eventId === eventId)!.d20).toEqual(d20);
    });

    it.each([[15, 'success'], [14, 'fail']])('a total of %s is a %s, as a roll of it', async (total, outcome) => {
      const rolled = (await result({ choice: 'face', face: total })).target;
      const { target } = await result({ choice: 'typed', total });
      expect(target).toMatchObject({ outcome, roll: { total, face: null } });
      expect(shape(target)).toEqual(shape(rolled));
      const stored = await prisma.diceRoll.findUniqueOrThrow({ where: { id: target.roll!.rollId! } });
      expect(stored).toMatchObject({ result: total, kind: 'save', purpose: expect.stringMatching(/ \(typed\)$/) });
    });

    it('says a natural 20, which decides no save by itself', async () => {
      const { target } = await result({ choice: 'typed', total: 14, natural: 20 });
      expect(target).toMatchObject({ outcome: 'fail', roll: { total: 14, face: 20 } });
      expect((await prisma.diceRoll.findUniqueOrThrow({ where: { id: target.roll!.rollId! } })).purpose).toMatch(/ \(typed, natural 20\)$/);
    });

    it('fails where a condition fails it, whatever is typed', async () => {
      await prisma.character.update({ where: { id: pcId }, data: { data: toJson({ ...sheet('Aldra'), conditions: ['paralyzed'] }) } });
      const { target: typed } = await result({ choice: 'typed', total: 99 });
      expect(typed.roll).toBeUndefined();
      expect(typed.outcome).toBe('fail');
      expect(typed).toEqual((await result({ choice: 'roll' })).target);
    });

    it('is taken where the app rolls its dice too, and marked as typed', async () => {
      await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { dice: 'app' } } });
      const { target } = await result({ choice: 'typed', total: 15 });
      expect(target).toMatchObject({ outcome: 'success', roll: { total: 15, face: null } });
      expect((await prisma.diceRoll.findUniqueOrThrow({ where: { id: target.roll!.rollId! } })).purpose).toMatch(/ \(typed\)$/);
    });

    it('is refused for another\'s creature, to a spectator, twice and out of range', async () => {
      await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { dice: 'app' } } });
      const eventId = await asked();
      const answer = { eventId, tokenId: 'pc', choice: 'typed', total: 15 };
      for (const who of ['bob', 'carl', 'spec'] as const) expect(await ask(who, 'combat.save', answer)).toMatchObject({ ok: false });
      for (const bad of [{ total: 100 }, { total: -21 }, { total: 1.5 }, { total: 15, natural: 2 }, { total: undefined }]) expect(await ask('alice', 'combat.save', { ...answer, ...bad })).toMatchObject({ ok: false });
      expect(last('gm', eventId)!.targets[0]).toMatchObject({ pending: true });
      expect(await ask('alice', 'combat.save', answer)).toEqual({ ok: true });
      expect(await ask('alice', 'combat.save', answer)).toEqual({ ok: false, error: 'That save is answered already' });
    });
  });

  it('resolves at once when the GM says so, rolling what still waits', async () => {
    const { eventId } = await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: null, targetTokenIds: ['pc'], ability: 'dex', dc: 39 });
    await until(() => !!last('gm', eventId!), 'the event');
    expect(await ask('alice', 'combat.resolve', { eventId })).toMatchObject({ ok: false });
    expect(await ask('gm', 'combat.resolve', { eventId })).toMatchObject({ ok: true });
    await until(() => last('gm', eventId!)?.stage === 'resolved', 'the resolved event');
    expect(last('gm', eventId!)?.targets[0]).toMatchObject({ outcome: 'fail' });
  });

  it('rolls a halfling\'s natural 1 again (Lucky) where the server rolls the save, never a d20 its player rolled at the table', async () => {
    const lucky = { ...sheet('Aldra'), featuresAndTraits: [{ name: 'Lucky', description: '', reroll: { type: 'reroll', on: ['save'], atMost: 1 } }] };
    await prisma.character.update({ where: { id: pcId }, data: { data: toJson(lucky) } });
    const ones = jest.spyOn(Math, 'random').mockReturnValue(0);
    try {
      const saved = async (answer: (eventId: string) => Promise<{ ok: boolean }>) => {
        const { eventId } = await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: null, targetTokenIds: ['pc'], ability: 'dex', dc: 39 });
        await until(() => !!last('alice', eventId!), 'the event');
        expect(await answer(eventId!)).toMatchObject({ ok: true });
        await until(() => last('gm', eventId!)?.stage === 'resolved', 'the resolved event');
        const rollId = last('gm', eventId!)!.targets[0].roll!.rollId;
        return (await prisma.diceRoll.findUniqueOrThrow({ where: { id: rollId! } })).purpose;
      };
      expect(await saved((eventId) => ask('gm', 'combat.resolve', { eventId }))).toContain('(Lucky: 1 → 1)');
      expect(await saved((eventId) => ask('alice', 'combat.save', { eventId, tokenId: 'pc', choice: 'roll' }))).toContain('(Lucky: 1 → 1)');
      await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { dice: 'table' } } });
      expect(await saved((eventId) => ask('alice', 'combat.save', { eventId, tokenId: 'pc', choice: 'face', face: 1 }))).not.toContain('Lucky');
    } finally {
      ones.mockRestore();
    }
  });

  it('leaves a GM-only effect out of a save a player reads, its dice and its bonus alike; a creature\'s save only the GMs read counts it', async () => {
    const hex = { name: 'Hex', source: { kind: 'spell', name: 'Hex' }, modifiers: [{ kind: 'minusDice', target: 'save.all', dice: { count: 1, sides: 4 } }, { kind: 'bonus', target: 'save.all', amount: 7 }, { kind: 'roll', on: { kind: 'save' }, mode: 'dis' }] };
    const base = { campaignId, effect: toJson(hex), hidden: true };
    await prisma.activeEffect.createMany({ data: [{ ...base, targetCharacterId: pcId }, { ...base, targetTokenId: 'orc' }] });
    try {
      const { eventId } = await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: null, targetTokenIds: ['pc', 'orc'], ability: 'dex', dc: 39 });
      await ask('gm', 'combat.resolve', { eventId });
      await until(() => last('gm', eventId!)?.stage === 'resolved', 'the resolved event');
      const [pc, orc] = await Promise.all(last('gm', eventId!)!.targets.map((t) => prisma.diceRoll.findUniqueOrThrow({ where: { id: t.roll!.rollId! } })));
      expect(pc.expression).toMatch(/^1d20[+-]\d+$/);
      expect(pc.expression).not.toContain('+8');
      expect(orc.expression).toMatch(/^2d20kl1-1d4\+/);
      // The GM's secret save of the same character: no player reads it, so the effect counts.
      const { eventId: secretId } = await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: null, targetTokenIds: ['pc'], ability: 'dex', dc: 39, secret: true });
      await until(() => last('gm', secretId!)?.stage === 'resolved', 'the resolved secret event');
      const kept = await prisma.diceRoll.findUniqueOrThrow({ where: { id: last('gm', secretId!)!.targets[0].roll!.rollId! } });
      expect(kept.expression).toMatch(/^2d20kl1-1d4\+/);
    } finally {
      await prisma.activeEffect.deleteMany({ where: { campaignId } });
    }
  });

  it.each([
    ['the DM acts with a player\'s hidden token', 'gm', false, {}],
    ['a player asks for in secret', 'alice', true, { secret: true }],
  ] as const)('leaves a GM-only effect out of a secret save that %s: the actor\'s player is sent it', async (_name, asker, visible, more) => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => (t.id === 'pc' ? { ...t, visible } : t))) } });
    const hex = { name: 'Hex', source: { kind: 'spell', name: 'Hex' }, modifiers: [{ kind: 'minusDice', target: 'save.all', dice: { count: 1, sides: 4 } }] };
    await prisma.activeEffect.create({ data: { campaignId, effect: toJson(hex), hidden: true, targetCharacterId: bobPcId } });
    try {
      const { eventId } = await ask(asker, 'combat.request', { kind: 'save', mapId, actorTokenId: 'pc', targetTokenIds: ['bob'], ability: 'dex', ...more });
      await ask('gm', 'combat.resolve', { eventId });
      await until(() => last('gm', eventId!)?.stage === 'resolved' && last('alice', eventId!)?.stage === 'resolved', 'the resolved event');
      const event = last('gm', eventId!)!;
      expect(event.secret).toBe(true);
      expect(last('bob', eventId!)).toBeUndefined();
      const roll = await prisma.diceRoll.findUniqueOrThrow({ where: { id: event.targets[0].roll!.rollId! } });
      expect(roll.expression).toMatch(/^1d20[+-]\d+$/);
    } finally {
      await prisma.activeEffect.deleteMany({ where: { campaignId } });
    }
  });
});

describe('another player\'s character in a resolved event', () => {
  const byId = (e: CombatEventSent | undefined, t: string) => e?.targets.find((x) => 'tokenId' in x.creature && x.creature.tokenId === t);
  /** A GM's fire save on Brannoc (a PC sheet, fire resistance), the Orc (a plain creature, fire resistance) and the Warden (an NPC sheet), resolved and applied. */
  async function appliedSave(): Promise<string> {
    await prisma.character.update({ where: { id: bobPcId }, data: { data: toJson({ ...sheet('Brannoc'), race: 'Tiefling', featuresAndTraits: [{ name: 'Hellish Resistance' }] }) } });
    const { eventId } = await ask('gm', 'combat.request', {
      kind: 'save', mapId, actorTokenId: null, targetTokenIds: ['bob', 'orc', 'warden'], ability: 'dex', dc: 39,
      damage: { expression: '1d1+19', parts: [{ expression: '1d1+19', type: 'fire' }] },
    });
    await until(() => !!last('gm', eventId!), 'the event');
    expect(await ask('gm', 'combat.resolve', { eventId })).toMatchObject({ ok: true });
    await until(() => last('gm', eventId!)?.stage === 'resolved', 'the resolved event');
    expect(await ask('gm', 'combat.apply', { eventId })).toMatchObject({ ok: true });
    await until(() => PLAYERS.every((who) => last(who, eventId!)?.stage === 'applied'), 'every applied copy');
    return eventId!;
  }

  it('shows every member a PC\'s amount and defense marks, and keeps the NPCs\' (switches off) as before', async () => {
    const id = await appliedSave();
    expect(byId(last('gm', id), 'bob')?.damage).toMatchObject({ amount: 10, defenses: ['resistance'] });
    for (const who of ['alice', 'carl', 'spec'] as const) {
      expect(byId(last(who, id), 'bob')?.damage).toEqual({ applied: true, amount: 10, defenses: ['resistance'] });
      expect(byId(last(who, id), 'orc')?.damage).toEqual({ applied: true });
      expect(byId(last(who, id), 'warden')?.damage).toEqual({ applied: true });
    }
  });

  it('treats a player\'s sheet marked an NPC as an NPC: no amount, no marks for the other members', async () => {
    await prisma.character.update({ where: { id: bobPcId }, data: { npc: true } });
    const id = await appliedSave();
    for (const who of ['alice', 'carl', 'spec'] as const) expect(byId(last(who, id), 'bob')?.damage).toEqual({ applied: true });
    expect(byId(last('bob', id), 'bob')?.damage).toMatchObject({ amount: 10 });
  });

  it('leaves out a PC whose token is hidden from the viewer, row and all', async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => (t.id === 'bob' ? { ...t, visible: false } : t))) } });
    const id = await appliedSave();
    for (const who of ['alice', 'carl', 'spec'] as const) {
      expect(last(who, id)).toBeDefined();
      expect(byId(last(who, id), 'bob')).toBeUndefined();
    }
  });
});

describe('a form, a spell\'s save effect and extra critical dice', () => {
  const FORM_LEAK = /[^\w-]7713[^\w-]/;
  // The form's creature: Armor Class 50 against the sheet's 12, Dexterity 30 (+10) and Constitution 20 (+5), resistant to cold.
  let wolfId: string;
  beforeAll(async () => {
    wolfId = (await prisma.creatureTemplate.create({
      data: { name: 'Wolf', gameSystem: 'FIFTH_EDITION', campaignId, challengeRating: '1/4', creatureType: 'Medium beast', statBlock: { ac: 50, hpMax: 11, speed: '40 ft.', abilities: { str: 12, dex: 30, con: 20, int: 3, wis: 12, cha: 6 }, damageResistances: 'cold' } },
    })).id;
  });
  // The NPC sheet in a form (#394's hp.form, services/transform.ts StoredForm), its maximum the sentinel.
  const inForm = (own: number, form: number, temporary = 0, mind: 'form' | 'own' = 'form') => ({
    ...sheet(NPC_NAME),
    hp: { maximum: 400, current: own, temporary, form: { creatureId: wolfId, name: 'Wolf', current: form, maximum: 7713, source: mind === 'own' ? { kind: 'feature', name: 'Wild Shape' } : { kind: 'spell', name: 'Polymorph' }, mind, looks: [] } },
  });
  const hpOf = async (id: string) => ((await prisma.character.findUniqueOrThrow({ where: { id } })).data as { hp: { current: number; temporary?: number; form?: { current: number } } }).hp;
  const hitWarden = async () => {
    const { eventId } = await ask('gm', 'combat.request', { ...attack, mapId, actorTokenId: 'orc', targetTokenId: 'warden', damage: { expression: '1d1+19' } });
    await until(() => last('gm', eventId!)?.stage === 'resolved', 'the resolved event');
    expect(last('gm', eventId!)?.targets[0]).toMatchObject({ outcome: 'hit', damage: { amount: 20 } });
    return eventId!;
  };
  const apply = async (eventId: string) => {
    expect(await ask('gm', 'combat.apply', { eventId })).toMatchObject({ ok: true });
    await until(() => last('gm', eventId)?.stage === 'applied', 'the applied event');
  };

  it('a transformed target takes the hit on its form first, the rest on its own hit points; 0 is its own, never the form\'s', async () => {
    // Form 7, own 300: 7 end the form, 13 carry over; nothing proposed.
    await prisma.character.update({ where: { id: npcId }, data: { data: toJson(inForm(300, 7)) } });
    let id = await hitWarden();
    expect(last('gm', id)?.targets[0].consequences).toBeUndefined();
    await apply(id);
    expect(await hpOf(npcId)).toMatchObject({ current: 287 });
    expect((await hpOf(npcId)).form).toBeUndefined();

    // Form 30, own 5: the form takes it all, so the own 5 are not reached and nothing dies.
    await prisma.character.update({ where: { id: npcId }, data: { data: toJson(inForm(5, 30)) } });
    id = await hitWarden();
    expect(last('gm', id)?.targets[0].consequences).toBeUndefined();
    await apply(id);
    expect(await hpOf(npcId)).toMatchObject({ current: 5, form: { current: 10 } });

    // 10 temporary, form 7, own 5: the temporary hit points take 10, the form 7, the own 3; nothing proposed.
    await prisma.character.update({ where: { id: npcId }, data: { data: toJson(inForm(5, 7, 10)) } });
    id = await hitWarden();
    expect(last('gm', id)?.targets[0].consequences).toBeUndefined();
    await apply(id);
    expect(await hpOf(npcId)).toMatchObject({ current: 2, temporary: 0 });
    expect((await hpOf(npcId)).form).toBeUndefined();

    // Form 7, own 5: 13 carry over and drop the own hit points to 0.
    await prisma.character.update({ where: { id: npcId }, data: { data: toJson(inForm(5, 7)) } });
    id = await hitWarden();
    expect(last('gm', id)?.targets[0].consequences).toEqual([{ kind: 'killed', status: 'proposed' }]);

    await quiet();
    for (const who of PLAYERS) expect(JSON.stringify(heard[who])).not.toMatch(FORM_LEAK);
    // The event itself never carries a form's hit points; the GM reads them off the sheet's own hit point updates.
    expect(JSON.stringify(heard.gm.filter(([e]) => e === 'combat.event'))).not.toMatch(FORM_LEAK);
    expect(JSON.stringify(heard.gm)).toMatch(FORM_LEAK);
  });

  it('a passed save does what the spell\'s row says: no damage by id and by name, half where the row has no value', async () => {
    const none = await prisma.spellTemplate.create({ data: { name: `Sacred Flame ${runId}`, campaignId, level: 0, saveAbility: 'dexterity', saveEffect: 'none' } });
    const plain = await prisma.spellTemplate.create({ data: { name: `Fireball ${runId}`, campaignId, level: 3, saveAbility: 'dexterity' } });
    // DC 1: the orc (Dexterity +1) always passes.
    const save = async (spell: { id?: string; name: string }) => {
      const { eventId } = await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: null, targetTokenIds: ['orc'], ability: 'dex', dc: 1, spell, damage: { expression: '1d1+19' } });
      await until(() => last('gm', eventId!)?.stage === 'resolved', 'the resolved event');
      return last('gm', eventId!)!;
    };
    // By id, by name alone, and by name where the id is no longer a row.
    for (const spell of [{ id: none.id, name: none.name }, { name: none.name.toLowerCase() }, { id: randomUUID(), name: none.name }]) {
      const event = await save(spell);
      expect(event.onSuccess).toEqual({ damage: 'none', from: 'spell' });
      expect(event.targets[0].outcome).toBe('success');
      expect(event.targets[0].damage).toBeUndefined();
    }
    const halved = await save({ id: plain.id, name: plain.name });
    expect(halved.onSuccess).toEqual({ damage: 'half', from: 'default' });
    expect(halved.targets[0]).toMatchObject({ outcome: 'success', damage: { amount: 10, half: true } });
  });

  it('under `auto` a pass nothing says the damage of waits for the DM, and what is decided lands at once', async () => {
    const orcHp = async () => (await tokenOnMap('orc')).hp?.current;
    const golemHp = async () => (await tokenOnMap('golem')).hp?.current;
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto' } } });
    // DC 15: the golem (Strength 1) always fails, the orc (Strength 30) always passes.
    const strength = (score: number) => ({ abilities: { str: score }, savingThrows: { str: score === 30 ? 20 : -20, dex: 1 } });
    const put = (extra: object = {}) => place({ orc: { statBlock: { ...block, damageResistances: '', ...strength(30), ...extra } }, golem: { statBlock: { ac: 87, ...strength(1) } } });
    const save = async (targetTokenIds: string[], over: Record<string, unknown> = {}) => {
      const { eventId } = await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: null, targetTokenIds, ability: 'str', dc: 15, spell: { name: `Unread ${runId}` }, damage: { expression: '1d1+19' }, ...over });
      await until(() => ['resolved', 'applied'].includes(last('gm', eventId!)?.stage ?? ''), 'the closed event');
      return eventId!;
    };
    await put();
    const id = await save(['orc', 'golem']);
    expect(last('gm', id)).toMatchObject({ stage: 'resolved', open: ['orc'], onSuccess: { from: 'default' }, targets: [{ outcome: 'success', damage: { applied: false } }, { outcome: 'fail', damage: { applied: true } }] });
    expect(await orcHp()).toBe(9887);
    expect(await golemHp()).toBe(480);
    // Why it waits is the DM's: a player reads that it does.
    await until(() => last('alice', id)?.stage === 'resolved', 'her copy');
    expect(last('alice', id)).not.toHaveProperty('open');
    expect(await ask('gm', 'combat.apply', { eventId: id })).toEqual({ ok: true });
    expect(await orcHp()).toBe(9877);
    expect(await golemHp()).toBe(480);
    expect(last('gm', id)?.stage).toBe('applied');

    // Evasion asks the same of a failure, and a player is not told of it by one event that waits and another that does not.
    await put({ traits: [{ name: 'Evasion', description: '' }] });
    const evaded = await save(['orc'], { ability: 'dex', dc: 40 });
    expect(last('gm', evaded)).toMatchObject({ stage: 'resolved', open: ['orc'] });
    expect(await orcHp()).toBe(9887);
    await until(() => !!last('alice', evaded), 'her copy');
    expect(last('alice', evaded)?.stage).toBe('applied');
    const count = eventsOf('alice', evaded).length;
    expect(await ask('gm', 'combat.apply', { eventId: evaded })).toEqual({ ok: true });
    await quiet();
    expect(eventsOf('alice', evaded)).toHaveLength(count);
    const passed = await save(['orc'], { ability: 'dex', dc: 1 });
    await until(() => last('alice', passed)?.stage === 'resolved', 'her copy of the pass');

    // The DM's own word, and the spell's row, are no guess.
    await put();
    expect(last('gm', await save(['orc'], { onSuccess: 'half' }))?.stage).toBe('applied');
    expect(await orcHp()).toBe(9877);
  });

  it('Evasion: a Dexterity save for half takes nothing on a success and half on a failure, and only that save', async () => {
    const put = tokens().map((t) => (t.id === 'orc' ? { ...t, statBlock: { ...block, traits: [{ name: 'Evasion', description: '' }] } } : t));
    const taken = async (tokenId: string, dc: number, over: Record<string, unknown> = {}) => {
      const { eventId } = await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: null, targetTokenIds: [tokenId], ability: 'dex', dc, spell: { name: 'Meteor' }, damage: { expression: '1d1+19' }, ...over });
      if (tokenId === 'bob') await ask('gm', 'combat.resolve', { eventId });
      await until(() => last('gm', eventId!)?.stage === 'resolved' && last('alice', eventId!)?.stage === 'resolved', 'the resolved event');
      return { gm: last('gm', eventId!)!.targets[0].damage, alice: last('alice', eventId!)!.targets[0].damage };
    };
    const ordinary = await taken('orc', 1);
    expect(ordinary.gm).toMatchObject({ amount: 10, half: true });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(put) } });
    const evaded = await taken('orc', 1);
    expect(evaded.gm).toBeUndefined();
    // Nor told it by a pass that shows no damage: her copy is the one of the orc without the trait.
    expect(ordinary.alice).toEqual({ applied: false, half: true });
    expect(evaded.alice).toEqual(ordinary.alice);
    const failed = await taken('orc', 40);
    expect(failed.gm).toMatchObject({ amount: 10, half: true });
    // A player who is not told the orc's defenses is not told of its trait.
    expect(failed.alice).not.toHaveProperty('half');
    expect((await taken('orc', 40, { onSuccess: 'none' })).gm).toMatchObject({ amount: 20 });
    expect((await taken('orc', 40, { ability: 'con' })).gm).toMatchObject({ amount: 20 });
    for (const [level, amount] of [[6, 20], [7, 10]]) {
      await prisma.character.update({ where: { id: bobPcId }, data: { data: toJson({ ...sheet('Brannoc'), classes: [{ name: 'Rogue', level }] }) } });
      expect((await taken('bob', 40)).gm).toMatchObject({ amount });
    }
  });

  it('reads only spell rows the campaign\'s library lists: never another campaign\'s nor a hidden source\'s; its own beats the SRD\'s', async () => {
    const other = await prisma.campaign.create({ data: { name: `Other ${runId}`, ownerId: ids.gm, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } });
    // A 2024 source: the campaign's policy (2014-only by default) does not list it.
    const tag = `custom:hid${runId}`;
    await prisma.librarySource.create({ data: { tag, edition: '2024' } });
    const elsewhere = await prisma.spellTemplate.create({ data: { name: `Blight ${runId}`, campaignId: other.id, level: 4, saveEffect: 'none' } });
    const hidden = await prisma.spellTemplate.create({ data: { name: `Shatter ${runId}`, source: tag, level: 2, saveEffect: 'none' } });
    const srd = await prisma.spellTemplate.create({ data: { name: `Thunderwave ${runId}`, source: 'srd', level: 1, saveEffect: 'half' } });
    await prisma.spellTemplate.create({ data: { name: `Thunderwave ${runId}`, campaignId, level: 1, saveEffect: 'none' } });
    try {
      const onSuccess = async (spell: { id?: string; name: string }) => {
        const { eventId } = await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: null, targetTokenIds: ['orc'], ability: 'dex', dc: 1, spell, damage: { expression: '1d1+19' } });
        await until(() => last('gm', eventId!)?.stage === 'resolved', 'the resolved event');
        return last('gm', eventId!)!.onSuccess;
      };
      const unread = { damage: 'half', from: 'default' };
      expect(await onSuccess({ id: elsewhere.id, name: elsewhere.name })).toEqual(unread);
      expect(await onSuccess({ name: elsewhere.name })).toEqual(unread);
      expect(await onSuccess({ id: hidden.id, name: hidden.name })).toEqual(unread);
      expect(await onSuccess({ name: hidden.name })).toEqual(unread);
      // By name the campaign's own row wins over the SRD's; the SRD's id still names the SRD's.
      expect(await onSuccess({ name: srd.name })).toEqual({ damage: 'none', from: 'spell' });
      expect(await onSuccess({ id: srd.id, name: srd.name })).toEqual({ damage: 'half', from: 'spell' });
    } finally {
      await prisma.spellTemplate.deleteMany({ where: { id: { in: [hidden.id, srd.id] } } });
      await prisma.librarySource.delete({ where: { tag } });
      await prisma.campaign.delete({ where: { id: other.id } });
    }
  });

  it('a critical melee weapon hit rolls the attacker\'s extra weapon die (Savage Attacks); a ranged one, one without a range and a spell attack do not', async () => {
    await place({ orc: { position: { x: 2, y: 2 }, conditions: ['Paralyzed'] } });
    await prisma.character.update({ where: { id: pcId }, data: { data: toJson({ ...sheet('Aldra'), features: ['Savage Attacks'] }) } });
    const crit = async (weaponAttack?: { range?: number; thrown?: boolean }, spell?: { name: string }) => {
      // A shot from within 5 feet is an automatic critical too (rules/targetContext.ts autoCritReason).
      const { eventId } = await ask('alice', 'combat.request', {
        ...attack, mapId, autoCrit: true, ...(weaponAttack && { weaponAttack }), ...(spell && { spell }),
        damage: { expression: '1d1+19', parts: [{ expression: '1d1+19', type: 'slashing' }], weapon: true },
      });
      await until(() => last('gm', eventId!)?.stage === 'resolved', 'the resolved event');
      expect(last('gm', eventId!)?.targets[0]).toMatchObject({ outcome: 'hit', critical: true });
      return last('gm', eventId!)!.damage?.total;
    };
    expect(await crit({ range: 80 })).toBe(21);
    expect(await crit({ range: 5 })).toBe(22);
    // A melee weapon thrown at arm's length is a ranged attack (SRD 5.1, Thrown).
    expect(await crit({ range: 5, thrown: true })).toBe(21);
    expect(await crit()).toBe(21);
    // A weapon attack that names no range is not read as melee; a spell attack rolls no weapon dice.
    expect(await crit({})).toBe(21);
    expect(await crit({ range: 5 }, { name: 'Shocking Grasp' })).toBe(21);
  });

  it('a heavy weapon gives a Small attacker disadvantage: an advantage cancels it, a settled roll stands, and the DM alone reads why', async () => {
    const swing = async (race: string, over: object = {}, name = 'Greataxe') => {
      await prisma.character.update({ where: { id: pcId }, data: { data: toJson({ ...sheet('Aldra'), race }) } });
      const { eventId } = await ask('alice', 'combat.request', { ...attack, mapId, damage: undefined, weapon: { name }, roll: { expression: '1d20+100' }, ...over });
      await until(() => WHO.every((who) => last(who, eventId!)?.stage === 'resolved'), 'the resolved event');
      for (const who of PLAYERS) expect(JSON.stringify(heard[who])).not.toMatch(/heavy|small|byTraits/i);
      const { roll, targets } = last('gm', eventId!)!;
      return [roll?.mode, targets[0].byTraits];
    };
    const why = ['Heavy weapon for a Small creature'];
    expect(await swing('Lightfoot Halfling')).toEqual(['disadvantage', why]);
    expect(await swing('Human')).toEqual([undefined, undefined]);
    expect(await swing('Rock Gnome', {}, 'Handaxe')).toEqual([undefined, undefined]);
    // The request's own properties come first: a homebrew weapon.
    expect(await swing('Rock Gnome', { weaponAttack: { range: 5, properties: ['heavy'] } }, 'Moonscythe')).toEqual(['disadvantage', why]);
    expect(await swing('Rock Gnome', { roll: { expression: '2d20kh1+100' } })).toEqual([undefined, why]);
    // The sheet counted it already, or its player settled the roll.
    expect(await swing('Rock Gnome', { roll: { expression: '2d20kl1+100' } })).toEqual(['disadvantage', undefined]);
    expect(await swing('Rock Gnome', { roll: { expression: '1d20+100', settled: true } })).toEqual([undefined, undefined]);
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { conditionsOnRolls: 'suggest' } } });
    expect(await swing('Rock Gnome')).toEqual([undefined, undefined]);
  });

  it('a hit that would bring a character with Relentless Endurance to 0 leaves it 1, spends the use, and is no drop in the event', async () => {
    const hit = async (used: number) => {
      await prisma.character.update({ where: { id: bobPcId }, data: { data: toJson({ ...sheet('Brannoc'), hp: { maximum: 40, current: 10, temporary: 0 }, featuresAndTraits: [{ name: 'Relentless Endurance', uses: { max: 1, used, recharge: 'long' } }] }) } });
      const { eventId } = await ask('gm', 'combat.request', { ...attack, mapId, actorTokenId: 'orc', targetTokenId: 'bob' });
      await until(() => last('gm', eventId!)?.stage === 'applied', 'the applied event');
      return last('gm', eventId!)!.targets[0];
    };
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto' } } });
    const kept = await hit(0);
    expect(kept).toMatchObject({ damage: { amount: 20, applied: true }, byTraits: ['Relentless Endurance'] });
    expect(kept.consequences).toBeUndefined();
    expect((await prisma.character.findUniqueOrThrow({ where: { id: bobPcId } })).data).toMatchObject({ hp: { current: 1 }, featuresAndTraits: [{ uses: { used: 1 } }] });
    const fell = await hit(1);
    expect(fell.byTraits).toBeUndefined();
    expect(fell.consequences).toEqual([{ kind: 'down', status: 'applied' }]);
    expect(await sheetHp(bobPcId)).toBe(0);
  });

  it('a hit is asked by its damage types what keeps its target at 1 hit point', async () => {
    const WILL = { name: 'Barrow Will', uses: { max: 1, used: 0, recharge: 'long' }, effects: [{ name: 'Barrow Will', source: { kind: 'feature', name: 'Barrow Will' }, modifiers: [{ kind: 'zeroHpSave', ability: 'cha', dc: 1, notFrom: ['radiant'], notCritical: true, spends: true }] }] };
    const hit = async (type: string) => {
      await prisma.character.update({ where: { id: bobPcId }, data: { data: toJson({ ...sheet('Brannoc'), hp: { maximum: 40, current: 10, temporary: 0 }, savingThrows: { charisma: { proficient: true, bonus: 20 } }, featuresAndTraits: [WILL] }) } });
      const { eventId } = await ask('gm', 'combat.request', { ...attack, mapId, actorTokenId: 'orc', targetTokenId: 'bob', damage: { expression: '1d1+15+1d1+3', parts: [{ expression: '1d1+15', type: 'slashing' }, { expression: '1d1+3', type }] } });
      await until(() => last('gm', eventId!)?.stage === 'applied', 'the applied event');
      return last('gm', eventId!)!.targets[0].byTraits;
    };
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto' } } });
    expect(await hit('cold')).toEqual(['Barrow Will']);
    expect(await sheetHp(bobPcId)).toBe(1);
    expect(await hit('radiant')).toBeUndefined();
    expect(await sheetHp(bobPcId)).toBe(0);
  });

  it('a hit that kills a character outright says so in the event once it lands, and only where the table plays instant death', async () => {
    const hit = async (instantDeath: boolean, { current = 10, over = {} }: { current?: number; over?: object } = {}) => {
      await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto' }, rules: { instantDeath } } });
      await prisma.character.update({ where: { id: bobPcId }, data: { data: toJson({ ...sheet('Brannoc'), hp: { maximum: 10, current, temporary: 0 } }) } });
      const { eventId } = await ask('gm', 'combat.request', { ...attack, mapId, actorTokenId: 'orc', targetTokenId: 'bob', ...over });
      await until(() => last('gm', eventId!)?.stage === 'applied', 'the applied event');
      const { deathSaves } = (await prisma.character.findUniqueOrThrow({ where: { id: bobPcId } })).data as { deathSaves: { successes: number; failures: number } };
      return [last('gm', eventId!)!.targets[0].consequences, deathSaves];
    };
    const [killed, down] = (['killed', 'down'] as const).map((kind) => [{ kind, status: 'applied' }]);
    const none = { successes: 0, failures: 0 };
    expect(await hit(true)).toEqual([killed, { successes: 0, failures: 3 }]);
    expect(await hit(false)).toEqual([down, none]);
    // At 0 already it dies of as much damage as its maximum.
    expect(await hit(true, { current: 0 })).toEqual([killed, { successes: 0, failures: 3 }]);
    expect(await hit(false, { current: 0 })).toEqual([undefined, { successes: 0, failures: 1 }]);
    // A blow made to knock out leaves it unconscious and stable (SRD 5.1); one at 0 already knocks nobody out.
    expect(await hit(true, { over: { knockOut: true } })).toEqual([down, { successes: 3, failures: 0 }]);
    expect(await hit(false, { over: { knockOut: true } })).toEqual([down, none]);
    expect(await hit(true, { current: 0, over: { knockOut: true } })).toEqual([killed, { successes: 0, failures: 3 }]);
    for (const who of PLAYERS) expect(JSON.stringify(heard[who])).not.toContain('knockOut');
  });

  it('Improved Critical makes a 19 critical on a weapon attack, not on a spell attack; a spell attack\'s 20 stays one', async () => {
    await prisma.character.update({ where: { id: pcId }, data: { data: toJson({ ...sheet('Aldra'), features: ['Improved Critical'] }) } });
    const natural = async (face: number, spell?: { name: string }) => {
      const die = jest.spyOn(Math, 'random').mockReturnValue((face - 0.5) / 20);
      try {
        const { eventId } = await ask('alice', 'combat.request', { ...attack, mapId, roll: { expression: '1d20+100' }, damage: undefined, ...(spell && { spell }) });
        await until(() => last('gm', eventId!)?.stage === 'resolved', 'the resolved event');
        return !!last('gm', eventId!)!.targets[0].critical;
      } finally {
        die.mockRestore();
      }
    };
    expect(await natural(19)).toBe(true);
    expect(await natural(19, { name: 'Fire Bolt' })).toBe(false);
    expect(await natural(20, { name: 'Fire Bolt' })).toBe(true);
  });

  it('a transformed target is attacked against its form\'s Armor Class, its own once the form is gone', async () => {
    // The GM's combat.request ceiling is 10 a second, and the test before this one asks quickly.
    await new Promise((r) => setTimeout(r, 1000));
    const strike = async (extra: Record<string, unknown> = {}) => {
      const { eventId } = await ask('gm', 'combat.request', { ...attack, mapId, actorTokenId: 'orc', targetTokenId: 'warden', roll: { expression: '1d1+29' }, damage: undefined, ...extra });
      await until(() => last('gm', eventId!)?.stage === 'resolved' || last('gm', eventId!)?.stage === 'applied', 'the event');
      return last('gm', eventId!)!.targets[0];
    };
    await prisma.character.update({ where: { id: npcId }, data: { data: toJson(inForm(300, 30)) } });
    expect(await strike()).toMatchObject({ ac: 50, outcome: 'miss' });
    await prisma.character.update({ where: { id: npcId }, data: { data: toJson(sheet(NPC_NAME)) } });
    const own = await strike();
    expect(own.outcome).toBe('hit');
    expect(own.ac).toBeLessThan(30);
    // An effect on the creature itself (the sheet's own Shield of Faith) stays in any form; an item (a Cloak of
    // Protection, +1; that it counts on the sheet is shown on the saves below) stays out of a Wild Shape.
    await prisma.character.update({ where: { id: npcId }, data: { data: toJson({ ...inForm(300, 30), activeEffects: [{ name: 'Shield of Faith', acBonus: 2 }] }) } });
    expect((await strike()).ac).toBe(52);
    // Half cover on top, as for any other target.
    expect(await strike({ cover: 'half' })).toMatchObject({ ac: 54, cover: { amount: 2 } });
    const cloak = { inventory: [{ name: 'Cloak of Protection', equipped: true }] };
    await prisma.character.update({ where: { id: npcId }, data: { data: toJson({ ...inForm(300, 30, 0, 'own'), ...cloak }) } });
    expect((await strike()).ac).toBe(50);
  });

  it('a transformed target saves with its form\'s scores; a Wild Shape keeps its own save proficiencies', async () => {
    // The GM's combat.request ceiling is 10 a second, and the test before this one asks quickly.
    await new Promise((r) => setTimeout(r, 1000));
    const saveBonus = async (ability: string) => {
      const { eventId } = await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: null, targetTokenIds: ['warden'], ability, dc: 39 });
      await until(() => last('gm', eventId!)?.stage === 'resolved', 'the resolved event');
      const { roll } = last('gm', eventId!)!.targets[0];
      return roll!.total - roll!.face!;
    };
    // Polymorph: the form's Dexterity (+10) against the sheet's (+1); the sheet's Constitution proficiency is not kept.
    await prisma.character.update({ where: { id: npcId }, data: { data: toJson({ ...inForm(300, 30), savingThrows: { constitution: { proficient: true } } }) } });
    expect(await saveBonus('dex')).toBe(10);
    expect(await saveBonus('con')).toBe(5);
    // Wild Shape on a sheet proficient in Constitution saves: the form's +5 and the own proficiency (+3).
    // A Cloak of Protection (+1 to saves) stays out of it, though it counts on the sheet (Constitution +2, +1).
    await prisma.character.update({ where: { id: npcId }, data: { data: toJson({ ...sheet(NPC_NAME), inventory: [{ name: 'Cloak of Protection', equipped: true }] }) } });
    expect(await saveBonus('con')).toBe(3);
    await prisma.character.update({ where: { id: npcId }, data: { data: toJson({ ...inForm(300, 30, 0, 'own'), savingThrows: { constitution: { proficient: true } }, inventory: [{ name: 'Cloak of Protection', equipped: true }] }) } });
    expect(await saveBonus('con')).toBe(8);
    expect(await saveBonus('dex')).toBe(10);
    // A choice of Dexterity (+10) or Constitution (+8) while paralyzed: Dexterity fails on its own, so the best is Constitution.
    await prisma.character.update({ where: { id: npcId }, data: { data: toJson({ ...inForm(300, 30, 0, 'own'), savingThrows: { constitution: { proficient: true } }, conditions: ['paralyzed'] }) } });
    const { eventId } = await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: null, targetTokenIds: ['warden'], ability: 'dex', abilities: ['dex', 'con'], dc: 39 });
    await until(() => last('gm', eventId!)?.stage === 'resolved', 'the resolved event');
    expect(last('gm', eventId!)!.targets[0].ability).toBe('con');
  });
  it('a transformed target takes damage after its form\'s defenses; a Wild Shape keeps its own features\' (Hellish Resistance), a Polymorph does not', async () => {
    const taken = async (type: string) => {
      const { eventId } = await ask('gm', 'combat.request', { ...attack, mapId, actorTokenId: 'orc', targetTokenId: 'warden', damage: { expression: '1d1+19', parts: [{ expression: '1d1+19', type }] } });
      await until(() => last('gm', eventId!)?.stage === 'resolved', 'the resolved event');
      return last('gm', eventId!)!.targets[0].damage?.amount;
    };
    // The GM's combat.request ceiling is 10 a second, and the test before this one asks quickly.
    await new Promise((r) => setTimeout(r, 1000));
    const tiefling = (mind: 'form' | 'own') => ({ ...inForm(300, 30, 0, mind), race: 'Tiefling', featuresAndTraits: [{ name: 'Hellish Resistance' }] });
    await prisma.character.update({ where: { id: npcId }, data: { data: toJson(tiefling('form')) } });
    expect(await taken('cold')).toBe(10);
    expect(await taken('fire')).toBe(20);
    await prisma.character.update({ where: { id: npcId }, data: { data: toJson(tiefling('own')) } });
    expect(await taken('cold')).toBe(10);
    expect(await taken('fire')).toBe(10);
  });

  it('a spell on a transformed target\'s sheet by hand that also runs on the table counts once: its save and its Armor Class', async () => {
    // The GM's combat.request ceiling is 10 a second, and the test before this one asks quickly.
    await new Promise((r) => setTimeout(r, 1000));
    const modifiers = [{ kind: 'bonus', target: 'save.all', dice: { count: 1, sides: 4 } }, { kind: 'bonus', target: 'ac', amount: 2 }];
    await prisma.character.update({ where: { id: npcId }, data: { data: toJson({ ...inForm(300, 30), activeEffects: [{ id: 'a1', name: 'Bless', modifiers }] }) } });
    await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: npcId, effect: toJson({ name: 'Bless', source: { kind: 'spell', name: 'Bless' }, concentration: true, modifiers }) } });
    try {
      const asked = async (request: Record<string, unknown>) => {
        const { eventId } = await ask('gm', 'combat.request', request);
        await until(() => last('gm', eventId!)?.stage === 'resolved', 'the resolved event');
        return last('gm', eventId!)!.targets[0];
      };
      const saved = await asked({ kind: 'save', mapId, actorTokenId: null, targetTokenIds: ['warden'], ability: 'dex', dc: 39 });
      expect((await prisma.diceRoll.findUniqueOrThrow({ where: { id: saved.roll!.rollId! } })).expression).toBe('1d20+1d4+10');
      expect((await asked({ ...attack, mapId, actorTokenId: 'orc', targetTokenId: 'warden' })).ac).toBe(52);
    } finally {
      await prisma.activeEffect.deleteMany({ where: { campaignId } });
    }
  });
});

describe('a weapon attack: the weapon by name, an opportunity attack taken by hand, the grip', () => {
  type Rolled = { purpose: string | null; label: string | null; combatEventId?: string };
  const rolledTo = (who: Who, eventId: string) => heard[who].filter(([e, p]) => (e === 'dice.rolled' || e === 'dice.rolled.secret') && (p as Rolled).combatEventId === eventId).map(([, p]) => p as Rolled);
  const fight = (economy: { reaction?: boolean } = {}) => setState(campaignId, {
    active: true, round: 2, currentTokenId: 'orc',
    combatants: [
      { tokenId: 'orc', mapId, name: 'Orc', imageUrl: '', initiative: 15, hp: null, type: 'npc', disposition: 'hostile', characterId: null },
      { tokenId: 'pc', mapId, name: 'Aldra', imageUrl: '', initiative: 10, hp: null, type: 'player', disposition: 'friendly', characterId: pcId, ...(economy.reaction !== undefined && { economy: { ...freshEconomy(), reaction: economy.reaction } }) },
    ],
  });
  const reactionSpent = () => getState(campaignId).combatants.find((c) => c.tokenId === 'pc')?.economy?.reaction === true;
  afterEach(() => clearState(campaignId));

  it('names the weapon on the event and its rolls as a spell is named; a secret one reaches no player who is not sent the event', async () => {
    const open = await ask('alice', 'combat.request', { ...attack, mapId, weapon: { name: 'Longsword' } });
    expect(open).toMatchObject({ ok: true });
    await until(() => last('carl', open.eventId!)?.stage === 'resolved' && last('gm', open.eventId!)?.stage === 'resolved', 'the resolved event');
    expect(last('gm', open.eventId!)?.weapon).toEqual({ name: 'Longsword' });
    expect(last('carl', open.eventId!)?.weapon).toEqual({ name: 'Longsword' });
    expect(rolledTo('carl', open.eventId!).map((r) => [r.label, r.purpose])).toEqual([['Longsword', 'Longsword Attack'], ['Longsword', 'Longsword damage']]);
    // The stored event reads it back (a reload's re-send).
    const stored = await prisma.combatEvent.findUniqueOrThrow({ where: { id: open.eventId! } });
    expect((stored.data as { weapon?: unknown }).weapon).toEqual({ name: 'Longsword' });

    const secret = await ask('gm', 'combat.request', { ...attack, mapId, actorTokenId: 'golem', weapon: { name: 'Venom Blade' }, secret: true });
    expect(secret).toMatchObject({ ok: true });
    await until(() => last('gm', secret.eventId!)?.stage === 'resolved', 'the secret event');
    expect(last('gm', secret.eventId!)?.weapon).toEqual({ name: 'Venom Blade' });
    await quiet();
    for (const who of PLAYERS) expect(JSON.stringify(heard[who])).not.toContain('Venom Blade');
    for (const r of (await carlAgent.get(`/api/campaigns/${campaignId}/dice-rolls?limit=100`)).body.rolls as Rolled[]) expect(JSON.stringify(r)).not.toContain('Venom Blade');
  });

  it('keeps the weapon where the actor is masked: off the event\'s copy and off its rolls, live and in the history', async () => {
    // The GM shows the hidden creature's attack (no secret): the players sent its target get the event, with the actor masked.
    const shadow = await ask('gm', 'combat.request', { ...attack, mapId, actorTokenId: 'lurker', weapon: { name: 'Shadow Claw' }, secret: false });
    expect(shadow).toMatchObject({ ok: true });
    await until(() => last('gm', shadow.eventId!)?.stage === 'resolved' && last('carl', shadow.eventId!) !== undefined, 'the event');
    expect(last('gm', shadow.eventId!)?.weapon).toEqual({ name: 'Shadow Claw' });
    // Carl is sent the target, not the actor: the event reaches him with the actor masked, and nothing names its weapon.
    expect(last('carl', shadow.eventId!)?.actor).toMatchObject({ masked: true });
    expect(last('carl', shadow.eventId!)).not.toHaveProperty('weapon');
    await quiet();
    for (const who of PLAYERS) expect(JSON.stringify(heard[who])).not.toContain('Shadow Claw');
    for (const r of (await carlAgent.get(`/api/campaigns/${campaignId}/dice-rolls?limit=100`)).body.rolls as Rolled[]) expect(JSON.stringify(r)).not.toContain('Shadow Claw');
    // The rolls are stored once, whole (the GM's copy); each reader is sent them as the creature's name rule says (dice.ts alsoNames).
    const rolls = await prisma.diceRoll.findMany({ where: { combatEventId: shadow.eventId! }, select: { label: true } });
    expect(rolls.map((r) => r.label)).toEqual(['Shadow Claw', 'Shadow Claw']);
  });

  it('spends the actor\'s reaction by hand only under manual opportunity attacks, in a fight, once a round', async () => {
    const oa = () => ask('alice', 'combat.request', { ...attack, mapId, weapon: { name: 'Longsword' }, reaction: true });
    // Outside a fight there is no reaction to spend.
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { opportunityAttacks: 'manual' } } });
    const before = await prisma.combatEvent.count({ where: { campaignId } });
    expect(await oa()).toMatchObject({ ok: false, error: 'Only a creature in the fight has a turn to spend' });
    // Where the card is offered, its `reaction.resolve` spends it: the request is refused.
    fight();
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: {} } });
    expect(await oa()).toMatchObject({ ok: false });
    expect(reactionSpent()).toBe(false);
    expect(await prisma.combatEvent.count({ where: { campaignId } })).toBe(before);

    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { opportunityAttacks: 'manual' } } });
    const first = await oa();
    expect(first).toMatchObject({ ok: true });
    expect(reactionSpent()).toBe(true);
    expect(await oa()).toMatchObject({ ok: false, error: 'The reaction is used this round' });
  });

  it('reaches a creature that walked into the fog where its card was used, and none there without', async () => {
    fight();
    await prisma.map.update({ where: { id: mapId }, data: { fogEnabled: true } });
    try {
      expect(await ask('alice', 'combat.request', { ...attack, mapId })).toEqual({ ok: false, error: 'Token not found' });
      giveOpportunityBack(campaignId, 'pc', { moverId: 'orc', turnId: getState(campaignId).turnId, spell: false });
      expect(await ask('alice', 'combat.request', { ...attack, mapId, targetTokenId: 'golem' })).toEqual({ ok: false, error: 'Token not found' });
      expect(await ask('alice', 'combat.request', { ...attack, mapId })).toMatchObject({ ok: true });
    } finally {
      endOpportunity(campaignId, 'pc');
      await prisma.map.update({ where: { id: mapId }, data: { fogEnabled: false } });
    }
  });

  it('is refused where the reaction is spent already (a card used), and gives the reaction back where the attack cannot be rolled', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { opportunityAttacks: 'manual' } } });
    fight({ reaction: true });
    expect(await ask('alice', 'combat.request', { ...attack, mapId, reaction: true })).toMatchObject({ ok: false, error: 'The reaction is used this round' });
    // The dice service refuses the roll.
    fight({ reaction: false });
    const before = await prisma.combatEvent.count({ where: { campaignId } });
    const roll = jest.spyOn(diceService, 'rollForMember').mockResolvedValueOnce({ ok: false, status: 400, error: 'No dice' });
    try { expect(await ask('alice', 'combat.request', { ...attack, mapId, reaction: true })).toMatchObject({ ok: false, error: 'The attack could not be rolled' }); } finally { roll.mockRestore(); }
    expect(reactionSpent()).toBe(false);
    expect(await prisma.combatEvent.count({ where: { campaignId } })).toBe(before);
  });

  it('gives the reaction back where the event cannot be stored, as nothing was rolled', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { opportunityAttacks: 'manual' } } });
    fight({ reaction: false });
    const before = await prisma.combatEvent.count({ where: { campaignId } });
    const store = jest.spyOn(prisma.combatEvent, 'upsert').mockRejectedValueOnce(new Error('the database is gone'));
    try {
      expect(await ask('alice', 'combat.request', { ...attack, mapId, reaction: true })).toMatchObject({ ok: false, error: 'That did not work. Try again.' });
    } finally {
      store.mockRestore();
    }
    expect(reactionSpent()).toBe(false);
    expect(await prisma.combatEvent.count({ where: { campaignId } })).toBe(before);
    // The same request goes through once the store does, and spends it.
    expect(await ask('alice', 'combat.request', { ...attack, mapId, reaction: true })).toMatchObject({ ok: true });
    expect(reactionSpent()).toBe(true);
  });

  it('rerolls Great Weapon Fighting\'s low dice on the weapon\'s own part only, two-handed only; a one-handed melee crit keeps its extra die', async () => {
    const gwf = { name: 'Fighting Style: Great Weapon Fighting', reroll: { type: 'reroll', on: ['damage'], atMost: 2, weaponOnly: true } };
    await prisma.character.update({ where: { id: pcId }, data: { data: toJson({ ...sheet('Aldra'), features: ['Savage Attacks'], featuresAndTraits: [gwf] }) } });
    await place({ orc: { position: { x: 2, y: 2 }, conditions: ['Paralyzed'] } });
    // Every d1 shows 1: a die Great Weapon Fighting rerolls is listed in its term's `rerolls`.
    const riders = { expression: '2d1+3+1d1', parts: [{ expression: '2d1+3', type: 'slashing' }, { expression: '1d1', type: 'radiant' }], weapon: true };
    const swing = async (twoHanded: boolean, autoCrit = false, damage: object = riders) => {
      const { eventId } = await ask('alice', 'combat.request', { ...attack, mapId, ...(autoCrit && { autoCrit: true }), weaponAttack: { range: 5, twoHanded }, damage });
      await until(() => last('gm', eventId!)?.stage === 'resolved', 'the resolved event');
      const roll = await prisma.diceRoll.findFirstOrThrow({ where: { combatEventId: eventId!, kind: 'damage' } });
      const terms = (roll.breakdown as { rolls: Array<{ type: string; rerolls?: unknown[] }> }).rolls.filter((r) => r.type === 'dice');
      return { rerolled: terms.map((t) => t.rerolls?.length ?? 0), total: last('gm', eventId!)!.damage?.total, purpose: roll.purpose };
    };
    const two = await swing(true);
    expect(two.rerolled).toEqual([2, 0]);
    expect(two.purpose).toContain('Great Weapon Fighting');
    expect((await swing(false)).rerolled).toEqual([0, 0]);
    // Without parts nothing says which dice are the weapon's own (a rider may be in the expression): nothing rerolled.
    expect((await swing(true, false, { expression: '2d1+3+1d1', weapon: true })).rerolled).toEqual([0, 0]);
    // One-handed, critical: the weapon's dice doubled plus Savage Attacks' die, the rider's doubled; nothing rerolled.
    const crit = await swing(false, true);
    expect(crit).toMatchObject({ rerolled: [0, 0], total: 5 + 3 + 2 });
  });
});

/**
 * Dice an effect adds to an attack roll (Bless) or takes off it (Bane): the server's to add from the attacker's effects, once,
 * each its own part of the event's roll, named only to who may know the effect.
 */
describe('the dice effects add to an attack roll', () => {
  const die = (kind: 'bonus' | 'minusDice', target = 'attack.all') => ({ kind, target, dice: { count: 1, sides: 4 } });
  // The dice are listed in the order the rows were made: two made within a millisecond would have none.
  let made = 0;
  const on = (target: { targetCharacterId: string } | { targetTokenId: string }, name: string, modifiers: object[], more: object = {}) =>
    prisma.activeEffect.create({ data: { campaignId, ...target, createdAt: new Date(Date.now() + made++), effect: toJson({ name, source: { kind: 'spell', name }, modifiers }), ...more } });
  const attacked = async (who: Who, request: Record<string, unknown> = {}) => {
    const answer = await ask(who, 'combat.request', { ...attack, mapId, ...request });
    expect(answer).toMatchObject({ ok: true });
    await until(() => last('gm', answer.eventId!)?.roll !== undefined, 'the attack');
    await quiet();
    const event = last('gm', answer.eventId!)!;
    const roll = await prisma.diceRoll.findUniqueOrThrow({ where: { id: event.roll!.rollId! } });
    return { id: answer.eventId!, event, expression: roll.expression, result: roll.result };
  };
  afterEach(async () => { await prisma.activeEffect.deleteMany({ where: { campaignId } }); });

  it('adds Bless and takes off Bane, each its own part of the total', async () => {
    await on({ targetCharacterId: pcId }, 'Bless', [die('bonus'), die('bonus', 'save.all')]);
    await on({ targetCharacterId: pcId }, 'Bane', [die('minusDice')]);
    const { event, expression, result } = await attacked('alice');
    expect(expression).toBe('1d1+109+1d4-1d4');
    const [bless, bane] = event.roll!.dice!;
    expect([bless, bane]).toEqual([{ name: 'Bless', dice: '1d4', total: expect.any(Number), from: 'table' }, { name: 'Bane', dice: '-1d4', total: expect.any(Number), from: 'table' }]);
    expect(bless.total).toBeGreaterThan(0);
    expect(bane.total).toBeLessThan(0);
    expect(event.roll!.total).toBe(110 + bless.total + bane.total);
    expect(result).toBe(event.roll!.total);
  });

  it('counts a die the client put in itself once, and one of no effect as the asker sent it', async () => {
    const roll = { expression: '1d1+1d4+109' };
    const plain = await attacked('alice', { roll });
    expect(plain.expression).toBe('1d1+1d4+109');
    expect(plain.event.roll!.dice).toBeUndefined();
    await on({ targetCharacterId: pcId }, 'Bless', [die('bonus')]);
    expect((await attacked('alice', { roll })).expression).toBe('1d1+109+1d4');
  });

  it('adds only what is for this kind of attack, and a spell\'s own', async () => {
    await on({ targetCharacterId: pcId }, 'Steady Bow', [die('bonus', 'attack.ranged')]);
    await on({ targetCharacterId: pcId }, 'Sure Spell', [die('bonus', 'attack.spell')]);
    const names = async (more: Record<string, unknown>) => (await attacked('alice', more)).event.roll!.dice?.map((d) => d.name);
    expect(await names({ weaponAttack: { range: 5 } })).toBeUndefined();
    expect(await names({ weaponAttack: { range: 80 } })).toEqual(['Steady Bow']);
    expect(await names({ spell: { name: 'Fire Bolt' } })).toEqual(['Sure Spell']);
  });

  it('names the effect to who is sent the attacker, a sheet\'s own only to who reads that sheet', async () => {
    await on({ targetTokenId: 'orc' }, 'Bless', [die('bonus')]);
    const orc = await attacked('gm', { actorTokenId: 'orc', targetTokenId: 'pc' });
    for (const who of PLAYERS) expect(last(who, orc.id)!.roll!.dice).toEqual([{ name: 'Bless', dice: '1d4', total: orc.event.roll!.dice![0].total }]);

    await prisma.character.update({ where: { id: npcId }, data: { data: toJson({ ...sheet(NPC_NAME), activeEffects: [{ id: 'a1', name: 'Dark Pact', modifiers: [die('bonus')] }] }) } });
    const warden = await attacked('gm', { actorTokenId: 'warden', targetTokenId: 'pc' });
    expect(warden.event.roll!.dice).toEqual([{ name: 'Dark Pact', dice: '1d4', total: expect.any(Number), from: 'sheet' }]);
    for (const who of PLAYERS) {
      expect(last(who, warden.id)!.roll!.dice).toEqual([{ dice: '1d4', total: warden.event.roll!.dice![0].total }]);
      expect(JSON.stringify(heard[who])).not.toContain('Dark Pact');
    }
  });

  it('leaves a DM-only effect out of a roll a player reads, and counts it in one the DM alone reads, as a save does', async () => {
    await on({ targetTokenId: 'orc' }, 'Dread Curse', [die('minusDice'), die('minusDice', 'save.all')], { hidden: true });
    const open = await attacked('gm', { actorTokenId: 'orc', targetTokenId: 'pc' });
    expect(open.expression).toBe('1d1+109');
    expect(open.event.roll!.dice).toBeUndefined();
    const secret = await attacked('gm', { actorTokenId: 'orc', targetTokenId: 'pc', secret: true });
    expect(secret.expression).toBe('1d1+109-1d4');
    expect(secret.event.roll!.dice).toEqual([{ name: 'Dread Curse', dice: '-1d4', total: expect.any(Number), from: 'dm' }]);
    for (const who of PLAYERS) expect(JSON.stringify(heard[who])).not.toContain('Dread Curse');
  });

  it('a save inside an event has them already: Bless and Bane on the target', async () => {
    // Stored the other way round than put on: the database's own order must not decide the dice's.
    await on({ targetTokenId: 'orc' }, 'Bane', [die('minusDice', 'save.all')]);
    await on({ targetTokenId: 'orc' }, 'Bless', [die('bonus', 'save.all')], { createdAt: new Date(Date.now() - 1000) });
    const { eventId } = await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: null, targetTokenIds: ['orc'], ability: 'dex', dc: 39 });
    await until(() => last('gm', eventId!)?.targets[0].roll !== undefined, 'the save');
    expect((await prisma.diceRoll.findUniqueOrThrow({ where: { id: last('gm', eventId!)!.targets[0].roll!.rollId! } })).expression).toBe('1d20+1d4-1d4+1');
  });
});

describe('the re-send after a reload and "Clear history"', () => {
  it('sends again an event made before the clear and applied after it, in the round it was made in', async () => {
    setState(campaignId, { active: true, round: 4, currentTokenId: 'golem', combatants: [{ tokenId: 'golem', mapId, name: 'Golem', imageUrl: '', initiative: 10, hp: null, type: 'npc', disposition: 'hostile', characterId: null }] });
    try {
      // Under suggest the GM's own event waits for combat.apply.
      const { eventId } = await ask('gm', 'combat.request', { ...attack, mapId, actorTokenId: 'golem', targetTokenId: 'orc' });
      await until(() => last('gm', eventId!)?.stage === 'resolved', 'the resolved event');
      await quiet();
      expect(await new Promise((resolve) => sockets.gm.emit('dice.clearHistory', resolve))).toMatchObject({ ok: true });
      await quiet();
      expect(await ask('gm', 'combat.apply', { eventId })).toMatchObject({ ok: true });
      await until(() => last('gm', eventId!)?.stage === 'applied', 'the applied event');
      const count = eventsOf('gm', eventId!).length;
      sockets.gm.emit('reactions.request_state');
      await until(() => eventsOf('gm', eventId!).length > count, 'the event again');
      expect(last('gm', eventId!)?.stage).toBe('applied');
    } finally {
      clearState(campaignId);
      await prisma.campaign.update({ where: { id: campaignId }, data: { rollHistoryClearedAt: null } });
    }
  });
});

// Added for Mistwarden on 2026-12-22: `automatic` on a target, the slot, what a masked creature casts, and who is down.
describe('what decided a result, and what a player is sent of a cast', () => {
  const targetOf = (who: Who, eventId: string, tokenId: string) => last(who, eventId)?.targets.find((t) => 'tokenId' in t.creature && t.creature.tokenId === tokenId);
  const swing = async (who: Who, more: object = {}) => {
    const { eventId } = await ask(who, 'combat.request', { ...attack, mapId, autoCrit: true, weaponAttack: { range: 5 }, damage: undefined, ...more });
    await until(() => last('gm', eventId!)?.stage === 'resolved' && last('carl', eventId!)?.stage === 'resolved', 'the resolved event');
    return eventId!;
  };

  it('counts an automatic critical only where the server finds the condition and the distance, and names it to everyone sent the target', async () => {
    const near = { position: { x: 2, y: 2 } };
    // Nothing on the target, then the right condition too far away, for a swing and for a shot: the client's word alone is not taken.
    for (const [orc, more] of [[near, {}], [{ conditions: ['Paralyzed'] }, {}], [{ conditions: ['Paralyzed'] }, { weaponAttack: { range: 80 } }]] as const) {
      await place({ orc });
      for (const who of ['alice', 'gm'] as const) {
        const id = await swing(who, more);
        // The GMs read that it was asked for; no player, the one who asked included.
        expect(targetOf('gm', id, 'orc')).toMatchObject({ outcome: 'hit', automatic: [{ result: 'critical', reason: 'not confirmed', hidden: true }] });
        expect(targetOf('gm', id, 'orc')).not.toHaveProperty('critical');
        for (const reader of PLAYERS) {
          expect(targetOf(reader, id, 'orc')).toMatchObject({ outcome: 'hit' });
          expect(targetOf(reader, id, 'orc')).not.toHaveProperty('critical');
          expect(targetOf(reader, id, 'orc')).not.toHaveProperty('automatic');
        }
      }
    }
    await place({ orc: { ...near, conditions: ['Paralyzed', 'Prone'] } });
    // A shot from beside it as a swing: SRD 5.1 says any attack.
    for (const range of [5, 80]) {
      const id = await swing('alice', { weaponAttack: { range } });
      for (const who of WHO) expect(targetOf(who, id, 'orc')).toMatchObject({ critical: true, automatic: [{ result: 'critical', reason: 'Paralyzed' }] });
    }
    // Not asked for: not decided (a manual table leaves it to the player), and nothing to tell.
    const plain = targetOf('gm', await swing('alice', { autoCrit: undefined }), 'orc');
    expect(plain).not.toHaveProperty('critical');
    expect(plain).not.toHaveProperty('automatic');
  });

  it('answers a player\'s automatic critical on a DM-only condition as on none; the DM\'s own counts it and only the DM reads why', async () => {
    await place({ orc: { position: { x: 2, y: 2 }, conditions: ['Paralyzed'], hiddenConditions: ['Paralyzed'] } });
    const alices = await swing('alice');
    for (const who of WHO) expect(targetOf(who, alices, 'orc')).not.toHaveProperty('critical');
    const gms = await swing('gm');
    expect(targetOf('gm', gms, 'orc')?.automatic).toEqual([{ result: 'critical', reason: 'Paralyzed', hidden: true }]);
    for (const who of PLAYERS) {
      expect(targetOf(who, gms, 'orc')).toMatchObject({ critical: true });
      expect(targetOf(who, gms, 'orc')).not.toHaveProperty('automatic');
      expect(JSON.stringify(heard[who])).not.toMatch(/paralyzed/i);
    }
  });

  it('names what failed a save without a roll: a condition on the map to everyone, a DM-only one to the DM, players the plain fail, and no such one counts where a player reads the save', async () => {
    await place({ orc: { conditions: ['Paralyzed'] }, golem: { conditions: ['Stunned'], hiddenConditions: ['Stunned'], controlledBy: ids.carl, statBlock: { ac: 87, savingThrows: { dex: 0 } } }, lurker: { visible: true, conditions: ['Petrified'], hiddenConditions: ['Petrified'] } });
    const { eventId } = await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: null, targetTokenIds: ['orc', 'golem', 'lurker'], ability: 'dex', dc: 39 });
    // Carl's creature waits for him, and he reads its save: what only the DM knows of does not count, and it is rolled.
    await until(() => !!targetOf('carl', eventId!, 'golem')?.pending, 'the golem\'s waiting save');
    expect(await ask('carl', 'combat.save', { eventId, tokenId: 'golem', choice: 'roll' })).toMatchObject({ ok: true });
    await until(() => WHO.every((who) => last(who, eventId!)?.stage === 'resolved'), 'the resolved event');
    await quiet();
    expect(targetOf('gm', eventId!, 'orc')?.automatic).toEqual([{ result: 'fail', reason: 'Paralyzed' }]);
    expect(targetOf('gm', eventId!, 'lurker')).toMatchObject({ outcome: 'fail', automatic: [{ result: 'fail', reason: 'Petrified', hidden: true }] });
    expect(targetOf('gm', eventId!, 'lurker')).not.toHaveProperty('roll');
    expect(targetOf('gm', eventId!, 'golem')).toMatchObject({ outcome: 'fail', roll: { total: expect.any(Number) } });
    expect(targetOf('gm', eventId!, 'golem')).not.toHaveProperty('automatic');
    expect(targetOf('carl', eventId!, 'golem')?.roll).toBeDefined();
    for (const who of PLAYERS) {
      expect(targetOf(who, eventId!, 'orc')).toMatchObject({ outcome: 'fail', automatic: [{ result: 'fail', reason: 'Paralyzed' }] });
      expect(targetOf(who, eventId!, 'golem')).toMatchObject({ outcome: 'fail' });
      expect(targetOf(who, eventId!, 'golem')).not.toHaveProperty('automatic');
      // Nobody's but the DM's: failed without a roll, and nothing says why.
      expect(targetOf(who, eventId!, 'lurker')).toMatchObject({ outcome: 'fail' });
      expect(targetOf(who, eventId!, 'lurker')).not.toHaveProperty('automatic');
      expect(JSON.stringify(heard[who])).not.toMatch(/stunned|petrified/i);
    }
  });

  it('sends the slot of a creature\'s spell to the DM, and to players once playersSeeTargetNumbers is on; a player character\'s to all', async () => {
    const cast = async (actorTokenId: string) => {
      const { eventId } = await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId, targetTokenIds: ['golem'], ability: 'dex', dc: 39, spell: { name: 'Fireball', slotLevel: 5 } });
      await until(() => WHO.every((who) => last(who, eventId!)?.stage === 'resolved'), 'the resolved event');
      return (who: Who) => last(who, eventId!)!.spell;
    };
    for (const npc of ['orc', 'warden']) {
      const spell = await cast(npc);
      expect(spell('gm')).toMatchObject({ name: 'Fireball', slotLevel: 5 });
      for (const who of PLAYERS) {
        expect(spell(who)).toMatchObject({ name: 'Fireball' });
        expect(spell(who)).not.toHaveProperty('slotLevel');
      }
    }
    const own = await cast('pc');
    for (const who of WHO) expect(own(who)).toMatchObject({ slotLevel: 5 });
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: true } });
    const open = await cast('orc');
    for (const who of WHO) expect(open(who)).toMatchObject({ slotLevel: 5 });
  });

  it('names a spell of a creature a player is not sent to the DM alone: the event, its rolls, the save prompt, live and in the history', async () => {
    const { eventId } = await ask('gm', 'combat.request', {
      kind: 'save', mapId, actorTokenId: 'lurker', targetTokenIds: ['pc', 'orc'], ability: 'dex', dc: 39, secret: false,
      spell: { name: 'Sable Ruin', slotLevel: 5 }, damage: { expression: '1d1+4', parts: [{ expression: '1d1+4', type: 'necrotic' }] },
    });
    await until(() => heard.alice.some(([e]) => e === 'combat.save.prompt') && heard.gm.some(([e]) => e === 'combat.save.prompt'), 'the prompts');
    const promptTo = (who: Who) => heard[who].find(([e]) => e === 'combat.save.prompt')?.[1];
    expect(promptTo('alice')).toMatchObject({ by: 'Unknown creature', spell: null, tokenId: 'pc' });
    expect(promptTo('gm')).toMatchObject({ spell: 'Sable Ruin' });
    // Again after a reload.
    heard.alice = heard.alice.filter(([e]) => e !== 'combat.save.prompt');
    sockets.alice.emit('reactions.request_state');
    await until(() => !!promptTo('alice'), 'the prompt again');
    expect(promptTo('alice')).toMatchObject({ spell: null });
    expect(await ask('alice', 'combat.save', { eventId, tokenId: 'pc', choice: 'roll' })).toMatchObject({ ok: true });
    await until(() => WHO.every((who) => last(who, eventId!)?.stage === 'resolved'), 'the resolved event');
    await quiet();
    expect(last('gm', eventId!)).toMatchObject({ spell: { name: 'Sable Ruin', slotLevel: 5 }, damage: { traits: { magical: true } } });
    for (const who of PLAYERS) {
      expect(last(who, eventId!)).toMatchObject({ actor: { masked: true }, damage: { total: 5 } });
      expect(last(who, eventId!)).not.toHaveProperty('spell');
      expect(last(who, eventId!)!.damage).not.toHaveProperty('traits');
      expect(JSON.stringify(heard[who])).not.toContain('Sable Ruin');
    }
    expect(JSON.stringify((await carlAgent.get(`/api/campaigns/${campaignId}/dice-rolls?limit=100`)).body)).not.toContain('Sable Ruin');
    expect(await visibleLog(campaignId, ids.carl, false, new Date(0), new Date())).not.toContain('Sable Ruin');
  });

  it('tells players that a creature is down once the damage is applied, its bar on or off, never that it was killed nor its hit points', async () => {
    for (const showHpBar of [false, true]) {
      await place({ golem: { hp: { current: 5, max: 500, temp: 0 }, showHpBar } });
      const { eventId } = await ask('alice', 'combat.request', { ...attack, mapId, targetTokenId: 'golem' });
      await until(() => WHO.every((who) => last(who, eventId!)?.stage === 'resolved'), 'the resolved event');
      for (const who of PLAYERS) expect(targetOf(who, eventId!, 'golem')).not.toHaveProperty('consequences');
      expect(await ask('gm', 'combat.apply', { eventId })).toMatchObject({ ok: true });
      await until(() => WHO.every((who) => last(who, eventId!)?.stage === 'applied'), 'the applied event');
      expect(targetOf('gm', eventId!, 'golem')?.consequences).toMatchObject([{ kind: 'killed', status: 'applied' }]);
      for (const who of PLAYERS) {
        expect(targetOf(who, eventId!, 'golem')?.consequences).toEqual([{ kind: showHpBar ? 'killed' : 'down', status: 'applied' }]);
        if (!showHpBar) expect(targetOf(who, eventId!, 'golem')?.damage).not.toHaveProperty('amount');
      }
    }
  });
});
