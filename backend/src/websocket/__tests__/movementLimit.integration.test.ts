// Added for Mistwarden on 2026-12-16.
/**
 * With the campaign's movement rule on, a creature cannot move past its speed
 * on its turn (services/movement.ts reserveMove), over the drop
 * (token.move.end) and a player's token update (REST): the budget and who is
 * sent it, Dash, difficult terrain, other speeds, what a refused move leaves
 * undone, several tokens as one, a mount with its rider, two drops at once,
 * the DM's "Place anyway". With the rule off nothing is counted or refused.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { prisma } from '../../config/database';
import { createWsTestServer, type WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { readTokens, toJson } from '../../utils/prisma-json';
import { onTokenMoved } from '../../services/tokenMoved';
import { clearOffers } from '../../services/reactions';
import { releaseMove, reserveMove } from '../../services/movement';
import { clearState, getState, setState, type CombatantEntry, type TurnEconomy } from '../initiativeState';

jest.setTimeout(20000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string;
let playerId: string;
let otherId: string;
let campaignId: string;
let mapId: string;
let charId: string;
let gm: ClientSocket;
let player: ClientSocket;
let other: ClientSocket;
let heard: string[] = [];
let off: () => void;

type Square = { x: number; y: number };
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const call = (socket: ClientSocket, event: string, payload: unknown) => new Promise<{ ok: boolean; error?: string; economy?: TurnEconomy }>((resolve) => { socket.emit(event, payload, resolve); });
const combatant = (tokenId: string, characterId: string | null = null): CombatantEntry => ({
  tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: 'npc', disposition: null, characterId,
});
const fight = (currentTokenId: string) => setState(campaignId, {
  active: true, round: 1, currentTokenId, combatants: [combatant('brann', charId), combatant('wolf'), combatant('horse'), combatant('hawk'), combatant('blob')],
});
const tok = (id: string, x: number, y: number, extra: Record<string, unknown> = {}) => ({
  id, name: id, imageUrl: '', position: { x, y }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0, conditions: [], metadata: {},
  visible: true, controlledBy: null, characterId: null, type: 'npc', disposition: 'hostile', ...extra,
});
/** Column `x` painted too far up for a way round it to be cheaper. */
const band = (x: number) => [0, 1, 2, 3, 4, 5].map((y) => ({ x, y }));
const tokens = async () => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens);
const at = async (id: string) => (await tokens()).find((t) => t.id === id)!.position;
const patchToken = async (id: string, patch: Record<string, unknown>) =>
  prisma.map.update({ where: { id: mapId }, data: { tokens: toJson((await tokens()).map((t) => (t.id === id ? { ...t, ...patch } : t))) } });
const moved = (id: string) => getState(campaignId).combatants.find((c) => c.tokenId === id)?.economy?.movementFt ?? 0;
const automation = (value: Record<string, string>) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: value } });

/** Drop a token over the socket; the refusal the sender reads, or null once the move is confirmed. */
async function drop(socket: ClientSocket, tokenId: string, to: Square, extra: Record<string, unknown> = {}): Promise<string | null> {
  const answer = new Promise<string | null>((resolve) => {
    const done = (reason: string | null) => {
      socket.off('token.moved', confirmed); socket.off('token.move.refused', asked); socket.off('error', told);
      resolve(reason);
    };
    const mover = socket === gm ? gmId : playerId;
    const confirmed = (e: { tokenId: string; movedBy: string | null }) => { if (e.tokenId === tokenId && e.movedBy === mover) done(null); };
    const asked = (e: { reason: string }) => done(`card: ${e.reason}`);
    const told = (e: { message: string }) => done(e.message);
    socket.on('token.moved', confirmed); socket.on('token.move.refused', asked); socket.on('error', told);
  });
  socket.emit('token.move.end', { tokenId, mapId, ...to, ...extra });
  const reason = await answer;
  await sleep(120);
  return reason;
}

beforeAll(async () => {
  const users = await Promise.all(['gm', 'p', 'o'].map((name) => createTestUser({ email: `limit-${name}-${runId}@test.mistwarden.local`, displayName: `Limit ${name}` })));
  [gmId, playerId, otherId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Limit ${runId}`, ownerId: gmId, vibeSettings: {}, status: 'ACTIVE' } })).id;
  charId = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Brann', gameSystem: 'FIFTH_EDITION', data: {} } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: playerId, campaignId, role: 'PLAYER', characterIds: [charId] },
    { userId: otherId, campaignId, role: 'PLAYER', characterIds: [] },
  ] });
  mapId = (await prisma.map.create({ data: {
    fogEnabled: false,
    campaignId, name: 'Field', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 40, height: 20, gridSize: 50, annotations: [], tokens: toJson([]),
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
  other = await server.connectAndAuth(await server.loginAs(otherId), campaignId);
});

beforeEach(async () => {
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await automation({});
  await prisma.character.update({ where: { id: charId }, data: { data: toJson({ characterName: 'Brann', hp: { current: 10, maximum: 10, temporary: 0 }, baseSpeed: 30, speedMode: 'computed', conditions: [] }) } });
  await prisma.map.update({ where: { id: mapId }, data: { difficultCells: toJson([]), tokens: toJson([
    tok('brann', 1, 1, { controlledBy: playerId, characterId: charId, type: 'player', disposition: null }),
    tok('wolf', 1, 2, { statBlock: { speed: '40 ft.' } }),
    tok('horse', 1, 8, { statBlock: { speed: '60 ft.' }, controlledBy: playerId }),
    tok('hawk', 1, 12, { statBlock: { speed: '10 ft., fly 60 ft.' } }),
    tok('blob', 1, 14),
  ]) } });
  clearOffers();
  clearState(campaignId);
  fight('brann');
  heard = [];
  off = onTokenMoved((e) => { heard.push(`${e.tokenId} ${e.kind}`); });
});
afterEach(() => off());

afterAll(async () => {
  [gm, player, other].forEach((s) => s?.disconnect());
  await server?.close();
  clearOffers();
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId, otherId] } } });
});

describe('a move on the creature\'s own turn', () => {
  it('goes up to its speed and not 5 ft past it: the token goes back for everyone and the player reads why', async () => {
    expect(await drop(player, 'brann', { x: 5, y: 1 })).toBeNull();
    expect(moved('brann')).toBe(20);
    const back = new Promise<Square>((resolve) => { player.once('token.moved', resolve); });
    expect(await drop(player, 'brann', { x: 8, y: 1 })).toBe('That is 15 ft, 10 ft left this turn');
    expect(await back).toMatchObject({ x: 5, y: 1, movedBy: null });
    expect(await at('brann')).toEqual({ x: 5, y: 1 });
    expect(await drop(player, 'brann', { x: 7, y: 1 })).toBeNull();
    expect(moved('brann')).toBe(30);
    expect(await drop(player, 'brann', { x: 8, y: 1 })).toBe('That is 5 ft, 0 ft left this turn');
    expect(await drop(player, 'brann', { x: 7, y: 1 })).toBeNull();
    expect(moved('brann')).toBe(30);
  });

  it('on a hex map counts difficult terrain, goes round a foe and is stopped at its speed', async () => {
    await prisma.map.update({ where: { id: mapId }, data: { gridType: 'hexPointy', difficultCells: toJson([{ x: 6, y: 1 }, { x: 7, y: 1 }, { x: 6, y: 2 }, { x: 6, y: 0 }, { x: 7, y: 0 }, { x: 7, y: 2 }]) } });
    try {
      await patchToken('wolf', { position: { x: 2, y: 1 } });
      expect(await drop(player, 'brann', { x: 3, y: 1 })).toBeNull();
      expect(moved('brann')).toBe(15);
      expect(await drop(player, 'brann', { x: 6, y: 1 })).toBe('That is 20 ft, 15 ft left this turn. Difficult terrain is in the way: this is the cheapest way through it or round it');
      expect(await drop(player, 'brann', { x: 5, y: 1 })).toBeNull();
      expect(moved('brann')).toBe(25);
    } finally {
      await prisma.map.update({ where: { id: mapId }, data: { gridType: 'square' } });
    }
  });

  it('sets nothing off when refused: no opportunity attack, no listener', async () => {
    const offers: unknown[] = [];
    gm.on('reaction.offer', (o) => offers.push(o));
    expect(await drop(player, 'brann', { x: 30, y: 1 })).toMatch(/^That is 145 ft, 30 ft left/);
    expect([heard, offers, moved('brann')]).toEqual([[], [], 0]);
    expect(await drop(player, 'brann', { x: 4, y: 1 })).toBeNull();
    expect(heard).toEqual(['brann move']);
    expect(offers).toHaveLength(1);
    gm.off('reaction.offer');
  });

  it('has its speed again after Dash, which is not taken back once the feet need it', async () => {
    expect((await call(player, 'economy.use', { tokenId: 'brann', action: 'dash' })).ok).toBe(true);
    expect(await drop(player, 'brann', { x: 7, y: 1 })).toBeNull();
    expect((await call(player, 'economy.set', { tokenId: 'brann', patch: { dashed: false, action: false } })).ok).toBe(true);
    expect(await call(player, 'economy.set', { tokenId: 'brann', patch: { dashed: true } })).toEqual({ ok: false, error: 'Take the Dash action instead' });
    expect(await drop(player, 'brann', { x: 8, y: 1 })).toBe('That is 5 ft, 0 ft left this turn');
    expect((await call(player, 'economy.use', { tokenId: 'brann', action: 'dash' })).ok).toBe(true);
    expect(await drop(player, 'brann', { x: 13, y: 1 })).toBeNull();
    expect(await call(player, 'economy.set', { tokenId: 'brann', patch: { dashed: false, action: false } })).toEqual({ ok: false, error: 'Already moved with it' });
    expect(getState(campaignId).combatants[0].economy).toMatchObject({ dashed: true, action: true });
  });

  it('gets its speed once more for each Dash, the second with the bonus action', async () => {
    const dash = (slot: 'action' | 'bonus') => call(player, 'economy.use', { tokenId: 'brann', action: 'dash', slot });
    expect((await dash('action')).ok).toBe(true);
    expect((await dash('bonus')).ok).toBe(true);
    expect(getState(campaignId).combatants[0].economy).toMatchObject({ dashed: true, dashes: 2 });
    expect(await drop(player, 'brann', { x: 20, y: 1 })).toBe('That is 95 ft, 90 ft left this turn');
    expect(await drop(player, 'brann', { x: 19, y: 1 })).toBeNull();
  });

  it('goes round difficult terrain where that is cheaper, with no word of it', async () => {
    await prisma.map.update({ where: { id: mapId }, data: { difficultCells: toJson([{ x: 3, y: 1 }, { x: 4, y: 1 }]) } });
    expect(await drop(player, 'brann', { x: 7, y: 1 })).toBeNull();
    expect(moved('brann')).toBe(30);
  });

  it('counts difficult terrain double, and says so only where it made the cost', async () => {
    await prisma.map.update({ where: { id: mapId }, data: { difficultCells: toJson([3, 4].flatMap((x) => band(x))) } });
    expect(await drop(player, 'brann', { x: 6, y: 1 })).toBe('That is 35 ft, 30 ft left this turn. Difficult terrain is in the way: this is the cheapest way through it or round it');
    expect(await drop(player, 'brann', { x: 5, y: 1 })).toBeNull();
    expect(moved('brann')).toBe(30);
  });

  it("costs who has Land's Stride nothing more on nonmagical ground, and double where a spell made it", async () => {
    const strider = (level: number, more: object = {}) => prisma.character.update({ where: { id: charId }, data: { data: toJson({ characterName: 'Brann', classes: [{ name: 'Ranger', level }], level, hp: { current: 10, maximum: 10, temporary: 0 }, baseSpeed: 30, speedMode: 'computed', conditions: [], ...more }) } });
    const cells = [2, 3, 4, 5, 6, 7].flatMap(band);
    await prisma.map.update({ where: { id: mapId }, data: { difficultCells: toJson(cells) } });
    const brush = await prisma.mapArea.create({ data: { mapId, shape: 'cube', anchorX: 175, anchorY: 925, sizeFt: 5, label: 'Undergrowth', movementCost: 4 } });
    try {
      await strider(7);
      expect(await drop(player, 'brann', { x: 7, y: 1 })).toContain('ft left this turn');
      await strider(8);
      const told: Record<string, TurnEconomy[]> = { player: [], other: [] };
      const listen = (who: string) => (s: { combatants: Array<{ tokenId: string; economy: TurnEconomy }> }) => told[who].push(s.combatants.find((c) => c.tokenId === 'brann')!.economy);
      const [mine, theirs] = [listen('player'), listen('other')];
      player.on('initiative.state', mine);
      other.on('initiative.state', theirs);
      expect(await drop(player, 'brann', { x: 7, y: 1 })).toBeNull();
      expect(moved('brann')).toBe(30);
      await sleep(200);
      player.off('initiative.state', mine);
      other.off('initiative.state', theirs);
      expect(told.player.at(-1)).toMatchObject({ budgetFt: 30, strides: true });
      // To anyone else it would say what the creature is.
      expect(told.other.length).toBeGreaterThan(0);
      for (const e of told.other) expect(e).not.toHaveProperty('strides');

      // The druid of the land has it by its listed feature.
      fight('brann');
      await patchToken('brann', { position: { x: 1, y: 1 } });
      await strider(6, { classes: [{ name: 'Druid', level: 6, subclass: 'Circle of the Land' }], featuresAndTraits: [{ name: "Land's Stride" }] });
      expect(await drop(player, 'brann', { x: 7, y: 1 })).toBeNull();
      expect(moved('brann')).toBe(30);

      // The same ground made by a spell.
      await prisma.mapArea.update({ where: { id: brush.id }, data: { label: 'Plant Growth' } });
      fight('brann');
      await patchToken('brann', { position: { x: 1, y: 1 } });
      expect(await drop(player, 'brann', { x: 3, y: 1 })).toBeNull();
      expect(moved('brann')).toBe(25); // 5, 20 into the growth
    } finally {
      await prisma.mapArea.delete({ where: { id: brush.id } });
    }
  });

  it('costs a feature\'s holder nothing more on one kind of difficult ground alone', async () => {
    const had = (await prisma.character.findUniqueOrThrow({ where: { id: charId } })).data as object;
    const freed = (terrain: object) => prisma.character.update({ where: { id: charId }, data: { data: toJson({ ...had, featuresAndTraits: [{ name: 'Test Skates', effects: [{ name: 'Test Skates', source: { kind: 'feature', name: 'Test Skates' }, modifiers: [{ kind: 'terrain', ...terrain }] }] }] }) } });
    const ground = await prisma.mapArea.create({ data: { mapId, shape: 'cube', anchorX: 175, anchorY: 925, sizeFt: 5, label: 'Black ice', difficultTerrain: true } });
    const cost = async (terrain: object) => {
      await freed(terrain);
      fight('brann');
      await patchToken('brann', { position: { x: 1, y: 1 } });
      expect(await drop(player, 'brann', { x: 3, y: 1 })).toBeNull();
      return moved('brann');
    };
    try {
      expect(await cost({ ignores: 'named', named: ['ice'] })).toBe(10);
      // Another name, no part of a word, and a kind it is not.
      for (const terrain of [{ ignores: 'named', named: ['mud'] }, { ignores: 'named', named: ['lack'] }, { ignores: 'magical' }, { ignores: 'creatures' }]) expect(await cost(terrain)).toBe(15);
      await prisma.mapArea.update({ where: { id: ground.id }, data: { label: 'Web' } });
      expect(await cost({ ignores: 'magical' })).toBe(10);
      // Painted ground is of no kind.
      await prisma.map.update({ where: { id: mapId }, data: { difficultCells: toJson(band(3)) } });
      expect(await cost({ ignores: 'magical' })).toBe(15);
    } finally {
      await prisma.mapArea.delete({ where: { id: ground.id } });
      await prisma.character.update({ where: { id: charId }, data: { data: toJson(had) } });
    }
  });

  it('costs a feature\'s holder nothing more on difficult ground on a turn it dashes, an area\'s included', async () => {
    const feature = { name: 'Test Runner', effects: [{ name: 'Test Runner', source: { kind: 'feature', name: 'Test Runner' }, modifiers: [{ kind: 'terrain', ignores: 'dashing' }] }] };
    const had = (await prisma.character.findUniqueOrThrow({ where: { id: charId } })).data as object;
    await prisma.character.update({ where: { id: charId }, data: { data: toJson({ ...had, featuresAndTraits: [feature] }) } });
    await prisma.map.update({ where: { id: mapId }, data: { difficultCells: toJson([2, 3, 4, 5, 6, 7].flatMap(band)) } });
    const web = await prisma.mapArea.create({ data: { mapId, shape: 'cube', anchorX: 175, anchorY: 925, sizeFt: 5, label: 'Web', difficultTerrain: true, movementCost: 4 } });
    try {
      expect(await drop(player, 'brann', { x: 7, y: 1 })).toContain('60 ft');
      expect((await call(player, 'economy.use', { tokenId: 'brann', action: 'dash', slot: 'action' })).ok).toBe(true);
      const told: TurnEconomy[] = [];
      const listen = (s: { combatants: Array<{ tokenId: string; economy: TurnEconomy }> }) => told.push(s.combatants.find((c) => c.tokenId === 'brann')!.economy);
      player.on('initiative.state', listen);
      expect(await drop(player, 'brann', { x: 7, y: 1 })).toBeNull();
      expect(moved('brann')).toBe(30);
      await sleep(200);
      player.off('initiative.state', listen);
      expect(told.at(-1)).toMatchObject({ strides: 'all' });
    } finally {
      await prisma.mapArea.delete({ where: { id: web.id } });
      await prisma.character.update({ where: { id: charId }, data: { data: toJson(had) } });
    }
  });

  it('counts each foot twice for a prone creature, which can only crawl', async () => {
    await patchToken('brann', { conditions: ['Prone'] });
    expect(await drop(player, 'brann', { x: 5, y: 1 })).toContain('40 ft');
    expect(await drop(player, 'brann', { x: 4, y: 1 })).toBeNull();
    expect(moved('brann')).toBe(30);
  });

  it('takes the best of walking and flying, the effects on it, and 0 while grappled', async () => {
    fight('hawk');
    expect(await drop(gm, 'hawk', { x: 13, y: 12 })).toBeNull();
    expect(moved('hawk')).toBe(60);
    fight('wolf');
    const haste = { name: 'Haste', source: { kind: 'spell', name: 'Haste' }, modifiers: [{ kind: 'speedScale', factor: 2 }], duration: { until: 'manual' }, tone: 'beneficial' };
    expect((await call(gm, 'effect.apply', { targets: [{ tokenId: 'wolf' }], effect: haste })).ok).toBe(true);
    expect(await drop(gm, 'wolf', { x: 17, y: 2 })).toBeNull();
    expect(moved('wolf')).toBe(80);
    fight('brann');
    await patchToken('brann', { conditions: ['Grappled'] });
    expect(await drop(player, 'brann', { x: 2, y: 1 })).toBe('That is 5 ft, 0 ft left this turn');
  });

  it('has no limit without a known speed, its feet are still counted', async () => {
    fight('blob');
    expect(await drop(gm, 'blob', { x: 31, y: 14 })).toBeNull();
    expect(moved('blob')).toBe(150);
  });
});

describe('what is not counted', () => {
  it('a move on someone else\'s turn, and a teleport', async () => {
    fight('wolf');
    expect(await drop(player, 'brann', { x: 21, y: 1 })).toBeNull();
    expect(moved('brann')).toBe(0);
    fight('brann');
    expect((await call(player, 'token.teleport', { tokenId: 'brann', mapId, spell: 'Dimension Door', to: { x: 1, y: 1 } })).ok).toBe(true);
    expect(moved('brann')).toBe(0);
  });

  it('anything, with the rule off, stored or from a Table campaign made before it', async () => {
    for (const off of [{ movement: 'manual' }, { deathSaves: 'manual', effects: 'manual' }] as Array<Record<string, string>>) {
      await automation(off);
      await patchToken('brann', { position: { x: 1, y: 1 }, conditions: ['Prone'] });
      fight('brann');
      const sent = new Promise<{ combatants: Array<{ economy: TurnEconomy }> }>((resolve) => { player.once('initiative.state', resolve); });
      player.emit('initiative.request_state');
      expect((await sent).combatants[0].economy).not.toHaveProperty('budgetFt');
      expect(await drop(player, 'brann', { x: 31, y: 1 })).toBeNull();
      expect(await call(player, 'economy.use', { tokenId: 'brann', action: 'standUp' })).toMatchObject({ ok: true, economy: { movementFt: 0 } });
    }
  });
});

describe('several tokens', () => {
  it('dropped together are refused as a whole, and moved as a whole', async () => {
    const group = { with: [{ tokenId: 'horse', x: 9, y: 8 }] };
    expect(await drop(player, 'brann', { x: 9, y: 1 }, group)).toBe('That is 40 ft, 30 ft left this turn');
    expect([await at('brann'), await at('horse'), heard]).toEqual([{ x: 1, y: 1 }, { x: 1, y: 8 }, []]);
    // Named beside the one dragged, the acting creature still decides.
    expect(await drop(player, 'horse', { x: 9, y: 8 }, { with: [{ tokenId: 'brann', x: 9, y: 1 }] })).toBe('That is 40 ft, 30 ft left this turn');
    expect(await drop(player, 'brann', { x: 7, y: 1 }, { with: [{ tokenId: 'horse', x: 7, y: 8 }] })).toBeNull();
    expect([await at('brann'), await at('horse'), moved('brann')]).toEqual([{ x: 7, y: 1 }, { x: 7, y: 8 }, 30]);
  });

  it('are refused where one of them is not the player\'s, or the list is malformed', async () => {
    expect(await drop(player, 'brann', { x: 2, y: 1 }, { with: [{ tokenId: 'wolf', x: 2, y: 2 }] })).toBe('You do not have permission to move this token');
    expect(await drop(player, 'brann', { x: 2, y: 1 }, { with: [{ tokenId: 'horse', x: 'a', y: 2 }] })).toBe('Invalid token move data');
    expect([await at('brann'), await at('wolf')]).toEqual([{ x: 1, y: 1 }, { x: 1, y: 2 }]);
  });

  it('a mount past its speed stays with its rider, whichever was dragged, and the rider spends nothing', async () => {
    await patchToken('brann', { mountedOn: 'horse', position: { x: 1, y: 8 } });
    fight('horse');
    expect(await drop(player, 'brann', { x: 14, y: 8 })).toBe('That is 65 ft, 60 ft left this turn');
    expect([await at('brann'), await at('horse')]).toEqual([{ x: 1, y: 8 }, { x: 1, y: 8 }]);
    expect(await drop(player, 'brann', { x: 13, y: 8 })).toBeNull();
    expect([await at('brann'), await at('horse'), moved('horse'), moved('brann')]).toEqual([{ x: 13, y: 8 }, { x: 13, y: 8 }, 60, 0]);
  });
});

describe('two drops at once', () => {
  it('cannot both pass, from two connections', async () => {
    const answers = await Promise.all([drop(player, 'brann', { x: 5, y: 1 }), drop(gm, 'brann', { x: 5, y: 5 })]);
    expect(moved('brann')).toBe(20);
    expect(answers.filter((a) => a === null)).toHaveLength(1);
    expect(answers.find((a) => a !== null)).toMatch(/That is 20 ft, 10 ft left this turn/);
  });

  it('a write that fails gives its feet back, in the same turn only', async () => {
    const before = await tokens();
    const after = before.map((t) => (t.id === 'brann' ? { ...t, position: { x: 3, y: 1 } } : t));
    const reserve = async () => {
      const done = await prisma.$transaction((tx) => reserveMove(tx, campaignId, mapId, before, after, null));
      return 'reserved' in done ? done.reserved : null;
    };
    const first = await reserve();
    expect(moved('brann')).toBe(10);
    releaseMove(first);
    expect(moved('brann')).toBe(0);
    const second = await reserve();
    setState(campaignId, { ...getState(campaignId), round: 2 });
    releaseMove(second);
    expect(moved('brann')).toBe(10);
  });
});

describe('the DM', () => {
  it('is stopped too, on a card, and may place the token anyway: not counted, no opportunity attack', async () => {
    expect(await drop(gm, 'brann', { x: 11, y: 1 })).toBe('card: That is 50 ft, 30 ft left this turn');
    const offers: unknown[] = [];
    gm.on('reaction.offer', (o) => offers.push(o));
    expect(await drop(gm, 'brann', { x: 11, y: 1 }, { placeAnyway: true })).toBeNull();
    expect([await at('brann'), moved('brann'), heard, offers]).toEqual([{ x: 11, y: 1 }, 0, ['brann drop'], []]);
    gm.off('reaction.offer');
  });

  it('a player asking for it is refused, even within the speed', async () => {
    expect(await drop(player, 'brann', { x: 2, y: 1 }, { placeAnyway: true })).toBe('Only the DM can place a token past its speed');
    expect(await at('brann')).toEqual({ x: 1, y: 1 });
  });

  it('alone puts the feet moved right by hand', async () => {
    expect(await call(player, 'economy.set', { tokenId: 'brann', patch: { movementFt: 0 } })).toEqual({ ok: false, error: 'Only the DM can change the feet moved' });
    expect((await call(gm, 'economy.set', { tokenId: 'brann', patch: { movementFt: 25 } })).ok).toBe(true);
    expect(await drop(player, 'brann', { x: 3, y: 1 })).toBe('That is 10 ft, 5 ft left this turn');
  });
});

describe('the budget in the order', () => {
  const orderOf = (socket: ClientSocket) => new Promise<Record<string, TurnEconomy>>((resolve) => {
    socket.once('initiative.state', (s: { combatants: Array<{ tokenId: string; economy: TurnEconomy }> }) => resolve(Object.fromEntries(s.combatants.map((c) => [c.tokenId, c.economy]))));
    socket.emit('initiative.request_state');
  });

  it('goes to the DM and the token\'s player, to nobody else', async () => {
    const [forGm, forPlayer, forOther] = [await orderOf(gm), await orderOf(player), await orderOf(other)];
    expect(Object.fromEntries(Object.entries(forGm).map(([id, e]) => [id, e.budgetFt]))).toEqual({ brann: 30, wolf: 40, horse: 60, hawk: 60, blob: null });
    expect([forPlayer.brann.budgetFt, forPlayer.horse.budgetFt]).toEqual([30, 60]);
    expect(forPlayer.wolf).not.toHaveProperty('budgetFt');
    for (const e of Object.values(forOther)) expect(e).not.toHaveProperty('budgetFt');
    expect(getState(campaignId).combatants.every((c) => !c.economy || !('budgetFt' in c.economy))).toBe(true);
  });

  it('follows an effect put on the creature without a move', async () => {
    const slow = { name: 'Slow', source: { kind: 'spell', name: 'Slow' }, modifiers: [{ kind: 'speedScale', factor: 0.5 }], duration: { until: 'manual' }, tone: 'harmful' };
    const seen: Array<number | null | undefined> = [];
    const listen = (s: { combatants: Array<{ tokenId: string; economy: TurnEconomy }> }) => seen.push(s.combatants.find((c) => c.tokenId === 'brann')?.economy.budgetFt);
    player.on('initiative.state', listen);
    expect((await call(gm, 'effect.apply', { targets: [{ characterId: charId }], effect: slow })).ok).toBe(true);
    await sleep(250);
    player.off('initiative.state', listen);
    expect(seen[seen.length - 1]).toBe(15);
  });
});

describe('a condition or an effect only the DM knows of', () => {
  const budgets = (socket: ClientSocket) => new Promise<Record<string, number | null | undefined>>((resolve) => {
    socket.once('initiative.state', (s: { combatants: Array<{ tokenId: string; economy: TurnEconomy }> }) => resolve(Object.fromEntries(s.combatants.map((c) => [c.tokenId, c.economy.budgetFt]))));
    socket.emit('initiative.request_state');
  });
  const both = async (conditions: string[], hiddenConditions: string[]) => {
    const map = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson((map.tokens as unknown as Array<{ id: string }>).map((t) => (t.id === 'brann' || t.id === 'horse' ? { ...t, conditions, hiddenConditions } : t))) } });
    const { data } = await prisma.character.findUniqueOrThrow({ where: { id: charId } });
    await prisma.character.update({ where: { id: charId }, data: { data: toJson({ ...(data as object), conditions: conditions.map((c) => c.toLowerCase()), hiddenConditions: hiddenConditions.map((c) => c.toLowerCase()) }) } });
  };

  it('stops a player\'s character and a creature of theirs without a number, beside the budget they know of', async () => {
    await both(['Restrained'], ['Restrained']);
    expect(await budgets(gm)).toMatchObject({ brann: 0, horse: 0 });
    expect(await budgets(player)).toMatchObject({ brann: 30, horse: 60 });
    expect(await drop(player, 'brann', { x: 2, y: 1 })).toBe('It cannot move there now');
    // Past what they know of the numbers are theirs, and so is an open cause.
    expect(await drop(player, 'brann', { x: 9, y: 1 })).toBe('That is 40 ft, 30 ft left this turn');
    expect(await drop(gm, 'brann', { x: 2, y: 1 })).toBe('card: That is 5 ft, 0 ft left this turn');
    fight('horse');
    expect(await drop(player, 'horse', { x: 2, y: 8 })).toBe('It cannot move there now');
    expect([await at('brann'), await at('horse')]).toEqual([{ x: 1, y: 1 }, { x: 1, y: 8 }]);
    await both(['Restrained'], []);
    expect(await budgets(player)).toMatchObject({ brann: 0, horse: 0 });
    expect(await drop(player, 'horse', { x: 2, y: 8 })).toBe('That is 5 ft, 0 ft left this turn');
  });

  it('a hidden effect on the speed is not in the numbers either', async () => {
    const slow = { name: 'Slow', source: { kind: 'spell', name: 'Slow' }, modifiers: [{ kind: 'speedScale', factor: 0.5 }], duration: { until: 'manual' }, tone: 'harmful' };
    expect((await call(gm, 'effect.apply', { targets: [{ characterId: charId }], effect: slow, hidden: true })).ok).toBe(true);
    expect([(await budgets(gm)).brann, (await budgets(player)).brann]).toEqual([15, 30]);
    expect(await drop(player, 'brann', { x: 5, y: 1 })).toBe('It cannot move there now');
    expect(await drop(player, 'brann', { x: 4, y: 1 })).toBeNull();
  });

  it('an open condition counts in the numbers, though a hidden effect gives it too: opened by hand since, or ticked before', async () => {
    const hold = { name: 'Gloom Knot', source: { kind: 'manual', name: 'Gloom Knot' }, modifiers: [{ kind: 'condition', condition: 'restrained' }] };
    const apply = () => call(gm, 'effect.apply', { targets: [{ characterId: charId }, { tokenId: 'horse' }], effect: hold, hidden: true });
    const known = async () => {
      expect(await budgets(player)).toMatchObject({ brann: 0, horse: 0 });
      fight('brann');
      expect(await drop(player, 'brann', { x: 2, y: 1 })).toBe('That is 5 ft, 0 ft left this turn');
      fight('horse');
      expect(await drop(player, 'horse', { x: 2, y: 8 })).toBe('That is 5 ft, 0 ft left this turn');
    };
    await both([], []);
    expect((await apply()).ok).toBe(true);
    expect(await budgets(player)).toMatchObject({ brann: 30, horse: 60 });
    await both(['Restrained'], []);
    await known();
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    expect((await apply()).ok).toBe(true);
    await known();
  });

  it('answers a Dash that cannot be taken back without the hidden speed', async () => {
    const back = () => call(player, 'economy.set', { tokenId: 'brann', patch: { undo: { action: 'dash', of: 1 } } });
    expect((await call(player, 'economy.use', { tokenId: 'brann', action: 'dash' })).ok).toBe(true);
    expect((await call(gm, 'economy.set', { tokenId: 'brann', patch: { movementFt: 20 } })).ok).toBe(true);
    await both(['Restrained'], ['Restrained']);
    expect(await back()).toEqual({ ok: false, error: 'It cannot be taken back now' });
    await both(['Restrained'], []);
    expect(await back()).toEqual({ ok: false, error: 'Already moved with it' });
    await both([], []);
    expect((await back()).ok).toBe(true);
  });

  it('a hidden Prone shows neither in the feet moved nor in standing up, by the player or the DM', async () => {
    const told: Record<'gm' | 'player' | 'other', string[]> = { gm: [], player: [], other: [] };
    const hears = (['gm', 'player', 'other'] as const).map((who) => [{ gm, player, other }[who], (e: { text: string }) => told[who].push(e.text)] as const);
    for (const [socket, hear] of hears) socket.on('effect.hook', hear);
    await both(['Prone'], ['Prone']);
    expect(await drop(player, 'brann', { x: 3, y: 1 })).toBeNull();
    expect(moved('brann')).toBe(10);
    for (let i = 0; i < 50 && told.gm.length === 0; i++) await sleep(50);
    expect(told).toEqual({ gm: ['brann moves at double cost by something only you see: no extra feet were counted.'], player: [], other: [] });
    for (const [socket, hear] of hears) socket.off('effect.hook', hear);
    expect(await call(player, 'economy.use', { tokenId: 'brann', action: 'standUp' })).toEqual({ ok: false, error: 'The creature is not prone' });
    expect((await call(gm, 'economy.use', { tokenId: 'brann', action: 'standUp' })).ok).toBe(true);
    expect(moved('brann')).toBe(10);
    await both(['Prone'], []);
    expect(await drop(player, 'brann', { x: 4, y: 1 })).toBeNull();
    expect(moved('brann')).toBe(20);
  });

  it('refuses a prone one to stand up without its speed of 0', async () => {
    await both(['Prone', 'Restrained'], ['Restrained']);
    expect(await call(player, 'economy.use', { tokenId: 'brann', action: 'standUp' })).toEqual({ ok: false, error: 'It cannot stand up now' });
    expect((await call(gm, 'economy.use', { tokenId: 'brann', action: 'standUp' })).error).toMatch(/Speed 0/);
    await both(['Prone', 'Restrained'], []);
    expect((await call(player, 'economy.use', { tokenId: 'brann', action: 'standUp' })).error).toMatch(/Speed 0/);
  });
});

describe('a token update over REST', () => {
  const put = async (who: 'gm' | 'p', tokenId: string, body: Record<string, unknown>) => {
    const agent = request.agent(createTestApp());
    await agent.post('/api/auth/login').send({ email: `limit-${who}-${runId}@test.mistwarden.local`, password: TEST_PASSWORD });
    return agent.put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/${tokenId}`).send(body);
  };

  it('holds a player to the speed, getting on a far mount included, and keeps nothing of a refused one', async () => {
    const refused = await put('p', 'brann', { position: { x: 9, y: 1 }, conditions: ['Prone'] });
    expect([refused.status, refused.body.message]).toEqual([409, 'That is 40 ft, 30 ft left this turn']);
    expect((await prisma.character.findUniqueOrThrow({ where: { id: charId } })).data).toMatchObject({ conditions: [] });
    expect((await put('p', 'brann', { mountedOn: 'horse' })).status).toBe(409);
    expect((await put('p', 'brann', { position: { x: 7, y: 1 } })).status).toBe(200);
    expect(moved('brann')).toBe(30);
  });

  it('lets the DM put the token anywhere, uncounted', async () => {
    expect((await put('gm', 'brann', { position: { x: 30, y: 1 } })).status).toBe(200);
    expect([moved('brann'), heard]).toEqual([0, ['brann put']]);
  });
});

describe('a diagonal past a wall corner', () => {
  // The wall ends at the point the squares (1,1), (2,1), (1,2) and (2,2) share: squares of 50 px on a map 20 high.
  const wall = (type: string) => prisma.map.update({ where: { id: mapId }, data: { wallSegments: toJson([{ id: 'w', x1: 100, y1: 900, x2: 100, y2: 950, type }]) } });
  afterAll(() => prisma.map.update({ where: { id: mapId }, data: { wallSegments: toJson([]) } }));

  it('counts two squares, and one past an open door', async () => {
    await patchToken('wolf', { position: { x: 5, y: 5 } });
    await wall('wall');
    expect(await drop(gm, 'brann', { x: 2, y: 2 })).toBeNull();
    expect(moved('brann')).toBe(10);
    clearState(campaignId);
    fight('brann');
    await patchToken('brann', { position: { x: 1, y: 1 } });
    await wall('door-open');
    expect(await drop(gm, 'brann', { x: 2, y: 2 })).toBeNull();
    expect(moved('brann')).toBe(5);
  });

  it.each([
    ['Incorporeal Movement', { speed: '30 ft.', traits: [{ name: 'Incorporeal Movement', description: 'It can move through other creatures and objects.' }] }],
    ['a flying speed in the air', { speed: '0 ft., fly 30 ft.' }],
  ])('costs nothing extra with %s', async (_name, statBlock) => {
    await wall('wall');
    await patchToken('wolf', { position: { x: 1, y: 1 }, statBlock });
    await patchToken('brann', { position: { x: 8, y: 8 } });
    clearState(campaignId);
    fight('wolf');
    expect(await drop(gm, 'wolf', { x: 2, y: 2 })).toBeNull();
    expect(moved('wolf')).toBe(5);
  });
});
