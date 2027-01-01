// Added for Mistwarden on 2026-12-05.
/**
 * The table's now-playing state: the GM alone works it, every member is sent
 * it with the server's clock, and a member's "track ended" moves a playlist
 * on only for the version and track the table is on, once.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, waitForEvent, expectNoEvent, type WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import type { NowPlaying } from '../../services/nowPlaying';

jest.setTimeout(30000);

interface StatePayload { state: NowPlaying; serverNow: number }

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let campaignId: string;
let playlistId: string;
const userIds: string[] = [];
const tracks: Record<'a' | 'b' | 'c' | 'oneShot' | 'vibe', string> = { a: '', b: '', c: '', oneShot: '', vibe: '' };
let gm: ClientSocket;
let p1: ClientSocket;
let p2: ClientSocket;

async function audio(name: string): Promise<string> {
  return (await prisma.asset.create({
    data: {
      type: 'AUDIO', scope: 'CAMPAIGN', campaignId, uploadedById: userIds[0], filename: `${name}.ogg`,
      originalName: `${name}.ogg`, mimeType: 'audio/ogg', fileSize: 1, filePath: `/nonexistent/${name}.ogg`, name,
    },
  })).id;
}

const stored = async (): Promise<NowPlaying> =>
  ((await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } })).vibeSettings as unknown as { atmosphereAudio: NowPlaying }).atmosphereAudio;

/** The GM plays the playlist; resolves with the state a player was sent. */
async function playPlaylist(): Promise<NowPlaying> {
  // Every page's copy, so none is still on its way when a test listens for the next.
  const sent = Promise.all([gm, p1, p2].map((c) => waitForEvent<StatePayload>(c, 'atmosphere.state')));
  gm.emit('atmosphere.control', { action: 'play', playlistId });
  return (await sent)[1].state;
}

beforeAll(async () => {
  for (const name of ['gm', 'p1', 'p2']) {
    userIds.push((await prisma.user.create({
      data: { email: `np-${name}-${runId}@test.mistwarden.local`, passwordHash: 'unused', displayName: `NP ${name}` },
    })).id);
  }
  campaignId = (await prisma.campaign.create({
    data: { name: `Now playing ${runId}`, ownerId: userIds[0], vibeSettings: {} },
  })).id;
  await prisma.campaignMembership.createMany({
    data: userIds.map((userId, i) => ({ userId, campaignId, role: i === 0 ? 'GM' : 'PLAYER', characterIds: [] })),
  });
  for (const key of Object.keys(tracks) as Array<keyof typeof tracks>) tracks[key] = await audio(key);
  playlistId = (await prisma.atmospherePlaylist.create({
    data: {
      campaignId, name: 'Crypt',
      tracks: { create: [tracks.a, tracks.b, tracks.c].map((assetId, position) => ({ assetId, position })) },
    },
  })).id;

  server = await createWsTestServer();
  const cookies = await Promise.all(userIds.map((id) => server.loginAs(id)));
  gm = await server.connectAndAuth(cookies[0], campaignId);
  p1 = await server.connectAndAuth(cookies[1], campaignId);
  p2 = await server.connectAndAuth(cookies[2], campaignId);
});

afterAll(async () => {
  for (const c of [gm, p1, p2]) c?.disconnect();
  await server?.close();
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.asset.deleteMany({ where: { uploadedById: userIds[0] } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.$disconnect();
});

beforeEach(async () => {
  await prisma.campaign.update({ where: { id: campaignId }, data: { vibeSettings: {}, currentVibe: null } });
  await prisma.atmospherePlaylist.update({ where: { id: playlistId }, data: { shuffle: false } });
  await prisma.atmospherePlaylistTrack.updateMany({ where: { playlistId }, data: { durationSeconds: null } });
});

describe('rights', () => {
  it('refuses a player who tries to play, pause, seek or turn the volume, and nothing is stored', async () => {
    for (const payload of [{ action: 'play', playlistId }, { action: 'pause' }, { action: 'seek', value: 30 }, { action: 'volume', value: 1 }]) {
      const refused = waitForEvent<{ message: string }>(p1, 'error');
      const quiet = expectNoEvent(p2, 'atmosphere.state');
      p1.emit('atmosphere.control', payload);
      expect((await refused).message).toBe('Only the DM can control ambient audio');
      await quiet;
    }
    expect((await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } })).vibeSettings).toEqual({});
  });
});

/** The DM shows players the titles, for a test that reads them as a player. */
const showTitles = async () => { await prisma.campaign.update({ where: { id: campaignId }, data: { vibeSettings: { atmosphereAudio: { playersSeeTitles: true } } } }); };

describe('the state the table is sent', () => {
  it('reaches every member with the server clock, the first track and the next', async () => {
    await showTitles();
    const before = Date.now();
    const both = Promise.all([waitForEvent<StatePayload>(p1, 'atmosphere.state'), waitForEvent<StatePayload>(p2, 'atmosphere.state')]);
    gm.emit('atmosphere.control', { action: 'play', playlistId });
    for (const { state, serverNow } of await both) {
      expect(state).toMatchObject({ source: 'playlist', playlistName: 'Crypt', assetId: tracks.a, nextAssetId: tracks.b, trackIndex: 0, title: 'a', pausedAt: null });
      expect(state.order).toHaveLength(3);
      expect(state.startedAt).toBeGreaterThanOrEqual(before);
      expect(serverNow).toBeGreaterThanOrEqual(state.startedAt);
    }
  });

  it('is answered to a member who asks, as stored', async () => {
    const playing = await playPlaylist();
    const answer = waitForEvent<StatePayload>(p2, 'atmosphere.state');
    p2.emit('atmosphere.state.request');
    expect((await answer).state).toEqual(playing);
  });

  it('pauses and resumes from where it was', async () => {
    const playing = await playPlaylist();
    let sent = waitForEvent<StatePayload>(p1, 'atmosphere.state');
    gm.emit('atmosphere.control', { action: 'pause' });
    const paused = (await sent).state;
    expect(paused.pausedAt).not.toBeNull();
    await new Promise((r) => setTimeout(r, 200));
    sent = waitForEvent<StatePayload>(p1, 'atmosphere.state');
    gm.emit('atmosphere.control', { action: 'resume' });
    const resumed = (await sent).state;
    expect(resumed.pausedAt).toBeNull();
    // The paused time is added to the start, so the position goes on from the pause.
    expect(resumed.startedAt - playing.startedAt).toBeGreaterThanOrEqual(190);
  });

  it('seeks for every member, and a member who joins later starts there', async () => {
    const playing = await playPlaylist();
    const both = Promise.all([waitForEvent<StatePayload>(p1, 'atmosphere.state'), waitForEvent<StatePayload>(p2, 'atmosphere.state')]);
    gm.emit('atmosphere.control', { action: 'seek', value: 42 });
    for (const { state, serverNow } of await both) {
      // The same track from 0:42: no new track, so no crossfade.
      expect(state).toMatchObject({ assetId: tracks.a, trackIndex: 0, pausedAt: null, version: playing.version + 1 });
      expect((serverNow - state.startedAt) / 1000).toBeGreaterThanOrEqual(42);
      expect((serverNow - state.startedAt) / 1000).toBeLessThan(43);
    }
    const kept = await stored();
    expect(kept.startedAt).toBe((await both)[0].state.startedAt);
    // A page that loads now (a reload, a late joiner) is sent the moved start.
    const answer = waitForEvent<StatePayload>(p2, 'atmosphere.state');
    p2.emit('atmosphere.state.request');
    expect((await answer).state.startedAt).toBe(kept.startedAt);
  });

  it('moves the paused position while paused, and resumes from there', async () => {
    await playPlaylist();
    let sent = waitForEvent<StatePayload>(p1, 'atmosphere.state');
    gm.emit('atmosphere.control', { action: 'pause' });
    await sent;
    sent = waitForEvent<StatePayload>(p1, 'atmosphere.state');
    gm.emit('atmosphere.control', { action: 'seek', value: 75.5 });
    const moved = (await sent).state;
    expect(moved.pausedAt).not.toBeNull();
    expect(moved.pausedAt! - moved.startedAt).toBe(75_500);
    expect((await stored()).startedAt).toBe(moved.startedAt);
    sent = waitForEvent<StatePayload>(p1, 'atmosphere.state');
    gm.emit('atmosphere.control', { action: 'resume' });
    const { state, serverNow } = await sent;
    expect((serverNow - state.startedAt) / 1000).toBeGreaterThanOrEqual(75.5);
    expect((serverNow - state.startedAt) / 1000).toBeLessThan(76.5);
  });

  it('keeps a seek within the track, and refuses one that is not a number', async () => {
    await prisma.atmospherePlaylistTrack.updateMany({ where: { playlistId, assetId: tracks.a }, data: { durationSeconds: 120 } });
    await playPlaylist();
    let sent = waitForEvent<StatePayload>(p1, 'atmosphere.state');
    gm.emit('atmosphere.control', { action: 'pause' });
    await sent;
    sent = waitForEvent<StatePayload>(p1, 'atmosphere.state');
    gm.emit('atmosphere.control', { action: 'seek', value: 500 });
    let state = (await sent).state;
    expect(state.duration).toBe(120);
    expect(state.pausedAt! - state.startedAt).toBe(120_000);
    sent = waitForEvent<StatePayload>(p1, 'atmosphere.state');
    gm.emit('atmosphere.control', { action: 'seek', value: -10 });
    state = (await sent).state;
    expect(state.pausedAt).toBe(state.startedAt);

    const refused = waitForEvent<{ message: string }>(gm, 'error');
    const quiet = expectNoEvent(p1, 'atmosphere.state');
    gm.emit('atmosphere.control', { action: 'seek', value: '30' });
    expect((await refused).message).toBe('seek must be a number of seconds');
    await quiet;
  });

  it('steps next and previous round the playlist', async () => {
    await playPlaylist();
    let sent = waitForEvent<StatePayload>(p1, 'atmosphere.state');
    gm.emit('atmosphere.control', { action: 'previous' });
    expect((await sent).state).toMatchObject({ assetId: tracks.c, nextAssetId: tracks.a, trackIndex: 2 });
    sent = waitForEvent<StatePayload>(p1, 'atmosphere.state');
    gm.emit('atmosphere.control', { action: 'next' });
    expect((await sent).state).toMatchObject({ assetId: tracks.a, trackIndex: 0 });
  });

  it('keeps the playing track first when shuffle is turned on', async () => {
    await playPlaylist();
    const sent = waitForEvent<StatePayload>(p1, 'atmosphere.state');
    gm.emit('atmosphere.control', { action: 'shuffle', value: true });
    const state = (await sent).state;
    expect(state).toMatchObject({ assetId: tracks.a, trackIndex: 0 });
    expect(state.order).toHaveLength(3);
    expect((await prisma.atmospherePlaylist.findUniqueOrThrow({ where: { id: playlistId } })).shuffle).toBe(true);
  });
});

describe('a member reporting the end of a track', () => {
  it('moves the playlist on, starting the next track a crossfade ago', async () => {
    const playing = await playPlaylist();
    const sent = waitForEvent<StatePayload>(p2, 'atmosphere.state');
    p1.emit('atmosphere.track.ended', { version: playing.version, assetId: tracks.a });
    const { state, serverNow } = await sent;
    expect(state).toMatchObject({ assetId: tracks.b, nextAssetId: tracks.c, version: playing.version + 1 });
    expect(serverNow - state.startedAt).toBeGreaterThanOrEqual(playing.crossfadeSeconds * 1000);
  });

  it('moves on once for reports from every member at the same moment', async () => {
    const playing = await playPlaylist();
    p1.emit('atmosphere.track.ended', { version: playing.version, assetId: tracks.a });
    p2.emit('atmosphere.track.ended', { version: playing.version, assetId: tracks.a });
    gm.emit('atmosphere.track.ended', { version: playing.version, assetId: tracks.a });
    await new Promise((r) => setTimeout(r, 500));
    expect(await stored()).toMatchObject({ assetId: tracks.b, version: playing.version + 1 });
  });

  it('ignores a late report for a track that has passed, and one naming another track', async () => {
    const playing = await playPlaylist();
    const moved = waitForEvent<StatePayload>(p1, 'atmosphere.state');
    p1.emit('atmosphere.track.ended', { version: playing.version, assetId: tracks.a });
    await moved;
    const quiet = expectNoEvent(p1, 'atmosphere.state', 400);
    p2.emit('atmosphere.track.ended', { version: playing.version, assetId: tracks.a });
    p2.emit('atmosphere.track.ended', { version: playing.version + 1, assetId: tracks.c });
    await quiet;
    expect(await stored()).toMatchObject({ assetId: tracks.b, version: playing.version + 1 });
  });

  it('ignores a report far earlier than the track\'s known length', async () => {
    await prisma.atmospherePlaylistTrack.updateMany({ where: { playlistId }, data: { durationSeconds: 120 } });
    const playing = await playPlaylist();
    expect(playing.duration).toBe(120);
    const quiet = expectNoEvent(p1, 'atmosphere.state', 400);
    p2.emit('atmosphere.track.ended', { version: playing.version, assetId: tracks.a });
    await quiet;
    expect((await stored()).assetId).toBe(tracks.a);
  });

  it('ignores a report while the track is paused', async () => {
    await playPlaylist();
    const paused = waitForEvent<StatePayload>(p1, 'atmosphere.state');
    gm.emit('atmosphere.control', { action: 'pause' });
    const { state } = await paused;
    const quiet = expectNoEvent(p1, 'atmosphere.state', 400);
    p2.emit('atmosphere.track.ended', { version: state.version, assetId: tracks.a });
    await quiet;
  });

  it('ends a finished one-shot in quiet, with no DM page needed, never playing a period\'s old track', async () => {
    await prisma.campaign.update({
      where: { id: campaignId },
      data: {
        currentVibe: 'Night',
        vibeSettings: { enabled: true, periods: [{ name: 'Night', hue: '#223366', filter: 'none', audio: tracks.vibe }] },
      },
    });
    let sent = waitForEvent<StatePayload>(p1, 'atmosphere.state');
    gm.emit('atmosphere.audio.set', { assetId: tracks.oneShot, loop: false, volume: 0.7 });
    const oneShot = (await sent).state;
    // Nothing is next: a period's track is not played, so no player may load it ahead.
    expect(oneShot).toMatchObject({ source: 'track', assetId: tracks.oneShot, loop: false, nextAssetId: null });

    gm.disconnect();
    sent = waitForEvent<StatePayload>(p1, 'atmosphere.state');
    p2.emit('atmosphere.track.ended', { version: oneShot.version, assetId: tracks.oneShot });
    expect((await sent).state).toMatchObject({ source: null, assetId: null, volume: 0.7 });
    gm = await server.connectAndAuth(await server.loginAs(userIds[0]), campaignId);
  });
});

describe('who is listening', () => {
  it('tells the DM how many players have sound on, and recounts when one leaves', async () => {
    let counts = waitForEvent<{ listening: number; notListening: number }>(gm, 'atmosphere.listeners');
    p1.emit('atmosphere.listening', { unlocked: true });
    expect(await counts).toEqual({ listening: 1, notListening: 1 });
    const extra = await server.connectAndAuth(await server.loginAs(userIds[2]), campaignId);
    counts = waitForEvent(gm, 'atmosphere.listeners');
    extra.emit('atmosphere.listening', { unlocked: true });
    expect(await counts).toEqual({ listening: 2, notListening: 0 });
    counts = waitForEvent(gm, 'atmosphere.listeners');
    extra.disconnect();
    expect(await counts).toEqual({ listening: 1, notListening: 1 });
  });

  it('is never sent to a player', async () => {
    const quiet = expectNoEvent(p2, 'atmosphere.listeners');
    p1.emit('atmosphere.listening', { unlocked: false });
    await quiet;
  });
});

// Mistwarden, 2026-12-05: YouTube as a source of the same state.
describe('a YouTube video', () => {
  const VIDEO = 'Ab3_-xYz012';
  const was = process.env.YOUTUBE_ENABLED;
  beforeEach(() => { process.env.YOUTUBE_ENABLED = 'true'; });
  afterAll(() => { if (was === undefined) delete process.env.YOUTUBE_ENABLED; else process.env.YOUTUBE_ENABLED = was; });

  async function playVideo(title: unknown = 'Night rain'): Promise<NowPlaying> {
    const sent = Promise.all([gm, p1, p2].map((c) => waitForEvent<StatePayload>(c, 'atmosphere.state')));
    gm.emit('atmosphere.control', { action: 'youtube', videoId: VIDEO, title });
    return (await sent)[1].state;
  }

  it('plays for every member in the one state, naming no file', async () => {
    await showTitles();
    const before = Date.now();
    const state = await playVideo('  Night\nrain ');
    expect(state).toMatchObject({
      source: 'youtube', videoId: VIDEO, assetId: null, nextAssetId: null, title: 'Night rain',
      pausedAt: null, loop: false, playlistId: null,
    });
    expect(state.startedAt).toBeGreaterThanOrEqual(before);
    expect(await stored()).toMatchObject({ source: 'youtube', videoId: VIDEO, assetId: null });
  });

  it('takes the place of a playlist, and a playlist takes its place again', async () => {
    await playPlaylist();
    expect(await playVideo()).toMatchObject({ source: 'youtube', trackId: null, order: [], playlistName: null });
    expect(await playPlaylist()).toMatchObject({ source: 'playlist', videoId: null, assetId: tracks.a });
  });

  it('gives a video with no title a plain one', async () => {
    await showTitles();
    expect((await playVideo('   ')).title).toBe('YouTube video');
  });

  it('refuses what is not a video id, and stores nothing', async () => {
    for (const videoId of ['https://youtu.be/Ab3_-xYz012', 'videoseries', 'short', null, 12345678901]) {
      const refused = waitForEvent<{ message: string }>(gm, 'error');
      const quiet = expectNoEvent(p1, 'atmosphere.state', 200);
      gm.emit('atmosphere.control', { action: 'youtube', videoId, title: 'x' });
      expect((await refused).message).toBe('That is not a YouTube video id');
      await quiet;
    }
    expect((await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } })).vibeSettings).toEqual({});
  });

  it('is refused to a player', async () => {
    const refused = waitForEvent<{ message: string }>(p1, 'error');
    const quiet = expectNoEvent(p2, 'atmosphere.state');
    p1.emit('atmosphere.control', { action: 'youtube', videoId: VIDEO, title: 'x' });
    expect((await refused).message).toBe('Only the DM can control ambient audio');
    await quiet;
    expect((await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } })).vibeSettings).toEqual({});
  });

  it('is refused while the instance has YouTube switched off, and one stored before reads as nothing playing', async () => {
    const playing = await playVideo();
    process.env.YOUTUBE_ENABLED = 'false';
    const refused = waitForEvent<{ message: string }>(gm, 'error');
    const quiet = expectNoEvent(p1, 'atmosphere.state', 200);
    gm.emit('atmosphere.control', { action: 'youtube', videoId: VIDEO, title: 'x' });
    expect((await refused).message).toBe('YouTube is switched off on this server');
    await quiet;

    const answer = waitForEvent<StatePayload>(p2, 'atmosphere.state');
    p2.emit('atmosphere.state.request');
    expect((await answer).state).toMatchObject({ source: null, videoId: null, assetId: null, title: null, version: playing.version });
    // Nor can a stale report or a control bring it back.
    const still = expectNoEvent(p1, 'atmosphere.state', 300);
    p2.emit('atmosphere.track.ended', { version: playing.version, videoId: VIDEO });
    gm.emit('atmosphere.control', { action: 'resume' });
    await still;
  });

  it('pauses, resumes and starts again from the DM', async () => {
    const playing = await playVideo();
    let sent = waitForEvent<StatePayload>(p1, 'atmosphere.state');
    gm.emit('atmosphere.control', { action: 'pause' });
    expect((await sent).state.pausedAt).not.toBeNull();
    await new Promise((r) => setTimeout(r, 150));
    sent = waitForEvent<StatePayload>(p1, 'atmosphere.state');
    gm.emit('atmosphere.control', { action: 'resume' });
    const resumed = (await sent).state;
    expect(resumed.pausedAt).toBeNull();
    expect(resumed.startedAt - playing.startedAt).toBeGreaterThanOrEqual(140);
    sent = waitForEvent<StatePayload>(p1, 'atmosphere.state');
    gm.emit('atmosphere.control', { action: 'volume', value: 0.25 });
    expect((await sent).state).toMatchObject({ volume: 0.25, videoId: VIDEO, startedAt: resumed.startedAt });
  });

  it('moves on once when it ends, ignoring reports that name another video or version', async () => {
    const playing = await playVideo();
    const quiet = expectNoEvent(p1, 'atmosphere.state', 300);
    p2.emit('atmosphere.track.ended', { version: playing.version, videoId: 'Zz9_-xYz012' });
    p2.emit('atmosphere.track.ended', { version: playing.version, assetId: null });
    p2.emit('atmosphere.track.ended', { version: playing.version - 1, videoId: VIDEO });
    await quiet;
    const sent = waitForEvent<StatePayload>(p1, 'atmosphere.state');
    p2.emit('atmosphere.track.ended', { version: playing.version, videoId: VIDEO });
    p1.emit('atmosphere.track.ended', { version: playing.version, videoId: VIDEO });
    expect((await sent).state).toMatchObject({ source: null, videoId: null, assetId: null, version: playing.version + 1 });
    await expectNoEvent(p1, 'atmosphere.state', 300);
  });

  it('goes quiet when it ends or the DM skips it, never playing a period\'s old track', async () => {
    await prisma.campaign.update({
      where: { id: campaignId },
      data: { currentVibe: 'Night', vibeSettings: { enabled: true, periods: [{ name: 'Night', hue: '#223366', filter: 'none', audio: tracks.vibe }] } },
    });
    const playing = await playVideo();
    let sent = waitForEvent<StatePayload>(p2, 'atmosphere.state');
    // p1: p2 has sent as many reports as one page may in ten seconds.
    p1.emit('atmosphere.track.ended', { version: playing.version, videoId: VIDEO });
    expect((await sent).state).toMatchObject({ source: null, assetId: null, videoId: null });

    await playVideo();
    sent = waitForEvent<StatePayload>(p1, 'atmosphere.state');
    gm.emit('atmosphere.control', { action: 'next' });
    expect((await sent).state).toMatchObject({ source: null, assetId: null, videoId: null });
  });
});
