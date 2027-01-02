// Added for Mistwarden on 2026-12-25.
/**
 * Initiative rolled for a group (services/initiative.ts rollInitiativeGroup): one roll for identical creatures (SRD 5.1,
 * Initiative), where they stand in the order, what the dice log says of them, and that a creature's conditions count, in
 * the single roll too. The dice are fixed.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

/** The d20s to come, or null for real dice: given to the roller itself, since others in the process draw random numbers too. */
let mockD20s: number[] | null = null;
jest.mock('../../utils/dice-parser', () => {
  const actual = jest.requireActual<typeof import('../../utils/dice-parser')>('../../utils/dice-parser');
  return { ...actual, rollDice: (expression: string, ...rest: [(() => number)?, Parameters<typeof actual.rollDice>[2]?]) => (mockD20s ? actual.rollDice(expression, () => ((mockD20s?.shift() ?? 1) - 0.5) / 20, rest[1]) : actual.rollDice(expression, ...rest)) };
});

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { readTokens, toJson } from '../../utils/prisma-json';
import { withMapsLocked, writersWaitingFor } from '../../utils/mapTokens';
import { clearState, getState, getVersion, setState as putState, type CombatState } from '../initiativeState';
import { forgetSentOrders } from '../../services/initiative';

/** A fight put in place without a send: what each was sent before says nothing of it. */
const setState: typeof putState = (...of) => { forgetSentOrders(); putState(...of); };

jest.setTimeout(30000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string;
let playerId: string;
let campaignId: string;
let mapId: string;
let charId: string;
let goblin: string;
let ogre: string;
let gm: ClientSocket;
let player: ClientSocket;
const toGm: Array<[string, unknown]> = [];
const toPlayer: Array<[string, unknown]> = [];

type Row = { characterName: string; realName?: string | null; expression: string; result: number; secret: boolean };
type Answer = { ok: boolean; error?: string; rolls?: Array<{ tokenIds: string[]; value: number }> };
const call = (socket: ClientSocket, event: string, payload: unknown) => new Promise<Answer>((resolve) => { socket.emit(event, payload, resolve); });
const heard = <T>(list: Array<[string, unknown]>, event: string) => list.filter(([e]) => e === event).map(([, p]) => p as T);
async function settle(): Promise<void> {
  const label = randomUUID();
  await call(gm, 'dice.roll', { expression: '1d1', label });
  const has = (list: Array<[string, unknown]>) => heard<{ label?: string }>(list, 'dice.rolled').some((r) => r.label === label);
  for (let i = 0; i < 200 && !(has(toGm) && has(toPlayer)); i++) await new Promise((r) => setTimeout(r, 25));
  expect([has(toGm), has(toPlayer)]).toEqual([true, true]);
}
const rowsTo = (list: Array<[string, unknown]>) => heard<Row & { kind?: string }>(list, 'dice.rolled').filter((r) => r.kind === 'initiative');
const order = () => getState(campaignId).combatants.map((c) => `${c.tokenId} ${c.initiative}`);

const token = (id: string, extra: Record<string, unknown> = {}) => ({
  id, name: id, imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', type: 'npc',
  visible: true, controlledBy: null, rotation: 0, conditions: [], metadata: {}, ...extra,
});
const creature = (template: () => string, dex: number) => (id: string, extra: Record<string, unknown> = {}) => token(id, { creatureTemplateId: template(), statBlock: { abilities: { dex } }, ...extra });
const gob = creature(() => goblin, 14);
const big = creature(() => ogre, 8);
const entry = (tokenId: string, initiative: number | null = null) => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative, hp: null, type: 'npc' as const, disposition: null, characterId: null });
/** The tokens on the map, those named in the order first, and what was heard forgotten. */
async function scene(tokens: object[], inOrder: Array<[string, number | null]> = [], state: Partial<CombatState> = {}): Promise<void> {
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens) } });
  clearState(campaignId);
  setState(campaignId, { active: false, round: 0, currentTokenId: null, combatants: inOrder.map(([id, n]) => entry(id, n)), ...state });
  await settle();
  toGm.length = 0;
  toPlayer.length = 0;
}
/** Run with these d20s, one after another; any later die is a 1. */
async function withDice<T>(d20s: number[], run: () => Promise<T>): Promise<T> {
  mockD20s = [...d20s];
  try {
    return await run();
  } finally {
    mockD20s = null;
  }
}
const rollGroup = (tokenIds: string[], d20s: number[]) => withDice(d20s, () => call(gm, 'initiative.rollGroup', { mapId, tokenIds }));

beforeAll(async () => {
  const users = await Promise.all(['gm', 'p'].map((name) =>
    prisma.user.create({ data: { email: `initgroup-${name}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `Group ${name}` } })));
  [gmId, playerId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Group ${runId}`, ownerId: gmId, gameSystem: 'FIFTH_EDITION', vibeSettings: {} } })).id;
  charId = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Maren', gameSystem: 'FIFTH_EDITION', data: toJson({ characterName: 'Maren', stats: { dexterity: { score: 14, modifier: 2 } } }) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: playerId, campaignId, role: 'PLAYER', characterIds: [charId] },
  ] });
  [goblin, ogre] = await Promise.all(['Goblin', 'Ogre'].map(async (name) =>
    (await prisma.creatureTemplate.create({ data: { name, campaignId, gameSystem: 'FIFTH_EDITION', source: 'custom', statBlock: {}, size: { width: 1, height: 1 } } })).id));
  mapId = (await prisma.map.create({ data: {
    fogEnabled: false,
    campaignId, name: 'Ford', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 10, gridSize: 50, annotations: [], tokens: [],
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
  gm.onAny((event: string, payload: unknown) => toGm.push([event, payload]));
  player.onAny((event: string, payload: unknown) => toPlayer.push([event, payload]));
});

beforeEach(async () => {
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { automation: {}, rules: {} } });
});

afterAll(async () => {
  for (const s of [gm, player]) s?.disconnect();
  await server?.close();
  clearState(campaignId);
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.creatureTemplate.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId] } } });
});

describe('Lucky on an initiative roll', () => {
  const maren = (extra: object = {}) => token('maren', { characterId: charId, controlledBy: playerId, type: 'player', ...extra });
  /** As the sheet keeps the trait: its rule filled in from the SRD mapping. */
  const LUCKY = { name: 'Lucky', reroll: { type: 'reroll', on: ['attack', 'check', 'save'], atMost: 1 } };
  const features = (list: object[]) => prisma.character.update({ where: { id: charId }, data: { data: toJson({ characterName: 'Maren', stats: { dexterity: { score: 14, modifier: 2 } }, featuresAndTraits: list }) } });
  afterEach(() => prisma.character.update({ where: { id: charId }, data: { npc: null } }).then(() => features([])));
  type Told = Row & { purpose: string; breakdown: { rolls: Array<{ rerolls?: Array<{ reason: string; from: number; to: number }> }> } };
  const told = (list: Array<[string, unknown]>) => heard<Told & { kind?: string }>(list, 'dice.rolled').filter((r) => r.kind === 'initiative').map((r) => [r.result, r.purpose, r.breakdown.rolls[0].rerolls?.map((x) => x.reason)]);

  it.each(['initiative.roll', 'initiative.rollGroup'])('rolls a 1 again once by %s, named in the log as on a check', async (event) => {
    await features([LUCKY]);
    await scene([maren()], [['maren', null]]);
    await withDice([1, 14], async () => {
      // The single roll answers with the order alone.
      if (event === 'initiative.roll') gm.emit(event, { mapId, tokenId: 'maren' });
      else await call(gm, event, { mapId, tokenIds: ['maren'] });
      for (let i = 0; i < 100 && rowsTo(toGm).length === 0; i++) await new Promise((r) => setTimeout(r, 25));
    });
    await settle();
    for (const list of [toGm, toPlayer]) expect(told(list)).toEqual([[16, 'maren Initiative (Lucky: 1 → 14)', ['Lucky']]]);
  });

  it('lets a 1 stand without the trait, a 2 with it, and the second 1', async () => {
    const roll = async (list: object[], d20s: number[]) => {
      await features(list);
      await scene([maren()]);
      return (await rollGroup(['maren'], d20s)).rolls![0].value;
    };
    expect(await roll([], [1, 14])).toBe(3);
    expect(await roll([LUCKY], [2, 14])).toBe(4);
    expect(await roll([LUCKY], [1, 1, 14])).toBe(3);
  });

  it('does not name the trait where the token may not be named or not everybody reads the sheet', async () => {
    await features([LUCKY]);
    for (const npc of [false, true]) {
      await prisma.character.update({ where: { id: charId }, data: { npc: npc || null } });
      await scene([maren(npc ? {} : { nameHidden: true })]);
      await rollGroup(['maren'], [1, 14]);
      await settle();
      expect(told(toGm)).toEqual([[16, expect.stringMatching(/Initiative \(Reroll: 1 → 14\)$/), ['Reroll']]]);
      expect(JSON.stringify([toPlayer, toGm])).not.toContain('Lucky');
    }
  });
});

describe('the rolls', () => {
  it('are one for identical creatures and one for each other: the example', async () => {
    await scene([gob('g1'), gob('g2'), gob('g3', { conditions: ['Poisoned'] }), gob('g4'), big('o'), token('maren', { characterId: charId, controlledBy: playerId, type: 'player' })]);
    const version = getVersion(campaignId);
    const answer = await rollGroup(['g1', 'g2', 'g3', 'g4', 'o', 'maren', 'g1'], [12, 15, 7, 8, 14]);
    expect(answer).toEqual({ ok: true, rolls: [
      { tokenIds: ['g1', 'g2', 'g4'], value: 14 }, { tokenIds: ['g3'], value: 9 }, { tokenIds: ['o'], value: 7 }, { tokenIds: ['maren'], value: 16 },
    ] });
    await settle();
    expect(order()).toEqual(['maren 16', 'g1 14', 'g2 14', 'g4 14', 'g3 9', 'o 7']);
    expect(getVersion(campaignId)).toBe(version + 1);
    // One order, one row a roll, in the order asked for; no count for a player.
    expect(heard(toPlayer, 'initiative.state')).toHaveLength(1);
    expect(rowsTo(toPlayer).map((r) => [r.characterName, r.expression, r.result, r.secret])).toEqual([['g1', '1d20+2', 14, false], ['g3', '2d20kl1+2', 9, false], ['o', '1d20-1', 7, false], ['maren', '1d20+2', 16, false]]);
    expect(JSON.stringify(toPlayer)).not.toMatch(/realName|Goblin| x3/);
    expect(rowsTo(toGm).map((r) => r.realName)).toEqual(['Goblin x3', null, null, null]);
    expect((await prisma.diceRoll.findMany({ where: { campaignId, kind: 'initiative' }, orderBy: { rolledAt: 'asc' } })).map((r) => r.realName)).toEqual(['Goblin x3', null, null, null]);
    const stored = readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens);
    expect(stored.map((t) => t.initiative)).toEqual([14, 14, 9, 14, 7, 16]);
  });

  it('are refused for more than 100 tokens, for none, for an unknown field, and where no token is left', async () => {
    await scene([gob('g1')]);
    const many = (n: number) => Array.from({ length: n }, (_, i) => `t${i}`);
    expect(await rollGroup(many(101), [])).toEqual({ ok: false, error: 'A group roll takes 100 tokens at most' });
    expect(await rollGroup([], [])).toEqual({ ok: false, error: 'Choose at least one token' });
    expect((await call(gm, 'initiative.rollGroup', { mapId, tokenIds: ['g1'], expression: '1d20+9' })).ok).toBe(false);
    expect(await rollGroup(many(2), [])).toEqual({ ok: false, error: 'Token not found' });
    expect(await call(gm, 'initiative.rollGroup', { mapId: randomUUID(), tokenIds: ['g1'] })).toEqual({ ok: false, error: 'Map not found' });
    expect(await rollGroup(['gone', 'g1'], [10])).toEqual({ ok: true, rolls: [{ tokenIds: ['g1'], value: 12 }] });
  });

  it('leave a value that is there alone with `unsetOnly`', async () => {
    await scene([gob('g1'), big('o')], [['g1', 17], ['o', null]]);
    const roll = (tokenIds: string[]) => withDice([10], () => call(gm, 'initiative.rollGroup', { mapId, tokenIds, unsetOnly: true }));
    expect(await roll(['g1'])).toEqual({ ok: true, rolls: [] });
    expect((await roll(['g1', 'o'])).rolls?.map((r) => r.tokenIds)).toEqual([['o']]);
    expect(getState(campaignId)!.combatants.find((c) => c.tokenId === 'g1')?.initiative).toBe(17);
  });

  it('leave out a creature removed from the order meanwhile, and one whose token is gone', async () => {
    await scene([gob('g1'), gob('g2'), gob('g3')], [['g1', null], ['g2', null], ['g3', null]]);
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    let locked!: () => void;
    const has = new Promise<void>((resolve) => { locked = resolve; });
    const lock = withMapsLocked([mapId], async (tx) => {
      locked();
      await held;
      const map = await tx.map.findUniqueOrThrow({ where: { id: mapId } });
      await tx.map.update({ where: { id: mapId }, data: { tokens: toJson(readTokens(map.tokens).filter((t) => t.id !== 'g3').map((t) => (t.id === 'g1' ? { ...t, visible: false } : t))) } });
    });
    await has;
    const rolling = rollGroup(['g1', 'g2', 'g3'], [12]);
    for (let i = 0; i < 200 && writersWaitingFor(mapId) === 0; i++) await new Promise((r) => setTimeout(r, 25));
    expect(writersWaitingFor(mapId)).toBeGreaterThan(0);
    const state = getState(campaignId);
    setState(campaignId, { ...state, combatants: state.combatants.filter((c) => c.tokenId === 'g1') });
    release();
    await lock;
    expect(await rolling).toEqual({ ok: true, rolls: [{ tokenIds: ['g1', 'g2'], value: 14 }] });
    expect(order()).toEqual(['g1 14']);
    // Hidden meanwhile too: the row takes the name of the other one.
    await settle();
    expect(rowsTo(toPlayer).map((r) => r.characterName)).toEqual(['g2']);
  });
});

describe('the place in the order', () => {
  it('is beside each other, where the first one every player is sent stands among the ties', async () => {
    await scene([gob('h', { visible: false }), token('s'), gob('g1'), token('t'), gob('g2')], [['h', 1], ['s', 14], ['g1', 1], ['t', 14], ['g2', 1]]);
    await rollGroup(['h', 'g1', 'g2'], [12]);
    expect(order()).toEqual(['s 14', 'h 14', 'g1 14', 'g2 14', 't 14']);
    // What the player sees is the same without the hidden one.
    await settle();
    const seen = () => heard<CombatState>(toPlayer, 'initiative.state').at(-1)!.combatants.map((c) => c.tokenId);
    expect(seen()).toEqual(['s', 'g1', 'g2', 't']);
    await scene([token('s'), gob('g1'), token('t'), gob('g2')], [['s', 14], ['g1', 1], ['t', 14], ['g2', 1]]);
    await rollGroup(['g1', 'g2'], [12]);
    await settle();
    expect(seen()).toEqual(['s', 'g1', 'g2', 't']);
  });

  it('is the first member\'s where no player is sent any', async () => {
    await scene([gob('h1', { visible: false }), token('s'), gob('h2', { visible: false })], [['h1', 1], ['s', 14], ['h2', 1]]);
    await rollGroup(['h2', 'h1'], [12]);
    expect(order()).toEqual(['h1 14', 'h2 14', 's 14']);
  });
});

describe('the log', () => {
  it('names the first member that may be named, puts a row without one last and secret, and tells no player of it', async () => {
    await scene([big('o', { visible: false }), big('o2', { obscured: true }), gob('g1', { nameHidden: true }), token('s'), gob('g2'), big('o3', { visible: false }), gob('g3')]);
    // The ogres and a goblin nobody may name come first in the request.
    expect((await rollGroup(['o', 'o2', 'g1', 's', 'g2', 'o3', 'g3'], [5, 6, 7, 8, 9])).rolls?.map((r) => r.tokenIds)).toEqual([['o', 'o3'], ['o2'], ['g1'], ['s'], ['g2', 'g3']]);
    await settle();
    // Those nobody may name rolled alone, though of the same kind.
    expect(rowsTo(toPlayer).map((r) => [r.characterName, r.result])).toEqual([['s', 8], ['g2', 11]]);
    expect(rowsTo(toGm).map((r) => [r.characterName, r.realName, r.secret])).toEqual([['s', null, false], ['g2', 'Goblin x2', false], ['o', 'Ogre x2', true], ['o2', 'o2', true], ['g1', 'g1', true]]);
    // The order comes before the secret rows, whose number would delay it.
    const events = toGm.filter(([e, p]) => e === 'initiative.state' || (p as { kind?: string }).kind === 'initiative').map(([e, p]) => (e === 'initiative.state' ? 'order' : (p as Row).secret ? 'secret' : 'public'));
    expect(events).toEqual(['public', 'public', 'order', 'secret', 'secret', 'secret']);
  });
});

describe('a condition of a creature', () => {
  const single = async (tokenId: string) => {
    gm.emit('initiative.roll', { tokenId, mapId });
    await new Promise<void>((resolve) => { gm.once('initiative.state', () => resolve()); });
  };

  it('makes the roll of an obscured one secret, for a creature and a character, as players are sent none of its conditions', async () => {
    const veiled = { obscured: true, conditions: ['Poisoned'] };
    await scene([gob('g', veiled), token('maren', { ...veiled, characterId: charId, type: 'player' }), gob('plain', { obscured: true })]);
    for (const id of ['g', 'maren', 'plain']) await single(id);
    await settle();
    expect(rowsTo(toGm).map((r) => [r.expression, r.secret])).toEqual([['2d20kl1+2', true], ['2d20kl1+2', true], ['1d20+2', false]]);
    expect(rowsTo(toPlayer).map((r) => r.expression)).toEqual(['1d20+2']);
  });

  it('keeps one that has it openly apart from one only the DM knows has it', async () => {
    const secretly = { conditions: ['Poisoned'], hiddenConditions: ['Poisoned'] };
    await scene([gob('open', { conditions: ['Poisoned'] }), gob('sly', secretly), gob('open2', { conditions: ['Poisoned'] }), gob('sly2', secretly)]);
    expect((await rollGroup(['open', 'sly', 'open2', 'sly2'], [9, 8, 5, 4])).rolls).toEqual([{ tokenIds: ['open', 'open2'], value: 10 }, { tokenIds: ['sly', 'sly2'], value: 6 }]);
    await settle();
    expect(rowsTo(toPlayer).map((r) => [r.characterName, r.result])).toEqual([['open', 10]]);
    expect(rowsTo(toGm).map((r) => [r.realName, r.expression, r.secret])).toEqual([['Goblin x2', '2d20kl1+2', false], ['Goblin x2', '2d20kl1+2', true]]);
  });

  it('counts in the single roll too, and not where conditions on rolls are off', async () => {
    await scene([gob('g', { conditions: ['Poisoned'] })]);
    const single = () => withDice([15, 7], async () => {
      gm.emit('initiative.roll', { tokenId: 'g', mapId });
      await new Promise<void>((resolve) => { gm.once('initiative.state', () => resolve()); });
    });
    await single();
    expect(rowsTo(toGm).at(-1)).toMatchObject({ expression: '2d20kl1+2', result: 9 });
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { conditionsOnRolls: 'manual' } } });
    await single();
    expect(rowsTo(toGm).at(-1)).toMatchObject({ expression: '1d20+2', result: 17 });
  });

  it('that only the DM sees makes the roll secret, and is left out of a player\'s own', async () => {
    const poisoned = { conditions: ['Poisoned'], hiddenConditions: ['Poisoned'] };
    await scene([gob('g1', poisoned), gob('g2'), gob('pet', { ...poisoned, controlledBy: playerId })], [['pet', null]]);
    gm.emit('initiative.roll', { tokenId: 'g1', mapId });
    await new Promise<void>((resolve) => { gm.once('initiative.state', () => resolve()); });
    await rollGroup(['g1', 'g2'], [15, 7, 12]);
    await settle();
    expect(rowsTo(toGm).map((r) => [r.characterName, r.expression, r.secret])).toEqual([['g1', '2d20kl1+2', true], ['g2', '1d20+2', false], ['g1', '2d20kl1+2', true]]);
    expect(rowsTo(toPlayer).map((r) => r.characterName)).toEqual(['g2']);
    player.emit('initiative.roll', { tokenId: 'pet', mapId });
    await new Promise<void>((resolve) => { player.once('initiative.state', () => resolve()); });
    expect(rowsTo(toPlayer).at(-1)).toMatchObject({ characterName: 'pet', expression: '1d20+2' });
  });
});

it('keeps a turn held at count 20 held, and the lairs, and sends a player nothing but the order and the row', async () => {
  const held = { active: true, round: 1, currentTokenId: 's', turnId: 'turn', lairs: { g1: {} }, lairStop: { turnId: 'stop', round: 1 }, lairRound: 1 };
  await scene([token('s'), gob('g1'), gob('g2')], [['s', 22], ['g1', 5]], held);
  await rollGroup(['g1', 'g2'], [12]);
  await settle();
  const { combatants, ...rest } = getState(campaignId);
  expect(rest).toEqual(held);
  expect(combatants.map((c) => c.tokenId)).toEqual(['s', 'g1', 'g2']);
  expect(toPlayer.map(([e]) => e).filter((e, i) => e !== 'dice.rolled' || i === 0)).toEqual(['dice.rolled', 'initiative.state']);
  expect(JSON.stringify(heard(toPlayer, 'initiative.state'))).not.toMatch(/lair|stop/i);
});
