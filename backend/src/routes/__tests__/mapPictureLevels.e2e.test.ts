// Added for Mistwarden on 2026-12-04.
/**
 * A map picture at a smaller size, for a device that cannot hold the picture
 * itself: `?size=4096` or `?size=8192` on its address.
 *
 * The copy is sent under its own ETag, to whoever may read the picture and to
 * no one else, and goes when the picture is deleted.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';

const UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'cozyvtt-map-levels-'));
process.env.UPLOAD_DIR = UPLOAD_DIR;

import request from 'supertest';
import sharp from 'sharp';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { mapPictureCacheDirectory } from '../../utils/mapPicture';

const app = createTestApp();

let gmId: string;
let playerId: string;
let campaignId: string;
let gm: ReturnType<typeof request.agent>;
let player: ReturnType<typeof request.agent>;
/** On the map the table is on, on a map not shown yet, and a small one. */
const pic = { shown: '', prepared: '', small: '' };

async function picture(label: string, width: number, height: number): Promise<string> {
  const filename = `${label}-${Date.now()}.jpg`;
  const filePath = path.join(UPLOAD_DIR, 'maps', filename);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const bytes = await sharp({ create: { width, height, channels: 3, background: '#446644' } }).jpeg().toBuffer();
  fs.writeFileSync(filePath, bytes);
  const asset = await prisma.asset.create({
    data: {
      type: 'MAP', scope: 'CAMPAIGN', campaignId, uploadedById: gmId, filename, originalName: filename,
      mimeType: 'image/jpeg', fileSize: bytes.length, filePath, name: label,
    },
  });
  return asset.id;
}

const map = (name: string, image: string) => prisma.map.create({
  data: {
    campaignId, name, imageUrl: `/api/assets/maps/${image}`, baseLayerUrl: `/api/assets/maps/${image}`,
    width: 10, height: 5, gridSize: 1000, annotations: [], tokens: [],
  },
});

const size = async (res: request.Response) => {
  const meta = await sharp(res.body as Buffer).metadata();
  return [meta.width, meta.height];
};

beforeAll(async () => {
  const gmUser = await createTestUser({ displayName: 'Levels GM' });
  const playerUser = await createTestUser({ displayName: 'Levels Player' });
  gmId = gmUser.id;
  playerId = playerUser.id;
  campaignId = (await createTestCampaign(gmId, { name: 'Map levels' })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: gmId, campaignId, role: 'GM', characterIds: [] },
      { userId: playerId, campaignId, role: 'PLAYER', characterIds: [] },
    ],
  });
  pic.shown = await picture('castle', 10_000, 5_000);
  pic.prepared = await picture('crypt', 10_000, 5_000);
  pic.small = await picture('inn', 2_000, 1_000);
  const shown = await map('Castle', pic.shown);
  await map('Crypt', pic.prepared);
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: shown.id } });

  gm = request.agent(app);
  expect((await gm.post('/api/auth/login').send({ email: gmUser.email, password: TEST_PASSWORD })).status).toBe(200);
  player = request.agent(app);
  expect((await player.post('/api/auth/login').send({ email: playerUser.email, password: TEST_PASSWORD })).status).toBe(200);
}, 60000);

afterAll(async () => {
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.asset.deleteMany({ where: { campaignId } });
  await cleanupCampaigns([campaignId]);
  await cleanupUsers([gmId, playerId]);
  await prisma.$disconnect();
  fs.rmSync(UPLOAD_DIR, { recursive: true, force: true });
});

describe('a map picture asked for at a size', () => {
  it.each([['4096', [4096, 2048]], ['8192', [8192, 4096]]] as const)('at %s is a copy that long, under its own ETag', async (level, expected) => {
    const res = await player.get(`/api/assets/maps/${pic.shown}?size=${level}`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('image/jpeg');
    expect(res.headers.etag).toBe(`"${pic.shown}-${level}"`);
    expect(res.headers['cache-control']).toBe('private, max-age=31536000, immutable');
    expect(await size(res)).toEqual(expected);
    expect(fs.existsSync(path.join(mapPictureCacheDirectory(), `${pic.shown}-${level}.jpg`))).toBe(true);

    const again = await player.get(`/api/assets/maps/${pic.shown}?size=${level}`).set('If-None-Match', `"${pic.shown}-${level}"`);
    expect(again.status).toBe(304);
  }, 30000);

  it('is the picture itself without a size, under the ETag it always had', async () => {
    const res = await player.get(`/api/assets/maps/${pic.shown}`);
    expect(res.status).toBe(200);
    expect(res.headers.etag).toBe(`"${pic.shown}"`);
    expect(await size(res)).toEqual([10_000, 5_000]);
  }, 30000);

  it('is the picture itself when it fits the size, and nothing is made', async () => {
    const res = await gm.get(`/api/assets/maps/${pic.small}?size=4096`);
    expect(res.status).toBe(200);
    expect(res.headers.etag).toBe(`"${pic.small}-4096"`);
    expect(await size(res)).toEqual([2_000, 1_000]);
    expect(fs.existsSync(path.join(mapPictureCacheDirectory(), `${pic.small}-4096.jpg`))).toBe(false);
  });

  it.each(['2048', '4096px', '', 'full'])('is refused at size "%s"', async (level) => {
    const res = await gm.get(`/api/assets/maps/${pic.shown}?size=${level}`);
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'Validation Error', message: 'size must be one of 4096, 8192.' });
  });

  it('is refused when the size is given twice', async () => {
    expect((await gm.get(`/api/assets/maps/${pic.shown}?size=4096&size=8192`)).status).toBe(400);
  });

  it('of a map not shown yet is not found for a player at any size, and nothing is made for them', async () => {
    for (const query of ['', '?size=4096', '?size=8192']) {
      expect((await player.get(`/api/assets/maps/${pic.prepared}${query}`)).status).toBe(404);
    }
    expect(fs.existsSync(path.join(mapPictureCacheDirectory(), `${pic.prepared}-4096.jpg`))).toBe(false);
    const mine = await gm.get(`/api/assets/maps/${pic.prepared}?size=4096`);
    expect(mine.status).toBe(200);
    expect(await size(mine)).toEqual([4096, 2048]);
  }, 30000);

  it('takes its copies with it when it is deleted', async () => {
    const copies = () => fs.readdirSync(mapPictureCacheDirectory()).filter((f) => f.startsWith(`${pic.prepared}-`)).sort();
    expect((await gm.get(`/api/assets/maps/${pic.prepared}?size=8192`)).status).toBe(200);
    expect(copies()).toEqual([`${pic.prepared}-4096.jpg`, `${pic.prepared}-8192.jpg`]);
    const res = await gm.delete(`/api/assets/${pic.prepared}?force=true`);
    expect(res.status).toBe(200);
    expect(copies()).toEqual([]);
  }, 30000);
});

describe('GET /api/config', () => {
  it('says the longest side a map picture is kept at', async () => {
    const res = await request(app).get('/api/config');
    expect(res.status).toBe(200);
    expect(res.body.mapPictureMaxSide).toBe(4096);
  });
});
