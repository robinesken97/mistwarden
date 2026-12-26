// Added for Mistwarden on 2026-12-14.
/**
 * The gallery's folders: the GM orders them and renames one, every picture
 * in it moving along; a player never sees a folder or the order; a campaign
 * archive keeps the order.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import request from 'supertest';
import sharp from 'sharp';

const UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'mistwarden-gallery-folders-'));
process.env.UPLOAD_DIR = UPLOAD_DIR;

jest.mock('../../websocket/utils', () => ({
  ...jest.requireActual('../../websocket/utils'),
  broadcastToUser: jest.fn(),
}));

import { broadcastToUser } from '../../websocket/utils';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns, TEST_PASSWORD } from '../../__tests__/helpers/db';

const app = createTestApp();
type Agent = ReturnType<typeof request.agent>;

/** A folder name a player must never be sent. */
const SECRET_FOLDER = 'Secret lair of the lich';

let campaignId: string;
const campaigns: string[] = [];
const users: string[] = [];
let gm: Agent;
let player: Agent;
let gmId: string;

async function signIn(email: string): Promise<Agent> {
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email, password: TEST_PASSWORD })).status).toBe(200);
  return agent;
}

/** Upload a picture and file it in the gallery in `folder`, shown to every player. */
async function file(name: string, folder: string): Promise<string> {
  const png = await sharp({ create: { width: 16, height: 16, channels: 3, background: '#335544' } }).png().toBuffer();
  const upload = await gm
    .post('/api/assets/upload')
    .field('type', 'MAP')
    .field('scope', 'CAMPAIGN')
    .field('campaignId', campaignId)
    .attach('file', png, { filename: `${name}.png` });
  expect(upload.status).toBe(201);
  const added = await gm.post(`/api/campaigns/${campaignId}/gallery`).send({ assetId: upload.body.asset.id, name, folder });
  expect(added.status).toBe(201);
  const shown = await gm.patch(`/api/campaigns/${campaignId}/gallery/${added.body.picture.id}`).send({ shownToAll: true });
  expect(shown.status).toBe(200);
  return added.body.picture.id;
}

const url = (rest = '') => `/api/campaigns/${campaignId}/gallery${rest}`;

beforeAll(async () => {
  const stamp = Date.now();
  const gmUser = await createTestUser({ email: `gfolders-gm-${stamp}@test.mistwarden.local`, displayName: 'Folders DM' });
  const playerUser = await createTestUser({ email: `gfolders-p-${stamp}@test.mistwarden.local`, displayName: 'Folders player' });
  gmId = gmUser.id;
  users.push(gmUser.id, playerUser.id);
  campaignId = (await createTestCampaign(gmUser.id, { name: `Gallery folders ${stamp}` })).id;
  campaigns.push(campaignId);
  await prisma.campaignMembership.createMany({
    data: [
      { userId: gmUser.id, campaignId, role: 'GM', characterIds: [] },
      { userId: playerUser.id, campaignId, role: 'PLAYER', characterIds: [] },
    ],
  });
  gm = await signIn(gmUser.email);
  player = await signIn(playerUser.email);

  await file('Crypt', 'Act 1');
  await file('Tower', 'Act 2');
  await file('Ruins', 'Act 10');
  await file('Gate', SECRET_FOLDER);
  await file('Map of the realm', '');
});

afterAll(async () => {
  await prisma.asset.deleteMany({ where: { uploadedById: gmId } });
  await cleanupCampaigns(campaigns);
  await cleanupUsers(users);
  await prisma.$disconnect();
  fs.rmSync(UPLOAD_DIR, { recursive: true, force: true });
});

describe('gallery folders', () => {
  it('are listed for the DM in the natural order of their names until ordered', async () => {
    const res = await gm.get(url());
    expect(res.status).toBe(200);
    expect(res.body.folders).toEqual(['Act 1', 'Act 2', 'Act 10', SECRET_FOLDER]);
  });

  it('keep the order the DM sets, a folder left out where its name falls', async () => {
    jest.mocked(broadcastToUser).mockClear();
    const put = await gm.put(url('/folders')).send({ folders: [SECRET_FOLDER, 'Act 10', 'Act 2', 'Act 2', 'Gone'] });
    expect(put.status).toBe(200);
    // "Act 1" was left out: it goes after the last ordered name before its own, none, so first.
    expect(put.body.folders).toEqual(['Act 1', SECRET_FOLDER, 'Act 10', 'Act 2']);
    // The folders are the DM's: no player hears of them.
    expect(jest.mocked(broadcastToUser).mock.calls).toEqual([[gmId, 'gallery.changed', { campaignId }]]);
    expect((await gm.get(url())).body.folders).toEqual(put.body.folders);
    // Duplicates dropped; a folder with no picture kept in the stored order.
    const { galleryFolderOrder } = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { galleryFolderOrder: true } });
    expect(galleryFolderOrder).toEqual([SECRET_FOLDER, 'Act 10', 'Act 2', 'Gone']);
  });

  it('refuse an order that is not a list of folder names', async () => {
    for (const body of [{}, { folders: 'Act 1' }, { folders: [''] }, { folders: ['x'.repeat(81)] }, { folders: [], extra: 1 }]) {
      expect((await gm.put(url('/folders')).send(body)).status).toBe(400);
    }
  });

  it('rename moves every picture in the folder, and the folder keeps its place', async () => {
    jest.mocked(broadcastToUser).mockClear();
    const res = await gm.patch(url('/folders/rename')).send({ from: 'Act 10', to: 'Finale' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ moved: 1, folders: ['Act 1', SECRET_FOLDER, 'Finale', 'Act 2'] });
    // The folders are the DM's: no player hears of them.
    expect(jest.mocked(broadcastToUser).mock.calls).toEqual([[gmId, 'gallery.changed', { campaignId }]]);
    const pictures = (await gm.get(url())).body.pictures as Array<{ name: string; folder: string; shownToAll: boolean }>;
    expect(pictures.find((p) => p.name === 'Ruins')).toMatchObject({ folder: 'Finale', shownToAll: true });
    expect(pictures.some((p) => p.folder === 'Act 10')).toBe(false);
  });

  it('rename into a folder that exists merges them, every picture moving', async () => {
    await file('Second crypt', 'Act 1');
    const res = await gm.patch(url('/folders/rename')).send({ from: 'Act 1', to: 'Act 2' });
    expect(res.status).toBe(200);
    expect(res.body.moved).toBe(2);
    expect(res.body.folders).toEqual([SECRET_FOLDER, 'Finale', 'Act 2']);
    const inAct2 = await prisma.galleryPicture.findMany({ where: { campaignId, folder: 'Act 2' }, select: { name: true } });
    expect(inAct2.map((p) => p.name).sort()).toEqual(['Crypt', 'Second crypt', 'Tower']);
    expect(await prisma.galleryPicture.count({ where: { campaignId, folder: 'Act 1' } })).toBe(0);
  });

  it('rename refuses a folder with no picture, the same name, and the top level', async () => {
    expect((await gm.patch(url('/folders/rename')).send({ from: 'Nowhere', to: 'Else' })).status).toBe(404);
    expect((await gm.patch(url('/folders/rename')).send({ from: 'Finale', to: 'Finale' })).status).toBe(400);
    expect((await gm.patch(url('/folders/rename')).send({ from: '', to: 'Finale' })).status).toBe(400);
    expect((await gm.patch(url('/folders/rename')).send({ from: 'Finale', to: '' })).status).toBe(400);
  });

  it('are the DM\'s alone to order and rename', async () => {
    expect((await player.put(url('/folders')).send({ folders: ['Act 2'] })).status).toBe(403);
    expect((await player.patch(url('/folders/rename')).send({ from: 'Finale', to: 'Mine' })).status).toBe(403);
    expect(await prisma.galleryPicture.count({ where: { campaignId, folder: 'Finale' } })).toBe(1);
  });
});

describe('what a player is sent', () => {
  it('never carries a folder or the folder order', async () => {
    const res = await player.get(url());
    expect(res.status).toBe(200);
    expect(res.body.pictures.length).toBeGreaterThan(0);
    expect(res.body).not.toHaveProperty('folders');
    for (const picture of res.body.pictures) expect(picture).not.toHaveProperty('folder');
    const text = JSON.stringify(res.body);
    expect(text).not.toContain(SECRET_FOLDER);
    expect(text).not.toContain('Finale');
  });

  it('never carries the order on a campaign read', async () => {
    for (const path of ['/api/campaigns', `/api/campaigns/${campaignId}`]) {
      const res = await player.get(path);
      expect(res.status).toBe(200);
      expect(JSON.stringify(res.body)).not.toContain('galleryFolderOrder');
      expect(JSON.stringify(res.body)).not.toContain(SECRET_FOLDER);
    }
  });
});

describe('a campaign archive', () => {
  it('keeps the gallery folder order', async () => {
    const order = (await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { galleryFolderOrder: true } })).galleryFolderOrder;
    expect(order).toEqual([SECRET_FOLDER, 'Finale', 'Act 2', 'Gone']);

    const res = await gm.get(`/api/campaigns/${campaignId}/export`).buffer(true).parse((r, done) => {
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c));
      r.on('end', () => done(null, Buffer.concat(chunks)));
    });
    expect(res.status).toBe(200);
    const archive = path.join(UPLOAD_DIR, 'gallery-folders.cozyvtt');
    fs.writeFileSync(archive, res.body as Buffer);

    const imported = await gm.post('/api/campaigns/import').field('campaignName', 'Imported gallery folders').attach('file', archive);
    expect(imported.status).toBe(201);
    campaigns.push(imported.body.campaignId);
    const copy = await prisma.campaign.findUniqueOrThrow({ where: { id: imported.body.campaignId }, select: { galleryFolderOrder: true } });
    expect(copy.galleryFolderOrder).toEqual(order);
  });
});
