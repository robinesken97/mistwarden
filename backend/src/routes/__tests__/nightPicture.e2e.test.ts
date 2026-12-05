/**
 * A map's night picture: drawn in its picture's place while the time of day
 * is a night period, so the server keeps the pair the same pixel size on
 * every write that changes either, and a player reads the night picture of
 * the table's map, and of no other.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';

const UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'mistwarden-night-picture-'));
process.env.UPLOAD_DIR = UPLOAD_DIR;

import request from 'supertest';
import sharp from 'sharp';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { findUses } from '../../services/assetUsage';
import { DRAWN_MAP_TAG } from '../../validators/assetLimits';

const app = createTestApp();
type Agent = ReturnType<typeof request.agent>;

let gmId: string;
let playerId: string;
let campaignId: string;
let gm: Agent;
let player: Agent;
const pic = { day: '', night: '', wide: '', otherDay: '', otherNight: '', templateNight: '', personalNight: '', token: '' };

const png = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: '#223344' } }).png().toBuffer();

async function picture(width: number, height: number, label: string, scope: 'CAMPAIGN' | 'USER' = 'CAMPAIGN', type: 'MAP' | 'TOKEN' = 'MAP', tags: string[] = []): Promise<string> {
  const bytes = await png(width, height);
  const filename = `${label}-${Date.now()}.png`;
  const filePath = path.join(UPLOAD_DIR, filename);
  fs.writeFileSync(filePath, bytes);
  const asset = await prisma.asset.create({
    data: {
      type, scope, campaignId: scope === 'CAMPAIGN' ? campaignId : null, uploadedById: gmId, filename, originalName: filename,
      mimeType: 'image/png', fileSize: bytes.length, filePath, name: label, tags,
    },
  });
  return asset.id;
}

const at = (p: string) => `/api/campaigns/${campaignId}${p}`;
const mapPath = (id: string) => `/api/assets/maps/${id}`;
const createMap = (fields: Record<string, unknown>) => gm.post(at('/maps')).send({ name: 'Yard', width: 8, height: 4, gridSize: 50, ...fields });
const sizeRefusal = (day: string, night: string) =>
  `The night picture must be the same size as the map picture: the map picture is ${day} pixels, the night picture ${night}.`;

beforeAll(async () => {
  const stamp = Date.now();
  const [gmUser, playerUser] = await Promise.all([
    createTestUser({ email: `night-dm-${stamp}@test.mistwarden.local`, displayName: 'Night GM' }),
    createTestUser({ email: `night-player-${stamp}@test.mistwarden.local`, displayName: 'Night Player' }),
  ]);
  gmId = gmUser.id;
  playerId = playerUser.id;
  campaignId = (await createTestCampaign(gmId, { name: `Night ${stamp}` })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: gmId, campaignId, role: 'GM', characterIds: [] },
      { userId: playerId, campaignId, role: 'PLAYER', characterIds: [] },
    ],
  });
  pic.day = await picture(400, 200, 'day');
  pic.night = await picture(400, 200, 'night');
  pic.wide = await picture(500, 200, 'wide');
  pic.otherDay = await picture(400, 200, 'other-day');
  pic.otherNight = await picture(400, 200, 'other-night');
  pic.templateNight = await picture(400, 200, 'template-night');
  pic.personalNight = await picture(400, 200, 'personal-night', 'USER');
  pic.token = await picture(400, 200, 'token', 'CAMPAIGN', 'TOKEN');
  gm = request.agent(app);
  expect((await gm.post('/api/auth/login').send({ email: gmUser.email, password: TEST_PASSWORD })).status).toBe(200);
  player = request.agent(app);
  expect((await player.post('/api/auth/login').send({ email: playerUser.email, password: TEST_PASSWORD })).status).toBe(200);
});

afterAll(async () => {
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.asset.deleteMany({ where: { uploadedById: gmId } });
  await cleanupCampaigns([campaignId]);
  await cleanupUsers([gmId, playerId]);
  await prisma.$disconnect();
  fs.rmSync(UPLOAD_DIR, { recursive: true, force: true });
});

describe('setting a night picture', () => {
  it('stores one the same size as the map picture on Create Map', async () => {
    const res = await createMap({ imageUrl: pic.day, nightImageUrl: pic.night });
    expect(res.status).toBe(201);
    expect(res.body.map.nightImageUrl).toBe(mapPath(pic.night));
  });

  it('refuses one of another size on Create Map, and makes no map', async () => {
    const res = await createMap({ name: 'Too wide', imageUrl: pic.day, nightImageUrl: pic.wide });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe(sizeRefusal('400 × 200', '500 × 200'));
    expect(await prisma.map.count({ where: { campaignId, name: 'Too wide' } })).toBe(0);
  });

  it('refuses one that is not a map picture', async () => {
    const res = await createMap({ imageUrl: pic.day, nightImageUrl: pic.token });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('The night picture must be a map picture from the asset library.');
  });

  it('refuses one of another size on Edit Map, sets one of the same size, and takes it off with null', async () => {
    const { map } = (await createMap({ imageUrl: pic.day })).body;
    const wide = await gm.put(at(`/maps/${map.id}`)).send({ nightImageUrl: pic.wide });
    expect(wide.status).toBe(400);
    expect(wide.body.message).toBe(sizeRefusal('400 × 200', '500 × 200'));
    const set = await gm.put(at(`/maps/${map.id}`)).send({ nightImageUrl: pic.night });
    expect(set.status).toBe(200);
    expect(set.body.map.nightImageUrl).toBe(mapPath(pic.night));
    const off = await gm.put(at(`/maps/${map.id}`)).send({ nightImageUrl: null });
    expect(off.status).toBe(200);
    expect(off.body.map.nightImageUrl).toBeNull();
  });
});

describe('replacing the map picture of a map with a night picture', () => {
  it('refuses a picture of another size, and takes one of the same size', async () => {
    const { map } = (await createMap({ imageUrl: pic.day, nightImageUrl: pic.night })).body;
    const wide = await gm.put(at(`/maps/${map.id}`)).send({ imageUrl: pic.wide });
    expect(wide.status).toBe(400);
    expect(wide.body.message).toBe(sizeRefusal('500 × 200', '400 × 200'));
    expect((await prisma.map.findUniqueOrThrow({ where: { id: map.id } })).imageUrl).toBe(mapPath(pic.day));
    expect((await gm.put(at(`/maps/${map.id}`)).send({ imageUrl: pic.otherDay })).status).toBe(200);
  });

  it('takes a new pair of the same size together, and any picture once the night picture is taken off with it', async () => {
    const { map } = (await createMap({ imageUrl: pic.day, nightImageUrl: pic.night })).body;
    expect((await gm.put(at(`/maps/${map.id}`)).send({ imageUrl: pic.otherDay, nightImageUrl: pic.otherNight })).status).toBe(200);
    expect((await gm.put(at(`/maps/${map.id}`)).send({ imageUrl: pic.wide, nightImageUrl: null })).status).toBe(200);
  });
});

describe("Paint's Save over a drawn picture of a map's pair", () => {
  it('keeps either picture its size, and saves one of the same size', async () => {
    const drawnDay = await picture(400, 200, 'drawn-day', 'CAMPAIGN', 'MAP', [DRAWN_MAP_TAG]);
    const drawnNight = await picture(400, 200, 'drawn-night', 'CAMPAIGN', 'MAP', [DRAWN_MAP_TAG]);
    expect((await createMap({ name: 'Drawn pair', imageUrl: drawnDay, nightImageUrl: drawnNight })).status).toBe(201);
    for (const id of [drawnNight, drawnDay]) {
      const wide = await gm.put(`/api/assets/${id}/picture`).attach('file', await png(500, 200), 'painted.png');
      expect(wide.status).toBe(400);
      expect(wide.body.message).toBe("This picture is one of a map's day and night pictures, so it must stay 400 × 200 pixels; the new one is 500 × 200. "
        + "To save it, set the scene's grid size back to the one the picture was painted at, or remove the night picture in Edit scene (and add it again once both pictures are the same size).");
      const kept = await prisma.asset.findUniqueOrThrow({ where: { id } });
      expect((await sharp(kept.filePath).metadata()).width).toBe(400);
      expect((await gm.put(`/api/assets/${id}/picture`).attach('file', await png(400, 200), 'painted.png')).status).toBe(200);
    }
  });
});

describe('copies', () => {
  it('keep the night picture: a duplicate, a template, and a scene made from the template', async () => {
    const { map } = (await createMap({ imageUrl: pic.day, nightImageUrl: pic.night })).body;
    let templateId = '';
    for (const route of ['duplicate', 'save-as-template']) {
      const res = await gm.post(at(`/maps/${map.id}/${route}`)).send({});
      expect(res.status).toBe(201);
      expect(res.body.map.nightImageUrl).toBe(mapPath(pic.night));
      templateId = res.body.map.id;
    }
    const used = await gm.post(at(`/maps/${templateId}/create-from-template`)).send({});
    expect(used.status).toBe(201);
    expect(used.body.map.nightImageUrl).toBe(mapPath(pic.night));
  });
});

describe('a player reading night pictures', () => {
  const ids = { table: '', other: '', template: '' };

  beforeAll(async () => {
    ids.table = (await createMap({ name: 'Table', imageUrl: pic.day, nightImageUrl: pic.night })).body.map.id;
    ids.other = (await createMap({ name: 'Prepared', imageUrl: pic.otherDay, nightImageUrl: pic.otherNight })).body.map.id;
    const tpl = (await createMap({ name: 'Template source', imageUrl: pic.day, nightImageUrl: pic.templateNight })).body.map.id;
    ids.template = (await gm.post(at(`/maps/${tpl}/save-as-template`)).send({})).body.map.id;
    // Only the template names it now.
    await prisma.map.delete({ where: { id: tpl } });
    expect((await gm.put(at(`/maps/${ids.table}/set-current`))).status).toBe(200);
  });

  it("is sent the table map's night picture, and reads it", async () => {
    const res = await player.get(at('/maps'));
    expect(res.status).toBe(200);
    expect(res.body.maps.map((m: { nightImageUrl: string | null }) => m.nightImageUrl)).toEqual([mapPath(pic.night)]);
    expect((await player.get(mapPath(pic.night))).status).toBe(200);
  });

  it("reads neither a prepared map's nor a template's night picture", async () => {
    expect((await player.get(mapPath(pic.otherNight))).status).toBe(404);
    expect((await player.get(mapPath(pic.templateNight))).status).toBe(404);
  });

  it("reads the GM's personal picture as the table map's night picture only while the table is there", async () => {
    expect((await gm.put(at(`/maps/${ids.other}`)).send({ nightImageUrl: pic.personalNight })).status).toBe(200);
    expect((await player.get(mapPath(pic.personalNight))).status).toBe(404);
    expect((await gm.put(at(`/maps/${ids.other}/set-current`))).status).toBe(200);
    expect((await player.get(mapPath(pic.personalNight))).status).toBe(200);
    // And the night picture of the map the table left is the GM's again.
    expect((await player.get(mapPath(pic.night))).status).toBe(404);
  });

  it('counts a night picture as in use', async () => {
    expect((await findUses(pic.templateNight)).some((u) => u.kind === 'map')).toBe(true);
  });
});
