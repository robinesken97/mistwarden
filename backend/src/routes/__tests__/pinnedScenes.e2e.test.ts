// Added for Mistwarden on 2026-12-05.
/**
 * Pinned scenes (PUT /maps/:id with `pinned`): the GM's alone, at most six,
 * never a template, kept in pin order, told live to every GM page and never
 * to a player, and carried by a campaign archive.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { createWsTestServer, expectNoEvent, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';

jest.setTimeout(60000);

const app = createTestApp();
let server: WsTestServer;
let gmId: string;
let playerId: string;
let campaignId: string;
let gm: ReturnType<typeof request.agent>;
let player: ReturnType<typeof request.agent>;
const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), 'pins-'));

async function signIn(email: string) {
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email, password: TEST_PASSWORD })).status).toBe(200);
  return agent;
}

const mapsUrl = (campaign = campaignId) => `/api/campaigns/${campaign}/maps`;
const newMap = async (name: string, data: { isTemplate?: boolean; pinnedAt?: Date; createdAt?: Date; campaignId?: string } = {}) =>
  prisma.map.create({ data: { campaignId, name, imageUrl: '', baseLayerUrl: '', width: 5, height: 5, tokens: [], annotations: [], ...data } });
const pin = (id: string, pinned: unknown) => gm.put(`${mapsUrl()}/${id}`).send({ pinned });

async function joined(userId: string): Promise<ClientSocket> {
  const socket = await server.connectClient(await server.loginAs(userId));
  const ok = waitForEvent(socket, 'authenticated');
  socket.emit('authenticate', { campaignId });
  await ok;
  return socket;
}

beforeAll(async () => {
  const stamp = randomUUID().slice(0, 8);
  const gmUser = await createTestUser({ email: `pin-gm-${stamp}@test.mistwarden.local`, displayName: 'GM' });
  const playerUser = await createTestUser({ email: `pin-player-${stamp}@test.mistwarden.local`, displayName: 'Player' });
  gmId = gmUser.id;
  playerId = playerUser.id;
  campaignId = (await createTestCampaign(gmId, { name: `Pins ${stamp}` })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: gmId, campaignId, role: 'GM', characterIds: [] },
      { userId: playerId, campaignId, role: 'PLAYER', characterIds: [] },
    ],
  });
  gm = await signIn(gmUser.email);
  player = await signIn(playerUser.email);
  server = await createWsTestServer();
});

afterAll(async () => {
  await server.close();
  await prisma.campaign.updateMany({ where: { ownerId: gmId }, data: { currentMapId: null } });
  await prisma.campaign.deleteMany({ where: { ownerId: gmId } });
  await cleanupUsers([gmId, playerId]);
  await prisma.$disconnect();
  fs.rmSync(SCRATCH, { recursive: true, force: true });
});

describe('pinning a scene', () => {
  afterEach(async () => {
    await prisma.map.deleteMany({ where: { campaignId } });
  });

  it('is the DM\'s: a player is refused and never sent a pin', async () => {
    const scene = await newMap('Harbor');
    expect((await player.put(`${mapsUrl()}/${scene.id}`).send({ pinned: true })).status).toBe(403);
    expect((await prisma.map.findUniqueOrThrow({ where: { id: scene.id } })).pinnedAt).toBeNull();

    expect((await pin(scene.id, true)).status).toBe(200);
    await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: scene.id } });
    try {
      const listed = (await player.get(mapsUrl())).body.maps as Array<Record<string, unknown>>;
      expect(listed[0]).not.toHaveProperty('pinnedAt');
      expect((await player.get(`${mapsUrl()}/${scene.id}`)).body.map.pinnedAt).toBeNull();
    } finally {
      await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
    }
  });

  it('stamps the time once: pinning again keeps the place, unpinning clears it', async () => {
    const scene = await newMap('Mill');
    const first = await pin(scene.id, true);
    expect(first.status).toBe(200);
    expect(first.body.map.pinnedAt).toEqual(expect.any(String));
    const again = await pin(scene.id, true);
    expect(again.body.map.pinnedAt).toBe(first.body.map.pinnedAt);
    const off = await pin(scene.id, false);
    expect(off.status).toBe(200);
    expect(off.body.map.pinnedAt).toBeNull();
    expect((await pin(scene.id, 'yes')).status).toBe(400);
  });

  it('refuses a template and a seventh pin, also when six are asked for at once', async () => {
    const template = await newMap('Camp', { isTemplate: true });
    expect((await pin(template.id, true)).status).toBe(409);

    const scenes = await Promise.all(Array.from({ length: 8 }, (_, i) => newMap(`Scene ${i + 1}`)));
    const answers = await Promise.all(scenes.map((s) => pin(s.id, true)));
    expect(answers.filter((a) => a.status === 200)).toHaveLength(6);
    const refused = answers.filter((a) => a.status === 409);
    expect(refused).toHaveLength(2);
    expect(refused[0].body.message).toBe('At most 6 scenes can be pinned. Unpin one first.');
    expect(await prisma.map.count({ where: { campaignId, pinnedAt: { not: null } } })).toBe(6);

    // Unpinning one makes room again.
    const pinned = scenes.filter((_, i) => answers[i].status === 200);
    expect((await pin(pinned[0].id, false)).status).toBe(200);
    expect((await pin(scenes[answers.findIndex((a) => a.status === 409)].id, true)).status).toBe(200);
  });

  it('lists the DM each scene\'s pin time, and copies start unpinned', async () => {
    const scene = await newMap('Lighthouse');
    await pin(scene.id, true);
    const listed = (await gm.get(mapsUrl())).body.maps as Array<{ id: string; pinnedAt: string | null }>;
    expect(listed.find((m) => m.id === scene.id)?.pinnedAt).toEqual(expect.any(String));
    const copy = await gm.post(`${mapsUrl()}/${scene.id}/duplicate`).send({});
    expect(copy.status).toBe(201);
    expect(copy.body.map.pinnedAt).toBeNull();
    const template = await gm.post(`${mapsUrl()}/${scene.id}/save-as-template`).send({});
    expect(template.status).toBe(201);
    expect(template.body.map.pinnedAt).toBeNull();
  });
});

describe('a pin on the live connection', () => {
  afterEach(async () => {
    await prisma.map.deleteMany({ where: { campaignId } });
  });

  it('reaches every DM page, and no player\'s', async () => {
    const scene = await newMap('Quarry');
    const gmSocket = await joined(gmId);
    const playerSocket = await joined(playerId);
    try {
      const told = waitForEvent<{ mapId: string; pinnedAt: string | null }>(gmSocket, 'map:pinned');
      const playerTold = expectNoEvent(playerSocket, 'map:pinned', 500);
      expect((await pin(scene.id, true)).status).toBe(200);
      expect(await told).toEqual({ mapId: scene.id, pinnedAt: expect.any(String) });
      await playerTold;

      // Pinning again changes nothing, so nobody is told.
      const quiet = expectNoEvent(gmSocket, 'map:pinned', 500);
      expect((await pin(scene.id, true)).status).toBe(200);
      await quiet;

      const unpinned = waitForEvent<{ mapId: string; pinnedAt: string | null }>(gmSocket, 'map:pinned');
      expect((await pin(scene.id, false)).status).toBe(200);
      expect(await unpinned).toEqual({ mapId: scene.id, pinnedAt: null });
    } finally {
      gmSocket.disconnect();
      playerSocket.disconnect();
    }
  });
});

describe('a campaign archive', () => {
  it('keeps the pins and their order, at most six, never on a template', async () => {
    const source = await createTestCampaign(gmId, { name: 'Archive with pins' });
    await prisma.campaignMembership.create({ data: { userId: gmId, campaignId: source.id, role: 'GM', characterIds: [] } });
    const at = (minute: number) => new Date(Date.UTC(2026, 11, 5, 12, minute));
    // Stored past the limits, as a hand-made archive could hold them.
    await newMap('Template', { campaignId: source.id, isTemplate: true, pinnedAt: at(0) });
    // Made a minute apart: the archive lists maps by when they were made, and two of one millisecond in no set order.
    for (let n = 1; n <= 7; n++) await newMap(`Pinned ${n}`, { campaignId: source.id, pinnedAt: at(n), createdAt: at(n) });
    await newMap('Loose', { campaignId: source.id });

    const res = await gm.get(`/api/campaigns/${source.id}/export`).buffer(true).parse((r, done) => {
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c));
      r.on('end', () => done(null, Buffer.concat(chunks)));
    });
    expect(res.status).toBe(200);
    const file = path.join(SCRATCH, 'pins.cozyvtt');
    fs.writeFileSync(file, res.body as Buffer);

    const imported = await gm.post('/api/campaigns/import').field('campaignName', 'Imported pins').attach('file', file);
    expect(imported.status).toBe(201);
    const maps = await prisma.map.findMany({ where: { campaignId: imported.body.campaignId }, select: { name: true, pinnedAt: true } });
    const pinOf = (name: string) => maps.find((m) => m.name === name)?.pinnedAt;
    expect([1, 2, 3, 4, 5, 6].map((n) => pinOf(`Pinned ${n}`))).toEqual([1, 2, 3, 4, 5, 6].map(at));
    expect(pinOf('Pinned 7')).toBeNull();
    expect(pinOf('Template')).toBeNull();
    expect(pinOf('Loose')).toBeNull();
  });
});
