/**
 * The token-moved hook after a drop (token.move.end).
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import { prisma } from '../../config/database';
import { onTokenMoved, type TokenMovedEvent } from '../../services/tokenMoved';
import { createWsTestServer, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';

jest.setTimeout(20000);

const runId = randomUUID().slice(0, 8);

let server: WsTestServer;
let gmId: string;
let moverId: string;
let campaignId: string;
let mapId: string;
let gmCookie: string;
let moverCookie: string;

function token(id: string, controlledBy: string | null, x: number, extra: Record<string, unknown> = {}) {
  return {
    id, name: id, imageUrl: '/api/assets/tokens/none', position: { x, y: 1 }, size: { width: 1, height: 1 },
    layer: 'token', visible: true, controlledBy, rotation: 0, conditions: [], metadata: {}, ...extra,
  };
}

beforeAll(async () => {
  const [gm, mover] = await Promise.all(['dm', 'mover'].map((name) =>
    prisma.user.create({ data: { email: `movehook-${name}-${runId}@test.mistwarden.local`, passwordHash: 'not-used-by-socket-auth', displayName: `Hook ${name}` } })));
  gmId = gm.id;
  moverId = mover.id;
  campaignId = (await prisma.campaign.create({ data: { name: `Move hook ${runId}`, ownerId: gmId, vibeSettings: {}, status: 'ACTIVE' } })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: gmId, campaignId, role: 'GM', characterIds: [] },
      { userId: moverId, campaignId, role: 'PLAYER', characterIds: [] },
    ],
  });
  mapId = (await prisma.map.create({
    data: {
      campaignId, name: 'Move hook', imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none',
      width: 20, height: 20, annotations: [], lightingEnabled: false, tokens: [],
    },
  })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  [gmCookie, moverCookie] = await Promise.all([server.loginAs(gmId), server.loginAs(moverId)]);
});

afterAll(async () => {
  await server?.close();
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, moverId] } } });
  await prisma.$disconnect();
});

describe('token.move.end fires the token-moved hook', () => {
  let heard: TokenMovedEvent[];
  let off: () => void;
  beforeEach(async () => {
    await prisma.map.update({
      where: { id: mapId },
      data: { tokens: [token('scout', moverId, 3), token('horse', null, 8), token('rider', null, 9, { mountedOn: 'horse' })] },
    });
    heard = [];
    off = onTokenMoved((e) => { heard.push(e); });
  });
  afterEach(() => off());

  it('fires once with the dropped square, after the move was told to the table', async () => {
    const mover = await server.connectAndAuth(moverCookie, campaignId);
    const told = waitForEvent(mover, 'token.moved');
    mover.emit('token.move.start', { tokenId: 'scout', mapId });
    mover.emit('token.move.end', { tokenId: 'scout', mapId, x: 6, y: 1 });
    await told;
    await new Promise((r) => setTimeout(r, 300));
    const [{ tokens, ...event }] = heard;
    expect(heard).toHaveLength(1);
    expect(event).toEqual({ campaignId, mapId, tokenId: 'scout', from: { x: 3, y: 1 }, to: { x: 6, y: 1 }, byUserId: moverId, kind: 'move', group: ['scout'], groupFrom: new Map([['scout', { x: 3, y: 1 }]]) });
    // The map as the move left it goes along, for who would read it again.
    expect(tokens?.find((t) => t.id === 'scout')?.position).toEqual({ x: 6, y: 1 });
    mover.disconnect();
  });

  it('fires once per token a mount carries along', async () => {
    const gm = await server.connectAndAuth(gmCookie, campaignId);
    const told = waitForEvent(gm, 'token.moved');
    gm.emit('token.move.start', { tokenId: 'horse', mapId });
    gm.emit('token.move.end', { tokenId: 'horse', mapId, x: 5, y: 1 });
    await told;
    await new Promise((r) => setTimeout(r, 300));
    expect(heard.map((e) => [e.tokenId, e.from, e.to])).toEqual([
      ['horse', { x: 8, y: 1 }, { x: 5, y: 1 }],
      ['rider', { x: 9, y: 1 }, { x: 6, y: 1 }],
    ]);
    gm.disconnect();
  });

  it('does not fire for a drop that is refused', async () => {
    const mover = await server.connectAndAuth(moverCookie, campaignId);
    const refused = waitForEvent(mover, 'error');
    mover.emit('token.move.start', { tokenId: 'horse', mapId });
    mover.emit('token.move.end', { tokenId: 'horse', mapId, x: 5, y: 1 });
    await refused;
    await new Promise((r) => setTimeout(r, 300));
    expect(heard).toEqual([]);
    mover.disconnect();
  });
});
