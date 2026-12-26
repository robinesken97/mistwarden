// Added for Mistwarden on 2026-12-18.
/**
 * An area that follows a token is sent to a player only with that token
 * (services/mapAreas.ts followSentTo): placed, asked for, and sent again as
 * the token moves. The GM gets every one. An area that follows nobody, or a
 * token the player is sent, reaches them as before. A token hidden after its
 * area was sent takes the area off the player's list as the map is sent
 * again (broadcastMapData), and a later move of it sends them nothing.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { toJson } from '../../utils/prisma-json';
import { followSentTo, resendAreas } from '../../services/mapAreas';
import { broadcastMapData } from '../shared';
import { getSocketInstance } from '../utils';

jest.setTimeout(30000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string;
let playerId: string;
let campaignId: string;
let mapId: string;
let gm: ClientSocket;
let player: ClientSocket;
const open: ClientSocket[] = [];

type Answer = { ok: boolean; error?: string; id?: string };
type State = { mapId: string; areas: Array<{ id: string }> };
const call = (socket: ClientSocket, event: string, payload: unknown) => new Promise<Answer>((resolve) => { socket.emit(event, payload, resolve); });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const hero = `hero-${runId}`;
const lurker = `lurker-${runId}`;
const tok = (id: string, x: number, y: number, extra: Record<string, unknown> = {}) => ({
  id, name: id, imageUrl: '', position: { x, y }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
  conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', ...extra,
});
const place = (area: Record<string, unknown>) =>
  call(gm, 'area:add', { mapId, area: { shape: 'sphere', anchorX: 500, anchorY: 500, sizeFt: 15, exact: true, element: 'none', effect: 'slowed', ...area } });
/** What `socket` is sent for `areas:request`. */
async function asked(socket: ClientSocket): Promise<string[]> {
  const state = waitForEvent<State>(socket, 'areas:state');
  socket.emit('areas:request', { mapId });
  return (await state).areas.map((a) => a.id);
}
/** The `area:added` events `socket` gets while `act` runs, and a short while after. */
async function addedDuring(socket: ClientSocket, act: () => Promise<unknown>): Promise<string[]> {
  const got: string[] = [];
  const on = (e: { area: { id: string } }) => got.push(e.area.id);
  socket.on('area:added', on);
  await act();
  await sleep(300);
  socket.off('area:added', on);
  return got;
}
/** Move a token as the GM drags it; the follow hook runs after the move is told. */
async function move(tokenId: string, x: number, y: number): Promise<void> {
  const moved = waitForEvent(gm, 'token.moved');
  gm.emit('token.move.start', { tokenId, mapId });
  gm.emit('token.move.end', { tokenId, mapId, x, y });
  await moved;
}
const setLurker = (visible: boolean) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([
  tok(hero, 2, 2, { controlledBy: playerId, type: 'player' }),
  tok(lurker, 10, 10, { disposition: 'hostile', visible }),
]) } });

beforeAll(async () => {
  const users = await Promise.all(['gm', 'player'].map((name) =>
    prisma.user.create({ data: { email: `follow-${name}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `Follow ${name}` } })));
  [gmId, playerId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Follow ${runId}`, ownerId: gmId, vibeSettings: {}, status: 'ACTIVE', gameSystem: 'FIFTH_EDITION' } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: playerId, campaignId, role: 'PLAYER', characterIds: [] },
  ] });
  mapId = (await prisma.map.create({ data: {
    campaignId, name: 'Crypt', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 20, gridSize: 50, fogEnabled: false, annotations: [], tokens: [],
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
  open.push(gm, player);
});

beforeEach(async () => {
  await prisma.mapArea.deleteMany({ where: { mapId } });
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await setLurker(false);
});

afterAll(async () => {
  for (const socket of open) socket.disconnect();
  await server?.close();
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.mapArea.deleteMany({ where: { mapId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.campaignMembership.deleteMany({ where: { campaignId } });
  await prisma.campaign.delete({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId] } } });
});

describe('an area that follows a token, for a player', () => {
  it('is not sent with a token the player is not sent (a hidden one), neither placed nor asked for; the GM gets it', async () => {
    let id = '';
    const toPlayer = await addedDuring(player, async () => { id = (await place({ followTokenId: lurker })).id!; });
    expect(id).not.toBe('');
    expect(toPlayer).toEqual([]);
    expect(await asked(player)).toEqual([]);
    expect(await asked(gm)).toEqual([id]);
  });

  it('is sent once the token is: the areas sent again show it', async () => {
    const { id } = await place({ followTokenId: lurker });
    await setLurker(true);
    const state = waitForEvent<State>(player, 'areas:state');
    await resendAreas(campaignId, mapId);
    expect((await state).areas.map((a) => a.id)).toEqual([id]);
    expect(await asked(player)).toEqual([id]);
  });

  it('is sent with a token the player is sent, and one that follows nobody always', async () => {
    const toPlayer = await addedDuring(player, async () => {
      await place({ followTokenId: hero });
      await place({});
    });
    expect(toPlayer).toHaveLength(2);
    expect(await asked(player)).toHaveLength(2);
  });
});

describe('a token hidden after its area was sent', () => {
  it('takes the area off the player\'s list as the map is sent again, and a later move of it sends them nothing', async () => {
    await setLurker(true);
    let id = '';
    expect(await addedDuring(player, async () => { id = (await place({ followTokenId: lurker })).id!; })).toEqual([id]);
    // The GM hides it: the map goes out again (as the token routes send it), and the areas with it.
    const map = await setLurker(false);
    const state = waitForEvent<State>(player, 'areas:state');
    await broadcastMapData(getSocketInstance(), campaignId, map);
    expect((await state).areas.map((a) => a.id)).toEqual([]);
    // It moves on: the area follows it on the GM's list, and the player gets no area at all.
    const states: State[] = [];
    const onState = (e: State) => states.push(e);
    player.on('areas:state', onState);
    const added = await addedDuring(player, () => move(lurker, 12, 12));
    await sleep(300);
    player.off('areas:state', onState);
    expect(added).toEqual([]);
    expect(states.flatMap((st) => st.areas.map((a) => a.id))).toEqual([]);
    expect(await asked(player)).toEqual([]);
    expect(await asked(gm)).toEqual([id]);
  });
});

describe('the area sends #406 added (area.move)', () => {
  it('resend through the follow filter: a moved sphere reaches the player, a hidden token\'s following area does not', async () => {
    const hidden = (await place({ followTokenId: lurker })).id!;
    const sphere = (await place({ label: 'Flaming Sphere', sizeFt: 5, anchorX: 125, anchorY: 125, followTokenId: undefined })).id!;
    // area.move refuses an area that follows a token (services/areaMove.ts), so it never moves one itself.
    expect(await call(gm, 'area.move', { mapId, areaId: hidden, to: { x: 300, y: 300 } })).toMatchObject({ ok: false, error: 'This area follows its token.' });
    const state = waitForEvent<State>(player, 'areas:state');
    expect(await call(gm, 'area.move', { mapId, areaId: sphere, to: { x: 225, y: 125 } })).toMatchObject({ ok: true });
    expect((await state).areas.map((a) => a.id)).toEqual([sphere]);
    expect((await asked(gm)).sort()).toEqual([hidden, sphere].sort());
  });

  it('token.push of a hidden token sends the player nothing of the area that follows it; the GM still has it', async () => {
    const hidden = (await place({ followTokenId: lurker })).id!;
    const states: State[] = [];
    const onState = (e: State) => states.push(e);
    const gmStates: State[] = [];
    const onGmState = (e: State) => gmStates.push(e);
    player.on('areas:state', onState);
    gm.on('areas:state', onGmState);
    let answer: Answer = { ok: false };
    const added = await addedDuring(player, async () => { answer = await call(gm, 'token.push', { mapId, tokenId: lurker, fromTokenId: hero, feet: 10, direction: 'away' }); });
    player.off('areas:state', onState);
    gm.off('areas:state', onGmState);
    expect(answer).toMatchObject({ ok: true });
    // The push sent the areas again (the follow hook ran), so the player's empty list is the filter's doing.
    expect(gmStates.some((st) => st.areas.some((a) => a.id === hidden))).toBe(true);
    expect(added).toEqual([]);
    expect(states.flatMap((st) => st.areas.map((a) => a.id))).toEqual([]);
    expect(await asked(player)).toEqual([]);
    expect(await asked(gm)).toEqual([hidden]);
  });
});

describe('followSentTo', () => {
  const sight = new Map([['u1', new Set(['t1'])]]);
  it('sends the GM every area, and an area that follows nobody to anyone', () => {
    expect(followSentTo('GM', 'g', { followTokenId: 't2' }, null)).toBe(true);
    expect(followSentTo('PLAYER', 'u1', { followTokenId: null }, null)).toBe(true);
  });
  it('sends anyone else a following area only with its token', () => {
    expect(followSentTo('PLAYER', 'u1', { followTokenId: 't1' }, sight)).toBe(true);
    expect(followSentTo('PLAYER', 'u1', { followTokenId: 't2' }, sight)).toBe(false);
    expect(followSentTo('SPECTATOR', 'u2', { followTokenId: 't1' }, sight)).toBe(false);
    expect(followSentTo('PLAYER', undefined, { followTokenId: 't1' }, sight)).toBe(false);
  });
});
