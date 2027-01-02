// Added for Mistwarden on 2027-01-01.
/**
 * The weather of a scene (Map.weather) and its sheltered areas over the real routes and sockets: what the DM may store, that copies
 * and archives carry it, and how a player's part of the sheltered areas follows what they see, have seen and the fog. That a player
 * is sent nothing of the rest is roleLeakSweep's.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';

const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-scene-weather-'));
process.env.UPLOAD_DIR = path.join(SCRATCH, 'uploads');

import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { cleanupUsers, createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { importCampaign } from '../../services/campaignImporter';
import { prepareCampaignExport } from '../../services/campaignExporter';
import * as fogCover from '../../services/fogCover';
import { changes, setSceneWeather, weatherChanged } from '../../services/sceneWeather';
import { backgroundWork } from '../../utils/backgroundWork';
import { SEND_TURN } from '../../utils/mapTokens';
import { toJson } from '../../utils/prisma-json';
import { stateRequestLimiter } from '../shared';

jest.setTimeout(60000);

const app = createTestApp();
const run = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string, playerId: string, campaignId: string, mapId: string, otherMapId: string;
let gm: ReturnType<typeof request.agent>, player: ReturnType<typeof request.agent>;
let gmSocket: ClientSocket, playerSocket: ClientSocket;

interface State { mapId: string; weather: unknown; sheltered: unknown[] }
let sent: State[] = [];
const SKY = { kind: 'snow', wind: 1, direction: 45, density: 0.25 };
/** Two boxes on either side of a wall at x 250: the player stands at the left. */
const LEFT = { id: 'left', x: 100, y: 100, width: 50, height: 50 };
const RIGHT = { id: 'right', x: 350, y: 100, width: 50, height: 50 };
const ground = ({ id: _id, ...box }: typeof LEFT) => box;
const WALL = { id: 'w', x1: 250, y1: 0, x2: 250, y2: 500, type: 'wall' };
const hero = (x: number) => ({ id: 'hero', name: 'Brann', imageUrl: '', size: { width: 1, height: 1 }, layer: 'token', rotation: 0, conditions: [], metadata: {}, visible: true, controlledBy: playerId, characterId: null, type: 'player', position: { x, y: 5 } });

const url = (rest = '', id = mapId) => `/api/campaigns/${campaignId}/maps/${id}${rest}`;
const set = (body: object, id = mapId) => gm.put(url('', id)).send(body);
const stored = (id = mapId) => prisma.map.findUniqueOrThrow({ where: { id }, select: { weather: true, shelteredAreas: true } });
const ask = async (socket: ClientSocket, id = mapId): Promise<State> => {
  // Asked faster here than a page may.
  stateRequestLimiter.clear();
  const answer = new Promise<State>((resolve) => socket.once('weather:state', resolve));
  socket.emit('weather:request', { mapId: id });
  return answer;
};
const moment = () => new Promise((r) => setTimeout(r, 500));
/** What a change set going has been sent. */
const settled = async () => { await moment(); await backgroundWork.finished(); };

beforeAll(async () => {
  gmId = (await createTestUser({ email: `weather-gm-${run}@test.mistwarden.local`, displayName: 'Weather GM' })).id;
  playerId = (await createTestUser({ email: `weather-p-${run}@test.mistwarden.local`, displayName: 'Weather Player' })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Weather ${run}`, ownerId: gmId, vibeSettings: {}, status: 'ACTIVE', gameSystem: 'FIFTH_EDITION' } })).id;
  await prisma.campaignMembership.createMany({ data: [{ userId: gmId, campaignId, role: 'GM', characterIds: [] }, { userId: playerId, campaignId, role: 'PLAYER', characterIds: [] }] });
  const map = { campaignId, imageUrl: '', baseLayerUrl: '', width: 10, height: 10, gridSize: 50, annotations: [], tokens: [] };
  mapId = (await prisma.map.create({ data: { ...map, name: 'Yard' } })).id;
  otherMapId = (await prisma.map.create({ data: { ...map, name: 'Prepared' } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  const signIn = async (id: string) => {
    const agent = request.agent(app);
    const { email } = await prisma.user.findUniqueOrThrow({ where: { id } });
    expect((await agent.post('/api/auth/login').send({ email, password: TEST_PASSWORD })).status).toBe(200);
    return agent;
  };
  [gm, player] = [await signIn(gmId), await signIn(playerId)];
  gmSocket = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  playerSocket = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
  playerSocket.on('weather:state', (state: State) => { sent.push(state); });
});

beforeEach(async () => {
  await prisma.mapExploration.deleteMany({ where: { mapId } });
  await prisma.map.update({ where: { id: mapId }, data: {
    weather: Prisma.DbNull, shelteredAreas: [], tokens: toJson([hero(1)]), wallSegments: toJson([WALL]), lightingEnabled: false, globalIllumination: true, fogEnabled: false, fogData: Prisma.DbNull, explorationEnabled: false,
    gridSize: 50, gridOffsetX: 0, gridOffsetY: 0,
  } });
  await settled();
  sent = [];
});

afterAll(async () => {
  for (const s of [gmSocket, playerSocket]) s?.disconnect();
  await server?.close();
  await prisma.campaign.deleteMany({ where: { ownerId: gmId } });
  await cleanupUsers([gmId, playerId]);
  await prisma.$disconnect();
  fs.rmSync(SCRATCH, { recursive: true, force: true });
});

describe('what may be stored', () => {
  it('keeps weather and boxes as numbers, and null clears the weather', async () => {
    expect((await set({ weather: SKY, shelteredAreas: [LEFT] })).status).toBe(200);
    expect(await stored()).toEqual({ weather: SKY, shelteredAreas: [LEFT] });
    expect((await set({ weather: null })).status).toBe(200);
    expect(await stored()).toEqual({ weather: null, shelteredAreas: [LEFT] });
  });

  it('takes the fields a change names and keeps the others', async () => {
    await set({ weather: SKY });
    await Promise.all([set({ weather: { kind: 'ash' } }), set({ weather: { density: 1 } })]);
    expect((await stored()).weather).toEqual({ ...SKY, kind: 'ash', density: 1 });
  });

  it('is refused as a conflict where the scene went away meanwhile', async () => {
    const there = jest.spyOn(prisma.campaign, 'findUnique').mockResolvedValueOnce({ currentMapId: randomUUID() } as never);
    expect(await setSceneWeather(server.io, campaignId, 'rain')).toBe(false);
    there.mockRestore();
  });

  it.each([
    { weather: { ...SKY, kind: 'lava' } }, { weather: { ...SKY, wind: 2 } }, { weather: { ...SKY, direction: 360 } }, { weather: 'rain' },
    { shelteredAreas: [LEFT, LEFT] }, { shelteredAreas: [{ ...LEFT, width: 0 }] }, { shelteredAreas: null },
  ])('refuses %j', async (body) => {
    expect((await set(body)).status).toBe(400);
    expect(await stored()).toEqual({ weather: null, shelteredAreas: [] });
  });

  it('keeps what two DMs changed of the sheltered areas at once, each by the list they had', async () => {
    const [A, B, C] = ['a', 'b', 'c'].map((id, n) => ({ ...LEFT, id, y: 50 * (n + 3) }));
    const areas = async () => ((await stored()).shelteredAreas as Array<{ id: string }>).map((a) => a.id);
    const change = (from: object[], to: object[]) => set({ shelteredAreasFrom: from, shelteredAreas: to });
    await set({ shelteredAreas: [LEFT, RIGHT] });
    // Both pages hold [left, right]: each adds one, one removes the left, the other the right.
    const saved = await Promise.all([change([LEFT, RIGHT], [RIGHT, A]), change([LEFT, RIGHT], [LEFT, B])]);
    expect(saved.map((r) => r.status)).toEqual([200, 200]);
    expect((await areas()).sort()).toEqual(['a', 'b']);
    // An area the other removed does not come back; one that was moved is moved.
    expect((await change([LEFT, A, B], [LEFT, { ...A, x: 0 }, B, C])).body.map.shelteredAreas.map((a: { id: string; x: number }) => [a.id, a.x]).sort()).toEqual([['a', 0], ['b', 100], ['c', 100]]);
    // Clear all takes away what it was pressed on.
    await change([A, B], []);
    expect(await areas()).toEqual(['c']);
    // Without the list it was made from, it is the whole list as before.
    await set({ shelteredAreas: [LEFT] });
    expect(await areas()).toEqual(['left']);
  });

  it('refuses a change that with another\'s makes too many areas, and a list to change from without one', async () => {
    const many = (word: string, count: number) => Array.from({ length: count }, (_, i) => ({ ...LEFT, id: `${word}${i}` }));
    await set({ shelteredAreas: many('a', 60) });
    expect((await set({ shelteredAreasFrom: [], shelteredAreas: many('b', 60) })).status).toBe(409);
    expect((await set({ shelteredAreasFrom: [LEFT] })).status).toBe(400);
    expect((await set({ shelteredAreasFrom: 'x', shelteredAreas: [] })).status).toBe(400);
    expect((await stored()).shelteredAreas).toHaveLength(60);
  });

  it('is the DM\'s: a player\'s edit is refused and reads no box', async () => {
    await set({ weather: SKY, shelteredAreas: [LEFT] });
    expect((await player.put(url()).send({ weather: null, shelteredAreas: [] })).status).toBe(403);
    expect((await stored()).weather).toEqual(SKY);
    expect((await player.get(url()).expect(200)).body.map).toMatchObject({ weather: SKY, shelteredAreas: [] });
  });
});

describe('what a player is sent', () => {
  it('is every sheltered ground on a map without light and fog, without ids', async () => {
    await ask(playerSocket);
    sent = [];
    await set({ weather: SKY, shelteredAreas: [LEFT, RIGHT] });
    await settled();
    expect(sent).toEqual([{ mapId, weather: SKY, sheltered: [ground(LEFT), ground(RIGHT)] }]);
    expect((await ask(gmSocket)).sheltered).toEqual([LEFT, RIGHT]);
  });

  it('is none of it while there is no weather, and only what is in sight where there is light', async () => {
    await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: true } });
    await set({ shelteredAreas: [LEFT, RIGHT] });
    expect((await ask(playerSocket)).sheltered).toEqual([]);
    await set({ weather: SKY });
    expect((await ask(playerSocket)).sheltered).toEqual([ground(LEFT)]);
  });

  it('follows their own move, and remembers ground they left only where the map does', async () => {
    await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: true, weather: toJson(SKY), shelteredAreas: toJson([LEFT, RIGHT]) } });
    expect((await ask(playerSocket)).sheltered).toEqual([ground(LEFT)]);
    sent = [];
    gmSocket.emit('token.move.end', { mapId, tokenId: 'hero', x: 8, y: 5 });
    await settled();
    expect(sent.map((s) => s.sheltered)).toEqual([[ground(RIGHT)]]);

    await prisma.map.update({ where: { id: mapId }, data: { explorationEnabled: true } });
    await ask(playerSocket);
    sent = [];
    gmSocket.emit('token.move.end', { mapId, tokenId: 'hero', x: 1, y: 5 });
    await settled();
    expect(sent.map((s) => s.sheltered)).toEqual([[ground(LEFT), ground(RIGHT)]]);
  });

  it('ends under painted fog', async () => {
    // The square at column 2, row 2 (the left box) is open, everything else under fog.
    const revealed = Array.from({ length: 100 }, (_, i) => i === 22);
    await prisma.map.update({ where: { id: mapId }, data: { fogEnabled: true, fogData: { fogCols: 10, fogRows: 10, cellPx: 50, revealed }, weather: toJson(SKY), shelteredAreas: toJson([{ ...LEFT, width: 200 }, RIGHT]) } });
    expect((await ask(playerSocket)).sheltered).toEqual([ground(LEFT)]);
  });

  it.each([['without light', false], ['with light', true]])('ends at the squares of an offset grid\'s fog, %s', async (_light, lightingEnabled) => {
    // Squares start at x 20 and y -15: column 4 is 220 to 270, and row 2 is 85 to 135.
    const revealed = Array.from({ length: 100 }, (_, i) => i % 10 === 4);
    const row = { y: 85, height: 50 };
    await prisma.map.update({ where: { id: mapId }, data: {
      gridOffsetX: 20, gridOffsetY: -15, lightingEnabled, wallSegments: [], fogEnabled: true, fogData: { fogCols: 10, fogRows: 10, cellPx: 50, revealed }, weather: toJson(SKY),
    } });
    const reaches = async (x: number, width: number) => {
      await prisma.map.update({ where: { id: mapId }, data: { shelteredAreas: toJson([{ id: 'inn', x, width, ...row }]) } });
      return (await ask(playerSocket)).sheltered;
    };
    expect(await reaches(170, 50)).toEqual([]);
    expect(await reaches(270, 50)).toEqual([]);
    expect(await reaches(120, 250)).toEqual([{ x: 220, width: 50, ...row }]);
  });

  it.each([20, 30, 36, 50])('ends at a wall on a grid of %i px, an offset one too', async (size) => {
    for (const gridOffsetX of [0, 7]) {
      const at = (square: number) => gridOffsetX + square * size;
      await prisma.map.update({ where: { id: mapId }, data: {
        gridSize: size, gridOffsetX, lightingEnabled: true, wallSegments: toJson([{ ...WALL, x1: at(5), x2: at(5), y2: 10 * size }]), weather: toJson(SKY),
        shelteredAreas: toJson([{ id: 'inn', x: at(3), y: 2 * size, width: 5 * size, height: 6 * size }]),
      } });
      expect((await ask(playerSocket)).sheltered).toEqual([{ x: at(3), y: 2 * size, width: 2 * size, height: 6 * size }]);
    }
  });

  // The boxes are what From walls makes of such a house (frontend utils/shelterFromWalls.ts and its test): they end within the walls.
  it.each([[5.4, 5.5], [5.2, 5.5], [5.04, 5.5], [5.008, 5]])('is no strip in front of the wall of a house at %f squares', async (wall, from) => {
    const [l, r] = [wall * 50, 450];
    const walls = [[l, 200, r, 200], [r, 200, r, 350], [r, 350, l, 350], [l, 350, l, 200]].map(([x1, y1, x2, y2], i) => ({ id: `h${i}`, x1, y1, x2, y2, type: 'wall' }));
    await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: true, wallSegments: toJson(walls) } });
    await set({ weather: SKY, shelteredAreas: [{ id: 'house', x: from * 50, y: 200, width: r - from * 50, height: 150 }] });
    expect((await ask(playerSocket)).sheltered).toEqual([]);
    // On the squares' own lines, as it was before, there is one.
    await set({ shelteredAreas: [{ id: 'house', x: 250, y: 200, width: 200, height: 150 }] });
    expect((await ask(playerSocket)).sheltered).toHaveLength(wall === 5.008 ? 0 : 1);
  });

  it('is nothing of a map the table is not on', async () => {
    await set({ weather: SKY, shelteredAreas: [LEFT] }, otherMapId);
    await settled();
    playerSocket.emit('weather:request', { mapId: otherMapId });
    await settled();
    expect(sent).toEqual([]);
    expect(await ask(gmSocket, otherMapId)).toEqual({ mapId: otherMapId, weather: SKY, sheltered: [LEFT] });
  });
});

describe('a change while a send is made ready', () => {
  /** Hold the next answer of a function the send waits for: `reached` once it is asked, `release` lets it go on with what it read before. */
  const holdNext = (spy: jest.SpyInstance, real: (...args: never[]) => Promise<unknown>) => {
    let release!: () => void, arrived!: () => void;
    const reached = new Promise<void>((r) => { arrived = r; });
    const gate = new Promise<void>((r) => { release = r; });
    spy.mockImplementationOnce(async (...args: never[]) => {
      const read = await real(...args);
      arrived();
      await gate;
      return read;
    });
    return { reached, release };
  };
  const cover = fogCover.fogCoverOf;
  let spy: jest.SpyInstance;
  beforeEach(async () => {
    await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: true, explorationEnabled: true, weather: toJson(SKY), shelteredAreas: toJson([LEFT, RIGHT]) } });
    await ask(playerSocket);
    sent = [];
    spy = jest.spyOn(fogCover, 'fogCoverOf');
  });
  afterEach(() => { spy.mockRestore(); });
  /** Start a send that is held with the rain and both boxes in hand. */
  const heldSend = async () => {
    const held = holdNext(spy, cover as never);
    weatherChanged(server.io, campaignId, mapId);
    await held.reached;
    return held;
  };

  it('is what the player ends with, and the older one is never sent', async () => {
    const held = await heldSend();
    await set({ weather: null, shelteredAreas: [] });
    await moment();
    held.release();
    await settled();
    expect(sent).toEqual([{ mapId, weather: expect.objectContaining({ kind: 'none' }), sheltered: [] }]);
  });

  it('goes out without a send that never comes back, which then says nothing old', async () => {
    const ms = SEND_TURN.ms;
    SEND_TURN.ms = 300;
    try {
      const held = await heldSend();
      await set({ weather: null, shelteredAreas: [] });
      await moment();
      const none = [{ mapId, weather: expect.objectContaining({ kind: 'none' }), sheltered: [] }];
      expect(sent).toEqual(none);
      held.release();
      await settled();
      expect(sent).toEqual(none);
    } finally {
      SEND_TURN.ms = ms;
    }
  });

  it('is counted only while the map has a turn to come', async () => {
    const held = await heldSend();
    weatherChanged(server.io, campaignId, mapId);
    expect(changes.has(mapId)).toBe(true);
    held.release();
    await settled();
    expect(changes.size).toBe(0);
  });

  it('counts for one that asked, too', async () => {
    const held = holdNext(spy, cover as never);
    playerSocket.emit('weather:request', { mapId });
    await held.reached;
    await set({ weather: { kind: 'rain' } });
    await moment();
    held.release();
    await settled();
    expect(sent.map((s) => s.weather)).toEqual([{ ...SKY, kind: 'rain' }]);
  });

  it.each([
    ['fog that closes', () => prisma.map.update({ where: { id: mapId }, data: { fogEnabled: true, fogData: { fogCols: 10, fogRows: 10, cellPx: 50, revealed: Array.from({ length: 100 }, () => false) } } }), []],
    ['a token that moves', () => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([hero(8)]) } }), [LEFT, RIGHT]],
    ['a wall that falls', () => prisma.map.update({ where: { id: mapId }, data: { wallSegments: [] } }), [LEFT, RIGHT]],
  ])('counts for %s, before anyone says so', async (_what, change, sheltered) => {
    const held = await heldSend();
    await change();
    held.release();
    await settled();
    expect((sent.at(-1)?.sheltered ?? [ground(LEFT)])).toEqual(sheltered.map(ground));
  });

  it('brings back nothing of a memory that was reset', async () => {
    // The left box is remembered; the player is now at the right.
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([hero(8)]) } });
    const held = await heldSend();
    gmSocket.emit('exploration:reset', { mapId });
    await moment();
    held.release();
    await settled();
    expect(sent.map((s) => s.sheltered)).toEqual([[ground(RIGHT)]]);
    expect((await ask(playerSocket)).sheltered).toEqual([ground(RIGHT)]);
  });
});

describe('copies and archives', () => {
  const list = { weather: SKY, shelteredAreas: [LEFT, RIGHT] };
  it('a duplicate carries both', async () => {
    await set(list);
    const { body } = await gm.post(url('/duplicate')).send({}).expect(201);
    expect(await stored(body.map.id)).toEqual(list);
    await prisma.map.delete({ where: { id: body.map.id } });
  });

  it('an archive carries both', async () => {
    await set(list);
    const file = path.join(SCRATCH, 'weather.mistwarden');
    await (await prepareCampaignExport(campaignId, { userId: gmId, isAdmin: false }, { includeAudio: false })).writeTo(fs.createWriteStream(file));
    const imported = (await importCampaign(file, gmId)).campaignId;
    expect(await prisma.map.findFirstOrThrow({ where: { campaignId: imported, name: 'Yard' }, select: { weather: true, shelteredAreas: true } })).toEqual(list);
  });

  it('boxes follow the picture when the map is scaled', async () => {
    await set(list);
    expect((await set({ gridSize: 100 })).status).toBe(200);
    expect((await stored()).shelteredAreas).toEqual([LEFT, RIGHT].map((b) => ({ id: b.id, x: b.x * 2, y: b.y * 2, width: b.width * 2, height: b.height * 2 })));
    await prisma.map.update({ where: { id: mapId }, data: { gridSize: 50 } });
  });
});
