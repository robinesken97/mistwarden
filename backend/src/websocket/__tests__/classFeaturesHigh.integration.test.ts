// Added for Mistwarden on 2026-12-25.
/**
 * SRD 5.1 class features from 11th level on that the server works out, over real sockets:
 *
 * - Relentless Rage: the save against 0 hit points, its DC until a rest, by hand under suggest and manual.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { cleanupUsers, createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { getBlankCharacterTemplate } from '../../validators/game-systems';
import { toJson } from '../../utils/prisma-json';
import type { CombatEvent } from '../../utils/rules/effects/combatEvent';
import { clearState } from '../initiativeState';

jest.setTimeout(40000);

type Extra = Record<string, unknown>;
type Answer = { ok: boolean; error?: string };
const app = createTestApp();
const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string, playerId: string, campaignId: string, mapId: string, heroId: string, friendId: string;
let gm: ClientSocket, player: ClientSocket;
let http: ReturnType<typeof request.agent>;
const events: CombatEvent[] = [];
const seenByPlayer: string[] = [];

const blank = getBlankCharacterTemplate('FIFTH_EDITION' as never) as Extra;
const stat = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });
const sheet = (name: string, level: number, extra: Extra = {}) => ({
  ...blank, characterName: 'Vela', class: name, level, classes: [{ name, level }], proficiencyBonus: 4, hp: { current: 40, maximum: 40, temporary: 0 }, conditions: [], activeEffects: [],
  stats: { strength: stat(14), dexterity: stat(16), constitution: stat(12), intelligence: stat(10), wisdom: stat(14), charisma: stat(18) }, ...extra,
});
const store = (data: Extra, id = heroId) => prisma.character.update({ where: { id }, data: { data: toJson(data) } });
const call = async (socket: ClientSocket, event: string, payload: unknown): Promise<Answer> => {
  const answer = await socket.timeout(10000).emitWithAck(event, payload) as Answer;
  if (!answer.error?.startsWith('Too many')) return answer;
  await new Promise((r) => setTimeout(r, 1000));
  return call(socket, event, payload);
};
const tok = (id: string, x: number, extra: Extra = {}) => ({
  id, name: id, imageUrl: '', position: { x, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0, conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', ...extra,
});

beforeAll(async () => {
  const [g, p] = [await createTestUser({ email: `classhigh-gm-${runId}@test.mistwarden.local` }), await createTestUser({ email: `classhigh-p-${runId}@test.mistwarden.local` })];
  [gmId, playerId] = [g.id, p.id];
  http = request.agent(app);
  expect((await http.post('/api/auth/login').send({ email: p.email, password: TEST_PASSWORD })).status).toBe(200);
  campaignId = (await prisma.campaign.create({ data: { name: `High features ${runId}`, ownerId: gmId, vibeSettings: {}, gameSystem: 'FIFTH_EDITION', status: 'ACTIVE' } })).id;
  const make = async (name: string) => (await prisma.character.create({ data: { userId: playerId, campaignId, name, gameSystem: 'FIFTH_EDITION', data: toJson(sheet('Fighter', 3)) } })).id;
  [heroId, friendId] = [await make('Vela'), await make('Tam')];
  await prisma.campaignMembership.createMany({ data: [{ userId: gmId, campaignId, role: 'GM', characterIds: [] }, { userId: playerId, campaignId, role: 'PLAYER', characterIds: [heroId, friendId] }] });
  mapId = (await prisma.map.create({ data: { campaignId, name: 'Yard', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 30, height: 10, gridSize: 50, fogEnabled: false, annotations: [], tokens: [] } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
  gm.on('combat.event', (e: CombatEvent) => { events.push(e); });
  player.onAny((event: string, payload: unknown) => { seenByPlayer.push(JSON.stringify([event, payload])); });
});

beforeEach(async () => {
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto', attackDamage: 'suggest' } } });
  await store(sheet('Fighter', 3), friendId);
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([
    tok('hero', 1, { characterId: heroId, controlledBy: playerId, type: 'player' }),
    tok('friend', 5, { characterId: friendId, controlledBy: playerId, type: 'player' }),
    tok('orc', 2, { disposition: 'hostile', hp: { current: 60, max: 60, temp: 0 }, statBlock: { ac: 15 } }),
  ]) } });
  events.length = 0;
  seenByPlayer.length = 0;
});

afterAll(async () => {
  gm?.disconnect();
  player?.disconnect();
  await server?.close();
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.spellTemplate.deleteMany({ where: { campaignId } });
  await prisma.campaign.delete({ where: { id: campaignId } });
  await cleanupUsers([gmId, playerId]);
});

describe('Relentless Rage (SRD 5.1)', () => {
  type Stored = { hp: { current: number }; featuresAndTraits?: Array<{ uses?: { used: number } }>; zeroHpSaves?: Record<string, number>; deathSaves?: { failures: number } };
  const stats = Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((k) => [k, stat(10)]));
  const barbarian = (over: object = {}) => ({
    ...sheet('Barbarian', 11), hp: { current: 10, maximum: 30, temporary: 0 }, stats, savingThrows: {},
    activeEffects: [{ id: 'r', name: 'Rage', until: 'manual' }], ...over,
  });
  const now = async () => (await prisma.character.findUniqueOrThrow({ where: { id: heroId } })).data as unknown as Stored;
  /** A hit of `amount` with every d20 showing `face`; what is stored after it, the saves rolled and what the player is told. */
  const hurt = async (amount: number, face: number, over: object | null = {}, mode?: string) => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: mode ? { deathSaves: mode } : {}, rules: {} } });
    if (over) await prisma.character.update({ where: { id: heroId }, data: { data: toJson(barbarian(over)) } });
    await prisma.diceRoll.deleteMany({ where: { campaignId } });
    seenByPlayer.length = 0;
    const random = jest.spyOn(Math, 'random').mockReturnValue((face - 0.5) / 20);
    expect(await call(gm, 'character.hp.update', { characterId: heroId, delta: -amount })).toMatchObject({ ok: true });
    await new Promise((r) => setTimeout(r, 150));
    random.mockRestore();
    const told = seenByPlayer.map((t) => JSON.parse(t) as [string, { text: string }]).filter(([e]) => e === 'effect.hook').map(([, p]) => p.text).filter((t) => t.startsWith('Relentless'));
    const { hp, zeroHpSaves, featuresAndTraits } = await now();
    return { hp: hp.current, saves: zeroHpSaves, used: featuresAndTraits?.[0]?.uses?.used, rolls: (await prisma.diceRoll.findMany({ where: { campaignId } })).map((r) => r.purpose), told };
  };
  const ENDURANCE = { featuresAndTraits: [{ name: 'Relentless Endurance', uses: { max: 1, used: 0, recharge: 'long' } }] };
  const SAVE = 'Constitution Save (Relentless Rage)';
  afterAll(() => prisma.campaign.update({ where: { id: campaignId }, data: { automation: {} } }));

  it('stands at 1 hit point on a save against DC 10, and 5 more each time until a rest', async () => {
    expect(await hurt(10, 10)).toEqual({ hp: 1, saves: { 'Relentless Rage': 1 }, used: undefined, rolls: [SAVE], told: ['Relentless Rage: 1 hit point instead of 0'] });
    // DC 15 now: 14 is not enough, and the failure counts as well.
    expect(await hurt(1, 14, null)).toMatchObject({ hp: 0, saves: { 'Relentless Rage': 2 }, rolls: [SAVE], told: [] });
    expect(await hurt(10, 19, { zeroHpSaves: { 'Relentless Rage': 2 } })).toMatchObject({ hp: 0, saves: { 'Relentless Rage': 3 } });
    expect(await hurt(10, 20, { zeroHpSaves: { 'Relentless Rage': 2 } })).toMatchObject({ hp: 1, saves: { 'Relentless Rage': 3 } });
  });

  it('adds the Constitution save, and counts a rage the table put on', async () => {
    expect(await hurt(10, 6, { savingThrows: { constitution: { proficient: true, bonus: 4 } } })).toMatchObject({ hp: 1 });
    await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: heroId, effect: toJson({ name: 'Rage', source: { kind: 'feature', name: 'Rage' }, modifiers: [], inState: { key: 'rage' } }) } });
    expect(await hurt(10, 10, { activeEffects: [] })).toMatchObject({ hp: 1 });
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
  });

  it('is one save however often it is listed, by the class or by hand', async () => {
    const twice = { featuresAndTraits: ['Relentless Rage', 'Relentless Rage'].map((name) => ({ name, description: '' })) };
    expect(await hurt(10, 10, twice)).toMatchObject({ hp: 1, saves: { 'Relentless Rage': 1 }, rolls: [SAVE] });
  });

  it.each<[string, number, object]>([
    ['no rage', 10, { activeEffects: [] }],
    ['barbarian level 10, another class beside it', 10, { classes: [{ name: 'Barbarian', level: 10 }, { name: 'Fighter', level: 5 }] }],
    ['a blow that kills outright', 40, {}],
    ['damage that leaves a hit point', 9, {}],
    ['damage at 0', 5, { hp: { current: 0, maximum: 30, temporary: 0 } }],
  ])('asks no save for %s', async (_what, amount, over) => {
    expect(await hurt(amount, 20, over)).toMatchObject({ saves: undefined, rolls: [], told: [] });
  });

  it('comes before Relentless Endurance, which is spent only where the save fails', async () => {
    expect(await hurt(10, 10, ENDURANCE)).toMatchObject({ hp: 1, used: 0 });
    expect(await hurt(10, 9, ENDURANCE)).toMatchObject({ hp: 1, used: 1, saves: { 'Relentless Rage': 1 }, told: ['Relentless Endurance: 1 hit point instead of 0, used until a long rest'] });
  });

  it.each(['suggest', 'manual'])('is only said under %s: nothing is rolled or counted', async (mode) => {
    expect(await hurt(10, 20, { zeroHpSaves: { 'Relentless Rage': 1 } }, mode)).toEqual({
      hp: 0, saves: { 'Relentless Rage': 1 }, used: undefined, rolls: [], told: ['Relentless Rage: a Constitution saving throw, DC 15, may keep it at 1 hit point instead of 0'],
    });
  });
});
