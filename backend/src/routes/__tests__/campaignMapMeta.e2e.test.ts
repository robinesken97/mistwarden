/**
 * The campaign overview lists every map's metadata for every member. A map's
 * spirit layer is only for the GM and for players who have crossed over, and
 * the map fetch already hides its address from everyone else; the overview
 * must too, since a member of the campaign can fetch the image by that
 * address alone.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import {
  prisma,
  createTestUser,
  createTestCampaign,
  cleanupUsers,
  cleanupCampaigns,
  TEST_PASSWORD,
} from '../../__tests__/helpers/db';

const app = createTestApp();

describe('campaign overview map metadata', () => {
  let gmId: string;
  let playerId: string;
  let campaignId: string;
  let gm: ReturnType<typeof request.agent>;
  let player: ReturnType<typeof request.agent>;

  beforeAll(async () => {
    const gmUser = await createTestUser({ displayName: 'Map Meta DM' });
    gmId = gmUser.id;
    const campaign = await createTestCampaign(gmId, { name: 'Map Meta' });
    campaignId = campaign.id;
    await prisma.campaignMembership.create({
      data: { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    });
    const playerUser = await createTestUser({ displayName: 'Map Meta Player' });
    playerId = playerUser.id;
    await prisma.campaignMembership.create({
      data: { userId: playerId, campaignId, role: 'PLAYER', characterIds: [] },
    });
    const map = await prisma.map.create({
      data: {
        campaignId,
        name: 'Two Layers',
        imageUrl: '/api/assets/maps/material',
        baseLayerUrl: '/api/assets/maps/material',
        spiritLayerUrl: '/api/assets/maps/spirit-secret',
        width: 10,
        height: 10,
        gridSize: 50,
        tokens: [],
        annotations: [],
      },
    });
    // The campaign is showing this map: a player is told about the current map only.
    await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: map.id } });

    gm = request.agent(app);
    await gm.post('/api/auth/login').send({ email: gmUser.email, password: TEST_PASSWORD });
    player = request.agent(app);
    await player.post('/api/auth/login').send({ email: playerUser.email, password: TEST_PASSWORD });
  });

  afterAll(async () => {
    await cleanupCampaigns([campaignId]);
    await cleanupUsers([gmId, playerId]);
    await prisma.$disconnect();
  });

  it('keeps the spirit layer address from a player who cannot see that plane', async () => {
    const res = await player.get(`/api/campaigns/${campaignId}`);
    expect(res.status).toBe(200);
    expect(res.body.campaign.maps).toHaveLength(1);
    expect(res.body.campaign.maps[0].spiritLayerUrl).toBeNull();
    expect(JSON.stringify(res.body)).not.toContain('spirit-secret');
  });

  it('gives the DM the address', async () => {
    const res = await gm.get(`/api/campaigns/${campaignId}`);
    expect(res.status).toBe(200);
    expect(res.body.campaign.maps[0].spiritLayerUrl).toBe('/api/assets/maps/spirit-secret');
  });

  it('sends the current scene picture in the campaign list to the GM alone', async () => {
    const spectatorUser = await createTestUser({ displayName: 'Map Meta Spectator' });
    await prisma.campaignMembership.create({
      data: { userId: spectatorUser.id, campaignId, role: 'SPECTATOR', characterIds: [] },
    });
    const spectator = request.agent(app);
    await spectator.post('/api/auth/login').send({ email: spectatorUser.email, password: TEST_PASSWORD });
    const listed = async (agent: ReturnType<typeof request.agent>) => {
      const res = await agent.get('/api/campaigns');
      expect(res.status).toBe(200);
      return res.body.campaigns.find((c: { id: string }) => c.id === campaignId);
    };

    expect((await listed(gm)).currentMapImageUrl).toBe('/api/assets/maps/material');
    expect(await listed(player)).not.toHaveProperty('currentMapImageUrl');
    expect(await listed(spectator)).not.toHaveProperty('currentMapImageUrl');

    // A picture with a thumbnail is sent as that, with its version.
    const asset = await prisma.asset.create({
      data: {
        type: 'MAP', scope: 'CAMPAIGN', campaignId, uploadedById: gmId,
        filename: 'scene.png', originalName: 'scene.png', name: 'Scene', tags: [], filePath: 'maps/scene.png', thumbnailPath: 'maps/thumb_scene.png', mimeType: 'image/png', fileSize: 1,
      },
    });
    const { currentMapId } = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } });
    await prisma.map.update({ where: { id: currentMapId! }, data: { imageUrl: `/api/assets/maps/${asset.id}?v=2` } });
    expect((await listed(gm)).currentMapImageUrl).toBe(`/api/assets/maps/${asset.id}/thumbnail?v=2`);

    // Someone who was GM and is a player now.
    await prisma.campaignMembership.update({ where: { userId_campaignId: { userId: gmId, campaignId } }, data: { role: 'PLAYER' } });
    expect(await listed(gm)).not.toHaveProperty('currentMapImageUrl');

    await prisma.asset.delete({ where: { id: asset.id } });
    await cleanupUsers([spectatorUser.id]);
  });
});
