/**
 * Explored memory over the socket: what each player has seen of a map.
 *
 * Per user, per map, in parts of the grid's squares. A reveal is stored,
 * bounds checked and what was new in it echoed to that user; another player's memory is their own; the
 * GM can read a player's (for Player Preview) and can forget everyone's. The
 * server never consults this table when deciding which tokens to send, so a
 * forged reveal shows a player nothing they were not already given.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import { prisma } from '../../config/database';
import {
  createWsTestServer,
  expectNoEvent,
  waitForEvent,
  WsTestServer,
} from '../../__tests__/helpers/websocket-test-server';
import { partsHeld, partsIn, sees, type SeenState } from '../../__tests__/helpers/exploredParts';
import { readMemory } from '../../utils/exploredMemory';

jest.setTimeout(20000);

const runId = randomUUID().slice(0, 8);
const email = (name: string) => `explore-${name}-${runId}@test.mistwarden.local`;

let server: WsTestServer;
let gmId: string;
let p1Id: string;
let p2Id: string;
let specId: string;
let campaignId: string;
let mapId: string;
let gmCookie: string;
let p1Cookie: string;
let p2Cookie: string;
let specCookie: string;

type StateEvent = SeenState;
/** The map is 10 by 10 squares, so 80 by 80 parts. */
const MAP = { width: 10, height: 10 };


beforeAll(async () => {
  const [gm, p1, p2, spec] = await Promise.all(
    ['dm', 'p1', 'p2', 'spec'].map((name) =>
      prisma.user.create({ data: { email: email(name), passwordHash: 'not-used-by-socket-auth', displayName: `Explore ${name}` } })
    )
  );
  gmId = gm.id; p1Id = p1.id; p2Id = p2.id; specId = spec.id;
  const campaign = await prisma.campaign.create({ data: { name: `Explore ${runId}`, ownerId: gmId, vibeSettings: {} } });
  campaignId = campaign.id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: gmId, campaignId, role: 'GM', characterIds: [] },
      { userId: p1Id, campaignId, role: 'PLAYER', characterIds: [] },
      { userId: p2Id, campaignId, role: 'PLAYER', characterIds: [] },
      { userId: specId, campaignId, role: 'SPECTATOR', characterIds: [] },
    ],
  });
  const map = await prisma.map.create({
    data: {
      campaignId, name: 'Explore Map', imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none',
      width: 10, height: 10, gridSize: 50, tokens: [
        { id: 'mine', name: 'mine', imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', visible: true, controlledBy: p1Id, rotation: 0, conditions: [], metadata: {}, sightRadius: 0 },
        { id: 'npc', name: 'npc', imageUrl: '', position: { x: 8, y: 8 }, size: { width: 1, height: 1 }, layer: 'token', visible: true, controlledBy: null, rotation: 0, conditions: [], metadata: {} },
      ], annotations: [], lightingEnabled: true, globalIllumination: false, explorationEnabled: true,
    },
  });
  mapId = map.id;
  // The campaign is showing this map: a player is answered about the current map only.
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  [gmCookie, p1Cookie, p2Cookie, specCookie] = await Promise.all([server.loginAs(gmId), server.loginAs(p1Id), server.loginAs(p2Id), server.loginAs(specId)]);
});

afterAll(async () => {
  await server?.close();
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, p1Id, p2Id, specId] } } });
  await prisma.$disconnect();
});

beforeEach(async () => {
  await prisma.mapExploration.deleteMany({ where: { mapId } });
  await prisma.map.update({ where: { id: mapId }, data: { explorationEnabled: true } });
});

describe('exploration:reveal', () => {
  it('stores the parts, unions later reveals, and echoes only what was new', async () => {
    const p1 = await server.connectAndAuth(p1Cookie, campaignId);

    const first = waitForEvent<StateEvent>(p1, 'exploration:state');
    p1.emit('exploration:reveal', { mapId, ...sees(MAP, [0, 1, 2]) });
    expect(partsIn(await first)).toEqual([0, 1, 2]);

    const second = waitForEvent<StateEvent>(p1, 'exploration:state');
    p1.emit('exploration:reveal', { mapId, ...sees(MAP, [2, 5]) });
    const echoed = await second;
    expect(partsIn(echoed)).toEqual([5]);
    expect(echoed.whole).toBe(false);

    const row = await prisma.mapExploration.findUniqueOrThrow({ where: { mapId_userId: { mapId, userId: p1Id } } });
    expect(row.explored).toEqual({ cols: 80, rows: 80, bits: expect.any(String) });
    expect(partsHeld(readMemory({ ...MAP, gridSize: 50, gridOffsetX: 0, gridOffsetY: 0 }, row.explored))).toEqual([0, 1, 2, 5]);
    p1.disconnect();
  });

  it('ignores parts outside the map, and a report of another raster', async () => {
    const p1 = await server.connectAndAuth(p1Cookie, campaignId);
    const state = waitForEvent<StateEvent>(p1, 'exploration:state');
    p1.emit('exploration:reveal', { mapId, ...sees({ width: 11, height: 10 }, [7]) });
    p1.emit('exploration:reveal', { mapId, cols: 80, rows: 80, runs: [3, 1, 6000, 3000] });
    expect(partsIn(await state)).toEqual([3, ...Array.from({ length: 6400 - 6004 }, (_, i) => 6004 + i)]);
    p1.disconnect();
  });

  // The page reports on its own, and a report can cross the GM turning
  // memory off; an error would land in the player's dice panel.
  it('is dropped quietly while explored memory is off for the map', async () => {
    await prisma.map.update({ where: { id: mapId }, data: { explorationEnabled: false } });
    const p1 = await server.connectAndAuth(p1Cookie, campaignId);
    const quiet = expectNoEvent(p1, 'error', 500);
    p1.emit('exploration:reveal', { mapId, ...sees(MAP, [0]) });
    await quiet;
    expect(await prisma.mapExploration.count({ where: { mapId } })).toBe(0);
    p1.disconnect();
  });

  // A page left open across the update that brought the parts reports squares.
  it('drops the old form of a report quietly', async () => {
    const p1 = await server.connectAndAuth(p1Cookie, campaignId);
    const quiet = expectNoEvent(p1, 'error', 500);
    p1.emit('exploration:reveal', { mapId, cells: [0, 1, 12] });
    await quiet;
    expect(await prisma.mapExploration.count({ where: { mapId } })).toBe(0);
    p1.disconnect();
  });

  it('drops a flood silently', async () => {
    const p1 = await server.connectAndAuth(p1Cookie, campaignId);
    const states: StateEvent[] = [];
    p1.on('exploration:state', (d: StateEvent) => states.push(d));
    for (let i = 0; i < 15; i++) p1.emit('exploration:reveal', { mapId, ...sees(MAP, [i]) });
    await new Promise((r) => setTimeout(r, 700));
    expect(states.length).toBeGreaterThan(0);
    expect(states.length).toBeLessThanOrEqual(10);
    p1.disconnect();
    // The ceiling is counted per user, not per socket, so let the window pass
    // before the next case opens a fresh socket for the same player.
    await new Promise((resolve) => setTimeout(resolve, 1100));
  });

  it('never makes the server send a token: exploring the square an unseen token stands on shows nothing', async () => {
    const p1 = await server.connectAndAuth(p1Cookie, campaignId);
    // The npc at (8,8) is dark to p1 (no light, no darkvision). Its square is
    // in column 8 of the second row from the top: 8 by 8 parts from (64, 8).
    const square = Array.from({ length: 64 }, (_, i) => (8 + (i >> 3)) * 80 + 64 + (i & 7));
    const nothing = expectNoEvent(p1, 'token:appeared', 500);
    const state = waitForEvent<StateEvent>(p1, 'exploration:state');
    p1.emit('exploration:reveal', { mapId, ...sees(MAP, square) });
    expect(partsIn(await state)).toEqual(square);
    await nothing;
    p1.disconnect();
  });
});

describe('exploration:reveal, seen by the DM and on a player\'s behalf', () => {
  it('reaches a DM socket previewing that player as the player\'s memory grows', async () => {
    const p1 = await server.connectAndAuth(p1Cookie, campaignId);
    const gm = await server.connectAndAuth(gmCookie, campaignId);
    // The preview asks for the player's memory by name when it starts.
    const opened = waitForEvent<StateEvent>(gm, 'exploration:state');
    gm.emit('exploration:request', { mapId, userId: p1Id });
    await opened;
    const seenByGm = waitForEvent<StateEvent>(gm, 'exploration:state');
    const echoed = waitForEvent<StateEvent>(p1, 'exploration:state');
    p1.emit('exploration:reveal', { mapId, ...sees(MAP, [2, 3]) });
    await echoed;
    const got = await seenByGm;
    expect(got.userId).toBe(p1Id);
    expect(partsIn(got)).toEqual([2, 3]);
    p1.disconnect();
    gm.disconnect();
  });

  // Closing the preview asks as nobody, which is how a GM socket stops
  // following the player it previewed.
  it('stops following a player once the DM asks as nobody', async () => {
    await new Promise((resolve) => setTimeout(resolve, 1100));
    const p1 = await server.connectAndAuth(p1Cookie, campaignId);
    const gm = await server.connectAndAuth(gmCookie, campaignId);
    const opened = waitForEvent(gm, 'exploration:state');
    gm.emit('exploration:request', { mapId, userId: p1Id });
    await opened;
    gm.emit('exploration:request', { mapId: '' });
    await new Promise((resolve) => setTimeout(resolve, 200));

    const quiet = expectNoEvent(gm, 'exploration:state', 600);
    const echoed = waitForEvent(p1, 'exploration:state');
    p1.emit('exploration:reveal', { mapId, ...sees(MAP, [5]) });
    await echoed;
    await quiet;
    p1.disconnect();
    gm.disconnect();
  });

  // Switching the preview between players quickly can run past the request
  // limit. The dropped request still names who the GM is now previewing, or
  // the socket went on following the previous player and never heard the
  // new one's memory grow.
  it('follows the player a DM previews even when the request for them is over the limit', async () => {
    await new Promise((resolve) => setTimeout(resolve, 1100));
    const p2 = await server.connectAndAuth(p2Cookie, campaignId);
    const gm = await server.connectAndAuth(gmCookie, campaignId);
    const states: Array<StateEvent> = [];
    gm.on('exploration:state', (d: StateEvent) => states.push(d));
    for (let i = 0; i < 5; i++) gm.emit('exploration:request', { mapId, userId: p1Id });
    gm.emit('exploration:request', { mapId, userId: p2Id });
    await new Promise((resolve) => setTimeout(resolve, 300));

    const echoed = waitForEvent<StateEvent>(p2, 'exploration:state');
    p2.emit('exploration:reveal', { mapId, ...sees(MAP, [4]) });
    await echoed;
    await new Promise((resolve) => setTimeout(resolve, 300));

    expect(states.some((d) => d.userId === p2Id && partsIn(d).includes(4))).toBe(true);
    p2.disconnect();
    gm.disconnect();
  });

  // A GM who is not previewing that player would throw it away.
  it("reaches no DM socket that is not previewing that player", async () => {
    const p1 = await server.connectAndAuth(p1Cookie, campaignId);
    const gm = await server.connectAndAuth(gmCookie, campaignId);
    const quiet = expectNoEvent(gm, 'exploration:state', 800);
    const echoed = waitForEvent<StateEvent>(p1, 'exploration:state');
    p1.emit('exploration:reveal', { mapId, ...sees(MAP, [4]) });
    await echoed;
    await quiet;
    p1.disconnect();
    gm.disconnect();
  });

  it('lets the DM record parts for a named player, who receives them', async () => {
    const p1 = await server.connectAndAuth(p1Cookie, campaignId);
    const gm = await server.connectAndAuth(gmCookie, campaignId);
    const theirs = waitForEvent<StateEvent>(p1, 'exploration:state');
    gm.emit('exploration:reveal', { mapId, ...sees(MAP, [4]), userId: p1Id });
    const got = await theirs;
    expect(got.userId).toBe(p1Id);
    expect(partsIn(got)).toEqual([4]);
    expect(await prisma.mapExploration.count({ where: { mapId, userId: p1Id } })).toBe(1);
    expect(await prisma.mapExploration.count({ where: { mapId, userId: gmId } })).toBe(0);
    p1.disconnect();
    gm.disconnect();
  });

  // The page reports as the GM only for the player Player Preview shows. A
  // report of the GM's own, which a script could direct at every map of the
  // campaign, would write and send a whole map's memory each time.
  it("takes no report of the DM's own memory, named or not, and sends nothing for it", async () => {
    const gm = await server.connectAndAuth(gmCookie, campaignId);
    const quiet = expectNoEvent(gm, 'exploration:state', 1500);
    gm.emit('exploration:reveal', { mapId, ...sees(MAP, [1, 2]) });
    gm.emit('exploration:reveal', { mapId, ...sees(MAP, [3]), userId: gmId });
    await quiet;
    expect(await prisma.mapExploration.count({ where: { mapId, userId: gmId } })).toBe(0);
    gm.disconnect();
  });

  it('refuses a player naming another user, and stores nothing', async () => {
    const p2 = await server.connectAndAuth(p2Cookie, campaignId);
    const denial = waitForEvent<{ message: string }>(p2, 'error');
    p2.emit('exploration:reveal', { mapId, ...sees(MAP, [1]), userId: p1Id });
    expect((await denial).message).toMatch(/own/);
    expect(await prisma.mapExploration.count({ where: { mapId } })).toBe(0);
    p2.disconnect();
  });

  it('refuses the DM naming someone who is not a member', async () => {
    const gm = await server.connectAndAuth(gmCookie, campaignId);
    const denial = waitForEvent<{ message: string }>(gm, 'error');
    gm.emit('exploration:reveal', { mapId, ...sees(MAP, [1]), userId: randomUUID() });
    expect((await denial).message).toMatch(/member/);
    expect(await prisma.mapExploration.count({ where: { mapId } })).toBe(0);
    gm.disconnect();
  });

  // A spectator is a non-GM like any other for memory: they may write only
  // their own, and are sent nobody else's.
  it("refuses a spectator naming another user, and shows them nobody's memory", async () => {
    const p1 = await server.connectAndAuth(p1Cookie, campaignId);
    const spectator = await server.connectAndAuth(specCookie, campaignId);
    const denial = waitForEvent<{ message: string }>(spectator, 'error');
    spectator.emit('exploration:reveal', { mapId, ...sees(MAP, [1]), userId: p1Id });
    expect((await denial).message).toMatch(/own/);
    expect(await prisma.mapExploration.count({ where: { mapId, userId: p1Id } })).toBe(0);

    const nothing = expectNoEvent(spectator, 'exploration:state', 400);
    const echoed = waitForEvent<StateEvent>(p1, 'exploration:state');
    p1.emit('exploration:reveal', { mapId, ...sees(MAP, [6]) });
    await echoed;
    await nothing;
    p1.disconnect();
    spectator.disconnect();
  });

  it('never shows one player another\'s memory', async () => {
    const p1 = await server.connectAndAuth(p1Cookie, campaignId);
    const p2 = await server.connectAndAuth(p2Cookie, campaignId);
    const nothing = expectNoEvent(p2, 'exploration:state', 400);
    const echoed = waitForEvent<StateEvent>(p1, 'exploration:state');
    p1.emit('exploration:reveal', { mapId, ...sees(MAP, [6]) });
    await echoed;
    await nothing;
    p1.disconnect();
    p2.disconnect();
  });
});

describe('exploration:request', () => {
  it('gives each player their own memory, and nothing of another\'s', async () => {
    const p1 = await server.connectAndAuth(p1Cookie, campaignId);
    const p2 = await server.connectAndAuth(p2Cookie, campaignId);
    const stored = waitForEvent<StateEvent>(p1, 'exploration:state');
    p1.emit('exploration:reveal', { mapId, ...sees(MAP, [7]) });
    await stored;

    const own = waitForEvent<StateEvent>(p2, 'exploration:state');
    p2.emit('exploration:request', { mapId, userId: p1Id }); // naming another user is ignored for a player
    expect(partsIn(await own)).toEqual([]);
    p1.disconnect();
    p2.disconnect();
  });

  it('lets the DM read a named player\'s memory', async () => {
    const p1 = await server.connectAndAuth(p1Cookie, campaignId);
    const gm = await server.connectAndAuth(gmCookie, campaignId);
    const stored = waitForEvent<StateEvent>(p1, 'exploration:state');
    p1.emit('exploration:reveal', { mapId, ...sees(MAP, [7, 8]) });
    await stored;

    const theirs = waitForEvent<StateEvent>(gm, 'exploration:state');
    gm.emit('exploration:request', { mapId, userId: p1Id });
    const got = await theirs;
    expect(got.userId).toBe(p1Id);
    expect(partsIn(got)).toEqual([7, 8]);
    p1.disconnect();
    gm.disconnect();
  });

  it('answers nothing while explored memory is off', async () => {
    await prisma.map.update({ where: { id: mapId }, data: { explorationEnabled: false } });
    const p1 = await server.connectAndAuth(p1Cookie, campaignId);
    const nothing = expectNoEvent(p1, 'exploration:state', 400);
    p1.emit('exploration:request', { mapId });
    await nothing;
    p1.disconnect();
  });
});

describe('memory stored before the raster', () => {
  it('is answered as its squares seen whole, and kept when more is seen', async () => {
    const revealed = Array.from({ length: 100 }, (_, i) => i === 11);
    await prisma.mapExploration.create({ data: { mapId, userId: p1Id, explored: { fogCols: 10, fogRows: 10, cellPx: 50, revealed } } });
    const square = Array.from({ length: 64 }, (_, i) => (8 + (i >> 3)) * 80 + 8 + (i & 7));
    const p1 = await server.connectAndAuth(p1Cookie, campaignId);
    let state = waitForEvent<StateEvent>(p1, 'exploration:state');
    p1.emit('exploration:request', { mapId });
    const answer = await state;
    expect(answer.whole).toBe(true);
    expect(partsIn(answer)).toEqual(square);

    state = waitForEvent<StateEvent>(p1, 'exploration:state');
    p1.emit('exploration:reveal', { mapId, ...sees(MAP, [0]) });
    expect(partsIn(await state)).toEqual([0]);
    p1.disconnect();

    // Asked again after a rejoin: both.
    const again = await server.connectAndAuth(p1Cookie, campaignId);
    state = waitForEvent<StateEvent>(again, 'exploration:state');
    again.emit('exploration:request', { mapId });
    expect(partsIn(await state)).toEqual([0, ...square]);
    again.disconnect();
  });
});

describe('exploration:reset', () => {
  it('lets the DM forget every player\'s memory, and tells the room', async () => {
    const p1 = await server.connectAndAuth(p1Cookie, campaignId);
    const gm = await server.connectAndAuth(gmCookie, campaignId);
    const stored = waitForEvent<StateEvent>(p1, 'exploration:state');
    p1.emit('exploration:reveal', { mapId, ...sees(MAP, [1]) });
    await stored;

    const cleared = waitForEvent<StateEvent>(p1, 'exploration:state');
    gm.emit('exploration:reset', { mapId });
    expect(partsIn(await cleared)).toEqual([]);
    expect(await prisma.mapExploration.count({ where: { mapId } })).toBe(0);
    p1.disconnect();
    gm.disconnect();
  });

  it('refuses a player', async () => {
    const p1 = await server.connectAndAuth(p1Cookie, campaignId);
    const denial = waitForEvent<{ message: string }>(p1, 'error');
    p1.emit('exploration:reset', { mapId });
    expect((await denial).message).toMatch(/DM/);
    p1.disconnect();
  });
});

// Mistwarden, 2026-12-06: what the GM's fog undo does to memory. Hiding
// squares again (a hide, or undoing a reveal) changes only the fog: what a
// player has seen stays remembered, under the fog, until Reset explored areas.
describe('fog hidden again', () => {
  it('leaves a player\'s explored memory as it was', async () => {
    await prisma.map.update({ where: { id: mapId }, data: { fogEnabled: true } });
    const gm = await server.connectAndAuth(gmCookie, campaignId);
    const p1 = await server.connectAndAuth(p1Cookie, campaignId);
    type Cells = { mapId: string; revealedCells: number[] };

    let fog = waitForEvent<Cells>(p1, 'fog:cells');
    gm.emit('fog:operation', { mapId, operation: { op: 'reveal', cells: [3, 4] } });
    expect((await fog).revealedCells).toEqual([3, 4]);
    const seen = waitForEvent<StateEvent>(p1, 'exploration:state');
    p1.emit('exploration:reveal', { mapId, ...sees(MAP, [3, 4]) });
    expect(partsIn(await seen)).toEqual([3, 4]);

    fog = waitForEvent<Cells>(p1, 'fog:cells');
    gm.emit('fog:operation', { mapId, operation: { op: 'hide', cells: [3, 4] } });
    expect((await fog).revealedCells).toEqual([]);

    const asked = waitForEvent<StateEvent>(p1, 'exploration:state');
    p1.emit('exploration:request', { mapId });
    expect(partsIn(await asked)).toEqual([3, 4]);
    gm.disconnect();
    p1.disconnect();
  });
});
