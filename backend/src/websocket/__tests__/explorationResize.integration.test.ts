// Added for Mistwarden on 2026-12-27.
/**
 * A map edit that moves the ground under a player's explored memory
 * (PUT /maps/:id, remapMemory) and a report of what that player sees, at the
 * same moment: neither writes over the other, and what was seen on the map as
 * it was is not stored at places of the map as it is.
 *
 * The map is 4 by 4 squares of 50 px, 32 by 32 parts. The edit makes its
 * picture twice as large, so old part (0, 0) is now parts 0, 1, 32 and 33.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import request from 'supertest';
import { randomUUID } from 'crypto';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { partsHeld, sees } from '../../__tests__/helpers/exploredParts';
import { readMemory, storedMemory } from '../../utils/exploredMemory';
import { createWsTestServer, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';

jest.setTimeout(30000);

const MAP = { width: 4, height: 4, gridSize: 50, gridOffsetX: 0, gridOffsetY: 0 };
const TWICE = { pictureWidth: 400, pictureHeight: 400 };

let server: WsTestServer;
let gm: ReturnType<typeof request.agent>;
let gmId: string;
let playerId: string;
let playerCookie: string;
let campaignId: string;
let mapId: string;

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const mine = () => ({ mapId_userId: { mapId, userId: playerId } });
const memoryOf = (parts: number[]) => {
  const bits = new Uint8Array(128);
  for (const i of parts) bits[i >> 3] |= 1 << (i & 7);
  return storedMemory(MAP, bits);
};
const store = (tx: Pick<typeof prisma, 'mapExploration'>, parts: number[]) =>
  tx.mapExploration.upsert({ where: mine(), create: { mapId, userId: playerId, explored: memoryOf(parts) }, update: { explored: memoryOf(parts) } });
const remembered = async () => partsHeld(readMemory(MAP, (await prisma.mapExploration.findUnique({ where: mine() }))?.explored ?? null));

beforeAll(async () => {
  const run = randomUUID().slice(0, 8);
  const user = await createTestUser({ email: `resize-gm-${run}@test.mistwarden.local` });
  gmId = user.id;
  playerId = (await createTestUser({ email: `resize-player-${run}@test.mistwarden.local` })).id;
  campaignId = (await createTestCampaign(gmId, { name: `Resize ${run}` })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: gmId, campaignId, role: 'GM', characterIds: [] },
      { userId: playerId, campaignId, role: 'PLAYER', characterIds: [] },
    ],
  });
  server = await createWsTestServer();
  playerCookie = await server.loginAs(playerId);
  gm = request.agent(createTestApp());
  expect((await gm.post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
});

beforeEach(async () => {
  mapId = (await prisma.map.create({
    data: {
      campaignId, name: 'Resized', imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none',
      width: 4, height: 4, gridSize: 50, tokens: [], annotations: [], lightingEnabled: true, explorationEnabled: true,
    },
  })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
});

afterAll(async () => {
  await server?.close();
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await cleanupCampaigns([campaignId]);
  await cleanupUsers([gmId, playerId]);
  await prisma.$disconnect();
});

it.each([['of a player who remembers some of it', [0]], ['that is the first of its player', []]])('moves a write under way %s along with the rest', async (_name, before) => {
  if (before.length) await store(prisma, before);
  // The write has read the old row and holds the player's lock while the GM edits the map.
  const edit = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${mapId}), hashtext(${playerId}))`;
    const put = gm.put(`/api/campaigns/${campaignId}/maps/${mapId}`).send(TWICE).then((res) => res);
    await pause(500);
    await store(tx, [0, 1]);
    return { put };
  });
  expect((await edit.put).status).toBe(200);
  expect(await remembered()).toEqual([0, 1, 2, 3, 32, 33, 34, 35]);
});

it('drops a write that waited while the map was edited', async () => {
  await store(prisma, [0]);
  const player = await server.connectAndAuth(playerCookie, campaignId);
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${mapId}), hashtext(${playerId}))`;
    player.emit('exploration:reveal', { mapId, ...sees(MAP, [500]) });
    await pause(500);
    await tx.map.update({ where: { id: mapId }, data: TWICE });
    await store(tx, [0, 1, 32, 33]);
  });
  await pause(500);
  expect(await remembered()).toEqual([0, 1, 32, 33]);
  player.disconnect();
});

it('refuses a report made before the page heard of the edit', async () => {
  expect((await gm.put(`/api/campaigns/${campaignId}/maps/${mapId}`).send(TWICE)).status).toBe(200);
  const player = await server.connectAndAuth(playerCookie, campaignId);
  const state = waitForEvent(player, 'exploration:state');
  player.emit('exploration:reveal', { mapId, ...sees(MAP, [500]) });
  player.emit('exploration:reveal', { mapId, ...sees({ ...MAP, ...TWICE }, [7]) });
  await state;
  expect(await remembered()).toEqual([7]);
  player.disconnect();
});
