// Added for Mistwarden on 2026-12-22.
/**
 * GET /api/campaigns/:campaignId/log: rolls, combat events and messages in one stream (services/campaignLog.ts).
 * Events and rolls are stored directly, with what services/dice.ts keeps in a roll's breakdown; they read as events from
 * before `CombatEvent.told`, until `tell` sends one to the table as the live game does. What the live game stores
 * and sends is held against this route in websocket/__tests__/roleLeakSweep.integration.test.ts.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns, testEmail, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { COMBAT_EVENT_STAGES } from '../../utils/rules/effects/combatEvent';
import { toJson } from '../../utils/prisma-json';
import { decodeMessageCursor } from '../../utils/messageCursor';
import { EVENT_BATCH, EVENT_ROUNDS } from '../../services/campaignLog';
import { visibleLog } from '../../services/playerAi';
import { openCombatEvents, sendCombatEvent } from '../../services/combatEvents';
import { clearState, flushCombatStates, setState } from '../../websocket/initiativeState';
import type { CombatEvent, CombatEventSent } from '../../utils/rules/effects/combatEvent';
import type { Server } from 'socket.io';

type Who = 'gm' | 'alice' | 'bob' | 'spec' | 'outsider';
const WHO: Who[] = ['gm', 'alice', 'bob', 'spec', 'outsider'];
const MEMBERS: Who[] = ['gm', 'alice', 'bob', 'spec'];
const PLAYERS: Who[] = ['alice', 'bob', 'spec'];
type RollSent = { id: string; characterName: string | null; label: string | null; timestamp: string; combatEventId?: string };
type Creature = { tokenId?: string; name: string; masked?: true };
type EventSent = { id: string; stage: string; actor: Creature | null; targets: Array<{ creature: Creature; roll?: unknown }>; against: { dc?: number } | null; turn: Creature | null; weapon?: { name: string } };
type Item = { kind: 'roll'; roll: RollSent } | { kind: 'event'; event: EventSent; rolls: RollSent[] } | { kind: 'message'; message: { id: string } };
type Page = { items: Item[]; pagination: { limit: number; hasMore: boolean; nextCursor: string | null } };

/** The app's client counts what is asked of the database; helpers/testFileEnd.ts closes the one on `global`. */
let mockQueries = 0;
jest.mock('../../config/database', () => {
  const { createPrismaClient } = jest.requireActual<typeof import('../../config/prismaClient')>('../../config/prismaClient');
  const counted = createPrismaClient().$extends({ query: { $allOperations: ({ args, query }) => { mockQueries += 1; return query(args); } } });
  (global as unknown as { prisma?: unknown }).prisma = counted;
  return { prisma: counted };
});

const app = createTestApp();
let campaignId: string, mapId: string, otherMapId: string, pcId: string;
const ids = {} as Record<Who, string>;
const agents = {} as Record<Who, ReturnType<typeof request.agent>>;

const WEAPON = 'Quorble Blade';
const token = (id: string, name: string, over: Record<string, unknown> = {}) => ({
  id, name, imageUrl: '', size: { width: 1, height: 1 }, rotation: 0, metadata: {}, visible: true, layer: 'token', conditions: [], showHpBar: false,
  controlledBy: null as string | null, characterId: null, position: { x: 1, y: 1 }, hp: null, type: 'npc', ...over,
});
type Token = ReturnType<typeof token>;
const TOKENS = (): Token[] => [
  token('pc', 'Aldra', { controlledBy: ids.alice, characterId: pcId, type: 'player' }),
  token('bob', 'Brannoc', { controlledBy: ids.bob, type: 'player' }),
  token('orc', 'Orc'),
  token('ghoul', 'Ghoul'),
];
const place = (tokens: Token[]) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens) } });
/** The table's map with one token changed; without `over` that token is gone. */
const placeWith = (id: string, over?: Record<string, unknown>) => place(TOKENS().flatMap((t) => (t.id !== id ? [t] : over ? [{ ...t, ...over }] : [])));

const BASE = Date.parse('2026-12-01T18:00:00.000Z');
const at = (second: number) => new Date(BASE + second * 1000);

const addRoll = (second: number, over: Record<string, unknown> = {}) =>
  prisma.diceRoll.create({ data: { campaignId, userId: ids.gm, expression: '1d20', result: 11, breakdown: {}, secret: false, rolledAt: at(second), ...over } });
const addMessage = (second: number, over: Record<string, unknown> = {}) =>
  prisma.message.create({ data: { campaignId, userId: ids.alice, content: `line ${second}`, type: 'PLAYER', createdAt: at(second), ...over } });

const creature = (tokenId: string, name: string, over: Record<string, unknown> = {}) => ({ tokenId, mapId, name, ...over });
const rolled = (rollId: string) => ({ rollId, total: 15, face: 11 });
interface Fight { second?: number; secret?: boolean; stage?: string; actor?: object; target?: object; attack?: object; turn?: object; userId?: string; updatedAt?: Date; data?: unknown }

/** The orc's attack on Bob's token with its attack and damage rolls, as the server stores it. */
async function addAttack(over: Fight = {}) {
  const { second = 0, secret = false, stage = 'resolved', actor = creature('orc', 'Orc'), target = creature('bob', 'Brannoc'), attack = {}, userId = ids.gm } = over;
  const [id, hit, damage] = [randomUUID(), randomUUID(), randomUUID()];
  const event = {
    id, kind: 'attack', stage, groupId: null, actor,
    targets: [{ creature: target, ac: 12, outcome: 'hit' }],
    against: { kind: 'ac' }, roll: rolled(hit), damage: { rollId: damage, parts: [{ amount: 5, type: 'slashing' }], total: 5 },
    weapon: { name: WEAPON }, round: over.turn ? 1 : null, turn: over.turn ?? null, secret, createdAt: at(second).toISOString(),
  };
  await prisma.combatEvent.create({ data: { id, campaignId, secret, createdAt: at(second), ...(over.updatedAt && { updatedAt: over.updatedAt }), data: toJson(over.data ?? event) } });
  for (const [rollId, kind, later] of [[hit, 'attack', 0], [damage, 'damage', 1]] as const) {
    await addRoll(second + later, { id: rollId, kind, userId, secret, characterName: 'Orc', label: `Orc: ${WEAPON}`, combatEventId: id, breakdown: toJson(attack) });
  }
  return { id, rolls: [hit, damage] };
}

/** `count` secret attacks without rolls, one a second, as one kept from every player. */
async function addWithheld(second: number, count: number) {
  const { id } = await addAttack({ second, secret: true });
  const { data } = await prisma.combatEvent.findUniqueOrThrow({ where: { id }, select: { data: true } });
  const more = Array.from({ length: count - 1 }, (_, i) => ({ id: randomUUID(), createdAt: at(second + 1 + i) }));
  await prisma.combatEvent.createMany({ data: more.map((e) => ({ ...e, campaignId, secret: true, data: toJson({ ...(data as object), id: e.id }) })) });
}

/** The orc's area against the DC: a damage roll, then a save roll of each target, the GM's where `rolledBy` names nobody. `saves` is each one's stored breakdown. */
async function addSave(second: number, saves: Record<string, object>, over: { secret?: string[]; rolledBy?: Record<string, string> } = {}) {
  const NAMES: Record<string, string> = { pc: 'Aldra', bob: 'Brannoc', orc: 'Orc', ghoul: 'Ghoul' };
  const id = randomUUID();
  const damage = randomUUID();
  const targets = Object.keys(saves).map((tokenId) => ({ tokenId, rollId: randomUUID() }));
  const event = {
    id, kind: 'save', stage: 'resolved', groupId: null, actor: creature('orc', 'Orc'),
    targets: targets.map((t) => ({ creature: creature(t.tokenId, NAMES[t.tokenId], t.tokenId === 'pc' ? { characterId: pcId } : {}), roll: rolled(t.rollId), outcome: 'fail' })),
    against: { kind: 'dc', dc: 13, ability: 'dex' }, damage: { rollId: damage, parts: [{ amount: 5, type: 'fire' }], total: 5 },
    round: null, turn: null, secret: false, createdAt: at(second).toISOString(),
  };
  await prisma.combatEvent.create({ data: { id, campaignId, createdAt: at(second), data: toJson(event) } });
  await addRoll(second, { id: damage, kind: 'damage', combatEventId: id, characterName: 'Orc' });
  for (const [i, t] of targets.entries()) {
    await addRoll(second + 1 + i, { id: t.rollId, kind: 'save', combatEventId: id, characterName: NAMES[t.tokenId], label: `${NAMES[t.tokenId]} save`, secret: over.secret?.includes(t.tokenId) ?? false, userId: over.rolledBy?.[t.tokenId] ?? ids.gm, breakdown: toJson(saves[t.tokenId]) });
  }
  return { id, rolls: [damage, ...targets.map((t) => t.rollId)] };
}

const read = async (who: Who, query = '?limit=100') => (await agents[who].get(`/api/campaigns/${campaignId}/log${query}`).expect(200)).body as Page;
const idOf = (i: Item) => (i.kind === 'roll' ? i.roll.id : i.kind === 'event' ? i.event.id : i.message.id);
const eventOf = async (who: Who, id: string) => {
  const found = (await read(who)).items.find((i) => idOf(i) === id);
  return found?.kind === 'event' ? found : undefined;
};
const diceOf = async (who: Who) => ((await agents[who].get(`/api/campaigns/${campaignId}/dice-rolls?limit=100`).expect(200)).body as { rolls: RollSent[] }).rolls;
/** The rolls of an event this member is sent, and that the dice history holds the same ones as the log. */
const rollIdsOf = async (who: Who, id: string) => {
  const inLog = (await eventOf(who, id))?.rolls.map((r) => r.id) ?? [];
  expect({ who, dice: (await diceOf(who)).filter((r) => r.combatEventId === id).map((r) => r.id).sort() }).toEqual({ who, dice: [...inLog].sort() });
  return inLog;
};
/** Every page from the newest on, `between` run after each. */
const walk = async (who: Who, limit: number, between: (page: number) => Promise<unknown> = async () => undefined) => {
  const pages: Page[] = [];
  let cursor: string | null = null;
  do {
    const page: Page = await read(who, `?limit=${limit}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
    pages.push(page);
    cursor = page.pagination.nextCursor;
    expect(cursor !== null).toBe(page.pagination.hasMore);
    await between(pages.length);
  } while (cursor && pages.length < 50);
  return pages;
};

beforeAll(async () => {
  for (const who of WHO) {
    const email = testEmail(`log_${who}`);
    ids[who] = (await createTestUser({ email, displayName: `Log ${who}`, isApproved: true })).id;
    agents[who] = request.agent(app);
    expect((await agents[who].post('/api/auth/login').send({ email, password: TEST_PASSWORD })).status).toBe(200);
  }
  campaignId = (await createTestCampaign(ids.gm, { gameSystem: 'FIFTH_EDITION', showOlderMessages: true })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { campaignId, userId: ids.gm, role: 'GM', characterIds: [] },
      { campaignId, userId: ids.alice, role: 'PLAYER', characterIds: [] },
      { campaignId, userId: ids.bob, role: 'PLAYER', characterIds: [] },
      { campaignId, userId: ids.spec, role: 'SPECTATOR', characterIds: [] },
    ],
  });
});

beforeEach(async () => {
  pcId = (await prisma.character.create({ data: { userId: ids.alice, campaignId, name: 'Aldra', gameSystem: 'FIFTH_EDITION', data: { characterName: 'Aldra', hp: { maximum: 20, current: 20, temporary: 0 } } } })).id;
  const map = (name: string) => prisma.map.create({ data: { campaignId, name, imageUrl: '/none', baseLayerUrl: '/none', width: 10, height: 10, gridSize: 50, fogEnabled: false, annotations: [], tokens: [] } });
  mapId = (await map('Hall')).id;
  otherMapId = (await map('Prepared')).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId, rollHistoryClearedAt: null } });
  await place(TOKENS());
});

afterEach(async () => {
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await prisma.message.deleteMany({ where: { campaignId } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
});

afterAll(async () => {
  await cleanupCampaigns([campaignId]);
  await cleanupUsers(Object.values(ids));
  await prisma.$disconnect();
});

describe('who may read the log, and how it is asked for', () => {
  it('answers every member, a spectator too, and nobody else', async () => {
    for (const who of MEMBERS) expect(await read(who)).toEqual({ items: [], pagination: { limit: 100, hasMore: false, nextCursor: null } });
    expect((await agents.outsider.get(`/api/campaigns/${campaignId}/log`)).status).toBe(403);
    expect((await request(app).get(`/api/campaigns/${campaignId}/log`)).status).toBe(401);
  });

  it('takes a limit from 1 to 100, 50 without one, and refuses a cursor it did not make', async () => {
    expect((await read('alice', '')).pagination.limit).toBe(50);
    for (const query of ['limit=0', 'limit=101', 'limit=x', 'cursor=nonsense', `cursor=${'a'.repeat(300)}`, 'cursor=a&cursor=b']) {
      expect({ query, status: (await agents.alice.get(`/api/campaigns/${campaignId}/log?${query}`)).status }).toEqual({ query, status: 400 });
    }
  });
});

describe('one stream', () => {
  it('holds rolls, events and messages newest first, each as its own route sends it, an event\'s rolls with it and oldest first', async () => {
    const first = await addMessage(0);
    const free = await addRoll(10, { characterName: 'Aldra', purpose: 'Stealth' });
    const save = await addSave(20, { pc: {}, bob: {} });
    // Between the event and its last roll: the event stands at its own time.
    const during = await addMessage(21);
    const last = await addRoll(30, { userId: ids.bob, secret: true });

    const gm = await read('gm');
    expect(gm.items.map(idOf)).toEqual([last.id, during.id, save.id, free.id, first.id]);
    expect(gm.items.map((i) => i.kind)).toEqual(['roll', 'message', 'event', 'roll', 'message']);
    for (const who of MEMBERS) {
      const { items } = await read(who);
      const dice = await diceOf(who);
      const lines = ((await agents[who].get(`/api/campaigns/${campaignId}/messages?limit=100`).expect(200)).body as { messages: unknown[] }).messages;
      expect(items.flatMap((i) => (i.kind === 'message' ? [i.message] : []))).toEqual(lines);
      const rolls = items.flatMap((i) => (i.kind === 'roll' ? [i.roll] : i.kind === 'event' ? i.rolls : []));
      const byId = <T extends { id: string }>(rows: T[]) => [...rows].sort((a, b) => (a.id < b.id ? -1 : 1));
      expect(byId(rolls)).toEqual(byId(dice));
      expect(rolls.some((r) => r.id === last.id)).toBe(who === 'gm' || who === 'bob');
    }
    expect((await eventOf('gm', save.id))!.rolls.map((r) => r.id)).toEqual(save.rolls);
  });

  it('orders entries of one millisecond by id, whatever their kind', async () => {
    const same = '00000000-0000-4000-8000-0000000000';
    await addRoll(5, { id: `${same}0b` });
    await addMessage(5, { id: `${same}0a` });
    await addMessage(5, { id: `${same}0c` });
    const want = ['0c', '0b', '0a'].map((x) => same + x);
    expect((await read('alice')).items.map(idOf)).toEqual(want);
    expect((await walk('alice', 1)).flatMap((p) => p.items.map(idOf))).toEqual(want);
  });

  it('never cuts an event off from its rolls at a page\'s end', async () => {
    const older = await addMessage(0);
    const save = await addSave(10, { pc: {}, bob: {} });
    const newer = await addMessage(20);
    const pages = await walk('gm', 2);
    expect(pages.map((p) => p.items.map(idOf))).toEqual([[newer.id, save.id], [older.id]]);
    expect(pages[0].items[1]).toMatchObject({ rolls: save.rolls.map((id) => ({ id })) });
    const single = await walk('gm', 1);
    expect(single.map((p) => p.items.map(idOf))).toEqual([[newer.id], [save.id], [older.id]]);
    expect(single[1].items[0]).toMatchObject({ rolls: save.rolls.map((id) => ({ id })) });
  });

  it('gives nothing twice and leaves nothing out over the pages while new entries arrive', async () => {
    const made: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      made.push((await addMessage(i * 10)).id, (await addRoll(i * 10 + 1)).id, (await addAttack({ second: i * 10 + 2 })).id);
    }
    const pages = await walk('bob', 3, async (page) => { await addMessage(1000 + page); await addRoll(1000 + page); await addAttack({ second: 2000 + page }); });
    expect(pages).toHaveLength(3);
    expect(pages.flatMap((p) => p.items.map(idOf))).toEqual(made.reverse());
  });

  it('answers as if an event kept from the reader were not there: the entries, the page\'s end, the cursor', async () => {
    for (const second of [0, 100]) { await addMessage(second); await addAttack({ second: second + 10 }); await addRoll(second + 20); }
    const pages = async () => Object.fromEntries(await Promise.all([1, 2, 3, 5, 6, 100].map(async (limit) => [limit, await walk('alice', limit)] as const)));
    const before = await pages();
    expect(before[2].map((p) => p.items.length)).toEqual([2, 2, 2]);
    for (const second of [-5, 5, 15, 25, 105, 115, 125]) await addWithheld(second, 4);
    expect(await pages()).toEqual(before);
    expect((await read('gm')).items).toHaveLength(6 + 28);
  });

  it('is short only where the reading ends first, and goes on from a position that names no entry', async () => {
    const older = await addMessage(0);
    await addWithheld(10, 3 + (EVENT_ROUNDS - 1) * EVENT_BATCH + 5);
    const newer = await addMessage(100_000);
    const pages = await walk('alice', 2);
    expect(pages.map((p) => [p.items.map(idOf), p.pagination.hasMore])).toEqual([[[newer.id], true], [[], true], [[older.id], false]]);
    expect(decodeMessageCursor(pages[0].pagination.nextCursor)?.id).toBe(newer.id);
    expect(decodeMessageCursor(pages[1].pagination.nextCursor)?.id).toBe('0');
  });

  it('holds an event of every stage', async () => {
    const made = [];
    for (const [i, stage] of COMBAT_EVENT_STAGES.entries()) made.push((await addAttack({ second: i * 10, stage })).id);
    for (const who of MEMBERS) {
      const items = (await read(who)).items.flatMap((i) => (i.kind === 'event' ? [i.event] : []));
      expect(items.map((e) => e.id)).toEqual([...made].reverse());
      // That a reaction is open is for the GM and the target's own player to know, as live (combatEventView.ts).
      expect(items.map((e) => e.stage)).toEqual([...COMBAT_EVENT_STAGES].reverse().map((stage) => (stage === 'awaitingReaction' && who !== 'gm' && who !== 'bob' ? 'rolled' : stage)));
    }
  });
});

describe('a past event says no more than it did', () => {
  const HIDDEN = { namedTo: [], alsoNames: [WEAPON] };

  it('sends the creatures and the weapon where nothing was kept, so the checks below are meaningful', async () => {
    const { id, rolls } = await addAttack();
    for (const who of MEMBERS) {
      expect((await eventOf(who, id))?.event).toMatchObject({ actor: { tokenId: 'orc', name: 'Orc' }, targets: [{ creature: { tokenId: 'bob' } }], weapon: { name: WEAPON } });
      expect(await rollIdsOf(who, id)).toEqual(rolls);
    }
  });

  it('keeps an attacker shown to the table since then masked, its weapon too', async () => {
    const { id, rolls } = await addAttack({ attack: HIDDEN });
    for (const who of PLAYERS) {
      const sent = (await eventOf(who, id))!;
      expect(sent.event.actor).toEqual({ masked: true, name: 'Unknown creature' });
      expect(JSON.stringify(sent)).not.toMatch(/Orc|"orc"|Quorble/);
      expect(await rollIdsOf(who, id)).toEqual(rolls);
    }
    expect((await eventOf('gm', id))?.event).toMatchObject({ actor: { name: 'Orc' }, weapon: { name: WEAPON } });
  });

  it('names an attacker to the members it was named to, and to nobody who joined later', async () => {
    // Bob was at the table and was sent the orc; the spectator, who joined afterwards, is in no stored list.
    const { id } = await addAttack({ attack: { ...HIDDEN, namedTo: [ids.alice, ids.bob] } });
    for (const who of ['alice', 'bob'] as const) expect((await eventOf(who, id))?.event.actor).toMatchObject({ name: 'Orc' });
    expect((await eventOf('spec', id))?.event.actor).toEqual({ masked: true, name: 'Unknown creature' });
  });

  it('leaves out a target whose save says it was not sent to this member then, with its roll', async () => {
    const fight = { round: 1, turn: null, toldTurn: {}, tokenId: 'ghoul', toldToken: [ids.alice] };
    const named = await addSave(0, { bob: {}, ghoul: { namedTo: [ids.alice] } });
    // In a fight a secret save has no `namedTo`; who was told the token is in the fight's own list.
    const secret = await addSave(10, { bob: {}, ghoul: { fight } }, { secret: ['ghoul'] });
    for (const { id, rolls } of [named, secret]) {
      const targets = async (who: Who) => (await eventOf(who, id))!.event.targets.map((t) => t.creature.name);
      expect(await targets('alice')).toEqual(['Brannoc', 'Ghoul']);
      expect(await targets('gm')).toEqual(['Brannoc', 'Ghoul']);
      expect(await targets('bob')).toEqual(['Brannoc']);
      expect(JSON.stringify(await eventOf('bob', id))).not.toMatch(/ghoul/i);
      for (const who of PLAYERS) expect(await rollIdsOf(who, id)).not.toContain(rolls[2]);
      expect(await rollIdsOf('gm', id)).toEqual(rolls);
    }
  });

  it('keeps an actor masked whose secret rolls say it was hidden, in an event that is not secret', async () => {
    const { id, rolls } = await addAttack();
    await prisma.diceRoll.updateMany({ where: { id: { in: rolls } }, data: { secret: true } });
    const sent = (await eventOf('bob', id))!;
    expect(sent.event.actor).toMatchObject({ masked: true });
    expect(sent.rolls).toEqual([]);
    expect(JSON.stringify(sent)).not.toMatch(/Orc|Quorble/);
  });

  it('gives a creature\'s new owner none of its secret events, and what they were not sent stays masked', async () => {
    const secret = await addAttack({ second: 0, secret: true });
    const unnamed = await addAttack({ second: 10, attack: HIDDEN });
    const open = await addAttack({ second: 20 });
    await placeWith('orc', { controlledBy: ids.alice });
    expect(await eventOf('alice', secret.id)).toBeUndefined();
    expect(await rollIdsOf('alice', secret.id)).toEqual([]);
    expect((await eventOf('alice', unnamed.id))?.event.actor).toEqual({ masked: true, name: 'Unknown creature' });
    expect((await eventOf('alice', open.id))?.event.actor).toMatchObject({ name: 'Orc' });
    expect((await eventOf('gm', secret.id))?.rolls).toHaveLength(2);
  });

  it('gives a target\'s new owner no total of a save they did not roll, secret or not, and the DC to the DM alone', async () => {
    const theirs = [
      await addSave(0, { bob: {}, ghoul: {} }, { secret: ['ghoul'] }),
      // A stat block's save in a combat event is stored open, though live only the GMs and its controller read it.
      await addSave(10, { bob: {}, ghoul: {} }),
      await addSave(20, { bob: {}, ghoul: {} }, { rolledBy: { ghoul: ids.bob } }),
    ];
    const own = await addSave(30, { bob: {}, ghoul: {} }, { rolledBy: { ghoul: ids.alice } });
    await placeWith('ghoul', { controlledBy: ids.alice });
    const ghoulOf = (sent?: { event: EventSent }) => sent!.event.targets.find((t) => t.creature.tokenId === 'ghoul')!;
    for (const { id, rolls } of theirs) {
      const sent = await eventOf('alice', id);
      expect(ghoulOf(sent)).toEqual({ creature: expect.objectContaining({ name: 'Ghoul' }), outcome: 'fail' });
      expect(sent!.event.against).not.toHaveProperty('dc');
      expect(await rollIdsOf('alice', id)).not.toContain(rolls[2]);
      expect(ghoulOf(await eventOf('gm', id))).toHaveProperty('roll');
    }
    const mine = await eventOf('alice', own.id);
    expect(ghoulOf(mine)).toHaveProperty('roll');
    expect(mine!.event.against).not.toHaveProperty('dc');
    expect((await eventOf('gm', own.id))!.event.against).toMatchObject({ dc: 13 });
    expect(await rollIdsOf('alice', own.id)).toContain(own.rolls[2]);
  });

  it('gives everyone the save of a character every member reads, whoever rolled it, and the DC to the DM alone', async () => {
    const { id, rolls } = await addSave(0, { pc: {} });
    for (const who of PLAYERS) {
      expect((await eventOf(who, id))!.event.targets[0]).toHaveProperty('roll');
      expect(await rollIdsOf(who, id)).toEqual(rolls);
    }
    for (const who of PLAYERS) expect((await eventOf(who, id))!.event.against).not.toHaveProperty('dc');
    expect((await eventOf('gm', id))!.event.against).toMatchObject({ dc: 13 });
  });

  it('gives an attacker\'s new owner nothing on a creature still hidden from them, and who rolled it their masked target', async () => {
    const ghoul = creature('ghoul', 'Unknown creature', { realName: 'Ghoul' });
    const before = await addAttack({ second: 0, target: ghoul });
    const mine = await addAttack({ second: 10, target: ghoul, userId: ids.alice });
    const now: Record<string, object> = { ghoul: { visible: false }, orc: { controlledBy: ids.alice } };
    await place(TOKENS().map((t) => ({ ...t, ...now[t.id] })));
    expect(await rollIdsOf('alice', before.id)).toEqual([]);
    expect(await eventOf('alice', before.id)).toBeUndefined();
    expect((await eventOf('alice', mine.id))?.event.targets).toEqual([{ creature: { masked: true, name: 'Unknown creature' }, outcome: 'hit' }]);
    expect(await eventOf('bob', mine.id)).toBeUndefined();
  });

  it('gives who rolled it their own secret event, and nobody else but the GM', async () => {
    const mine = await addAttack({ secret: true, userId: ids.alice, actor: creature('pc', 'Aldra') });
    for (const who of ['gm', 'alice'] as const) expect(await rollIdsOf(who, mine.id)).toEqual(mine.rolls);
    for (const who of ['bob', 'spec'] as const) expect(await rollIdsOf(who, mine.id)).toEqual([]);
    for (const who of ['bob', 'spec'] as const) expect(await eventOf(who, mine.id)).toBeUndefined();
  });

  it('keeps the name a creature had when its token is renamed', async () => {
    const { id } = await addAttack();
    await placeWith('orc', { name: 'Vashnar the Betrayer' });
    for (const who of MEMBERS) {
      const sent = await eventOf(who, id);
      expect(sent?.event.actor).toMatchObject({ name: 'Orc' });
      expect(JSON.stringify(sent)).not.toContain('Vashnar');
    }
  });
});

describe('whose turn it was', () => {
  const MASKED = { masked: true, name: 'Unknown creature' };
  const fightOn = (turn: object, toldTurn: Record<string, string>) => ({ fight: { round: 1, turn, toldTurn } });

  it('leaves an attack on the creature whose turn it was with everyone who sees both, though its name is kept from them', async () => {
    await placeWith('orc', { nameHidden: true });
    const orc = creature('orc', 'Unknown creature', { realName: 'Orc' });
    // Bob's opportunity attack as the orc moves away; every player was told an "Unknown creature" is acting.
    const { id, rolls } = await addAttack({
      actor: creature('bob', 'Brannoc'), target: orc, turn: orc, userId: ids.bob,
      attack: fightOn({ tokenId: 'orc', name: 'Unknown creature', realName: 'Orc' }, Object.fromEntries(PLAYERS.map((who) => [ids[who], 'Unknown creature']))),
    });
    for (const who of PLAYERS) {
      const { event } = (await eventOf(who, id))!;
      expect(event).toMatchObject({ actor: { tokenId: 'bob', name: 'Brannoc' }, targets: [{ creature: { tokenId: 'orc', name: 'Unknown creature' } }], weapon: { name: WEAPON } });
      expect(event.turn).toEqual(MASKED);
      expect(await rollIdsOf(who, id)).toEqual(rolls);
      expect((await visibleLog(campaignId, ids[who], false, at(-10), at(10))).split('\n')).toHaveLength(rolls.length);
    }
  });

  it('keeps a creature hidden on its turn masked there once it is shown, but for who was told', async () => {
    const { id, rolls } = await addAttack({ turn: creature('ghoul', 'Ghoul'), attack: fightOn({ tokenId: 'ghoul', name: 'Ghoul' }, { [ids.alice]: 'Ghoul' }) });
    for (const who of ['bob', 'spec'] as const) {
      const sent = (await eventOf(who, id))!;
      expect(sent.event).toMatchObject({ actor: { name: 'Orc' }, targets: [{ creature: { name: 'Brannoc' } }] });
      expect(sent.event.turn).toEqual(MASKED);
      expect(JSON.stringify(sent)).not.toMatch(/ghoul/i);
      expect(await rollIdsOf(who, id)).toEqual(rolls);
    }
    for (const who of ['alice', 'gm'] as const) expect((await eventOf(who, id))?.event.turn).toMatchObject({ tokenId: 'ghoul', name: 'Ghoul' });
  });

  it('gives a late joiner what a player character did on its own turn', async () => {
    const pc = creature('pc', 'Aldra', { characterId: pcId });
    const { id, rolls } = await addAttack({ actor: pc, target: creature('orc', 'Orc'), turn: pc, userId: ids.alice, attack: fightOn({ tokenId: 'pc', name: 'Aldra' }, { [ids.alice]: 'Aldra', [ids.bob]: 'Aldra' }) });
    // The spectator is in no list. A character every member reads keeps its name, as live.
    const { event } = (await eventOf('spec', id))!;
    expect(event).toMatchObject({ actor: { tokenId: 'pc', name: 'Aldra' }, targets: [{ creature: { tokenId: 'orc' } }] });
    expect(event.turn).toEqual({ masked: true, name: 'Aldra' });
    expect(await rollIdsOf('spec', id)).toEqual(rolls);
    expect((await eventOf('bob', id))?.event.turn).toMatchObject({ tokenId: 'pc', name: 'Aldra' });
  });
});

describe('a member who joined later', () => {
  it('is sent no event from before, nor its rolls, until the campaign shows older messages', async () => {
    const pc = creature('pc', 'Aldra', { characterId: pcId });
    const { id, rolls } = await addAttack({ actor: pc, target: creature('bob', 'Brannoc') });
    const message = await addMessage(5);
    const ofEvent: string[] = rolls;
    const older: string[] = [id, message.id].sort();
    const ofThese = async (who: Who) => (await read(who)).items.map(idOf).filter((i) => older.includes(i) || ofEvent.includes(i)).sort();
    await prisma.campaign.update({ where: { id: campaignId }, data: { showOlderMessages: false } });
    await prisma.campaignMembership.updateMany({ where: { campaignId, userId: ids.alice }, data: { joinedAt: at(0) } });
    try {
      expect(await ofThese('alice')).toEqual(older);
      expect(await ofThese('gm')).toEqual(older);
      expect(await ofThese('bob')).toEqual([]);
      expect((await diceOf('bob')).filter((r) => ofEvent.includes(r.id))).toEqual([]);
    } finally {
      await prisma.campaign.update({ where: { id: campaignId }, data: { showOlderMessages: true } });
    }
    expect(await ofThese('bob')).toEqual(older);
  });

  it('is sent the older event they rolled in, with their own rolls', async () => {
    const pc = creature('pc', 'Aldra', { characterId: pcId });
    const { id, rolls } = await addAttack({ actor: pc, target: creature('bob', 'Brannoc'), userId: ids.alice });
    await prisma.campaign.update({ where: { id: campaignId }, data: { showOlderMessages: false } });
    await prisma.campaignMembership.updateMany({ where: { campaignId, userId: ids.alice }, data: { joinedAt: new Date() } });
    try {
      expect((await eventOf('alice', id))?.rolls.map((r) => r.id)).toEqual(rolls);
      expect(await eventOf('bob', id)).toBeUndefined();
    } finally {
      await prisma.campaign.update({ where: { id: campaignId }, data: { showOlderMessages: true } });
    }
  });
});

describe('what is gone since', () => {
  it('leaves an event out once the table shows another map, but for the GM and, with its target masked, who rolled it', async () => {
    const { id, rolls } = await addAttack();
    const mine = await addAttack({ second: 10, actor: creature('pc', 'Aldra'), target: creature('orc', 'Orc'), userId: ids.alice });
    await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: otherMapId } });
    expect(await rollIdsOf('gm', id)).toEqual(rolls);
    for (const who of PLAYERS) {
      expect(await eventOf(who, id)).toBeUndefined();
      expect(await rollIdsOf(who, id)).toEqual([]);
    }
    expect((await eventOf('alice', mine.id))?.event).toMatchObject({ actor: { name: 'Aldra' }, targets: [{ creature: { masked: true, name: 'Unknown creature' } }] });
    expect(await rollIdsOf('alice', mine.id)).toEqual(mine.rolls);
    expect(await eventOf('bob', mine.id)).toBeUndefined();
  });

  it('masks an actor whose token was deleted, and leaves out an event whose only target was', async () => {
    const { id } = await addAttack();
    await placeWith('orc');
    for (const who of PLAYERS) expect((await eventOf(who, id))?.event.actor).toEqual({ masked: true, name: 'Unknown creature' });
    expect((await eventOf('gm', id))?.event.actor).toMatchObject({ name: 'Orc' });
    await placeWith('bob');
    for (const who of PLAYERS) expect(await eventOf(who, id)).toBeUndefined();
    expect(await eventOf('gm', id)).toBeDefined();
  });

  it('answers after the event\'s map was deleted', async () => {
    const { id } = await addAttack();
    await prisma.map.delete({ where: { id: mapId } });
    expect((await eventOf('gm', id))?.event.actor).toMatchObject({ name: 'Orc' });
    for (const who of PLAYERS) expect(await eventOf(who, id)).toBeUndefined();
  });

  it('answers after an actor\'s sheet was deleted', async () => {
    const { id, rolls } = await addAttack({ actor: creature('pc', 'Aldra', { characterId: pcId }), userId: ids.alice, attack: { sheet: { characterId: pcId, name: 'Aldra' } } });
    await prisma.character.delete({ where: { id: pcId } });
    for (const who of MEMBERS) expect(await rollIdsOf(who, id)).toEqual(rolls);
  });

  it('leaves out a stored event it cannot read, with its rolls, and answers the rest', async () => {
    const line = await addMessage(0);
    const broken = await addAttack({ second: 10, data: { kind: 'attack', from: 'another version' } });
    for (const who of MEMBERS) {
      const { items } = await read(who);
      expect(items.map(idOf)).toEqual([line.id]);
      expect(JSON.stringify(items)).not.toContain(broken.rolls[0]);
    }
  });
});

describe('what a member was sent then', () => {
  const UNKNOWN = { masked: true, name: 'Unknown creature' };
  /** Changes the stored event as the game does, without a send. */
  const change = async (id: string, to: (event: CombatEvent) => void) => {
    const event = (await prisma.combatEvent.findUniqueOrThrow({ where: { id } })).data as unknown as CombatEvent;
    to(event);
    await prisma.combatEvent.update({ where: { id }, data: { data: toJson(event) } });
  };
  /** Sends the stored event to the table, `online` being connected; what each of those was sent. */
  const tell = async (id: string, online: Who[] = []) => {
    const got: Partial<Record<Who, CombatEventSent>> = {};
    const sockets = online.map((who) => ({ userId: ids[who], role: who === 'gm' ? 'GM' : who === 'spec' ? 'SPECTATOR' : 'PLAYER', campaignId, emit: (_: string, sent: CombatEventSent) => { got[who] = sent; } }));
    const io = { in: () => ({ fetchSockets: async () => sockets }) } as unknown as Server;
    await sendCombatEvent(io, campaignId, (await prisma.combatEvent.findUniqueOrThrow({ where: { id } })).data as unknown as CombatEvent);
    return got;
  };
  const sentTo = async (who: Who, id: string) => (await eventOf(who, id))?.event as unknown as CombatEventSent | undefined;
  const all = async (id: string, readers: Who[] = PLAYERS) => Object.fromEntries(await Promise.all(readers.map(async (who) => [who, await sentTo(who, id)] as const)));
  const join = (role: 'PLAYER' | 'SPECTATOR' = 'PLAYER') => prisma.campaignMembership.create({ data: { campaignId, userId: ids.outsider, role, characterIds: [] } });
  const leave = (who: Who) => prisma.campaignMembership.deleteMany({ where: { campaignId, userId: ids[who] } });
  const roleOf = (who: Who, role: 'GM' | 'PLAYER') => prisma.campaignMembership.updateMany({ where: { campaignId, userId: ids[who] }, data: { role } });
  const switchTo = (over: { playersSeeTargetNumbers?: boolean; playersSeeDefenses?: boolean; spiritLayerEnabled?: boolean; currentMapId?: string }) => prisma.campaign.update({ where: { id: campaignId }, data: over });

  afterEach(async () => {
    clearState(campaignId);
    // The order is stored 200 ms later, in the background: in a later test that write counted as one of the read's queries.
    await flushCombatStates();
    await switchTo({ playersSeeTargetNumbers: false, playersSeeDefenses: false, spiritLayerEnabled: false });
    await leave('outsider');
    await roleOf('gm', 'GM');
    await roleOf('alice', 'PLAYER');
  });

  it('is the copy a connected member was sent, kept for one who was offline as well', async () => {
    const { id, rolls } = await addAttack();
    const got = await tell(id, ['gm', 'alice']);
    expect(got.alice).toMatchObject({ actor: { name: 'Orc' } });
    expect(got.gm).toMatchObject({ targets: [{ ac: 12 }] });
    // Nothing is left of what it was judged by.
    await place([]);
    const { told } = await prisma.combatEvent.findUniqueOrThrow({ where: { id }, select: { told: true } });
    expect(Object.keys(told as object)).not.toContain(ids.gm);
    for (const who of PLAYERS) {
      expect(await sentTo(who, id)).toEqual(got.alice);
      expect(await rollIdsOf(who, id)).toEqual(rolls);
    }
    expect(await sentTo('gm', id)).toEqual(got.gm);
  });

  it.each<[string, () => Promise<unknown>]>([
    ['the table shows another map', () => switchTo({ currentMapId: otherMapId })],
    ['the map is deleted', () => prisma.map.delete({ where: { id: mapId } })],
    ['its tokens are deleted', () => place([])],
    ['the target is hidden', () => placeWith('bob', { visible: false })],
    ['the attacker is renamed', () => placeWith('orc', { name: 'Vashnar' })],
    ['the attacker\'s name is hidden', () => placeWith('orc', { nameHidden: true })],
  ])('stays, by the names of then, after %s', async (_, since) => {
    const { id, rolls } = await addAttack();
    await tell(id);
    const then = await all(id);
    expect(then.spec).toMatchObject({ actor: { name: 'Orc' }, targets: [{ creature: { name: 'Brannoc' }, outcome: 'hit' }] });
    await since();
    expect(await all(id)).toEqual(then);
    for (const who of MEMBERS) expect(await rollIdsOf(who, id)).toEqual(rolls);
    expect(await sentTo('gm', id)).toMatchObject({ actor: { name: 'Orc' } });
  });

  it('holds a secret event the GM rolled for a player\'s creature, or without a roll, for that player alone', async () => {
    const pc = creature('pc', 'Aldra');
    const rolledByGm = await addAttack({ secret: true, actor: pc });
    const noRoll = await addAttack({ second: 10, secret: true, actor: pc });
    await change(noRoll.id, (e) => { delete e.roll; delete e.damage; });
    for (const { id } of [rolledByGm, noRoll]) {
      await tell(id);
      await placeWith('pc', { controlledBy: ids.bob });
      expect(await sentTo('alice', id)).toMatchObject({ actor: { name: 'Aldra' }, weapon: { name: WEAPON }, secret: true });
      for (const who of ['bob', 'spec'] as const) {
        expect(await sentTo(who, id)).toBeUndefined();
        expect(await rollIdsOf(who, id)).toEqual([]);
      }
      expect(await sentTo('gm', id)).toBeDefined();
      await place(TOKENS());
    }
    // The GM's secret dice stay the GM's, as live.
    expect(await rollIdsOf('alice', rolledByGm.id)).toEqual([]);
    expect(await rollIdsOf('gm', rolledByGm.id)).toEqual(rolledByGm.rolls);
  });

  it('keeps an attack on a hidden target with who made it once their creature is handed on, and from its new player', async () => {
    await placeWith('ghoul', { visible: false });
    const { id, rolls } = await addAttack({ actor: creature('pc', 'Aldra'), target: creature('ghoul', 'Ghoul'), userId: ids.alice });
    await tell(id);
    await place(TOKENS().map((t) => (t.id === 'pc' ? { ...t, controlledBy: ids.bob } : t)));
    expect(await sentTo('alice', id)).toMatchObject({ actor: { name: 'Aldra' }, targets: [{ creature: UNKNOWN, outcome: 'hit' }] });
    expect(await rollIdsOf('alice', id)).toEqual(rolls);
    // The ghoul stands in the open now.
    for (const who of ['bob', 'spec'] as const) {
      expect(await sentTo(who, id)).toBeUndefined();
      expect(await rollIdsOf(who, id)).toEqual([]);
    }
    expect(await sentTo('gm', id)).toMatchObject({ targets: [{ creature: { name: 'Ghoul' } }] });
  });

  it('leaves the total and the picked ability of a save with the player who was sent them, gives a new one neither, and no player the DC', async () => {
    const ghoulOf = (sent?: CombatEventSent) => sent!.targets.find((t) => 'tokenId' in t.creature && t.creature.tokenId === 'ghoul')!;
    await placeWith('ghoul', { controlledBy: ids.alice });
    const { id, rolls } = await addSave(0, { bob: {}, ghoul: {} });
    // Without a roll nothing but the copy says whose it was: the GM decided it, by the ability its player picked.
    const noRoll = await addSave(10, { ghoul: {} });
    await change(noRoll.id, (e) => { delete e.targets[0].roll; e.targets[0].ability = 'wis'; e.against = { kind: 'dc', dc: 13, ability: 'dex', abilities: ['dex', 'wis'] }; });
    await tell(id);
    await tell(noRoll.id);
    await placeWith('ghoul', { controlledBy: ids.bob });
    // Bob rolled his own save in the first event; the ghoul's is not his for that.
    expect(ghoulOf(await sentTo('alice', id))).toMatchObject({ roll: { total: 15 } });
    expect((await sentTo('alice', id))!.against).not.toHaveProperty('dc');
    expect(await rollIdsOf('alice', id)).toContain(rolls[2]);
    expect(await sentTo('alice', noRoll.id)).toMatchObject({ targets: [{ ability: 'wis' }] });
    expect((await sentTo('alice', noRoll.id))!.against).not.toHaveProperty('dc');
    for (const who of ['bob', 'spec'] as const) {
      expect(ghoulOf(await sentTo(who, id))).toEqual({ creature: expect.objectContaining({ name: 'Ghoul' }), outcome: 'fail' });
      expect(await rollIdsOf(who, id)).not.toContain(rolls[2]);
      const sent = (await sentTo(who, noRoll.id))!;
      expect(sent.against).not.toHaveProperty('dc');
      expect(sent.targets[0]).not.toHaveProperty('ability');
    }
    expect(await rollIdsOf('gm', id)).toEqual(rolls);
    expect(await sentTo('gm', noRoll.id)).toMatchObject({ against: { dc: 13 }, targets: [{ ability: 'wis' }] });
  });

  it('tells neither the player of a character nor its new one the DC of a save before', async () => {
    const { id } = await addSave(0, { pc: {} });
    await change(id, (e) => { delete e.targets[0].roll; e.targets[0].ability = 'wis'; });
    await tell(id);
    await prisma.character.update({ where: { id: pcId }, data: { userId: ids.bob } });
    await placeWith('pc', { controlledBy: ids.bob });
    expect((await sentTo('gm', id))!.against).toMatchObject({ dc: 13 });
    for (const who of ['alice', 'bob', 'spec'] as const) expect((await sentTo(who, id))!.against).not.toHaveProperty('dc');
  });

  it('never tells what was kept: a target or a map shown to the table since', async () => {
    await placeWith('ghoul', { visible: false });
    const { id } = await addAttack({ target: creature('ghoul', 'Ghoul') });
    await tell(id);
    await place(TOKENS());
    await switchTo({ currentMapId: otherMapId });
    const elsewhere = await addAttack({ second: 10 });
    await tell(elsewhere.id);
    await switchTo({ currentMapId: mapId });
    for (const event of [id, elsewhere.id]) {
      for (const who of PLAYERS) {
        expect(await sentTo(who, event)).toBeUndefined();
        expect(await rollIdsOf(who, event)).toEqual([]);
      }
      expect(await rollIdsOf('gm', event)).toHaveLength(2);
    }
  });

  it('stands as last sent for each reader: hidden before the damage, it goes on for the attacker\'s player', async () => {
    await placeWith('orc', { controlledBy: ids.bob });
    const { id, rolls } = await addAttack({ stage: 'rolled' });
    let damage: CombatEvent['damage'];
    await change(id, (e) => { damage = e.damage; delete e.damage; e.awaitsDamage = true; });
    await tell(id);
    await place(TOKENS().map((t) => (t.id === 'orc' ? { ...t, controlledBy: ids.bob } : t.id === 'bob' ? { ...t, visible: false } : t)));
    await change(id, (e) => { delete e.awaitsDamage; e.damage = damage; e.stage = 'applied'; e.targets[0].damage = { applied: true, amount: 5, defenses: [] }; });
    await tell(id);
    expect(await sentTo('bob', id)).toMatchObject({ stage: 'applied', damage: { total: 5 }, targets: [{ creature: UNKNOWN }] });
    expect(await rollIdsOf('bob', id)).toEqual(rolls);
    await place(TOKENS());
    for (const who of ['alice', 'spec'] as const) {
      const sent = (await sentTo(who, id))!;
      expect(sent).toMatchObject({ stage: 'rolled', targets: [{ creature: { name: 'Brannoc' }, outcome: 'hit' }] });
      // It waits no more, so it does not say so.
      expect(sent).not.toHaveProperty('awaitsDamage');
      expect(sent).not.toHaveProperty('damage');
      expect(await rollIdsOf(who, id)).toEqual([rolls[0]]);
    }
    expect(await sentTo('gm', id)).toMatchObject({ stage: 'applied' });
  });

  it('does not ask a player for damage or a save that is over', async () => {
    const attack = await addAttack({ stage: 'rolled', actor: creature('pc', 'Aldra'), target: creature('ghoul', 'Ghoul'), userId: ids.alice });
    await change(attack.id, (e) => { delete e.damage; e.awaitsDamage = true; });
    const save = await addSave(10, { pc: {}, bob: {} });
    await change(save.id, (e) => { e.stage = 'rolled'; for (const t of e.targets) { delete t.roll; delete t.outcome; t.pending = true; } });
    for (const { id } of [attack, save]) await tell(id);
    expect(await sentTo('alice', attack.id)).toMatchObject({ awaitsDamage: true, damageQuestion: {} });
    expect((await sentTo('alice', save.id))!.targets).toMatchObject([{ pending: true }, { pending: true }]);
    await change(attack.id, (e) => { delete e.awaitsDamage; });
    await change(save.id, (e) => { for (const t of e.targets) delete t.pending; });
    const over = (await sentTo('alice', attack.id))!;
    expect(over).not.toHaveProperty('awaitsDamage');
    expect(over).not.toHaveProperty('damageQuestion');
    for (const t of (await sentTo('alice', save.id))!.targets) expect(t).not.toHaveProperty('pending');
  });

  it('is one copy for a player with both the attacker and the target', async () => {
    await placeWith('bob', { controlledBy: ids.alice });
    const { id, rolls } = await addAttack({ secret: true, actor: creature('pc', 'Aldra'), userId: ids.alice });
    await tell(id);
    await place([]);
    expect(await sentTo('alice', id)).toMatchObject({ actor: { name: 'Aldra' }, targets: [{ creature: { name: 'Brannoc' } }] });
    expect(await rollIdsOf('alice', id)).toEqual(rolls);
    for (const who of ['bob', 'spec'] as const) expect(await sentTo(who, id)).toBeUndefined();
  });

  it('keeps the damage as told where a hidden loss or the defenses are shown later', async () => {
    const { id } = await addAttack({ stage: 'applied', target: creature('pc', 'Aldra', { characterId: pcId }) });
    await change(id, (e) => { Object.assign(e.targets[0], { damage: { applied: true, amount: 2, told: 5, defenses: ['resistance'], secret: true }, automatic: [{ result: 'critical', reason: 'Paralyzed', hidden: true }] }); });
    await tell(id);
    const then = await all(id);
    expect(then.alice).toMatchObject({ targets: [{ damage: { amount: 5 } }] });
    expect(JSON.stringify(then)).not.toMatch(/resistance|Paralyzed/);
    await switchTo({ playersSeeDefenses: true, playersSeeTargetNumbers: true });
    await change(id, (e) => { const { damage, automatic } = e.targets[0]; delete damage!.told; delete damage!.secret; delete automatic![0].hidden; });
    expect(await all(id)).toEqual(then);
    expect(await sentTo('gm', id)).toMatchObject({ targets: [{ ac: 12, damage: { amount: 2 } }] });
  });

  it('gives who joins later what every member was sent, and no more', async () => {
    const open = await addAttack();
    const secret = await addAttack({ second: 10, secret: true, actor: creature('pc', 'Aldra'), userId: ids.alice });
    await placeWith('ghoul', { controlledBy: ids.alice, visible: false });
    const save = await addSave(20, { bob: {}, ghoul: {} });
    for (const { id } of [open, secret, save]) await tell(id);
    await place(TOKENS().map((t) => (t.id === 'orc' || t.id === 'ghoul' ? { ...t, controlledBy: ids.outsider } : t)));
    for (const role of ['PLAYER', 'SPECTATOR'] as const) {
      await join(role);
      expect(await sentTo('outsider', open.id)).toEqual(await sentTo('spec', open.id));
      expect(await rollIdsOf('outsider', open.id)).toEqual(open.rolls);
      expect(await sentTo('outsider', secret.id)).toBeUndefined();
      const sent = (await sentTo('outsider', save.id))!;
      expect(sent.targets.map((t) => t.creature.name)).toEqual(['Brannoc']);
      expect(sent.against).not.toHaveProperty('dc');
      expect(await rollIdsOf('outsider', save.id)).not.toContain(save.rolls[2]);
      await leave('outsider');
    }
  });

  it('judges who joins later by the plane the table was on', async () => {
    // Every player saw the spirit plane then, and nothing of what the orc did beside it.
    await switchTo({ spiritLayerEnabled: true });
    const { id } = await addAttack({ target: creature('ghoul', 'Ghoul') });
    await tell(id);
    await switchTo({ spiritLayerEnabled: false });
    await join();
    for (const who of ['spec', 'outsider'] as const) expect({ who, sent: await sentTo(who, id) }).toEqual({ who, sent: undefined });
  });

  it('is nothing for a player whose own token was on the spirit plane, though the table was sent it', async () => {
    await placeWith('bob', { layer: 'spirit' });
    const { id } = await addAttack({ target: creature('ghoul', 'Ghoul') });
    await tell(id);
    await place(TOKENS());
    expect(await sentTo('bob', id)).toBeUndefined();
    expect(await sentTo('alice', id)).toBeDefined();
  });

  it('holds for a player who left and came back, a player made GM, and a GM made player', async () => {
    const { id } = await addAttack();
    const secret = await addAttack({ second: 10, secret: true });
    const own = await addRoll(20, { secret: true });
    const pcSecret = await addAttack({ second: 30, secret: true, actor: creature('pc', 'Aldra'), userId: ids.alice });
    for (const event of [id, secret.id, pcSecret.id]) await tell(event);
    const then = await sentTo('alice', pcSecret.id);
    expect(then).toBeDefined();
    await leave('alice');
    await prisma.campaignMembership.create({ data: { campaignId, userId: ids.alice, role: 'PLAYER', characterIds: [] } });
    expect(await sentTo('alice', pcSecret.id)).toEqual(then);
    expect(await sentTo('alice', secret.id)).toBeUndefined();

    await roleOf('alice', 'GM');
    expect(await sentTo('alice', secret.id)).toMatchObject({ targets: [{ ac: 12 }] });
    await roleOf('alice', 'PLAYER');
    expect(await sentTo('alice', secret.id)).toBeUndefined();

    await roleOf('gm', 'PLAYER');
    expect(await sentTo('gm', id)).toEqual(await sentTo('spec', id));
    for (const event of [secret.id, pcSecret.id]) expect(await sentTo('gm', event)).toBeUndefined();
    // Their own secret roll outside an event stays theirs.
    expect((await read('gm')).items.map(idOf)).toContain(own.id);
    expect((await read('alice')).items.map(idOf)).not.toContain(own.id);
  });

  it('is no change to the event: one cleared from the history stays cleared', async () => {
    const { id } = await addAttack({ updatedAt: at(3) });
    await prisma.campaign.update({ where: { id: campaignId }, data: { rollHistoryClearedAt: at(100) } });
    await tell(id);
    for (const who of MEMBERS) expect(await sentTo(who, id)).toBeUndefined();
  });

  it('is what a reload sends of an applied event, while an open one is judged as the reader stands now', async () => {
    const ghoul = creature('ghoul', 'Ghoul');
    const second = (Date.now() - BASE) / 1000;
    const applied = await addAttack({ second, stage: 'applied', target: ghoul, turn: ghoul });
    const open = await addSave(second, { ghoul: {} });
    await change(open.id, (e) => { e.stage = 'rolled'; delete e.targets[0].roll; delete e.targets[0].outcome; e.targets[0].pending = true; });
    for (const { id } of [applied, open]) await tell(id);
    setState(campaignId, { active: true, round: 1, currentTokenId: 'orc', turnId: 't1', combatants: [] });
    await switchTo({ playersSeeTargetNumbers: true });
    await placeWith('ghoul', { controlledBy: ids.alice });
    const sent = new Map((await openCombatEvents(campaignId, 'PLAYER', ids.alice)).map((e) => [e.id, e]));
    expect(sent.get(applied.id)!.targets[0]).not.toHaveProperty('ac');
    // The creature's new player can answer.
    expect(sent.get(open.id)).toMatchObject({ against: { dc: 13 }, targets: [{ pending: true }] });
    expect((await openCombatEvents(campaignId, 'GM', ids.gm)).find((e) => e.id === applied.id)!.targets[0]).toMatchObject({ ac: 12 });
  });

  it('costs the reading no query per event', async () => {
    const queries = async () => { const before = mockQueries; await read('bob'); return mockQueries - before; };
    await tell((await addAttack()).id);
    const one = await queries();
    for (let i = 1; i < 20; i += 1) await tell((await addAttack({ second: i * 10 })).id);
    expect(await queries()).toBe(one);
  });
});

describe('after the GM cleared the history', () => {
  it('leaves out rolls and events from before, and keeps the messages', async () => {
    const line = await addMessage(0);
    await addRoll(1);
    await addAttack({ second: 2, updatedAt: at(3) });
    await prisma.campaign.update({ where: { id: campaignId }, data: { rollHistoryClearedAt: at(100) } });
    const after = await addAttack({ second: 200 });
    for (const who of MEMBERS) expect((await read(who)).items.map(idOf)).toEqual([after.id, line.id]);
  });

  it('keeps an event from before that changed after it, without its rolls from before', async () => {
    const { id, rolls } = await addAttack({ second: 0, updatedAt: at(200) });
    await prisma.diceRoll.update({ where: { id: rolls[1] }, data: { rolledAt: at(200) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { rollHistoryClearedAt: at(100) } });
    for (const who of MEMBERS) expect((await eventOf(who, id))?.rolls.map((r) => r.id)).toEqual([rolls[1]]);
  });
});

it('asks the database as often for thirty events as for one, and once more for two hundred kept from the reader', async () => {
  const cost = async (who: Who) => {
    const before = mockQueries;
    const { items } = await read(who);
    return { items: items.length, queries: mockQueries - before };
  };
  await addAttack();
  const one = { gm: await cost('gm'), bob: await cost('bob') };
  expect(one.bob.queries).toBeGreaterThan(0);
  for (let i = 1; i < 30; i += 1) await addAttack({ second: i * 10 });
  expect({ gm: await cost('gm'), bob: await cost('bob') }).toEqual({ gm: { items: 30, queries: one.gm.queries }, bob: { items: 30, queries: one.bob.queries } });
  await addWithheld(1000, 200);
  const past = await cost('bob');
  expect(past.items).toBe(30);
  expect(past.queries).toBeGreaterThan(one.bob.queries);
  expect(past.queries).toBeLessThanOrEqual(2 * one.bob.queries);
});
