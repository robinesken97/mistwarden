/**
 * F13: a change to a creature token's hit points is made by the server, on
 * the hit points stored when the write lands.
 *
 * The token card and the token editor worked the new hit points out in the
 * browser and sent them whole (`hp`). Two clients damaging the same creature
 * at once each sent "what I saw, minus my damage", and the later write put
 * the earlier damage back. `hpChange` sends the change instead: `delta`
 * (damage or healing), `temp` (temporary hit points, which do not add up)
 * or `current` (the GM's "set to"), worked out under the map's lock. `hp`
 * stays the whole replacement.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { readTokens, toJson } from '../../utils/prisma-json';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns, TEST_PASSWORD } from '../../__tests__/helpers/db';

const app = createTestApp();

let gmId: string;
let playerId: string;
let campaignId: string;
let mapId: string;
// Two of the GM's tabs, as two clients.
let gmA: ReturnType<typeof request.agent>;
let gmB: ReturnType<typeof request.agent>;
let player: ReturnType<typeof request.agent>;

const OGRE = randomUUID();
const HERO = randomUUID();
const STATUE = randomUUID();

const token = (id: string, extra: Record<string, unknown>) => ({
  id, name: id, imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: 'token',
  visible: true, rotation: 0, conditions: [], metadata: {}, type: 'npc', showHpBar: true, ...extra,
});

beforeAll(async () => {
  const gmUser = await createTestUser({ displayName: 'HP change DM' });
  const playerUser = await createTestUser({ displayName: 'HP change Player' });
  gmId = gmUser.id;
  playerId = playerUser.id;
  campaignId = (await createTestCampaign(gmId, { name: 'HP changes' })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: gmId, campaignId, role: 'GM', characterIds: [] },
      { userId: playerId, campaignId, role: 'PLAYER', characterIds: [] },
    ],
  });
  mapId = (await prisma.map.create({
    data: {
      campaignId, name: 'Cave', imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none',
      width: 10, height: 10, gridSize: 50, annotations: [],
      tokens: toJson([
        token(OGRE, { controlledBy: playerId, hp: { current: 59, max: 59, temp: 0 } }),
        token(HERO, { characterId: randomUUID(), type: 'player', hp: { current: 10, max: 10, temp: 0 } }),
        token(STATUE, { type: 'object', hp: null }),
      ]),
    },
  })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  gmA = request.agent(app);
  gmB = request.agent(app);
  player = request.agent(app);
  for (const [agent, user] of [[gmA, gmUser], [gmB, gmUser], [player, playerUser]] as const) {
    expect((await agent.post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
  }
});

afterAll(async () => {
  await prisma.map.deleteMany({ where: { campaignId } });
  await cleanupCampaigns([campaignId]);
  await cleanupUsers([gmId, playerId]);
  await prisma.$disconnect();
});

const url = (tokenId = OGRE) => `/api/campaigns/${campaignId}/maps/${mapId}/tokens/${tokenId}`;
const storedHp = async (tokenId = OGRE) =>
  readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId }, select: { tokens: true } })).tokens).find((t) => t.id === tokenId)?.hp;
const setHp = async (hp: { current: number; max: number; temp: number }) => {
  expect((await gmA.put(url()).send({ hp })).status).toBe(200);
};

describe('hpChange on a creature token', () => {
  it('counts two damage deltas sent at the same time, from two clients', async () => {
    await setHp({ current: 59, max: 59, temp: 0 });

    const [a, b] = await Promise.all([
      gmA.put(url()).send({ hpChange: { delta: -7 } }),
      gmB.put(url()).send({ hpChange: { delta: -12 } }),
    ]);

    expect([a.status, b.status]).toEqual([200, 200]);
    expect(await storedHp()).toEqual({ current: 40, max: 59, temp: 0 });
  });

  it('counts every one of many deltas sent at once, damage and healing mixed', async () => {
    await setHp({ current: 30, max: 59, temp: 0 });
    const deltas = [-3, -3, -3, -3, 5, -1, -1, 2];

    const answers = await Promise.all(deltas.map((delta, i) => (i % 2 ? gmB : gmA).put(url()).send({ hpChange: { delta } })));

    expect(answers.map((r) => r.status)).toEqual(deltas.map(() => 200));
    expect((await storedHp())?.current).toBe(30 + deltas.reduce((sum, d) => sum + d, 0));
  });

  it('answers with the token as stored after the change', async () => {
    await setHp({ current: 20, max: 59, temp: 0 });
    const res = await gmA.put(url()).send({ hpChange: { delta: -4 } });
    expect(res.status).toBe(200);
    expect(res.body.token.hp).toEqual({ current: 16, max: 59, temp: 0 });
  });

  it('takes damage from temporary hit points first, and heals no higher than the maximum', async () => {
    await setHp({ current: 50, max: 59, temp: 5 });
    expect((await gmA.put(url()).send({ hpChange: { delta: -8 } })).status).toBe(200);
    expect(await storedHp()).toEqual({ current: 47, max: 59, temp: 0 });
    expect((await gmA.put(url()).send({ hpChange: { delta: 100 } })).status).toBe(200);
    expect(await storedHp()).toEqual({ current: 59, max: 59, temp: 0 });
  });

  it('sets temporary hit points without touching current ones changed meanwhile', async () => {
    await setHp({ current: 59, max: 59, temp: 0 });
    // Damage lands first; the grant, made from a card that still showed 59, keeps it.
    expect((await gmA.put(url()).send({ hpChange: { delta: -9 } })).status).toBe(200);
    expect((await gmB.put(url()).send({ hpChange: { temp: 6 } })).status).toBe(200);
    expect(await storedHp()).toEqual({ current: 50, max: 59, temp: 6 });
  });

  it("is the GM's \"set to\" with current, the temporary hit points kept", async () => {
    await setHp({ current: 40, max: 59, temp: 3 });
    expect((await gmA.put(url()).send({ hpChange: { current: 12 } })).status).toBe(200);
    expect(await storedHp()).toEqual({ current: 12, max: 59, temp: 3 });
    expect((await gmA.put(url()).send({ hpChange: { current: 500 } })).status).toBe(200);
    expect((await storedHp())?.current).toBe(59);
  });

  it('is refused to a player, even the controller', async () => {
    await setHp({ current: 59, max: 59, temp: 0 });
    const res = await player.put(url()).send({ hpChange: { delta: 10 } });
    expect(res.status).toBe(403);
    expect(res.body.message).toBe('Only the DM can update token field: hpChange');
    expect((await storedHp())?.current).toBe(59);
  });

  it.each([
    [{ delta: 1.5 }],
    [{ delta: -1, temp: 2 }],
    [{ heal: 3 }],
    [{ temp: -1 }],
    [7],
  ])('refuses a malformed change %j', async (hpChange) => {
    const res = await gmA.put(url()).send({ hpChange });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/hpChange/);
  });

  it('refuses hp and hpChange together', async () => {
    const res = await gmA.put(url()).send({ hp: { current: 1, max: 59, temp: 0 }, hpChange: { delta: -1 } });
    expect(res.status).toBe(400);
  });

  it("refuses a character's token, whose hit points are its sheet's, and a token that keeps none", async () => {
    const hero = await gmA.put(url(HERO)).send({ hpChange: { delta: -3 } });
    expect(hero.status).toBe(400);
    expect((await storedHp(HERO))?.current).toBe(10);
    const statue = await gmA.put(url(STATUE)).send({ hpChange: { delta: -3 } });
    expect(statue.status).toBe(400);
    expect(statue.body.message).toBe('That token keeps no hit points');
  });
});
