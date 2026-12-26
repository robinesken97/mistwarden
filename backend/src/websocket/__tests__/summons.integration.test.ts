// Added for Mistwarden on 2026-12-25.
/**
 * A summoned creature belongs to a spell and leaves with it (services/summons.ts): marked over the token routes, gone from
 * the map and the turn order when the caster's concentration ends by any path, when its rounds are over and at 0 hit
 * points; Conjure Elemental's and Conjure Fey's stays hostile until its hour is over; a familiar and a raised creature
 * stay as their spells say; a token without the mark is never touched, and a write that fails leaves the token.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import { GameSystem } from '@prisma/client';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupCampaigns, cleanupUsers, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { prisma as serverPrisma } from '../../config/database';
import { createWsTestServer, type WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { onTurnChange } from '../../services/effectClock';
import { summonAfterDamage, summonsAfterCharacter, summonsOfEndedRows } from '../../services/summons';
import { getBlankCharacterTemplate } from '../../validators/game-systems';
import * as mapLocks from '../../utils/mapTokens';
import { readTokens, toJson } from '../../utils/prisma-json';
import { clearState, getState, setState } from '../initiativeState';
import type { Token } from '../shared';
import { getSocketInstance } from '../utils';

jest.setTimeout(30000);

const app = createTestApp();
let server: WsTestServer;
let gmId: string;
let ownerId: string;
let campaignId: string;
let caster: string;
let second: string;
let table: string;
let prepared: string;
let gm: ClientSocket;
let owner: ClientSocket;
let gmHttp: ReturnType<typeof request.agent>;
let ownerHttp: ReturnType<typeof request.agent>;

const CAST = '2026-12-01T10:00:00.000Z';
const sheet = (concentration: object | null) => ({ characterName: 'Caster', hp: { current: 10, maximum: 10, temporary: 0 }, concentration });
const holds = (spell: string, extra: object = {}) => ({ spell, startedAt: CAST, ...extra });
const concentrate = (who: string, concentration: object | null) => prisma.character.update({ where: { id: who }, data: { data: toJson(sheet(concentration)) } });
const token = (id: string, extra: object = {}) => ({
  id, name: id, imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', visible: true, rotation: 0,
  conditions: [], metadata: {}, type: 'npc', disposition: 'friendly', controlledBy: null, characterId: null, hp: { current: 9, max: 9, temp: 0 }, ...extra,
});
const mark = (spell: string, extra: object = {}) => ({ casterCharacterId: caster, casterTokenId: 'caster', spell, slotLevel: 5, concentration: true, ...extra });

const url = (mapId: string, tokenId = '') => `/api/campaigns/${campaignId}/maps/${mapId}/tokens${tokenId && `/${tokenId}`}`;
/** The GM places a creature with its mark; its id. */
const place = async (summon: object, extra: object = {}, mapId = table): Promise<string> => {
  const res = await gmHttp.post(url(mapId)).send({ name: 'Creature', position: { x: 2, y: 2 }, hp: { current: 9, max: 9, temp: 0 }, disposition: 'friendly', controlledBy: ownerId, summon, ...extra });
  expect([res.status, res.body.message]).toEqual([201, 'Token added successfully']);
  return res.body.token.id;
};
const tokensOn = async (mapId = table): Promise<Token[]> => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens);
const find = async (id: string, mapId = table) => (await tokensOn(mapId)).find((t) => t.id === id);
/** The rows on tokens: the summons' clocks, not the caster's own at 0 hit points. */
const clocks = () => prisma.activeEffect.findMany({ where: { campaignId, targetTokenId: { not: null } } });
const spellHeld = async (who = caster) => ((await prisma.character.findUniqueOrThrow({ where: { id: who } })).data as { concentration?: { spell: string } | null }).concentration?.spell ?? null;
const call = (socket: ClientSocket, event: string, payload: unknown) => new Promise<{ ok: boolean; error?: string }>((resolve) => { socket.emit(event, payload, resolve); });
const until = async (what: string, test: () => Promise<boolean> | boolean) => {
  const end = Date.now() + 5000;
  while (!(await test())) {
    if (Date.now() > end) throw new Error(`waited for ${what}`);
    await new Promise((r) => { setTimeout(r, 20); });
  }
};
const gone = (id: string, mapId = table) => until('the creature to go', async () => !(await find(id, mapId)));
/** What a socket hears from now on. */
const hear = (socket: ClientSocket) => {
  const events: Array<[string, unknown]> = [];
  const listen = (event: string, payload: unknown) => { events.push([event, payload]); };
  socket.onAny(listen);
  return { events, stop: () => socket.offAny(listen) };
};
/** A round trip on a socket: whatever was sent it before has arrived. */
const settled = (socket: ClientSocket) => call(socket, 'effect.end', { id: randomUUID() });
const fight = (ids: string[], current = ids[0]) => setState(campaignId, {
  ...getState(campaignId), active: true, round: 1, currentTokenId: current, turnId: randomUUID(),
  combatants: ids.map((id, i) => ({ tokenId: id, mapId: table, name: id, imageUrl: '', initiative: 20 - i, hp: null, type: 'npc' as const, disposition: null, characterId: id === 'caster' ? caster : null })),
});
const saveSheet = async (concentration: object | null) => {
  const res = await ownerHttp.put(`/api/characters/${caster}`).send({ data: { ...getBlankCharacterTemplate(GameSystem.FIFTH_EDITION) as object, ...sheet(concentration) } });
  expect([res.status, res.body.message]).toEqual([200, expect.any(String)]);
};

beforeAll(async () => {
  const [gmUser, ownerUser] = [await createTestUser({ displayName: 'Summons DM' }), await createTestUser({ displayName: 'Summons player' })];
  [gmId, ownerId] = [gmUser.id, ownerUser.id];
  campaignId = (await createTestCampaign(gmId, { name: 'Summons' })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { gameSystem: 'FIFTH_EDITION', status: 'ACTIVE', automation: { concentration: 'auto', effects: 'auto' } } });
  const character = async (userId: string, name: string) => (await prisma.character.create({ data: { userId, campaignId, name, gameSystem: 'FIFTH_EDITION', data: toJson(sheet(null)) } })).id;
  caster = await character(ownerId, 'Caster');
  second = await character(ownerId, 'Second caster');
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: ownerId, campaignId, role: 'PLAYER', characterIds: [caster, second] },
  ] });
  const map = async (name: string) => (await prisma.map.create({ data: { campaignId, name, imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 10, height: 10, gridSize: 50, annotations: [], tokens: [] } })).id;
  [table, prepared] = [await map('Table'), await map('Prepared')];
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: table } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  owner = await server.connectAndAuth(await server.loginAs(ownerId), campaignId);
  [gmHttp, ownerHttp] = [request.agent(app), request.agent(app)];
  for (const [agent, user] of [[gmHttp, gmUser], [ownerHttp, ownerUser]] as const) {
    expect((await agent.post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
  }
});

afterAll(async () => {
  gm?.disconnect();
  owner?.disconnect();
  await server?.close();
  clearState(campaignId);
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await cleanupCampaigns([campaignId]);
  await cleanupUsers([gmId, ownerId]);
});

beforeEach(async () => {
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.map.update({ where: { id: table }, data: { tokens: toJson([token('caster', { characterId: caster, controlledBy: ownerId, type: 'player' }), token('plain')]) } });
  await prisma.map.update({ where: { id: prepared }, data: { tokens: [] } });
  await concentrate(caster, holds('Conjure Animals'));
  await concentrate(second, null);
});
afterEach(() => jest.restoreAllMocks());

describe('a cast placed in one step', () => {
  const ids: Record<string, string> = {};
  const creature = async (key: string, name: string, creatureType: string | null, challengeRating: string | null, more: object = {}) => {
    ids[key] = (await prisma.creatureTemplate.create({ data: { campaignId, name, creatureType, challengeRating, gameSystem: 'FIFTH_EDITION', statBlock: { ac: 10 }, ...more } })).id;
  };
  beforeAll(async () => {
    await creature('wolf', 'Wolf', 'Medium beast', '1/4');
    await creature('bear', 'Brown Bear', 'Large beast', '1');
    await creature('sprite', 'Sprite', 'Tiny fey', '1/4');
    // Its rating and type in the stat block alone.
    await creature('elemental', 'Fire Elemental', null, null, { statBlock: { creatureType: 'Large elemental', challengeRating: '5' } });
    await creature('unrated', 'Odd Beast', 'Medium beast', null);
    await creature('skeleton', 'Skeleton', 'Medium undead', '1/4');
    await creature('horse', 'Warhorse Skeleton', 'Large undead', '1/2');
    await creature('wight', 'Wight', 'Medium undead', '3');
    await creature('ghast', 'Ghast', 'Medium undead', '2');
  });
  const body = (key: string, more: object = {}) => ({ name: `A ${key}`, position: { x: 3, y: 3 }, creatureTemplateId: ids[key], disposition: 'friendly', ...more });
  const some = (n: number, key: string, more: object = {}) => Array.from({ length: n }, () => body(key, more));
  const cast = (tokens: object[], more: object = {}, agent = gmHttp, mapId = table) =>
    agent.post(`/api/campaigns/${campaignId}/maps/${mapId}/summons`).send({ casterCharacterId: caster, casterTokenId: 'caster', spell: 'Conjure Animals', slotLevel: 3, tokens, ...more });
  const refused = async (tokens: object[], more: object, message: RegExp) => {
    const before = await tokensOn();
    const res = await cast(tokens, more);
    expect([res.status, res.body.message]).toEqual([400, expect.stringMatching(message)]);
    expect(await tokensOn()).toEqual(before);
    expect(await clocks()).toEqual([]);
  };

  it('brings as many as the slot and the choice say: Conjure Animals twice as many at 5th', async () => {
    const LAST = { option: 3 };
    await refused(some(9, 'wolf'), LAST, /at most 8/);
    const eight = await cast(some(8, 'wolf'), LAST);
    expect(eight.status).toBe(201);
    expect(Object.keys(eight.body).sort()).toEqual(['message', 'tokenIds']);
    expect(eight.body.tokenIds).toHaveLength(8);
    for (const id of eight.body.tokenIds) {
      expect(await find(id)).toMatchObject({ name: 'A wolf', creatureTemplateId: ids.wolf, summon: { casterCharacterId: caster, spell: 'Conjure Animals', slotLevel: 3, concentration: true, castAt: CAST } });
    }
    expect((await clocks()).map((c) => [c.remainingRounds, c.hidden])).toEqual(Array.from({ length: 8 }, () => [600, true]));
    expect((await cast(some(16, 'wolf'), { ...LAST, slotLevel: 5 })).status).toBe(201);
    expect((await cast(some(17, 'wolf'), { ...LAST, slotLevel: 5 })).body.message).toMatch(/at most 16/);
  });

  it('refuses what the spell does not bring, by the library row and not by what the token says', async () => {
    await refused([body('bear')], { option: 2 }, /Brown Bear is above challenge rating 1\/2/);
    await refused([body('bear', { statBlock: { ac: 10, challengeRating: '0', creatureType: 'Tiny beast' } })], { option: 3 }, /above challenge rating 1\/4/);
    await refused([body('sprite')], {}, /Sprite is no beast/);
    await refused([body('unrated')], {}, /no challenge rating/);
    await refused([body('wolf'), { ...body('wolf'), creatureTemplateId: undefined }], { option: 1 }, /creatureTemplateId/);
    await refused([{ ...body('wolf'), creatureTemplateId: randomUUID() }], {}, /not in this campaign's library/);
    await refused([body('wolf')], { slotLevel: 2 }, /cannot be cast with a slot of level 2/);
    await refused([body('wolf')], { spell: 'Fireball' }, /brings no creatures/);
    await refused([body('wolf')], { option: 4 }, /4 choices/);
    await refused([body('wolf')], { spell: 'Conjure Elemental', slotLevel: 5 }, /Wolf is no elemental/);
    await refused([], {}, /at least one/);
    // The caster's sheet holds Conjure Animals.
    await refused([body('sprite')], { spell: 'Conjure Woodland Beings', slotLevel: 4 }, /not concentrating on Conjure Woodland Beings/);
    await refused([body('wolf')], { casterCharacterId: randomUUID(), casterTokenId: null }, /not a character of this campaign/);
    // What the add route refuses, this one does.
    await refused([body('wolf', { position: { x: 99, y: 1 } })], {}, /within map bounds/);
  });

  it('takes a beast for Conjure Fey, and an elemental of the slot\'s level', async () => {
    await concentrate(caster, holds('Conjure Fey'));
    expect((await cast([body('wolf')], { spell: 'Conjure Fey', slotLevel: 6 })).status).toBe(201);
    await concentrate(caster, holds('Conjure Elemental'));
    expect((await cast([body('elemental')], { spell: 'Conjure Elemental', slotLevel: 5 })).status).toBe(201);
  });

  it('raises the dead without concentration, for a day, in their forms alone', async () => {
    await concentrate(caster, null);
    const dead = { spell: 'Animate Dead' };
    await refused([body('horse')], dead, /does not make a Warhorse Skeleton: skeleton or zombie only/);
    await refused(some(2, 'skeleton'), dead, /at most 1/);
    const res = await cast(some(3, 'skeleton'), { ...dead, slotLevel: 4 });
    expect(res.status).toBe(201);
    expect((await find(res.body.tokenIds[0]))?.summon).toMatchObject({ concentration: false, castAt: null });
    expect((await clocks()).map((c) => c.remainingRounds)).toEqual([14400, 14400, 14400]);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await refused([body('wight')], { spell: 'Create Undead', slotLevel: 8 }, /ghoul only/);
    expect((await cast([body('wight'), body('ghast')], { spell: 'Create Undead', slotLevel: 8, option: 1 })).status).toBe(201);
  });

  it('all go when the concentration is lost', async () => {
    const res = await cast(some(4, 'wolf'), { option: 2 });
    expect(res.body.tokenIds).toHaveLength(4);
    await saveSheet(null);
    for (const id of res.body.tokenIds) await gone(id);
    expect((await tokensOn()).map((t) => t.id).sort()).toEqual(['caster', 'plain']);
  });

  it('all are placed or none: at the map\'s limit, and where one of them is refused', async () => {
    const full = Array.from({ length: 997 }, (_, i) => token(`t${i}`));
    await prisma.map.update({ where: { id: prepared }, data: { tokens: toJson(full) } });
    const res = await cast(some(4, 'wolf'), { option: 2 }, gmHttp, prepared);
    expect([res.status, res.body.error]).toEqual([400, 'Limit Exceeded']);
    expect(await tokensOn(prepared)).toHaveLength(997);
    expect(await clocks()).toEqual([]);
    expect((await cast(some(3, 'wolf'), { option: 2 }, gmHttp, prepared)).status).toBe(201);
    expect(await tokensOn(prepared)).toHaveLength(1000);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await refused([body('wolf'), body('wolf', { position: { x: 99, y: 1 } })], { option: 2 }, /within map bounds/);
  });

  it('is the DM\'s, on a map of the campaign, and the mark is the route\'s', async () => {
    expect((await cast([body('wolf')], {}, ownerHttp)).status).toBe(403);
    expect((await cast([body('wolf')], {}, gmHttp, randomUUID())).status).toBe(404);
    const res = await cast([body('wolf', { summon: { casterCharacterId: second, spell: 'Find Familiar', concentration: false } })]);
    expect((await find(res.body.tokenIds[0]))?.summon).toMatchObject({ casterCharacterId: caster, spell: 'Conjure Animals' });
  });
});

describe('marking a token', () => {
  it('stores the spell, and counts its rounds in an effect only the DM is sent, on the caster\'s turn', async () => {
    const id = await place(mark('Conjure Animals', { rounds: 600 }));
    const [clock] = await clocks();
    expect((await find(id))!.summon).toEqual({ casterCharacterId: caster, casterTokenId: 'caster', spell: 'Conjure Animals', slotLevel: 5, concentration: true, effectId: clock.id, castAt: CAST });
    expect(clock).toMatchObject({ targetTokenId: id, hidden: true, remainingRounds: 600, clockTokenId: 'caster', concentrationOf: null, sourceCharacterId: null });
  });

  it.each([
    ['a spell the caster does not concentrate on', () => mark('Conjure Fey'), /not concentrating/],
    ['a character of no campaign', () => mark('Find Familiar', { casterCharacterId: randomUUID(), concentration: false }), /caster is not a character/],
    ['a token that is not the caster\'s', () => mark('Conjure Animals', { casterTokenId: 'plain' }), /casterTokenId/],
  ])('refuses %s, and changes nothing', async (_what, summon, message) => {
    const before = await tokensOn();
    const added = await gmHttp.post(url(table)).send({ name: 'Creature', position: { x: 2, y: 2 }, summon: summon() });
    const updated = await gmHttp.put(url(table, 'plain')).send({ summon: summon() });
    for (const res of [added, updated]) {
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(message);
    }
    expect(await tokensOn()).toEqual(before);
    expect(await clocks()).toEqual([]);
  });

  it('refuses a player, on a token they control too', async () => {
    const id = await place(mark('Conjure Animals'));
    for (const summon of [null, mark('Conjure Animals')]) expect((await ownerHttp.put(url(table, id)).send({ summon })).status).toBe(403);
    expect((await find(id))!.summon).toBeDefined();
  });

  it('a new mark takes the place of the old one and its clock', async () => {
    const id = await place(mark('Conjure Animals', { rounds: 600 }));
    expect((await gmHttp.put(url(table, id)).send({ summon: mark('Conjure Animals', { rounds: 10 }) })).status).toBe(200);
    const rows = await clocks();
    expect(rows.map((r) => r.remainingRounds)).toEqual([10]);
    expect((await find(id))!.summon!.effectId).toBe(rows[0].id);
  });

  it('null keeps the creature: the clock goes, and the end of the spell no longer reaches it', async () => {
    const id = await place(mark('Conjure Animals', { rounds: 600 }));
    expect((await gmHttp.put(url(table, id)).send({ summon: null })).status).toBe(200);
    expect(await clocks()).toEqual([]);
    await concentrate(caster, null);
    await summonsAfterCharacter(campaignId, caster);
    expect((await find(id))!).not.toHaveProperty('summon');
  });

  it('a copy sent with every field the token holds is held by the same cast, with the rounds that are left', async () => {
    const id = await place(mark('Conjure Animals', { rounds: 600 }));
    await prisma.activeEffect.updateMany({ where: { campaignId }, data: { remainingRounds: 42 } });
    const copy = await place((await find(id))!.summon!);
    expect((await clocks()).find((r) => r.targetTokenId === copy)).toMatchObject({ remainingRounds: 42 });
    // Once the cast is over a copy is a plain token, never a refusal.
    const stored = (await find(id))!.summon!;
    await concentrate(caster, null);
    expect(await find(await place(stored))).not.toHaveProperty('summon');
  });

  it('its own mark sent back changes nothing', async () => {
    const id = await place(mark('Conjure Animals', { rounds: 600 }));
    const before = await find(id);
    expect((await gmHttp.put(url(table, id)).send({ summon: before!.summon, notes: 'n' })).status).toBe(200);
    expect(await find(id)).toEqual({ ...before, notes: 'n' });
    expect(await clocks()).toHaveLength(1);
  });

  it('a copied map holds plain tokens', async () => {
    const id = await place(mark('Conjure Animals', { rounds: 600 }));
    const res = await gmHttp.post(`/api/campaigns/${campaignId}/maps/${table}/duplicate`).send({});
    expect(res.status).toBe(201);
    const copy = await prisma.map.findFirstOrThrow({ where: { campaignId, id: { notIn: [table, prepared] } } });
    expect(readTokens(copy.tokens)).toHaveLength(3);
    expect(JSON.stringify(copy.tokens)).not.toMatch(/summon|Conjure/);
    await concentrate(caster, null);
    await summonsAfterCharacter(campaignId, caster);
    await gone(id);
    expect(readTokens((await prisma.map.findUniqueOrThrow({ where: { id: copy.id } })).tokens)).toHaveLength(3);
    await prisma.map.delete({ where: { id: copy.id } });
  });
});

describe('the caster\'s concentration ends', () => {
  const paths: Array<[string, () => Promise<unknown>]> = [
    ['damage: a failed save', async () => {
      await concentrate(caster, holds('Conjure Animals', { pendingSaves: [{ dc: 99, damage: 198 }] }));
      owner.emit('concentration.roll', { characterId: caster });
    }],
    ['another spell', () => saveSheet({ spell: 'Bless', startedAt: '2026-12-01T10:05:00.000Z' })],
    ['the same spell cast again', () => saveSheet(holds('Conjure Animals', { startedAt: '2026-12-01T10:05:00.000Z' }))],
    ['by hand', () => saveSheet(null)],
    ['0 hit points', async () => {
      owner.emit('character.hp.update', { characterId: caster, delta: -10 });
      await until('the concentration to end', async () => (await spellHeld()) === null);
    }],
    ['a long rest', async () => { await call(gm, 'time.pass', { rest: 'long' }); await saveSheet(null); }],
  ];

  describe.each([['in a fight', true], ['outside a fight', false]])('%s', (_where, fighting) => {
    it.each(paths)('%s: the creature leaves the map and the order, and nothing else does', async (_how, act) => {
      const id = await place(mark('Conjure Animals', { rounds: 5000 }));
      if (fighting) fight(['caster', id, 'plain']);
      await act();
      await gone(id);
      await until('the order without it', () => !getState(campaignId).combatants.some((c) => c.tokenId === id));
      expect((await tokensOn()).map((t) => t.id)).toEqual(['caster', 'plain']);
      expect(getState(campaignId).combatants.map((c) => c.tokenId)).toEqual(fighting ? ['caster', 'plain'] : []);
      await until('its clock to go', async () => (await clocks()).length === 0);
    });
  });

  it('the table is told by a map and an order without it', async () => {
    const id = await place(mark('Conjure Animals'));
    fight(['caster', id]);
    await new Promise((r) => { setTimeout(r, 200); });
    const [heard, heardGm] = [hear(owner), hear(gm)];
    await saveSheet(null);
    for (const { events, stop } of [heard, heardGm]) {
      await until('the map and the order', () => ['map.changed', 'initiative.state'].every((e) => events.some(([name, p]) => name === e && !JSON.stringify(p).includes(id))));
      stop();
    }
  });

  it('0 hit points end the sheet\'s concentration with it, and only where the campaign automates concentration', async () => {
    const id = await place(mark('Conjure Animals'));
    await prisma.character.update({ where: { id: caster }, data: { data: toJson({ ...sheet(holds('Conjure Animals')), hp: { current: 0, maximum: 10, temporary: 0 } }) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { concentration: 'suggest', effects: 'auto' } } });
    await summonsAfterCharacter(campaignId, caster);
    expect(await find(id)).toBeDefined();
    expect(await spellHeld()).toBe('Conjure Animals');
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { concentration: 'auto', effects: 'auto' } } });
    await summonsAfterCharacter(campaignId, caster);
    expect(await find(id)).toBeUndefined();
    expect(await spellHeld()).toBeNull();
  });

  it('two casters with the same spell: only the one who lost it loses the creature', async () => {
    await concentrate(second, holds('Conjure Animals'));
    const mine = await place(mark('Conjure Animals'));
    const theirs = await place(mark('Conjure Animals', { casterCharacterId: second, casterTokenId: null }));
    await saveSheet(null);
    await gone(mine);
    expect(await find(theirs)).toBeDefined();
  });

  it('on a map that is not active: the DM alone is told', async () => {
    const id = await place(mark('Conjure Animals'), {}, prepared);
    await settled(owner);
    const [heard, heardGm] = [hear(owner), hear(gm)];
    await concentrate(caster, null);
    await summonsAfterCharacter(campaignId, caster);
    expect(await find(id, prepared)).toBeUndefined();
    await settled(owner);
    await until('the DM to be told', () => heardGm.events.some(([e]) => e === 'token:disappeared'));
    heard.stop();
    heardGm.stop();
    // The sheet saved in the test before may still send the active map a moment later: only this creature and its map count.
    expect(heard.events.filter(([, p]) => [id, prepared].some((x) => JSON.stringify([p]).includes(x)))).toEqual([]);
    expect(heardGm.events).toContainEqual(['token:disappeared', { tokenId: id, mapId: prepared }]);
  });

  it('a hidden creature: nothing at all is sent to a player, in a fight too', async () => {
    const id = await place(mark('Conjure Animals', { rounds: 600 }), { visible: false });
    fight(['caster', id, 'plain']);
    await new Promise((r) => { setTimeout(r, 300); });
    await settled(owner);
    const [heard, heardGm] = [hear(owner), hear(gm)];
    await concentrate(caster, null);
    await summonsAfterCharacter(campaignId, caster);
    await settled(owner);
    await until('the DM to be told', () => ['token:disappeared', 'initiative.state', 'effects.state'].every((e) => heardGm.events.some(([name]) => name === e)));
    heard.stop();
    heardGm.stop();
    expect(await find(id)).toBeUndefined();
    expect(getState(campaignId).combatants.map((c) => c.tokenId)).toEqual(['caster', 'plain']);
    expect(heard.events).toEqual([]);
  });

  it('a hidden creature that had hold of the caster: the player is told that the hold is over, and nothing of the creature', async () => {
    const id = await place(mark('Conjure Animals', { rounds: 600 }), { visible: false });
    await prisma.activeEffect.create({
      data: {
        campaignId, targetCharacterId: caster, sourceTokenId: id, setConditions: [],
        effect: toJson({ name: 'Grappled', source: { kind: 'condition', name: 'Grapple' }, modifiers: [{ kind: 'condition', condition: 'grappled' }] }),
      },
    });
    await settled(owner);
    const heard = hear(owner);
    await concentrate(caster, null);
    await summonsAfterCharacter(campaignId, caster);
    await until('the player to be told', () => heard.events.some(([e]) => e === 'effects.state'));
    heard.stop();
    expect(await prisma.activeEffect.count({ where: { campaignId, sourceTokenId: id } })).toBe(0);
    expect(JSON.stringify(heard.events)).not.toContain(id);
    expect(JSON.stringify(heard.events)).not.toContain('Grappled');
  });

  it('the creature was acting: the turn passes on', async () => {
    const id = await place(mark('Conjure Animals'));
    fight(['caster', id, 'plain'], id);
    await saveSheet(null);
    await gone(id);
    await until('the next turn', () => getState(campaignId).currentTokenId === 'plain');
  });

  it('a familiar and a steed need no concentration, and stay', async () => {
    const ids = [await place(mark('Find Familiar', { concentration: false, slotLevel: null })), await place(mark('Find Steed', { concentration: false, slotLevel: 2 }))];
    await concentrate(caster, null);
    await summonsAfterCharacter(campaignId, caster);
    for (const id of ids) expect((await find(id))!.controlledBy).toBe(ownerId);
  });

  it.each(['Conjure Elemental', 'Conjure Fey'])('%s: it stays, hostile and nobody\'s, the DM is told, and it goes when its hour is over', async (spell) => {
    await concentrate(caster, holds(spell));
    const id = await place(mark(spell, { slotLevel: 6 }));
    expect((await clocks())[0].remainingRounds).toBe(600);
    const heardGm = hear(gm);
    await saveSheet(null);
    await until('the creature to turn', async () => (await find(id))?.disposition === 'hostile');
    expect(await find(id)).toMatchObject({ controlledBy: null, summon: { released: true } });
    await until('the DM\'s notice', () => heardGm.events.some(([e, p]) => e === 'effect.hook' && (p as { tokenId?: string }).tokenId === id));
    heardGm.stop();
    // A new cast is not this one's: neither its end nor this one's reaches the other.
    await concentrate(caster, holds(spell, { startedAt: '2026-12-01T10:30:00.000Z' }));
    await summonsAfterCharacter(campaignId, caster);
    expect(await find(id)).toBeDefined();
    await call(gm, 'time.pass', { minutes: 60 });
    await gone(id);
    expect(await spellHeld()).toBe(spell);
  });
});

describe('its time is over', () => {
  it('in a fight, on the caster\'s turn: the creature goes and the concentration with it', async () => {
    const id = await place(mark('Conjure Animals', { rounds: 1 }));
    fight(['plain', 'caster', id]);
    await onTurnChange(getSocketInstance(), campaignId, { prev: null, next: 'plain', roundWrapped: false });
    expect(await find(id)).toBeDefined();
    await onTurnChange(getSocketInstance(), campaignId, { prev: 'plain', next: 'caster', roundWrapped: false });
    expect(await find(id)).toBeUndefined();
    expect(getState(campaignId).combatants.map((c) => c.tokenId)).toEqual(['plain', 'caster']);
    expect(await spellHeld()).toBeNull();
  });

  it('what the creature itself concentrates on goes with it, its area too', async () => {
    const id = await place(mark('Conjure Animals', { rounds: 10 }), { statBlock: { ac: 12, speed: '30 ft.', abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } } });
    expect(await call(gm, 'token.creature.update', { mapId: table, tokenId: id, concentration: { start: { spell: 'Web' } } })).toMatchObject({ ok: true });
    const area = await prisma.mapArea.create({ data: { mapId: table, shape: 'sphere', anchorX: 100, anchorY: 100, sizeFt: 10, label: 'Web', concentrationOf: id } });
    await call(gm, 'time.pass', { minutes: 1 });
    await gone(id);
    await until('its area to end', async () => (await prisma.mapArea.count({ where: { id: area.id } })) === 0);
  });

  it('outside a fight, as time passes', async () => {
    const id = await place(mark('Conjure Animals', { rounds: 600 }));
    await call(gm, 'time.pass', { minutes: 59 });
    expect(await find(id)).toBeDefined();
    await call(gm, 'time.pass', { minutes: 1 });
    await gone(id);
  });

  it('the DM ends its clock by hand: this creature goes, the spell goes on for the others; its player may not', async () => {
    const [one, other] = [await place(mark('Conjure Animals', { rounds: 600 })), await place(mark('Conjure Animals', { rounds: 600 }))];
    const clock = (await clocks()).find((r) => r.targetTokenId === one)!;
    expect(await call(owner, 'effect.end', { id: clock.id })).toMatchObject({ ok: false });
    expect(await find(one)).toBeDefined();
    expect(await call(gm, 'effect.end', { id: clock.id })).toMatchObject({ ok: true });
    await gone(one);
    expect(await find(other)).toBeDefined();
    expect(await spellHeld()).toBe('Conjure Animals');
  });

  it.each(['Animate Dead', 'Create Undead'])('%s: only the control ends', async (spell) => {
    const id = await place(mark(spell, { concentration: false, rounds: 10 }));
    await call(gm, 'time.pass', { minutes: 1 });
    await until('the control to end', async () => (await find(id))!.controlledBy === null);
    expect(await find(id)).toMatchObject({ disposition: 'friendly', summon: { released: true } });
  });
});

describe('0 hit points', () => {
  const hit = (tokenId: string) => call(gm, 'token.damage', { mapId: table, tokenId, parts: [{ amount: 50 }] });

  it.each([['Conjure Animals', true], ['Find Familiar', false], ['Find Steed', false]])('a creature of %s disappears, and the caster keeps concentrating', async (spell, concentration) => {
    const id = await place(mark(spell, { concentration }));
    expect(await hit(id)).toMatchObject({ ok: true });
    await gone(id);
    expect(await spellHeld()).toBe('Conjure Animals');
  });

  it.each(['Animate Dead', 'Create Undead', 'A spell of the table\'s own'])('a creature of %s stays', async (spell) => {
    const id = await place(mark(spell, { concentration: false }));
    await hit(id);
    await until('the damage', async () => (await find(id))!.hp!.current === 0);
    await settled(gm);
    expect(await find(id)).toBeDefined();
  });

  it('the DM setting them to 0 counts too, a hit that leaves some does not, and a token without the mark stays', async () => {
    const id = await place(mark('Conjure Animals'));
    await gmHttp.put(url(table, id)).send({ hpChange: { delta: -5 } });
    expect(await find(id)).toBeDefined();
    await gmHttp.put(url(table, id)).send({ hpChange: { current: 0 } });
    expect(await find(id)).toBeUndefined();
    await hit('plain');
    expect((await find('plain'))!.hp!.current).toBe(0);
  });

  it('a familiar with a sheet of its own goes by the sheet\'s hit points', async () => {
    const id = await place(mark('Find Familiar', { concentration: false }), { characterId: second, hp: null });
    await prisma.character.update({ where: { id: second }, data: { data: toJson({ hp: { current: 0, maximum: 0, temporary: 0 } }) } });
    await summonsAfterCharacter(campaignId, second);
    expect(await find(id)).toBeDefined();
    await concentrate(second, null);
    owner.emit('character.hp.update', { characterId: second, delta: -10 });
    await gone(id);
  });
});

it('a write that fails leaves the token and the order, and tells the DM', async () => {
  const id = await place(mark('Conjure Animals'));
  fight(['caster', id]);
  await settled(gm);
  const heardGm = hear(gm);
  await concentrate(caster, null);
  jest.spyOn(mapLocks, 'withMapsLocked').mockRejectedValueOnce(new Error('the database is away'));
  await summonsAfterCharacter(campaignId, caster);
  expect(await find(id)).toBeDefined();
  expect(getState(campaignId).combatants).toHaveLength(2);
  await until('the notice', () => heardGm.events.some(([e, p]) => e === 'effect.hook' && /by hand/.test((p as { text: string }).text)));
  heardGm.stop();
});

it('a creature marked for a newer cast while an older change is settled stays; the older cast\'s goes', async () => {
  const old = await place(mark('Conjure Animals'));
  await concentrate(caster, null);
  let newer = '';
  const locked = mapLocks.withMapsLocked;
  // The sheet has been read; before the map is locked, the spell is cast again and a creature of that cast is marked.
  jest.spyOn(mapLocks, 'withMapsLocked').mockImplementationOnce(async (ids, fn) => {
    const castAt = '2026-12-01T10:05:00.000Z';
    await concentrate(caster, holds('Conjure Animals', { startedAt: castAt }));
    newer = randomUUID();
    const summon = { ...(await find(old))!.summon!, castAt };
    await prisma.map.update({ where: { id: table }, data: { tokens: toJson([...(await tokensOn()), token(newer, { summon })]) } });
    return locked(ids, fn);
  });
  await summonsAfterCharacter(campaignId, caster);
  expect((await tokensOn()).map((t) => t.id)).toEqual(['caster', 'plain', newer]);
});

describe('a failure before any token is touched leaves the tokens and tells the DM alone', () => {
  const away = () => Promise.reject(new Error('the database is away')) as never;
  it.each<[string, () => unknown, (id: string) => Promise<unknown>]>([
    ['the maps, after a sheet change', () => jest.spyOn(serverPrisma.map, 'findMany').mockImplementationOnce(away), () => summonsAfterCharacter(campaignId, caster)],
    ['the sheet', () => jest.spyOn(serverPrisma.character, 'findFirst').mockImplementationOnce(away), () => summonsAfterCharacter(campaignId, caster)],
    ['the maps, after damage', () => jest.spyOn(serverPrisma.map, 'findMany').mockImplementationOnce(away), (id) => summonAfterDamage(campaignId, id)],
    ['the maps, after the clock', () => jest.spyOn(serverPrisma.map, 'findMany').mockImplementationOnce(away), async (id) => summonsOfEndedRows([{ ...(await prisma.activeEffect.findFirstOrThrow({ where: { targetTokenId: id } })), remainingRounds: 0 }])],
  ])('%s', async (_what, fail, act) => {
    // Without the concentration and without hit points: any of the checks would end it.
    const placing = [hear(owner), hear(gm)];
    const id = await place(mark('Conjure Animals', { rounds: 600 }), { hp: { current: 0, max: 9, temp: 0 } });
    // The placing tells both of the map after its answer: heard before the listening below starts, however long it takes.
    await until('the placing to be told', () => placing.every((h) => h.events.some(([e]) => e === 'map.changed')));
    placing.forEach((h) => h.stop());
    await concentrate(caster, null);
    await Promise.all([settled(gm), settled(owner)]);
    const [heard, heardGm] = [hear(owner), hear(gm)];
    fail();
    await act(id);
    await until('the notice', () => heardGm.events.some(([e, p]) => e === 'effect.hook' && /by hand/.test((p as { text: string }).text)));
    await settled(owner);
    heard.stop();
    heardGm.stop();
    expect(await find(id)).toBeDefined();
    expect(heard.events).toEqual([]);
  });
});
