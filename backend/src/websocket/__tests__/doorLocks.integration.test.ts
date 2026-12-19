// Added for Mistwarden on 2026-12-18 (D3).
/**
 * Door locks over the socket (services/doorLocks.ts): a GM, a player whose
 * creature is a wizard, another player.
 *
 * - A player opens no locked door; an Arcane Lock's named creatures do, and
 *   shutting it locks it again. The GM opens any.
 * - A player walks no token through a locked door, by the socket or REST;
 *   the GM does.
 * - Knock unlocks a mundane lock, suppresses an Arcane Lock for 10 minutes;
 *   time passed brings it back on a shut door.
 * - Nobody but the GM is sent anything of a lock.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, expectNoEvent, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { readTokens, toJson } from '../../utils/prisma-json';
import { passTime } from '../../services/effectClock';
import type { WallSegment } from '../../types/walls';

jest.setTimeout(30000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string;
let wizardUserId: string;
let rogueUserId: string;
let campaignId: string;
let mapId: string;
let gm: ClientSocket;
let wizard: ClientSocket;
let rogue: ClientSocket;
const open: ClientSocket[] = [];

const wizardChar = `char-wizard-${runId}`;
const wizardToken = `wizard-${runId}`;
const rogueToken = `rogue-${runId}`;
const DOOR = randomUUID();
const WALL = randomUUID();
/** A door on the line x = 5 squares, across rows 5 and 6 (rows count up from the map's foot: y 650 to 750 px); a creature at (4, 5) stands west of it. */
const door = (over: Partial<WallSegment> = {}): WallSegment => ({ id: DOOR, x1: 250, y1: 650, x2: 250, y2: 750, type: 'door-locked', ...over });
const tok = (id: string, x: number, y: number, extra: Record<string, unknown> = {}) => ({
  id, name: id, imageUrl: '', position: { x, y }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
  conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'player', ...extra,
});
type Answer = { ok: boolean; error?: string; suppressed?: boolean };
const call = (socket: ClientSocket, event: string, payload: unknown) => new Promise<Answer>((resolve) => { socket.emit(event, payload, resolve); });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const storedDoor = async () => ((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).wallSegments as unknown as WallSegment[]).find((w) => w.id === DOOR)!;
const positionOf = async (id: string) => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === id)?.position;
const setDoor = (over: Partial<WallSegment>) => prisma.map.update({ where: { id: mapId }, data: { wallSegments: toJson([door(over), { id: WALL, x1: 0, y1: 0, x2: 50, y2: 0, type: 'wall' }]) } });

/** A player's toggle: answered with `error` and the door put back when refused, nothing to the sender when it stands. */
async function toggle(socket: ClientSocket, type: WallSegment['type']): Promise<string | null> {
  const refused = new Promise<string | null>((resolve) => {
    const onError = (e: { message: string }) => { socket.off('error', onError); resolve(e.message); };
    socket.on('error', onError);
    setTimeout(() => { socket.off('error', onError); resolve(null); }, 700);
  });
  socket.emit('wall:update', { mapId, segment: door({ type }) });
  return refused;
}

/** A drop of a token from where it stands: answered `error` when refused. */
async function drop(socket: ClientSocket, tokenId: string, x: number, y: number): Promise<string | null> {
  const refused = new Promise<string | null>((resolve) => {
    const onError = (e: { message: string }) => { socket.off('error', onError); resolve(e.message); };
    socket.on('error', onError);
    setTimeout(() => { socket.off('error', onError); resolve(null); }, 1000);
  });
  socket.emit('token.move.start', { tokenId, mapId });
  socket.emit('token.move.end', { tokenId, mapId, x, y });
  return refused;
}

beforeAll(async () => {
  const users = await Promise.all(['gm', 'wizard', 'rogue'].map((name) =>
    createTestUser({ email: `lock-${name}-${runId}@test.mistwarden.local`, displayName: `Lock ${name}` })));
  [gmId, wizardUserId, rogueUserId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Locks ${runId}`, ownerId: gmId, vibeSettings: {}, status: 'ACTIVE', gameSystem: 'FIFTH_EDITION' } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: wizardUserId, campaignId, role: 'PLAYER', characterIds: [] },
    { userId: rogueUserId, campaignId, role: 'PLAYER', characterIds: [] },
  ] });
  mapId = (await prisma.map.create({ data: {
    campaignId, name: 'Vault', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 20, gridSize: 50,
    annotations: [], tokens: [], fogEnabled: false,
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  wizard = await server.connectAndAuth(await server.loginAs(wizardUserId), campaignId);
  rogue = await server.connectAndAuth(await server.loginAs(rogueUserId), campaignId);
  open.push(gm, wizard, rogue);
});

beforeEach(async () => {
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([
    // The wizard's token is bound to the character the Arcane Lock names, not named itself.
    tok(wizardToken, 4, 7, { controlledBy: wizardUserId, characterId: wizardChar }),
    tok(rogueToken, 4, 5, { controlledBy: rogueUserId }),
  ]) } });
  await setDoor({ lockDc: 15 });
  // The drops' budget: a drop a test ago must not count against this one.
  await sleep(100);
});

afterAll(async () => {
  for (const socket of open) socket.disconnect();
  await server?.close();
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, wizardUserId, rogueUserId] } } });
  await prisma.$disconnect();
});

describe('a locked door', () => {
  it('no player opens; the GM does', async () => {
    expect(await toggle(rogue, 'door-open')).toBe('That door is locked');
    expect((await storedDoor()).type).toBe('door-locked');
    gm.emit('wall:update', { mapId, segment: door({ type: 'door-open', lockDc: 15 }) });
    for (let i = 0; i < 40 && (await storedDoor()).type !== 'door-open'; i++) await sleep(50);
    expect((await storedDoor()).type).toBe('door-open');
  });

  it('no player walks a token through, by the socket or REST; the GM does', async () => {
    expect(await drop(rogue, rogueToken, 6, 5)).toBe('That door is locked');
    expect(await positionOf(rogueToken)).toEqual({ x: 4, y: 5 });
    // Beside the door, not through it, is a move like any other.
    expect(await drop(rogue, rogueToken, 4, 6)).toBeNull();
    expect(await positionOf(rogueToken)).toEqual({ x: 4, y: 6 });

    const agent = request.agent(createTestApp());
    expect((await agent.post('/api/auth/login').send({ email: `lock-rogue-${runId}@test.mistwarden.local`, password: TEST_PASSWORD })).status).toBe(200);
    const rest = await agent.put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/${rogueToken}`).send({ position: { x: 6, y: 6 } });
    expect(rest.status).toBe(403);
    expect(rest.body.message).toBe('That door is locked');

    expect(await drop(gm, rogueToken, 6, 5)).toBeNull();
    expect(await positionOf(rogueToken)).toEqual({ x: 6, y: 5 });
  });

  it('reaches a player as a closed door with nothing of its lock', async () => {
    await setDoor({ arcaneLock: true, lockPasses: [wizardChar], lockDc: 15 });
    const playerWalls = waitForEvent<{ segments: WallSegment[] }>(rogue, 'walls:replaced');
    rogue.emit('walls:request', { mapId });
    expect((await playerWalls).segments.find((w) => w.id === DOOR)).toEqual({ id: DOOR, x1: 250, y1: 650, x2: 250, y2: 750, type: 'door-closed' });
    const gmWalls = waitForEvent<{ segments: WallSegment[] }>(gm, 'walls:replaced');
    gm.emit('walls:request', { mapId });
    expect((await gmWalls).segments.find((w) => w.id === DOOR)).toMatchObject({ type: 'door-locked', arcaneLock: true, lockPasses: [wizardChar], lockDc: 15 });
  });
});

describe('Arcane Lock', () => {
  beforeEach(() => setDoor({ arcaneLock: true, lockPasses: [wizardChar] }));

  it('opens for a creature it names, not for another; shut again, it is locked', async () => {
    expect(await toggle(rogue, 'door-open')).toBe('That door is locked');
    expect(await toggle(wizard, 'door-open')).toBeNull();
    expect((await storedDoor()).type).toBe('door-open');
    expect(await toggle(wizard, 'door-closed')).toBeNull();
    expect((await storedDoor()).type).toBe('door-locked');
  });

  it('Knock suppresses it for 10 minutes: anyone opens and shuts the door; then it locks the shut door again', async () => {
    expect(await call(rogue, 'door.knock', { mapId, doorId: DOOR })).toEqual({ ok: true, suppressed: true });
    expect(await storedDoor()).toMatchObject({ type: 'door-closed', lockSuppressedRounds: 100 });
    expect(await toggle(rogue, 'door-open')).toBeNull();
    expect(await toggle(rogue, 'door-closed')).toBeNull();
    expect((await storedDoor()).type).toBe('door-closed');
    // Nine minutes: still suppressed.
    await passTime(server.io, campaignId, { minutes: 9 });
    expect(await storedDoor()).toMatchObject({ type: 'door-closed', lockSuppressedRounds: 10 });
    // The GM is told the door locked again; the players, whose copy is a closed door either way, nothing.
    const gmTold = waitForEvent<{ segment: WallSegment }>(gm, 'wall:updated', 5000);
    const quiet = expectNoEvent(rogue, 'wall:updated', 1000);
    await passTime(server.io, campaignId, { minutes: 1 });
    expect((await gmTold).segment).toMatchObject({ id: DOOR, type: 'door-locked' });
    await quiet;
    const back = await storedDoor();
    expect(back.type).toBe('door-locked');
    expect(back.lockSuppressedRounds).toBeUndefined();
  });
});

describe('Knock', () => {
  it('unlocks a mundane lock, the door still shut', async () => {
    expect(await call(gm, 'door.knock', { mapId, doorId: DOOR })).toEqual({ ok: true, suppressed: false });
    expect(await storedDoor()).toMatchObject({ type: 'door-closed', lockDc: 15 });
    expect(await toggle(rogue, 'door-open')).toBeNull();
  });

  it('is refused on a door nothing holds shut, on a wall, and to a player who cannot see the door', async () => {
    await setDoor({ type: 'door-closed' });
    expect(await call(gm, 'door.knock', { mapId, doorId: DOOR })).toEqual({ ok: false, error: 'That door is not locked' });
    expect(await call(gm, 'door.knock', { mapId, doorId: WALL })).toEqual({ ok: false, error: 'Knock opens a door' });
    await setDoor({});
    await prisma.map.update({ where: { id: mapId }, data: { fogEnabled: true } });
    try {
      expect(await call(rogue, 'door.knock', { mapId, doorId: DOOR })).toEqual({ ok: false, error: 'You cannot see that door' });
      expect((await storedDoor()).type).toBe('door-locked');
    } finally {
      await prisma.map.update({ where: { id: mapId }, data: { fogEnabled: false } });
    }
  });
});
