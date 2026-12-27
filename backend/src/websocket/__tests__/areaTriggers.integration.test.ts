// Added for Mistwarden on 2026-12-14 (C-p10).
/**
 * Triggers over the socket (services/areaTriggers.ts): a GM, a player and a
 * few creatures.
 *
 * - A hidden trigger reaches no player by any path: area:added, areas:state,
 *   the REST read, area:removed when it fires once only, area:remove.
 * - Moving into it (not only stopping on it) fires `trigger.fired` to the GM
 *   alone; for one kind, only a creature of that kind; never an object.
 * - Once only: it is gone when it fires. One that stays is shown to the
 *   players from then on.
 * - Resolve: by Attack and damage, `auto` applies, `suggest` proposes,
 *   `manual` only says. Skip deals nothing. A card is answered once.
 * - A player may neither place a trigger nor resolve one.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, expectNoEvent, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { readTokens, toJson } from '../../utils/prisma-json';
import { tokenCentre } from '../../utils/tokenCentre';
import type { AreaDamageEvent } from '../../services/areaZones';
import type { TriggerFiredEvent } from '../../services/areaTriggers';
import { areasFor } from '../../services/mapAreas';
import { passAreaTime } from '../../services/areaZones';
import { closeUnanswered } from '../../services/unansweredCards';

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
const FRAME = { width: 20, height: 20, gridSize: 50, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0 };
const zombie = `zombie-${runId}`;
const bandit = `bandit-${runId}`;
const crate = `crate-${runId}`;
const playerToken = `pc-${runId}`;
const tok = (id: string, x: number, y: number, extra: Record<string, unknown> = {}) => ({
  id, name: id, imageUrl: '', position: { x, y }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
  conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', ...extra,
});
const call = (socket: ClientSocket, event: string, payload: unknown) => new Promise<Answer>((resolve) => { socket.emit(event, payload, resolve); });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function eventually<T>(read: () => Promise<T>, ok: (value: T) => boolean): Promise<T> {
  for (let i = 0; i < 80; i += 1) {
    const value = await read();
    if (ok(value)) return value;
    await sleep(50);
  }
  throw new Error(`never held: ${JSON.stringify(await read())}`);
}
const centre = (x: number, y: number) => tokenCentre({ position: { x, y }, size: { width: 1, height: 1 } }, FRAME);
const hpOf = async (id: string) => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === id)?.hp?.current;

async function move(tokenId: string, x: number, y: number): Promise<void> {
  const moved = waitForEvent(gm, 'token.moved');
  gm.emit('token.move.start', { tokenId, mapId });
  gm.emit('token.move.end', { tokenId, mapId, x, y });
  await moved;
}
const QUIET_MS = 500;
const WAIT_MS = 10000;
/** A 5 ft square on cell (10, 10): Glyph of Warding's explosive runes. */
const glyph = (extra: Record<string, unknown> = {}) => {
  const { x, y } = centre(10, 10);
  return {
    kind: 'trigger', shape: 'cube', sizeFt: 5, anchorX: x, anchorY: y, exact: false, element: 'fire', label: 'Glyph of Warding',
    damage: '5d8', damageType: 'fire', saveAbility: 'dex', saveDc: 30, hiddenFromPlayers: true, ...extra,
  };
};
const place = (socket: ClientSocket, area: Record<string, unknown>) => call(socket, 'area:add', { mapId, area });
const setMode = (attackDamage: 'auto' | 'suggest' | 'manual') => prisma.campaign.update({ where: { id: campaignId }, data: { automation: { attackDamage } } });
const areaIds = (areas: Array<{ id: string }>) => areas.map((a) => a.id);

beforeAll(async () => {
  const users = await Promise.all(['gm', 'player'].map((name) =>
    prisma.user.create({ data: { email: `trig-${name}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `Trigger ${name}` } })));
  [gmId, playerId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Trigger ${runId}`, ownerId: gmId, vibeSettings: {}, status: 'ACTIVE', gameSystem: 'FIFTH_EDITION' } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: playerId, campaignId, role: 'PLAYER', characterIds: [] },
  ] });
  mapId = (await prisma.map.create({ data: {
    campaignId, name: 'Crypt', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 20, gridSize: 50, annotations: [], tokens: [],
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
  open.push(gm, player);
});

beforeEach(async () => {
  await prisma.mapArea.deleteMany({ where: { mapId } });
  await prisma.triggerCard.deleteMany({ where: { campaignId } });
  await prisma.map.update({ where: { id: mapId }, data: { wallSegments: [], fogEnabled: false } });
  await setMode('suggest');
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([
    tok(zombie, 8, 10, { disposition: 'hostile', hp: { current: 60, max: 60, temp: 0 }, statBlock: { creatureType: 'Medium undead', abilities: { dex: 6 } } }),
    tok(bandit, 8, 12, { disposition: 'hostile', hp: { current: 60, max: 60, temp: 0 }, statBlock: { creatureType: 'Medium humanoid (any race)', abilities: { dex: 12 } } }),
    tok(crate, 8, 14, { type: 'object' }),
    tok(playerToken, 2, 2, { controlledBy: playerId, type: 'player' }),
  ]) } });
});

afterAll(async () => {
  for (const socket of open) socket.disconnect();
  await server?.close();
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId] } } });
  await prisma.$disconnect();
});

describe('a hidden trigger', () => {
  it('reaches no player: not as area:added, nor in areas:state, nor by the REST read', async () => {
    const silent = expectNoEvent(player, 'area:added', QUIET_MS);
    const placed = await place(gm, glyph());
    expect(placed.ok).toBe(true);
    await silent;

    const playerState = waitForEvent<{ areas: Array<{ id: string }> }>(player, 'areas:state');
    player.emit('areas:request', { mapId });
    expect(areaIds((await playerState).areas)).not.toContain(placed.id);
    const gmState = waitForEvent<{ areas: Array<{ id: string; kind: string; hiddenFromPlayers: boolean }> }>(gm, 'areas:state');
    gm.emit('areas:request', { mapId });
    expect((await gmState).areas.find((a) => a.id === placed.id)).toMatchObject({ kind: 'trigger', hiddenFromPlayers: true, onceOnly: true });

    // What GET /maps/:id/areas answers.
    expect(areaIds(await areasFor(mapId, 'PLAYER'))).not.toContain(placed.id);
    expect(areaIds(await areasFor(mapId, 'GM'))).toContain(placed.id);
  });

  it('is answered as not found to a player who tries to erase it, and its erasing is not told to players', async () => {
    const placed = await place(gm, glyph());
    expect(await call(player, 'area:remove', { mapId, areaId: placed.id })).toMatchObject({ ok: false, error: 'Area not found' });
    const silent = expectNoEvent(player, 'area:removed', QUIET_MS);
    expect(await call(gm, 'area:remove', { mapId, areaId: placed.id })).toMatchObject({ ok: true });
    await silent;
  });

  it('fires to the GM alone when a creature walks over it, and once only it is gone without the players hearing of it', async () => {
    const placed = await place(gm, glyph());
    const fired = waitForEvent<TriggerFiredEvent>(gm, 'trigger.fired', WAIT_MS);
    const gmRemoved = waitForEvent<{ areaId: string }>(gm, 'area:removed', WAIT_MS);
    const playerHearsNothing = Promise.all([expectNoEvent(player, 'trigger.fired', 1500), expectNoEvent(player, 'area:removed', 1500)]);
    await move(zombie, 12, 10); // across the square, from (8, 10) to (12, 10)
    expect(await fired).toMatchObject({
      areaId: placed.id, mapId, tokenId: zombie, name: 'Glyph of Warding', dice: '5d8', damageType: 'fire',
      save: { ability: 'dex', dc: 30 }, hidden: true, onceOnly: true, mode: 'suggest',
    });
    expect((await gmRemoved).areaId).toBe(placed.id);
    await playerHearsNothing;
    expect(await prisma.mapArea.findUnique({ where: { id: placed.id! } })).toBeNull();
  });
});

describe('a hidden trigger whose rounds run out', () => {
  it('ends for the GM, and the players never hear of it', async () => {
    const placed = await place(gm, glyph({ remainingRounds: 1 }));
    const gmRemoved = waitForEvent<{ areaId: string }>(gm, 'area:removed', WAIT_MS);
    const quiet = expectNoEvent(player, 'area:removed', 1500);
    await passAreaTime(server.io, campaignId, 1);
    expect((await gmRemoved).areaId).toBe(placed.id);
    await quiet;
  });
});

describe('a trigger that went off and nobody answered', () => {
  it('passes after a day as by a Skip: it deals nothing, and its card is gone', async () => {
    await place(gm, glyph());
    const events = await prisma.combatEvent.count({ where: { campaignId } });
    const fired = waitForEvent<TriggerFiredEvent>(gm, 'trigger.fired', WAIT_MS);
    await move(zombie, 12, 10);
    await fired;
    await closeUnanswered(new Date(), campaignId);
    expect(await prisma.triggerCard.count({ where: { campaignId } })).toBe(1);
    await closeUnanswered(new Date(Date.now() + 25 * 3_600_000), campaignId);
    expect(await prisma.triggerCard.count({ where: { campaignId } })).toBe(0);
    expect(await prisma.combatEvent.count({ where: { campaignId } })).toBe(events);
  });
});

describe('who sets a trigger off', () => {
  it('a creature of its kind, not another, and never an object', async () => {
    await place(gm, glyph({ triggerFiresOn: 'kind', triggerCreatureType: 'undead', onceOnly: false }));
    const quiet = expectNoEvent(gm, 'trigger.fired', 1500);
    await move(bandit, 10, 10);
    await move(crate, 10, 10);
    await quiet;
    const fired = waitForEvent<TriggerFiredEvent>(gm, 'trigger.fired', WAIT_MS);
    await move(zombie, 10, 10);
    expect((await fired).tokenId).toBe(zombie);
  });

  it('not a creature that already stood in it', async () => {
    // 10 ft round: cells (10, 10) and (11, 10) are both inside.
    await place(gm, glyph({ onceOnly: false, shape: 'sphere', sizeFt: 10, exact: true }));
    await move(zombie, 5, 10); // out of it: (8, 10) is on its edge
    const first = waitForEvent<TriggerFiredEvent>(gm, 'trigger.fired', WAIT_MS);
    await move(zombie, 10, 10);
    await first;
    const quiet = expectNoEvent(gm, 'trigger.fired', 1500);
    await move(zombie, 11, 10);
    await quiet;
  });

  it('the DM by hand: the card says so, whatever the trigger waits for', async () => {
    const placed = await place(gm, glyph());
    const fired = waitForEvent<TriggerFiredEvent>(gm, 'trigger.fired', WAIT_MS);
    expect(await call(gm, 'trigger.fire', { mapId, areaId: placed.id, tokenId: zombie })).toMatchObject({ ok: true });
    expect(await fired).toMatchObject({ tokenId: zombie, triggerOn: 'manual' });
  });

  it('one that stays is shown to the players once it fired', async () => {
    const placed = await place(gm, glyph({ onceOnly: false }));
    const shown = waitForEvent<{ areas: Array<{ id: string; hiddenFromPlayers: boolean }> }>(player, 'areas:state', WAIT_MS);
    await move(zombie, 10, 10);
    expect((await shown).areas.find((a) => a.id === placed.id)).toMatchObject({ hiddenFromPlayers: false });
  });
});

describe('the card', () => {
  async function fire(): Promise<TriggerFiredEvent> {
    await place(gm, glyph());
    const fired = waitForEvent<TriggerFiredEvent>(gm, 'trigger.fired', WAIT_MS);
    await move(zombie, 10, 10);
    return fired;
  }

  it('Resolve in suggest rolls the damage and the save and proposes it, the hit points left alone', async () => {
    const card = await fire();
    const told = waitForEvent<AreaDamageEvent>(gm, 'area.damage', WAIT_MS);
    const resolved = waitForEvent<{ id: string; choice: string }>(gm, 'trigger.resolved', WAIT_MS);
    expect(await call(gm, 'trigger.resolve', { id: card.id, choice: 'resolve' })).toMatchObject({ ok: true, id: card.id });
    expect(await resolved).toMatchObject({ id: card.id, choice: 'resolve' });
    const event = await told;
    expect(event).toMatchObject({ tokenId: zombie, when: 'trigger', mode: 'suggest', dice: '5d8', damageType: 'fire', applied: false, save: { ability: 'dex', dc: 30, passed: false } });
    expect(event.amount).toBe(event.rolled);
    expect(await hpOf(zombie)).toBe(60);
  });

  it('Resolve in auto applies it', async () => {
    await setMode('auto');
    const card = await fire();
    expect(card.mode).toBe('auto');
    const told = waitForEvent<AreaDamageEvent>(gm, 'area.damage', WAIT_MS);
    await call(gm, 'trigger.resolve', { id: card.id, choice: 'resolve' });
    const event = await told;
    expect(event).toMatchObject({ mode: 'auto', applied: true });
    expect(await eventually(() => hpOf(zombie), (hp) => hp !== 60)).toBe(60 - event.amount!);
  });

  it('Resolve in manual only says the dice and the DC', async () => {
    await setMode('manual');
    const card = await fire();
    const told = waitForEvent<AreaDamageEvent>(gm, 'area.damage', WAIT_MS);
    await call(gm, 'trigger.resolve', { id: card.id, choice: 'resolve' });
    const event = await told;
    expect(event).toMatchObject({ mode: 'manual', applied: false, dice: '5d8', save: { ability: 'dex', dc: 30 } });
    expect(event.rolled).toBeUndefined();
  });

  it('Skip deals nothing, and a card is answered once', async () => {
    const card = await fire();
    const quiet = expectNoEvent(gm, 'area.damage', 1000);
    expect(await call(gm, 'trigger.resolve', { id: card.id, choice: 'skip' })).toMatchObject({ ok: true });
    await quiet;
    expect(await call(gm, 'trigger.resolve', { id: card.id, choice: 'resolve' })).toMatchObject({ ok: false, error: 'That trigger is no longer waiting' });
    expect(await hpOf(zombie)).toBe(60);
  });

  it('is sent again to a DM page that asks for the areas, until it is answered', async () => {
    const card = await fire();
    const seen: string[] = [];
    const listen = (c: TriggerFiredEvent) => { seen.push(c.id); };
    gm.on('trigger.fired', listen);
    gm.emit('areas:request', { mapId });
    await eventually(async () => seen, (ids) => ids.includes(card.id));
    gm.off('trigger.fired', listen);
    await call(gm, 'trigger.resolve', { id: card.id, choice: 'skip' });
  });

  it('is never the player\'s to answer', async () => {
    const card = await fire();
    expect(await call(player, 'trigger.resolve', { id: card.id, choice: 'resolve' })).toMatchObject({ ok: false, error: 'Only the DM can resolve a trigger' });
    await call(gm, 'trigger.resolve', { id: card.id, choice: 'skip' });
  });
});

describe('placing a trigger', () => {
  it('is the DM\'s alone, even with Players may draw on, but for a glyph its caster hides', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersMayDraw: true } });
    try {
      expect(await place(player, glyph({ hiddenFromPlayers: false }))).toMatchObject({ ok: false, error: 'Only the DM can place a trigger' });
      expect(await place(player, glyph({ onceOnly: false }))).toMatchObject({ ok: false, error: 'Only the DM can place a trigger' });
      // A Glyph of Warding as its caster places it: hidden, once only. Sent to no player, the caster included.
      const silent = expectNoEvent(player, 'area:added', QUIET_MS);
      const gmTold = waitForEvent<{ area: { id: string; authorId: string; hiddenFromPlayers: boolean } }>(gm, 'area:added', WAIT_MS);
      const placed = await place(player, glyph());
      expect(placed.ok).toBe(true);
      expect((await gmTold).area).toMatchObject({ id: placed.id, authorId: playerId, hiddenFromPlayers: true });
      await silent;
      expect(areaIds(await areasFor(mapId, 'PLAYER', playerId))).not.toContain(placed.id);
    } finally {
      await prisma.campaign.update({ where: { id: campaignId }, data: { playersMayDraw: false } });
    }
  });

  it('on a door names a door of this map', async () => {
    expect(await place(gm, glyph({ triggerOn: 'door', triggerDoorId: randomUUID() }))).toMatchObject({ ok: false, error: 'The door that sets the trigger off is not on this map' });
    expect(await place(gm, glyph({ triggerOn: 'door' }))).toMatchObject({ ok: false, error: 'A trigger set off by a door names that door' });
  });
});

// ── Glyph of Warding (D3) ──

/** A closed door on the line x = 9 squares, west of the glyph's square (rows 9 and 10: rows count up from the map's foot). */
const DOOR_ID = randomUUID();
const door = (type = 'door-closed') => ({ id: DOOR_ID, x1: 450, y1: 450, x2: 450, y2: 550, type });

describe('explosive runes', () => {
  it('deal to every creature in its 20-foot burst, the one that set it off among them, never an object', async () => {
    await place(gm, glyph({ burstFt: 20 }));
    const cards: TriggerFiredEvent[] = [];
    const listen = (c: TriggerFiredEvent) => { cards.push(c); };
    gm.on('trigger.fired', listen);
    await move(zombie, 10, 10);
    // The bandit at (8, 12) is 15 feet off; the crate is an object; the player's creature at (2, 2) is far.
    await eventually(async () => cards, (list) => list.length >= 2);
    await sleep(300);
    gm.off('trigger.fired', listen);
    expect(cards.map((c) => c.tokenId).sort()).toEqual([bandit, zombie].sort());
    expect(cards[0]).toMatchObject({ burstFt: 20, triggerOn: 'enter', dice: '5d8' });
  });

  it('a creature that makes its DEX save takes half', async () => {
    // DC 1: the bandit's +1 makes it whatever it rolls.
    await place(gm, glyph({ burstFt: 20, saveDc: 1 }));
    const cards: TriggerFiredEvent[] = [];
    const listen = (c: TriggerFiredEvent) => { cards.push(c); };
    gm.on('trigger.fired', listen);
    await move(zombie, 10, 10);
    await eventually(async () => cards, (list) => list.some((c) => c.tokenId === bandit));
    gm.off('trigger.fired', listen);
    const card = cards.find((c) => c.tokenId === bandit)!;
    const told = waitForEvent<AreaDamageEvent>(gm, 'area.damage', WAIT_MS);
    await call(gm, 'trigger.resolve', { id: card.id, choice: 'resolve' });
    const event = await told;
    expect(event).toMatchObject({ tokenId: bandit, save: { ability: 'dex', dc: 1, passed: true } });
    expect(event.amount).toBe(Math.floor(event.rolled! / 2));
  });
});

describe('a glyph on a door', () => {
  it('goes off when a player opens the door, for the creature nearest, the opener\'s first; the player hears nothing of it', async () => {
    await prisma.map.update({ where: { id: mapId }, data: { wallSegments: [door()] } });
    // The player's creature stands just west of the door; the zombie is nearer the glyph, not the door's opener.
    const near = readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).map((t) => (t.id === playerToken ? { ...t, position: { x: 8, y: 9 } } : t));
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(near) } });
    const placed = await place(gm, glyph({ triggerOn: 'door', triggerDoorId: DOOR_ID }));
    expect(placed.ok).toBe(true);
    // Walking in does not set off a door's glyph.
    const quiet = expectNoEvent(gm, 'trigger.fired', 1000);
    await move(zombie, 10, 10);
    await quiet;
    const fired = waitForEvent<TriggerFiredEvent>(gm, 'trigger.fired', WAIT_MS);
    const playerHearsNothing = Promise.all([expectNoEvent(player, 'trigger.fired', 1500), expectNoEvent(player, 'area:removed', 1500)]);
    player.emit('wall:update', { mapId, segment: door('door-open') });
    expect(await fired).toMatchObject({ areaId: placed.id, tokenId: playerToken, triggerOn: 'door', hidden: true });
    await playerHearsNothing;
    expect(await prisma.mapArea.findUnique({ where: { id: placed.id! } })).toBeNull();
  });
});

describe('a glyph the DM sets off', () => {
  it('fires for the creature named, the DM\'s alone to do', async () => {
    const placed = await place(gm, glyph({ triggerOn: 'manual' }));
    expect(await call(player, 'trigger.fire', { mapId, areaId: placed.id, tokenId: bandit })).toMatchObject({ ok: false, error: 'Only the DM can set a trigger off' });
    expect(await call(gm, 'trigger.fire', { mapId, areaId: placed.id, tokenId: 'nobody' })).toMatchObject({ ok: false, error: 'That creature is not on this map' });
    const fired = waitForEvent<TriggerFiredEvent>(gm, 'trigger.fired', WAIT_MS);
    expect(await call(gm, 'trigger.fire', { mapId, areaId: placed.id, tokenId: bandit })).toMatchObject({ ok: true });
    expect(await fired).toMatchObject({ tokenId: bandit, triggerOn: 'manual' });
    expect(await call(gm, 'trigger.fire', { mapId, areaId: placed.id, tokenId: bandit })).toMatchObject({ ok: false, error: 'That trigger is not on this map' });
  });
});

describe('a spell glyph', () => {
  it('names the spell it holds, and Resolve deals no dice: the DM casts it', async () => {
    await place(gm, glyph({ damage: null, damageType: null, saveAbility: null, saveDc: null, storedSpellName: 'Hold Person', storedSpellLevel: 3 }));
    const fired = waitForEvent<TriggerFiredEvent>(gm, 'trigger.fired', WAIT_MS);
    await move(bandit, 10, 10);
    const card = await fired;
    expect(card).toMatchObject({ tokenId: bandit, dice: null, storedSpell: { id: null, name: 'Hold Person', level: 3 } });
    const quiet = expectNoEvent(gm, 'area.damage', 1000);
    expect(await call(gm, 'trigger.resolve', { id: card.id, choice: 'resolve' })).toMatchObject({ ok: true });
    await quiet;
    expect(await hpOf(bandit)).toBe(60);
  });
});

describe('a glyph on a door with nobody on the map', () => {
  it('still goes off and ends, and the GM gets a card for nobody that deals nothing', async () => {
    await prisma.map.update({ where: { id: mapId }, data: { wallSegments: [door()], tokens: [] } });
    const placed = await place(gm, glyph({ triggerOn: 'door', triggerDoorId: DOOR_ID }));
    const fired = waitForEvent<TriggerFiredEvent>(gm, 'trigger.fired', WAIT_MS);
    gm.emit('wall:update', { mapId, segment: door('door-open') });
    const card = await fired;
    expect(card).toMatchObject({ areaId: placed.id, tokenId: null, tokenName: '', triggerOn: 'door' });
    expect(await prisma.mapArea.findUnique({ where: { id: placed.id! } })).toBeNull();
    const quiet = expectNoEvent(gm, 'area.damage', 1000);
    expect(await call(gm, 'trigger.resolve', { id: card.id, choice: 'resolve' })).toMatchObject({ ok: true });
    await quiet;
  });
});

describe('what a player is sent of a glyph', () => {
  it('once shown, is a trigger without what sets it off, its burst or the spell it holds', async () => {
    const placed = await place(gm, glyph({ hiddenFromPlayers: false, onceOnly: false, burstFt: 20, triggerOn: 'manual', storedSpellName: 'Banishment', storedSpellLevel: 4, glyphSlotLevel: 4 }));
    const asPlayer = (await areasFor(mapId, 'PLAYER', playerId)).find((a) => a.id === placed.id);
    expect(asPlayer).toMatchObject({ kind: 'trigger', triggerOn: 'enter', triggerDoorId: null, burstFt: null, storedSpellId: null, storedSpellName: null, storedSpellLevel: null, glyphSlotLevel: null });
    const asGm = (await areasFor(mapId, 'GM')).find((a) => a.id === placed.id);
    expect(asGm).toMatchObject({ triggerOn: 'manual', burstFt: 20, storedSpellName: 'Banishment', storedSpellLevel: 4, glyphSlotLevel: 4 });
    const shown = waitForEvent<{ areas: Array<{ id: string; burstFt: number | null; storedSpellName: string | null }> }>(player, 'areas:state');
    player.emit('areas:request', { mapId });
    expect((await shown).areas.find((a) => a.id === placed.id)).toMatchObject({ burstFt: null, storedSpellName: null });
  });
});

describe('a player\'s share of a map\'s areas', () => {
  const row = (hiddenFromPlayers: boolean) => {
    const { x, y } = centre(10, 10);
    return { mapId, authorId: playerId, audience: 'ALL' as const, shape: 'cube', anchorX: x, anchorY: y, sizeFt: 5, kind: hiddenFromPlayers ? 'trigger' : 'area', hiddenFromPlayers };
  };

  it('counts only the areas players are sent; hidden glyphs have a limit of their own', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersMayDraw: true } });
    try {
      await prisma.mapArea.createMany({ data: Array.from({ length: 100 }, () => row(true)) });
      // A hundred hidden glyphs: a player still places an area, and is not told of them.
      expect(await place(player, { shape: 'sphere', sizeFt: 10, anchorX: 100, anchorY: 100 })).toMatchObject({ ok: true });
      expect(await place(player, glyph())).toMatchObject({ ok: false, error: 'This map holds 100 glyphs players have hidden already. Ask the DM to clear some.' });
      await prisma.mapArea.deleteMany({ where: { mapId } });
      await prisma.mapArea.createMany({ data: Array.from({ length: 100 }, () => row(false)) });
      expect(await place(player, { shape: 'sphere', sizeFt: 10, anchorX: 100, anchorY: 100 })).toMatchObject({ ok: false, error: 'The players have placed 100 areas on this map already. Erase one, then place it again.' });
      // A hidden glyph is not counted with the areas players are sent.
      expect(await place(player, glyph())).toMatchObject({ ok: true });
    } finally {
      await prisma.campaign.update({ where: { id: campaignId }, data: { playersMayDraw: false } });
    }
  });
});

describe('an open card across a restart', () => {
  it('is kept in the database, read by a server started afresh, and answered there', async () => {
    await place(gm, glyph());
    const fired = waitForEvent<TriggerFiredEvent>(gm, 'trigger.fired', WAIT_MS);
    await move(zombie, 10, 10);
    const card = await fired;
    expect(await prisma.triggerCard.findUnique({ where: { id: card.id } })).toMatchObject({ campaignId, mapId });

    // A module loaded afresh, as a restarted process has it, finds the card.
    let fresh: typeof import('../../services/areaTriggers') | undefined;
    jest.isolateModules(() => { fresh = jest.requireActual<typeof import('../../services/areaTriggers')>('../../services/areaTriggers'); });
    expect((await fresh!.openTriggers(campaignId, mapId)).map((c) => c.id)).toContain(card.id);

    // The server stops and starts again; the DM's page asks for the map's areas and gets the card back.
    for (const socket of open.splice(0)) socket.disconnect();
    await server.close();
    server = await createWsTestServer();
    gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
    player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
    open.push(gm, player);
    const resent: TriggerFiredEvent[] = [];
    const listen = (c: TriggerFiredEvent) => { resent.push(c); };
    gm.on('trigger.fired', listen);
    gm.emit('areas:request', { mapId });
    await eventually(async () => resent, (list) => list.length > 0);
    // Once, however often the server was started: no second card for one firing.
    await sleep(QUIET_MS);
    gm.off('trigger.fired', listen);
    expect(resent).toEqual([card]);
    expect(await prisma.triggerCard.count({ where: { campaignId } })).toBe(1);
    expect(await fresh!.openTriggers(campaignId, mapId)).toEqual([card]);

    const told = waitForEvent<AreaDamageEvent>(gm, 'area.damage', WAIT_MS);
    expect(await call(gm, 'trigger.resolve', { id: card.id, choice: 'resolve' })).toMatchObject({ ok: true, id: card.id });
    expect(await told).toMatchObject({ tokenId: zombie, when: 'trigger', dice: '5d8' });
    expect(await prisma.triggerCard.findUnique({ where: { id: card.id } })).toBeNull();
  });
});
