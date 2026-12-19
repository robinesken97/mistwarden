/**
 * `playersSeeTargetNumbers` (Mistwarden, 2026-12-19): the table rule "Players see AC and DC" of the Rules tab. Off by
 * default; the GM switches it by PUT /api/campaigns/:id, a player cannot, and every member reads it with the campaign.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns, TEST_PASSWORD } from '../../__tests__/helpers/db';

const app = createTestApp();
let users: string[] = [];
let campaignId: string;
let gm: request.Agent;
let player: request.Agent;

const login = async (email: string) => {
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email, password: TEST_PASSWORD })).status).toBe(200);
  return agent;
};
const stored = async () => (await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } })).playersSeeTargetNumbers;

beforeAll(async () => {
  const gmUser = await createTestUser({ displayName: 'Numbers DM' });
  const playerUser = await createTestUser({ displayName: 'Numbers Player' });
  users = [gmUser.id, playerUser.id];
  campaignId = (await createTestCampaign(gmUser.id, { gameSystem: 'FIFTH_EDITION' })).id;
  await prisma.campaignMembership.createMany({
    data: [{ userId: gmUser.id, campaignId, role: 'GM', characterIds: [] }, { userId: playerUser.id, campaignId, role: 'PLAYER', characterIds: [] }],
  });
  gm = await login(gmUser.email);
  player = await login(playerUser.email);
});

afterAll(async () => {
  await cleanupCampaigns([campaignId]);
  await cleanupUsers(users);
  await prisma.$disconnect();
});

describe('Players see AC and DC', () => {
  it('is off for a campaign that never set it', async () => {
    expect(await stored()).toBe(false);
    expect((await player.get(`/api/campaigns/${campaignId}`)).body.campaign.playersSeeTargetNumbers).toBe(false);
  });

  it('is refused for a player and left as it was', async () => {
    const res = await player.put(`/api/campaigns/${campaignId}`).send({ playersSeeTargetNumbers: true });
    expect(res.status).toBe(403);
    expect(await stored()).toBe(false);
  });

  it('is refused when it is no boolean', async () => {
    const res = await gm.put(`/api/campaigns/${campaignId}`).send({ playersSeeTargetNumbers: 'yes' });
    expect(res.status).toBe(400);
    expect(await stored()).toBe(false);
  });

  it('is switched by the GM, and every member reads it', async () => {
    expect((await gm.put(`/api/campaigns/${campaignId}`).send({ playersSeeTargetNumbers: true })).status).toBe(200);
    expect(await stored()).toBe(true);
    expect((await player.get(`/api/campaigns/${campaignId}`)).body.campaign.playersSeeTargetNumbers).toBe(true);
    expect((await gm.put(`/api/campaigns/${campaignId}`).send({ playersSeeTargetNumbers: false })).status).toBe(200);
    expect(await stored()).toBe(false);
  });
});
