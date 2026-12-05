// Added for Mistwarden on 2026-12-05.
/**
 * A user's own playlists (routes/userPlaylists.ts): kept in the Dashboard,
 * played by reference in every campaign where the owner is the GM and
 * nowhere else. What a player may fetch follows what plays at their table.
 * An edit, a delete or an asset deleted outside any campaign reaches every
 * campaign playing the playlist. A campaign's mood may name one; a GM who
 * does not own it gets the tint and the weather without its music.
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
import { prisma as serverDb } from '../../config/database';
import {
  activateMood, changeQueue, controlNowPlaying, playPlaylist, setSingleTrack, TableBusyError, trackEnded, type NowPlaying,
} from '../../services/nowPlaying';
import { oneOwner } from '../../services/playlists';
import { deleteAccount } from '../../services/accountDeletion';

jest.setTimeout(30000);

const app = createTestApp();
const io = new Server();
setSocketInstance(io);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-own-playlists-'));

type Agent = ReturnType<typeof request.agent>;
const ids = { owner: '', gm2: '', p1: '', pB: '', stranger: '' };
const camp = { A: '', B: '', C: '' };
const t = { u1: '', u2: '', u3: '', g1: '', campA: '', strangers: '' };
let owner: Agent;
let gm2: Agent;
let p1: Agent;
let pB: Agent;
let stranger: Agent;

async function login(email: string): Promise<Agent> {
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email, password: TEST_PASSWORD })).status).toBe(200);
  return agent;
}

async function track(name: string, uploadedById: string | null, scope: 'CAMPAIGN' | 'USER' | 'GLOBAL', campaignId: string | null = null): Promise<string> {
  const filePath = path.join(dir, `${name}.mp3`);
  fs.writeFileSync(filePath, Buffer.concat([Buffer.from('ID3\x04\x00\x00\x00\x00\x00\x00'), Buffer.alloc(64)]));
  return (await prisma.asset.create({
    data: {
      type: 'AUDIO', scope, campaignId, uploadedById, filename: `${name}.mp3`, originalName: `${name}.mp3`,
      mimeType: 'audio/mpeg', fileSize: 74, filePath, name,
    },
  })).id;
}

const stored = async (campaignId: string): Promise<NowPlaying> =>
  ((await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } })).vibeSettings as unknown as { atmosphereAudio: NowPlaying }).atmosphereAudio;

/** A player's audio element fetching the track: a byte range. */
const hear = (agent: Agent, assetId: string) => agent.get(`/api/assets/audio/${assetId}`).set('Range', 'bytes=0-9');

const make = async (tracks: string[], name = 'Night road', agent = owner): Promise<string> => {
  const res = await agent.post('/api/playlists').send({ name, tracks: tracks.map((assetId) => ({ assetId })) });
  expect(res.status).toBe(201);
  return res.body.playlist.id;
};

beforeAll(async () => {
  const users = await Promise.all(['Owner', 'Other GM', 'Player A', 'Player B', 'Stranger'].map((n) => createTestUser({ displayName: `Own ${n}` })));
  [ids.owner, ids.gm2, ids.p1, ids.pB, ids.stranger] = users.map((u) => u.id);
  camp.A = (await createTestCampaign(ids.owner, { name: 'Own A' })).id;
  camp.B = (await createTestCampaign(ids.owner, { name: 'Own B' })).id;
  camp.C = (await createTestCampaign(ids.gm2, { name: 'Own C' })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: ids.owner, campaignId: camp.A, role: 'GM', characterIds: [] },
      { userId: ids.p1, campaignId: camp.A, role: 'PLAYER', characterIds: [] },
      { userId: ids.owner, campaignId: camp.B, role: 'GM', characterIds: [] },
      { userId: ids.pB, campaignId: camp.B, role: 'PLAYER', characterIds: [] },
      { userId: ids.gm2, campaignId: camp.C, role: 'GM', characterIds: [] },
      // The owner only plays in C.
      { userId: ids.owner, campaignId: camp.C, role: 'PLAYER', characterIds: [] },
    ],
  });
  // One at a time: the server checks at most two passwords from one address at once.
  const agents: Agent[] = [];
  for (const u of users) agents.push(await login(u.email));
  [owner, gm2, p1, pB, stranger] = agents;
  t.u1 = await track('u1', ids.owner, 'USER');
  t.u2 = await track('u2', ids.owner, 'USER');
  t.u3 = await track('u3', ids.owner, 'USER');
  t.g1 = await track('g1', null, 'GLOBAL');
  t.campA = await track('campA', ids.owner, 'CAMPAIGN', camp.A);
  t.strangers = await track('strangers', ids.stranger, 'USER');
});

afterAll(async () => {
  await prisma.asset.deleteMany({ where: { id: { in: Object.values(t) } } });
  await cleanupCampaigns(Object.values(camp));
  await cleanupUsers(Object.values(ids));
  await prisma.$disconnect();
  fs.rmSync(dir, { recursive: true, force: true });
});

beforeEach(async () => {
  await prisma.atmospherePlaylist.deleteMany({ where: { ownerUserId: { in: Object.values(ids) } } });
  await prisma.atmosphereMood.deleteMany({ where: { campaignId: { in: Object.values(camp) } } });
  await prisma.campaign.updateMany({ where: { id: { in: Object.values(camp) } }, data: { vibeSettings: {} } });
});

describe('the routes', () => {
  it('make, list, change and delete the caller\'s own playlist', async () => {
    const made = await owner.post('/api/playlists').send({ name: ' Night road ', tracks: [{ assetId: t.u2, durationSeconds: 90 }, { assetId: t.g1 }] });
    expect(made.status).toBe(201);
    expect(made.body.playlist).toMatchObject({ name: 'Night road', shuffle: false, tracks: [{ assetId: t.u2, durationSeconds: 90 }, { assetId: t.g1, durationSeconds: null }] });
    const id = made.body.playlist.id;
    expect(await prisma.atmospherePlaylist.findUniqueOrThrow({ where: { id } })).toMatchObject({ ownerUserId: ids.owner, campaignId: null });

    const patched = await owner.patch(`/api/playlists/${id}`).send({ name: 'Rain road', shuffle: true, tracks: [{ assetId: t.u1 }] });
    expect(patched.status).toBe(200);
    expect(patched.body.playlist).toMatchObject({ name: 'Rain road', shuffle: true, tracks: [{ assetId: t.u1 }] });
    expect((await owner.get('/api/playlists')).body.playlists.map((p: { id: string }) => p.id)).toEqual([id]);

    expect((await owner.delete(`/api/playlists/${id}`)).status).toBe(204);
    expect((await owner.get('/api/playlists')).body.playlists).toEqual([]);
  });

  it('are the owner\'s alone: anyone else gets nothing, and 404', async () => {
    const id = await make([t.u1]);
    expect((await stranger.get('/api/playlists')).body.playlists).toEqual([]);
    expect((await stranger.patch(`/api/playlists/${id}`).send({ name: 'Mine' })).status).toBe(404);
    expect((await stranger.delete(`/api/playlists/${id}`)).status).toBe(404);
    expect((await request(app).get('/api/playlists')).status).toBe(401);
    expect((await prisma.atmospherePlaylist.findUniqueOrThrow({ where: { id } })).name).toBe('Night road');
  });

  it('take the owner\'s own uploads and the server\'s library, and refuse a campaign\'s audio or someone else\'s', async () => {
    for (const assetId of [t.campA, t.strangers]) {
      const res = await owner.post('/api/playlists').send({ name: 'Nope', tracks: [{ assetId: t.u1 }, { assetId }] });
      expect(res.status).toBe(400);
      expect(res.body.message).toBe('Every track must be audio from your own uploads or the server library');
    }
    const id = await make([t.u1]);
    expect((await owner.patch(`/api/playlists/${id}`).send({ tracks: [{ assetId: t.campA }] })).status).toBe(400);
    expect(await prisma.atmospherePlaylist.count({ where: { ownerUserId: ids.owner } })).toBe(1);
  });

  it('are not a campaign\'s: the campaign routes neither list, change nor delete one', async () => {
    const id = await make([t.u1]);
    expect((await owner.get(`/api/campaigns/${camp.A}/playlists`)).body.playlists).toEqual([]);
    expect((await owner.patch(`/api/campaigns/${camp.A}/playlists/${id}`).send({ name: 'Taken' })).status).toBe(404);
    expect((await owner.delete(`/api/campaigns/${camp.A}/playlists/${id}`)).status).toBe(404);
    expect(await prisma.atmospherePlaylist.findUnique({ where: { id } })).not.toBeNull();
  });

  it('belong to exactly one campaign or one user', () => {
    expect(oneOwner({ ownerUserId: 'u' })).toEqual({ campaignId: null, ownerUserId: 'u' });
    expect(oneOwner({ campaignId: 'c', ownerUserId: null })).toEqual({ campaignId: 'c', ownerUserId: null });
    expect(() => oneOwner({ campaignId: 'c', ownerUserId: 'u' })).toThrow('exactly one');
    expect(() => oneOwner({})).toThrow('exactly one');
  });
});

describe('playing one at a table', () => {
  it('plays in every campaign where its owner is the GM, and nowhere else', async () => {
    const id = await make([t.u1, t.u2, t.u3]);
    expect(await playPlaylist(io, camp.A, ids.owner, id)).toMatchObject({ ok: true, state: { playlistId: id, assetId: t.u1, nextAssetId: t.u2 } });
    expect(await playPlaylist(io, camp.B, ids.owner, id)).toMatchObject({ ok: true, state: { playlistId: id, assetId: t.u1 } });
    // The owner is a player in C, and C's GM does not own it.
    expect(await playPlaylist(io, camp.C, ids.owner, id)).toEqual({ ok: false, message: 'Playlist not found' });
    expect(await playPlaylist(io, camp.C, ids.gm2, id)).toEqual({ ok: false, message: 'Playlist not found' });
    expect((await stored(camp.C))).toBeUndefined();
  });

  it('opens to a table\'s players the track playing and the next, there and only while it plays', async () => {
    const id = await make([t.u1, t.u2, t.u3]);
    for (const assetId of [t.u1, t.u2]) expect((await hear(p1, assetId)).status).toBe(404);
    await playPlaylist(io, camp.A, ids.owner, id);
    expect((await hear(p1, t.u1)).status).toBe(206);
    expect((await hear(p1, t.u2)).status).toBe(206);
    expect((await hear(p1, t.u3)).status).toBe(404);
    // B's player: the same owner's track, but nothing of it plays in B.
    expect((await hear(pB, t.u1)).status).toBe(404);

    await setSingleTrack(io, camp.A, ids.owner, null, { volume: 0.5, loop: true });
    for (const assetId of [t.u1, t.u2]) expect((await hear(p1, assetId)).status).toBe(404);
  });

  it('turns shuffle on for the playlist itself, and every campaign playing it takes the order', async () => {
    const id = await make([t.u1, t.u2, t.u3]);
    await playPlaylist(io, camp.A, ids.owner, id);
    await playPlaylist(io, camp.B, ids.owner, id);
    expect(await controlNowPlaying(io, camp.A, ids.owner, 'shuffle', true)).toMatchObject({ ok: true, state: { shuffle: true, assetId: t.u1 } });
    expect((await prisma.atmospherePlaylist.findUniqueOrThrow({ where: { id } })).shuffle).toBe(true);
    expect(await stored(camp.B)).toMatchObject({ shuffle: true, assetId: t.u1 });
  });

  it('goes on as its owner\'s after a natural end, a player\'s queued track and Next', async () => {
    const id = await make([t.u1, t.u2, t.u3]);
    await playPlaylist(io, camp.A, ids.owner, id);
    const ended = async (assetId: string) => trackEnded(io, camp.A, { version: (await stored(camp.A)).version, assetId });

    // A player's page reports the end: track 2.
    expect(await ended(t.u1)).toMatchObject({ playlistId: id, assetId: t.u2, setBy: ids.owner });
    // A player queues a track; it plays after track 2, then the playlist goes on at track 3.
    expect(await changeQueue(io, camp.A, ids.owner, true, { action: 'players', value: true })).toMatchObject({ ok: true });
    expect(await changeQueue(io, camp.A, ids.p1, false, { action: 'add', assetId: t.g1 })).toMatchObject({ ok: true });
    expect(await stored(camp.A)).toMatchObject({ playlistId: id, assetId: t.u2, setBy: ids.owner });
    expect(await ended(t.u2)).toMatchObject({ source: 'track', assetId: t.g1, setBy: ids.p1, resume: { playlistId: id, setBy: ids.owner } });
    expect(await ended(t.g1)).toMatchObject({ source: 'playlist', playlistId: id, assetId: t.u3, setBy: ids.owner, queue: [] });
    // The owner presses Next: round to track 1.
    expect(await controlNowPlaying(io, camp.A, ids.owner, 'next')).toMatchObject({ ok: true, state: { playlistId: id, assetId: t.u1 } });
  });

  it('refuses another GM (one handed the campaign) a shuffle of it, and says why', async () => {
    const id = await make([t.u1, t.u2, t.u3]);
    await playPlaylist(io, camp.A, ids.owner, id);
    // As a GM handover leaves it: C plays on what its old GM started.
    await prisma.campaign.update({ where: { id: camp.C }, data: { vibeSettings: { atmosphereAudio: await stored(camp.A) } as object } });
    expect(await controlNowPlaying(io, camp.C, ids.gm2, 'shuffle', true)).toEqual({ ok: false, message: 'This playlist is another GM\'s own; only they can turn its shuffle on or off' });
    expect((await prisma.atmospherePlaylist.findUniqueOrThrow({ where: { id } })).shuffle).toBe(false);
    expect(await stored(camp.A)).toMatchObject({ shuffle: false });
  });

  it('goes quiet where it plays when its owner\'s account is deleted', async () => {
    const leaver = await createTestUser({ displayName: 'Own Leaver' });
    const d = (await createTestCampaign(leaver.id, { name: 'Own D' })).id;
    try {
      await prisma.campaignMembership.create({ data: { userId: leaver.id, campaignId: d, role: 'GM', characterIds: [] } });
      const own = await prisma.atmospherePlaylist.create({ data: { ownerUserId: leaver.id, name: 'Leaving road', tracks: { create: [{ assetId: t.g1, position: 0 }] } } });
      expect(await playPlaylist(io, d, leaver.id, own.id)).toMatchObject({ ok: true });
      // The GM seat is handed over, so the account may go; the music plays on.
      await prisma.campaignMembership.updateMany({ where: { campaignId: d, userId: leaver.id }, data: { role: 'PLAYER' } });
      await prisma.campaignMembership.create({ data: { userId: ids.gm2, campaignId: d, role: 'GM', characterIds: [] } });
      expect(await deleteAccount(leaver.id)).toMatchObject({ deleted: true });
      expect(await stored(d)).toMatchObject({ playlistId: null, assetId: null });
    } finally {
      await cleanupCampaigns([d]);
      await cleanupUsers([leaver.id]);
    }
  });
});

describe('a change from the Dashboard while it plays at two tables', () => {
  let id: string;
  beforeEach(async () => {
    id = await make([t.u1, t.u2, t.u3]);
    await playPlaylist(io, camp.A, ids.owner, id);
    await playPlaylist(io, camp.B, ids.owner, id);
  });

  it('an edit: both play on with their track and take the new next one', async () => {
    const before = await stored(camp.B);
    expect((await owner.patch(`/api/playlists/${id}`).send({ tracks: [{ assetId: t.u1 }, { assetId: t.u3 }] })).status).toBe(200);
    for (const c of [camp.A, camp.B]) expect(await stored(c)).toMatchObject({ assetId: t.u1, nextAssetId: t.u3, playlistId: id });
    expect((await stored(camp.B)).startedAt).toBe(before.startedAt);
    expect((await hear(pB, t.u2)).status).toBe(404);
  });

  it('a track taken out that plays: it plays to its end; all of them taken out: both go quiet', async () => {
    await owner.patch(`/api/playlists/${id}`).send({ tracks: [{ assetId: t.u2 }, { assetId: t.u3 }] });
    for (const c of [camp.A, camp.B]) expect(await stored(c)).toMatchObject({ assetId: t.u1, trackIndex: -1, nextAssetId: t.u2 });
    await owner.patch(`/api/playlists/${id}`).send({ tracks: [] });
    for (const c of [camp.A, camp.B]) expect(await stored(c)).toMatchObject({ assetId: null, source: null });
  });

  it('a delete: both go quiet', async () => {
    expect((await owner.delete(`/api/playlists/${id}`)).status).toBe(204);
    for (const c of [camp.A, camp.B]) expect(await stored(c)).toMatchObject({ assetId: null, playlistId: null });
  });

  it('one of its tracks deleted from the Library: both take the order without it', async () => {
    expect((await owner.delete(`/api/assets/${t.u2}?force=true`)).status).toBe(200);
    for (const c of [camp.A, camp.B]) expect(await stored(c)).toMatchObject({ assetId: t.u1, nextAssetId: t.u3 });
    t.u2 = await track('u2', ids.owner, 'USER');
  });
});

describe('a campaign\'s mood naming one', () => {
  it('may name the GM\'s own playlist, and not another\'s', async () => {
    const id = await make([t.u1]);
    expect((await owner.post(`/api/campaigns/${camp.A}/moods`).send({ name: 'Road', hue: '#334455', playlistId: id })).status).toBe(201);
    const res = await gm2.post(`/api/campaigns/${camp.C}/moods`).send({ name: 'Taken', hue: '#334455', playlistId: id });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('The playlist must be one of this campaign or your own');
  });

  it('plays it for its owner', async () => {
    const id = await make([t.u1, t.u2]);
    const mood = await prisma.atmosphereMood.create({ data: { campaignId: camp.A, name: 'Road', hue: '#334455', effect: 'rain', playlistId: id } });
    const out = await activateMood(io, camp.A, ids.owner, mood.id);
    expect(out).toMatchObject({ ok: true, state: { mood: { id: mood.id }, playlistId: id, assetId: t.u1 } });
    expect(out).not.toHaveProperty('notice');
  });

  it('gives another GM (one handed the campaign) its tint and weather without the music, and says so', async () => {
    const id = await make([t.u1, t.u2]);
    // As a GM handover leaves it: C's mood still names the owner's playlist.
    const mood = await prisma.atmosphereMood.create({ data: { campaignId: camp.C, name: 'Road', hue: '#334455', effect: 'rain', playlistId: id } });
    const out = await activateMood(io, camp.C, ids.gm2, mood.id);
    expect(out).toEqual({ ok: true, state: expect.objectContaining({ mood: { id: mood.id, hue: '#334455' }, assetId: null }), notice: 'Road is in force without its music: its playlist is another GM\'s own.' });
    const after = (await prisma.campaign.findUniqueOrThrow({ where: { id: camp.C } })).vibeSettings as { atmosphereEffect?: string };
    expect(after.atmosphereEffect).toBe('rain');

    // Editing the rest keeps the link; only a change of it is checked.
    const patched = await gm2.patch(`/api/campaigns/${camp.C}/moods/${mood.id}`).send({ name: 'Road', hue: '#556677', effect: 'rain', playlistId: id });
    expect(patched.status).toBe(200);
    expect(patched.body.mood).toMatchObject({ hue: '#556677', playlistId: id });
  });
});

describe('a change that keeps clashing with other writes', () => {
  afterEach(() => jest.restoreAllMocks());

  it('is refused, not answered as done with no state, and a track end is not dropped silently', async () => {
    const id = await make([t.u1, t.u2]);
    await playPlaylist(io, camp.A, ids.owner, id);
    const playing = await stored(camp.A);
    // Every compare-and-set finds another write was first.
    jest.spyOn(serverDb, '$executeRaw').mockResolvedValue(0 as never);
    expect(await changeQueue(io, camp.A, ids.owner, true, { action: 'players', value: true })).toEqual({ ok: false, message: 'The table changed meanwhile; try again' });
    expect(await controlNowPlaying(io, camp.A, ids.owner, 'volume', 0.2)).toEqual({ ok: false, message: 'The table changed meanwhile; try again' });
    await expect(trackEnded(io, camp.A, { version: playing.version, assetId: t.u1 })).rejects.toBeInstanceOf(TableBusyError);
  });
});
