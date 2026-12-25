// Added for Mistwarden on 2026-12-18.
/**
 * The NPC sheet id a token does not name to a player (services/sheetHp.ts sheetIdsSentTo) stays out of the other
 * paths that carry it too, and comes and goes with what decides it:
 * - the REST map fetch and a player's token update answer with the tokens as the map sends them;
 * - `character.updated` with `tokensChanged` names the sheet only where its tokens may;
 * - `character.hp.updated { hp: null }` goes only to who was sent the hit points, never to who only saw the token;
 * - a changed NPC mark sends the map, the initiative order and the effects again, so the id appears or goes at once;
 * - the `effect.mark` answer names the creature as the row is sent to them.
 * Token state, token moves, the order and combat events themselves: npcSheetIdPrivacy.integration.test.ts.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { createWsTestServer, expectNoEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { toJson } from '../../utils/prisma-json';
import { srdSpellEffect } from '../../utils/rules/effects/srdSpells';
import { emitCharacterUpdated } from '../utils';
import { clearState, setState } from '../initiativeState';

jest.setTimeout(30000);

const app = createTestApp();
let server: WsTestServer;
let gmId: string;
let ownerId: string;
let otherId: string;
let campaignId: string;
let mapId: string;
let pcSheet: string;
let npcSheet: string;
let barSheet: string;
let gmAgent: request.Agent;
let ownerAgent: request.Agent;
let owner: ClientSocket;
let other: ClientSocket;

type Sent = { id: string; characterId?: string | null };
const sheet = () => toJson({ characterName: 'Sheet', hp: { current: 20, maximum: 20, temporary: 0 } });
const token = (id: string, x: number, extra: Record<string, unknown>) => ({
  id, name: id, imageUrl: '', position: { x, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', visible: true,
  rotation: 0, conditions: [], metadata: {}, controlledBy: null, hp: null, showHpBar: false, ...extra,
});
const tokens = () => [
  token('npc', 1, { characterId: npcSheet }),
  token('bar', 2, { characterId: barSheet, showHpBar: true }),
  token('pc', 3, { characterId: pcSheet, controlledBy: ownerId, type: 'player' }),
];
const idsOf = (list: Sent[]) => new Map(list.map((t) => [t.id, t.characterId ?? null]));

/** The first `event` on `socket` that `ok` accepts, from now on. */
function until<T>(socket: ClientSocket, event: string, ok: (payload: T) => boolean, ms = 5000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { socket.off(event, listen); reject(new Error(`no matching ${event}`)); }, ms);
    const listen = (payload: T) => {
      if (!ok(payload)) return;
      clearTimeout(timer);
      socket.off(event, listen);
      resolve(payload);
    };
    socket.on(event, listen);
  });
}
const call = (socket: ClientSocket, event: string, payload: unknown) =>
  new Promise<Record<string, unknown>>((resolve) => { socket.emit(event, payload, resolve); });

async function login(userId: string, email: string): Promise<request.Agent> {
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email, password: TEST_PASSWORD })).status).toBe(200);
  void userId;
  return agent;
}

beforeAll(async () => {
  const [gmUser, ownerUser, otherUser] = await Promise.all(['Gm', 'Owner', 'Other'].map((n) => createTestUser({ displayName: `NpcFollow ${n}` })));
  [gmId, ownerId, otherId] = [gmUser.id, ownerUser.id, otherUser.id];
  campaignId = (await prisma.campaign.create({ data: { name: 'NpcFollow', ownerId: gmId, vibeSettings: {} } })).id;
  const make = (userId: string, name: string, npc: boolean) =>
    prisma.character.create({ data: { userId, campaignId, name, gameSystem: 'FIFTH_EDITION', npc, data: sheet() } });
  pcSheet = (await make(ownerId, 'Aldra', false)).id;
  npcSheet = (await make(gmId, 'Vizier', true)).id;
  barSheet = (await make(gmId, 'Captain', true)).id;
  mapId = (await prisma.map.create({ data: {
    campaignId, name: 'Hall', imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none', width: 10, height: 10, gridSize: 50, fogEnabled: false,
    annotations: [], tokens: tokens(),
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [npcSheet, barSheet] },
    { userId: ownerId, campaignId, role: 'PLAYER', characterIds: [pcSheet] },
    { userId: otherId, campaignId, role: 'PLAYER', characterIds: [] },
  ] });
  server = await createWsTestServer();
  gmAgent = await login(gmId, gmUser.email);
  ownerAgent = await login(ownerId, ownerUser.email);
  owner = await server.connectAndAuth(await server.loginAs(ownerId), campaignId);
  other = await server.connectAndAuth(await server.loginAs(otherId), campaignId);
});

beforeEach(async () => {
  await prisma.map.update({ where: { id: mapId }, data: { tokens: tokens() } });
  await prisma.character.update({ where: { id: npcSheet }, data: { npc: true } });
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  clearState(campaignId);
});

afterAll(async () => {
  for (const socket of [owner, other]) socket?.disconnect();
  await server?.close();
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, ownerId, otherId] } } });
});

describe('the REST map routes', () => {
  it('GET: a player is sent an NPC token with null, a PC and a bar-on NPC with their ids; the GM every id', async () => {
    const asPlayer = await ownerAgent.get(`/api/campaigns/${campaignId}/maps/${mapId}`);
    expect(asPlayer.status).toBe(200);
    const forPlayer = idsOf(asPlayer.body.map.tokens);
    expect(forPlayer.get('npc')).toBeNull();
    expect(forPlayer.get('bar')).toBe(barSheet);
    expect(forPlayer.get('pc')).toBe(pcSheet);
    expect(JSON.stringify(asPlayer.body)).not.toContain(npcSheet);

    const asGm = await gmAgent.get(`/api/campaigns/${campaignId}/maps/${mapId}`);
    expect(idsOf(asGm.body.map.tokens).get('npc')).toBe(npcSheet);
  });

  it('PUT a token: the player\'s answer carries the map as it is sent to them', async () => {
    const answer = await ownerAgent.put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/pc`).send({ rotation: 90 });
    expect(answer.status).toBe(200);
    expect(answer.body.token.characterId).toBe(pcSheet);
    expect(idsOf(answer.body.map.tokens).get('npc')).toBeNull();
    expect(JSON.stringify(answer.body)).not.toContain(npcSheet);
  });
});

describe('character.updated with tokensChanged (B1)', () => {
  it('names an NPC sheet only to who is sent its hit points; anyone else hears that the map changed', async () => {
    const npc = await prisma.character.findUniqueOrThrow({ where: { id: npcSheet } });
    const told = until<Record<string, unknown>>(other, 'character.updated', (p) => p.tokensChanged === true);
    await emitCharacterUpdated(campaignId, npc, { characterId: npcSheet, tokensChanged: true });
    expect(await told).toEqual({ tokensChanged: true });

    const bar = await prisma.character.findUniqueOrThrow({ where: { id: barSheet } });
    const named = until<Record<string, unknown>>(other, 'character.updated', (p) => p.tokensChanged === true);
    await emitCharacterUpdated(campaignId, bar, { characterId: barSheet, tokensChanged: true });
    expect(await named).toEqual({ characterId: barSheet, tokensChanged: true });
  });
});

describe('character.hp.updated after a token change (B2)', () => {
  it('drops the numbers of who had them (a bar turned off), and tells who never had them nothing', async () => {
    const dropped = until<{ characterId: string; hp: unknown }>(other, 'character.hp.updated', (p) => p.characterId === barSheet);
    expect((await gmAgent.put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/bar`).send({ showHpBar: false })).status).toBe(200);
    expect((await dropped).hp).toBeNull();

    // The NPC token's bar was never on: hiding it names the sheet to nobody.
    const quiet = expectNoEvent(other, 'character.hp.updated', 800);
    expect((await gmAgent.put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/npc`).send({ visible: false })).status).toBe(200);
    await quiet;
  });
});

describe('a changed NPC mark (B3)', () => {
  it('sends the map, the order and the effects again: the id appears with the mark off and goes with it on', async () => {
    setState(campaignId, { active: true, round: 1, currentTokenId: null, combatants: [
      { tokenId: 'npc', mapId, name: 'npc', imageUrl: '', initiative: 10, hp: null, type: 'npc', disposition: null, characterId: npcSheet },
    ] });
    await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: npcSheet, effect: toJson({ name: 'Bless', source: { kind: 'spell', name: 'Bless' }, modifiers: [] }) } });

    type Changed = { mapData: { tokens: Sent[] } };
    type Order = { combatants: Array<{ tokenId: string; characterId: string | null }> };
    type Effects = { effects: Array<{ targetCharacterId?: string; targetTokenId?: string }> };
    const npcOn = (list: Sent[]) => idsOf(list).get('npc');
    let map = until<Changed>(other, 'map.changed', (p) => npcOn(p.mapData.tokens) === npcSheet);
    let order = until<Order>(other, 'initiative.state', (p) => p.combatants.some((c) => c.tokenId === 'npc' && c.characterId === npcSheet));
    let effects = until<Effects>(other, 'effects.state', (p) => p.effects.some((e) => e.targetCharacterId === npcSheet));
    expect((await gmAgent.put(`/api/characters/${npcSheet}`).send({ npc: false })).status).toBe(200);
    await Promise.all([map, order, effects]);

    map = until<Changed>(other, 'map.changed', (p) => npcOn(p.mapData.tokens) === null);
    order = until<Order>(other, 'initiative.state', (p) => p.combatants.some((c) => c.tokenId === 'npc' && c.characterId === null));
    effects = until<Effects>(other, 'effects.state', (p) => p.effects.some((e) => e.targetTokenId === 'npc' && e.targetCharacterId === undefined));
    expect((await gmAgent.put(`/api/characters/${npcSheet}`).send({ npc: true })).status).toBe(200);
    await Promise.all([map, order, effects]);
  });
});

describe('the effect.mark answer (M5)', () => {
  it('names an NPC sheet\'s creature to a player by the token they picked', async () => {
    const applied = await call(owner, 'effect.apply', { targets: [{ characterId: pcSheet }], sourceCharacterId: pcSheet, effect: srdSpellEffect("Hunter's Mark"), markTarget: { tokenId: 'pc' } });
    expect(applied).toMatchObject({ ok: true });
    const row = await prisma.activeEffect.findFirstOrThrow({ where: { campaignId } });
    const moved = await call(owner, 'effect.mark', { id: row.id, target: { tokenId: 'npc' } });
    expect(moved).toEqual({ ok: true, markTargetId: 'npc' });
    // Stored by the sheet, as before.
    expect((await prisma.activeEffect.findUniqueOrThrow({ where: { id: row.id } })).effect).toMatchObject({ markTargetId: npcSheet });
  });
});
