// Added for Mistwarden on 2027-01-02.
/**
 * Siege weapons (services/siege.ts) and hits on doors and wall pieces (services/structures.ts) over real sockets: the steps
 * and who takes them, their action, the shot at a creature, an area and a wall, real dice, the automation levels, taking a
 * step back, cover in a tower, and the state through the token routes, a copied map and a saved token.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */
import { randomUUID } from 'crypto';
import { isDeepStrictEqual } from 'util';
import type { Socket as ClientSocket } from 'socket.io-client';
import request from 'supertest';
import { prisma } from '../../config/database';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { readTokens, toJson } from '../../utils/prisma-json';
import { siegeTokenBody, SIEGE_WEAPONS, type SiegeShot, type TokenSiege } from '../../utils/rules/siegeWeapons';
import { effectSchema } from '../../validators/effects';
import { ImportTokenSchema } from '../../validators/campaignImport';
import { WallSegmentSchema } from '../../validators/walls';
import * as structures from '../../services/structures';
import { putOnWalls } from '../../services/structures';
import type { WallSegment } from '../../types/walls';
import type { CombatEvent } from '../../utils/rules/effects/combatEvent';
import { clearState, getState, setState, type CombatantEntry } from '../initiativeState';
import { RateLimiter, type Token } from '../shared';

jest.setTimeout(30000);
const app = createTestApp();
const runId = randomUUID().slice(0, 8);
const DOOR = randomUUID();
const WALL = randomUUID();
const PLAIN = randomUUID();
const SECRET = randomUUID();
let server: WsTestServer;
let gmId: string, playerId: string, campaignId: string, mapId: string, charId: string;
let gm: ClientSocket, player: ClientSocket;
let agent: ReturnType<typeof request.agent>;
let heard: Array<[string, unknown]> = [];
let events: CombatEvent[] = [];
let struck: Array<Record<string, unknown>> = [];

type Answer = Record<string, unknown> & { ok: boolean; error?: string };
const call = (event: string, payload: object, socket = gm) => new Promise<Answer>((resolve) => { socket.emit(event, { mapId, ...payload }, resolve); });
const step = (done: number, more: object = {}, socket = player) => call('siege.step', { tokenId: 'engine', crewTokenId: 'vex', step: done, ...more }, socket);
const undo = (socket = gm) => call('siege.undo', { tokenId: 'engine' }, socket);

const statBlock = { ac: 10, speed: '30 ft.', abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } };
const tok = (id: string, x: number, y: number, more: object = {}) => ({
  id, name: id, imageUrl: '', position: { x, y }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0, conditions: [], metadata: {}, visible: true,
  type: 'npc', disposition: 'hostile', controlledBy: null, characterId: null, hp: { current: 50, max: 50, temp: 0 }, statBlock, ...more,
});
/** The weapon at the left edge, its crew beside it, a brigand 20 squares off, a chest beside the brigand, one hidden. */
const put = async (kind: Exclude<TokenSiege['kind'], 'custom'>, siege: Partial<TokenSiege> = {}, shot: Partial<SiegeShot> = {}, more: object = {}) => {
  const body = siegeTokenBody(kind);
  const whole = { ...body.siege, ...siege, ...(body.siege.shot && { shot: { ...body.siege.shot, ...shot } }) };
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([
    tok('engine', 2, 5, { ...body, siege: whole, ...more }),
    tok('vex', 1, 5, { type: 'player', disposition: 'friendly', characterId: charId, controlledBy: playerId, hp: null, statBlock: null }),
    tok('far', 10, 15, { type: 'player', disposition: 'friendly', controlledBy: playerId }),
    tok('guard', 2, 4, {}),
    tok('brigand', 30, 5), tok('chest', 31, 5, { type: 'object', object: { substance: 'wood', sturdiness: 'resilient' }, hp: { current: 27, max: 27, temp: 0 } }),
    tok('lurker', 26, 5, { visible: false }),
  ]), wallSegments: toJson(walls()) } });
};
const at = (id: string, x: number, type: string, more: object = {}) => ({ id, x1: x, y1: 650, x2: x, y2: 750, type, ...more });
// Square 40, 45 and so on: the weapon's row is 5 of 20 from the bottom, 700 to 750 pixels from the top.
const walls = () => [
  at(DOOR, 2000, 'door-locked', { lockDc: 15, stuck: true }), at(WALL, 2100, 'wall', { structure: { substance: 'stone', hp: { current: 30, max: 30 }, damageThreshold: 8 } }),
  at(PLAIN, 2200, 'wall'), at(SECRET, 2300, 'door-closed', { secret: true }),
];
const OAK = { substance: 'wood', hp: { current: 18, max: 18 } };
const mapRow = () => prisma.map.findUniqueOrThrow({ where: { id: mapId } });
const token = async (id: string): Promise<Token> => readTokens((await mapRow()).tokens).find((t) => t.id === id)!;
const wall = async (id: string): Promise<WallSegment> => ((await mapRow()).wallSegments as unknown as WallSegment[]).find((w) => w.id === id)!;
const until = async (ok: () => boolean | Promise<boolean>, what: string) => {
  for (let i = 0; i < 100; i += 1) { if (await ok()) return; await new Promise((r) => setTimeout(r, 50)); }
  throw new Error(`timed out waiting for ${what}`);
};
const applied = async (answer: Answer) => {
  expect(answer).toMatchObject({ ok: true });
  await until(() => events.some((e) => e.id === answer.eventId && e.stage === 'applied'), 'the applied event');
  return events.filter((e) => e.id === answer.eventId).at(-1)!;
};
const automation = (value: object = {}) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: toJson({ effects: 'auto', attackDamage: 'auto', standardActions: 'auto', playerResults: 'apply', ...value }) } });
const fight = (current = 'vex') => setState(campaignId, { active: true, round: 1, turnId: randomUUID(), currentTokenId: current, combatants: ['vex', 'guard', 'brigand'].map((id, i): CombatantEntry => ({
  tokenId: id, mapId, name: id, initiative: 20 - i, characterId: id === 'vex' ? charId : null, controlledBy: id === 'vex' ? playerId : null,
} as unknown as CombatantEntry)) } as Parameters<typeof setState>[1]);
const spent = (id = 'vex') => getState(campaignId).combatants.find((c) => c.tokenId === id)?.economy?.action === true;

beforeAll(async () => {
  // The tests press faster than any table: the ceilings are floodLimits' own.
  jest.spyOn(RateLimiter.prototype, 'checkAll').mockReturnValue(true);
  const users = await Promise.all(['gm', 'p'].map((n) => createTestUser({ email: `siege-${n}-${runId}@test.mistwarden.local`, displayName: `Siege ${n}` })));
  [gmId, playerId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Siege ${runId}`, ownerId: gmId, vibeSettings: {}, status: 'ACTIVE', gameSystem: 'FIFTH_EDITION' } })).id;
  charId = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Vex', gameSystem: 'FIFTH_EDITION', data: toJson({
    characterName: 'Vex', level: 1, proficiencyBonus: 2, hp: { current: 30, maximum: 30, temporary: 0 },
    stats: Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((k) => [k, { score: 10, modifier: 0 }])),
  }) } })).id;
  await prisma.campaignMembership.createMany({ data: [{ userId: gmId, campaignId, role: 'GM', characterIds: [] }, { userId: playerId, campaignId, role: 'PLAYER', characterIds: [charId] }] });
  mapId = (await prisma.map.create({ data: { campaignId, name: 'Field', imageUrl: '', baseLayerUrl: '', width: 60, height: 20, gridSize: 50, fogEnabled: false, annotations: [], tokens: [] } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
  gm.on('combat.event', (e: CombatEvent) => events.push(e));
  gm.on('wall.struck', (e: Record<string, unknown>) => struck.push(e));
  player.onAny((event: string, payload: unknown) => { heard.push([event, payload]); });
  agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email: users[0].email, password: TEST_PASSWORD })).status).toBe(200);
});
beforeEach(async () => {
  clearState(campaignId);
  await automation();
  await put('ballista');
  [heard, events, struck] = [[], [], []];
});
afterAll(async () => {
  jest.restoreAllMocks();
  clearState(campaignId);
  gm?.disconnect();
  player?.disconnect();
  await server?.close();
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId] } } });
});

describe('the weapons the app ships with', () => {
  const add = (body: object) => agent.post(`/api/campaigns/${campaignId}/maps/${mapId}/tokens`).send({ position: { x: 20, y: 2 }, ...body });

  it.each(Object.keys(SIEGE_WEAPONS) as Array<keyof typeof SIEGE_WEAPONS>)('%s is placed by the token route, with a stat block of its own', async (kind) => {
    const made = await add(siegeTokenBody(kind));
    expect(made.status).toBe(201);
    expect(made.body.token).toMatchObject({ type: 'object', siege: { kind, done: 0 }, object: SIEGE_WEAPONS[kind].object, hp: { max: SIEGE_WEAPONS[kind].hp }, statBlock: { damageImmunities: 'poison, psychic', creatureType: `${SIEGE_WEAPONS[kind].size} object` } });
    expect(made.body.token.statBlock.actions).toHaveLength(SIEGE_WEAPONS[kind].siege.steps.length);
  });

  it('keeps the actions the DM wrote, whatever becomes of its steps', async () => {
    const url = `/api/campaigns/${campaignId}/maps/${mapId}/tokens/engine`;
    const body = siegeTokenBody('ballista');
    const own = [{ name: 'Fire', description: 'Shoots a harpoon with a rope.' }, { name: 'Ring the bell', description: 'Everyone hears it.' }];
    expect((await agent.put(url).send({ statBlock: { ...body.statBlock, actions: [body.statBlock.actions[0], ...own] } })).status).toBe(200);
    expect((await agent.put(url).send({ siege: { ...body.siege, shot: { ...body.siege.shot, bonus: 3 } } })).status).toBe(200);
    expect(((await token('engine')).statBlock as { actions: unknown }).actions).toEqual([...body.statBlock.actions.slice(0, 2), ...own]);
    expect((await agent.put(url).send({ siege: { kind: 'tower', steps: [], done: 0, cover: 'half' } })).status).toBe(200);
    expect(((await token('engine')).statBlock as { actions: unknown }).actions).toEqual(own);
  });

  it('has its size in the squares of the map', () => {
    expect([siegeTokenBody('ballista').size.width, siegeTokenBody('ballista', 10).size.width, siegeTokenBody('tower', 1).size.width]).toEqual([2, 1, 10]);
  });

  it('is changed by the DM, the stat block with it, and refused where it makes no sense', async () => {
    const url = `/api/campaigns/${campaignId}/maps/${mapId}/tokens/engine`;
    const { siege } = siegeTokenBody('ballista');
    const changed = await agent.put(url).send({ siege: { ...siege, done: 1, shot: { ...siege.shot, bonus: 3, damage: '2d6+1' } } });
    expect(changed.status).toBe(200);
    expect((await token('engine')).siege).toMatchObject({ done: 1, shot: { bonus: 3, damage: '2d6+1' } });
    expect(JSON.stringify((await token('engine')).statBlock)).toContain('+3 to hit, range 150/450 ft., one target. Hit: 2d6+1 piercing damage.');
    for (const bad of [{ done: 3 }, { steps: [] }, { steps: [...siege.steps].reverse() }, { shot: { ...siege.shot, save: { ability: 'dex', dc: 12 } } }, { shot: { ...siege.shot, damage: 'lots' } }]) {
      expect((await agent.put(url).send({ siege: { ...siege, ...bad } })).status).toBe(400);
    }
    expect((await agent.put(url.replace('engine', 'brigand')).send({ siege })).status).toBe(400);
    expect((await add({ name: 'x', type: 'npc', siege })).status).toBe(400);
  });
});

describe('the steps', () => {
  it('go one after the other, and the weapon keeps them', async () => {
    expect(await step(0)).toEqual({ ok: true, done: 1 });
    expect(await step(0)).toMatchObject({ ok: false, error: expect.stringContaining('meanwhile') });
    expect(await step(1)).toEqual({ ok: true, done: 2 });
    expect((await token('engine')).siege?.done).toBe(2);
    // Every member who is sent the weapon sees how far it is, without its numbers.
    await until(() => JSON.stringify(heard).includes('"done":2'), 'the weapon as the player is sent it');
    expect(JSON.stringify(heard)).not.toMatch(/siegeLog|"shot"|"bonus"|\b4d8\b/);
  });

  it('are taken by a creature beside it that the asker plays', async () => {
    expect(await step(0, { crewTokenId: 'far' })).toMatchObject({ ok: false, error: 'Stand next to the weapon first' });
    expect(await step(0, { crewTokenId: 'guard' })).toMatchObject({ ok: false });
    expect(await step(0, { crewTokenId: undefined })).toMatchObject({ ok: false });
    expect(await step(0, { crewTokenId: 'guard' }, gm)).toMatchObject({ ok: true, done: 1 });
    expect(await step(1, { crewTokenId: undefined }, gm)).toMatchObject({ ok: true, done: 2 });
  });

  it('are not there on a tower, on a broken weapon, or on one the player is not sent', async () => {
    await put('tower');
    expect(await step(0)).toMatchObject({ ok: false, error: 'That has no steps to take' });
    await put('ballista', {}, {}, { hp: { current: 0, max: 45, temp: 0 } });
    expect(await step(0)).toMatchObject({ ok: false, error: 'That weapon is broken' });
    await put('ballista', {}, {}, { visible: false });
    expect(await step(0)).toEqual(await call('siege.step', { tokenId: 'nothing', crewTokenId: 'vex', step: 0 }, player));
  });

  it('answer a request sent twice once', async () => {
    const requestId = randomUUID();
    expect(await step(0, { requestId })).toEqual({ ok: true, done: 1 });
    expect(await step(0, { requestId })).toEqual({ ok: true, done: 1, repeated: true });
    expect((await token('engine')).siege?.done).toBe(1);
  });
});

describe('in a fight', () => {
  it('take the action, on the creature\'s own turn', async () => {
    fight('brigand');
    expect(await step(0)).toMatchObject({ ok: false, error: 'Not your turn' });
    fight();
    expect(await step(0)).toMatchObject({ ok: true });
    expect(spent()).toBe(true);
    expect(await step(1)).toMatchObject({ ok: false });
    expect((await token('engine')).siege?.done).toBe(1);
  });

  it('go with one action where the DM lets one person do all', async () => {
    await put('ballista', { solo: true });
    fight();
    expect(await step(0)).toMatchObject({ ok: true });
    expect(await step(1)).toMatchObject({ ok: true, done: 2 });
    // Not where the action went to something else first.
    await put('ballista', { solo: true });
    expect(await step(0)).toMatchObject({ ok: false });
  });

  it('after the shot of one person who does all, loading again is a new action', async () => {
    await put('ballista', { solo: true, done: 2 }, { damage: '1' });
    fight();
    await applied(await step(2, { target: { tokenId: 'brigand' }, typed: [15] }));
    expect(await step(0)).toMatchObject({ ok: false });
    fight();
    expect(await step(0)).toMatchObject({ ok: true, done: 1 });
  });

  it('a companion works it at its owner\'s command, which comes back with the step', async () => {
    const tokens = readTokens((await mapRow()).tokens).map((t) => (t.id === 'guard' ? { ...t, disposition: 'friendly', controlledBy: playerId, statBlock: { ...statBlock, growth: { owner: charId, bond: { command: 'bonus' } } } } : t));
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens) } });
    const bonus = () => getState(campaignId).combatants.find((c) => c.tokenId === 'vex')?.economy?.bonus === true;
    fight('guard');
    expect(await step(0, { crewTokenId: 'guard' })).toMatchObject({ ok: true });
    expect([spent('guard'), bonus()]).toEqual([true, true]);
    expect(await undo(player)).toMatchObject({ ok: true });
    expect([spent('guard'), bonus()]).toEqual([false, false]);
    const state = getState(campaignId);
    setState(campaignId, { ...state, combatants: state.combatants.map((c) => (c.tokenId === 'vex' ? { ...c, economy: { ...c.economy!, bonus: true } } : c)) });
    expect(await step(0, { crewTokenId: 'guard' })).toMatchObject({ ok: false, error: expect.stringContaining('no bonus action left') });
    expect([(await token('engine')).siege?.done, spent('guard')]).toEqual([0, false]);
  });

  it('count nothing where the campaign counts by hand', async () => {
    await automation({ standardActions: 'manual' });
    fight();
    expect(await step(0)).toMatchObject({ ok: true });
    expect(await step(1)).toMatchObject({ ok: true });
    expect(spent()).toBe(false);
  });

  it('a step taken back gives the action back; a player takes back their own of this turn alone', async () => {
    fight();
    await step(0);
    expect(await undo(player)).toEqual({ ok: true, done: 0 });
    expect(spent()).toBe(false);
    expect(await undo(player)).toMatchObject({ ok: false, error: 'There is no step to take back' });
    await step(0);
    fight('brigand');
    expect(await undo(player)).toMatchObject({ ok: false, error: 'Only the DM can take that back now' });
    expect(await undo()).toEqual({ ok: true, done: 0 });
  });
});

describe('a shot with an attack roll', () => {
  beforeEach(() => put('ballista', { done: 2 }, { damage: '12' }));

  it('is an attack event of the crew\'s, lands by the automation, and starts the weapon over', async () => {
    const event = await applied(await step(2, { target: { tokenId: 'brigand' }, typed: [15] }));
    expect(event).toMatchObject({ kind: 'attack', actor: { tokenId: 'vex' }, weapon: { name: 'Ballista' }, roll: { total: 22 }, targets: [{ outcome: 'hit', damage: { amount: 12, applied: true } }] });
    expect((await token('brigand')).hp?.current).toBe(38);
    expect((await token('engine')).siege?.done).toBe(0);
  });

  it('meets an object\'s Armor Class and immunities', async () => {
    const event = await applied(await step(2, { target: { tokenId: 'chest' }, typed: [8] }));
    expect(event.targets[0]).toMatchObject({ ac: 15, outcome: 'hit' });
    expect((await token('chest')).hp?.current).toBe(15);
    await put('ballista', { done: 2 }, { damage: '12', type: 'poison' });
    await applied(await step(2, { target: { tokenId: 'chest' }, typed: [15] }));
    expect((await token('chest')).hp?.current).toBe(27);
  });

  it('has a range, a long one with disadvantage, and a least one', async () => {
    await put('ballista', { done: 2 }, { rangeFt: 50, longFt: 100 });
    expect(await step(2, { target: { tokenId: 'brigand' } })).toMatchObject({ ok: false, error: 'That is beyond the 100 ft of the weapon' });
    await put('ballista', { done: 2 }, { rangeFt: 50, longFt: 450 });
    expect(await step(2, { ask: true, target: { tokenId: 'brigand' } })).toMatchObject({ ok: true, step: 'Fire', expression: '2d20kl1+7', damage: '4d8', rangeFt: 50, longFt: 450 });
    await put('ballista', { done: 2 }, { minFt: 200 });
    expect(await step(2, { target: { tokenId: 'brigand' } })).toMatchObject({ ok: false, error: 'That is nearer than the 200 ft the weapon needs' });
    expect((await token('engine')).siege?.done).toBe(2);
    // The DM may, and is told.
    expect(await step(2, { target: { tokenId: 'brigand' }, crewTokenId: undefined }, gm)).toMatchObject({ ok: true, warning: expect.stringContaining('nearer than') });
  });

  it('does not go through a wall, and names no creature the player is not sent', async () => {
    expect(await step(2, { target: { tokenId: 'lurker' } })).toEqual(await step(2, { target: { tokenId: 'nobody' } }));
    await prisma.map.update({ where: { id: mapId }, data: { wallSegments: toJson([at(PLAIN, 1000, 'wall')]) } });
    expect(await step(2, { target: { tokenId: 'brigand' } })).toMatchObject({ ok: false, error: 'A wall is in the way' });
  });

  it('waits for the DM where the campaign says so, and gives the action back where it was refused', async () => {
    await automation({ playerResults: 'wait' });
    fight();
    expect(await step(2)).toMatchObject({ ok: false, error: 'Pick a target first' });
    expect(spent()).toBe(false);
    const asked = await step(2, { target: { tokenId: 'brigand' }, typed: [15] });
    await until(() => events.some((e) => e.id === asked.eventId && e.stage === 'resolved'), 'the resolved event');
    expect((await token('brigand')).hp?.current).toBe(50);
    expect(await call('combat.apply', { mapId: undefined, eventId: asked.eventId })).toMatchObject({ ok: true });
    expect((await token('brigand')).hp?.current).toBe(38);
  });

  it('with real dice asks for its damage as any attack does', async () => {
    await put('ballista', { done: 2 });
    const asked = await step(2, { target: { tokenId: 'brigand' }, typed: [15] });
    await until(() => events.some((e) => e.id === asked.eventId && e.awaitsDamage), 'the hit that waits');
    expect(await new Promise((resolve) => player.emit('combat.damage', { eventId: asked.eventId, additions: [], typed: [20] }, resolve))).toMatchObject({ ok: true });
    await applied(asked);
    expect((await token('brigand')).hp?.current).toBe(30);
  });

  it('is taken back whole by the DM, not by the player', async () => {
    fight();
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(readTokens((await mapRow()).tokens).map((t) => (t.id === 'brigand' ? { ...t, hp: { current: 7, max: 50, temp: 0 } } : t))) } });
    await applied(await step(2, { target: { tokenId: 'brigand' }, typed: [15] }));
    expect((await token('brigand')).hp?.current).toBe(0);
    expect(await undo(player)).toMatchObject({ ok: false });
    expect(await undo()).toEqual({ ok: true, done: 2 });
    // What it had, not the whole blow.
    expect((await token('brigand')).hp?.current).toBe(7);
    expect((await token('engine')).siege?.done).toBe(2);
    expect(spent()).toBe(false);
    expect(await undo()).toMatchObject({ ok: false });
    expect((await token('brigand')).hp?.current).toBe(7);
  });

  it('taken back takes along what its crew\'s feature set for it, on a card too', async () => {
    const feature = { name: 'Test Glory', description: '', effects: [effectSchema.parse({ name: 'Test Glory', source: { kind: 'feature', name: 'Test Glory' }, modifiers: [], trigger: { on: 'zeroHp', action: { modifiers: [{ kind: 'bonus', target: 'ac', amount: 1 }] }, duration: { rounds: 10 } } })] };
    const { data } = await prisma.character.findUniqueOrThrow({ where: { id: charId } });
    await prisma.character.update({ where: { id: charId }, data: { data: toJson({ ...(data as object), featuresAndTraits: [feature] }) } });
    const offered: Array<{ id: string }> = [];
    const hear = (o: { id: string }) => { offered.push(o); };
    player.on('reaction.offer', hear);
    try {
      await automation({ effects: 'suggest' });
      fight();
      await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(readTokens((await mapRow()).tokens).map((t) => (t.id === 'brigand' ? { ...t, hp: { current: 7, max: 50, temp: 0 } } : t))) } });
      await applied(await step(2, { target: { tokenId: 'brigand' }, typed: [15] }));
      await until(() => offered.length === 1, 'the card');
      expect(await player.emitWithAck('reaction.resolve', { id: offered[0].id, choice: 'use' })).toMatchObject({ ok: true });
      const held = () => prisma.activeEffect.count({ where: { campaignId } });
      await until(async () => (await held()) === 1, 'the effect');
      expect(await undo()).toMatchObject({ ok: true, done: 2 });
      expect(await held()).toBe(0);
    } finally {
      player.off('reaction.offer', hear);
      await prisma.activeEffect.deleteMany({ where: { campaignId } });
      await prisma.character.update({ where: { id: charId }, data: { data: toJson(data) } });
    }
  });

  it('taken back while it waits lands no more', async () => {
    await automation({ playerResults: 'wait' });
    const asked = await step(2, { target: { tokenId: 'brigand' }, typed: [15] });
    expect(await undo()).toMatchObject({ ok: true, done: 2 });
    expect(await call('combat.apply', { mapId: undefined, eventId: asked.eventId })).toMatchObject({ ok: false });
    expect((await token('brigand')).hp?.current).toBe(50);
  });
});

describe('a shot at an area', () => {
  const boom = { damage: '12', save: { ability: 'dex' as const, dc: 40, half: true as const } };
  beforeEach(() => put('catapult', { done: 2 }, boom));

  it('asks everyone in it for the save, and takes the objects along', async () => {
    const event = await applied(await step(2, { target: { tokenId: 'brigand' } }));
    expect(event).toMatchObject({ kind: 'save', against: { kind: 'dc', dc: 40, ability: 'dex' }, action: { name: 'Catapult' }, damage: { total: 12 } });
    expect(event.targets.map((t) => t.creature.tokenId).sort()).toEqual(expect.arrayContaining(['brigand', 'chest']));
    expect([(await token('brigand')).hp?.current, (await token('chest')).hp?.current]).toEqual([38, 15]);
  });

  it('flies over walls, and needs its distance', async () => {
    await prisma.map.update({ where: { id: mapId }, data: { wallSegments: toJson([at(PLAIN, 1000, 'wall')]) } });
    expect(await step(2, { target: { point: { x: 400, y: 725 } } })).toMatchObject({ ok: false, error: 'That is nearer than the 50 ft the weapon needs' });
    expect(await step(2, { target: { point: { x: 1525, y: 725 } } })).toMatchObject({ ok: true, done: 0 });
  });

  it('takes typed damage, held to its dice', async () => {
    await put('catapult', { done: 2 }, { ...boom, damage: '4d10' });
    expect(await step(2, { target: { tokenId: 'brigand' }, typedDamage: [41] })).toMatchObject({ ok: false, error: '4d10 shows 4 to 40' });
    await applied(await step(2, { target: { tokenId: 'brigand' }, typedDamage: [21] }));
    expect((await token('brigand')).hp?.current).toBe(29);
  });

  it('breaks the door and the walls that have hit points, over no creature too, and no other wall', async () => {
    await put('catapult', { done: 2 }, { ...boom, damage: '40', area: { shape: 'sphere', sizeFt: 40 } });
    await prisma.map.update({ where: { id: mapId }, data: { wallSegments: toJson(walls().map((w) => (w.id === DOOR ? { ...w, structure: OAK } : w))) } });
    heard = [];
    expect(await step(2, { target: { point: { x: 2050, y: 700 } } })).toMatchObject({ ok: true });
    // Two walls of one blast are sent as one list.
    await until(() => heard.some(([e]) => e === 'walls:replaced'), 'the walls');
    expect(heard.filter(([e]) => e.startsWith('wall')).map(([e]) => e)).toEqual(['walls:replaced']);
    expect(await wall(DOOR)).toMatchObject({ type: 'door-open', broken: true });
    expect(await wall(WALL)).toMatchObject({ type: 'door-open', broken: true, structure: { was: 'wall', hp: { current: 0 } } });
    expect(await wall(PLAIN)).toEqual(at(PLAIN, 2200, 'wall'));
    expect(await undo()).toMatchObject({ ok: true, done: 2 });
    expect(await wall(DOOR)).toEqual(at(DOOR, 2000, 'door-locked', { lockDc: 15, stuck: true, structure: OAK }));
    expect(await wall(WALL)).toMatchObject({ type: 'wall', structure: { hp: { current: 30 } } });
  });
});

describe('a shot and the Undo of its card', () => {
  const back = (eventId: unknown, more: object = {}) => call('combat.undo', { mapId: undefined, eventId, ...more });
  /** 12 damage at the brigand and, 20 ft off and not behind another, the wall piece; the door stands there too. */
  const blast = async (more: Partial<SiegeShot> = {}) => {
    await put('catapult', { done: 2 }, { damage: '12', save: { ability: 'dex', dc: 40, half: true }, area: { shape: 'sphere', sizeFt: 40 }, ...more });
    await prisma.map.update({ where: { id: mapId }, data: { wallSegments: toJson([at(DOOR, 1700, 'door-closed', { structure: { substance: 'wood', hp: { current: 10, max: 10 } } }), at(WALL, 1350, 'wall', { structure: { substance: 'stone', hp: { current: 30, max: 30 } } })]) } });
  };
  const fire = () => step(2, { target: { tokenId: 'brigand' } });
  const now = async () => [(await token('brigand')).hp?.current, (await wall(DOOR)).structure?.hp.current, (await wall(DOOR)).type, (await wall(WALL)).structure?.hp.current];
  const WHOLE = [50, 10, 'door-closed', 30];
  const HIT = [38, 0, 'door-open', 18];

  it('the card mends creatures and walls; the step taken back after that gives nothing twice', async () => {
    await blast();
    const { id } = await applied(await fire());
    await until(async () => (await wall(WALL)).structure?.hp.current === 18, 'the walls');
    expect(await now()).toEqual(HIT);
    expect(await back(id)).toMatchObject({ ok: true });
    expect(await now()).toEqual(WHOLE);
    // Hurt by something else since: that stands.
    expect(await call('wall.damage', { wallId: WALL, parts: [{ amount: 5, type: 'force' }] })).toMatchObject({ ok: true });
    expect(await undo()).toEqual({ ok: true, done: 2 });
    expect(await now()).toEqual([50, 10, 'door-closed', 25]);
    expect((await token('engine')).siege?.done).toBe(2);
  });

  it('the step taken back first leaves the card nothing but to apply it again', async () => {
    await blast();
    const { id } = await applied(await fire());
    await until(async () => (await wall(WALL)).structure?.hp.current === 18, 'the walls');
    expect(await undo()).toEqual({ ok: true, done: 2 });
    expect(await now()).toEqual(WHOLE);
    expect(await back(id)).toEqual({ ok: false, error: 'That is taken back already' });
    expect(await back(id, { again: true })).toMatchObject({ ok: true });
    expect(await now()).toEqual(HIT);
    expect(await wall(DOOR)).toMatchObject({ broken: true });
    expect(await back(id)).toMatchObject({ ok: true });
    expect(await now()).toEqual(WHOLE);
  });

  it('one that did nothing but hit a wall can be taken back on its card', async () => {
    await blast({ type: 'fire' });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(readTokens((await mapRow()).tokens).filter((t) => t.id !== 'chest' && t.id !== 'lurker').map((t) => (t.id === 'brigand' ? { ...t, statBlock: { ...statBlock, damageImmunities: 'fire' } } : t))) } });
    const { id } = await applied(await fire());
    await until(() => events.some((e) => e.id === id && e.undoable), 'the card that can be taken back');
    expect(await now()).toEqual([50, ...HIT.slice(1)]);
    expect(await back(id)).toMatchObject({ ok: true });
    expect(await now()).toEqual(WHOLE);
  });

  it('a player hears of it no second time because a wall they may not see was hit', async () => {
    await blast({ type: 'fire' });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(readTokens((await mapRow()).tokens).filter((t) => t.id !== 'chest' && t.id !== 'lurker').map((t) => (t.id === 'brigand' ? { ...t, statBlock: { ...statBlock, damageImmunities: 'fire' } } : t))) } });
    heard = [];
    const { id } = await applied(await fire());
    await until(() => events.some((e) => e.id === id && e.undoable), 'the card that can be taken back');
    await new Promise((resolve) => setTimeout(resolve, 300));
    const copies = heard.filter(([e, p]) => e === 'combat.event' && (p as CombatEvent).id === id).map(([, p]) => p);
    expect(copies.length).toBeGreaterThan(0);
    // By what they say: the order of the keys differs.
    expect(copies.filter((c, i) => copies.findIndex((other) => isDeepStrictEqual(other, c)) !== i)).toEqual([]);
  });

  it('says what to give back by hand where what it changed is no longer kept, and nothing where it was taken back before', async () => {
    const shoot = async () => { await put('ballista', { done: 2 }, { damage: '12' }); return applied(await step(2, { target: { tokenId: 'brigand' }, typed: [15] })); };
    const purge = (eventId: string) => prisma.appliedChange.deleteMany({ where: { eventId } });
    const first = await shoot();
    await until(() => events.some((e) => e.id === first.id && e.undoable), 'the card that can be taken back');
    await purge(first.id);
    expect(await undo()).toEqual({ ok: true, done: 2, warning: 'What that shot changed is no longer kept: give it back by hand' });
    const second = await shoot();
    expect(await back(second.id)).toMatchObject({ ok: true });
    await purge(second.id);
    expect(await undo()).toEqual({ ok: true, done: 2 });
  });

  it('a wall hit that waits is let go by the DM, and its card closes with every DM however it ends', async () => {
    await automation({ playerResults: 'wait' });
    const second = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
    const over: unknown[] = [];
    second.on('wall.struck.over', (p: unknown) => over.push(p));
    const hit = async () => {
      await put('ballista', { done: 2 }, { damage: '12', rangeFt: 450 });
      await prisma.map.update({ where: { id: mapId }, data: { wallSegments: toJson(walls().filter((w) => w.id !== DOOR)) } });
      [struck, over.length] = [[], 0];
      await step(2, { target: { wallId: WALL }, typed: [15] });
      await until(() => struck.length > 0, 'the hit told to the DM');
      return { mapId, wallId: WALL, strikeId: struck[0].strikeId };
    };
    const closed = async (strike: object) => { await until(() => over.length > 0, 'the closed card'); expect(over).toEqual([strike]); };
    const dismiss = (strikeId: unknown, socket = gm) => call('wall.dismiss', { mapId: undefined, strikeId }, socket);

    heard = [];
    const first = await hit();
    expect(await dismiss(first.strikeId, player)).toMatchObject({ ok: false });
    expect(await dismiss(first.strikeId)).toEqual({ ok: true });
    await closed(first);
    expect(await dismiss(first.strikeId)).toEqual({ ok: false, error: 'That hit is over' });
    expect(await call('wall.damage', { wallId: WALL, strikeId: first.strikeId })).toMatchObject({ ok: false });
    expect((await wall(WALL)).structure?.hp.current).toBe(30);

    const put2 = await hit();
    expect(await call('wall.damage', { wallId: WALL, strikeId: put2.strikeId })).toMatchObject({ ok: true });
    await closed(put2);
    const undone = await hit();
    expect(await undo()).toMatchObject({ ok: true });
    await closed(undone);
    expect(heard.filter(([e]) => e.startsWith('wall.'))).toEqual([]);
    second.disconnect();
  });

  it('a wall hit that waits for the DM goes with the card, and a shot that waits lands on neither', async () => {
    await automation({ playerResults: 'wait' });
    await blast();
    const shot = await fire();
    await until(() => struck.length >= 2, 'the hits told to the DM');
    await until(() => events.some((e) => e.id === shot.eventId && e.stage === 'resolved'), 'the event');
    expect(await call('combat.apply', { mapId: undefined, eventId: shot.eventId })).toMatchObject({ ok: true });
    const of = (wallId: string) => ({ wallId, strikeId: struck.find((s) => s.wallId === wallId)!.strikeId });
    expect(await call('wall.damage', of(DOOR))).toMatchObject({ ok: true });
    expect(await now()).toEqual([38, 0, 'door-open', 30]);
    expect(await back(shot.eventId)).toMatchObject({ ok: true });
    expect(await now()).toEqual(WHOLE);
    expect(await call('wall.damage', of(WALL))).toMatchObject({ ok: false });

    await blast();
    struck = [];
    const waiting = await fire();
    await until(() => struck.length >= 2, 'the hits told to the DM');
    expect(await undo()).toMatchObject({ ok: true, done: 2 });
    expect(await call('wall.damage', of(WALL))).toMatchObject({ ok: false });
    expect(await call('combat.apply', { mapId: undefined, eventId: waiting.eventId })).toMatchObject({ ok: false });
    expect(await now()).toEqual(WHOLE);
  });

  it('one that had landed on a wall alone and still waits gives the wall back as it closes', async () => {
    await automation({ playerResults: 'wait' });
    await blast();
    await fire();
    await until(() => struck.length >= 2, 'the hits told to the DM');
    expect(await call('wall.damage', { wallId: DOOR, strikeId: struck.find((s) => s.wallId === DOOR)!.strikeId })).toMatchObject({ ok: true });
    expect(await now()).toEqual([50, 0, 'door-open', 30]);
    expect(await undo()).toMatchObject({ ok: true, done: 2 });
    expect(await now()).toEqual(WHOLE);
  });

  it('gives temporary hit points back too, and says so where its card is gone', async () => {
    await put('ballista', { done: 2 }, { damage: '12' });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(readTokens((await mapRow()).tokens).map((t) => (t.id === 'brigand' ? { ...t, hp: { current: 50, max: 50, temp: 5 } } : t))) } });
    const shoot = () => step(2, { target: { tokenId: 'brigand' }, typed: [15] });
    const first = await applied(await shoot());
    expect((await token('brigand')).hp).toMatchObject({ current: 43, temp: 0 });
    expect(await undo()).toEqual({ ok: true, done: 2 });
    expect((await token('brigand')).hp).toMatchObject({ current: 50, temp: 5 });
    const { id } = await applied(await shoot());
    expect(id).not.toBe(first.id);
    await prisma.combatEvent.delete({ where: { id } });
    expect(await undo()).toEqual({ ok: true, done: 2, warning: 'What that shot changed is no longer kept: give it back by hand' });
    expect((await token('brigand')).hp).toMatchObject({ current: 43, temp: 0 });
  });
});

describe('doors and wall pieces', () => {
  /** No door before the wall. */
  const wallAlone = () => prisma.map.update({ where: { id: mapId }, data: { wallSegments: toJson(walls().filter((w) => w.id !== DOOR)) } });
  const hit = (wallId: string, amount: number, type = 'bludgeoning') => call('wall.damage', { wallId, parts: [{ amount, type }] });

  it('take damage as objects do: threshold, immunities, and broken at 0', async () => {
    expect(await hit(WALL, 7)).toMatchObject({ ok: true, amount: 0, reason: 'Below damage threshold', hp: { current: 30 } });
    expect(await hit(WALL, 20, 'psychic')).toMatchObject({ amount: 0, reason: 'Objects are immune' });
    expect(await hit(WALL, 12)).toMatchObject({ amount: 12, broken: false, hp: { current: 18 } });
    expect(heard.filter(([e]) => e.startsWith('wall'))).toEqual([]);
    expect(await hit(WALL, 18)).toMatchObject({ broken: true, hp: { current: 0 } });
    await until(() => heard.some(([e]) => e === 'wall:updated'), 'the broken wall');
    expect(heard.find(([e]) => e === 'wall:updated')![1]).toEqual({ mapId, segment: at(WALL, 2100, 'door-open', { broken: true }) });
    expect(await hit(WALL, 5)).toMatchObject({ ok: false, error: 'That is broken already' });
  });

  it('a door has a plain door\'s hit points; a wall without any cannot be damaged', async () => {
    expect(await hit(DOOR, 10)).toMatchObject({ hp: { current: 8, max: 18 } });
    expect(await hit(DOOR, 10)).toMatchObject({ broken: true });
    expect(await hit(PLAIN, 500)).toMatchObject({ ok: false, error: 'That wall cannot be damaged: the DM has given it no hit points' });
    expect(await call('wall.damage', { wallId: DOOR, parts: [{ amount: 1 }] }, player)).toMatchObject({ ok: false });
  });

  it('a broken one is shut by no player, and mended by the DM', async () => {
    await hit(DOOR, 30);
    const refused = new Promise<{ message: string }>((resolve) => player.once('error', resolve));
    player.emit('wall:update', { mapId, segment: at(DOOR, 2000, 'door-closed') });
    expect((await refused).message).toContain('broken');
    // As the door menu sends it: the segment with another type.
    gm.emit('wall:update', { mapId, segment: { ...await wall(DOOR), type: 'door-closed' } });
    await until(async () => (await wall(DOOR)).type === 'door-closed', 'the mended door');
    expect(await wall(DOOR)).toMatchObject({ structure: { hp: { current: 18, max: 18 } } });
    expect(await wall(DOOR)).not.toHaveProperty('broken');
    // A wall the door menu shuts is a wall again.
    await hit(WALL, 30);
    gm.emit('wall:update', { mapId, segment: { ...await wall(WALL), type: 'door-closed' } });
    await until(async () => !(await wall(WALL)).broken, 'the mended wall');
    expect(await wall(WALL)).toEqual(walls()[1]);
  });

  it('a siege weapon strikes them, and its shot is taken back', async () => {
    await put('ballista', { done: 2 }, { damage: '12', rangeFt: 450 });
    await wallAlone();
    expect(await step(2, { target: { wallId: WALL }, typed: [15] })).toMatchObject({ ok: true, done: 0, wall: { outcome: 'hit', total: 22, applied: true } });
    expect((await wall(WALL)).structure?.hp.current).toBe(18);
    expect(struck.at(-1)).toMatchObject({ wallId: WALL, with: 'Ballista', by: { tokenId: 'vex' }, applied: true, amount: 12 });
    expect(await undo()).toMatchObject({ ok: true, done: 2 });
    expect((await wall(WALL)).structure?.hp.current).toBe(30);
    expect(await step(2, { target: { wallId: WALL }, typed: [2] })).toMatchObject({ wall: { outcome: 'miss' } });
  });

  it('a secret door answers a player as the wall it is to them', async () => {
    await put('ballista', { done: 2 }, { rangeFt: 450 });
    expect(await step(2, { target: { wallId: SECRET } })).toEqual(await step(2, { target: { wallId: PLAIN } }));
  });

  it('a player attacks a door only where they see it, with one answer for all they cannot', async () => {
    await put('ballista', { done: 2 }, { rangeFt: 450 });
    const lit = (on: boolean) => prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: on, globalIllumination: true, wallSegments: toJson([at(PLAIN, 1000, 'wall', { y1: 0, y2: 1000 }), at(DOOR, 50, 'door-closed', { structure: OAK }), at(WALL, 1500, 'door-closed', { structure: OAK })]) } });
    const swing = (wallId: string, socket = player) => call('wall.attack', { kind: 'attack', actorTokenId: 'vex', wallId, roll: { expression: '1d20' }, weapon: { name: 'Pike' }, weaponAttack: { range: 400 } }, socket);
    const nothing = { ok: false, error: 'You see nothing there that you can attack' };
    await lit(true);
    for (const wallId of [WALL, PLAIN, randomUUID()]) {
      expect(await swing(wallId)).toEqual(nothing);
      expect(await step(2, { target: { wallId } })).toEqual(nothing);
    }
    expect(await swing(DOOR)).toMatchObject({ ok: true });
    await lit(false);
    await prisma.map.update({ where: { id: mapId }, data: { fogEnabled: true } });
    expect(await swing(DOOR)).toEqual(nothing);
    await prisma.map.update({ where: { id: mapId }, data: { fogEnabled: false } });
  });

  it('a player\'s hit on a door without hit points of its own waits for the DM in every mode', async () => {
    await put('ram', { done: 1 }, { damage: '20' });
    await prisma.map.update({ where: { id: mapId }, data: { wallSegments: toJson([at(DOOR, 200, 'door-closed')]) } });
    const shot = await step(1, { target: { wallId: DOOR }, typed: [15] });
    expect(shot).toMatchObject({ wall: { outcome: 'hit' } });
    expect(shot.wall).not.toHaveProperty('applied');
    expect(await wall(DOOR)).toEqual(at(DOOR, 200, 'door-closed'));
    await until(() => struck.length > 0, 'the hit told to the DM');
    expect(await call('wall.damage', { wallId: DOOR, strikeId: struck[0].strikeId })).toMatchObject({ ok: true, broken: true });
  });

  it('a roll against a door names no weapon to who is sent only the shape of who swings it', async () => {
    const tokens = readTokens((await mapRow()).tokens).map((t) => (t.id === 'brigand' ? { ...t, obscured: true } : t));
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens), wallSegments: toJson([at(DOOR, 1500, 'door-closed', { structure: OAK })]) } });
    heard = [];
    const swing = await call('wall.attack', { kind: 'attack', actorTokenId: 'brigand', wallId: DOOR, roll: { expression: '1d20+30' }, damage: { expression: '3' }, weapon: { name: 'Hooked Glaive' }, typed: [15] });
    expect(swing).toMatchObject({ ok: true, outcome: 'hit' });
    await until(() => heard.filter(([e]) => e.startsWith('dice.rolled')).length >= 2, 'both rolls');
    expect(JSON.stringify(heard)).not.toMatch(/Hooked Glaive|brigand"?,"?name/);
  });

  it('a shot at a door takes its ammunition', async () => {
    const data = (await prisma.character.findUniqueOrThrow({ where: { id: charId } })).data as object;
    const bow = { name: 'Light Crossbow', quantity: 1, equipped: true, kind: 'weapon', subtype: 'Simple ranged weapon', damage: '1d8 piercing', properties: ['Ammunition (range 80/320)', 'Loading', 'Two-handed'] };
    await prisma.character.update({ where: { id: charId }, data: { data: toJson({ ...data, inventory: [bow, { name: 'Crossbow Bolts', quantity: 5, subtype: 'Ammunition' }] }) } });
    await prisma.map.update({ where: { id: mapId }, data: { wallSegments: toJson([at(DOOR, 300, 'door-closed', { structure: OAK })]) } });
    await automation({ ammoCharges: 'auto' });
    const shoot = (more: object = {}) => call('wall.attack', { kind: 'attack', actorTokenId: 'vex', wallId: DOOR, roll: { expression: '1d20+2' }, weapon: { name: 'Light Crossbow' }, weaponAttack: { range: 80, properties: bow.properties }, ...more }, player);
    const bolts = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: charId } })).data as { inventory: Array<{ quantity: number }> }).inventory[1].quantity;
    expect(await shoot()).toMatchObject({ ok: true });
    expect(await bolts()).toBe(4);
    // Refused, it is not fired.
    expect(await shoot({ roll: { expression: 'nonsense' } })).toMatchObject({ ok: false });
    expect(await bolts()).toBe(4);
    await prisma.character.update({ where: { id: charId }, data: { data: toJson(data) } });
  });

  it('the hits that wait are counted for each campaign, its oldest the first to go', async () => {
    await automation({ playerResults: 'wait' });
    await wallAlone();
    await put('ballista', { done: 2 }, { damage: '12', rangeFt: 450 });
    await wallAlone();
    await step(2, { target: { wallId: WALL }, typed: [15] });
    await until(() => struck.length > 0, 'the hit told to the DM');
    const other = await prisma.campaign.create({ data: { name: `Other ${runId}`, ownerId: gmId, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } });
    const many = Array.from({ length: 600 }, (_, i) => ({ ...at(randomUUID(), 10 * i, 'wall'), structure: OAK })) as unknown as WallSegment[];
    await putOnWalls(server.io, { member: { campaignId: other.id, userId: playerId, role: 'PLAYER' }, mapId, token: await token('vex'), name: 'Ballista' }, many, [{ amount: 1, type: 'fire' }]);
    await prisma.campaign.delete({ where: { id: other.id } });
    expect(await call('wall.damage', { wallId: WALL, strikeId: struck[0].strikeId })).toMatchObject({ ok: true, amount: 12 });
  });

  it('a shot on its way is not taken back', async () => {
    await put('ballista', { done: 2 }, { damage: '12', rangeFt: 450 });
    await wallAlone();
    let arrive = () => {};
    const real = structures.strikeWall;
    const slow = jest.spyOn(structures, 'strikeWall').mockImplementationOnce(async (...args) => { await new Promise<void>((resolve) => { arrive = resolve; }); return real(...args); });
    const shot = step(2, { target: { wallId: WALL }, typed: [15] });
    await until(async () => (await token('engine')).siege?.done === 0, 'the shot');
    expect(await undo()).toEqual({ ok: false, error: 'That shot has no result yet: wait a moment' });
    await until(() => slow.mock.calls.length > 0, 'the shot on its way');
    arrive();
    expect(await shot).toMatchObject({ ok: true, wall: { outcome: 'hit' } });
    slow.mockRestore();
    expect(await undo()).toMatchObject({ ok: true, done: 2 });
  });

  it('a ram strikes only what is beside it, and no creature', async () => {
    await put('ram', { done: 1 }, { damage: '20' });
    expect(await step(1, { target: { tokenId: 'guard' } })).toMatchObject({ ok: false, error: 'That weapon strikes doors, walls and objects alone' });
    expect(await step(1, { target: { wallId: DOOR } })).toMatchObject({ ok: false, error: 'That is beyond the 5 ft of the weapon' });
    await prisma.map.update({ where: { id: mapId }, data: { wallSegments: toJson([at(DOOR, 200, 'door-closed', { structure: OAK })]) } });
    expect(await step(1, { target: { wallId: DOOR }, typed: [15] })).toMatchObject({ wall: { outcome: 'hit', broken: true } });
  });

  it('a hit of a player\'s waits for the DM where the campaign says so, lands once, and is taken back', async () => {
    await automation({ playerResults: 'wait' });
    await put('ballista', { done: 2 }, { damage: '12', rangeFt: 450 });
    await wallAlone();
    const shot = await step(2, { target: { wallId: WALL }, typed: [15] });
    expect(shot).toMatchObject({ wall: { outcome: 'hit' } });
    expect(shot.wall).not.toHaveProperty('applied');
    await until(() => struck.length > 0, 'the hit told to the DM');
    const { strikeId } = struck[0];
    expect((await wall(WALL)).structure?.hp.current).toBe(30);
    expect(await call('wall.damage', { wallId: WALL, strikeId })).toMatchObject({ ok: true, amount: 12 });
    expect(await call('wall.damage', { wallId: WALL, strikeId })).toMatchObject({ ok: false });
    expect(await undo()).toMatchObject({ ok: true });
    expect((await wall(WALL)).structure?.hp.current).toBe(30);
  });

  it('a creature attacks one with its own weapon: reach, action and real dice', async () => {
    const attack = (wallId: string, more: object = {}) => call('wall.attack', { kind: 'attack', actorTokenId: 'vex', wallId, roll: { expression: '1d20+5' }, damage: { expression: '1d8+3', parts: [{ expression: '1d8+3', type: 'slashing' }] }, weapon: { name: 'Longsword' }, typed: [15], ...more }, player);
    expect(await attack(DOOR)).toMatchObject({ ok: false, error: 'That is out of reach' });
    await prisma.map.update({ where: { id: mapId }, data: { wallSegments: toJson([at(DOOR, 50, 'door-closed', { structure: OAK })]) } });
    fight();
    const swing = await attack(DOOR);
    expect(swing).toMatchObject({ ok: true, outcome: 'hit', total: 20, throws: [{ dice: '1d8', low: 1, high: 8 }] });
    expect(spent()).toBe(true);
    const typed = (value: number) => call('wall.attack.damage', { mapId: undefined, strikeId: swing.strikeId, typed: [value] }, player);
    expect(await typed(9)).toMatchObject({ ok: false });
    expect(await typed(8)).toMatchObject({ ok: true, applied: true });
    expect(await typed(8)).toMatchObject({ ok: false });
    expect((await wall(DOOR)).structure?.hp.current).toBe(7);
    expect(await attack(DOOR)).toMatchObject({ ok: false });
  });
});

describe('a siege tower', () => {
  it('gives who stands in it three-quarters cover against an attack from outside', async () => {
    await put('tower');
    const tokens = readTokens((await mapRow()).tokens).map((t) => (t.id === 'guard' ? { ...t, position: { x: 3, y: 6 } } : t));
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens) } });
    const shoot = async (actorTokenId: string) => {
      const asked = await call('combat.request', { kind: 'attack', actorTokenId, targetTokenId: 'guard', roll: { expression: '1d20' }, typed: [12] });
      await until(() => events.some((e) => e.id === asked.eventId && e.targets[0].outcome), 'the attack');
      return events.find((e) => e.id === asked.eventId && e.targets[0].outcome)!.targets[0];
    };
    expect(await shoot('brigand')).toMatchObject({ ac: 15, outcome: 'miss', cover: { amount: 5 } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens.map((t) => (t.id === 'engine' ? { ...t, hp: { current: 0, max: 180, temp: 0 } } : t))) } });
    expect(await shoot('brigand')).toMatchObject({ ac: 10, outcome: 'hit' });
  });
});

it('a siege tower adds its cover to a Dexterity save, and to no other', async () => {
  await put('tower');
  const tokens = readTokens((await mapRow()).tokens).map((t) => (t.id === 'guard' ? { ...t, position: { x: 3, y: 6 } } : t));
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens) } });
  const bonus = async (ability: string, more: object = {}) => {
    const asked = await call('combat.request', { kind: 'save', actorTokenId: 'brigand', targetTokenIds: ['guard'], ability, dc: 10, ...more });
    if (!asked.ok) throw new Error(asked.error);
    const event = await applied(asked);
    const { total, face } = event.targets.find((t) => t.creature.tokenId === 'guard')!.roll!;
    return total - face!;
  };
  expect([await bonus('dex'), await bonus('con')]).toEqual([5, 0]);
  // An area counts from its centre, a spell may say that cover does not help.
  const blast = (x: number) => bonus('dex', { secret: true, area: { shape: 'sphere', anchorX: x, anchorY: 675, sizeFt: 30 } });
  expect([await blast(400), await blast(200)]).toEqual([5, 0]);
  const spell = await prisma.spellTemplate.create({ data: { campaignId, name: 'Falling Star', source: 'custom', level: 0, school: 'Evocation', castingTime: '1 action', range: '600 feet', duration: 'Instantaneous', components: 'V', description: 'The target gains no benefit from cover for this saving throw.', classes: [] } });
  expect(await bonus('dex', { spell: { id: spell.id, name: spell.name } })).toBe(0);
  await prisma.spellTemplate.delete({ where: { id: spell.id } });
});

describe('a hidden weapon', () => {
  it('tells players nothing, whatever the DM does with it', async () => {
    await put('ballista', { done: 1 }, { damage: '12' }, { visible: false });
    heard = [];
    expect(await step(1, { crewTokenId: 'guard' }, gm)).toMatchObject({ ok: true });
    await applied(await step(2, { crewTokenId: 'guard', target: { tokenId: 'brigand' }, typed: [15] }, gm));
    await call('siege.undo', { tokenId: 'engine' });
    expect(await undo(player)).toEqual(await call('siege.undo', { tokenId: 'nothing' }, player));
    const text = JSON.stringify(heard);
    expect(text).not.toMatch(/Ballista|engine|siege|combat\.event|dice\.rolled/i);
  });
});

describe('the state is kept', () => {
  it('through an import, the steps to take back aside', async () => {
    await step(0);
    await call('wall.damage', { wallId: WALL, parts: [{ amount: 10, type: 'fire' }] });
    await call('wall.damage', { wallId: DOOR, parts: [{ amount: 30, type: 'fire' }] });
    const row = await mapRow();
    const archived = JSON.parse(JSON.stringify({ tokens: row.tokens, wallSegments: row.wallSegments }));
    const engine = ImportTokenSchema.parse(archived.tokens.find((t: Token) => t.id === 'engine'));
    expect(engine).toMatchObject({ siege: { kind: 'ballista', done: 1 }, object: { substance: 'wood' } });
    expect(engine).not.toHaveProperty('siegeLog');
    for (const w of archived.wallSegments) expect(WallSegmentSchema.parse(w)).toEqual(w);
  });

  it('in a copied map, in an unrelated edit, and in a saved token', async () => {
    await step(0);
    await call('wall.damage', { wallId: WALL, parts: [{ amount: 10, type: 'fire' }] });
    const copy = await agent.post(`/api/campaigns/${campaignId}/maps/${mapId}/duplicate`).send({});
    expect(copy.status).toBe(201);
    const copied = await prisma.map.findFirstOrThrow({ where: { campaignId, id: { not: mapId } } });
    expect(readTokens(copied.tokens).find((t) => t.name === 'Ballista')).toMatchObject({ siege: { done: 1 } });
    expect(JSON.stringify(copied.wallSegments)).toContain('"current":20');
    await prisma.map.delete({ where: { id: copied.id } });
    expect((await agent.put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/engine`).send({ name: 'Old Thunder' })).status).toBe(200);
    expect(await undo()).toEqual({ ok: true, done: 0 });

    const { siege, object, type } = await token('engine');
    const saved = await agent.post(`/api/campaigns/${campaignId}/token-templates/from-token`).send({ name: 'Bolt thrower', type, object, siege });
    expect(saved.status).toBe(201);
    expect(saved.body).toMatchObject({ object, siege });
    await prisma.tokenTemplate.deleteMany({ where: { campaignId } });
  });
});
