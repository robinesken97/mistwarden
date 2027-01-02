// Added for Mistwarden on 2026-12-14 (C-p08).
/**
 * A map's difficult squares (PUT /maps/:id `difficultCells`): checked, each
 * square kept once, sent to every member, and copied with the map.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns, TEST_PASSWORD } from '../../__tests__/helpers/db';

const app = createTestApp();

describe('difficult terrain on a map', () => {
  let gmId: string;
  let playerId: string;
  let campaignId: string;
  let mapId: string;
  let gm: ReturnType<typeof request.agent>;
  let player: ReturnType<typeof request.agent>;

  beforeAll(async () => {
    const gmUser = await createTestUser({ displayName: 'Terrain DM' });
    const playerUser = await createTestUser({ displayName: 'Terrain player' });
    [gmId, playerId] = [gmUser.id, playerUser.id];
    campaignId = (await createTestCampaign(gmId, { name: 'Terrain' })).id;
    await prisma.campaignMembership.createMany({ data: [
      { userId: gmId, campaignId, role: 'GM', characterIds: [] },
      { userId: playerId, campaignId, role: 'PLAYER', characterIds: [] },
    ] });
    gm = request.agent(app);
    await gm.post('/api/auth/login').send({ email: gmUser.email, password: TEST_PASSWORD });
    player = request.agent(app);
    await player.post('/api/auth/login').send({ email: playerUser.email, password: TEST_PASSWORD });
    mapId = (await prisma.map.create({ data: {
      campaignId, name: 'Bog', imageUrl: '/api/assets/maps/placeholder', baseLayerUrl: '/api/assets/maps/placeholder',
      width: 10, height: 8, gridSize: 50, tokens: [], annotations: [],
    } })).id;
    await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId, status: 'ACTIVE' } });
  });

  afterAll(async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
    await prisma.map.deleteMany({ where: { campaignId } });
    await cleanupCampaigns([campaignId]);
    await cleanupUsers([gmId, playerId]);
    await prisma.$disconnect();
  });

  const put = (body: Record<string, unknown>) => gm.put(`/api/campaigns/${campaignId}/maps/${mapId}`).send(body);

  it('keeps each square once, and refuses one off the map or not whole', async () => {
    const done = await put({ difficultCells: [{ x: 1, y: 2 }, { x: 1, y: 2 }, { x: 9, y: 7 }] });
    expect(done.status).toBe(200);
    expect(done.body.map.difficultCells).toEqual([{ x: 1, y: 2 }, { x: 9, y: 7 }]);
    expect((await put({ difficultCells: [{ x: 10, y: 0 }] })).status).toBe(400);
    expect((await put({ difficultCells: [{ x: 1.5, y: 0 }] })).status).toBe(400);
    expect((await put({ difficultCells: 'all' })).status).toBe(400);
    expect((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).difficultCells).toEqual([{ x: 1, y: 2 }, { x: 9, y: 7 }]);
  });

  it('is sent to a player with the map, and only the GM paints it', async () => {
    const seen = await player.get(`/api/campaigns/${campaignId}/maps/${mapId}`);
    expect(seen.status).toBe(200);
    expect((seen.body.map ?? seen.body).difficultCells).toEqual([{ x: 1, y: 2 }, { x: 9, y: 7 }]);
    expect((await player.put(`/api/campaigns/${campaignId}/maps/${mapId}`).send({ difficultCells: [] })).status).toBe(403);
  });

  it('goes with a copy of the map', async () => {
    const copy = await gm.post(`/api/campaigns/${campaignId}/maps/${mapId}/duplicate`).send({});
    expect(copy.status).toBe(201);
    expect(copy.body.map.difficultCells).toEqual([{ x: 1, y: 2 }, { x: 9, y: 7 }]);
  });

  it('stays on the picture when the grid or the size changes', async () => {
    const painted = async () => (await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).difficultCells;
    expect((await put({ difficultCells: [{ x: 1, y: 2 }, { x: 9, y: 0 }] })).status).toBe(200);
    // Squares of half the side over the same picture: each old one is four.
    expect((await put({ width: 20, height: 16, gridSize: 25 })).status).toBe(200);
    expect(await painted()).toEqual([
      { x: 2, y: 5 }, { x: 3, y: 5 }, { x: 2, y: 4 }, { x: 3, y: 4 },
      { x: 18, y: 1 }, { x: 19, y: 1 }, { x: 18, y: 0 }, { x: 19, y: 0 },
    ]);
    // A picture at a size of its own stays put as the frame grows downward: two rows more count two up, and stay bare.
    expect((await put({ width: 10, height: 8, gridSize: 50 })).status).toBe(200);
    expect((await put({ pictureWidth: 500, pictureHeight: 400 })).status).toBe(200);
    expect((await put({ height: 10 })).status).toBe(200);
    expect(await painted()).toEqual([{ x: 1, y: 4 }, { x: 9, y: 2 }]);
  });

  it('is kept on hexes too, each on the map, and stays on the picture as the grid becomes one of hexes', async () => {
    const painted = async () => (await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).difficultCells;
    expect((await put({ height: 10, difficultCells: [{ x: 4, y: 4 }, { x: 5, y: 4 }] })).status).toBe(200);
    expect((await put({ gridType: 'hexPointy' })).status).toBe(200);
    // The hex row centred 288.7 px down lies in the square row from 250 to 300; the one above it (245.4) does not.
    expect(await painted()).toEqual([{ x: 4, y: 4 }, { x: 5, y: 4 }]);
    // Eleven rows of hexes fit on ten squares; a shifted row is one short.
    expect((await put({ difficultCells: [{ x: 3, y: 10 }] })).status).toBe(200);
    expect((await put({ difficultCells: [{ x: 9, y: 9 }] })).status).toBe(400);
    expect((await put({ difficultCells: [{ x: 3, y: 11 }] })).status).toBe(400);
    expect(await painted()).toEqual([{ x: 3, y: 10 }]);
  });
});
