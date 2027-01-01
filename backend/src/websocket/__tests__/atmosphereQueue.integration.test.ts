// Added for Mistwarden on 2026-12-05.
/**
 * The play queue: who may add, take out and reorder; an add never cutting
 * what plays; the queue playing before the playlist, which then goes on at
 * its next track; a one-shot handing back at the playlist's track and
 * place; members able to read the playing item's file and the next one's,
 * and nothing further down; the players' limits; YouTube off; adds and track
 * ends that come at once.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, expectNoEvent, waitForEvent, type WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { canReadAsset } from '../../services/permissions';
import { mayAddTrack, MAX_PLAYER_TITLE, MAX_QUEUE_PER_PLAYER, readNowPlaying, type NowPlaying } from '../../services/nowPlaying';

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

/** The next `n` states `client` is sent. */
const states = (client: ClientSocket, n: number) => new Promise<Sent['state'][]>((resolve) => {
  const got: Sent['state'][] = [];
  const on = (p: Sent) => {
    got.push(p.state);
    if (got.length === n) { client.off('atmosphere.state', on); resolve(got); }
  };
  client.on('atmosphere.state', on);
});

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
    expect(await refused(p1, 'atmosphere.queue', { action: 'add', assetId: files.mine })).toBe('The DM has not opened the queue to players');
    expect(await refused(p1, 'atmosphere.queue', { action: 'players', value: true })).toBe('Only the DM can open the queue to players');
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

/** The DM shows players the titles, for a test that reads them as a player. */
const showTitles = () => queue(gm, { action: 'titles', value: true });

describe('the queue before the playlist', () => {
  it('waits for the playlist track to end, plays in order, opens only the playing and the next file, then goes on at the next track', async () => {
    await showTitles();
    await act(gm, 'atmosphere.control', { action: 'play', playlistId });
    const second = await act(gm, 'atmosphere.control', { action: 'next' });
    expect(second.assetId).toBe(files.b);
    await playedFor(60);

    // An add while the playlist plays cuts nothing: the track plays on, the queue's head is loaded next.
    let s = await queue(gm, { action: 'add', assetId: files.q1, at: 'end' });
    expect(s).toMatchObject({ source: 'playlist', assetId: files.b, startedAt: (await stored()).startedAt, queue: [{ title: 'q1' }], nextAssetId: files.q1, resume: null });
    expect((Date.now() - s.startedAt) / 1000).toBeGreaterThanOrEqual(59);
    await queue(gm, { action: 'add', videoId: VIDEO[0], title: 'Storm', at: 'end' });
    await queue(gm, { action: 'add', assetId: files.q3, at: 'end' });
    s = await queue(gm, { action: 'add', assetId: files.q2, at: 'next' });
    expect(s.queue.map((i) => i.title)).toEqual(['q2', 'q1', 'Storm', 'q3']);
    expect(s).toMatchObject({ assetId: files.b, nextAssetId: files.q2 });
    // Members are sent no file ids for the queue.
    expect(JSON.stringify(s.queue)).not.toContain(files.q2);

    // The playing track and the next are readable by a player; nothing further down, nor the playlist's own next track.
    expect(await mayRead(userIds[2], files.b)).toBe(true);
    expect(await mayRead(userIds[2], files.q2)).toBe(true);
    expect(await mayRead(userIds[2], files.q1)).toBe(false);
    expect(await mayRead(userIds[2], files.q3)).toBe(false);
    expect(await mayRead(userIds[2], files.c)).toBe(false);

    s = await ended(s);
    expect(s).toMatchObject({ assetId: files.q2, fromQueue: true, nextAssetId: files.q1, resume: { playlistId, playlistName: 'Crypt' } });
    s = await ended(s);
    expect(s).toMatchObject({ assetId: files.q1, nextAssetId: null });
    s = await ended(s);
    expect(s).toMatchObject({ source: 'youtube', videoId: VIDEO[0], nextAssetId: files.q3 });
    s = await ended(s);
    expect(s).toMatchObject({ assetId: files.q3, queue: [], nextAssetId: null });
    s = await ended(s);
    // Back at the track after the one the queue followed, from its start.
    expect(s).toMatchObject({ source: 'playlist', assetId: files.c, trackIndex: 2, fromQueue: false, resume: null });
    expect((Date.now() - s.startedAt) / 1000).toBeLessThan(5);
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

describe('YouTube switched off', () => {
  it('refuses a video in the queue, the DM\'s and a player\'s, and skips one already in it', async () => {
    await queue(gm, { action: 'players', value: true });
    await queue(gm, { action: 'add', assetId: files.q1 });
    await queue(gm, { action: 'add', videoId: VIDEO[0], title: 'Storm' });
    let s = await queue(gm, { action: 'add', assetId: files.q2 });
    process.env.YOUTUBE_ENABLED = 'false';
    try {
      expect(await refused(gm, 'atmosphere.queue', { action: 'add', videoId: VIDEO[1] })).toBe('YouTube is switched off on this server');
      expect(await refused(p1, 'atmosphere.queue', { action: 'add', videoId: VIDEO[1] })).toBe('YouTube is switched off on this server');
      expect((await stored()).queue.map((i) => i.title)).toEqual(['Storm', 'q2']);
      s = await ended(s);
      expect(s).toMatchObject({ assetId: files.q2, queue: [] });
    } finally {
      process.env.YOUTUBE_ENABLED = 'true';
    }
  });
});

describe('at the same time', () => {
  it('lands two adds sent at once, by the DM and a player', async () => {
    await queue(gm, { action: 'players', value: true });
    await act(gm, 'atmosphere.control', { action: 'play', playlistId });
    const both = states(p2, 2);
    gm.emit('atmosphere.queue', { action: 'add', assetId: files.q1 });
    p1.emit('atmosphere.queue', { action: 'add', assetId: files.mine });
    await both;
    expect((await stored()).queue.map((i) => i.title).sort()).toEqual(['mine', 'q1']);
  });

  it('starts one of two adds sent at once over silence, and queues the other', async () => {
    const both = states(p2, 2);
    gm.emit('atmosphere.queue', { action: 'add', assetId: files.q1 });
    gm.emit('atmosphere.queue', { action: 'add', assetId: files.q2 });
    await both;
    const s = await stored();
    expect([s.assetId, ...s.queue.map((i) => i.assetId)].sort()).toEqual([files.q1, files.q2].sort());
    expect(s.queue).toHaveLength(1);
  });

  it('takes out every item of five taken out at once', async () => {
    await queue(gm, { action: 'add', assetId: files.q1 });
    for (const key of ['q1', 'q2', 'q3', 'q2', 'q1'] as const) await queue(gm, { action: 'add', assetId: files[key] });
    const items = (await stored()).queue;
    expect(items).toHaveLength(5);
    const all = states(p2, 5);
    for (const item of items) gm.emit('atmosphere.queue', { action: 'remove', itemId: item.id });
    await all;
    expect((await stored()).queue).toEqual([]);
  });

  it('moves on once for the same end reported by two pages', async () => {
    await queue(gm, { action: 'add', assetId: files.q1 });
    await queue(gm, { action: 'add', assetId: files.q2 });
    const s = await queue(gm, { action: 'add', assetId: files.q3 });
    const report = { version: s.version, assetId: s.assetId, videoId: s.videoId };
    const moved = waitForEvent<Sent>(p2, 'atmosphere.state');
    p2.emit('atmosphere.track.ended', report);
    p3.emit('atmosphere.track.ended', report);
    expect((await moved).state).toMatchObject({ assetId: files.q2 });
    await expectNoEvent(p2, 'atmosphere.state', 500);
    expect(await stored()).toMatchObject({ assetId: files.q2, queue: [{ title: 'q3' }] });
  });

  it('reads state stored before playSince as starting at its own version, so only that version\'s end counts', () => {
    expect(readNowPlaying({ version: 7, assetId: 'x', source: 'track' }).playSince).toBe(7);
    expect(readNowPlaying({ version: 7, assetId: 'x', source: 'track', playSince: 4 }).playSince).toBe(4);
  });

  it('counts an end reported at a version from before an add, and not one from an earlier play of the same file', async () => {
    await showTitles();
    let s = await queue(gm, { action: 'add', assetId: files.q1 });
    const first = { version: s.version, assetId: s.assetId, videoId: s.videoId };
    // The same file twice in a row, then an add stored before the page's report comes in.
    await queue(gm, { action: 'add', assetId: files.q1 });
    await queue(gm, { action: 'add', assetId: files.q2 });
    // Sent from sockets with track-end budget left (10 every ten seconds each).
    s = await act(gm, 'atmosphere.track.ended', first);
    expect(s).toMatchObject({ assetId: files.q1, queue: [{ title: 'q2' }] });
    // A late report of the first play changes nothing: the second plays on.
    p3.emit('atmosphere.track.ended', first);
    await expectNoEvent(p2, 'atmosphere.state', 500);
    expect(await stored()).toMatchObject({ assetId: files.q1, queue: [{ title: 'q2' }] });
  });
});

describe('working the queue', () => {
  it('lets a player take out only their own, the DM reorder and take out, and next skip to the next item', async () => {
    await queue(gm, { action: 'players', value: true });
    let s = await queue(gm, { action: 'add', assetId: files.q1 });
    expect(s.assetId).toBe(files.q1);
    await queue(p1, { action: 'add', assetId: files.mine });
    s = await queue(p2, { action: 'add', videoId: VIDEO[2], title: 'Tavern' });
    const [mine, theirs] = s.queue;
    expect(mine).toMatchObject({ title: 'mine', addedBy: userIds[1] });

    expect(await refused(p2, 'atmosphere.queue', { action: 'remove', itemId: mine.id })).toBe('You can only take out what you added');
    expect(await refused(p2, 'atmosphere.queue', { action: 'move', itemId: theirs.id, toIndex: 0 })).toBe('Only the DM can reorder the queue');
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
    expect(await refused(p1, 'atmosphere.queue', { action: 'remove', itemId: 'anything' })).toBe('The DM has not opened the queue to players');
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

describe('the titles players see', () => {
  /** Send `event` from `from`; resolves with what the GM and a player were sent. */
  async function both(from: ClientSocket, event: string, payload: unknown) {
    const sent = Promise.all([gm, p1, p2, p3].map((c) => waitForEvent<Sent>(c, 'atmosphere.state')));
    from.emit(event, payload);
    const all = await sent;
    return { dm: all[0].state, player: all[2].state };
  }

  it('is the DM\'s switch alone', async () => {
    expect(await refused(p1, 'atmosphere.queue', { action: 'titles', value: true })).toBe('Only the DM can show players the titles');
    expect(await refused(gm, 'atmosphere.queue', { action: 'titles', value: 'yes' })).toBe('value must be true or false');
  });

  it('turned on and off while music plays, changes the titles for players at once and nothing of what plays', async () => {
    const before = await both(gm, 'atmosphere.control', { action: 'play', playlistId });
    await both(gm, 'atmosphere.queue', { action: 'add', videoId: VIDEO[0], title: 'Storm' });
    expect(before.dm).toMatchObject({ title: 'a', playlistName: 'Crypt' });
    expect(before.player).toMatchObject({ title: null, playlistName: null, playersSeeTitles: false });

    const plays = ({ assetId, videoId, startedAt, pausedAt, playSince, volume, trackId }: NowPlaying) => ({ assetId, videoId, startedAt, pausedAt, playSince, volume, trackId });
    const on = await both(gm, 'atmosphere.queue', { action: 'titles', value: true });
    expect(on.player).toEqual(on.dm);
    expect(on.player).toMatchObject({ title: 'a', playlistName: 'Crypt', playersSeeTitles: true, queue: [{ title: 'Storm', videoId: VIDEO[0] }] });
    expect(plays(on.player)).toEqual(plays(before.player));

    const off = await both(gm, 'atmosphere.queue', { action: 'titles', value: false });
    expect(off.player).toMatchObject({ title: null, playlistName: null, queue: [{ title: null, videoId: null, addedBy: userIds[0] }] });
    expect(off.dm).toMatchObject({ title: 'a', playlistName: 'Crypt', queue: [{ title: 'Storm', videoId: VIDEO[0] }] });
    expect(plays(off.player)).toEqual(plays(before.player));
  });

  it('keeps the switch through a playlist start and a stop', async () => {
    await showTitles();
    await act(gm, 'atmosphere.control', { action: 'play', playlistId });
    await act(gm, 'atmosphere.audio.set', { assetId: null });
    expect((await stored()).playersSeeTitles).toBe(true);
  });

  it('leaves a track a player added readable to everybody, queued, playing and paused by the DM, and hides the DM\'s after it', async () => {
    await queue(gm, { action: 'players', value: true });
    await queue(gm, { action: 'add', assetId: files.q1 });
    // p1 adds and p2 reads; p2 and p3 have spent their adds of this minute in the tests above.
    const added = await both(p1, 'atmosphere.queue', { action: 'add', assetId: files.mine });
    expect(added.player).toMatchObject({ title: null, queue: [{ title: 'mine', addedBy: userIds[1] }] });
    await queue(gm, { action: 'add', assetId: files.q2 });

    expect((await both(gm, 'atmosphere.control', { action: 'next' })).player).toMatchObject({ assetId: files.mine, title: 'mine', queue: [{ title: null }] });
    // A control of the DM's makes them the state's setBy; the track stays the player's.
    expect((await both(gm, 'atmosphere.control', { action: 'pause' })).player).toMatchObject({ title: 'mine', setBy: userIds[0] });
    expect((await both(gm, 'atmosphere.control', { action: 'next' })).player).toMatchObject({ assetId: files.q2, title: null });
  });
});

describe('a track of the DM\'s whose title is kept from players', () => {
  const add = (from: ClientSocket, assetId: string) => refused(from, 'atmosphere.queue', { action: 'add', assetId });

  it('is not a player\'s to add, playing or next, so no name of it is stored or sent as theirs', async () => {
    await queue(gm, { action: 'players', value: true });
    await queue(gm, { action: 'add', assetId: files.q1 });
    await queue(gm, { action: 'add', assetId: files.q2 });
    // Both files are open to p1 now, for the sound.
    expect([await mayRead(userIds[1], files.q1), await mayRead(userIds[1], files.q2)]).toEqual([true, true]);
    const before = await stored();
    for (const assetId of [files.q1, files.q2]) expect(await add(p1, assetId)).toBe('Audio asset not found');
    expect(await stored()).toEqual(before);
  });

  it('is not theirs to play, queue or put in a playlist in a campaign of their own either; the server library is', async () => {
    const shared = (await prisma.asset.create({
      data: { type: 'AUDIO', scope: 'GLOBAL', filename: 's.ogg', originalName: 's.ogg', mimeType: 'audio/ogg', fileSize: 1, filePath: '/nonexistent/s.ogg', name: `shared ${runId}` },
    })).id;
    const own = (await prisma.campaign.create({ data: { name: `Own ${runId}`, ownerId: userIds[1], vibeSettings: {} } })).id;
    await prisma.campaignMembership.create({ data: { userId: userIds[1], campaignId: own, role: 'GM', characterIds: [] } });
    const dm = await server.connectAndAuth(await server.loginAs(userIds[1]), own);
    try {
      await queue(gm, { action: 'add', assetId: files.q1 });
      await queue(gm, { action: 'add', assetId: shared });
      expect(await add(dm, files.q1)).toBe('Audio asset not found');
      expect(await refused(dm, 'atmosphere.audio.set', { assetId: files.q1 })).toBe('Audio asset not found');
      expect(await mayAddTrack(own, await prisma.asset.findUnique({ where: { id: files.q1 } }), userIds[1], true)).toBe(false);
      const plays = waitForEvent<Sent>(dm, 'atmosphere.state');
      dm.emit('atmosphere.queue', { action: 'add', assetId: shared });
      expect((await plays).state.title).toBe(`shared ${runId}`);
    } finally {
      dm.disconnect();
      await prisma.campaign.delete({ where: { id: own } });
      await prisma.asset.delete({ where: { id: shared } });
    }
  });
});

describe('stop and clear', () => {
  it('stops the table and empties the queue for every member, kept for a page that loads later', async () => {
    await act(gm, 'atmosphere.control', { action: 'play', playlistId });
    await queue(gm, { action: 'add', assetId: files.q1, at: 'end' });
    await queue(gm, { action: 'add', assetId: files.q2, at: 'end' });

    const sent = Promise.all([gm, p1, p2, p3].map((c) => waitForEvent<Sent>(c, 'atmosphere.state')));
    gm.emit('atmosphere.control', { action: 'stop' });
    for (const { state } of await sent) {
      expect(state).toMatchObject({ assetId: null, videoId: null, title: null, source: null, playlistId: null, queue: [], resume: null, nextAssetId: null });
    }
    expect(await stored()).toMatchObject({ assetId: null, queue: [], nextAssetId: null });

    // A page that loads now (a reload, a late joiner) is sent nothing playing.
    const late = await server.connectAndAuth(await server.loginAs(userIds[2]), campaignId);
    try {
      const answer = waitForEvent<Sent>(late, 'atmosphere.state');
      late.emit('atmosphere.state.request');
      expect((await answer).state).toMatchObject({ assetId: null, queue: [] });
    } finally {
      late.disconnect();
    }
  });

  it('is refused to a player, and nothing changes', async () => {
    const playing = await act(gm, 'atmosphere.control', { action: 'play', playlistId });
    const quiet = expectNoEvent(p2, 'atmosphere.state');
    expect(await refused(p1, 'atmosphere.control', { action: 'stop' })).toBe('Only the DM can control ambient audio');
    await quiet;
    expect((await stored()).assetId).toBe(playing.assetId);
  });

  it('sends nothing when nothing plays and nothing waits', async () => {
    const quiet = expectNoEvent(p1, 'atmosphere.state', 400);
    gm.emit('atmosphere.control', { action: 'stop' });
    await quiet;
    expect((await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } })).vibeSettings).toEqual({});
  });
});
