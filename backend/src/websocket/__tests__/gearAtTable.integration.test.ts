// Added for Mistwarden on 2027-01-01.
/**
 * What players do with their gear at the table (`item.use`, services/itemUse.ts): a healing potion given to another
 * creature, and a torch, candle or lamp lit and put out, which burns down as time passes (services/timePassing.ts).
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { RateLimiter } from '../shared';
import { readTokens, toJson } from '../../utils/prisma-json';
import { clearState, getState, setState } from '../initiativeState';
import * as damage from '../handlers/damage';
import { createTestApp } from '../../__tests__/helpers/test-app';

jest.setTimeout(30000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string, annaId: string, benId: string, campaignId: string, mapId: string, anna: string, ben: string, fallen: string;
let gm: ClientSocket, annaSocket: ClientSocket, benSocket: ClientSocket;
const hooks: Record<'gm' | 'anna' | 'ben', Array<Record<string, unknown> & { text: string }>> = { gm: [], anna: [], ben: [] };

const realHeal = damage.healToken;

type Answer = Record<string, unknown> & { ok: boolean; error?: string };
type Row = Record<string, unknown> & { name: string };
type Sheet = { inventory: Row[]; hp: { current: number }; deathSaves: unknown };
const POTION: Row = { name: 'Potion of Healing', quantity: 2, useRoll: '2d4+2', heals: true };
const sheet = (name: string, more: Record<string, unknown> = {}) => ({
  characterName: name, class: 'Fighter', level: 3, race: 'Human', proficiencyBonus: 2,
  stats: Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((a) => [a, { score: 10, modifier: 0 }])), armorClass: 12, hp: { current: 20, maximum: 30, temporary: 0 }, deathSaves: { successes: 0, failures: 0 }, inventory: [], ...more,
});
const dying = { hp: { current: 0, maximum: 30, temporary: 0 }, deathSaves: { successes: 1, failures: 2 } };
const token = (id: string, x: number, more: Record<string, unknown> = {}) => ({
  id, name: id, imageUrl: '', position: { x, y: 4 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0, conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', hp: null, ...more,
});
const use = (socket: ClientSocket, characterId: string, more: Record<string, unknown> = {}) => new Promise<Answer>((resolve) => { socket.emit('item.use', { characterId, itemIndex: 0, ...more }, resolve); });
const read = async (id: string) => (await prisma.character.findUniqueOrThrow({ where: { id } })).data as unknown as Sheet;
const write = (id: string, data: object) => prisma.character.update({ where: { id }, data: { data: toJson(data) } });
const tokens = async () => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens);
const tokenOf = async (id: string) => (await tokens()).find((t) => t.id === id)!;
const change = async (id: string, more: object) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson((await tokens()).map((t) => (t.id === id ? { ...t, ...more } : t))) } });
const automation = (value: Record<string, string>) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: value } });
const fight = (id: string, characterId: string) => setState(campaignId, {
  active: true, round: 1, currentTokenId: id, combatants: [{ tokenId: id, mapId, name: id, imageUrl: '', initiative: 10, hp: null, type: 'player', disposition: null, characterId }],
});
const actionUsed = () => !!getState(campaignId).combatants[0].economy?.action;

beforeAll(async () => {
  [gmId, annaId, benId] = (await Promise.all(['gm', 'anna', 'ben'].map((name) =>
    createTestUser({ email: `gear-${name}-${runId}@test.mistwarden.local`, displayName: `Gear ${name}` })))).map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Gear ${runId}`, ownerId: gmId, vibeSettings: {}, status: 'ACTIVE', gameSystem: 'FIFTH_EDITION' } })).id;
  const made = async (userId: string, name: string) => (await prisma.character.create({ data: { userId, campaignId, name, gameSystem: 'FIFTH_EDITION', data: toJson(sheet(name)) } })).id;
  [anna, ben, fallen] = [await made(annaId, 'Anna'), await made(benId, 'Ben'), await made(gmId, 'Fallen')];
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] }, { userId: annaId, campaignId, role: 'PLAYER', characterIds: [anna] }, { userId: benId, campaignId, role: 'PLAYER', characterIds: [ben] },
  ] });
  mapId = (await prisma.map.create({ data: { campaignId, name: 'Hall', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 20, gridSize: 50, annotations: [], tokens: [], fogEnabled: false } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  annaSocket = await server.connectAndAuth(await server.loginAs(annaId), campaignId);
  benSocket = await server.connectAndAuth(await server.loginAs(benId), campaignId);
  for (const [who, socket] of [['gm', gm], ['anna', annaSocket], ['ben', benSocket]] as const) socket.on('effect.hook', (p) => hooks[who].push(p));
});

beforeEach(async () => {
  jest.spyOn(RateLimiter.prototype, 'checkAll').mockReturnValue(true);
  clearState(campaignId);
  await automation({});
  await prisma.timeClock.deleteMany({ where: { campaignId } });
  await write(anna, sheet('Anna', { inventory: [POTION] }));
  await write(ben, sheet('Ben', { inventory: [POTION] }));
  await write(fallen, sheet('Fallen', dying));
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([
    token('annaTok', 4, { characterId: anna, controlledBy: annaId, type: 'player' }), token('fallenTok', 5, { characterId: fallen }), token('benTok', 6, { characterId: ben, controlledBy: benId, type: 'player' }),
    token('guard', 3, { hp: { current: 0, max: 30, temp: 0 } }), token('far', 10, { hp: { current: 1, max: 30, temp: 0 } }), token('hidden', 3, { visible: false, hp: { current: 1, max: 30, temp: 0 } }), token('plain', 3),
  ]) } });
  for (const who of ['gm', 'anna', 'ben'] as const) hooks[who].length = 0;
});

afterAll(async () => {
  for (const socket of [gm, annaSocket, benSocket]) socket?.disconnect();
  await server?.close();
  clearState(campaignId);
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, annaId, benId] } } });
});

describe('a healing potion given to another creature', () => {
  it('wakes a dying character and is used up', async () => {
    const answer = await use(annaSocket, anna, { targetTokenId: 'fallenTok' });
    expect(answer).toEqual({ ok: true, item: 'healingPotion', done: true, spent: true, left: 1, rolled: expect.any(Number) });
    expect(answer.rolled).toBeGreaterThanOrEqual(4);
    expect(answer.rolled).toBeLessThanOrEqual(10);
    expect(await read(fallen)).toMatchObject({ hp: { current: answer.rolled }, deathSaves: { successes: 0, failures: 0 } });
    expect((await read(anna)).inventory).toEqual([{ ...POTION, quantity: 1 }]);
    expect(await prisma.diceRoll.findFirst({ where: { campaignId }, orderBy: { rolledAt: 'desc' } })).toMatchObject({ kind: 'heal', result: answer.rolled });
  });

  it('heals a token without a sheet, and the giver itself where nobody is named', async () => {
    expect(await use(annaSocket, anna, { targetTokenId: 'guard', typed: { total: 7 } })).toEqual({ ok: true, item: 'healingPotion', done: true, spent: true, left: 1, rolled: 7 });
    expect((await tokenOf('guard')).hp).toMatchObject({ current: 7 });
    expect(await use(annaSocket, anna, { typed: { total: 6 } })).toMatchObject({ ok: true, left: 0, rolled: 6, healed: 6 });
    expect(await read(anna)).toMatchObject({ hp: { current: 26 }, inventory: [] });
  });

  it('takes the typed total as it is, and refuses one the dice cannot show', async () => {
    expect(await use(annaSocket, anna, { targetTokenId: 'fallenTok', typed: { total: 11 } })).toEqual({ ok: false, error: 'Potion of Healing gives 4 to 10' });
    expect((await read(anna)).inventory).toEqual([POTION]);
    expect(await use(annaSocket, anna, { targetTokenId: 'fallenTok', typed: { total: 9 } })).toMatchObject({ ok: true, rolled: 9 });
    expect((await read(fallen)).hp.current).toBe(9);
  });

  it('is refused out of reach and on a creature the player is not sent; nothing is used up', async () => {
    expect(await use(annaSocket, anna, { targetTokenId: 'far' })).toEqual({ ok: false, error: 'Stand within 5 feet of the creature to give it the potion' });
    expect(await use(annaSocket, anna, { targetTokenId: 'hidden' })).toEqual(await use(annaSocket, anna, { targetTokenId: 'no-such-token' }));
    expect((await read(anna)).inventory).toEqual([POTION]);
    expect(await use(gm, anna, { targetTokenId: 'far', typed: { total: 5 } })).toMatchObject({ ok: true, healed: 5, warning: expect.stringContaining('5 feet') });
  });

  it('heals once for each of two given at once, and once for one sent twice', async () => {
    const [one, two] = await Promise.all([use(annaSocket, anna, { targetTokenId: 'fallenTok', typed: { total: 5 } }), use(benSocket, ben, { targetTokenId: 'fallenTok', typed: { total: 8 } })]);
    expect([one.ok, two.ok]).toEqual([true, true]);
    expect((await read(fallen)).hp.current).toBe(13);
    const requestId = randomUUID();
    await Promise.all([1, 2].map(() => use(annaSocket, anna, { targetTokenId: 'fallenTok', typed: { total: 4 }, requestId })));
    expect((await read(fallen)).hp.current).toBe(17);
    expect((await read(anna)).inventory).toEqual([]);
  });

  it('gives the last one once, however many ask at once', async () => {
    await write(anna, sheet('Anna', { inventory: [{ ...POTION, quantity: 1 }] }));
    const answers = await Promise.all([1, 2, 3].map(() => use(annaSocket, anna, { targetTokenId: 'fallenTok', typed: { total: 5 } })));
    expect(answers.filter((a) => a.ok)).toHaveLength(1);
    expect((await read(fallen)).hp.current).toBe(5);
  });

  it('takes the action in a fight, never the bonus action, and is refused where it is used', async () => {
    fight('annaTok', anna);
    expect(await use(annaSocket, anna, { targetTokenId: 'far' })).toMatchObject({ ok: false });
    expect(actionUsed()).toBe(false);
    expect(await use(annaSocket, anna, { targetTokenId: 'fallenTok', slot: 'bonus' })).toEqual({ ok: false, error: 'A potion takes the action' });
    expect(await use(annaSocket, anna, { targetTokenId: 'fallenTok' })).toMatchObject({ ok: true });
    expect(actionUsed()).toBe(true);
    await automation({ standardActions: 'auto' });
    expect(await use(annaSocket, anna, { targetTokenId: 'fallenTok' })).toMatchObject({ ok: false });
    expect((await read(anna)).inventory).toEqual([{ ...POTION, quantity: 1 }]);
  });

  it('is counted by hand under manual', async () => {
    await automation({ ammoCharges: 'manual' });
    expect(await use(annaSocket, anna, { targetTokenId: 'fallenTok', typed: { total: 5 } })).toMatchObject({ ok: true, done: true, spent: false, left: 2 });
    expect((await read(fallen)).hp.current).toBe(5);
  });

  it('tells the player no more of a dead creature or one without hit points than of another; the DM is told', async () => {
    await write(fallen, sheet('Fallen', { ...dying, deathSaves: { successes: 0, failures: 3 } }));
    const plain = { ok: true, item: 'healingPotion', done: true, spent: true, rolled: 5 };
    expect(await use(annaSocket, anna, { targetTokenId: 'fallenTok', typed: { total: 5 } })).toEqual({ ...plain, left: 1 });
    expect(await use(annaSocket, anna, { targetTokenId: 'plain', typed: { total: 5 } })).toEqual({ ...plain, left: 0 });
    expect((await read(fallen)).hp.current).toBe(0);
    expect(hooks.gm).toHaveLength(2);
    expect(hooks.gm[1].text).toBe('Potion of Healing: plain regains 5 hit points. Apply it by hand.');
    expect(hooks.anna).toEqual([]);
  });
});

describe('a potion whose healing was written before something failed', () => {
  it('is not given back, and heals once', async () => {
    const spy = jest.spyOn(damage, 'healToken').mockImplementationOnce(async (...args) => { await realHeal(...args); throw new Error('boom'); });
    try {
      expect(await use(annaSocket, anna, { targetTokenId: 'guard', typed: { total: 7 } })).toMatchObject({ ok: true, spent: true, left: 1, rolled: 7 });
    } finally {
      spy.mockRestore();
    }
    expect((await tokenOf('guard')).hp).toMatchObject({ current: 7 });
    expect((await read(anna)).inventory).toEqual([{ ...POTION, quantity: 1 }]);
  });
});

describe('a torch, a candle and a lamp', () => {
  const GEAR: Row[] = [{ name: 'Torch', quantity: 2 }, { name: 'Candle', quantity: 1 }, { name: 'Lamp', quantity: 1 }, { name: 'Oil (flask)', quantity: 1 }];
  const light = (itemIndex: number, mode: string, socket = annaSocket) => use(socket, anna, { itemIndex, light: mode });
  const on = async () => (await tokenOf('annaTok')).light;
  const names = async () => (await read(anna)).inventory.map((r) => `${r.quantity} ${r.name}`);
  const pass = async (minutes: number) => {
    for (const who of ['gm', 'anna', 'ben'] as const) hooks[who].length = 0;
    expect(await gm.timeout(20000).emitWithAck('time.pass', { minutes })).toMatchObject({ ok: true });
    for (const socket of [annaSocket, benSocket]) await new Promise((resolve) => { socket.emit('effects.request_state'); socket.once('effects.state', resolve); });
    return { gm: hooks.gm.map((h) => h.text), anna: hooks.anna.map((h) => h.text), ben: hooks.ben.map((h) => h.text) };
  };

  beforeEach(() => write(anna, sheet('Anna', { inventory: GEAR })));

  it('light the token of who carries them, and are put out', async () => {
    for (const [index, item, brightRadius, dimRadius] of [[0, 'torch', 4, 8], [1, 'candle', 1, 2], [2, 'lamp', 3, 9]] as const) {
      expect(await light(index, 'lit')).toMatchObject({ ok: true, item, done: true, spent: false });
      expect(await on()).toEqual({ brightRadius, dimRadius, color: '#ffcc66', enabled: true });
    }
    // The lamp burns now, so the torch has nothing to put out.
    expect(await light(0, 'out')).toEqual({ ok: false, error: 'Torch is not lit' });
    expect(await light(2, 'out')).toMatchObject({ ok: true });
    expect(await on()).toMatchObject({ enabled: false });
    expect(await light(0, 'hooded')).toEqual({ ok: false, error: 'Torch has no hood: light it or put it out' });
    expect(await names()).toEqual(['2 Torch', '1 Candle', '1 Lamp', '1 Oil (flask)']);
  });

  it('burns for its hour over several lightings, tells the holder and the DM before it goes out and as it does, and is used up', async () => {
    await light(0, 'lit');
    expect(await pass(30)).toEqual({ gm: [], anna: [], ben: [] });
    await light(0, 'out');
    expect(await pass(600)).toEqual({ gm: [], anna: [], ben: [] });
    await light(0, 'lit');
    const soon = 'Anna: the torch goes out in 8 minutes.';
    expect(await pass(22)).toEqual({ gm: [soon], anna: [soon], ben: [] });
    expect(hooks.anna[0]).toMatchObject({ burning: { characterId: anna, gear: 'torch', minutesLeft: 8 } });
    expect(await pass(3)).toEqual({ gm: [], anna: [], ben: [] });
    const out = 'Anna: the torch has burned out.';
    expect(await pass(5)).toEqual({ gm: [out], anna: [out], ben: [] });
    expect(await on()).toMatchObject({ enabled: false });
    expect(await names()).toEqual(['1 Torch', '1 Candle', '1 Lamp', '1 Oil (flask)']);
    // The next one is a fresh one.
    await light(0, 'lit');
    expect(await pass(30)).toEqual({ gm: [], anna: [], ben: [] });
  });

  it('keeps what a torch burned while a candle was lit in between', async () => {
    await light(0, 'lit');
    await pass(40);
    await light(1, 'lit');
    await pass(10);
    await light(0, 'lit');
    expect((await pass(20)).anna).toEqual(['Anna: the torch has burned out.']);
  });

  it('says how long each light still burns, as it is asked and as time passes', async () => {
    const left = (socket = annaSocket) => socket.timeout(5000).emitWithAck('item.burning', { characterId: anna });
    const fresh = { torch: 60, candle: 60, lamp: 360, lantern: 360 };
    expect(await left()).toEqual({ ok: true, left: fresh });
    await light(0, 'lit');
    const told = new Promise((resolve) => annaSocket.once('item.burning', resolve));
    await pass(22);
    expect(await told).toEqual({ characterId: anna, left: { ...fresh, torch: 38 } });
    await light(0, 'out');
    expect(await left()).toEqual({ ok: true, left: { ...fresh, torch: 38 } });
    expect(await left(benSocket)).toMatchObject({ ok: false });
    // What is burned down is a fresh one again.
    await light(0, 'lit');
    await pass(38);
    expect(await left()).toEqual({ ok: true, left: fresh });
    // Where the clock writes nothing, nothing burns down.
    await automation({ effectClock: 'manual' });
    expect(await left()).toEqual({ ok: true, left: {} });
  });

  it('uses up a flask of oil for a lamp, and needs one', async () => {
    await light(2, 'lit');
    expect((await pass(360)).anna).toEqual(['Anna: the lamp has burned out.']);
    expect(await names()).toEqual(['2 Torch', '1 Candle', '1 Lamp']);
    expect(await light(2, 'lit')).toEqual({ ok: false, error: 'No oil left for the lamp' });
    expect(await light(2, 'lit', gm)).toMatchObject({ ok: true, warning: 'No oil left for the lamp' });
  });

  it('is taken off by hand where the campaign counts by hand', async () => {
    await automation({ ammoCharges: 'manual' });
    await light(0, 'lit');
    expect((await pass(60)).anna).toEqual(['Anna: the torch has burned out. Take it off the inventory by hand.']);
    expect((await names())[0]).toBe('2 Torch');
  });

  it('costs the action in a fight to light, not to put out, and nothing where it burns already', async () => {
    fight('annaTok', anna);
    await light(0, 'lit');
    expect(actionUsed()).toBe(true);
    fight('annaTok', anna);
    expect(await light(0, 'lit')).toMatchObject({ ok: true, done: false });
    expect(await light(0, 'out')).toMatchObject({ ok: true, done: true });
    expect(actionUsed()).toBe(false);
  });

  it('leaves the DM\'s light as it is, and one the DM put out stays out until it is lit again', async () => {
    const own = { brightRadius: 6, dimRadius: 7, color: '#66aaff', enabled: true };
    await change('annaTok', { light: own });
    for (const mode of ['lit', 'out']) expect(await light(0, mode)).toEqual({ ok: false, error: 'Your token carries another light: the DM takes it off first' });
    expect(await on()).toEqual(own);
    await change('annaTok', { light: null });
    await light(0, 'lit');
    await change('annaTok', { light: { ...(await on()), enabled: false } });
    expect(await pass(60)).toEqual({ gm: [], anna: [], ben: [] });
  });

  it('is refused where none is left', async () => {
    await write(anna, sheet('Anna', { inventory: [{ name: 'Torch', quantity: 0 }] }));
    expect(await light(0, 'lit')).toEqual({ ok: false, error: 'No Torch left' });
  });

  describe('over maps, scales and hands', () => {
    let otherId: string;
    let dm: ReturnType<typeof request.agent>;
    const lightOn = async (map: string) => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: map } })).tokens).find((t) => t.characterId === anna)?.light;
    const until = async (check: () => Promise<boolean>) => { for (let i = 0; i < 60 && !(await check()); i++) await new Promise((r) => setTimeout(r, 50)); };
    const show = (map: string) => prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: map } });

    beforeAll(async () => {
      dm = request.agent(createTestApp());
      await dm.post('/api/auth/login').send({ email: `gear-gm-${runId}@test.mistwarden.local`, password: TEST_PASSWORD }).expect(200);
    });
    beforeEach(async () => {
      otherId = (await prisma.map.create({ data: { campaignId, name: 'Moor', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 20, gridSize: 50, feetPerSquare: 100, annotations: [], tokens: [], fogEnabled: false } })).id;
    });
    afterEach(async () => {
      await show(mapId);
      await prisma.map.update({ where: { id: mapId }, data: { feetPerSquare: 5 } });
      await prisma.map.delete({ where: { id: otherId } });
    });

    it('stays the character\'s own on a map of another scale and back, its minutes counted on', async () => {
      await light(0, 'lit');
      await pass(30);
      await dm.post(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/move`).send({ tokenIds: ['annaTok'], targetMapId: otherId }).expect(200);
      await show(otherId);
      expect((await pass(20)).anna).toEqual(['Anna: the torch goes out in 10 minutes.']);
      await dm.post(`/api/campaigns/${campaignId}/maps/${otherId}/tokens/move`).send({ tokenIds: ['annaTok'], targetMapId: mapId }).expect(200);
      await show(mapId);
      expect(await light(0, 'out')).toMatchObject({ ok: true, done: true });
    });

    it('stays its own as the map\'s feet per square change', async () => {
      await light(0, 'lit');
      await dm.put(`/api/campaigns/${campaignId}/maps/${mapId}`).send({ feetPerSquare: 10 }).expect(200);
      expect(await on()).toMatchObject({ brightRadius: 2, dimRadius: 4, enabled: true });
      expect((await pass(60)).anna).toEqual(['Anna: the torch has burned out.']);
      expect((await names())[0]).toBe('1 Torch');
    });

    it('goes out on every map as it burns out, and one torch is used up', async () => {
      await light(0, 'lit');
      await prisma.map.update({ where: { id: otherId }, data: { feetPerSquare: 5, tokens: toJson([{ ...(await tokenOf('annaTok')), id: 'annaThere' }]) } });
      await pass(60);
      expect(await lightOn(mapId)).toMatchObject({ enabled: false });
      expect(await lightOn(otherId)).toMatchObject({ enabled: false });
      await show(otherId);
      expect(await pass(60)).toEqual({ gm: [], anna: [], ben: [] });
      expect((await names())[0]).toBe('1 Torch');
    });

    it('goes out as the last one leaves the inventory, and not before', async () => {
      await light(0, 'lit');
      const without = async (inventory: Row[]) => {
        const { data, updatedAt } = (await dm.get(`/api/characters/${anna}`).expect(200)).body.character ?? {};
        return dm.put(`/api/characters/${anna}`).send({ data: { ...data, inventory }, updatedAt }).then((r) => { if (r.status !== 200) throw new Error(JSON.stringify(r.body)); });
      };
      await without([{ name: 'Torch', quantity: 1 }]);
      await new Promise((r) => setTimeout(r, 400));
      expect(await on()).toMatchObject({ enabled: true });
      await without([{ name: 'Candle', quantity: 1 }]);
      await until(async () => (await on())?.enabled === false);
      expect(await on()).toMatchObject({ enabled: false });
    });

    it('is put out without its row', async () => {
      const out = () => new Promise<Answer>((resolve) => { annaSocket.emit('item.use', { characterId: anna, light: 'out' }, resolve); });
      expect(await out()).toEqual({ ok: false, error: 'No light of your gear burns' });
      await light(0, 'lit');
      // Gone from the sheet without a word to anybody.
      await write(anna, sheet('Anna'));
      expect(await out()).toEqual({ ok: true, item: 'torch', done: true, spent: false, left: 0 });
      expect(await on()).toMatchObject({ enabled: false });
      expect(await new Promise<Answer>((resolve) => { annaSocket.emit('item.use', { characterId: anna, light: 'lit' }, resolve); })).toMatchObject({ ok: false });
    });

    it('leaves a torch the DM lights after it burned out to the DM', async () => {
      await light(0, 'lit');
      await pass(60);
      await change('annaTok', { light: { brightRadius: 4, dimRadius: 8, color: '#ffcc66', enabled: true } });
      expect(await light(0, 'out')).toEqual({ ok: false, error: 'Your token carries another light: the DM takes it off first' });
      expect(await pass(60)).toEqual({ gm: ['annaTok: the torch has burned out.'], anna: [], ben: [] });
      expect((await names())[0]).toBe('1 Torch');
    });
  });
});
