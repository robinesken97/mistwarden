// Added for Mistwarden on 2026-12-05.
/**
 * The play queue: who may add, take out and reorder; the queue playing
 * before the playlist and handing back to it at its track and place; a
 * one-shot doing the same; members able to read the playing item's file and
 * the next one's, and nothing further down; the players' limits.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, waitForEvent, type WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { canReadAsset } from '../../services/permissions';
import { MAX_PLAYER_TITLE, MAX_QUEUE_PER_PLAYER, type NowPlaying } from '../../services/nowPlaying';

jest.setTimeout(30000);

interface Sent { state: NowPlaying & { queue: Array<{ id: string; videoId: string | null; title: string; addedBy: string | null }> }; serverNow: number }

const runId = randomUUID().slice(0, 8);
const VIDEO = ['abcdefghijk', 'bcdefghijkl', 'cdefghijklm'];
const was = process.env.YOUTUBE_ENABLED;
let server: WsTestServer;
let campaignId: string;
let playlistId: string;
const userIds: string[] = [];
const files: Record<'a' | 'b' | 'c' | 'q1' | 'q2' | 'q3' | 'mine', string> = { a: '', b: '', c: '', q1: '', q2: '', q3: '', mine: '' };
let gm: ClientSocket;
let p1: ClientSocket;
let p2: ClientSocket;
let p3: ClientSocket;

/** A track in a user's own library: players read it only while the table plays it or has it next. */
async function audio(name: string, owner: string): Promise<string> {
  return (await prisma.asset.create({
    data: {
      type: 'AUDIO', scope: 'USER', uploadedById: owner, filename: `${name}.ogg`,
      originalName: `${name}.ogg`, mimeType: 'audio/ogg', fileSize: 1, filePath: `/nonexistent/${name}.ogg`, name,
    },
  })).id;
}

const stored = async (): Promise<NowPlaying> =>
  ((await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } })).vibeSettings as unknown as { atmosphereAudio: NowPlaying }).atmosphereAudio;

/** Send `event` from `from`; resolves with the state the second player was sent. */
async function act(from: ClientSocket, event: string, payload: unknown): Promise<Sent['state']> {
  const sent = Promise.all([gm, p1, p2, p3].map((c) => waitForEvent<Sent>(c, 'atmosphere.state')));
  from.emit(event, payload);
  return (await sent)[2].state;
}

/** Send `event` from `from` and resolve with the error it is refused with. */
async function refused(from: ClientSocket, event: string, payload: unknown): Promise<string> {
  const error = waitForEvent<{ message: string }>(from, 'error');
  from.emit(event, payload);
  return (await error).message;
}

const queue = (from: ClientSocket, payload: Record<string, unknown>) => act(from, 'atmosphere.queue', payload);
const ended = (s: NowPlaying) => act(p1, 'atmosphere.track.ended', { version: s.version, assetId: s.assetId, videoId: s.videoId });

/** Move the playing track's start back, as if it had played `seconds` already. */
async function playedFor(seconds: number): Promise<void> {
  const s = await stored();
  await prisma.campaign.update({ where: { id: campaignId }, data: { vibeSettings: { atmosphereAudio: { ...s, startedAt: s.startedAt - seconds * 1000 } } as object } });
}

const mayRead = async (userId: string, assetId: string) =>
  canReadAsset((await prisma.asset.findUniqueOrThrow({ where: { id: assetId } })), userId, false);

beforeAll(async () => {
  process.env.YOUTUBE_ENABLED = 'true';
  for (const name of ['gm', 'p1', 'p2', 'p3']) {
    userIds.push((await prisma.user.create({
      data: { email: `q-${name}-${runId}@test.mistwarden.local`, passwordHash: 'unused', displayName: `Q ${name}` },
    })).id);
  }
  campaignId = (await prisma.campaign.create({ data: { name: `Queue ${runId}`, ownerId: userIds[0], vibeSettings: {} } })).id;
  await prisma.campaignMembership.createMany({
    data: userIds.map((userId, i) => ({ userId, campaignId, role: i === 0 ? 'GM' : 'PLAYER', characterIds: [] })),
  });
  for (const key of ['a', 'b', 'c', 'q1', 'q2', 'q3'] as const) files[key] = await audio(key, userIds[0]);
  files.mine = await audio('mine', userIds[1]);
  playlistId = (await prisma.atmospherePlaylist.create({
    data: { campaignId, name: 'Crypt', tracks: { create: [files.a, files.b, files.c].map((assetId, position) => ({ assetId, position })) } },
  })).id;

  server = await createWsTestServer();
  const cookies = await Promise.all(userIds.map((id) => server.loginAs(id)));
  [gm, p1, p2, p3] = await Promise.all(cookies.map((cookie) => server.connectAndAuth(cookie, campaignId)));
});

afterAll(async () => {
  if (was === undefined) delete process.env.YOUTUBE_ENABLED; else process.env.YOUTUBE_ENABLED = was;
  for (const c of [gm, p1, p2, p3]) c?.disconnect();
  await server?.close();
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.asset.deleteMany({ where: { uploadedById: { in: userIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.$disconnect();
});

beforeEach(async () => {
  await prisma.campaign.update({ where: { id: campaignId }, data: { vibeSettings: {} } });
});

describe('who may add', () => {
  it('refuses a player while the switch is off, and nothing is stored', async () => {
    expect(await refused(p1, 'atmosphere.queue', { action: 'add', assetId: files.mine })).toBe('The GM has not opened the queue to players');
    expect(await refused(p1, 'atmosphere.queue', { action: 'players', value: true })).toBe('Only the GM can open the queue to players');
    expect((await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } })).vibeSettings).toEqual({});
  });

  it('refuses a file the adder may not read, and a video id that is not one', async () => {
    await queue(gm, { action: 'players', value: true });
    expect(await refused(p1, 'atmosphere.queue', { action: 'add', assetId: files.q3 })).toBe('Audio asset not found');
    expect(await refused(gm, 'atmosphere.queue', { action: 'add', videoId: 'not a video!' })).toBe('That is not a YouTube video id');
  });

  it('keeps the switch through a playlist start and a stop', async () => {
    await queue(gm, { action: 'players', value: true });
    await act(gm, 'atmosphere.control', { action: 'play', playlistId });
    await act(gm, 'atmosphere.audio.set', { assetId: null });
    expect((await stored()).playersMayQueue).toBe(true);
  });
});

describe('the queue before the playlist', () => {
  it('plays in order, opens only the playing and the next file, and hands back to the track and place it took over from', async () => {
    await act(gm, 'atmosphere.control', { action: 'play', playlistId });
    const second = await act(gm, 'atmosphere.control', { action: 'next' });
    expect(second.assetId).toBe(files.b);
    await playedFor(60);

    // An add while the playlist plays starts at once; the playlist's place is kept.
    let s = await queue(gm, { action: 'add', assetId: files.q1, at: 'end' });
    expect(s).toMatchObject({ assetId: files.q1, source: 'track', fromQueue: true, resume: { playlistId, playlistName: 'Crypt' } });
    expect((await stored()).resume?.offset).toBeGreaterThanOrEqual(59);
    await queue(gm, { action: 'add', videoId: VIDEO[0], title: 'Storm', at: 'end' });
    await queue(gm, { action: 'add', assetId: files.q3, at: 'end' });
    s = await queue(gm, { action: 'add', assetId: files.q2, at: 'next' });
    expect(s.queue.map((i) => i.title)).toEqual(['q2', 'Storm', 'q3']);
    // Members are sent no file ids for the queue.
    expect(JSON.stringify(s.queue)).not.toContain(files.q2);

    // The playing item and the next are readable by a player; nothing further down, nor the playlist's track.
    expect(await mayRead(userIds[2], files.q1)).toBe(true);
    expect(await mayRead(userIds[2], files.q2)).toBe(true);
    expect(await mayRead(userIds[2], files.q3)).toBe(false);
    expect(await mayRead(userIds[2], files.b)).toBe(false);

    s = await ended(s);
    expect(s).toMatchObject({ assetId: files.q2, nextAssetId: null });
    s = await ended(s);
    expect(s).toMatchObject({ source: 'youtube', videoId: VIDEO[0], nextAssetId: files.q3 });
    s = await ended(s);
    expect(s).toMatchObject({ assetId: files.q3, queue: [], nextAssetId: null });
    const before = Date.now();
    s = await ended(s);
    expect(s).toMatchObject({ source: 'playlist', assetId: files.b, trackIndex: 1, fromQueue: false, resume: null, nextAssetId: files.c });
    expect((before - s.startedAt) / 1000).toBeGreaterThanOrEqual(59);
    expect((Date.now() - s.startedAt) / 1000).toBeLessThan(70);
  });

  it('starts a waiting queue at the playlist track\'s end, and comes back at the next track', async () => {
    await act(gm, 'atmosphere.control', { action: 'play', playlistId });
    await act(gm, 'atmosphere.control', { action: 'pause' });
    // Paused: the add waits.
    let s = await queue(gm, { action: 'add', assetId: files.q1 });
    expect(s).toMatchObject({ assetId: files.a, nextAssetId: files.q1 });
    await act(gm, 'atmosphere.control', { action: 'resume' });
    s = await act(gm, 'atmosphere.control', { action: 'next' });
    expect(s).toMatchObject({ assetId: files.q1, fromQueue: true });
    s = await ended(s);
    expect(s).toMatchObject({ source: 'playlist', assetId: files.b });
  });

  it('a one-shot over a playlist hands back to it; over silence it ends in quiet', async () => {
    await act(gm, 'atmosphere.control', { action: 'play', playlistId });
    await playedFor(30);
    let s = await act(gm, 'atmosphere.control', { action: 'youtube', videoId: VIDEO[1], title: 'Rain' });
    expect(s).toMatchObject({ source: 'youtube', fromQueue: false, resume: { playlistId } });
    s = await ended(s);
    expect(s).toMatchObject({ source: 'playlist', assetId: files.a });
    expect((Date.now() - s.startedAt) / 1000).toBeGreaterThanOrEqual(29);

    await act(gm, 'atmosphere.audio.set', { assetId: null });
    s = await act(gm, 'atmosphere.audio.set', { assetId: files.q1, loop: false });
    s = await ended(s);
    expect(s).toMatchObject({ assetId: null, videoId: null, source: null });
  });
});

describe('working the queue', () => {
  it('lets a player take out only their own, the GM reorder and take out, and next skip to the next item', async () => {
    await queue(gm, { action: 'players', value: true });
    let s = await queue(gm, { action: 'add', assetId: files.q1 });
    expect(s.assetId).toBe(files.q1);
    await queue(p1, { action: 'add', assetId: files.mine });
    s = await queue(p2, { action: 'add', videoId: VIDEO[2], title: 'Tavern' });
    const [mine, theirs] = s.queue;
    expect(mine).toMatchObject({ title: 'mine', addedBy: userIds[1] });

    expect(await refused(p2, 'atmosphere.queue', { action: 'remove', itemId: mine.id })).toBe('You can only take out what you added');
    expect(await refused(p2, 'atmosphere.queue', { action: 'move', itemId: theirs.id, toIndex: 0 })).toBe('Only the GM can reorder the queue');
    s = await queue(gm, { action: 'move', itemId: theirs.id, toIndex: 0 });
    expect(s.queue.map((i) => i.id)).toEqual([theirs.id, mine.id]);
    expect(s.nextAssetId).toBeNull();
    s = await queue(p1, { action: 'remove', itemId: mine.id });
    expect(s.queue.map((i) => i.id)).toEqual([theirs.id]);
    s = await act(gm, 'atmosphere.control', { action: 'next' });
    expect(s).toMatchObject({ videoId: VIDEO[2], queue: [] });

    // Switched off again, players are read-only, their own items too.
    await queue(gm, { action: 'players', value: false });
    await queue(gm, { action: 'add', assetId: files.q2 });
    expect(await refused(p1, 'atmosphere.queue', { action: 'remove', itemId: 'anything' })).toBe('The GM has not opened the queue to players');
  });

  it('holds a player to their share of the queue, a short title and a pace', async () => {
    await queue(gm, { action: 'players', value: true });
    await queue(gm, { action: 'add', assetId: files.q1 });
    for (let i = 0; i < MAX_QUEUE_PER_PLAYER; i++) await queue(p2, { action: 'add', videoId: VIDEO[i % 3], title: 'x'.repeat(300) });
    expect((await stored()).queue.filter((i) => i.addedBy === userIds[2]).every((i) => i.title.length === MAX_PLAYER_TITLE)).toBe(true);
    expect(await refused(p2, 'atmosphere.queue', { action: 'add', videoId: VIDEO[0] })).toBe(`You can have at most ${MAX_QUEUE_PER_PLAYER} items in the queue`);
    // The GM's own titles keep the general length.
    await queue(gm, { action: 'add', videoId: VIDEO[0], title: 'y'.repeat(180) });
    expect((await stored()).queue.at(-1)?.title).toHaveLength(180);

    // Six adds a minute: the seventh is refused, even with room in the queue.
    for (let i = 0; i < 6; i++) {
      const s = await queue(p3, { action: 'add', videoId: VIDEO[0] });
      await queue(p3, { action: 'remove', itemId: s.queue.find((x) => x.addedBy === userIds[3])!.id });
    }
    expect(await refused(p3, 'atmosphere.queue', { action: 'add', videoId: VIDEO[0] })).toBe('You are adding too fast. Wait a minute, then try again.');
  });
});
