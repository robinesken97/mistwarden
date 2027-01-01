/**
 * A token picture's framing (Mistwarden): PATCH /api/assets/:id/framing sets
 * it for whoever may change the asset, GET /api/assets/framing reads it for
 * whoever may read the asset, and a campaign archive carries it.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';

const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), 'mistwarden-framing-e2e-'));
const UPLOAD_DIR = path.join(SCRATCH, 'uploads');
process.env.UPLOAD_DIR = UPLOAD_DIR;

import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { AssetEntrySchema } from '../../validators/campaignImport';

const app = createTestApp();
const PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex'
);

const userIds: string[] = [];
let gm: ReturnType<typeof request.agent>;
let player: ReturnType<typeof request.agent>;
let stranger: ReturnType<typeof request.agent>;
let admin: ReturnType<typeof request.agent>;
let gmId: string;
let playerId: string;
let campaignId: string;

async function signedIn(displayName: string, role: 'USER' | 'ADMIN' = 'USER') {
  const user = await createTestUser({ displayName, role });
  userIds.push(user.id);
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
  return { id: user.id, agent };
}

async function picture(type: 'TOKEN' | 'MAP', scope: 'CAMPAIGN' | 'USER', uploadedById: string) {
  const file = path.join(UPLOAD_DIR, `${Math.random().toString(36).slice(2)}.png`);
  fs.writeFileSync(file, PNG);
  const asset = await prisma.asset.create({
    data: {
      type, scope, campaignId: scope === 'CAMPAIGN' ? campaignId : null, uploadedById,
      filename: path.basename(file), originalName: 'Fox.png', mimeType: 'image/png', fileSize: PNG.length, filePath: file, name: 'Fox',
    },
  });
  return asset.id;
}

const framing = { focusX: 0.25, focusY: 0.7, zoom: 2.5 };

beforeAll(async () => {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const g = await signedIn('Framing DM');
  const p = await signedIn('Framing Player');
  const s = await signedIn('Framing Stranger');
  const a = await signedIn('Framing Admin', 'ADMIN');
  gm = g.agent; player = p.agent; stranger = s.agent; admin = a.agent;
  gmId = g.id; playerId = p.id;
  campaignId = (await createTestCampaign(gmId, { name: 'Framing Table' })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: gmId, campaignId, role: 'GM', characterIds: [] },
      { userId: playerId, campaignId, role: 'PLAYER', characterIds: [] },
    ],
  });
}, 60_000);

afterAll(async () => {
  await prisma.asset.deleteMany({ where: { uploadedById: { in: userIds } } });
  await prisma.campaign.deleteMany({ where: { ownerId: { in: userIds } } });
  await cleanupUsers(userIds);
  await prisma.$disconnect();
  fs.rmSync(SCRATCH, { recursive: true, force: true });
});

describe('PATCH /api/assets/:id/framing', () => {
  it('lets the owner set it, and a new picture starts with the whole picture', async () => {
    const id = await picture('TOKEN', 'USER', gmId);
    expect(await prisma.asset.findUniqueOrThrow({ where: { id } })).toMatchObject({ focusX: 0.5, focusY: 0.5, zoom: 1 });

    const res = await gm.patch(`/api/assets/${id}/framing`).send(framing);
    expect(res.status).toBe(200);
    expect(res.body.asset).toMatchObject({ id, ...framing });
    expect(await prisma.asset.findUniqueOrThrow({ where: { id } })).toMatchObject(framing);
  });

  it('lets the campaign DM and an admin set it on a player upload', async () => {
    const id = await picture('TOKEN', 'CAMPAIGN', playerId);
    expect((await gm.patch(`/api/assets/${id}/framing`).send(framing)).status).toBe(200);
    expect((await admin.patch(`/api/assets/${id}/framing`).send({ focusX: 0, focusY: 1, zoom: 4 })).status).toBe(200);
  });

  it('refuses a player who may see the picture but not change it, and hides it from a stranger', async () => {
    const id = await picture('TOKEN', 'CAMPAIGN', gmId);
    const refused = await player.patch(`/api/assets/${id}/framing`).send(framing);
    expect(refused.status).toBe(403);
    expect((await stranger.patch(`/api/assets/${id}/framing`).send(framing)).status).toBe(404);
    expect(await prisma.asset.findUniqueOrThrow({ where: { id } })).toMatchObject({ focusX: 0.5, focusY: 0.5, zoom: 1 });
  });

  it('refuses values out of range, missing ones, and a picture that is not a token', async () => {
    const id = await picture('TOKEN', 'USER', gmId);
    for (const body of [
      { ...framing, focusX: -0.1 },
      { ...framing, focusY: 1.5 },
      { ...framing, zoom: 0.5 },
      { ...framing, zoom: 4.01 },
      { focusX: 0.5, focusY: 0.5 },
      { ...framing, zoom: '2' },
    ]) {
      const res = await gm.patch(`/api/assets/${id}/framing`).send(body);
      expect(res.status).toBe(400);
    }
    const map = await picture('MAP', 'USER', gmId);
    const res = await gm.patch(`/api/assets/${map}/framing`).send(framing);
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Only a token picture has a framing');
  });
});

describe('the cut of its card, PATCH { card }', () => {
  const card = { focusX: 0.4, focusY: 0, zoom: 0.5 };
  const cardOf = async (id: string) => (await prisma.asset.findUniqueOrThrow({ where: { id } })).cardFraming;

  it('is set by who may change the picture, leaves its circle alone, and null takes it away', async () => {
    const id = await picture('TOKEN', 'CAMPAIGN', gmId);
    await prisma.asset.update({ where: { id }, data: framing });
    expect((await gm.patch(`/api/assets/${id}/framing`).send({ card })).status).toBe(200);
    expect((await player.get(`/api/assets/framing?ids=${id}`)).body.framings).toEqual({ [id]: { ...framing, card } });
    expect((await admin.patch(`/api/assets/${id}/framing`).send({ card: null })).status).toBe(200);
    expect((await player.get(`/api/assets/framing?ids=${id}`)).body.framings).toEqual({ [id]: framing });
  });

  it('is refused to a player, hidden from a stranger, and held to its range', async () => {
    const id = await picture('TOKEN', 'CAMPAIGN', gmId);
    expect((await player.patch(`/api/assets/${id}/framing`).send({ card })).status).toBe(403);
    expect((await stranger.patch(`/api/assets/${id}/framing`).send({ card })).status).toBe(404);
    for (const wrong of [{ ...card, zoom: 0.4 }, { ...card, zoom: 4.1 }, { ...card, focusX: 2 }, { ...card, shift: 2.1 }, { ...card, shift: '1' }, { zoom: 1 }, 'face', undefined]) {
      expect((await gm.patch(`/api/assets/${id}/framing`).send({ card: wrong })).status).toBe(400);
    }
    expect(await cardOf(id)).toBeNull();
  });
});

describe('GET /api/assets/framing', () => {
  it('answers for the pictures the caller may read and leaves the rest out', async () => {
    const shared = await picture('TOKEN', 'CAMPAIGN', gmId);
    const own = await picture('TOKEN', 'USER', gmId);
    await prisma.asset.update({ where: { id: shared }, data: framing });
    const missing = '00000000-0000-4000-8000-000000000000';

    const res = await player.get(`/api/assets/framing?ids=${shared},${own},${missing}`);
    expect(res.status).toBe(200);
    expect(res.body.framings).toEqual({ [shared]: framing });

    expect((await gm.get(`/api/assets/framing?ids=${own}`)).body.framings).toEqual({ [own]: { focusX: 0.5, focusY: 0.5, zoom: 1 } });
  });

  it('refuses ids that are not asset ids, or too many', async () => {
    expect((await gm.get('/api/assets/framing?ids=not-an-id')).status).toBe(400);
    const many = Array.from({ length: 101 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`);
    expect((await gm.get(`/api/assets/framing?ids=${many.join(',')}`)).status).toBe(400);
    expect((await gm.get('/api/assets/framing')).body.framings).toEqual({});
  });
});

describe('a campaign archive', () => {
  it('carries a token picture framing through export and import', async () => {
    const id = await picture('TOKEN', 'CAMPAIGN', gmId);
    const cardFraming = { focusX: 0.4, focusY: 0, zoom: 0.5, shift: -0.25 };
    await prisma.asset.update({ where: { id }, data: { ...framing, cardFraming } });
    await prisma.map.create({
      data: {
        campaignId, name: 'Clearing', imageUrl: '', baseLayerUrl: '', width: 10, height: 10, gridSize: 50, annotations: [],
        tokens: [{ id: 't1', name: 'Fox', imageUrl: `/api/assets/tokens/${id}`, position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', visible: true }],
      },
    });

    const exported = await gm.get(`/api/campaigns/${campaignId}/export`).buffer(true).parse((r, done) => {
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c));
      r.on('end', () => done(null, Buffer.concat(chunks)));
    });
    expect(exported.status).toBe(200);
    const file = path.join(SCRATCH, 'framing.cozyvtt');
    fs.writeFileSync(file, exported.body as Buffer);

    const res = await gm.post('/api/campaigns/import').field('campaignName', 'Framing Copy').attach('file', file);
    expect(res.status).toBe(201);
    const copies = await prisma.asset.findMany({ where: { campaignId: res.body.campaignId, type: 'TOKEN' } });
    expect(copies).toHaveLength(1);
    expect(copies[0]).toMatchObject({ ...framing, cardFraming });
  }, 60_000);

  it('imports an entry from before framing was carried, or one out of range, as the whole picture', () => {
    const entry = { originalName: 'Fox.png', mimeType: 'image/png', type: 'TOKEN', fileSize: 1 };
    const unframed = ({ focusX, focusY, zoom }: { focusX?: number; focusY?: number; zoom?: number }) => [focusX, focusY, zoom];
    expect(unframed(AssetEntrySchema.parse(entry))).toEqual([undefined, undefined, undefined]);
    expect(unframed(AssetEntrySchema.parse({ ...entry, focusX: 2, focusY: 'x', zoom: 9 }))).toEqual([undefined, undefined, undefined]);
    expect(AssetEntrySchema.parse({ ...entry, ...framing })).toMatchObject(framing);
    expect(AssetEntrySchema.parse({ ...entry, cardFraming: { focusX: 0.5, focusY: 0.5, zoom: 9 } }).cardFraming).toBeUndefined();
  });
});
