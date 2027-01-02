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
import { backgroundWork } from '../../utils/backgroundWork';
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
/** What a refused walk says, at any door or wall. */
const IN_THE_WAY = 'A wall or a shut door is in the way.';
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

/**
 * Wait for one answer to a request, from the server rather than after a fixed time, so no late broadcast lands in a
 * later check: refused, `error` and then the `stood` event that puts the sender's page back (`putBack`), answered as
 * the message; else the `stood` event that is the sender's own (`isMine`), answered null.
 */
function answered(socket: ClientSocket, stood: string, isMine: (data: Record<string, unknown>) => boolean, putBack = true): Promise<string | null> {
  return new Promise((resolve, reject) => {
    let refusal: string | null = null;
    const stop = () => { clearTimeout(timer); socket.off('error', onError); socket.off(stood, onStood); };
    const onError = (e: { message: string }) => {
      refusal = e.message;
      if (!putBack) { stop(); resolve(refusal); }
    };
    const onStood = (data: Record<string, unknown>) => {
      if (refusal !== null || isMine(data)) { stop(); resolve(refusal); }
    };
    const timer = setTimeout(() => { stop(); reject(new Error(`no answer to ${stood}`)); }, 10000);
    socket.on('error', onError);
    socket.on(stood, onStood);
  });
}

/**
 * A door toggle: the refusal (after the door is put back), or null once its own `wall:updated` echo has reached the
 * sender and the GM both, so neither copy arrives during a later check.
 */
async function toggle(socket: ClientSocket, type: WallSegment['type']): Promise<string | null> {
  const opId = randomUUID();
  let gmSaw: () => void = () => undefined;
  const gmCopy = new Promise<void>((resolve) => { gmSaw = resolve; });
  const onGm = (d: { opId?: string }) => { if (d.opId === opId) gmSaw(); };
  gm.on('wall:updated', onGm);
  try {
    const answer = answered(socket, 'wall:updated', (d) => d.opId === opId);
    socket.emit('wall:update', { mapId, segment: door({ type }), opId });
    const refused = await answer;
    if (refused === null) await gmCopy;
    return refused;
  } finally {
    gm.off('wall:updated', onGm);
  }
}

/** The door as the GM is next sent it that `matches`: broadcasts sent before, still on their way, are passed over. */
function gmHears(matches: (door: WallSegment) => boolean): Promise<WallSegment> {
  return new Promise((resolve, reject) => {
    const onUpdated = (d: { segment: WallSegment }) => {
      if (d.segment.id !== DOOR || !matches(d.segment)) return;
      clearTimeout(timer);
      gm.off('wall:updated', onUpdated);
      resolve(d.segment);
    };
    const timer = setTimeout(() => { gm.off('wall:updated', onUpdated); reject(new Error('the GM was not sent the door')); }, 5000);
    gm.on('wall:updated', onUpdated);
  });
}

/** A drop of a token from where it stands: the refusal (sent once the token is put back), or null once `token.moved` says it went there. */
function drop(socket: ClientSocket, tokenId: string, x: number, y: number, carried: Array<[number, number]> = []): Promise<string | null> {
  const answer = answered(socket, 'token.moved', (d) => d.tokenId === tokenId && d.x === x && d.y === y, false);
  socket.emit('token.move.start', { tokenId, mapId });
  for (const [cx, cy] of carried) socket.emit('token.move', { tokenId, mapId, x: cx, y: cy });
  socket.emit('token.move.end', { tokenId, mapId, x, y });
  return answer;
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
  // What a changed door still looks up by itself (zones, sight), and the sockets' leaving, before the database closes:
  // a query after the file's end opened a connection in a torn-down environment and failed the run.
  await sleep(500);
  await backgroundWork.finished();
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
    const opId = randomUUID();
    const echoed = answered(gm, 'wall:updated', (d) => d.opId === opId);
    gm.emit('wall:update', { mapId, segment: door({ type: 'door-open', lockDc: 15 }), opId });
    expect(await echoed).toBeNull();
    expect((await storedDoor()).type).toBe('door-open');
  });

  it('no player walks a token through, by the socket or REST; the GM does', async () => {
    expect(await drop(rogue, rogueToken, 6, 5)).toBe(IN_THE_WAY);
    expect(await positionOf(rogueToken)).toEqual({ x: 4, y: 5 });
    // Beside the door, not through it, is a move like any other.
    expect(await drop(rogue, rogueToken, 4, 6)).toBeNull();
    expect(await positionOf(rogueToken)).toEqual({ x: 4, y: 6 });

    const agent = request.agent(createTestApp());
    expect((await agent.post('/api/auth/login').send({ email: `lock-rogue-${runId}@test.mistwarden.local`, password: TEST_PASSWORD })).status).toBe(200);
    const rest = await agent.put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/${rogueToken}`).send({ position: { x: 6, y: 6 } });
    expect(rest.status).toBe(403);
    expect(rest.body.message).toBe(IN_THE_WAY);

    expect(await drop(gm, rogueToken, 6, 5)).toBeNull();
    expect(await positionOf(rogueToken)).toEqual({ x: 6, y: 5 });
  });

  it('lets a drag carried round it through, judged by the way the token was carried', async () => {
    // Straight from start to drop the line crosses the door; through it, so does the way carried.
    expect(await drop(rogue, rogueToken, 6, 5, [[5, 5]])).toBe(IN_THE_WAY);
    // North past the door's end, east, and back down.
    const round: Array<[number, number]> = [[4, 6], [4, 7], [5, 7], [6, 7], [6, 6]];
    expect(await drop(rogue, rogueToken, 6, 5, round)).toBeNull();
    expect(await positionOf(rogueToken)).toEqual({ x: 6, y: 5 });
  });

  it('takes no way through a wall for a way round', async () => {
    // A wall from the door's end northwards, across row 7.
    await prisma.map.update({ where: { id: mapId }, data: { wallSegments: toJson([door(), { id: WALL, x1: 250, y1: 500, x2: 250, y2: 650, type: 'wall' }]) } });
    expect(await drop(rogue, rogueToken, 6, 5, [[4, 7], [6, 7]])).toBe(IN_THE_WAY);
    expect(await positionOf(rogueToken)).toEqual({ x: 4, y: 5 });
  });

  it('takes no way off the map for a way round', async () => {
    // Walls from the door to the map's edges.
    await prisma.map.update({ where: { id: mapId }, data: { wallSegments: toJson([door(), { id: WALL, x1: 250, y1: 0, x2: 250, y2: 650, type: 'wall' }, { id: randomUUID(), x1: 250, y1: 750, x2: 250, y2: 1000, type: 'wall' }]) } });
    // The frames off the map are answered with errors of their own, so all the drop's answers are read.
    const errors: string[] = [];
    const heard = (e: { message: string }) => errors.push(e.message);
    rogue.on('error', heard);
    try {
      await drop(rogue, rogueToken, 6, 5, [[4, -3], [6, -3]]);
      // A frame's own error comes before the drop's.
      for (let i = 0; i < 100 && !errors.includes(IN_THE_WAY); i++) await sleep(25);
    } finally {
      rogue.off('error', heard);
    }
    expect(errors).toContain(IN_THE_WAY);
    expect(await positionOf(rogueToken)).toEqual({ x: 4, y: 5 });
  });

  /** Walls from the door to the map's top and foot. */
  const edgeToEdge = () => [door(), { id: WALL, x1: 250, y1: 0, x2: 250, y2: 650, type: 'wall' }, { id: randomUUID(), x1: 250, y1: 750, x2: 250, y2: 1000, type: 'wall' }];

  it('keeps a token dragged beside the carried one on the map', async () => {
    const beside = `beside-${runId}`;
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([tok(rogueToken, 4, 5, { controlledBy: rogueUserId }), tok(beside, 2, 5, { controlledBy: rogueUserId })]) } });
    // West to x = 1, north past the door's end, east: two squares further west, the other one would leave the map.
    const round: Array<[number, number]> = [[1, 5], [1, 7], [7, 7]];
    const answer = answered(rogue, 'token.moved', (d) => d.tokenId === rogueToken && d.x === 7);
    rogue.emit('token.move.start', { tokenId: rogueToken, mapId });
    for (const [x, y] of round) rogue.emit('token.move', { tokenId: rogueToken, mapId, x, y });
    rogue.emit('token.move.end', { tokenId: rogueToken, mapId, x: 7, y: 5, with: [{ tokenId: beside, x: 5, y: 5 }] });
    expect(await answer).toBeNull();
    expect(await positionOf(beside)).toEqual({ x: 5, y: 5 });
  });

  it('judges the way by the token\'s centre: a large one passes no wall beyond the map\'s edge', async () => {
    await prisma.map.update({ where: { id: mapId }, data: {
      tokens: toJson([tok(rogueToken, 2, 5, { controlledBy: rogueUserId, size: { width: 3, height: 3 } })]),
      wallSegments: toJson(edgeToEdge()),
    } });
    // At y = 19 its square is on the map, its centre half a square above the wall's end.
    expect(await drop(rogue, rogueToken, 6, 5, [[2, 19], [6, 19]])).toBe(IN_THE_WAY);
    expect(await positionOf(rogueToken)).toEqual({ x: 2, y: 5 });
  });

  it('tells nothing of a door the player cannot see, by the socket and REST', async () => {
    // Manual fog with nothing revealed: the door is covered on their screen.
    await prisma.map.update({ where: { id: mapId }, data: { fogEnabled: true } });
    try {
      expect(await drop(rogue, rogueToken, 6, 5)).toBe(IN_THE_WAY);
      const agent = request.agent(createTestApp());
      expect((await agent.post('/api/auth/login').send({ email: `lock-rogue-${runId}@test.mistwarden.local`, password: TEST_PASSWORD })).status).toBe(200);
      const rest = await agent.put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/${rogueToken}`).send({ position: { x: 6, y: 5 } });
      expect(rest.status).toBe(403);
      expect(rest.body.message).toBe(IN_THE_WAY);
    } finally {
      await prisma.map.update({ where: { id: mapId }, data: { fogEnabled: false } });
    }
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

  it('put on a shut door by the GM locks it, by the socket and REST; on an open door, it locks when a player shuts it', async () => {
    await setDoor({ type: 'door-closed' });
    const opId = randomUUID();
    const echoed = answered(gm, 'wall:updated', (d) => d.opId === opId);
    gm.emit('wall:update', { mapId, segment: door({ type: 'door-closed', arcaneLock: true, lockPasses: [wizardChar] }), opId });
    expect(await echoed).toBeNull();
    expect(await storedDoor()).toMatchObject({ type: 'door-locked', arcaneLock: true });
    expect(await toggle(rogue, 'door-open')).toBe('That door is locked');

    const agent = request.agent(createTestApp());
    expect((await agent.post('/api/auth/login').send({ email: `lock-gm-${runId}@test.mistwarden.local`, password: TEST_PASSWORD })).status).toBe(200);
    await setDoor({ type: 'door-closed' });
    const walls = (await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).wallSegments as unknown as WallSegment[];
    const put = await agent.put(`/api/campaigns/${campaignId}/maps/${mapId}/walls`).send({ segments: walls.map((w) => (w.id === DOOR ? { ...w, arcaneLock: true } : w)) });
    expect(put.status).toBe(200);
    expect((await storedDoor()).type).toBe('door-locked');

    await setDoor({ type: 'door-open' });
    const replaced = answered(gm, 'walls:replaced', () => true);
    gm.emit('walls:replace', { mapId, segments: [door({ type: 'door-open', arcaneLock: true })] });
    expect(await replaced).toBeNull();
    expect((await storedDoor()).type).toBe('door-open');
    expect(await toggle(rogue, 'door-closed')).toBeNull();
    expect((await storedDoor()).type).toBe('door-locked');
  });

  it('opens for a creature it names, not for another; shut again, it is locked', async () => {
    expect(await toggle(rogue, 'door-open')).toBe('That door is locked');
    expect(await toggle(wizard, 'door-open')).toBeNull();
    expect((await storedDoor()).type).toBe('door-open');
    expect(await toggle(wizard, 'door-closed')).toBeNull();
    expect((await storedDoor()).type).toBe('door-locked');
  });

  it('Knock suppresses it for 10 minutes: anyone opens and shuts the door; then it locks the shut door again', async () => {
    expect(await call(gm, 'door.knock', { mapId, doorId: DOOR })).toEqual({ ok: true, suppressed: true });
    expect(await storedDoor()).toMatchObject({ type: 'door-closed', lockSuppressedRounds: 100 });
    expect(await toggle(rogue, 'door-open')).toBeNull();
    expect(await toggle(rogue, 'door-closed')).toBeNull();
    expect((await storedDoor()).type).toBe('door-closed');
    // Nine minutes: still suppressed. The GM's copy of that is waited for, so it is not taken for the next one.
    const nineMinutes = gmHears((d) => d.lockSuppressedRounds === 10);
    await passTime(server.io, campaignId, { minutes: 9 });
    await nineMinutes;
    expect(await storedDoor()).toMatchObject({ type: 'door-closed', lockSuppressedRounds: 10 });
    // The GM is told the door locked again; the players, whose copy is a closed door either way, nothing.
    const gmTold = gmHears((d) => d.type === 'door-locked');
    const quiet = expectNoEvent(rogue, 'wall:updated', 1000);
    await passTime(server.io, campaignId, { minutes: 1 });
    expect(await gmTold).toMatchObject({ id: DOOR, type: 'door-locked' });
    await quiet;
    const back = await storedDoor();
    expect(back.type).toBe('door-locked');
    expect(back.lockSuppressedRounds).toBeUndefined();
  });
});

describe('a secret or a stuck door', () => {
  const secret = { secret: true, findDc: 17, lockDc: 15 } as const;

  it('refuses a player as the wall beside it does, and lets a token across', async () => {
    await setDoor(secret);
    expect(await toggle(rogue, 'door-open')).toBe('Players may only toggle doors');
    expect(await storedDoor()).toEqual(door(secret));
    expect(await drop(rogue, rogueToken, 6, 5)).toBeNull();
    expect(await positionOf(rogueToken)).toEqual({ x: 6, y: 5 });
  });

  it('open, is shut by a player and is a wall to them again: the page that shut it takes that too', async () => {
    await setDoor({ ...secret, type: 'door-open' });
    const sent = waitForEvent<{ segment: WallSegment; opId?: string }>(rogue, 'wall:updated');
    rogue.emit('wall:update', { mapId, segment: door({ type: 'door-closed' }), opId: randomUUID() });
    // Without the id its page would skip the event as its own, and keep the door it drew.
    expect(await sent).toEqual({ mapId, segment: { ...door(), type: 'wall' } });
    expect(await storedDoor()).toMatchObject({ ...secret, type: 'door-closed' });
    expect(await toggle(rogue, 'door-open')).toBe('Players may only toggle doors');
  });

  it('stuck, opens for nobody an Arcane Lock names, and a player reads that it is locked', async () => {
    await setDoor({ arcaneLock: true, lockPasses: [wizardChar], stuck: true });
    expect(await toggle(wizard, 'door-open')).toBe('That door is locked');
    expect(await call(gm, 'door.knock', { mapId, doorId: DOOR })).toEqual({ ok: true, suppressed: true });
    expect(await storedDoor()).not.toHaveProperty('stuck');
    expect(await toggle(wizard, 'door-open')).toBeNull();
  });

  it('is stuck no longer once stored as another type, by the socket and by REST', async () => {
    await setDoor({ stuck: true });
    const sent = waitForEvent<{ segment: WallSegment; opId?: string }>(gm, 'wall:updated');
    gm.emit('wall:update', { mapId, segment: door({ type: 'door-closed', stuck: true }), opId: randomUUID() });
    expect(await sent).toEqual({ mapId, segment: door({ type: 'door-closed' }) });
    expect(await storedDoor()).toEqual(door({ type: 'door-closed' }));

    await setDoor({ stuck: true, breakDc: 20 });
    const agent = request.agent(createTestApp());
    expect((await agent.post('/api/auth/login').send({ email: `lock-gm-${runId}@test.mistwarden.local`, password: TEST_PASSWORD })).status).toBe(200);
    expect((await agent.patch(`/api/campaigns/${campaignId}/maps/${mapId}/walls/${DOOR}`).send({ type: 'door-closed' })).status).toBe(200);
    expect(await storedDoor()).toEqual(door({ type: 'door-closed', breakDc: 20 }));
    expect((await agent.put(`/api/campaigns/${campaignId}/maps/${mapId}/walls`).send({ segments: [door({ type: 'door-open', stuck: true })] })).status).toBe(200);
    expect(await storedDoor()).toEqual(door({ type: 'door-open' }));
  });

  it('freed as the whole list is replaced, goes back to the DM\'s page without its id; a list stored as sent keeps it', async () => {
    const replaced = async (over: Partial<WallSegment>) => {
      const sent = waitForEvent<{ segments: WallSegment[]; opId?: string }>(gm, 'walls:replaced');
      gm.emit('walls:replace', { mapId, segments: [door(over)], opId: 'list' });
      return sent;
    };
    expect(await replaced({ type: 'door-closed', stuck: true })).toEqual({ mapId, segments: [door({ type: 'door-closed' })] });
    expect(await replaced({ stuck: true })).toEqual({ mapId, segments: [door({ stuck: true })], opId: 'list' });
  });

  it('secret, is freed by Knock without a word to the players', async () => {
    await setDoor({ ...secret, stuck: true });
    const heard: string[] = [];
    rogue.onAny((e: string) => heard.push(e));
    expect(await call(gm, 'door.knock', { mapId, doorId: DOOR })).toEqual({ ok: true, suppressed: false });
    expect(await storedDoor()).toEqual(door({ ...secret, type: 'door-closed' }));
    await expectNoEvent(rogue, 'never-sent', 300);
    rogue.offAny();
    expect(heard).toEqual([]);
  });
});

describe('Knock', () => {
  it('unlocks a mundane lock, the door still shut', async () => {
    expect(await call(gm, 'door.knock', { mapId, doorId: DOOR })).toEqual({ ok: true, suppressed: false });
    expect(await storedDoor()).toMatchObject({ type: 'door-closed', lockDc: 15 });
    expect(await toggle(rogue, 'door-open')).toBeNull();
  });

  it('is refused on a door nothing holds shut and on a wall', async () => {
    await setDoor({ type: 'door-closed' });
    expect(await call(gm, 'door.knock', { mapId, doorId: DOOR })).toEqual({ ok: false, error: 'That door is not locked' });
    expect(await call(gm, 'door.knock', { mapId, doorId: WALL })).toEqual({ ok: false, error: 'Knock opens a door' });
  });

  it('is the GM\'s alone: a player is refused the same, locked door or not, and learns nothing of the lock', async () => {
    const refused = { ok: false, error: 'Only the DM can cast Knock on a door; ask them to' };
    expect(await call(rogue, 'door.knock', { mapId, doorId: DOOR })).toEqual(refused);
    expect((await storedDoor()).type).toBe('door-locked');
    await setDoor({ arcaneLock: true, lockPasses: [wizardChar] });
    expect(await call(wizard, 'door.knock', { mapId, doorId: DOOR })).toEqual(refused);
    await setDoor({ type: 'door-closed' });
    expect(await call(rogue, 'door.knock', { mapId, doorId: DOOR })).toEqual(refused);
    expect(await call(rogue, 'door.knock', { mapId, doorId: WALL })).toEqual(refused);
  });
});

describe('door.try: a player forces or picks a locked door', () => {
  const picker = `char-picker-${runId}`;
  const sheet = (inventory: string[]) => ({
    stats: { strength: { score: 10 }, dexterity: { score: 10 } }, level: 1, inventory: inventory.map((name) => ({ name, quantity: 1 })),
    proficiencies: { tools: "Thieves' tools" },
  });
  const carry = (inventory: string[]) => prisma.character.update({ where: { id: picker }, data: { data: sheet(inventory) } });
  const arm = (x = 4, y = 5) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([tok(rogueToken, x, y, { controlledBy: rogueUserId, characterId: picker })]) } });
  const attempt = (how: 'force' | 'pick', socket = rogue) => call(socket, 'door.try', { doorId: DOOR, how });

  beforeAll(async () => {
    await prisma.character.create({ data: { id: picker, campaignId, userId: rogueUserId, name: 'Picker', gameSystem: 'FIFTH_EDITION', data: {} } });
  });
  // The tries' budget: five a second.
  beforeEach(async () => { await carry([]); await arm(); await sleep(1100); });

  it('forces it open at a DC the check meets, and never names the DC', async () => {
    // A d20 is at least 1: DC 1 is always met.
    await setDoor({ breakDc: 1, stuck: true });
    const heard: string[] = [];
    rogue.onAny((_e: string, payload: unknown) => heard.push(JSON.stringify(payload) ?? ''));
    const opened = gmHears((d) => d.type === 'door-open');
    expect(await attempt('force')).toMatchObject({ ok: true, opened: true, how: 'force' });
    await opened;
    await sleep(200);
    rogue.offAny();
    expect(await storedDoor()).not.toHaveProperty('stuck');
    expect(heard.join(' ')).not.toMatch(/breakDc|lockDc|DC \d/);
  });

  it('holds at a DC the check misses', async () => {
    await setDoor({ lockDc: 30 });
    expect(await attempt('force')).toMatchObject({ ok: true, opened: false });
    expect((await storedDoor()).type).toBe('door-locked');
  });

  it('picks the lock with thieves\' tools alone, and leaves the door shut', async () => {
    await setDoor({ lockDc: 1 });
    expect(await attempt('pick')).toEqual({ ok: false, error: "You need thieves' tools to pick a lock" });
    await carry(["Thieves' Tools"]);
    expect(await attempt('pick')).toMatchObject({ ok: true, opened: true });
    expect((await storedDoor()).type).toBe('door-closed');
    expect(await attempt('pick')).toEqual({ ok: false, error: 'That door is not locked' });
  });

  it('is refused away from the door, to the GM, and on a secret door', async () => {
    await arm(1, 5);
    expect(await attempt('force')).toEqual({ ok: false, error: 'Stand next to the door first' });
    expect(await attempt('force', gm)).toMatchObject({ ok: false });
    await arm();
    await setDoor({ secret: true, lockDc: 1 });
    expect(await attempt('force')).toEqual({ ok: false, error: 'You cannot see that door' });
    expect((await storedDoor()).type).toBe('door-locked');
  });

  it('takes the total thrown by hand, after saying what it would roll', async () => {
    await setDoor({ breakDc: 21 });
    await carry(['Crowbar']);
    const typed = (total: number, how: 'force' | 'pick' = 'force') => call(rogue, 'door.try', { doorId: DOOR, how, typed: { total } });
    expect(await call(rogue, 'door.try', { doorId: DOOR, how: 'force', ask: true })).toEqual({ ok: true, expression: '2d20kh1+0', purpose: 'Force a door (Strength)' });
    expect(await typed(20)).toMatchObject({ ok: true, opened: false, total: 20 });
    expect(await typed(21)).toMatchObject({ ok: true, opened: true, total: 21 });
    await setDoor({ lockDc: 12 });
    // A sheet says whether it can pick a lock: a typed total changes nothing of that.
    expect(await typed(30, 'pick')).toEqual({ ok: false, error: "You need thieves' tools to pick a lock" });
  });

  it('takes a typed total from a creature without a 5E sheet, and its stat block\'s Strength', async () => {
    const beast = (statBlock?: object) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([tok(rogueToken, 4, 5, { type: 'npc', controlledBy: rogueUserId, ...(statBlock && { statBlock }) })]) } });
    await beast();
    await setDoor({ lockDc: 12 });
    expect(await attempt('force')).toEqual({ ok: false, error: 'The server cannot roll this one: type the total, or ask the DM' });
    expect(await call(rogue, 'door.try', { doorId: DOOR, how: 'pick', typed: { total: 12 } })).toMatchObject({ ok: true, opened: true });
    expect((await storedDoor()).type).toBe('door-closed');
    await setDoor({ breakDc: 1 });
    await beast({ abilities: { str: 18 } });
    expect(await attempt('force')).toMatchObject({ ok: true, opened: true });
  });

  it('says of a creature without a 5E sheet that it cannot roll its picking, and lets none open what its player\'s own sheet cannot', async () => {
    await setDoor({ lockDc: 12 });
    const familiar = tok('familiar', 4, 6, { type: 'npc', controlledBy: rogueUserId });
    const put = (list: object[]) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(list) } });
    const CANNOT = { ok: false, error: 'The server cannot roll this one: type the total, or ask the DM' };
    await put([familiar]);
    expect(await call(rogue, 'door.try', { doorId: DOOR, how: 'pick', ask: true })).toEqual(CANNOT);
    expect(await attempt('pick')).toEqual(CANNOT);
    await put([familiar, tok(rogueToken, 4, 5, { controlledBy: rogueUserId, characterId: picker })]);
    expect(await call(rogue, 'door.try', { doorId: DOOR, how: 'pick', typed: { total: 30 } })).toEqual({ ok: false, error: "You need thieves' tools to pick a lock" });
    expect((await storedDoor()).type).toBe('door-locked');
    await put([familiar]);
    expect(await call(rogue, 'door.try', { doorId: DOOR, how: 'pick', typed: { total: 30 } })).toMatchObject({ ok: true, opened: true });
  });

  it('asks the DM where the door has no DC, once a minute for a token and door', async () => {
    await setDoor({});
    const told: unknown[] = [];
    const hear = (p: unknown) => told.push(p);
    gm.on('effect.hook', hear);
    for (let i = 0; i < 3; i++) expect(await attempt('force')).toEqual({ ok: false, error: 'The DM decides this one: they have been told' });
    await sleep(300);
    gm.off('effect.hook', hear);
    expect(told).toHaveLength(1);
  });
});
