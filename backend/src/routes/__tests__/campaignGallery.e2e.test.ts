// Added for Mistwarden on 2026-11-27.
/**
 * A campaign's gallery shows a picture to the players the GM chose and to
 * nobody else: not in the gallery list, not in the asset list, and not when
 * the file or its thumbnail is asked for by address.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import request from 'supertest';
import sharp from 'sharp';

const UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'mistwarden-gallery-'));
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
let campaignId: string;
let otherCampaignId: string;
const ids: Record<'gm' | 'a' | 'b' | 'stranger', string> = { gm: '', a: '', b: '', stranger: '' };
const agents = {} as Record<'gm' | 'a' | 'b', Agent>;
let assetId: string;
let pictureId: string;

async function signIn(email: string): Promise<Agent> {
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email, password: TEST_PASSWORD })).status).toBe(200);
  return agent;
}

beforeAll(async () => {
  const stamp = Date.now();
  for (const who of ['gm', 'a', 'b', 'stranger'] as const) {
    ids[who] = (await createTestUser({ email: `gallery-${who}-${stamp}@test.mistwarden.local`, displayName: `Gallery ${who}` })).id;
  }
  campaignId = (await createTestCampaign(ids.gm, { name: `Gallery ${stamp}` })).id;
  otherCampaignId = (await createTestCampaign(ids.stranger, { name: `Elsewhere ${stamp}` })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: ids.gm, campaignId, role: 'GM', characterIds: [] },
      { userId: ids.a, campaignId, role: 'PLAYER', characterIds: [] },
      { userId: ids.b, campaignId, role: 'PLAYER', characterIds: [] },
      { userId: ids.stranger, campaignId: otherCampaignId, role: 'GM', characterIds: [] },
    ],
  });
  agents.gm = await signIn(`gallery-gm-${stamp}@test.mistwarden.local`);
  agents.a = await signIn(`gallery-a-${stamp}@test.mistwarden.local`);
  agents.b = await signIn(`gallery-b-${stamp}@test.mistwarden.local`);

  const png = await sharp({ create: { width: 64, height: 48, channels: 3, background: '#553344' } }).png().toBuffer();
  const upload = await agents.gm
    .post('/api/assets/upload')
    .field('type', 'MAP')
    .field('scope', 'CAMPAIGN')
    .field('campaignId', campaignId)
    .attach('file', png, { filename: 'crypt.png' });
  expect(upload.status).toBe(201);
  assetId = upload.body.asset.id;
});

afterAll(async () => {
  await prisma.asset.deleteMany({ where: { uploadedById: ids.gm } });
  await cleanupCampaigns([campaignId, otherCampaignId]);
  await cleanupUsers(Object.values(ids));
  await prisma.$disconnect();
  fs.rmSync(UPLOAD_DIR, { recursive: true, force: true });
});

const gallery = (who: 'gm' | 'a' | 'b') => agents[who].get(`/api/campaigns/${campaignId}/gallery`);
const listed = async (who: 'a' | 'b') =>
  (await agents[who].get(`/api/assets?campaignId=${campaignId}`)).body.assets?.map((x: { id: string }) => x.id) ?? [];
const opens = async (who: 'a' | 'b') => ({
  file: (await agents[who].get(`/api/assets/maps/${assetId}`)).status,
  thumbnail: (await agents[who].get(`/api/assets/maps/${assetId}/thumbnail`)).status,
});
const change = (body: object) => agents.gm.patch(`/api/campaigns/${campaignId}/gallery/${pictureId}`).send(body);

/** Who was sent `event` since the last clearing, by id, and what. */
const toldOf = (event: string) =>
  jest.mocked(broadcastToUser).mock.calls.filter((call) => call[1] === event).map(([to, , payload]) => [to, payload] as const).sort(([a], [b]) => (a < b ? -1 : 1));

describe('the campaign gallery', () => {
  it('files a picture for the DM and shows it to nobody yet', async () => {
    const res = await agents.gm.post(`/api/campaigns/${campaignId}/gallery`).send({ assetId, name: 'The crypt', folder: 'Act 1' });
    expect(res.status).toBe(201);
    pictureId = res.body.picture.id;
    expect((await gallery('gm')).body.pictures).toEqual([expect.objectContaining({ name: 'The crypt', folder: 'Act 1', shownTo: [] })]);
    for (const who of ['a', 'b'] as const) {
      expect((await gallery(who)).body.pictures).toEqual([]);
      expect(await listed(who)).not.toContain(assetId);
      const { file, thumbnail } = await opens(who);
      expect([file, thumbnail]).toEqual([404, 404]);
    }
  });

  it('shows a picture to the chosen player alone', async () => {
    jest.mocked(broadcastToUser).mockClear();
    expect((await change({ shownTo: [ids.a] })).status).toBe(200);
    // Only A is told to open it, with no folder in what they are sent; B is told nothing.
    expect(toldOf('gallery.shown')).toEqual([[ids.a, { campaignId, picture: expect.not.objectContaining({ folder: expect.anything() }) }]]);
    expect(toldOf('gallery.changed')).toEqual([ids.gm, ids.a].sort().map((id) => [id, { campaignId }]));
    // Saving it again opens nothing new.
    jest.mocked(broadcastToUser).mockClear();
    expect((await change({ shownTo: [ids.a], name: 'The crypt' })).status).toBe(200);
    expect(toldOf('gallery.shown')).toEqual([]);
    expect(toldOf('gallery.changed').map(([id]) => id)).toEqual([ids.gm]);
    expect((await gallery('a')).body.pictures).toEqual([expect.objectContaining({ id: pictureId, name: 'The crypt' })]);
    expect((await gallery('a')).body.pictures[0]).not.toHaveProperty('folder');
    expect(await opens('a')).toEqual({ file: 200, thumbnail: 200 });

    expect((await gallery('b')).body.pictures).toEqual([]);
    expect(await listed('b')).not.toContain(assetId);
    expect(await opens('b')).toEqual({ file: 404, thumbnail: 404 });
  });

  it('shows a picture to every player, and hides it again', async () => {
    jest.mocked(broadcastToUser).mockClear();
    expect((await change({ shownTo: [], shownToAll: true })).status).toBe(200);
    expect(toldOf('gallery.shown').map(([id]) => id)).toEqual([ids.b]);
    expect(await opens('b')).toEqual({ file: 200, thumbnail: 200 });
    expect((await change({ shownToAll: false })).status).toBe(200);
    for (const who of ['a', 'b'] as const) {
      expect((await gallery(who)).body.pictures).toEqual([]);
      expect(await opens(who)).toEqual({ file: 404, thumbnail: 404 });
    }
  });

  it('refuses to show a picture to someone outside the campaign', async () => {
    const res = await change({ shownTo: [ids.stranger] });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/players of this campaign/);
  });

  it('lets only the DM change the gallery', async () => {
    expect((await agents.a.patch(`/api/campaigns/${campaignId}/gallery/${pictureId}`).send({ shownToAll: true })).status).toBe(403);
    expect((await agents.a.post(`/api/campaigns/${campaignId}/gallery`).send({ assetId, name: 'x' })).status).toBe(403);
  });

  it('takes no picture from another campaign', async () => {
    const res = await agents.gm.post(`/api/campaigns/${otherCampaignId}/gallery`).send({ assetId, name: 'x' });
    expect(res.status).toBe(403);
  });

  it('hides the picture again when it leaves the gallery', async () => {
    expect((await change({ shownToAll: true })).status).toBe(200);
    jest.mocked(broadcastToUser).mockClear();
    expect((await agents.gm.delete(`/api/campaigns/${campaignId}/gallery/${pictureId}`)).status).toBe(200);
    // Their list lost it, so they are told too.
    expect(toldOf('gallery.changed').map(([id]) => id)).toEqual(expect.arrayContaining([ids.gm, ids.a, ids.b]));
    expect(await opens('a')).toEqual({ file: 404, thumbnail: 404 });
  });
});

/** Since when each player sees a picture (utils/shownAt.ts): each is told their own date, and nothing of another's. */
describe('when a picture was shown to them', () => {
  const EARLIER = '2026-02-01T10:00:00.000Z';
  const LATER = '2026-02-02T10:00:00.000Z';
  const PLAYER_KEYS = ['assetId', 'id', 'name', 'shownAt', 'thumbnailUrl', 'url'];
  let started: string;

  beforeEach(async () => {
    await prisma.campaignMembership.updateMany({ where: { campaignId }, data: { joinedAt: new Date('2026-01-01T00:00:00Z') } });
    await prisma.galleryPicture.deleteMany({ where: { campaignId } });
    const res = await agents.gm.post(`/api/campaigns/${campaignId}/gallery`).send({ assetId, name: 'The crypt', folder: 'Act 1' });
    pictureId = res.body.picture.id;
    started = new Date().toISOString();
    jest.mocked(broadcastToUser).mockClear();
  });
  /** Its dates as stored, set to known ones. */
  const stored = (data: { shownToAll?: boolean; shownTo?: string[]; shownAt?: Record<string, string | null> }) => prisma.galleryPicture.update({ where: { id: pictureId }, data });
  const answer = async (who: 'a' | 'b') => (await gallery(who)).body;
  const dateOf = async (who: 'a' | 'b'): Promise<string | null> => (await answer(who)).pictures[0].shownAt;
  const isNew = (date: string | null) => expect(date! >= started).toBe(true);

  it('renamed, refiled, its folder renamed or shown to a second player: the first one is answered as before', async () => {
    await stored({ shownTo: [ids.a], shownAt: { [ids.a]: EARLIER } });
    const before = await answer('a');
    expect(before.pictures[0].shownAt).toBe(EARLIER);
    expect((await agents.gm.patch(`/api/campaigns/${campaignId}/gallery/folders/rename`).send({ from: 'Act 1', to: 'Act 2' })).status).toBe(200);
    expect((await change({ folder: 'Act 3' })).status).toBe(200);
    expect((await change({ shownTo: [ids.a, ids.b] })).status).toBe(200);
    expect(await answer('a')).toEqual(before);
    isNew(await dateOf('b'));
    jest.mocked(broadcastToUser).mockClear();
    expect((await change({ name: 'The vault' })).status).toBe(200);
    // The name is in their list, so those who see it are told.
    expect(toldOf('gallery.changed').map(([id]) => id)).toEqual([ids.gm, ids.a, ids.b].sort());
    expect(await dateOf('a')).toBe(EARLIER);
  });

  it('shown to one and then to all, he keeps his date, also when it is narrowed to him again', async () => {
    await stored({ shownTo: [ids.a], shownAt: { [ids.a]: EARLIER } });
    await change({ shownToAll: true });
    expect(await dateOf('a')).toBe(EARLIER);
    isNew(await dateOf('b'));
    // Everyone sees it already: a list beside that changes nothing.
    const before = await answer('b');
    await change({ shownTo: [ids.a] });
    expect(await answer('b')).toEqual(before);
    await change({ shownToAll: false });
    expect(await dateOf('a')).toBe(EARLIER);
  });

  it('hidden and shown again, it has a new date', async () => {
    await stored({ shownTo: [ids.a], shownAt: { [ids.a]: EARLIER } });
    await change({ shownTo: [] });
    await change({ shownTo: [ids.a] });
    isNew(await dateOf('a'));
  });

  it('shown before the dates were kept: none for who saw it, one for whoever is shown it now', async () => {
    await stored({ shownTo: [ids.a] });
    expect(await dateOf('a')).toBeNull();
    await change({ shownToAll: true });
    expect(await dateOf('a')).toBeNull();
    isNew(await dateOf('b'));
  });

  it('a member who joined later sees it since they joined', async () => {
    await stored({ shownToAll: true, shownAt: { '*': EARLIER } });
    await prisma.campaignMembership.updateMany({ where: { campaignId, userId: ids.b }, data: { joinedAt: new Date(LATER) } });
    expect([await dateOf('a'), await dateOf('b')]).toEqual([EARLIER, LATER]);
  });

  it('lists the newest first and what has no date last', async () => {
    const more = await Promise.all(['Old', 'Newer'].map((name) => prisma.asset.create({ data: {
      type: 'MAP', scope: 'CAMPAIGN', campaignId, uploadedById: ids.gm, filename: 'x.png', originalName: 'x.png', mimeType: 'image/png', fileSize: 1, filePath: '/nonexistent/x.png', name,
    } })));
    await stored({ shownToAll: true, shownAt: { '*': EARLIER } });
    await prisma.galleryPicture.create({ data: { campaignId, assetId: more[0].id, name: 'Old', shownToAll: true } });
    await prisma.galleryPicture.create({ data: { campaignId, assetId: more[1].id, name: 'Newer', shownToAll: true, shownAt: { '*': LATER } } });
    // The oldest is the last one the DM touched.
    await change({ name: 'The old crypt' });
    expect((await answer('a')).pictures.map((p: { name: string }) => p.name)).toEqual(['Newer', 'The old crypt', 'Old']);
  });

  it('tells a player one date and no other name, in the list and as it is shown', async () => {
    await stored({ shownTo: [ids.a], shownAt: { [ids.a]: EARLIER } });
    await change({ shownTo: [ids.a, ids.b] });
    const [[to, payload], ...others] = toldOf('gallery.shown') as unknown as Array<[string, { picture: { shownAt: string } }]>;
    expect([to, others]).toEqual([ids.b, []]);
    expect(Object.keys(payload.picture).sort()).toEqual(PLAYER_KEYS);
    expect(payload.picture.shownAt).toBe(await dateOf('b'));
    for (const who of ['a', 'b'] as const) {
      const body = await answer(who);
      expect(Object.keys(body.pictures[0]).sort()).toEqual(PLAYER_KEYS);
      expect(JSON.stringify(body)).not.toMatch(new RegExp(`${ids.a}|${ids.b}|updatedAt|createdAt`));
    }
    expect(JSON.stringify((await gallery('gm')).body)).not.toContain('shownAt');
  });

  it('a player who was taken out is off the lists, and does not find the picture on coming back', async () => {
    await stored({ shownTo: [ids.a, ids.b], shownAt: { [ids.a]: EARLIER, [ids.b]: EARLIER } });
    expect((await agents.gm.delete(`/api/campaigns/${campaignId}/members/${ids.b}`)).status).toBe(200);
    const row = await prisma.galleryPicture.findUniqueOrThrow({ where: { id: pictureId }, omit: { shownAt: false } });
    expect({ shownTo: row.shownTo, shownAt: row.shownAt }).toEqual({ shownTo: [ids.a], shownAt: { [ids.a]: EARLIER } });
    await prisma.campaignMembership.create({ data: { userId: ids.b, campaignId, role: 'PLAYER', characterIds: [] } });
    expect((await answer('b')).pictures).toEqual([]);
  });

  it('two changes at once lose no date', async () => {
    await Promise.all([change({ shownTo: [ids.a] }), change({ shownTo: [ids.a, ids.b] }), change({ name: 'The deep crypt' })]);
    const row = await prisma.galleryPicture.findUniqueOrThrow({ where: { id: pictureId }, omit: { shownAt: false } });
    expect(Object.keys(row.shownAt as object).sort()).toEqual([...row.shownTo].sort());
  });
});
