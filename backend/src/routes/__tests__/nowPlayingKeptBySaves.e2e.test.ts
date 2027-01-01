// Added for Mistwarden on 2026-12-05.
/**
 * Every other writer of Campaign.vibeSettings leaves the now-playing state
 * (vibeSettings.atmosphereAudio) as the last compare-and-set stored it: a GM
 * saving the campaign's settings, the vibe periods or the weather while music
 * plays, or a practice reset, neither resets it nor puts an older one back,
 * and the next control still finds its version. A campaign stored before
 * playlists, with the single track of then, plays on from it.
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
import { changeQueue, controlNowPlaying, playPlaylist, playYouTube, readNowPlaying, setSingleTrack, trackEnded, type NowPlaying } from '../../services/nowPlaying';
import { switchVibe } from '../../services/vibeSave';
import { openPracticeCampaign, resetPracticeCampaign } from '../../services/practiceCampaign';

jest.setTimeout(60000);

const app = createTestApp();
const io = new Server();
setSocketInstance(io);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-np-saves-'));

let gmId: string;
let campaignId: string;
let practiceId: string | null = null;
let gm: ReturnType<typeof request.agent>;
const t: Record<'a' | 'b' | 'c', string> = { a: '', b: '', c: '' };

async function track(name: string, inCampaign: string): Promise<string> {
  const filePath = path.join(dir, `${name}.mp3`);
  fs.writeFileSync(filePath, Buffer.concat([Buffer.from('ID3\x04\x00\x00\x00\x00\x00\x00'), Buffer.alloc(64)]));
  return (await prisma.asset.create({
    data: {
      type: 'AUDIO', scope: 'CAMPAIGN', campaignId: inCampaign, uploadedById: gmId, filename: `${name}.mp3`, originalName: `${name}.mp3`,
      mimeType: 'audio/mpeg', fileSize: 74, filePath, name,
    },
  })).id;
}

const stored = async (id = campaignId): Promise<NowPlaying> =>
  ((await prisma.campaign.findUniqueOrThrow({ where: { id } })).vibeSettings as unknown as { atmosphereAudio: NowPlaying }).atmosphereAudio;

const periods = (nightAudio: string | null) => [
  { name: 'Day', hue: '#ffffff', filter: 'none', audio: null },
  { name: 'Night', hue: '#223366', filter: 'brightness(0.6)', audio: nightAudio },
];

async function playlist(name: string, assetIds: string[], inCampaign = campaignId): Promise<string> {
  return (await prisma.atmospherePlaylist.create({
    data: { campaignId: inCampaign, name, tracks: { create: assetIds.map((assetId, position) => ({ assetId, position })) } },
  })).id;
}

beforeAll(async () => {
  const d = await createTestUser({ displayName: 'Saves DM' });
  gmId = d.id;
  campaignId = (await createTestCampaign(gmId, { name: 'Saves' })).id;
  await prisma.campaignMembership.create({ data: { userId: gmId, campaignId, role: 'GM', characterIds: [] } });
  t.a = await track('a', campaignId);
  t.b = await track('b', campaignId);
  t.c = await track('c', campaignId);
  gm = request.agent(app);
  expect((await gm.post('/api/auth/login').send({ email: d.email, password: TEST_PASSWORD })).status).toBe(200);
  // The scene the weather belongs to.
  const map = await prisma.map.create({ data: { campaignId, name: 'Scene', imageUrl: '', baseLayerUrl: '', width: 10, height: 10, gridSize: 50, annotations: [], tokens: [] } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: map.id } });
});

afterAll(async () => {
  await prisma.asset.deleteMany({ where: { uploadedById: gmId } });
  await cleanupCampaigns([campaignId, ...(practiceId ? [practiceId] : [])]);
  await cleanupUsers([gmId]);
  await prisma.$disconnect();
  fs.rmSync(dir, { recursive: true, force: true });
});

beforeEach(async () => {
  await prisma.atmospherePlaylist.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({
    where: { id: campaignId },
    data: { vibeSettings: { enabled: true, periods: periods(t.a) }, currentVibe: 'Night' },
  });
});

describe('a save while a playlist plays', () => {
  it('of the settings, the vibe periods or the weather leaves the state as stored, and the next control finds its version', async () => {
    await playPlaylist(io, campaignId, gmId, await playlist('Crypt', [t.b, t.c]));
    const playing = await stored();
    expect(playing).toMatchObject({ assetId: t.b, nextAssetId: t.c, source: 'playlist' });
    // A page's copy of the column, with an older state in it, sent back as a save.
    const spoofed = { enabled: true, periods: periods(t.a), atmosphereAudio: { assetId: t.c, version: 0, startedAt: 0 } };

    expect((await gm.put(`/api/campaigns/${campaignId}`).send({ name: 'Saves renamed', vibeSettings: spoofed })).status).toBe(200);
    expect(await stored()).toEqual(playing);
    expect((await gm.put(`/api/campaigns/${campaignId}/vibe`).send({ vibeSettings: spoofed })).status).toBe(200);
    expect(await stored()).toEqual(playing);
    expect((await gm.put(`/api/campaigns/${campaignId}/atmosphere/effect`).send({ effect: 'rain' })).status).toBe(200);
    expect(await stored()).toEqual(playing);

    await controlNowPlaying(io, campaignId, gmId, 'pause');
    expect(await stored()).toMatchObject({ assetId: t.b, version: playing.version + 1 });
    expect((await stored()).pausedAt).not.toBeNull();
  });

  it('racing the DM\'s controls never puts an older state back', async () => {
    await playPlaylist(io, campaignId, gmId, await playlist('Crypt', [t.b, t.c]));
    let version = (await stored()).version;
    for (let i = 1; i <= 10; i++) {
      const sent = periods(i % 2 ? t.a : null);
      const [saved, control] = await Promise.all([
        gm.put(`/api/campaigns/${campaignId}/vibe`).send({ vibeSettings: { enabled: true, periods: sent } }),
        controlNowPlaying(io, campaignId, gmId, 'volume', i / 10),
      ]);
      expect(saved.status).toBe(200);
      expect(control).toMatchObject({ ok: true, state: { volume: i / 10 } });
      const after = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } });
      const vibe = after.vibeSettings as unknown as { periods: unknown[]; atmosphereAudio: NowPlaying };
      expect(vibe.atmosphereAudio).toMatchObject({ assetId: t.b, source: 'playlist', volume: i / 10, version: version + 1 });
      expect(vibe.periods).toEqual(sent);
      version += 1;
    }
  });

  it('that changes the period\'s track keeps a playlist playing the period\'s old file', async () => {
    // The playlist starts on the very file the Night period plays.
    await playPlaylist(io, campaignId, gmId, await playlist('Crypt', [t.a, t.c]));
    const playing = await stored();
    expect(playing).toMatchObject({ assetId: t.a, source: 'playlist' });

    expect((await gm.put(`/api/campaigns/${campaignId}/vibe`).send({ vibeSettings: { enabled: true, periods: periods(t.b) } })).status).toBe(200);
    expect(await stored()).toEqual(playing);
  });

  // Mistwarden, 2026-12-05: a YouTube video is the GM's choice, as a playlist is.
  it('that changes the period\'s track keeps a YouTube video playing', async () => {
    const was = process.env.YOUTUBE_ENABLED;
    process.env.YOUTUBE_ENABLED = 'true';
    try {
      await playYouTube(io, campaignId, gmId, { videoId: 'Ab3_-xYz012', title: 'Night rain' });
      const playing = await stored();
      expect(playing).toMatchObject({ source: 'youtube', videoId: 'Ab3_-xYz012', assetId: null });
      expect((await gm.put(`/api/campaigns/${campaignId}/vibe`).send({ vibeSettings: { enabled: true, periods: periods(t.b) } })).status).toBe(200);
      expect(await stored()).toEqual(playing);
    } finally {
      if (was === undefined) delete process.env.YOUTUBE_ENABLED; else process.env.YOUTUBE_ENABLED = was;
    }
  });

  // Mistwarden: the queue's keys, written by the same compare-and-set, are the live state's too.
  it('of the vibe periods keeps the queue, the place to go back to, playSince and the players\' switch', async () => {
    const crypt = await playlist('Crypt', [t.b, t.c]);
    await playPlaylist(io, campaignId, gmId, crypt);
    await changeQueue(io, campaignId, gmId, true, { action: 'players', value: true });
    // A single track takes over, so the playlist is kept to come back to; then one more waits in the queue.
    await setSingleTrack(io, campaignId, gmId, { assetId: t.a, title: 'a' }, { volume: 0.5, loop: false });
    await changeQueue(io, campaignId, gmId, true, { action: 'add', assetId: t.c });
    const playing = await stored();
    expect(playing).toMatchObject({ assetId: t.a, playersMayQueue: true, queue: [{ assetId: t.c }], resume: { playlistId: crypt, trackId: expect.any(String) } });
    expect(playing.playSince).toBeGreaterThan(0);

    const spoofed = { enabled: true, periods: periods(t.b), atmosphereAudio: { assetId: t.a, version: 0, queue: [], resume: null, playSince: 0, playersMayQueue: false } };
    expect((await gm.put(`/api/campaigns/${campaignId}/vibe`).send({ vibeSettings: spoofed })).status).toBe(200);
    expect(await stored()).toEqual(playing);
  });

  it('a switch to a period with a track, or a save that changes it, plays nothing', async () => {
    const before = await stored();
    expect((await gm.put(`/api/campaigns/${campaignId}/vibe/current`).send({ period: 'Night' })).body).toEqual({ period: 'Night' });
    expect(await stored()).toEqual(before);

    await gm.put(`/api/campaigns/${campaignId}/vibe`).send({ vibeSettings: { enabled: true, periods: periods(t.b) } });
    expect(await stored()).toEqual(before);
  });
});

describe('a practice reset while a playlist plays', () => {
  it('leaves the state as stored', async () => {
    practiceId = (await openPracticeCampaign(gmId)).campaignId;
    const sound = await track('practice', practiceId);
    await playPlaylist(io, practiceId, gmId, await playlist('Practice', [sound], practiceId));
    const playing = await stored(practiceId);
    expect(playing).toMatchObject({ assetId: sound, source: 'playlist' });

    expect(await resetPracticeCampaign(practiceId, gmId)).toMatchObject({ reset: true });
    expect(await stored(practiceId)).toEqual(playing);
  });

  it('leaves the DM\'s own playlist playing, theirs as before, and a mood naming it', async () => {
    practiceId ??= (await openPracticeCampaign(gmId)).campaignId;
    const own = await prisma.asset.create({
      data: {
        type: 'AUDIO', scope: 'USER', uploadedById: gmId, filename: 'own.mp3', originalName: 'own.mp3',
        mimeType: 'audio/mpeg', fileSize: 74, filePath: path.join(dir, 'a.mp3'), name: 'own',
      },
    });
    const mine = await prisma.atmospherePlaylist.create({ data: { ownerUserId: gmId, name: 'Mine', tracks: { create: [{ assetId: own.id, position: 0 }] } } });
    const mood = await prisma.atmosphereMood.create({ data: { campaignId: practiceId, name: 'Mine', hue: '#123456', playlistId: mine.id } });
    expect(await playPlaylist(io, practiceId, gmId, mine.id)).toMatchObject({ ok: true, state: { playlistId: mine.id, assetId: own.id } });
    const playing = await stored(practiceId);

    expect(await resetPracticeCampaign(practiceId, gmId)).toMatchObject({ reset: true });
    expect(await stored(practiceId)).toEqual(playing);
    expect(await prisma.atmospherePlaylist.findUniqueOrThrow({ where: { id: mine.id }, include: { tracks: true } }))
      .toMatchObject({ ownerUserId: gmId, campaignId: null, tracks: [{ assetId: own.id }] });
    expect((await prisma.atmosphereMood.findUniqueOrThrow({ where: { id: mood.id } })).playlistId).toBe(mine.id);
    await prisma.atmospherePlaylist.delete({ where: { id: mine.id } });
  });
});

describe('a campaign stored before playlists', () => {
  const store = (vibeSettings: object, currentVibe: string | null = 'Night') =>
    prisma.campaign.update({ where: { id: campaignId }, data: { vibeSettings, currentVibe } });

  it('reads the single track of then as a track playing, and nothing stored as nothing playing', () => {
    expect(readNowPlaying({ assetId: t.a, volume: 0.3, loop: true })).toMatchObject({
      version: 0, assetId: t.a, source: 'track', volume: 0.3, loop: true, startedAt: 0, pausedAt: null, nextAssetId: null,
    });
    for (const nothing of [null, undefined, 'junk', []]) expect(readNowPlaying(nothing)).toMatchObject({ version: 0, assetId: null, source: null });
  });

  it.each([
    ['the single track of then', { assetId: '', volume: 0.3, loop: true }],
    ['a stopped track (null)', null],
    ['no track at all', undefined],
  ])('takes its first control on %s as version 1', async (_label, audio) => {
    const atmosphereAudio = audio && { ...audio, assetId: t.a };
    await store({ enabled: true, periods: periods(t.b), ...(atmosphereAudio !== undefined ? { atmosphereAudio } : {}) });
    const outcome = await controlNowPlaying(io, campaignId, gmId, 'volume', 0.6);
    expect(outcome).toMatchObject({ ok: true });
    expect(await stored()).toMatchObject({ version: 1, volume: 0.6, assetId: atmosphereAudio ? t.a : null });
  });

  it('ends a one-shot of then, once a page reports its end, in quiet', async () => {
    await store({ enabled: true, periods: periods(t.b), atmosphereAudio: { assetId: t.a, volume: 0.3, loop: false } });
    await trackEnded(io, campaignId, { version: 0, assetId: t.a });
    expect(await stored()).toMatchObject({ version: 1, assetId: null, source: null, volume: 0.3 });
  });

  it('switches to a period whose audio is a note of then, leaving the track playing', async () => {
    await store({ enabled: true, periods: [...periods(t.b), { name: 'Storm', hue: '#000000', filter: 'none', audio: 'thunder, loud' }], atmosphereAudio: { assetId: t.a, volume: 0.3, loop: true } });
    expect(await switchVibe(io, campaignId, gmId, 'Storm')).toEqual({ ok: true, period: 'Storm' });
    // Untouched: still the stored shape of then, with no version written.
    expect(await stored()).toEqual({ assetId: t.a, volume: 0.3, loop: true });
  });
});
