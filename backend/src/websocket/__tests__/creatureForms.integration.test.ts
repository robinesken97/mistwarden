// Added for Mistwarden on 2026-12-25.
/**
 * A stat block creature's forms (services/creatureCombat.ts) over the token events, on SRD 5.1 creatures word for word: the
 * vampire's bat and mist, the werebear's Large bear, their size on the map, what damage and saves mist meets, and what happens
 * at 0 hit points by damage and by hand. The leak sweep reads what players are sent.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma } from '../../config/database';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { VAMPIRE_FORMS, WEREBEAR } from '../../__tests__/helpers/srdCreatures';
import { readTokens, toJson } from '../../utils/prisma-json';
import { saveRoller } from '../../services/effectClock';
import { incapacitatedRefusal } from '../../services/turnEconomy';
import type { Token } from '../shared';

jest.setTimeout(30000);

const app = createTestApp();

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string;
let campaignId: string;
let mapId: string;
let gm: ClientSocket;
let agent: ReturnType<typeof request.agent>;
let toGm: string[] = [];
let states: Array<{ tokenId: string; creature: { form: { current: string | null } } }> = [];

const until = async (ok: () => boolean | Promise<boolean>, ms = 5000) => {
  const end = Date.now() + ms;
  while (!(await ok()) && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
};
type Reply = { ok: boolean; error?: string; amount?: number; hp?: { current: number }; creature?: { form: { current: string | null; unusable: unknown[] } } };
const call = (event: string, payload: object) => new Promise<Reply>((resolve) => { gm.emit(event, { mapId, ...payload }, resolve); });
/** Again where the whole file's changes in one second pass the ceiling of 20 (websocket/shared.ts). */
const form = async (tokenId: string, name: string | null): Promise<Reply> => {
  for (;;) {
    const reply = await call('token.creature.update', { tokenId, form: name });
    if (!reply.error?.startsWith('Too many')) return reply;
    await new Promise((r) => setTimeout(r, 200));
  }
};
const hit = (tokenId: string, amount: number, type: string, more: object = {}) => call('token.damage', { tokenId, parts: [{ amount, type }], ...more });
const tok = (id: string, statBlock: object, extra: object = {}) => ({
  id, name: id, imageUrl: '', position: { x: 4, y: 4 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0, conditions: [], metadata: {}, visible: true,
  controlledBy: null, characterId: null, type: 'npc', hp: { current: 144, max: 144, temp: 0 },
  statBlock: { ac: 16, speed: '30 ft.', abilities: { str: 18, dex: 18, con: 18, int: 17, wis: 15, cha: 18 }, savingThrows: { dex: 9 }, gameSystem: 'FIFTH_EDITION', ...statBlock }, ...extra,
});
const tokens = (vampire: object = {}, bear: object = {}) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([tok('vampire', VAMPIRE_FORMS, vampire), tok('bear', WEREBEAR, bear)]) } });
const token = async (id: string): Promise<Token> => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === id)!;
const said = () => toGm.filter((t) => t.includes('Misty Escape'));

beforeAll(async () => {
  const user = await createTestUser({ email: `forms-${runId}@test.mistwarden.local`, displayName: 'Forms' });
  gmId = user.id;
  campaignId = (await prisma.campaign.create({ data: { name: `Forms ${runId}`, ownerId: gmId, vibeSettings: {} } })).id;
  await prisma.campaignMembership.create({ data: { userId: gmId, campaignId, role: 'GM', characterIds: [] } });
  mapId = (await prisma.map.create({ data: { campaignId, name: 'Crypt', imageUrl: '', baseLayerUrl: '', width: 10, height: 10, gridSize: 50, annotations: [], tokens: toJson([]) } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  gm.on('effect.hook', (h: { text: string }) => toGm.push(h.text));
  gm.on('token.creature.state', (s: (typeof states)[number]) => states.push(s));
  agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
});

beforeEach(async () => {
  await prisma.campaign.update({ where: { id: campaignId }, data: { automation: {} } });
  await tokens();
  toGm = [];
  states = [];
});

afterAll(async () => {
  gm?.disconnect();
  await server?.close();
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: gmId } });
});

describe('a change of form', () => {
  it('sets the size the trait gives and brings the true one back, the name and picture left alone', async () => {
    expect(await form('vampire', 'bat')).toMatchObject({ ok: true, creature: { form: { current: 'bat' } } });
    expect(await token('vampire')).toMatchObject({ name: 'vampire', imageUrl: '', size: { width: 0.5, height: 0.5 }, position: { x: 4, y: 4 }, creatureState: { form: { name: 'bat', size: { width: 1, height: 1 } } } });
    expect(await form('vampire', 'mist')).toMatchObject({ ok: true });
    expect((await token('vampire')).size).toEqual({ width: 1, height: 1 });
    expect(await form('vampire', null)).toMatchObject({ ok: true, creature: { form: { current: null, unusable: [] } } });
    const back = await token('vampire');
    expect(back.size).toEqual({ width: 1, height: 1 });
    expect(back.creatureState).toBeUndefined();
  });

  it('keeps a Large bear on the map, and a creature moved as a bat on the grid once it is itself', async () => {
    await tokens({ position: { x: 5.5, y: 5.5 }, size: { width: 0.5, height: 0.5 }, creatureState: { form: { name: 'bat', size: { width: 1, height: 1 } } } }, { position: { x: 9, y: 9 } });
    expect(await form('bear', 'bear')).toMatchObject({ ok: true });
    expect(await token('bear')).toMatchObject({ size: { width: 2, height: 2 }, position: { x: 8, y: 8 } });
    expect(await form('vampire', null)).toMatchObject({ ok: true });
    expect(await token('vampire')).toMatchObject({ size: { width: 1, height: 1 }, position: { x: 6, y: 6 } });
  });

  it('is refused for a form the trait does not name', async () => {
    expect(await form('vampire', 'wolf')).toEqual({ ok: false, error: 'The stat block names no form "wolf"' });
    expect((await token('vampire')).creatureState).toBeUndefined();
  });

  it('goes with the map\'s scale and back to the true size on a copy', async () => {
    await form('bear', 'bear');
    expect((await agent.put(`/api/campaigns/${campaignId}/maps/${mapId}`).send({ feetPerSquare: 10 })).status).toBe(200);
    expect(await token('bear')).toMatchObject({ size: { width: 1, height: 1 }, creatureState: { form: { size: { width: 0.5, height: 0.5 } } } });
    expect((await agent.put(`/api/campaigns/${campaignId}/maps/${mapId}`).send({ feetPerSquare: 5 })).status).toBe(200);
    const copy = await agent.post(`/api/campaigns/${campaignId}/maps/${mapId}/duplicate`).send({});
    expect(copy.status).toBe(201);
    const copied = readTokens((await prisma.map.findUniqueOrThrow({ where: { id: copy.body.map.id } })).tokens).find((t) => t.name === 'bear')!;
    expect(copied.size).toEqual({ width: 1, height: 1 });
    expect(copied).not.toHaveProperty('creatureState');
    expect((await token('bear')).size).toEqual({ width: 2, height: 2 });
  });
});

describe('a form under an effect that changes the size', () => {
  // Without the map these other events name.
  const plain = (event: string, payload: object) => new Promise<{ applied: string[] }>((resolve) => { gm.emit(event, payload, resolve); });
  const grow = async () => (await plain('effect.apply', { targets: [{ tokenId: 'bear' }], effect: { name: 'Test Growth', source: { kind: 'spell', name: 'Test Growth' }, modifiers: [{ kind: 'size', steps: 1 }] } })).applied[0];
  const isSide = async (side: number) => {
    await until(async () => (await token('bear')).size.width === side);
    expect((await token('bear')).size).toEqual({ width: side, height: side });
  };
  const scale = async (feetPerSquare: number) => expect((await agent.put(`/api/campaigns/${campaignId}/maps/${mapId}`).send({ feetPerSquare })).status).toBe(200);
  afterEach(() => prisma.activeEffect.deleteMany({ where: { campaignId } }));

  it.each(['by choice', 'by damage'])('is the true size again where the effect ended during the form (%s)', async (how) => {
    const id = await grow();
    await isSide(2);
    expect(await form('bear', 'bear')).toMatchObject({ ok: true });
    await isSide(3);
    await plain('effect.end', { id });
    await isSide(2);
    await (how === 'by choice' ? form('bear', null) : hit('bear', 200, 'fire'));
    await isSide(1);
  });

  it.each(['by choice', 'by damage'])('is enlarged still where the form ended first (%s)', async (how) => {
    await form('bear', 'bear');
    const id = await grow();
    await isSide(3);
    await (how === 'by choice' ? form('bear', null) : hit('bear', 200, 'fire'));
    await isSide(2);
    await plain('effect.end', { id });
    await isSide(1);
  });

  it('goes with the map\'s scale, and ends at the true size of the new one', async () => {
    const id = await grow();
    await isSide(2);
    await scale(10);
    await isSide(1);
    await plain('effect.end', { id });
    await isSide(0.5);
    await scale(5);
    await isSide(1);
  });
});

describe('an edit of the token in a form', () => {
  const put = (body: object) => agent.put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/bear`).send(body);
  const plainBlock = { ac: 11, speed: '30 ft.', abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } };

  it.each([['replaced', plainBlock], ['removed', null]])('brings the true size back where the stat block is %s', async (_how, statBlock) => {
    await form('bear', 'bear');
    // The editor sends the size along as it stands.
    expect((await put({ statBlock, size: { width: 2, height: 2 } })).status).toBe(200);
    const bear = await token('bear');
    expect(bear.size).toEqual({ width: 1, height: 1 });
    expect(bear.creatureState ?? null).toBeNull();
  });

  it('keeps the form where the new block still names it, and a new size the edit gives', async () => {
    await form('bear', 'bear');
    const block = (await token('bear')).statBlock!;
    expect((await put({ statBlock: { ...block, ac: 12 } })).status).toBe(200);
    expect(await token('bear')).toMatchObject({ size: { width: 2, height: 2 }, creatureState: { form: { name: 'bear' } } });
    expect((await put({ statBlock: null, size: { width: 3, height: 3 } })).status).toBe(200);
    expect((await token('bear')).size).toEqual({ width: 3, height: 3 });
  });
});

describe('mist', () => {
  beforeEach(async () => { await form('vampire', 'mist'); });

  it('takes no nonmagical damage but that of sunlight, and magical damage as ever', async () => {
    expect(await hit('vampire', 10, 'slashing')).toMatchObject({ ok: true, amount: 0, hp: { current: 144 } });
    expect(await hit('vampire', 10, 'slashing', { magical: true })).toMatchObject({ amount: 10, hp: { current: 134 } });
    expect(await call('undead.weakness', { tokenId: 'vampire', weakness: 'sunlight' })).toMatchObject({ ok: true, damage: { amount: 20, type: 'radiant' } });
    expect(await call('undead.weakness', { tokenId: 'vampire', weakness: 'runningWater' })).toMatchObject({ ok: true, damage: { amount: 0, type: 'acid' } });
    expect((await token('vampire')).hp?.current).toBe(114);
  });

  it('saves with advantage on Strength, Dexterity and Constitution alone, and takes no actions', async () => {
    const mode = async (ability: 'str' | 'dex' | 'con' | 'wis') => (await saveRoller(campaignId, { targetCharacterId: null, targetTokenId: 'vampire' }, ability))?.mode.mode;
    expect(await Promise.all([mode('str'), mode('dex'), mode('con'), mode('wis')])).toEqual(['advantage', 'advantage', 'advantage', 'normal']);
    expect(await incapacitatedRefusal(campaignId, 'GM', await token('vampire'))).toEqual({ warning: 'In mist form: no actions' });
    expect(await incapacitatedRefusal(campaignId, 'PLAYER', await token('vampire'))).toEqual({ refusal: 'It cannot act now' });
    await form('vampire', null);
    expect(await mode('dex')).toBe('normal');
  });
});

describe('at 0 hit points', () => {
  it('a bear is itself again, by damage and by hand', async () => {
    await form('bear', 'bear');
    expect(await hit('bear', 200, 'fire')).toMatchObject({ ok: true, hp: { current: 0 } });
    expect(await token('bear')).toMatchObject({ size: { width: 1, height: 1 }, creatureState: { damagedBy: ['fire'] } });
    expect((await token('bear')).creatureState).not.toHaveProperty('form');
    await until(() => states.at(-1)?.creature.form.current === null);
    expect(states.at(-1)).toMatchObject({ tokenId: 'bear', creature: { form: { current: null } } });
    await tokens();
    await form('bear', 'hybrid');
    expect((await agent.put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/bear`).send({ hp: { current: 0, max: 144, temp: 0 } })).status).toBe(200);
    expect((await token('bear')).size).toEqual({ width: 1, height: 1 });
    expect(said()).toEqual([]);
  });

  it.each(['auto', 'suggest', 'manual'])('asks the GM about Misty Escape in %s, and mist chosen then stays', async (effects) => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects } } });
    await form('vampire', 'bat');
    expect(await hit('vampire', 200, 'fire', { magical: true })).toMatchObject({ ok: true, hp: { current: 0 } });
    expect(await token('vampire')).toMatchObject({ size: { width: 1, height: 1 } });
    await until(() => said().length > 0);
    expect(said()).toEqual([expect.stringMatching(/choose Mist on its card.*can't revert.*within 2 hours/)]);
    expect(await form('vampire', 'mist')).toMatchObject({ ok: true });
    await hit('vampire', 5, 'fire', { magical: true });
    expect((await token('vampire')).creatureState).toMatchObject({ form: { name: 'mist' } });
    expect(said()).toHaveLength(1);
  });

  it('mist brought to 0 stays mist, and the GM is told so', async () => {
    await form('vampire', 'mist');
    await hit('vampire', 200, 'fire', { magical: true });
    await until(() => said().length > 0);
    expect(said()).toEqual([expect.stringContaining('mist already')]);
    expect((await token('vampire')).creatureState).toMatchObject({ form: { name: 'mist' } });
  });
});
