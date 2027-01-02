// Added for Mistwarden on 2026-12-05.
/**
 * A mood put in force through atmosphere.control: its tint, its weather and
 * its playlist land in one write of the now-playing state, every member is
 * sent them, a player cannot do it, and a switch of the time of day leaves it.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { Prisma } from '@prisma/client';
import * as nowPlaying from '../../services/nowPlaying';
import * as sceneWeather from '../../services/sceneWeather';
import { readWeather } from '../../utils/weather';
import { prisma } from '../../config/database';
import { createWsTestServer, waitForEvent, expectNoEvent, type WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import type { NowPlaying } from '../../services/nowPlaying';

jest.setTimeout(30000);

interface StatePayload { state: NowPlaying; serverNow: number }
interface Stored { atmosphereAudio?: NowPlaying }

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let campaignId: string;
let mapId: string;
let playlistId: string;
const userIds: string[] = [];
const tracks: string[] = [];
const moods: Record<'crypt' | 'tavern' | 'storm', string> = { crypt: '', tavern: '', storm: '' };
let gm: ClientSocket;
let p1: ClientSocket;
let p2: ClientSocket;

const PERIODS = { enabled: true, periods: [{ name: 'night', hue: '#1A1A2E', filter: 'brightness(0.6)', audio: null }] };

/** The music state as the table is sent it: what the server keeps to itself left out. */
const sent = ({ byPlayer: _byPlayer, ...state }: NowPlaying) => state;

const stored = async () => {
  const c = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } });
  return { ...(c.vibeSettings as unknown as Stored), currentVibe: c.currentVibe };
};
/** The weather stored with the scene the table is on. */
const weather = async () => readWeather((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).weather).kind;

/** Every mood put in force, until its weather is written too. */
const activating = jest.spyOn(nowPlaying, 'activateMood');
/** Waits until something has been called so often. */
async function called(spy: { mock: { calls: unknown[] } }, times: number): Promise<void> {
  for (const until = Date.now() + 5000; spy.mock.calls.length < times; await new Promise((r) => setImmediate(r))) {
    if (Date.now() > until) throw new Error(`called ${spy.mock.calls.length} times, not ${times}`);
  }
}
/** So many moods were asked for since the test began, and each is done: its state, its weather and its word to the DM. */
async function settled(times: number): Promise<void> {
  await called(activating, times);
  await Promise.all(activating.mock.results.map((r) => r.value as Promise<unknown>));
}

/** The GM puts a mood in force; resolves with the state the GM was sent. */
async function activate(moodId: string | null): Promise<{ state: NowPlaying }> {
  const heard = Promise.all([
    waitForEvent<StatePayload>(p1, 'atmosphere.state'),
    waitForEvent<StatePayload>(p2, 'atmosphere.state'),
    waitForEvent<StatePayload>(gm, 'atmosphere.state'),
  ]);
  gm.emit('atmosphere.control', { action: 'mood', moodId });
  const { state } = (await heard)[2];
  // The scene's weather is written right after the music.
  await settled(0);
  return { state };
}

beforeAll(async () => {
  for (const name of ['gm', 'p1', 'p2']) {
    userIds.push((await prisma.user.create({
      data: { email: `mood-${name}-${runId}@test.mistwarden.local`, passwordHash: 'unused', displayName: `Mood ${name}` },
    })).id);
  }
  campaignId = (await prisma.campaign.create({
    data: { name: `Moods ${runId}`, ownerId: userIds[0], vibeSettings: PERIODS },
  })).id;
  await prisma.campaignMembership.createMany({
    data: userIds.map((userId, i) => ({ userId, campaignId, role: i === 0 ? 'GM' : 'PLAYER', characterIds: [] })),
  });
  for (const name of ['a', 'b']) {
    tracks.push((await prisma.asset.create({
      data: {
        type: 'AUDIO', scope: 'CAMPAIGN', campaignId, uploadedById: userIds[0], filename: `${name}.ogg`,
        originalName: `${name}.ogg`, mimeType: 'audio/ogg', fileSize: 1, filePath: `/nonexistent/${name}.ogg`, name,
      },
    })).id);
  }
  mapId = (await prisma.map.create({ data: { campaignId, name: 'Crypt', imageUrl: '', baseLayerUrl: '', width: 10, height: 10, gridSize: 50, tokens: [], annotations: [] } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  playlistId = (await prisma.atmospherePlaylist.create({
    data: { campaignId, name: 'Crypt', tracks: { create: tracks.map((assetId, position) => ({ assetId, position })) } },
  })).id;
  moods.crypt = (await prisma.atmosphereMood.create({ data: { campaignId, name: 'Crypt', hue: '#3b2a5e', effect: 'mist', playlistId } })).id;
  moods.tavern = (await prisma.atmosphereMood.create({ data: { campaignId, name: 'Tavern', hue: '#7a4a1e', effect: null } })).id;
  moods.storm = (await prisma.atmosphereMood.create({ data: { campaignId, name: 'Storm', hue: '#2b3550', effect: 'rain' } })).id;

  server = await createWsTestServer();
  const cookies = await Promise.all(userIds.map((id) => server.loginAs(id)));
  gm = await server.connectAndAuth(cookies[0], campaignId);
  p1 = await server.connectAndAuth(cookies[1], campaignId);
  p2 = await server.connectAndAuth(cookies[2], campaignId);
  p1.emit('weather:request', { mapId });
  await waitForEvent(p1, 'weather:state');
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
  activating.mockClear();
  await prisma.campaign.update({ where: { id: campaignId }, data: { vibeSettings: PERIODS, currentVibe: 'night' } });
  await prisma.map.update({ where: { id: mapId }, data: { weather: Prisma.DbNull } });
});

describe('putting a mood in force', () => {
  it('stores its tint and its playlist in one version and its weather on the scene, and every member is sent them', async () => {
    const sky = waitForEvent<{ mapId: string; weather: unknown }>(p1, 'weather:state');
    const { state } = await activate(moods.crypt);
    expect(state).toMatchObject({ version: 1, mood: { id: moods.crypt, hue: '#3b2a5e' }, source: 'playlist', playlistId, assetId: tracks[0] });
    expect(await sky).toMatchObject({ mapId, weather: { kind: 'mist', wind: 0.5, direction: 180, density: 0.5 } });
    const after = await stored();
    expect(sent(after.atmosphereAudio!)).toEqual(state);
    expect(await weather()).toBe('mist');
    // The vibe period stays as it was; the mood's tint is drawn over it.
    expect(after.currentVibe).toBe('night');
  });

  it('keeps the music as it is for a mood without a playlist, and clears the weather for one without weather', async () => {
    const first = await activate(moods.crypt);
    const { state } = await activate(moods.tavern);
    expect(state).toMatchObject({ mood: { id: moods.tavern, hue: '#7a4a1e' }, assetId: tracks[0], startedAt: first.state.startedAt, version: first.state.version + 1 });
    expect(await weather()).toBe('none');
  });

  it('goes on with its playlist where it is when the playlist is already playing', async () => {
    const first = await activate(moods.crypt);
    const next = waitForEvent<StatePayload>(p1, 'atmosphere.state');
    gm.emit('atmosphere.control', { action: 'next' });
    const onB = (await next).state;
    expect(onB.assetId).toBe(tracks[1]);
    const again = await activate(moods.crypt);
    expect(again.state).toMatchObject({ assetId: tracks[1], startedAt: onB.startedAt, version: first.state.version + 2 });
  });

  it('leaves tint and weather of one mood together when two are put in force at once', async () => {
    gm.emit('atmosphere.control', { action: 'mood', moodId: moods.crypt });
    gm.emit('atmosphere.control', { action: 'mood', moodId: moods.storm });
    await settled(2);
    const after = await stored();
    expect(after.atmosphereAudio?.version).toBe(2);
    const effectOf: Record<string, string | null> = { [moods.crypt]: 'mist', [moods.storm]: 'rain' };
    expect(await weather()).toBe(effectOf[after.atmosphereAudio!.mood!.id]);
  });

  it('leaves the weather to the newer mood when the older one\'s comes late', async () => {
    const real = sceneWeather.setSceneWeather;
    let release = () => {};
    const held = new Promise<void>((resolve) => { release = resolve; });
    const spy = jest.spyOn(sceneWeather, 'setSceneWeather').mockImplementationOnce((...args) => held.then(() => real(...args)));
    gm.emit('atmosphere.control', { action: 'mood', moodId: moods.crypt });
    await called(spy, 1);
    gm.emit('atmosphere.control', { action: 'mood', moodId: moods.storm });
    await called(activating, 2);
    await activating.mock.results[1].value;
    release();
    await settled(2);
    spy.mockRestore();
    expect((await stored()).atmosphereAudio?.mood?.id).toBe(moods.storm);
    expect(await weather()).toBe('rain');
  });

  it.each([
    ['fails', () => jest.spyOn(sceneWeather, 'setSceneWeather').mockRejectedValueOnce(new Error('gone')), /weather could not be set/],
    ['has no scene', () => jest.spyOn(sceneWeather, 'setSceneWeather').mockResolvedValueOnce(false), /show a scene to the table first/],
  ])('tells the DM when its weather %s, and stands', async (_how, fail, said) => {
    const spy = fail();
    const told = waitForEvent<{ message: string }>(gm, 'error');
    const { state } = await activate(moods.storm);
    expect((await told).message).toMatch(said);
    expect(state.mood?.id).toBe(moods.storm);
    spy.mockRestore();
  });

  it('ends the tint alone when the DM sends no mood', async () => {
    await activate(moods.crypt);
    const { state } = await activate(null);
    expect(state.mood).toBeNull();
    expect(state.assetId).toBe(tracks[0]);
    expect(await weather()).toBe('mist');
  });

  it('stays through a switch of the time of day, music and all, even to a period with an old track', async () => {
    const day = { name: 'day', hue: '#FFFACD', filter: 'none', audio: tracks[1] };
    await prisma.campaign.update({ where: { id: campaignId }, data: { vibeSettings: { ...PERIODS, periods: [...PERIODS.periods, day] } } });
    await activate(moods.crypt);
    const { state } = await activate(moods.storm);
    expect(state).toMatchObject({ mood: { id: moods.storm }, source: 'playlist', assetId: tracks[0] });
    const switched = waitForEvent(p1, 'vibe.updated');
    const unchanged = expectNoEvent(p1, 'atmosphere.state', 600);
    gm.emit('vibe.update', { period: 'day' });
    await switched;
    await unchanged;
    const after = await stored();
    expect(sent(after.atmosphereAudio!)).toEqual(state);
    expect(after.currentVibe).toBe('day');
  });

  it('refuses a player, and a mood of another campaign, and nothing is stored', async () => {
    const elsewhere = await prisma.campaign.create({ data: { name: `Other ${runId}`, ownerId: userIds[0], vibeSettings: {} } });
    const foreign = (await prisma.atmosphereMood.create({ data: { campaignId: elsewhere.id, name: 'Theirs', hue: '#000000' } })).id;
    try {
      const refused = waitForEvent<{ message: string }>(p1, 'error');
      const quiet = expectNoEvent(p2, 'atmosphere.state');
      p1.emit('atmosphere.control', { action: 'mood', moodId: moods.crypt });
      expect((await refused).message).toBe('Only the DM can control ambient audio');
      await quiet;

      const notFound = waitForEvent<{ message: string }>(gm, 'error');
      gm.emit('atmosphere.control', { action: 'mood', moodId: foreign });
      expect((await notFound).message).toBe('Mood not found');
      expect(await stored()).toEqual({ ...PERIODS, currentVibe: 'night' });
    } finally {
      await prisma.campaign.delete({ where: { id: elsewhere.id } });
    }
  });

  it('gives a DM a mood naming someone else\'s own playlist without its music, and tells them why', async () => {
    // A player's own playlist, as a mood keeps naming it after the GM role moved on.
    const theirs = await prisma.atmospherePlaylist.create({ data: { ownerUserId: userIds[1], name: 'Theirs' } });
    const mood = await prisma.atmosphereMood.create({ data: { campaignId, name: 'Borrowed', hue: '#445566', effect: 'snow', playlistId: theirs.id } });
    try {
      const told = waitForEvent<{ message: string }>(gm, 'error');
      const { state } = await activate(mood.id);
      expect(state).toMatchObject({ mood: { id: mood.id, hue: '#445566' }, assetId: null });
      expect((await told).message).toBe('Borrowed is in force without its music: its playlist is another DM\'s own.');
      expect(await weather()).toBe('snow');
    } finally {
      await prisma.atmosphereMood.delete({ where: { id: mood.id } });
      await prisma.atmospherePlaylist.delete({ where: { id: theirs.id } });
    }
  });
});
