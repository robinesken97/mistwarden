/**
 * A token linked to a creature through the token update route (as the MCP's
 * update_token does) takes the creature's stat block, and its full hit points
 * when it has none, as placing the creature from the library does: the token
 * card's Stat block reads the token's own. Only a creature the campaign may
 * use is linked.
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
let campaignId: string;
let otherCampaignId: string;
let mapId: string;
let gm: ReturnType<typeof request.agent>;
const creatureIds: string[] = [];

const PLAIN = randomUUID();
const HURT = randomUUID();
const statBlock = { ac: 13, hpMax: 11, speed: '40 ft.', abilities: { str: 12, dex: 15, con: 12, int: 3, wis: 12, cha: 6 }, challengeRating: '1/4' };
const token = (id: string, extra: Record<string, unknown> = {}) => ({
  id, name: 'Beast', imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: 'token',
  visible: true, rotation: 0, conditions: [], metadata: {}, type: 'npc', ...extra,
});

beforeAll(async () => {
  const gmUser = await createTestUser({ displayName: 'Link DM' });
  gmId = gmUser.id;
  campaignId = (await createTestCampaign(gmId, { name: 'Linked creatures' })).id;
  otherCampaignId = (await createTestCampaign(gmId, { name: 'Someone else' })).id;
  await prisma.campaignMembership.create({ data: { userId: gmId, campaignId, role: 'GM', characterIds: [] } });
  mapId = (await prisma.map.create({
    data: {
      campaignId, name: 'Woods', imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none',
      width: 10, height: 10, gridSize: 50, annotations: [],
      tokens: toJson([token(PLAIN), token(HURT, { hp: { current: 3, max: 20, temp: 0 } })]),
    },
  })).id;
  gm = request.agent(app);
  expect((await gm.post('/api/auth/login').send({ email: gmUser.email, password: TEST_PASSWORD })).status).toBe(200);
});

afterAll(async () => {
  await prisma.creatureTemplate.deleteMany({ where: { id: { in: creatureIds } } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await cleanupCampaigns([campaignId, otherCampaignId]);
  await cleanupUsers([gmId]);
  await prisma.$disconnect();
});

const creature = async (campaign: string | null, extra: Record<string, string> = {}) => {
  const c = await prisma.creatureTemplate.create({ data: { name: 'Wolf', campaignId: campaign, statBlock: { ...statBlock, ...extra } } });
  creatureIds.push(c.id);
  return c.id;
};
const url = (id: string) => `/api/campaigns/${campaignId}/maps/${mapId}/tokens/${id}`;
const stored = async (id: string) =>
  readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId }, select: { tokens: true } })).tokens).find((t) => t.id === id);

describe('linking a token to a creature', () => {
  it("brings the creature's stat block and full hit points to a token without either", async () => {
    const id = await creature(campaignId);
    expect((await gm.put(url(PLAIN)).send({ creatureTemplateId: id })).status).toBe(200);
    const t = await stored(PLAIN);
    expect(t).toMatchObject({ creatureTemplateId: id, statBlock: expect.objectContaining({ ac: 13, challengeRating: '1/4' }), hp: { current: 11, max: 11, temp: 0 } });
  });

  it('keeps the hit points a token already has', async () => {
    const id = await creature(null);
    expect((await gm.put(url(HURT)).send({ creatureTemplateId: id })).status).toBe(200);
    expect((await stored(HURT))?.hp).toEqual({ current: 3, max: 20, temp: 0 });
    expect((await stored(HURT))?.statBlock).toMatchObject({ ac: 13 });
  });

  it("leaves the creature's description on the creature, and keeps one typed on the token", async () => {
    const described = await creature(campaignId, { description: 'From the library.' });
    const place = async (description: string) => {
      const res = await gm.post(`/api/campaigns/${campaignId}/maps/${mapId}/tokens`)
        .send({ name: 'Wolf', position: { x: 2, y: 2 }, creatureTemplateId: described, statBlock: { ...statBlock, description } });
      expect(res.status).toBe(201);
      return (await stored(res.body.token.id))?.statBlock;
    };
    expect(await place('From the library.')).not.toHaveProperty('description');
    expect(await place('Typed on the token.')).toMatchObject({ description: 'Typed on the token.' });
  });

  it('relinks without the new creature\'s description, and keeps the one the token has', async () => {
    const first = await creature(campaignId, { description: 'From the library.' });
    expect((await gm.put(url(PLAIN)).send({ creatureTemplateId: first })).status).toBe(200);
    expect((await stored(PLAIN))?.statBlock).not.toHaveProperty('description');

    expect((await gm.put(url(PLAIN)).send({ statBlock: { ...statBlock, description: 'Typed on the token.' } })).status).toBe(200);
    const second = await creature(campaignId, { description: 'Another.' });
    expect((await gm.put(url(PLAIN)).send({ creatureTemplateId: second })).status).toBe(200);
    expect((await stored(PLAIN))?.statBlock).toMatchObject({ description: 'Typed on the token.' });
  });

  it("refuses another campaign's creature and changes nothing", async () => {
    const id = await creature(otherCampaignId);
    const before = await stored(HURT);
    expect((await gm.put(url(HURT)).send({ creatureTemplateId: id })).status).toBe(404);
    expect(await stored(HURT)).toEqual(before);
  });
});
