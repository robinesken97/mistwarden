// Added for Mistwarden on 2026-12-05.
/**
 * A campaign's playlists (the GM's alone), and what of its sound a player's
 * browser may fetch: the track playing now and the next one, nothing else.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import request from 'supertest';
import { Server } from 'socket.io';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { setSocketInstance } from '../../websocket/utils';
import { playPlaylist } from '../../services/nowPlaying';

jest.setTimeout(30000);

const app = createTestApp();
// A socket server with no one connected, for the routes' live half.
const io = new Server();
setSocketInstance(io);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-playlists-'));

let gmId: string;
let playerId: string;
let strangerId: string;
let campaignId: string;
let otherCampaignId: string;
let gm: ReturnType<typeof request.agent>;
let player: ReturnType<typeof request.agent>;
const t: Record<'a' | 'b' | 'c' | 'foreign' | 'strangers', string> = { a: '', b: '', c: '', foreign: '', strangers: '' };

async function login(email: string) {
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email, password: TEST_PASSWORD })).status).toBe(200);
  return agent;
}

async function track(name: string, uploadedById: string, scope: 'CAMPAIGN' | 'USER', inCampaign: string | null): Promise<string> {
  const filePath = path.join(dir, `${name}.mp3`);
  fs.writeFileSync(filePath, Buffer.concat([Buffer.from('ID3\x04\x00\x00\x00\x00\x00\x00'), Buffer.alloc(64)]));
  return (await prisma.asset.create({
    data: {
      type: 'AUDIO', scope, campaignId: inCampaign, uploadedById, filename: `${name}.mp3`, originalName: `${name}.mp3`,
      mimeType: 'audio/mpeg', fileSize: 74, filePath, name,
    },
  })).id;
}

const stored = async () =>
  ((await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } })).vibeSettings as unknown as { atmosphereAudio?: { assetId: string | null } }).atmosphereAudio;

beforeAll(async () => {
  const [d, p, s] = await Promise.all(['GM', 'Player', 'Stranger'].map((n) => createTestUser({ displayName: `Playlist ${n}` })));
  gmId = d.id; playerId = p.id; strangerId = s.id;
  campaignId = (await createTestCampaign(gmId, { name: 'Playlists' })).id;
  otherCampaignId = (await createTestCampaign(gmId, { name: 'Elsewhere' })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: gmId, campaignId, role: 'GM', characterIds: [] },
      { userId: playerId, campaignId, role: 'PLAYER', characterIds: [] },
      { userId: gmId, campaignId: otherCampaignId, role: 'GM', characterIds: [] },
    ],
  });
  gm = await login(d.email);
  player = await login(p.email);
  t.a = await track('a', gmId, 'CAMPAIGN', campaignId);
  t.b = await track('b', gmId, 'CAMPAIGN', campaignId);
  t.c = await track('c', gmId, 'CAMPAIGN', campaignId);
  t.foreign = await track('foreign', gmId, 'CAMPAIGN', otherCampaignId);
  t.strangers = await track('strangers', strangerId, 'USER', null);
});

afterAll(async () => {
  await prisma.asset.deleteMany({ where: { uploadedById: { in: [gmId, strangerId] } } });
  await cleanupCampaigns([campaignId, otherCampaignId]);
  await cleanupUsers([gmId, playerId, strangerId]);
  await prisma.$disconnect();
  fs.rmSync(dir, { recursive: true, force: true });
});

beforeEach(async () => {
  await prisma.atmospherePlaylist.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { vibeSettings: {} } });
});

const create = (body: object) => gm.post(`/api/campaigns/${campaignId}/playlists`).send(body);

describe('the playlist routes', () => {
  it('make, list, rename, reorder and delete a playlist, keeping the track order and lengths', async () => {
    const made = await create({ name: '  Crypt ', tracks: [{ assetId: t.b, durationSeconds: 61.5 }, { assetId: t.a }] });
    expect(made.status).toBe(201);
    expect(made.body.playlist).toMatchObject({
      name: 'Crypt', shuffle: false,
      tracks: [{ assetId: t.b, name: 'b', durationSeconds: 61.5 }, { assetId: t.a, name: 'a', durationSeconds: null }],
    });
    const id = made.body.playlist.id;

    const patched = await gm.patch(`/api/campaigns/${campaignId}/playlists/${id}`).send({ name: 'Tomb', shuffle: true, tracks: [{ assetId: t.a }, { assetId: t.c }] });
    expect(patched.status).toBe(200);
    expect(patched.body.playlist).toMatchObject({ name: 'Tomb', shuffle: true });
    expect(patched.body.playlist.tracks.map((x: { assetId: string }) => x.assetId)).toEqual([t.a, t.c]);

    const listed = await gm.get(`/api/campaigns/${campaignId}/playlists`);
    expect(listed.body.playlists).toHaveLength(1);

    expect((await gm.delete(`/api/campaigns/${campaignId}/playlists/${id}`)).status).toBe(204);
    expect((await gm.get(`/api/campaigns/${campaignId}/playlists`)).body.playlists).toEqual([]);
  });

  it('are the GM\'s alone', async () => {
    expect((await player.get(`/api/campaigns/${campaignId}/playlists`)).status).toBe(403);
    expect((await player.post(`/api/campaigns/${campaignId}/playlists`).send({ name: 'Mine', tracks: [] })).status).toBe(403);
    const id = (await create({ name: 'Crypt', tracks: [{ assetId: t.a }] })).body.playlist.id;
    expect((await player.patch(`/api/campaigns/${campaignId}/playlists/${id}`).send({ name: 'Mine' })).status).toBe(403);
    expect((await player.delete(`/api/campaigns/${campaignId}/playlists/${id}`)).status).toBe(403);
  });

  it('refuse a track of another campaign, or one the GM may not read', async () => {
    for (const assetId of [t.foreign, t.strangers]) {
      const res = await create({ name: 'Nope', tracks: [{ assetId: t.a }, { assetId }] });
      expect(res.status).toBe(400);
      expect(res.body.message).toBe('Every track must be an audio track available to this campaign');
    }
    expect(await prisma.atmospherePlaylist.count({ where: { campaignId } })).toBe(0);
  });

  it('stop the table when the playing playlist is deleted', async () => {
    const id = (await create({ name: 'Crypt', tracks: [{ assetId: t.a }, { assetId: t.b }] })).body.playlist.id;
    await playPlaylist(io, campaignId, gmId, id);
    expect((await stored())?.assetId).toBe(t.a);
    await gm.delete(`/api/campaigns/${campaignId}/playlists/${id}`);
    expect((await stored())?.assetId).toBeNull();
  });

  it('keep the playing track when the playing playlist is edited, with the new next track', async () => {
    const id = (await create({ name: 'Crypt', tracks: [{ assetId: t.a }, { assetId: t.b }] })).body.playlist.id;
    await playPlaylist(io, campaignId, gmId, id);
    await gm.patch(`/api/campaigns/${campaignId}/playlists/${id}`).send({ tracks: [{ assetId: t.a }, { assetId: t.c }] });
    expect(await stored()).toMatchObject({ assetId: t.a, nextAssetId: t.c });
  });
});

describe('what a player may fetch of the campaign\'s sound', () => {
  const fetchAs = (agent: ReturnType<typeof request.agent>, id: string) => agent.get(`/api/assets/audio/${id}`);

  it('is nothing while nothing plays', async () => {
    for (const id of [t.a, t.b, t.c]) expect((await fetchAs(player, id)).status).toBe(404);
    // The GM hears every track of the campaign.
    expect((await fetchAs(gm, t.c)).status).toBe(200);
  });

  it('is the track playing and the next one, and no other track, by any route', async () => {
    const id = (await create({ name: 'Crypt', tracks: [{ assetId: t.a }, { assetId: t.b }, { assetId: t.c }] })).body.playlist.id;
    await playPlaylist(io, campaignId, gmId, id);
    expect((await fetchAs(player, t.a)).status).toBe(200);
    expect((await fetchAs(player, t.b)).status).toBe(200);
    // Refused as missing, so the reply does not confirm the id.
    expect((await fetchAs(player, t.c)).status).toBe(404);
    expect((await player.get(`/api/assets/${t.c}/download`)).status).toBe(404);
    expect((await player.get(`/api/assets/${t.c}`)).status).toBe(404);
  });

  it('follows the table: once it moves on, the track before is closed again', async () => {
    const id = (await create({ name: 'Crypt', tracks: [{ assetId: t.a }, { assetId: t.b }, { assetId: t.c }] })).body.playlist.id;
    const playing = await playPlaylist(io, campaignId, gmId, id);
    expect(playing.ok).toBe(true);
    await prisma.campaign.update({
      where: { id: campaignId },
      data: { vibeSettings: { atmosphereAudio: { assetId: t.b, nextAssetId: t.c, version: 9 } } },
    });
    expect((await fetchAs(player, t.a)).status).toBe(404);
    expect((await fetchAs(player, t.c)).status).toBe(200);
  });
});
