// Added for Mistwarden on 2026-12-25.
/**
 * Fog on a lit map, over the socket: an area with effect `heavilyObscured` (Fog Cloud, Cloudkill) hides the creatures in
 * it and past it from the players (utils/visibilityRule.ts), and each change of it reaches them at once: placed, removed,
 * cleared, run out, following a token. One the DM keeps to themselves sends the players nothing, and nor does a creature
 * that moves inside the cloud.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { readTokens, toJson } from '../../utils/prisma-json';
import { tokenCentre } from '../../utils/tokenCentre';
import { passAreaTime } from '../../services/areaZones';
import { getSocketInstance } from '../utils';
import * as shared from '../shared';

jest.setTimeout(30000);

const runId = randomUUID().slice(0, 8);
const app = createTestApp();
const FRAME = { width: 20, height: 20, gridSize: 50, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0 };
let server: WsTestServer;
let gmId: string;
let playerId: string;
let campaignId: string;
let mapId: string;
let gm: ClientSocket;
let player: ClientSocket;
/** Everything the player's socket was sent since the last clear. */
let heard: Array<[string, unknown]> = [];
/** The tokens the player's page holds, kept as the page keeps them. */
let page = new Set<string>();

const centre = (x: number, y: number) => tokenCentre({ position: { x, y }, size: { width: 1, height: 1 } }, FRAME);
const tok = (id: string, x: number, y: number, extra: Record<string, unknown> = {}) => ({
  id, name: id, imageUrl: '', position: { x, y }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
  conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', disposition: 'hostile', ...extra,
});
type Answer = { ok: boolean; id?: string; error?: string };
const call = (socket: ClientSocket, event: string, payload: unknown) => new Promise<Answer>((resolve) => { socket.emit(event, payload, resolve); });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** Longer than a burst of sight changes waits (shared.ts SIGHT_RESEND_MS). */
const settle = () => sleep(500);
async function until(check: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 100; i++) { if (check()) return; await sleep(30); }
  throw new Error(`timed out waiting for ${what}: the page holds ${[...page].join(', ')}`);
}
const holds = (...ids: string[]) => until(() => page.size === ids.length && ids.every((id) => page.has(id)), `the page to hold ${ids.join(', ')}`);
/** A 15 ft cloud (3 squares) about the square (10, 10). */
const fog = (over: Record<string, unknown> = {}) => {
  const { x, y } = centre(10, 10);
  return call(gm, 'area:add', { mapId, area: { shape: 'sphere', sizeFt: 15, anchorX: x, anchorY: y, exact: true, element: 'none', label: 'Fog Cloud', effect: 'heavilyObscured', ...over } });
};
const drop = async (socket: ClientSocket, tokenId: string, x: number, y: number) => {
  socket.emit('token.move.start', { tokenId, mapId });
  socket.emit('token.move.end', { tokenId, mapId, x, y });
  for (let i = 0; i < 100; i++) {
    const at = readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === tokenId)?.position;
    if (at?.x === x && at.y === y) return settle();
    await sleep(30);
  }
  throw new Error(`${tokenId} never moved`);
};

beforeAll(async () => {
  jest.spyOn(shared, 'withinCeiling').mockReturnValue(true);
  gmId = (await createTestUser({ email: `fog-gm-${runId}@test.mistwarden.local`, displayName: 'Fog gm' })).id;
  playerId = (await createTestUser({ email: `fog-p-${runId}@test.mistwarden.local`, displayName: 'Fog player' })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Fog ${runId}`, ownerId: gmId, vibeSettings: {}, status: 'ACTIVE', gameSystem: 'FIFTH_EDITION' } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] }, { userId: playerId, campaignId, role: 'PLAYER', characterIds: [] },
  ] });
  mapId = (await prisma.map.create({ data: {
    campaignId, name: 'Moor', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 20, gridSize: 50, annotations: [], tokens: toJson([]),
    lightingEnabled: true, globalIllumination: true,
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
  player.onAny((event: string, p: Record<string, unknown>) => {
    heard.push([event, p]);
    if (event === 'map.changed') page = new Set((p.mapData as { tokens: Array<{ id: string }> }).tokens.map((t) => t.id));
    if (event === 'token:appeared') page.add((p.token as { id: string }).id);
    if (event === 'token:disappeared') page.delete(p.tokenId as string);
  });
});

// In the bright light: the player's scout, a goblin in the cloud's place, an ogre past it and a wolf short of it.
const place = (...more: unknown[]) => [tok('scout', 2, 10, { controlledBy: playerId, type: 'player', disposition: null }), tok('goblin', 10, 10), tok('ogre', 16, 10), tok('wolf', 5, 10), ...more];
const setUp = async (...more: unknown[]) => {
  await prisma.mapArea.deleteMany({ where: { mapId } });
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(place(...more)) } });
  await settle();
  heard = [];
  gm.emit('map.change', { mapId });
  await until(() => heard.some(([e]) => e === 'map.changed'), 'the map');
  await holds('scout', 'goblin', 'ogre', 'wolf');
  heard = [];
};
beforeEach(() => setUp());

afterAll(async () => {
  gm?.disconnect();
  player?.disconnect();
  await server?.close();
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.message.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId] } } });
  await prisma.$disconnect();
});

describe('a fog area that comes and goes', () => {
  it('placed, it takes what is in it and past it off the player\'s page; removed, both are back', async () => {
    const { ok, id } = await fog();
    expect(ok).toBe(true);
    await holds('scout', 'wolf');
    expect(await call(gm, 'area:remove', { mapId, areaId: id })).toMatchObject({ ok: true });
    await holds('scout', 'goblin', 'ogre', 'wolf');
  });

  it('cleared with the other areas, both are back', async () => {
    await fog();
    await holds('scout', 'wolf');
    expect(await call(gm, 'area:clear', { mapId })).toMatchObject({ ok: true });
    await holds('scout', 'goblin', 'ogre', 'wolf');
  });

  it('run out, both are back', async () => {
    await fog({ remainingRounds: 10 });
    await holds('scout', 'wolf');
    await passAreaTime(getSocketInstance(), campaignId, 1);
    await holds('scout', 'goblin', 'ogre', 'wolf');
  });

  it('placed smaller in its stead, it hides less', async () => {
    const { id } = await fog({ sizeFt: 30, anchorX: centre(10, 10).x - 100 });
    await holds('scout');
    await call(gm, 'area:remove', { mapId, areaId: id });
    await fog({ sizeFt: 5, anchorY: centre(10, 10).y - 100 });
    await holds('scout', 'goblin', 'ogre', 'wolf');
  });

  it('following a token, it hides its carrier and moves with it', async () => {
    await fog({ followTokenId: 'goblin' });
    await holds('scout', 'wolf');
    await drop(gm, 'goblin', 10, 17);
    await holds('scout', 'ogre', 'wolf');
  });
});

describe('what tells nobody of it', () => {
  it('a fog area for the DM alone, placed, carried and removed, sends the player nothing', async () => {
    await setUp(tok('lurker', 14, 3, { visible: false }));
    const { ok, id } = await fog({ audience: 'GM' });
    const carried = await fog({ audience: 'GM', followTokenId: 'lurker' });
    expect([ok, carried.ok]).toEqual([true, true]);
    await drop(gm, 'lurker', 10, 12);
    await call(gm, 'area:remove', { mapId, areaId: id });
    await call(gm, 'area:clear', { mapId });
    await settle();
    expect(heard).toEqual([]);
    expect([...page].sort()).toEqual(['goblin', 'ogre', 'scout', 'wolf']);
  });

  it('a creature that moves inside the cloud, a torch in its hand or not', async () => {
    await setUp();
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(place().map((t) => ((t as { id: string }).id === 'ogre' ? { ...(t as object), light: { enabled: true, brightRadius: 4, dimRadius: 8, color: '#ffffff' } } : t))) } });
    await fog();
    await holds('scout', 'wolf');
    await settle();
    heard = [];
    await drop(gm, 'goblin', 11, 10);
    await drop(gm, 'ogre', 10, 9);
    expect(heard).toEqual([]);
  });

  it('the player\'s own move names only what left their page', async () => {
    await fog();
    await holds('scout', 'wolf');
    await settle();
    heard = [];
    await drop(player, 'scout', 2, 11);
    expect(JSON.stringify(heard)).not.toMatch(/goblin|ogre/);
    // Up beside the cloud's far side, its line to the ogre is free; back again, the ogre alone is told gone.
    await drop(gm, 'scout', 13, 16);
    await holds('scout', 'wolf', 'ogre');
    heard = [];
    await drop(gm, 'scout', 2, 10);
    expect(heard.filter(([e]) => e === 'token:disappeared').map(([, p]) => (p as { tokenId: string }).tokenId)).toEqual(['ogre']);
  });
});

describe('a creature carried in and out', () => {
  it('leaves the page at the cloud\'s edge as it is dragged, and stays gone when dropped inside', async () => {
    await fog();
    await holds('scout', 'wolf');
    await settle();
    heard = [];
    gm.emit('token.move.start', { tokenId: 'wolf', mapId });
    for (const x of [6, 7, 8, 9]) { gm.emit('token.move', { tokenId: 'wolf', mapId, x, y: 10 }); await sleep(80); }
    await holds('scout');
    gm.emit('token.move.end', { tokenId: 'wolf', mapId, x: 9, y: 10 });
    await settle();
    expect([...page]).toEqual(['scout']);
    const frames = heard.filter(([e]) => e === 'token.moved').map(([, p]) => (p as { x: number }).x);
    expect(Math.max(...frames)).toBeLessThan(8);
    // Out again on the near side: it is back.
    await drop(gm, 'wolf', 5, 10);
    await holds('scout', 'wolf');
  });
});

describe('the API', () => {
  it('names none of the hidden in the map, nor in the answer to the player\'s own move', async () => {
    await fog();
    await holds('scout', 'wolf');
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ email: `fog-p-${runId}@test.mistwarden.local`, password: TEST_PASSWORD })).status).toBe(200);
    const read = await agent.get(`/api/campaigns/${campaignId}/maps/${mapId}`).expect(200);
    const moved = await agent.put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/scout`).send({ position: { x: 2, y: 11 } });
    expect(moved.status).toBe(200);
    for (const body of [read.body, moved.body]) {
      expect(JSON.stringify(body)).toContain('wolf');
      expect(JSON.stringify(body)).not.toMatch(/goblin|ogre/);
    }
  });
});
