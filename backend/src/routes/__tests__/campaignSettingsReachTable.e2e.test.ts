/**
 * Saving Campaign Settings tells the table.
 *
 * `PUT /api/campaigns/:campaignId` stored the change and told nobody, so a
 * player already at the table kept the settings their page loaded. A chat
 * cooldown turned on reached them only when the server refused their second
 * message, and their chat box never counted down until they reloaded.
 *
 * The save now sends every member `campaign.settings.updated` with the
 * campaign's name, description, game system and chat cooldown as stored.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupCampaigns, cleanupUsers, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { createWsTestServer, waitForEvent, expectNoEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import type { Socket as ClientSocket } from 'socket.io-client';

jest.setTimeout(30000);

type SettingsSaved = {
  campaignId: string; name: string; description: string | null; gameSystem: string | null;
  chatCooldownEnabled: boolean; chatCooldownSeconds: number;
};

const app = createTestApp();
let server: WsTestServer;
let gmId: string;
let playerId: string;
let campaignId: string;
let gmRest: ReturnType<typeof request.agent>;
let player: ClientSocket;

beforeAll(async () => {
  const stamp = randomUUID().slice(0, 8);
  const gmUser = await createTestUser({ email: `settings-table-dm-${stamp}@test.mistwarden.local`, displayName: 'GM' });
  const playerUser = await createTestUser({ email: `settings-table-player-${stamp}@test.mistwarden.local`, displayName: 'Player' });
  gmId = gmUser.id;
  playerId = playerUser.id;
  campaignId = (await createTestCampaign(gmId, { name: `Settings reach the table ${stamp}` })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: gmId, campaignId, role: 'GM', characterIds: [] },
      { userId: playerId, campaignId, role: 'PLAYER', characterIds: [] },
    ],
  });
  gmRest = request.agent(app);
  expect((await gmRest.post('/api/auth/login').send({ email: gmUser.email, password: TEST_PASSWORD })).status).toBe(200);
  server = await createWsTestServer();
});

beforeEach(async () => {
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
});

afterEach(() => {
  player.disconnect();
});

afterAll(async () => {
  await server.close();
  await cleanupCampaigns([campaignId]);
  await cleanupUsers([gmId, playerId]);
  await prisma.$disconnect();
});

it('sends every member the chat cooldown the DM turned on', async () => {
  const saved = waitForEvent<SettingsSaved>(player, 'campaign.settings.updated');
  const res = await gmRest.put(`/api/campaigns/${campaignId}`).send({ chatCooldownEnabled: true, chatCooldownSeconds: 7 });
  expect(res.status).toBe(200);

  expect(await saved).toMatchObject({ campaignId, chatCooldownEnabled: true, chatCooldownSeconds: 7 });
});

it('sends the name and description as stored', async () => {
  const saved = waitForEvent<SettingsSaved>(player, 'campaign.settings.updated');
  expect((await gmRest.put(`/api/campaigns/${campaignId}`).send({ name: '  The Drowned Bell ', description: '' })).status).toBe(200);

  expect(await saved).toMatchObject({ campaignId, name: 'The Drowned Bell', description: '' });
});

it('sends the leveling mode and the automation, which the sheet reads', async () => {
  const saved = waitForEvent<SettingsSaved & { advancement: string; automation: unknown }>(player, 'campaign.settings.updated');
  expect((await gmRest.put(`/api/campaigns/${campaignId}`).send({ advancement: 'xp', automation: { slotsOnCast: 'suggest' } })).status).toBe(200);
  expect(await saved).toMatchObject({ campaignId, advancement: 'xp', automation: { slotsOnCast: 'suggest' } });
  expect((await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } })).advancement).toBe('xp');
});

// A rule change reaches an open sheet without a reload (Mistwarden, 2026-12-12).
it('sends the rule parameters, on a save that changes only them', async () => {
  const saved = waitForEvent<SettingsSaved & { rules: unknown; automation: unknown }>(player, 'campaign.settings.updated');
  expect((await gmRest.put(`/api/campaigns/${campaignId}`).send({ rules: { exhaustion: '2024-stacking' } })).status).toBe(200);
  expect(await saved).toMatchObject({ campaignId, rules: { exhaustion: '2024-stacking' } });
});

it('sends whether players see AC and DC, on a save that changes only that', async () => {
  for (const playersSeeTargetNumbers of [true, false]) {
    const saved = waitForEvent<SettingsSaved & { playersSeeTargetNumbers: boolean }>(player, 'campaign.settings.updated');
    expect((await gmRest.put(`/api/campaigns/${campaignId}`).send({ playersSeeTargetNumbers })).status).toBe(200);
    expect(await saved).toMatchObject({ campaignId, playersSeeTargetNumbers });
  }
});

it('refuses a leveling mode that is neither, and a player setting one', async () => {
  expect((await gmRest.put(`/api/campaigns/${campaignId}`).send({ advancement: 'levels' })).status).toBe(400);
  const playerRest = request.agent(app);
  const user = await prisma.user.findUniqueOrThrow({ where: { id: playerId } });
  expect((await playerRest.post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
  expect((await playerRest.put(`/api/campaigns/${campaignId}`).send({ advancement: 'xp' })).status).toBe(403);
});

it('sends nothing for a refused save', async () => {
  const none = expectNoEvent(player, 'campaign.settings.updated', 500);
  expect((await gmRest.put(`/api/campaigns/${campaignId}`).send({ chatCooldownSeconds: 0 })).status).toBe(400);
  await none;
});
