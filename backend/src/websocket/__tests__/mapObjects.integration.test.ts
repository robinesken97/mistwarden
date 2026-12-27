// Added for Mistwarden on 2026-12-25.
/**
 * Object tokens with a substance (utils/rules/worldRules.ts TokenObject), over the token routes and events: who may write it and
 * on what; Armor Class, immunities and damage threshold; 0 hit points; saves; damaging areas. Beside each an object without
 * one, which behaves as it always did.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import request from 'supertest';
import { prisma } from '../../config/database';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { readTokens, toJson } from '../../utils/prisma-json';
import { tokenCentre } from '../../utils/tokenCentre';
import { armorClassOf } from '../../services/combatEvents';
import { appearSaves, zoneTouches } from '../../services/areaZones';
import { pricedTokens } from '../../services/encounterParties';
import type { CombatEvent } from '../../utils/rules/effects/combatEvent';
import type { TokenObject } from '../../utils/rules/worldRules';
import type { Token } from '../shared';

jest.setTimeout(30000);
const app = createTestApp();
const runId = randomUUID().slice(0, 8);
const FRAME = { width: 20, height: 20, gridSize: 50, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0 };
let server: WsTestServer;
let gmId: string, playerId: string, campaignId: string, mapId: string, characterId: string;
let gm: ClientSocket;
let io: WsTestServer['io'];
let gmAgent: ReturnType<typeof request.agent>, playerAgent: ReturnType<typeof request.agent>;
let events: CombatEvent[] = [];
let hooks: string[] = [];
let kills = 0;

const WOOD: TokenObject = { substance: 'wood', sturdiness: 'resilient' };
const statBlock = { ac: 10, speed: '0 ft.', abilities: { str: 10, dex: 10, con: 10, int: 1, wis: 1, cha: 1 }, savingThrows: { dex: 20, con: 20 }, challengeRating: '1', gameSystem: 'FIFTH_EDITION', traits: [{ name: 'Undead Fortitude', description: '' }] };
const tok = (id: string, x: number, extra: object = {}) => ({
  id, name: id, imageUrl: '', position: { x, y: 5 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0, conditions: [], metadata: {}, visible: true,
  controlledBy: null, characterId: null, type: 'object', hp: { current: 100, max: 100, temp: 0 }, ...extra,
});
/** `chest` with the substance under test, `crate` an object as they were before it, `orc` a creature. */
const setTokens = (object: object = {}, extra: object = {}) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([
  tok('chest', 5, { object: { ...WOOD, ...object }, statBlock, ...extra }), tok('crate', 6, { statBlock }), tok('orc', 7, { type: 'npc', statBlock }),
]) } });
const token = async (id: string): Promise<Token> => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === id)!;
const hp = async (id: string) => (await token(id)).hp?.current;
type Reply = { ok: boolean; error?: string; eventId?: string; amount?: number; applied?: boolean; hp?: { current: number }; defense?: { lines: string[] } };
const call = (event: string, payload: object) => new Promise<Reply>((resolve) => { gm.emit(event, { mapId, ...payload }, resolve); });
const hit = (parts: Array<{ amount: number; type: string }>, tokenId = 'chest', more: object = {}) => call('token.damage', { tokenId, parts, ...more });
const until = async (ok: () => boolean | Promise<boolean>, what: string) => {
  for (let i = 0; i < 100; i += 1) { if (await ok()) return; await new Promise((r) => setTimeout(r, 50)); }
  throw new Error(`timed out waiting for ${what}`);
};
const applied = async (asked: Reply) => {
  expect(asked).toMatchObject({ ok: true });
  const last = () => events.filter((e) => e.id === asked.eventId).at(-1);
  await until(() => last()?.stage === 'applied', 'the applied event');
  return last()!;
};
const save = async (ability: string, targetTokenIds = ['chest']) => applied(await call('combat.request', {
  kind: 'save', actorTokenId: null, targetTokenIds, ability, dc: 10, onSuccess: 'half', spell: { name: 'Fireball', slotLevel: 3 }, damage: { expression: '1d1+19', parts: [{ expression: '1d1+19', type: 'fire' }] },
}));
const put = (agent: typeof gmAgent, id: string, body: object) => agent.put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/${id}`).send(body);

beforeAll(async () => {
  const users = await Promise.all(['gm', 'player'].map((name) => createTestUser({ email: `obj-${name}-${runId}@test.mistwarden.local`, displayName: `Obj ${name}` })));
  [gmId, playerId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Obj ${runId}`, ownerId: gmId, vibeSettings: {}, status: 'ACTIVE', gameSystem: 'FIFTH_EDITION' } })).id;
  characterId = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Brann', gameSystem: 'FIFTH_EDITION', data: { characterName: 'Brann', level: 1 } } })).id;
  await prisma.campaignMembership.createMany({ data: [{ userId: gmId, campaignId, role: 'GM', characterIds: [] }, { userId: playerId, campaignId, role: 'PLAYER', characterIds: [characterId] }] });
  mapId = (await prisma.map.create({ data: { campaignId, name: 'Vault', imageUrl: '', baseLayerUrl: '', ...FRAME, annotations: [], tokens: [] } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  io = server.io;
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  gm.on('combat.event', (e: CombatEvent) => events.push(e));
  gm.on('effect.hook', (h: { text: string }) => hooks.push(h.text));
  gm.on('creature.reducedToZero', () => { kills += 1; });
  [gmAgent, playerAgent] = [request.agent(app), request.agent(app)];
  for (const [i, agent] of [gmAgent, playerAgent].entries()) expect((await agent.post('/api/auth/login').send({ email: users[i].email, password: TEST_PASSWORD })).status).toBe(200);
});

beforeEach(async () => {
  await prisma.mapArea.deleteMany({ where: { mapId } });
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto', attackDamage: 'auto' } } });
  await setTokens();
  events = [];
  hooks = [];
  kills = 0;
});

afterAll(async () => {
  gm?.disconnect();
  await server?.close();
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId] } } });
});

describe('writing it', () => {
  it('is stored on an object, refused on a creature, and gone once the token is one', async () => {
    const add = (body: object) => gmAgent.post(`/api/campaigns/${campaignId}/maps/${mapId}/tokens`).send({ name: 'Statue', position: { x: 1, y: 1 }, object: WOOD, ...body });
    const made = await add({ type: 'object' });
    expect(made.status).toBe(201);
    expect(made.body.token.object).toEqual(WOOD);
    expect((await add({ type: 'npc' })).status).toBe(400);
    expect((await put(gmAgent, 'orc', { object: WOOD })).status).toBe(400);
    expect(await token('orc')).not.toHaveProperty('object');
    expect((await put(gmAgent, 'crate', { object: { ...WOOD, ac: 12 } })).status).toBe(200);
    expect((await token('crate')).object).toEqual({ ...WOOD, ac: 12 });
    expect((await put(gmAgent, 'chest', { type: 'npc' })).status).toBe(200);
    expect(await token('chest')).not.toHaveProperty('object');
  });

  it('is the DM\'s alone, on a token the player controls too', async () => {
    await setTokens({}, { controlledBy: playerId });
    expect((await put(playerAgent, 'chest', { object: null })).status).toBe(403);
    expect((await token('chest')).object).toEqual(WOOD);
  });
});

describe('damage and Armor Class', () => {
  it('AC is its own, else its substance\'s, else the stat block\'s', async () => {
    expect(await armorClassOf(campaignId, await token('chest'))).toBe(15);
    expect(await armorClassOf(campaignId, await token('crate'))).toBe(10);
    await setTokens({ ac: 21 });
    expect(await armorClassOf(campaignId, await token('chest'))).toBe(21);
  });

  it('meets the threshold as one hit, its immunities left out', async () => {
    await setTokens({ damageThreshold: 10 });
    const below = await hit([{ amount: 9, type: 'slashing' }]);
    expect(below).toMatchObject({ ok: true, amount: 0, hp: { current: 100 } });
    expect(below.defense?.lines).toContain('Below damage threshold');
    expect(await hit([{ amount: 6, type: 'slashing' }, { amount: 4, type: 'fire' }])).toMatchObject({ amount: 10, hp: { current: 90 } });
    // SRD 5.1: poison it does not take does not count towards the threshold.
    expect(await hit([{ amount: 8, type: 'slashing' }, { amount: 5, type: 'poison' }])).toMatchObject({ amount: 0, hp: { current: 90 } });
    await setTokens();
    expect(await hit([{ amount: 8, type: 'slashing' }, { amount: 5, type: 'poison' }])).toMatchObject({ amount: 8, hp: { current: 92 } });
  });

  it('counts resistances first, and stands as sent where effects are by hand', async () => {
    await setTokens({ damageThreshold: 10 }, { statBlock: { ...statBlock, damageResistances: 'slashing' } });
    expect(await hit([{ amount: 18, type: 'slashing' }])).toMatchObject({ amount: 0 });
    expect(await hit([{ amount: 20, type: 'slashing' }])).toMatchObject({ amount: 10 });
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'manual' } } });
    expect(await hit([{ amount: 3, type: 'poison' }])).toMatchObject({ amount: 3, applied: false, hp: { current: 87 } });
  });

  it('an attack rolls against it and deals nothing below the threshold', async () => {
    await setTokens({ damageThreshold: 10 });
    const strike = (total: number, damage: number) => call('combat.request', { kind: 'attack', actorTokenId: 'orc', targetTokenId: 'chest', roll: { expression: `1d1+${total - 1}` }, damage: { expression: `1d1+${damage - 1}`, parts: [{ expression: `1d1+${damage - 1}`, type: 'slashing' }] } });
    const missed = await strike(14, 30);
    await until(() => events.some((e) => e.id === missed.eventId && e.targets[0].outcome === 'miss'), 'the miss');
    expect((await applied(await strike(16, 9))).targets[0]).toMatchObject({ outcome: 'hit', damage: { amount: 0, applied: true } });
    expect(await hp('chest')).toBe(100);
    await applied(await strike(16, 12));
    expect(await hp('chest')).toBe(88);
  });

  it('at 0 hit points asks no save, counts as nobody\'s kill and is worth no experience', async () => {
    expect(await hit([{ amount: 150, type: 'slashing' }], 'chest', { attackerCharacterId: characterId })).toMatchObject({ hp: { current: 0 } });
    // An object without a substance behaves as it did: its stat block's trait asks its save.
    await hit([{ amount: 150, type: 'slashing' }], 'crate', { attackerCharacterId: characterId });
    await until(() => hooks.length > 0, 'the crate\'s save');
    expect(hooks.every((h) => h.includes('Undead Fortitude'))).toBe(true);
    expect(hooks).toHaveLength(1);
    // Its kill is told, the chest's before it was not.
    await until(() => kills > 0, 'the crate\'s kill');
    expect(kills).toBe(1);
    const { tokens } = await pricedTokens(campaignId, ['chest', 'orc']);
    expect(tokens.map((t) => t.points)).toEqual([null, 200]);
    await setTokens({}, { hp: { current: 5, max: 100, temp: 0 } });
    expect((await save('dex')).targets[0]).not.toHaveProperty('consequences');
    expect(await hp('chest')).toBe(0);
  });
});

describe('saves', () => {
  it('fails Strength and Dexterity without a roll', async () => {
    const [target] = (await save('dex')).targets;
    expect(target).toMatchObject({ outcome: 'fail', automatic: [{ result: 'fail', reason: 'Object', hidden: true }], damage: { amount: 20 } });
    expect(target).not.toHaveProperty('roll');
    expect(await hp('chest')).toBe(80);
  });

  it('takes no condition from the spell it fails against, where an object without a substance does', async () => {
    // The other two fail their roll whatever it shows.
    const clumsy = readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).map((t) => ({ ...t, statBlock: { ...statBlock, savingThrows: { dex: -30 } } }));
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(clumsy) } });
    const asked = await call('combat.request', { kind: 'save', actorTokenId: null, targetTokenIds: ['chest', 'crate', 'orc'], ability: 'dex', dc: 30, spell: { name: 'Web', slotLevel: 2 } });
    const { targets } = await applied(asked);
    expect(targets.map((t) => t.outcome)).toEqual(['fail', 'fail', 'fail']);
    expect(targets.map((t) => t.consequences?.map((c) => c.kind))).toEqual([undefined, ['condition'], ['condition']]);
    expect(await prisma.activeEffect.findMany({ where: { campaignId }, select: { targetTokenId: true }, orderBy: { targetTokenId: 'asc' } })).toEqual([{ targetTokenId: 'crate' }, { targetTokenId: 'orc' }]);
  });

  it('is unaffected by another save, and asked of no player', async () => {
    await setTokens({}, { controlledBy: playerId });
    const [target] = (await save('con')).targets;
    expect(target.outcome).toBe('success');
    expect(target).not.toHaveProperty('damage');
    expect(await hp('chest')).toBe(100);
  });

  it('is rolled from the stat block for an object without a substance', async () => {
    const [target] = (await save('con', ['crate'])).targets;
    expect(target.roll).toBeDefined();
    expect(await hp('crate')).toBe(90);
  });
});

describe('damaging areas', () => {
  const area = async (data: object = {}) => {
    const at = tokenCentre({ position: { x: 5, y: 5 }, size: { width: 1, height: 1 } }, FRAME);
    return (await prisma.mapArea.create({ data: { mapId, authorId: gmId, audience: 'ALL', shape: 'sphere', anchorX: at.x, anchorY: at.y, angle: 0, sizeFt: 10, exact: true, element: 'none', animated: false, label: 'Blaze', effect: 'damage', damage: '7', damageType: 'fire', damageWhen: 'appear', ...data } })).id;
  };
  const appear = async (data?: object) => appearSaves(io, campaignId, await area(data));

  it('hit it only with `takesAreas`, and never an object without a substance', async () => {
    await appear();
    expect([await hp('chest'), await hp('crate')]).toEqual([100, 100]);
    await setTokens({ takesAreas: true });
    await appear();
    expect([await hp('chest'), await hp('crate')]).toEqual([93, 100]);
  });

  it('follow its saves, its threshold and give it no condition', async () => {
    await setTokens({ takesAreas: true });
    await appear({ saveAbility: 'dex', saveDc: 10, condition: 'restrained' });
    expect(await hp('chest')).toBe(93);
    await appear({ saveAbility: 'con', saveDc: 10 });
    expect(await hp('chest')).toBe(93);
    expect(await prisma.activeEffect.count({ where: { campaignId, targetTokenId: 'chest' } })).toBe(0);
    await setTokens({ takesAreas: true, damageThreshold: 10 });
    await appear();
    expect(await hp('chest')).toBe(100);
  });

  it('are neither auras nor areas that deal nothing', async () => {
    await setTokens({ takesAreas: true });
    const chest = await token('chest');
    expect(zoneTouches({ effect: 'damage', followTokenId: null, damage: '7' }, chest, undefined, new Map())).toBe(true);
    expect(zoneTouches({ effect: 'damage', followTokenId: 'orc', damage: '7' }, chest, await token('orc'), new Map())).toBe(false);
    expect(zoneTouches({ effect: 'slowed', followTokenId: null, damage: null }, chest, undefined, new Map())).toBe(false);
  });
});
