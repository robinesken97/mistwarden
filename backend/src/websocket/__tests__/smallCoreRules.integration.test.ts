// Added for Mistwarden on 2026-12-14.
/**
 * Small 5E core rules over the socket (services/turnEconomy.ts, services/movement.ts,
 * services/surprise.ts): standing up from prone, climbing without a climbing
 * speed, and surprise (no move, action or reaction on the first turn).
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, expectNoEvent, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { readTokens, toJson } from '../../utils/prisma-json';
import { clearOffers } from '../../services/reactions';
import { clearContests, type Contest } from '../../services/turnEconomy';
import { clearState, getState, setState, type CombatState, type CombatantEntry, type TurnEconomy } from '../initiativeState';

jest.setTimeout(15000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string;
let playerId: string;
let campaignId: string;
let mapId: string;
let charId: string;
let gm: ClientSocket;
let player: ClientSocket;

type Answer = { ok: boolean; error?: string; economy?: TurnEconomy; contest?: Contest };
const call = (socket: ClientSocket, event: string, payload?: unknown) => new Promise<Answer>((resolve) => { socket.emit(event, payload, resolve); });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const combatant = (tokenId: string, type: 'player' | 'npc'): CombatantEntry => ({
  tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type, disposition: type === 'npc' ? 'hostile' : null, characterId: null,
});
const economy = (tokenId: string) => getState(campaignId).combatants.find((c) => c.tokenId === tokenId)?.economy;
/** The order: Brann (the player's), then the cultist. */
const order = (): CombatState => ({ active: false, round: 0, currentTokenId: null, combatants: [combatant('brann', 'player'), combatant('cultist', 'npc')] });
const start = async () => { gm.emit('initiative.start'); await sleep(250); };
const next = async () => { gm.emit('initiative.next'); await sleep(250); };
const tok = (id: string, x: number, extra: Record<string, unknown> = {}) => ({
  id, name: id === 'brann' ? 'Brann' : 'Cult Fanatic', imageUrl: '', position: { x, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
  conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', disposition: 'hostile', ...extra,
});
/** Brann at x 1, the cultist next to him at x 2. */
const placeTokens = () => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([
  tok('brann', 1, { controlledBy: playerId, type: 'player', disposition: null, characterId: charId }), tok('cultist', 2, { statBlock: { speed: '30 ft., climb 30 ft.' } }),
]) } });
/** Drop a token as the map does (token.move.end, by the DM), and wait for what follows it. Resolves with the refusal, if any. */
async function move(tokenId: string, x: number): Promise<string | null> {
  const answer = new Promise<string | null>((resolve) => {
    const moved = (e: { tokenId: string; movedBy: string | null }) => { if (e.tokenId === tokenId && e.movedBy) done(null); };
    const refused = (e: { reason: string }) => done(e.reason);
    const done = (reason: string | null) => { gm.off('token.moved', moved); gm.off('token.move.refused', refused); resolve(reason); };
    gm.on('token.moved', moved);
    gm.on('token.move.refused', refused);
  });
  gm.emit('token.move.end', { tokenId, mapId, x, y: 1 });
  const reason = await answer;
  await sleep(150);
  return reason;
}
const automation = (value: Record<string, string>) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: value } });
const effects = () => prisma.activeEffect.findMany({ where: { campaignId } });

beforeAll(async () => {
  const users = await Promise.all(['gm', 'p'].map((name) =>
    prisma.user.create({ data: { email: `small-${name}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `Econ ${name}` } })));
  [gmId, playerId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Small rules ${runId}`, ownerId: gmId, vibeSettings: {} } })).id;
  charId = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Brann', gameSystem: 'FIFTH_EDITION', data: toJson({ characterName: 'Brann', hp: { current: 10, maximum: 10, temporary: 0 }, baseSpeed: 30, speedMode: 'computed', conditions: [] }) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: playerId, campaignId, role: 'PLAYER', characterIds: [charId] },
  ] });
  mapId = (await prisma.map.create({ data: {
    campaignId, name: 'Crypt', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 10, gridSize: 50, annotations: [], tokens: toJson([]),
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
});

beforeEach(async () => {
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await automation({});
  await placeTokens();
  clearOffers();
  clearContests();
  clearState(campaignId);
  setState(campaignId, order());
});

afterAll(async () => {
  gm?.disconnect();
  player?.disconnect();
  await server?.close();
  clearOffers();
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId] } } });
});


const tokenOf = async (id: string) => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === id)!;
const sheetConditions = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: charId } })).data as { conditions?: string[] }).conditions ?? [];
const setTokenConditions = async (id: string, conditions: string[]) => {
  const map = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
  const tokens = readTokens(map.tokens).map((t) => (t.id === id ? { ...t, conditions } : t));
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens) } });
};
const PRONE = { name: 'Prone', source: { kind: 'condition', name: 'Fall' }, modifiers: [{ kind: 'condition', condition: 'prone' }], duration: { until: 'manual' }, tone: 'harmful' };

beforeEach(async () => {
  await prisma.character.update({ where: { id: charId }, data: { data: toJson({ characterName: 'Brann', hp: { current: 10, maximum: 10, temporary: 0 }, baseSpeed: 30, speedMode: 'computed', conditions: [] }) } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { rules: {} } });
});

describe('standing up from prone', () => {
  it('a creature: half its speed from the movement, and Prone comes off', async () => {
    await setTokenConditions('cultist', ['Prone']);
    await start();
    await next();
    const answer = await call(gm, 'economy.use', { tokenId: 'cultist', action: 'standUp' });
    expect(answer).toMatchObject({ ok: true, economy: { movementFt: 15, action: false } });
    expect((await tokenOf('cultist')).conditions).toEqual([]);
    // Not prone any more: nothing to stand up from.
    expect(await call(gm, 'economy.use', { tokenId: 'cultist', action: 'standUp' })).toEqual({ ok: false, error: 'The creature is not prone' });
  });

  it('a character: the effect that gave Prone ends, the sheet and its token follow', async () => {
    expect((await call(gm, 'effect.apply', { targets: [{ characterId: charId }], effect: PRONE })).ok).toBe(true);
    await sleep(250);
    expect((await sheetConditions()).map((c) => c.toLowerCase())).toEqual(['prone']);
    await start();
    const answer = await call(player, 'economy.use', { tokenId: 'brann', action: 'standUp' });
    expect(answer).toMatchObject({ ok: true, economy: { movementFt: 15 } });
    await sleep(250);
    expect(await sheetConditions()).toEqual([]);
    expect((await tokenOf('brann')).conditions).toEqual([]);
    expect(await effects()).toEqual([]);
  });

  it('5 feet for one whose feature has it up at once, for its player and the DM', async () => {
    const quick = { name: 'Test Rise', source: { kind: 'feature', name: 'Test Rise' }, modifiers: [{ kind: 'knack', does: 'quickStand' }] };
    const row = await prisma.character.findUniqueOrThrow({ where: { id: charId } });
    for (const who of [player, gm]) {
      await prisma.character.update({ where: { id: charId }, data: { data: toJson({ ...(row.data as object), activeEffects: [quick] }) } });
      expect((await call(gm, 'effect.apply', { targets: [{ characterId: charId }], effect: PRONE })).ok).toBe(true);
      await sleep(250);
      await start();
      expect(await call(who, 'economy.use', { tokenId: 'brann', action: 'standUp' })).toMatchObject({ ok: true, economy: { movementFt: 5 } });
      await sleep(250);
    }
  });

  it('not without enough movement left, nor at speed 0', async () => {
    await setTokenConditions('cultist', ['Prone']);
    await start();
    await next();
    expect((await call(gm, 'economy.set', { tokenId: 'cultist', patch: { movementFt: 20 } })).ok).toBe(true);
    expect((await call(gm, 'economy.use', { tokenId: 'cultist', action: 'standUp' })).error).toMatch(/Standing up takes 15 ft/);
    await setTokenConditions('cultist', ['Prone', 'Grappled']);
    expect((await call(gm, 'economy.use', { tokenId: 'cultist', action: 'standUp' })).error).toMatch(/Speed 0/);
  });
});

describe('climbing and swimming', () => {
  it('cost double without the speed, as difficult terrain does', async () => {
    await start();
    expect((await call(player, 'economy.set', { tokenId: 'brann', patch: { moving: 'climb' } })).economy?.moving).toBe('climb');
    await move('brann', 0);
    expect(economy('brann')?.movementFt).toBe(10);
    expect((await call(player, 'economy.set', { tokenId: 'brann', patch: { moving: null } })).economy?.moving).toBeUndefined();
    await move('brann', 1);
    expect(economy('brann')?.movementFt).toBe(15);
  });

  it('cost the plain feet for a creature with a climbing speed', async () => {
    await start();
    await next();
    expect((await call(gm, 'economy.set', { tokenId: 'cultist', patch: { moving: 'climb' } })).ok).toBe(true);
    await move('cultist', 4);
    expect(economy('cultist')?.movementFt).toBe(10);
  });
});

describe('surprise', () => {
  it('the DM marks it before the fight; the creature skips its turn, has no reaction, and the mark ends with that turn', async () => {
    expect((await call(player, 'economy.set', { tokenId: 'cultist', patch: { surprised: true } })).ok).toBe(false);
    expect((await call(gm, 'economy.set', { tokenId: 'cultist', patch: { surprised: true } })).ok).toBe(true);
    expect(getState(campaignId).combatants.find((c) => c.tokenId === 'cultist')?.surprised).toBe(true);
    await start();
    // Brann leaves its reach on his turn: no card for a surprised creature.
    const none = expectNoEvent(gm, 'reaction.offer', 500);
    await move('brann', 5);
    await none;
    // Its turn: the prompt, and no action.
    const told = waitForEvent<{ effect: string; text: string; tokenId: string }>(gm, 'effect.hook');
    await next();
    expect(await told).toMatchObject({ effect: 'Surprised', tokenId: 'cultist' });
    expect((await call(gm, 'economy.use', { tokenId: 'cultist', action: 'dodge' })).error).toBe('Surprised: no move and no action on its first turn');
    // Its turn ends: the surprise is over.
    await next();
    expect(getState(campaignId).combatants.find((c) => c.tokenId === 'cultist')?.surprised).toBeUndefined();
    expect((await call(gm, 'economy.use', { tokenId: 'cultist', action: 'dodge' })).ok).toBe(true);
  });

  it('the 2024 rule keeps the mark and skips nothing', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { rules: { surprise: '2024-disadvantage-initiative' } } });
    expect((await call(gm, 'economy.set', { tokenId: 'cultist', patch: { surprised: true } })).ok).toBe(true);
    await start();
    await next();
    expect((await call(gm, 'economy.use', { tokenId: 'cultist', action: 'dodge' })).ok).toBe(true);
  });
});
