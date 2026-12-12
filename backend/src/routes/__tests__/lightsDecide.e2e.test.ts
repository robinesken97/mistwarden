/**
 * A time-of-day period may say "lights decide": while it is in force, Global
 * light is off on every map, so a player is sent only what lights and
 * darkvision show them. The map's own setting stays as stored. Each place the
 * server works out a player's sight is checked here on a map whose Global
 * light is on: opening the map, reconnecting, a token moved and dragged, a
 * wall changed, a door, the initiative order, and the switch itself. A
 * period without the flag changes nothing, whatever its name.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Socket } from 'socket.io-client';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { createWsTestServer, expectNoEvent, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { toJson } from '../../utils/prisma-json';
import { clearState } from '../../websocket/initiativeState';

jest.setTimeout(30000);

const app = createTestApp();
let server: WsTestServer;
let gmId: string;
let playerId: string;
let campaignId: string;
let mapId: string;
let goblinCharacterId: string;
let gm: ReturnType<typeof request.agent>;
let playerAgent: ReturnType<typeof request.agent>;
let gmCookie: string;
let playerCookie: string;

const token = (id: string, x: number, y: number, controlledBy: string | null, fields: Record<string, unknown> = {}) => ({
  id, name: id, imageUrl: '', position: { x, y }, size: { width: 1, height: 1 }, layer: 'token', visible: true,
  controlledBy, rotation: 0, conditions: [], metadata: {}, type: controlledBy ? 'player' : 'npc', sightRadius: 0, ...fields,
});

// 50 px squares on a 20 by 20 map, rows counted from the bottom: the hero at
// (2, 2) is centred at (125, 875), the goblin at (8, 2) at (425, 875), in
// plain line of sight. A closed door above the hero, out of that line.
const DOOR = { id: randomUUID(), x1: 100, y1: 750, x2: 150, y2: 750, type: 'door-closed' };

const period = (name: string, extra: Record<string, unknown> = {}) => ({ name, hue: '#FFFFFF', filter: 'brightness(1.0) saturate(1.0)', audio: null, ...extra });
const PERIODS = [period('day'), period('dark', { picture: 'night', lightsDecide: true }), period('night', { picture: 'night' })];

/** The campaign's time of day, set directly, as a page would find it on opening. */
async function timeOfDay(currentVibe: string | null, periods: unknown[] = PERIODS) {
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentVibe, vibeSettings: toJson({ enabled: true, periods }) } });
}

async function resetMap() {
  await prisma.map.update({
    where: { id: mapId },
    data: {
      globalIllumination: true, lightingEnabled: true, fogEnabled: false, lights: toJson([]), wallSegments: toJson([DOOR]),
      tokens: toJson([token('hero', 2, 2, playerId), token('goblin', 8, 2, null, { characterId: goblinCharacterId })]),
    },
  });
}

/** The ids of the tokens a member is sent on opening the map. */
async function opened(agent: ReturnType<typeof request.agent>) {
  const res = await agent.get(`/api/campaigns/${campaignId}/maps/${mapId}`);
  expect(res.status).toBe(200);
  return { ids: (res.body.map.tokens as { id: string }[]).map((t) => t.id).sort(), globalIllumination: res.body.map.globalIllumination };
}

/** The next map.changed the socket gets, as token ids. */
function nextMap(client: Socket, ms = 4000): Promise<string[]> {
  return waitForEvent<{ mapData: { tokens: { id: string }[] } }>(client, 'map.changed', ms).then((e) => e.mapData.tokens.map((t) => t.id).sort());
}

beforeAll(async () => {
  const stamp = randomUUID().slice(0, 8);
  const gmUser = await createTestUser({ email: `lights-dm-${stamp}@test.mistwarden.local`, displayName: 'GM' });
  const playerUser = await createTestUser({ email: `lights-p-${stamp}@test.mistwarden.local`, displayName: 'Player' });
  gmId = gmUser.id;
  playerId = playerUser.id;
  campaignId = (await createTestCampaign(gmId, { name: `Lights decide ${stamp}` })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: gmId, campaignId, role: 'GM', characterIds: [] },
      { userId: playerId, campaignId, role: 'PLAYER', characterIds: [] },
    ],
  });
  goblinCharacterId = (await prisma.character.create({ data: { userId: gmId, campaignId, name: 'Goblin sheet', data: {} } })).id;
  mapId = (await prisma.map.create({
    data: {
      campaignId, name: 'Open field', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x',
      width: 20, height: 20, gridSize: 50, annotations: [], lightingEnabled: true, globalIllumination: true,
      tokens: toJson([]), wallSegments: toJson([]), lights: toJson([]),
    },
  })).id;
  // A session under way, as at the table: players act on the map only then.
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId, status: 'ACTIVE' } });
  gm = request.agent(app);
  expect((await gm.post('/api/auth/login').send({ email: gmUser.email, password: TEST_PASSWORD })).status).toBe(200);
  playerAgent = request.agent(app);
  expect((await playerAgent.post('/api/auth/login').send({ email: playerUser.email, password: TEST_PASSWORD })).status).toBe(200);
  server = await createWsTestServer();
  gmCookie = await server.loginAs(gmId);
  playerCookie = await server.loginAs(playerId);
});

beforeEach(async () => {
  await resetMap();
  clearState(campaignId);
});

afterAll(async () => {
  clearState(campaignId);
  await server.close();
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await cleanupCampaigns([campaignId]);
  await cleanupUsers([gmId, playerId]);
  await prisma.$disconnect();
});

describe('while a period with lights decide is in force', () => {
  beforeEach(() => timeOfDay('dark'));

  it('sends a player opening the map only what they see, and keeps the map\'s own setting', async () => {
    expect(await opened(playerAgent)).toEqual({ ids: ['hero'], globalIllumination: true });
    expect((await opened(gm)).ids).toEqual(['goblin', 'hero']);
    expect((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).globalIllumination).toBe(true);
  });

  it('sends a reconnecting player the same', async () => {
    const first = await server.connectAndAuth(playerCookie, campaignId);
    first.disconnect();
    const again = await server.connectAndAuth(playerCookie, campaignId);
    expect((await opened(playerAgent)).ids).toEqual(['hero']);
    again.disconnect();
  });

  it('tells a player a moved creature in the dark is gone, not where it went', async () => {
    const player = await server.connectAndAuth(playerCookie, campaignId);
    const gmSocket = await server.connectAndAuth(gmCookie, campaignId);
    const noMove = expectNoEvent(player, 'token.moved', 1500);
    const gone = waitForEvent<{ tokenId: string }>(player, 'token:disappeared');
    gmSocket.emit('token.move.start', { tokenId: 'goblin', mapId });
    gmSocket.emit('token.move.end', { tokenId: 'goblin', mapId, x: 9, y: 2 });
    expect((await gone).tokenId).toBe('goblin');
    await noMove;
    player.disconnect();
    gmSocket.disconnect();
  });

  it('sends a player no frames of a creature dragged in the dark', async () => {
    const player = await server.connectAndAuth(playerCookie, campaignId);
    const gmSocket = await server.connectAndAuth(gmCookie, campaignId);
    const noFrames = expectNoEvent(player, 'token.moved', 1000);
    gmSocket.emit('token.move.start', { tokenId: 'goblin', mapId });
    for (const x of [9, 10, 11]) gmSocket.emit('token.move', { tokenId: 'goblin', mapId, x, y: 2 });
    await noFrames;
    gmSocket.emit('token.move.end', { tokenId: 'goblin', mapId, x: 11, y: 2 });
    await waitForEvent(gmSocket, 'token.moved');
    player.disconnect();
    gmSocket.disconnect();
  });

  it('sends a player only what they see once a wall changes in the dark', async () => {
    const player = await server.connectAndAuth(playerCookie, campaignId);
    const gmSocket = await server.connectAndAuth(gmCookie, campaignId);
    const after = nextMap(player);
    gmSocket.emit('wall:update', { mapId, segment: { ...DOOR, type: 'door-open' } });
    expect(await after).toEqual(['hero']);
    player.disconnect();
    gmSocket.disconnect();
  });

  it('refuses a player a door their token cannot make out in the dark', async () => {
    const player = await server.connectAndAuth(playerCookie, campaignId);
    const refused = waitForEvent<{ message: string }>(player, 'error');
    player.emit('wall:update', { mapId, segment: { ...DOOR, type: 'door-open' } });
    expect((await refused).message).toBe('You cannot see that door');
    player.disconnect();
  });

  it('names no character in the initiative order for a creature in the dark', async () => {
    const gmSocket = await server.connectAndAuth(gmCookie, campaignId);
    for (const tokenId of ['hero', 'goblin']) {
      const added = waitForEvent(gmSocket, 'initiative.state');
      gmSocket.emit('initiative.add', { tokenId, mapId });
      await added;
    }
    const player = await server.connectAndAuth(playerCookie, campaignId);
    const state = waitForEvent<{ combatants: { tokenId: string; characterId?: string | null }[] }>(player, 'initiative.state');
    player.emit('initiative.request_state');
    const goblin = (await state).combatants.find((c) => c.tokenId === 'goblin');
    expect(goblin).toBeDefined();
    expect(goblin?.characterId ?? null).toBeNull();
    player.disconnect();
    gmSocket.disconnect();
  });
});

it('lets a player open that door by day', async () => {
  await timeOfDay('day');
  const player = await server.connectAndAuth(playerCookie, campaignId);
  const opened = waitForEvent<{ segment: { type: string } }>(player, 'wall:updated');
  // The server re-sends the map SIGHT_RESEND_MS after a door a player can see opens. Taken here, or it
  // would land on the next test's socket as a stray map.changed.
  const resent = nextMap(player);
  player.emit('wall:update', { mapId, segment: { ...DOOR, type: 'door-open' } });
  expect((await opened).segment.type).toBe('door-open');
  expect(await resent).toEqual(['goblin', 'hero']);
  player.disconnect();
});

describe('switching the time of day', () => {
  it('sends players what they see right after the switch, and all of it again by day', async () => {
    await timeOfDay('day');
    const player = await server.connectAndAuth(playerCookie, campaignId);
    const dark = nextMap(player);
    expect((await gm.put(`/api/campaigns/${campaignId}/vibe/current`).send({ period: 'dark' })).status).toBe(200);
    expect(await dark).toEqual(['hero']);

    const day = nextMap(player);
    expect((await gm.put(`/api/campaigns/${campaignId}/vibe/current`).send({ period: 'day' })).status).toBe(200);
    expect(await day).toEqual(['goblin', 'hero']);
    expect(await opened(playerAgent)).toEqual({ ids: ['goblin', 'hero'], globalIllumination: true });
    expect((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).globalIllumination).toBe(true);
    player.disconnect();
  });

  it('changes nothing for a period named night without the flag', async () => {
    await timeOfDay('day');
    const player = await server.connectAndAuth(playerCookie, campaignId);
    const nothing = expectNoEvent(player, 'map.changed', 1000);
    expect((await gm.put(`/api/campaigns/${campaignId}/vibe/current`).send({ period: 'night' })).status).toBe(200);
    await nothing;
    expect((await opened(playerAgent)).ids).toEqual(['goblin', 'hero']);
    player.disconnect();
  });
});

describe('saving the periods', () => {
  it('re-sends players their sight when the period in force gets the flag, and again when it is deleted', async () => {
    await timeOfDay('night');
    const player = await server.connectAndAuth(playerCookie, campaignId);

    const ticked = nextMap(player);
    const withFlag = [period('day'), period('night', { picture: 'night', lightsDecide: true })];
    expect((await gm.put(`/api/campaigns/${campaignId}/vibe`).send({ vibeSettings: { enabled: true, periods: withFlag } })).status).toBe(200);
    expect(await ticked).toEqual(['hero']);
    const stored = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } });
    expect((stored.vibeSettings as { periods: { name: string; lightsDecide?: boolean }[] }).periods.find((p) => p.name === 'night')?.lightsDecide).toBe(true);

    const removed = nextMap(player);
    expect((await gm.put(`/api/campaigns/${campaignId}/vibe`).send({ vibeSettings: { enabled: true, periods: [period('day')] } })).status).toBe(200);
    expect(await removed).toEqual(['goblin', 'hero']);
    player.disconnect();
  });

  it('sends nothing when a period not in force gets the flag', async () => {
    await timeOfDay('day');
    const player = await server.connectAndAuth(playerCookie, campaignId);
    const nothing = expectNoEvent(player, 'map.changed', 1000);
    const periods = [period('day'), period('night', { lightsDecide: true })];
    expect((await gm.put(`/api/campaigns/${campaignId}/vibe`).send({ vibeSettings: { enabled: true, periods } })).status).toBe(200);
    await nothing;
    player.disconnect();
  });
});
