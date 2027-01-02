// Added for Mistwarden on 2027-01-01.
/**
 * `map.changed` leaves out the walls and lights a page holds already, where the page said it keeps them (`authenticate`
 * `keepsWalls`), and only then. Filled in as the web client does (frontend services/socket.ts fillKeptWalls), every map is the
 * very one a page that never said so is sent, through walls, doors, a secret door locked and found, lights and another map;
 * and a map without walls tells a player nothing of what the DM did to a door.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket } from 'socket.io-client';
import { createTestUser } from '../../__tests__/helpers/db';
import { createWsTestServer, type WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { prisma } from '../../config/database';
import { toJson } from '../../utils/prisma-json';
import { broadcastMapData } from '../shared';

jest.setTimeout(20000);

type Sent = { mapId: string; mapData: Record<string, unknown> & { id: string } };
const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let campaignId: string;
let userIds: string[];
let maps: string[];
const pages: Record<string, Socket> = {};

const wall = (id: string, x: number, type = 'wall', extra = {}) => ({ id, x1: x, y1: 0, x2: x, y2: 500, type, ...extra });
const light = (id: string, enabled: boolean) => ({ id, x: 100, y: 100, brightRadius: 2, dimRadius: 4, color: '#ffcc66', enabled });
const WALLS = [wall('a', 300), wall('door', 400, 'door-closed'), wall('secret', 600, 'door-closed', { secret: true, findDc: 15 })];
const LIGHTS = [light('on', true), light('off', false)];

beforeAll(async () => {
  const users = await Promise.all(['gm', 'keeps', 'plain'].map((name) => createTestUser({ email: `kept-${name}-${runId}@test.mistwarden.local`, displayName: `Kept ${name}` })));
  userIds = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Kept ${runId}`, ownerId: userIds[0], vibeSettings: {}, status: 'ACTIVE' } })).id;
  await prisma.campaignMembership.createMany({ data: userIds.map((userId, i) => ({ userId, campaignId, role: i === 0 ? 'GM' as const : 'PLAYER' as const, characterIds: [] })) });
  maps = (await Promise.all(['One', 'Two'].map((name) => prisma.map.create({ data: {
    campaignId, name, imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 20, gridSize: 50, annotations: [], tokens: toJson([]),
    lightingEnabled: true, fogEnabled: false, wallSegments: toJson(WALLS), lights: toJson(LIGHTS),
  } })))).map((m) => m.id);
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: maps[0] } });
  server = await createWsTestServer();
  const join = async (page: string, userId: string, keepsWalls?: boolean) => {
    const socket = await server.connectClient(await server.loginAs(userId));
    await new Promise((done) => { socket.once('authenticated', done); socket.emit('authenticate', { campaignId, ...(keepsWalls !== undefined && { keepsWalls }) }); });
    pages[page] = socket;
  };
  await join('gm', userIds[0]);
  await join('gmKeeps', userIds[0], true);
  // Two pages of one player, so both are sent the same but for what one keeps.
  await join('player', userIds[1]);
  await join('playerKeeps', userIds[1], true);
  await join('notTrue', userIds[2], 'yes' as never);
});

afterAll(async () => {
  Object.values(pages).forEach((s) => s.disconnect());
  await server?.close();
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
});

/** Change the map shown, send it, and give what each page was sent. */
async function sendAfter(change: object = {}, mapId = maps[0]): Promise<Record<string, Sent['mapData']>> {
  await prisma.map.update({ where: { id: mapId }, data: change });
  const heard = Object.entries(pages).map(([page, socket]) => new Promise<[string, Sent['mapData']]>((done) => { socket.once('map.changed', (sent: Sent) => done([page, sent.mapData])); }));
  await broadcastMapData(server.io, campaignId, { id: mapId });
  return Object.fromEntries(await Promise.all(heard));
}
const carries = (map: Record<string, unknown>) => ['wallSegments', 'lights'].filter((field) => field in map);

describe('a page that keeps the walls', () => {
  it('is sent them once, then only as they change, and makes of it the map everyone else is sent', async () => {
    const kept: Record<string, Record<string, unknown>> = {};
    const steps: Array<[string, () => Promise<Record<string, Sent['mapData']>>, { player: string[]; gm: string[] }]> = [
      ['the first', () => sendAfter(), { player: ['wallSegments', 'lights'], gm: ['wallSegments', 'lights'] }],
      ['nothing of them changed', () => sendAfter({ name: 'Renamed' }), { player: [], gm: [] }],
      ['a door opened', () => sendAfter({ wallSegments: toJson([WALLS[0], { ...WALLS[1], type: 'door-open' }, WALLS[2]]) }), { player: ['wallSegments'], gm: ['wallSegments'] }],
      ['shut again', () => sendAfter({ wallSegments: toJson(WALLS) }), { player: ['wallSegments'], gm: ['wallSegments'] }],
      // To a player the door is as it was, and their map says nothing else.
      ['locked by the DM', () => sendAfter({ wallSegments: toJson([WALLS[0], { ...WALLS[1], type: 'door-locked', lockDc: 15 }, WALLS[2]]) }), { player: [], gm: ['wallSegments'] }],
      ['a DC on the secret door', () => sendAfter({ wallSegments: toJson([WALLS[0], WALLS[1], { ...WALLS[2], findDc: 20 }]) }), { player: [], gm: ['wallSegments'] }],
      ['the secret door found', () => sendAfter({ wallSegments: toJson([WALLS[0], WALLS[1], wall('secret', 600, 'door-closed')]) }), { player: ['wallSegments'], gm: ['wallSegments'] }],
      ['a light that is off, moved', () => sendAfter({ lights: toJson([LIGHTS[0], { ...LIGHTS[1], x: 300 }]) }), { player: [], gm: ['lights'] }],
      ['and lit', () => sendAfter({ lights: toJson([LIGHTS[0], { ...LIGHTS[1], x: 300, enabled: true }]) }), { player: ['lights'], gm: ['lights'] }],
      ['another map', async () => { await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: maps[1] } }); return sendAfter({}, maps[1]); }, { player: ['wallSegments', 'lights'], gm: ['wallSegments', 'lights'] }],
      ['and back', async () => { await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: maps[0] } }); return sendAfter(); }, { player: ['wallSegments', 'lights'], gm: ['wallSegments', 'lights'] }],
    ];
    for (const [what, step, expected] of steps) {
      const sent = await step();
      expect([what, carries(sent.playerKeeps), carries(sent.gmKeeps)]).toEqual([what, expected.player, expected.gm]);
      for (const [page, whole] of [['playerKeeps', sent.player], ['gmKeeps', sent.gm]] as const) {
        const map = { ...sent[page] };
        for (const field of ['wallSegments', 'lights']) if (!(field in map)) map[field] = kept[page][field];
        kept[page] = map;
        expect(map).toEqual(whole);
      }
      expect(carries(sent.notTrue)).toEqual(['wallSegments', 'lights']);
    }
  });

  it('is sent them whole on a new connection', async () => {
    await sendAfter();
    const again = await server.connectClient(await server.loginAs(userIds[1]));
    await new Promise((done) => { again.once('authenticated', done); again.emit('authenticate', { campaignId, keepsWalls: true }); });
    const before = pages.playerKeeps;
    pages.playerKeeps = again;
    expect(carries((await sendAfter()).playerKeeps)).toEqual(['wallSegments', 'lights']);
    before.disconnect();
  });
});
