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
import { toJson } from '../../utils/prisma-json';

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
  const answer = new Promise<State>((resolve) => socket.once('weather:state', resolve));
  socket.emit('weather:request', { mapId: id });
  return answer;
};
const settled = () => new Promise((r) => setTimeout(r, 500));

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

  it.each([
    { weather: { ...SKY, kind: 'lava' } }, { weather: { ...SKY, wind: 2 } }, { weather: { ...SKY, direction: 360 } }, { weather: 'rain' },
    { shelteredAreas: [LEFT, LEFT] }, { shelteredAreas: [{ ...LEFT, width: 0 }] }, { shelteredAreas: null },
  ])('refuses %j', async (body) => {
    expect((await set(body)).status).toBe(400);
    expect(await stored()).toEqual({ weather: null, shelteredAreas: [] });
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

  it('is nothing of a map the table is not on', async () => {
    await set({ weather: SKY, shelteredAreas: [LEFT] }, otherMapId);
    await settled();
    playerSocket.emit('weather:request', { mapId: otherMapId });
    await settled();
    expect(sent).toEqual([]);
    expect(await ask(gmSocket, otherMapId)).toEqual({ mapId: otherMapId, weather: SKY, sheltered: [LEFT] });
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
