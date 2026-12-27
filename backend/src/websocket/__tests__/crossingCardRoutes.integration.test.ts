// Added for Mistwarden on 2026-12-20.
/**
 * A crossing card (services/areaTriggers.ts) over the routes that take a creature off the map or the order, and Resolve
 * racing a turn change.
 *
 * - Deleting a token drops the card of a creature that left, and a turn that begins because a combatant left the order
 *   (the token route, a map's delete) drops the other creatures' cards of the turn before.
 * - Resolve on a crossing card of a turn gone by is refused as "no longer waiting", never answered ok with nothing dealt.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupCampaigns, cleanupUsers, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { readTokens, toJson } from '../../utils/prisma-json';
import { tokenCentre } from '../../utils/tokenCentre';
import { clearState, setState, type CombatantEntry } from '../initiativeState';
import type { TriggerFiredEvent } from '../../services/areaTriggers';

jest.setTimeout(30000);

const app = createTestApp();
const runId = randomUUID().slice(0, 8);
const FRAME = { width: 20, height: 20, gridSize: 50, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0 };
const goblin = `goblin-${runId}`;
const orc = `orc-${runId}`;
const tok = (id: string, x: number, y: number) => ({
  id, name: id, imageUrl: '', position: { x, y }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
  conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', hp: { current: 60, max: 60, temp: 0 },
});
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

let server: WsTestServer;
let gmId: string;
let campaignId: string;
let mapId: string;
let gm: ClientSocket;
let rest: ReturnType<typeof request.agent>;
const heard: { fired: TriggerFiredEvent[]; closed: Array<{ id: string; choice: string }> } = { fired: [], closed: [] };

const combatant = (tokenId: string, onMap: string = mapId): CombatantEntry => ({
  tokenId, mapId: onMap, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: 'npc', disposition: null, characterId: null,
});
const fightOn = (current: string, orcMap: string = mapId) => setState(campaignId, {
  active: true, round: 1, currentTokenId: current, combatants: [combatant(goblin), combatant(orc, orcMap)], turnId: randomUUID(), turnsBegun: { [current]: 1 },
});
async function eventually<T>(read: () => Promise<T> | T, ok: (value: T) => boolean): Promise<T> {
  for (let i = 0; i < 100; i += 1) {
    const value = await read();
    if (ok(value)) return value;
    await sleep(50);
  }
  throw new Error(`never held: ${JSON.stringify(await read())}`);
}
const cardRows = () => prisma.triggerCard.findMany({ where: { campaignId } });
/** The goblin dragged across Moonbeam in the given fight: no path, so its crossing is a card. */
async function crossing(current: string, orcMap: string = mapId): Promise<TriggerFiredEvent> {
  fightOn(current, orcMap);
  const before = heard.fired.length;
  gm.emit('token.move.start', { tokenId: goblin, mapId });
  gm.emit('token.move.end', { tokenId: goblin, mapId, x: 14, y: 10 });
  await eventually(() => heard.fired.length, (n) => n > before);
  return heard.fired[before];
}

beforeAll(async () => {
  const user = await createTestUser({ email: `crossroutes-${runId}@test.mistwarden.local`, displayName: 'GM' });
  gmId = user.id;
  campaignId = (await createTestCampaign(gmId, { name: `Crossing routes ${runId}` })).id;
  await prisma.campaignMembership.create({ data: { userId: gmId, campaignId, role: 'GM', characterIds: [] } });
  mapId = (await prisma.map.create({ data: {
    campaignId, name: 'Crypt', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 20, gridSize: 50, annotations: [], tokens: [],
  } })).id;
  // Without the movement rule no way is known, and only then is a crossing asked about.
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId, status: 'ACTIVE', automation: { effects: 'suggest', movement: 'manual' } } });
  rest = request.agent(app);
  expect((await rest.post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  gm.on('trigger.fired', (e: TriggerFiredEvent) => { heard.fired.push(e); });
  gm.on('trigger.resolved', (e: { id: string; choice: string }) => { heard.closed.push(e); });
});

beforeEach(async () => {
  heard.fired.length = 0;
  heard.closed.length = 0;
  await prisma.triggerCard.deleteMany({ where: { campaignId } });
  await prisma.mapArea.deleteMany({ where: { mapId } });
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([tok(goblin, 6, 10), tok(orc, 2, 2)]) } });
  const { x, y } = tokenCentre({ position: { x: 10, y: 10 }, size: { width: 1, height: 1 } }, FRAME);
  await prisma.mapArea.create({ data: {
    mapId, authorId: gmId, kind: 'area', shape: 'sphere', anchorX: x, anchorY: y, sizeFt: 5, exact: true, element: 'none', effect: 'damage',
    label: 'Moonbeam', damage: '2d10', damageType: 'radiant', saveAbility: 'wis', saveDc: 30, audience: 'ALL',
  } });
});

afterEach(() => clearState(campaignId));

afterAll(async () => {
  gm.disconnect();
  await server.close();
  await prisma.triggerCard.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await cleanupCampaigns([campaignId]);
  await cleanupUsers([gmId]);
  await prisma.$disconnect();
});

const tokenRoute = (id: string) => `/api/campaigns/${campaignId}/maps/${mapId}/tokens/${id}`;
const goblinHp = async () => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === goblin)?.hp?.current;

describe('a crossing card and the routes that take a creature away', () => {
  it('drops with its creature when the token is deleted, and the DM pages close it', async () => {
    const card = await crossing(goblin);
    expect(await cardRows()).toHaveLength(1);
    expect((await rest.delete(tokenRoute(goblin))).status).toBe(200);
    await eventually(() => heard.closed, (c) => c.length >= 1);
    expect(heard.closed).toEqual([expect.objectContaining({ id: card.id, choice: 'skip' })]);
    expect(await cardRows()).toEqual([]);
  });

  it('drops the other creatures\' cards when the deletion hands the turn on', async () => {
    // The orc's turn; the goblin crosses in it. Deleting the orc passes the turn to the goblin: a new turn, so the card of the old one goes.
    const card = await crossing(orc);
    expect((await rest.delete(tokenRoute(orc))).status).toBe(200);
    await eventually(() => heard.closed, (c) => c.length >= 1);
    expect(heard.closed).toEqual([expect.objectContaining({ id: card.id, choice: 'skip' })]);
    expect(await cardRows()).toEqual([]);
  });

  it('drops them when a map\'s deletion takes the current combatant out of the order', async () => {
    const other = (await prisma.map.create({ data: {
      campaignId, name: 'Elsewhere', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 20, gridSize: 50, annotations: [], tokens: [],
    } })).id;
    const card = await crossing(orc, other);
    expect((await rest.delete(`/api/campaigns/${campaignId}/maps/${other}`)).status).toBe(200);
    await eventually(() => heard.closed, (c) => c.length >= 1);
    expect(heard.closed.map((c) => c.id)).toEqual([card.id]);
    expect(await cardRows()).toEqual([]);
  });
});

describe('Resolve on a crossing card of a turn gone by', () => {
  it('is refused as no longer waiting, not answered ok with nothing dealt', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto', movement: 'manual' } } });
    const card = await crossing(goblin);
    // The turn changed and the sweep has not run yet (a Resolve a few milliseconds after the change).
    fightOn(goblin);
    const answer = await new Promise<{ ok: boolean; error?: string }>((resolve) => { gm.emit('trigger.resolve', { id: card.id, choice: 'resolve' }, resolve); });
    expect(answer).toEqual({ ok: false, error: 'That trigger is no longer waiting' });
    expect(await goblinHp()).toBe(60);
    // The other DM pages are told to close it; this one closes itself from the refusal.
    await eventually(() => heard.closed, (c) => c.length >= 1);
    expect(heard.closed).toEqual([expect.objectContaining({ id: card.id, choice: 'skip' })]);
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'suggest', movement: 'manual' } } });
  });
});
