/**
 * asset.framing.updated (Mistwarden): a reframed token picture is announced
 * to the sockets of the campaigns that may show it, and only to those that
 * may read it, so the id of a picture a player is not shown never reaches
 * them.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';

const UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'mistwarden-framing-ws-'));
process.env.UPLOAD_DIR = UPLOAD_DIR;

import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { createWsTestServer, expectNoEvent, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';

jest.setTimeout(30000);

const app = createTestApp();
let server: WsTestServer;
const userIds: string[] = [];
const clients: ClientSocket[] = [];

beforeAll(async () => {
  server = await createWsTestServer();
});

afterAll(async () => {
  for (const c of clients) c.disconnect();
  await server.close();
  await prisma.asset.deleteMany({ where: { uploadedById: { in: userIds } } });
  await prisma.campaign.deleteMany({ where: { ownerId: { in: userIds } } });
  await cleanupUsers(userIds);
  await prisma.$disconnect();
  fs.rmSync(UPLOAD_DIR, { recursive: true, force: true });
});

it('reaches the members who may read the picture, and no one else', async () => {
  const gm = await createTestUser({ displayName: 'Framing Event DM' });
  const player = await createTestUser({ displayName: 'Framing Event Player' });
  userIds.push(gm.id, player.id);
  const campaignId = (await createTestCampaign(gm.id, { name: 'Framing Events' })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: gm.id, campaignId, role: 'GM', characterIds: [] },
      { userId: player.id, campaignId, role: 'PLAYER', characterIds: [] },
    ],
  });
  // The GM's own picture, which nothing on the table uses yet.
  const file = path.join(UPLOAD_DIR, 'fox.png');
  fs.writeFileSync(file, Buffer.from('x'));
  const asset = await prisma.asset.create({
    data: {
      type: 'TOKEN', scope: 'USER', uploadedById: gm.id, filename: 'fox.png', originalName: 'Fox.png',
      mimeType: 'image/png', fileSize: 1, filePath: file, name: 'Fox',
    },
  });

  const gmSocket = await server.connectAndAuth(await server.loginAs(gm.id), campaignId);
  const playerSocket = await server.connectAndAuth(await server.loginAs(player.id), campaignId);
  clients.push(gmSocket, playerSocket);
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email: gm.email, password: TEST_PASSWORD })).status).toBe(200);

  const first = { focusX: 0.2, focusY: 0.3, zoom: 2 };
  const toGm = waitForEvent(gmSocket, 'asset.framing.updated');
  const notToPlayer = expectNoEvent(playerSocket, 'asset.framing.updated');
  expect((await agent.patch(`/api/assets/${asset.id}/framing`).send(first)).status).toBe(200);
  expect(await toGm).toEqual({ assetId: asset.id, ...first });
  await notToPlayer;

  // Once a token on the map the players see shows it, the player is told too.
  const map = await prisma.map.create({
    data: {
      campaignId, name: 'Glade', imageUrl: '', baseLayerUrl: '', width: 5, height: 5, gridSize: 50, annotations: [],
      tokens: [{ id: 't1', name: 'Fox', imageUrl: `/api/assets/tokens/${asset.id}`, position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', visible: true }],
    },
  });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: map.id } });
  const second = { focusX: 0.8, focusY: 0.1, zoom: 3 };
  const toPlayer = waitForEvent(playerSocket, 'asset.framing.updated');
  expect((await agent.patch(`/api/assets/${asset.id}/framing`).send(second)).status).toBe(200);
  expect(await toPlayer).toEqual({ assetId: asset.id, ...second });

  // The cut of its card goes along when that is what changed, and only then.
  const card = { focusX: 0.5, focusY: 0, zoom: 1.5 };
  for (const change of [card, null]) {
    const cardToPlayer = waitForEvent(playerSocket, 'asset.framing.updated');
    expect((await agent.patch(`/api/assets/${asset.id}/framing`).send({ card: change })).status).toBe(200);
    expect(await cardToPlayer).toEqual({ assetId: asset.id, ...second, card: change });
  }
});
