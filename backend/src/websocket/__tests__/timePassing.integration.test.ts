/**
 * What passing time does beside the effects (services/timePassing.ts) and the journey's mounts, ships and swimming:
 * over the real socket and routes. Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { cleanupCampaigns, cleanupUsers, createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { readTokens, toJson } from '../../utils/prisma-json';
import { encounterChecks } from '../../services/timePassing';
import { lanternLight } from '../../utils/rules/itemUse';

jest.setTimeout(60000);

const app = createTestApp();
let server: WsTestServer;
let gm: ClientSocket;
let agent: ReturnType<typeof request.agent>;
let userId: string, campaignId: string, mapId: string, aldra: string;
const said: string[] = [];

const sheet = (more: Record<string, unknown> = {}) => ({
  characterName: 'Aldra', class: 'Fighter', level: 3, race: 'Human', proficiencyBonus: 2, armorClass: 12,
  stats: Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((a) => [a, { score: 10, modifier: 0 }])),
  hp: { maximum: 30, current: 30, temporary: 0 }, deathSaves: { successes: 0, failures: 0 }, ...more,
});
const stored = async () => (await prisma.character.findUniqueOrThrow({ where: { id: aldra } })).data as { hp: { current: number }; deathSaves: { successes: number } };
const down = () => prisma.character.update({ where: { id: aldra }, data: { data: toJson(sheet({ hp: { maximum: 30, current: 0, temporary: 0 }, deathSaves: { successes: 3, failures: 1 } })) } });
const token = (light: object | null) => ({ id: 'pc', name: 'Aldra', imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0, conditions: [], metadata: {}, visible: true, type: 'player', hp: null, light });
const torch = { brightRadius: 4, dimRadius: 8, color: '#ffcc66', enabled: true };
const lit = (light: object) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([token(light)]) } });
const burning = async () => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens)[0].light?.enabled;
const pass = async (minutes: number) => {
  said.length = 0;
  expect(await gm.timeout(20000).emitWithAck('time.pass', { minutes })).toMatchObject({ ok: true });
  // The lines are sent before the answer on the same socket.
  return [...said];
};

beforeAll(async () => {
  const run = randomUUID().slice(0, 8);
  userId = (await createTestUser({ email: `passing-${run}@test.mistwarden.local`, displayName: 'Passing' })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Passing ${run}`, ownerId: userId, vibeSettings: {}, status: 'ACTIVE', gameSystem: 'FIFTH_EDITION' } })).id;
  aldra = (await prisma.character.create({ data: { userId, campaignId, name: 'Aldra', gameSystem: 'FIFTH_EDITION', data: toJson(sheet()) } })).id;
  await prisma.campaignMembership.create({ data: { userId, campaignId, role: 'GM', characterIds: [] } });
  mapId = (await prisma.map.create({ data: { campaignId, name: 'Road', imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none', width: 10, height: 10, gridSize: 50, annotations: [], tokens: toJson([token(null)]) } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email: (await prisma.user.findUniqueOrThrow({ where: { id: userId } })).email, password: TEST_PASSWORD })).status).toBe(200);
  gm = await server.connectAndAuth(await server.loginAs(userId), campaignId);
  gm.on('effect.hook', (p: { text: string }) => said.push(p.text));
});

beforeEach(async () => {
  await prisma.timeClock.deleteMany({ where: { campaignId } });
  await prisma.campaignTable.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { automation: {} } });
  await prisma.character.update({ where: { id: aldra }, data: { data: toJson(sheet()) } });
  await lit({ ...torch, enabled: false });
});

afterAll(async () => {
  gm?.disconnect();
  await server?.close();
  await prisma.campaign.updateMany({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await cleanupCampaigns([campaignId]);
  await cleanupUsers([userId]);
});

describe('a stable creature', () => {
  it('regains 1 hit point once its 1d4 hours have passed', async () => {
    await down();
    const random = jest.spyOn(Math, 'random').mockReturnValue(0.6); // 3 on the d4
    expect(await pass(120).finally(() => random.mockRestore())).toEqual([]);
    expect((await stored()).hp.current).toBe(0);
    expect(await pass(60)).toEqual(['Aldra was stable long enough and regains 1 hit point.']);
    expect(await stored()).toMatchObject({ hp: { current: 1 }, deathSaves: { successes: 0 } });
    expect(await prisma.timeClock.count({ where: { campaignId } })).toBe(0);
  });

  it('is only said to the DM where death saves are not automatic, once', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { deathSaves: 'manual' } } });
    await down();
    expect(await pass(240)).toEqual([expect.stringContaining('Set it by hand')]);
    expect(await pass(240)).toEqual([]);
    expect((await stored()).hp.current).toBe(0);
  });

  it('still wakes once death saves are automatic, after it was only said', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { deathSaves: 'manual' } } });
    await down();
    await pass(240);
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { deathSaves: 'auto' } } });
    expect(await pass(1)).toEqual(['Aldra was stable long enough and regains 1 hit point.']);
    expect((await stored()).hp.current).toBe(1);
  });
});

describe('a character that leaves', () => {
  it('takes what was counted for it along, and nobody else\'s', async () => {
    const gone = await prisma.character.create({ data: { name: 'Gone', userId, campaignId, gameSystem: 'FIFTH_EDITION', data: toJson(sheet()) } });
    const keys = [`stable:${gone.id}`, `potion:${gone.id}`, `light:${gone.id}:Torch`, `save:${gone.id}:pale-tincture`, `stable:${aldra}`];
    await prisma.timeClock.createMany({ data: keys.map((key) => ({ campaignId, key, minutes: 30 })) });
    try {
      expect((await agent.delete(`/api/characters/${gone.id}`)).status).toBe(200);
      expect((await prisma.timeClock.findMany({ where: { campaignId, key: { in: keys } } })).map((c) => c.key)).toEqual([`stable:${aldra}`]);
    } finally {
      await prisma.timeClock.deleteMany({ where: { campaignId, key: { in: keys } } });
    }
  });
});

describe('a carried torch', () => {
  it('goes out after an hour, and a relit one burns anew', async () => {
    await lit(torch);
    expect(await pass(59)).toEqual([]);
    expect(await burning()).toBe(true);
    expect(await pass(1)).toEqual(['Aldra: the torch has burned out.']);
    expect(await burning()).toBe(false);
    await lit(torch);
    expect(await pass(30)).toEqual([]);
    expect(await burning()).toBe(true);
  });

  it('is left alone where the clock is kept by hand, as is a light that is no gear', async () => {
    await lit({ ...torch, brightRadius: 3, dimRadius: 5 });
    expect(await pass(1440)).toEqual([]);
    expect(await burning()).toBe(true);
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effectClock: 'manual' } } });
    await lit(torch);
    await pass(600);
    expect(await burning()).toBe(true);
  });
});

describe('a carried lantern', () => {
  it('burns on a map of another scale, with its hood down too, as one light', async () => {
    await prisma.map.update({ where: { id: mapId }, data: { feetPerSquare: 10 } });
    await lit(lanternLight('lit', 10));
    expect(await pass(300)).toEqual([]);
    await lit(lanternLight('hooded', 10));
    expect(await pass(59)).toEqual([]);
    expect(await burning()).toBe(true);
    expect(await pass(1)).toEqual(['Aldra: the lantern has burned out.']);
    expect(await burning()).toBe(false);
    await prisma.map.update({ where: { id: mapId }, data: { feetPerSquare: 5 } });
  });
});

describe('random encounters', () => {
  it('are checked once for every 4 hours begun, between one hour and a day', () => {
    expect([59, 60, 240, 241, 480, 1440, 1441].map(encounterChecks)).toEqual([0, 1, 1, 2, 2, 6, 0]);
  });

  it('rolls the campaign\'s table of that name for the DM', async () => {
    await prisma.campaignTable.create({ data: { campaignId, name: 'random Encounters', die: 'd6', rows: toJson([{ from: 1, to: 6, text: 'Wolves' }]) } });
    expect(await pass(480)).toEqual([expect.stringMatching(/^Random encounters: 1\. \d: Wolves · 2\. \d: Wolves$/)]);
    expect(await pass(10)).toEqual([]);
  });
});

describe('the journey', () => {
  const preview = async (more: object) => (await agent.post(`/api/campaigns/${campaignId}/travel/preview`).send({ characterIds: [aldra], pace: 'normal', hours: 8, perCharacter: { pounds: 1, gallons: 1 }, ...more }).expect(200)).body;

  it('counts swimming in difficult terrain as a third of the distance in all', async () => {
    const swim = await preview({ by: 'swim', difficultTerrain: true });
    expect(swim.miles).toBe(8);
    expect(swim.pace.reasons).toEqual(['Swimming without a swimming speed in difficult terrain: a third of the distance']);
  });

  it('counts the miles and saves of mounts, ships and swimming', async () => {
    expect((await preview({})).miles).toBe(24);
    expect((await preview({ by: 'mount', pace: 'fast', gallop: true })).miles).toBe(34);
    const ship = await preview({ by: 'ship', vessel: 'longship', hours: 24, pace: 'fast' });
    expect(ship).toMatchObject({ miles: 72, pace: { passivePerceptionModifier: 0 }, characters: [{ saves: [] }] });
    const swim = await preview({ by: 'swim', hours: 2 });
    expect(swim).toMatchObject({ miles: 3, characters: [{ saves: [{ for: 'swim', dc: 10 }, { for: 'swim', dc: 10 }], worst: { exhaustionLevel: 2 } }] });
  });
});
