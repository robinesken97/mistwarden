/**
 * The token-moved hook after a token PUT — End-to-End Tests
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import type { Token } from '../../websocket/shared';
import { onTokenMoved, type TokenMovedEvent } from '../../services/tokenMoved';
import {
  prisma,
  createTestUser,
  createTestCampaign,
  cleanupUsers,
  cleanupCampaigns,
  TEST_PASSWORD,
} from '../../__tests__/helpers/db';

const app = createTestApp();

function token(id: string, extra: Partial<Token> = {}): Token {
  return {
    id, name: id, imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: 'token',
    visible: true, controlledBy: null, rotation: 0, conditions: [], metadata: {}, ...extra,
  };
}

describe('token PUT fires the token-moved hook', () => {
  let gmId: string;
  let campaignId: string;
  let mapId: string;
  let gm: ReturnType<typeof request.agent>;
  let heard: TokenMovedEvent[];
  let off: () => void;

  beforeAll(async () => {
    const gmUser = await createTestUser({ displayName: 'Hook DM' });
    gmId = gmUser.id;
    campaignId = (await createTestCampaign(gmId, { name: 'Move hook' })).id;
    await prisma.campaignMembership.create({ data: { userId: gmId, campaignId, role: 'GM', characterIds: [] } });
    gm = request.agent(app);
    await gm.post('/api/auth/login').send({ email: gmUser.email, password: TEST_PASSWORD });
    mapId = (await prisma.map.create({
      data: {
        campaignId, name: 'Hook Map', imageUrl: '/api/assets/maps/placeholder', baseLayerUrl: '/api/assets/maps/placeholder',
        width: 10, height: 10, gridSize: 50, tokens: [], annotations: [],
      },
    })).id;
    await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId, status: 'ACTIVE' } });
  });

  afterAll(async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
    await prisma.map.deleteMany({ where: { campaignId } });
    await cleanupCampaigns([campaignId]);
    await cleanupUsers([gmId]);
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    await prisma.map.update({
      where: { id: mapId },
      data: {
        tokens: [
          token('hero', { position: { x: 2, y: 3 } }),
          token('horse', { position: { x: 5, y: 5 } }),
          token('rider', { position: { x: 6, y: 6 }, mountedOn: 'horse' }),
        ] as never,
      },
    });
    heard = [];
    off = onTokenMoved((e) => { heard.push(e); });
  });
  afterEach(() => off());

  const put = (tokenId: string, body: Record<string, unknown>) =>
    gm.put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/${tokenId}`).send(body);

  it('fires once with the old and new square when the position changes', async () => {
    const res = await put('hero', { position: { x: 4, y: 3 } });
    expect(res.status).toBe(200);
    expect(heard).toEqual([{ campaignId, mapId, tokenId: 'hero', from: { x: 2, y: 3 }, to: { x: 4, y: 3 }, byUserId: gmId, kind: 'put', group: ['hero'], groupFrom: new Map([['hero', { x: 2, y: 3 }]]), fogFollowed: true }]);
  });

  it('does not fire when the position is untouched or sent unchanged', async () => {
    expect((await put('hero', { name: 'Renamed' })).status).toBe(200);
    expect((await put('hero', { position: { x: 2, y: 3 } })).status).toBe(200);
    expect(heard).toEqual([]);
  });

  it('does not fire when the write is refused', async () => {
    expect((await put('hero', { position: { x: 99, y: 3 } })).status).toBe(400);
    expect(heard).toEqual([]);
  });

  it('fires once per token a move carries, the mount\'s rider included', async () => {
    const res = await put('horse', { position: { x: 3, y: 3 } });
    expect(res.status).toBe(200);
    expect(heard.map((e) => [e.tokenId, e.from, e.to])).toEqual([
      ['horse', { x: 5, y: 5 }, { x: 3, y: 3 }],
      ['rider', { x: 6, y: 6 }, { x: 4, y: 4 }],
    ]);
  });
});
