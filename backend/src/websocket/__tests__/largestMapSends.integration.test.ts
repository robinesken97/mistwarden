/**
 * What the live table takes of fog and explored ground on the largest map,
 * 500 by 500 squares.
 *
 * The server reads no message longer than MAX_SOCKET_MESSAGE_BYTES, which
 * the web client sends a fog box longer than one message in parts under,
 * and takes a report of at most MAX_EXPLORATION_REPORT_NUMBERS numbers of
 * explored ground, which it sends a larger sight in. Here a message of exactly the
 * limit is read and one byte longer is not, and the whole map's explored
 * ground, in reports of the most numbers one may hold, is all remembered.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import { prisma } from '../../config/database';
import { createWsTestServer, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { MAP_LIMITS, MAX_EXPLORATION_REPORT_NUMBERS, MAX_SOCKET_MESSAGE_BYTES } from '../../validators/mapLimits';
import { partsIn, type SeenState } from '../../__tests__/helpers/exploredParts';
import { memoryFrame, partRaster } from '../../utils/exploredParts';

jest.setTimeout(30000);

const runId = randomUUID().slice(0, 8);
const SIDE = MAP_LIMITS.maxSide;
const FRAME = memoryFrame({ width: SIDE, height: SIDE, gridSize: MAP_LIMITS.minGridSize });

let server: WsTestServer;
let gmId: string;
let playerId: string;
let campaignId: string;
let mapId: string;
let gmCookie: string;
let playerCookie: string;

/** A message's length in bytes as the server reads it: the packet types, then the event and its payload as JSON. */
const messageBytes = (event: string, payload: unknown) => Buffer.byteLength(`42${JSON.stringify([event, payload])}`);

/**
 * A reveal of distinct squares whose fog:operation message is exactly
 * `bytes` long: six-digit squares, and as many five-digit ones in their
 * place as it takes to come out even.
 */
function revealOfLength(bytes: number): { mapId: string; operation: { op: 'reveal'; cells: number[] } } {
  const empty = messageBytes('fog:operation', { mapId, operation: { op: 'reveal', cells: [] } });
  // Each six-digit square takes seven bytes with its comma, less one comma.
  const room = bytes - empty + 1;
  const count = Math.ceil(room / 7);
  const shorter = count * 7 - room;
  const cells = Array.from({ length: count }, (_, i) => (i < shorter ? 10000 + i : 100000 + i));
  return { mapId, operation: { op: 'reveal', cells } };
}

/** The squares the map's stored fog has revealed. */
async function revealedCount(): Promise<number> {
  const map = await prisma.map.findUniqueOrThrow({ where: { id: mapId }, select: { fogData: true } });
  return ((map.fogData as { revealed?: boolean[] } | null)?.revealed ?? []).filter(Boolean).length;
}

beforeAll(async () => {
  const [gm, player] = await Promise.all(
    ['dm', 'player'].map((name) =>
      prisma.user.create({ data: { email: `largestsends-${name}-${runId}@test.mistwarden.local`, passwordHash: 'not-used-by-socket-auth', displayName: `Largest ${name}` } })
    )
  );
  gmId = gm.id;
  playerId = player.id;
  const campaign = await prisma.campaign.create({ data: { name: `Largest sends ${runId}`, ownerId: gmId, vibeSettings: {} } });
  campaignId = campaign.id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: gmId, campaignId, role: 'GM', characterIds: [] },
      { userId: playerId, campaignId, role: 'PLAYER', characterIds: [] },
    ],
  });
  const map = await prisma.map.create({
    data: {
      campaignId, name: 'The Wastes', imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none',
      width: SIDE, height: SIDE, gridSize: MAP_LIMITS.minGridSize, tokens: [], annotations: [],
      fogEnabled: true, lightingEnabled: true, explorationEnabled: true,
    },
  });
  mapId = map.id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  [gmCookie, playerCookie] = await Promise.all([server.loginAs(gmId), server.loginAs(playerId)]);
});

afterAll(async () => {
  await server?.close();
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.mapExploration.deleteMany({ where: { mapId } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId] } } });
  await prisma.$disconnect();
});

describe('a fog operation on the largest map', () => {
  it('is not read one byte past the message limit: the connection closes and nothing is stored', async () => {
    const gm = await server.connectAndAuth(gmCookie, campaignId);
    const message = revealOfLength(MAX_SOCKET_MESSAGE_BYTES + 1);
    expect(messageBytes('fog:operation', message)).toBe(MAX_SOCKET_MESSAGE_BYTES + 1);
    const closed = waitForEvent<string>(gm, 'disconnect');

    gm.emit('fog:operation', message);

    await closed;
    expect(await revealedCount()).toBe(0);
  });

  it('is read and stored at exactly the message limit', async () => {
    const gm = await server.connectAndAuth(gmCookie, campaignId);
    const message = revealOfLength(MAX_SOCKET_MESSAGE_BYTES);
    expect(messageBytes('fog:operation', message)).toBe(MAX_SOCKET_MESSAGE_BYTES);
    const stored = waitForEvent<{ mapId: string }>(gm, 'fog:updated', 10000);

    gm.emit('fog:operation', message);

    expect((await stored).mapId).toBe(mapId);
    expect(await revealedCount()).toBe(message.operation.cells.length);
    gm.disconnect();
  });
});

describe("a player's explored ground on the largest map", () => {
  // Every 40th part of the map, so that saying so takes ten full reports.
  it('is all remembered from reports of the most numbers one may hold', async () => {
    const player = await server.connectAndAuth(playerCookie, campaignId);
    const raster = partRaster({ width: MAP_LIMITS.maxSide, height: MAP_LIMITS.maxSide });
    const every = Array.from({ length: (raster.cols * raster.rows) / 40 }, (_, i) => i * 40);
    const seen = new Set<number>();
    const whole = new Promise<void>((resolve) => {
      player.on('exploration:state', (state: SeenState) => {
        for (const part of partsIn(state)) seen.add(part);
        if (seen.size === every.length) resolve();
      });
    });

    const each = MAX_EXPLORATION_REPORT_NUMBERS / 2;
    for (let start = 0; start < every.length; start += each) {
      const report = { mapId, frame: FRAME, runs: every.slice(start, start + each).flatMap((part, i) => [i === 0 ? part : 39, 1]) };
      expect(messageBytes('exploration:reveal', report)).toBeLessThanOrEqual(MAX_SOCKET_MESSAGE_BYTES);
      player.emit('exploration:reveal', report);
    }

    await whole;
    expect([...seen].sort((x, y) => x - y)).toEqual(every);
    player.disconnect();
  });

  // The ceiling counts every tab of a player together: four tabs or devices
  // seeing the whole map at once in 13 reports each, as when the GM turns
  // Global Illumination on over many small rooms, send 52 in a second. A
  // dropped report's ground is never sent again. Each report here names
  // ground of its own, so that a dropped one shows.
  it("remembers every report of four tabs' sights sent in the same second", async () => {
    await new Promise((resolve) => setTimeout(resolve, 1100)); // a fresh second for the ceiling
    await prisma.mapExploration.deleteMany({ where: { mapId } });
    const tabs = await Promise.all(Array.from({ length: 4 }, () => server.connectAndAuth(playerCookie, campaignId)));
    const parts = 13;
    const PART = 1000;
    const total = tabs.length * parts * PART;
    let latest = 0;
    const settled = new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, 4000);
      tabs[0].on('exploration:state', (state: SeenState) => {
        latest += partsIn(state).length;
        if (latest === total) { clearTimeout(timer); resolve(); }
      });
    });

    tabs.forEach((tab, t) => {
      for (let part = 0; part < parts; part += 1) {
        const from = (t * parts + part) * PART;
        tab.emit('exploration:reveal', { mapId, frame: FRAME, runs: [from, PART] });
      }
    });

    await settled;
    expect(latest).toBe(total);
    for (const tab of tabs) tab.disconnect();
  });
});
