// Added for Mistwarden on 2027-01-01.
/**
 * The table rule wallsStopPlayers over the socket and REST (services/doorLocks.ts playerMoveRefused, services/wayRound.ts): a player's
 * drop past a wall is refused and put back on a lit map; the GM and moves the server makes are never stopped, tokens on the
 * spirit layer at a locked door alone.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { prisma } from '../../config/database';
import { readTokens, toJson } from '../../utils/prisma-json';
import * as spiritLayer from '../../utils/spirit-layer';
import type { WallSegment, WallType } from '../../types/walls';

jest.setTimeout(30000);

const runId = randomUUID().slice(0, 8);
const WALL = 'A wall or a shut door is in the way.';
const G = 50;
let server: WsTestServer;
let campaignId: string;
let mapId: string;
let gmId: string;
let playerId: string;
let gm: ClientSocket;
let player: ClientSocket;

/** A segment in squares from the map's top left. */
const seg = (x1: number, y1: number, x2: number, y2: number, type: WallType = 'wall', extra: Partial<WallSegment> = {}): WallSegment =>
  ({ id: randomUUID(), x1: x1 * G, y1: y1 * G, x2: x2 * G, y2: y2 * G, type, ...extra });
/** A wall on the line x = 5 from edge to edge, but for the square of row 5 (rows count up from the foot), where this stands. */
const split = (...inRow5: WallSegment[]) => [seg(5, 0, 5, 14), ...inRow5, seg(5, 15, 5, 20)];
const inRow5 = (type: WallType, extra: Partial<WallSegment> = {}) => seg(5, 14, 5, 15, type, extra);
const tok = (id: string, x: number, y: number, extra: Record<string, unknown> = {}) => ({
  id, name: id, imageUrl: '', position: { x, y }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
  conditions: [], metadata: {}, visible: true, controlledBy: playerId, characterId: null, type: 'player', ...extra,
});
const setMap = (walls: WallSegment[], tokens = [tok('hero', 4, 5)], extra: Record<string, unknown> = {}) => prisma.map.update({ where: { id: mapId }, data: {
  wallSegments: toJson(walls), tokens: toJson(tokens), lightingEnabled: true, globalIllumination: true, gridType: 'square', snapTokens: true, ...extra,
} });
const rules = (value: Record<string, unknown>) => prisma.campaign.update({ where: { id: campaignId }, data: { rules: toJson(value) } });
const positionOf = async (id: string) => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === id)?.position;

/** A drop: everything the mover is sent until the token stands (the token put back and then the refusal, or its own `token.moved`). */
async function dropped(socket: ClientSocket, tokenId: string, x: number, y: number, { carried = [], ...more }: { carried?: Array<[number, number]>; with?: unknown } = {}): Promise<Array<[string, unknown]>> {
  const heard: Array<[string, unknown]> = [];
  const listen = (event: string, data: unknown) => { if (event === 'error' || event === 'token.moved') heard.push([event, data]); };
  socket.onAny(listen);
  try {
    socket.emit('token.move.start', { tokenId, mapId });
    for (const [cx, cy] of carried) socket.emit('token.move', { tokenId, mapId, x: cx, y: cy });
    socket.emit('token.move.end', { tokenId, mapId, x, y, ...more });
    const done = () => heard.some(([e, d]) => e === 'error' || (e === 'token.moved' && (d as { tokenId: string; movedBy: unknown }).tokenId === tokenId && (d as { movedBy: unknown }).movedBy !== null));
    for (let i = 0; i < 200 && !done(); i++) await new Promise((r) => setTimeout(r, 25));
  } finally {
    socket.offAny(listen);
  }
  expect(heard.some(([e]) => e === 'token.moved')).toBe(true);
  return heard;
}
/** The refusal of a drop, or null where it stood. */
const drop = async (...args: Parameters<typeof dropped>): Promise<string | null> =>
  ((await dropped(...args)).find(([e]) => e === 'error')?.[1] as { message: string } | undefined)?.message ?? null;

beforeAll(async () => {
  [gmId, playerId] = (await Promise.all(['gm', 'player'].map((name) => createTestUser({ email: `walls-${name}-${runId}@test.mistwarden.local`, displayName: `Walls ${name}` })))).map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Walls ${runId}`, ownerId: gmId, vibeSettings: {}, status: 'ACTIVE', gameSystem: 'FIFTH_EDITION' } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: playerId, campaignId, role: 'PLAYER', characterIds: [] },
  ] });
  mapId = (await prisma.map.create({ data: {
    campaignId, name: 'Halls', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 20, gridSize: G, annotations: [], tokens: [], fogEnabled: false,
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
});

beforeEach(() => rules({}));

afterAll(async () => {
  gm?.disconnect();
  player?.disconnect();
  await server?.close();
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId] } } });
  await prisma.$disconnect();
});

describe('walls and the tokens players move', () => {
  it.each(['wall', 'window', 'door-closed'] as const)('a %s refuses a player\'s drop and puts the token back; the GM\'s stands', async (type) => {
    await setMap(split(inRow5(type)));
    expect(await dropped(player, 'hero', 7, 5)).toEqual([
      ['token.moved', { tokenId: 'hero', mapId, x: 4, y: 5, movedBy: null }], ['error', { message: WALL }],
    ]);
    expect(await positionOf('hero')).toEqual({ x: 4, y: 5 });
    expect(await drop(gm, 'hero', 7, 5)).toBeNull();
    expect(await positionOf('hero')).toEqual({ x: 7, y: 5 });
  });

  it('sends a player the very same at a secret door as at a wall, locked or only shut', async () => {
    await setMap(split(inRow5('wall')));
    const atWall = await dropped(player, 'hero', 7, 5);
    for (const type of ['door-closed', 'door-locked'] as const) {
      await setMap(split(inRow5(type, { secret: true, findDc: 15, lockDc: 15 })));
      expect(await dropped(player, 'hero', 7, 5)).toEqual(atWall);
    }
  });

  it('says the same at a locked door, seen or in the dark, and takes no short way round one', async () => {
    await setMap(split(inRow5('door-locked')));
    expect(await drop(player, 'hero', 7, 5)).toBe(WALL);
    await setMap(split(inRow5('door-locked')), [tok('hero', 1, 5)], { globalIllumination: false });
    expect(await drop(player, 'hero', 7, 5)).toBe(WALL);
    // The door alone, open ground beside it: as with the rule off.
    for (const on of [true, false]) {
      await rules({ wallsStopPlayers: on });
      await setMap([inRow5('door-locked')]);
      expect(await drop(player, 'hero', 5, 5)).toBe(WALL);
      expect(await drop(player, 'hero', 5, 5, { carried: [[4, 6], [4, 7], [5, 7], [5, 6]] })).toBeNull();
    }
  });

  it('lets a token through an open door, a gap, and a rough drag over a corner', async () => {
    await setMap(split(inRow5('door-open')));
    expect(await drop(player, 'hero', 7, 5)).toBeNull();
    // Slantwise over the gap's corner.
    await setMap(split(), [tok('hero', 3, 7)]);
    expect(await drop(player, 'hero', 7, 5)).toBeNull();
    // A short wall: round its end for an arrow key. A long one: only as the drag was carried.
    await setMap([seg(5, 13, 5, 15)]);
    expect(await drop(player, 'hero', 5, 5)).toBeNull();
    await setMap([seg(5, 8, 5, 20)]);
    expect(await drop(player, 'hero', 5, 5)).toBe(WALL);
    expect(await drop(player, 'hero', 5, 5, { carried: [[4, 12], [5, 12]] })).toBeNull();
  });

  it('refuses several tokens dropped together as one', async () => {
    const two = () => [tok('hero', 4, 5), tok('friend', 2, 9)];
    await setMap(split(), two());
    expect(await drop(player, 'hero', 7, 5, { with: [{ tokenId: 'friend', x: 6, y: 16 }] })).toBe(`friend: ${WALL}`);
    expect([await positionOf('hero'), await positionOf('friend')]).toEqual([{ x: 4, y: 5 }, { x: 2, y: 9 }]);
    expect(await drop(player, 'hero', 7, 5, { with: [{ tokenId: 'friend', x: 4, y: 9 }] })).toBeNull();
    expect([await positionOf('hero'), await positionOf('friend')]).toEqual([{ x: 7, y: 5 }, { x: 4, y: 9 }]);
  });

  it('stops a rider with its mount, and takes both through an open door', async () => {
    const pair = () => [tok('horse', 2, 5, { size: { width: 2, height: 2 } }), tok('hero', 2, 5, { mountedOn: 'horse' })];
    for (const dragged of ['hero', 'horse']) {
      await setMap(split(inRow5('wall')), pair());
      expect(await drop(player, dragged, 7, 5)).toBe(WALL);
      expect([await positionOf('hero'), await positionOf('horse')]).toEqual([{ x: 2, y: 5 }, { x: 2, y: 5 }]);
      await setMap(split(inRow5('door-open')), pair());
      expect(await drop(player, dragged, 7, 5)).toBeNull();
      expect([await positionOf('hero'), await positionOf('horse')]).toEqual([{ x: 7, y: 5 }, { x: 7, y: 5 }]);
    }
  });

  it('counts on hex maps and between squares', async () => {
    await setMap([seg(5, 0, 5, 20)], [tok('hero', 2, 5)], { gridType: 'hexPointy' });
    expect(await drop(player, 'hero', 8, 5)).toBe(WALL);
    await setMap([seg(5, 0, 5, 20)], [tok('hero', 3.3, 5.2)], { snapTokens: false });
    expect(await drop(player, 'hero', 4.7, 5.2)).toBe(WALL);
    expect(await drop(player, 'hero', 4.1, 6.3)).toBeNull();
  });

  it('stops a player\'s move over REST, not the GM\'s', async () => {
    await setMap(split(inRow5('wall')));
    const app = createTestApp();
    const put = async (name: string) => {
      const agent = request.agent(app);
      await agent.post('/api/auth/login').send({ email: `walls-${name}-${runId}@test.mistwarden.local`, password: TEST_PASSWORD }).expect(200);
      return agent.put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/hero`).send({ position: { x: 7, y: 5 } });
    };
    const refused = await put('player');
    expect([refused.status, refused.body]).toEqual([403, { error: 'Forbidden', message: WALL }]);
    expect(await positionOf('hero')).toEqual({ x: 4, y: 5 });
    expect((await put('gm')).status).toBe(200);
  });

  it('stops a player getting on a mount behind a wall or a locked door, with no position sent; not the GM, nor one beside it', async () => {
    const app = createTestApp();
    const agents = Object.fromEntries(await Promise.all(['gm', 'player'].map(async (name) => {
      const agent = request.agent(app);
      await agent.post('/api/auth/login').send({ email: `walls-${name}-${runId}@test.mistwarden.local`, password: TEST_PASSWORD }).expect(200);
      return [name, agent] as const;
    })));
    const mount = (who: 'gm' | 'player', body: Record<string, unknown> = {}) => agents[who].put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/hero`).send({ mountedOn: 'horse', ...body });
    const pair = (x: number, more: Record<string, unknown> = {}) => [tok('hero', 4, 5, more), tok('horse', x, 5, { size: { width: 2, height: 2 } }), tok('mule', 3, 5)];
    for (const type of ['wall', 'door-locked'] as const) {
      await setMap(split(inRow5(type)), pair(7));
      // A position beside itself does not take the mount's place.
      for (const body of [{}, { position: { x: 4, y: 5 } }]) expect([(await mount('player', body)).status, (await mount('player', body)).body.message]).toEqual([403, WALL]);
      expect(await positionOf('hero')).toEqual({ x: 4, y: 5 });
      // One that rides another is judged by its own way too.
      await setMap(split(inRow5(type)), pair(7, { mountedOn: 'mule', position: { x: 3, y: 5 } }));
      expect((await mount('player')).body.message).toBe(WALL);
      expect((await mount('gm')).status).toBe(200);
      await setMap(split(inRow5(type)), pair(2));
      expect((await mount('player')).status).toBe(200);
      expect(await positionOf('hero')).toEqual({ x: 2, y: 5 });
    }
    // With the rule off a wall stops nobody, a locked door still does.
    await rules({ wallsStopPlayers: false });
    await setMap(split(inRow5('door-locked')), pair(7));
    expect((await mount('player')).body.message).toBe(WALL);
    await setMap(split(inRow5('wall')), pair(7));
    expect((await mount('player')).status).toBe(200);
  });

  it('does not count with the rule off, nor without dynamic lighting', async () => {
    await setMap(split(inRow5('wall')));
    await rules({ wallsStopPlayers: false });
    expect(await drop(player, 'hero', 7, 5)).toBeNull();
    await rules({});
    await setMap(split(inRow5('wall')), undefined, { lightingEnabled: false });
    expect(await drop(player, 'hero', 7, 5)).toBeNull();
  });

  it('does not stop a teleport: a player\'s Misty Step through a window', async () => {
    await setMap(split(inRow5('window')));
    const answer = await new Promise((resolve) => { player.emit('token.teleport', { tokenId: 'hero', mapId, to: { x: 7, y: 5 }, spell: 'Misty Step' }, resolve); });
    expect(answer).toMatchObject({ ok: true });
    expect(await positionOf('hero')).toEqual({ x: 7, y: 5 });
  });

  it('stops a token on the spirit layer at a locked door alone, with the rule on and off', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { spiritLayerEnabled: true } });
    try {
      for (const on of [true, false]) {
        await rules({ wallsStopPlayers: on });
        await setMap(split(inRow5('wall')), [tok('hero', 4, 5, { layer: 'spirit' })]);
        expect(await drop(player, 'hero', 7, 5)).toBeNull();
        await setMap(split(inRow5('door-locked')), [tok('hero', 4, 5, { layer: 'spirit' })]);
        expect(await drop(player, 'hero', 7, 5)).toBe(WALL);
      }
    } finally {
      await prisma.campaign.update({ where: { id: campaignId }, data: { spiritLayerEnabled: false } });
    }
  });

  it('takes a large token into a corridor one square wide and out again', async () => {
    await setMap([seg(5, 14, 15, 14), seg(5, 15, 15, 15)], [tok('hero', 2, 5, { size: { width: 2, height: 2 } })]);
    expect(await drop(player, 'hero', 8, 5)).toBeNull();
    expect(await drop(player, 'hero', 16, 5)).toBeNull();
    expect(await positionOf('hero')).toEqual({ x: 16, y: 5 });
  });

  it('works out nothing more at one kind of wall or door than at another', async () => {
    const sight = jest.spyOn(spiritLayer, 'playerSightOnLitMap');
    try {
      const work = async (wall: WallSegment) => {
        await setMap(split(wall), [tok('hero', 1, 5)], { globalIllumination: false });
        sight.mockClear();
        expect(await drop(player, 'hero', 7, 5)).toBe(WALL);
        return sight.mock.calls.length;
      };
      const atWall = await work(inRow5('wall'));
      for (const type of ['door-closed', 'door-locked'] as const) {
        expect(await work(inRow5(type))).toBe(atWall);
        expect(await work(inRow5(type, { secret: true }))).toBe(atWall);
      }
    } finally {
      sight.mockRestore();
    }
  });
});
