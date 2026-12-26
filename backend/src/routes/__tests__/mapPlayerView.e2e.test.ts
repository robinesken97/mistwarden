/**
 * The GM's look at what a player is sent of a map: GET .../player-view.
 *
 * It answers with the projection the map, areas and drawings requests use, for
 * any map of the campaign, so the GM can check a prepared one before showing it.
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

describe('the player view of a map', () => {
  let gmId: string;
  let playerId: string;
  let campaignId: string;
  let preparedId: string;
  let gm: ReturnType<typeof request.agent>;
  let player: ReturnType<typeof request.agent>;

  const token = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
    id, name, imageUrl: '', position: { x: 3, y: 3 }, size: { width: 1, height: 1 }, layer: 'token',
    visible: true, controlledBy: null, rotation: 0, conditions: [], metadata: {}, ...extra,
  });
  const view = (query = '') => `/api/campaigns/${campaignId}/maps/${preparedId}/player-view${query}`;

  beforeAll(async () => {
    const gmUser = await createTestUser({ displayName: 'Player View DM' });
    const playerUser = await createTestUser({ displayName: 'Player View Player' });
    gmId = gmUser.id;
    playerId = playerUser.id;
    const campaign = await createTestCampaign(gmId, { name: 'Player View' });
    campaignId = campaign.id;
    await prisma.campaignMembership.createMany({
      data: [
        { userId: gmId, campaignId, role: 'GM', characterIds: [] },
        { userId: playerId, campaignId, role: 'PLAYER', characterIds: [] },
      ],
    });
    preparedId = (await prisma.map.create({
      data: {
        campaignId, name: 'The Crypt', imageUrl: '/api/assets/maps/placeholder', baseLayerUrl: '/api/assets/maps/placeholder',
        width: 20, height: 16, gridSize: 50, annotations: [], fogEnabled: false,
        tokens: [token('seen', 'Guard', { nameHidden: true }), token('hidden', 'Lurker', { visible: false })],
        wallSegments: [{ id: 'd1', x1: 0, y1: 0, x2: 50, y2: 0, type: 'door-closed', secret: true }],
      },
    })).id;
    const area = { mapId: preparedId, shape: 'sphere', anchorX: 175, anchorY: 625, sizeFt: 10 };
    await prisma.mapArea.create({ data: { ...area, label: 'Aura of the guard', followTokenId: 'seen' } });
    await prisma.mapArea.create({ data: { ...area, label: 'Aura of the lurker', followTokenId: 'hidden' } });
    await prisma.mapArea.create({ data: { ...area, label: 'Trap', kind: 'trigger', hiddenFromPlayers: true } });
    const drawing = { mapId: preparedId, kind: 'text', color: '#000000', width: 2, points: [{ x: 10, y: 10 }] };
    await prisma.mapDrawing.create({ data: { ...drawing, text: 'Read me' } });
    await prisma.mapDrawing.create({ data: { ...drawing, text: 'DM note', audience: 'GM' } });

    gm = request.agent(app);
    await gm.post('/api/auth/login').send({ email: gmUser.email, password: TEST_PASSWORD });
    player = request.agent(app);
    await player.post('/api/auth/login').send({ email: playerUser.email, password: TEST_PASSWORD });
  });

  afterAll(async () => {
    await prisma.map.deleteMany({ where: { campaignId } });
    await cleanupCampaigns([campaignId]);
    await cleanupUsers([gmId, playerId]);
  });

  it('answers with what a player is sent of a map not shown yet', async () => {
    for (const query of [`?userId=${playerId}`, '']) {
      const res = await gm.get(view(query));
      expect(res.status).toBe(200);
      expect(res.body.map.tokens.map((t: { id: string; name: string }) => [t.id, t.name])).toEqual([['seen', '']]);
      expect(res.body.map.wallSegments.map((w: { type: string }) => w.type)).toEqual(['wall']);
      expect(res.body.areas.map((a: { label: string }) => a.label)).toEqual(['Aura of the guard']);
      expect(res.body.drawings.map((d: { text: string }) => d.text)).toEqual(['Read me']);
      expect(res.body.globalLight).toBe(res.body.map.globalIllumination);
    }
  });

  it('is the GM\'s alone', async () => {
    expect((await player.get(view())).status).toBe(403);
  });

  it('takes only a player or spectator of this campaign, and a map of it', async () => {
    expect((await gm.get(view(`?userId=${gmId}`))).status).toBe(404);
    expect((await gm.get(view('?userId=nobody'))).status).toBe(404);
    expect((await gm.get(view(`?userId=${playerId}&userId=${playerId}`))).status).toBe(404);
    expect((await gm.get(`/api/campaigns/${campaignId}/maps/nothing/player-view`)).status).toBe(404);
  });
});
