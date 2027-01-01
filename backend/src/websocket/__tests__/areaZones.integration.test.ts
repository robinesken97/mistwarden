// Added for Mistwarden on 2026-12-14.
/**
 * Zones and auras over the socket (services/areaZones.ts): a GM, a paladin's
 * player and a goblin.
 *
 * - An area that follows a token sits on its centre and moves with it.
 * - Entering a zone puts its effect on the creature, leaving ends it, and
 *   nobody ends it by hand.
 * - Aura of Protection: the paladin's Charisma modifier on the saves of its
 *   side, recomputed as the paladin moves.
 * - Dice on entering: proposed to the GM in `suggest`, applied in `auto`.
 * - A passed save: half, or nothing where the zone's spell takes none on a success.
 * - The round clock ends an area and its effects.
 * - A line that blocks sight is a wall in the map players are sent.
 * - A player may not place a wall, nor have an area follow a token not theirs.
 * - A zone with dice on entering (Moonbeam) deals at most once per creature, area and turn (SRD 5.1), a new fight
 *   being a new turn. In a fight a walk through it counts, judged by the move's path; a drag names none, so a crossing
 *   judged on the straight line is only proposed, also under auto. Outside a fight, and for the GM's REST placing,
 *   only where a move lands counts.
 * - Wall of Fire: entering the wall for the first time on a turn, and ending a turn inside it or within 10 ft of its
 *   burning side, each deal its dice once; starting a turn there, or standing on its cool side, deals nothing.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import request from 'supertest';
import { prisma } from '../../config/database';
import { createWsTestServer, expectNoEvent, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { TEST_PASSWORD, createTestUser } from '../../__tests__/helpers/db';
import { readTokens, toJson } from '../../utils/prisma-json';
import { SRD_SPECIES_FEATURES } from '../../utils/rules/effects/srdFeatures.species';
import { tokenCentre } from '../../utils/tokenCentre';
import { onAreaTurn, passAreaTime, withAreaWalls, zonesAfterAreaRule, zonesAfterCharacter } from '../../services/areaZones';
import * as mapTokens from '../../utils/mapTokens';
import { NO_COVER, tokensSentTo } from '../../utils/spirit-layer';
import { onTurnChange } from '../../services/effectClock';
import { healToken } from '../handlers/damage';
import { afterTokenMoved } from '../../services/tokenMoved';
import type { AreaDamageEvent } from '../../services/areaZones';
import { clearState, setState, type CombatantEntry } from '../initiativeState';
import { dropStaleCrossings, type TriggerFiredEvent } from '../../services/areaTriggers';

jest.setTimeout(30000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string;
let gmEmail: string;
let playerId: string;
let campaignId: string;
let mapId: string;
let paladinChar: string;
let gm: ClientSocket;
let player: ClientSocket;
const open: ClientSocket[] = [];

type Answer = { ok: boolean; error?: string; id?: string };
const FRAME = { width: 20, height: 20, gridSize: 50, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0 };
const paladin = `paladin-${runId}`;
const goblin = `goblin-${runId}`;
const ally = `ally-${runId}`;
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
const zoneRows = () => prisma.activeEffect.findMany({ where: { campaignId, effect: { path: ['source', 'kind'], equals: 'area' } } });
const rowsOf = async (target: { tokenId?: string; characterId?: string }) =>
  (await zoneRows()).filter((r) => (target.tokenId ? r.targetTokenId === target.tokenId : r.targetCharacterId === target.characterId));
const goblinHp = async () => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === goblin)?.hp?.current;

/** Move a token as the GM drags it; the hook runs after the move is told, so what follows is polled for. */
async function move(tokenId: string, x: number, y: number): Promise<void> {
  const moved = waitForEvent(gm, 'token.moved');
  gm.emit('token.move.start', { tokenId, mapId });
  gm.emit('token.move.end', { tokenId, mapId, x, y });
  await moved;
}
const rowsSoon = (target: { tokenId?: string; characterId?: string }, count: number) => eventually(() => rowsOf(target), (rows) => rows.length === count);
/** How long a test waits to see that nothing appears. */
const QUIET_MS = 500;
const DAMAGE_WAIT_MS = 10000;
const place = (socket: ClientSocket, area: Record<string, unknown>) =>
  call(socket, 'area:add', { mapId, area: { shape: 'sphere', anchorX: 500, anchorY: 500, sizeFt: 10, exact: true, element: 'none', ...area } });
const goblinAt = async (current: number) => {
  const { tokens } = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(readTokens(tokens).map((t) => (t.id === goblin ? { ...t, hp: { current, max: 60, temp: 0 } } : t))) } });
};
const setMode = (effects: 'auto' | 'suggest' | 'manual') => prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects } } });

beforeAll(async () => {
  const users = await Promise.all(['gm', 'player'].map((name) =>
    createTestUser({ email: `zone-${name}-${runId}@test.mistwarden.local`, displayName: `Zone ${name}` })));
  [gmId, playerId] = users.map((u) => u.id);
  gmEmail = users[0].email;
  campaignId = (await prisma.campaign.create({ data: { name: `Zone ${runId}`, ownerId: gmId, vibeSettings: {}, status: 'ACTIVE', gameSystem: 'FIFTH_EDITION' } })).id;
  const sheet = { characterName: 'Brann', level: 6, hp: { current: 50, maximum: 50, temporary: 0 }, stats: { charisma: { score: 16 } } };
  paladinChar = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Brann', gameSystem: 'FIFTH_EDITION', data: toJson(sheet) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: playerId, campaignId, role: 'PLAYER', characterIds: [paladinChar] },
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
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await setMode('suggest');
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([
    tok(paladin, 2, 2, { characterId: paladinChar, controlledBy: playerId, type: 'player' }),
    tok(ally, 3, 2, { disposition: 'friendly' }),
    tok(goblin, 15, 15, { disposition: 'hostile', hp: { current: 60, max: 60, temp: 0 }, statBlock: { abilities: { wis: 10 } } }),
  ]) } });
});

afterAll(async () => {
  for (const socket of open) socket.disconnect();
  await server?.close();
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId] } } });
  await prisma.$disconnect();
});

describe('an area that follows a token', () => {
  it('sits on its centre when placed and moves with it', async () => {
    const placed = await place(gm, { followTokenId: paladin, effect: 'protection', anchorX: 1, anchorY: 1, exact: false });
    expect(placed.ok).toBe(true);
    const at = () => prisma.mapArea.findUniqueOrThrow({ where: { id: placed.id! } });
    expect(await at()).toMatchObject({ anchorX: centre(2, 2).x, anchorY: centre(2, 2).y, exact: true });
    const sent = waitForEvent<{ areas: Array<{ id: string; anchorX: number }> }>(player, 'areas:state');
    await move(paladin, 8, 8);
    expect(await eventually(at, (a) => a.anchorX === centre(8, 8).x)).toMatchObject({ anchorX: centre(8, 8).x, anchorY: centre(8, 8).y });
    expect((await sent).areas.find((a) => a.id === placed.id)?.anchorX).toBe(centre(8, 8).x);
  });

  it('is refused for a player on a token they do not control, as is a wall', async () => {
    // The goblin stands under the map's fog: to the player it is not there.
    expect(await place(player, { followTokenId: goblin })).toMatchObject({ ok: false, error: 'The token to follow is not on this map' });
    await prisma.map.update({ where: { id: mapId }, data: { fogEnabled: false } });
    expect(await place(player, { followTokenId: goblin })).toMatchObject({ ok: false, error: 'You can only have an area follow a token you control' });
    await prisma.map.update({ where: { id: mapId }, data: { fogEnabled: true } });
    expect(await place(player, { shape: 'line', widthFt: 5, blocksSight: true })).toMatchObject({ ok: false, error: 'Only the DM can place a wall that blocks sight or movement' });
    expect(await place(gm, { followTokenId: 'nobody' })).toMatchObject({ ok: false, error: 'The token to follow is not on this map' });
  });
});

describe('entering and leaving a zone', () => {
  it('puts its effect on the creature that enters, ends it when it leaves, and nobody ends it by hand', async () => {
    const { x, y } = centre(10, 10);
    const placed = await place(gm, { effect: 'slowed', label: 'Spirit Guardians', anchorX: x, anchorY: y, sizeFt: 15 });
    expect(await rowsOf({ tokenId: goblin })).toEqual([]);
    await move(goblin, 11, 10);
    const [row] = await rowsSoon({ tokenId: goblin }, 1);
    expect(row.effect).toMatchObject({ name: 'Spirit Guardians', source: { kind: 'area', id: placed.id } });
    expect(await call(gm, 'effect.end', { id: row.id })).toMatchObject({ ok: false });
    await move(goblin, 18, 18);
  });

  it('ends the effects with the area', async () => {
    const { x, y } = centre(15, 15);
    const placed = await place(gm, { effect: 'slowed', anchorX: x, anchorY: y });
    expect(await rowsOf({ tokenId: goblin })).toHaveLength(1);
    expect(await call(gm, 'area:remove', { mapId, areaId: placed.id })).toMatchObject({ ok: true });
    expect(await rowsOf({ tokenId: goblin })).toEqual([]);
  });

  it('gives a dead creature no new row', async () => {
    await goblinAt(0);
    const { x, y } = centre(15, 15);
    expect((await place(gm, { effect: 'slowed', anchorX: x, anchorY: y })).ok).toBe(true);
    expect(await rowsOf({ tokenId: goblin })).toEqual([]);
  });

  it('gives no condition to a creature its own damage killed', async () => {
    await setMode('auto');
    await goblinAt(1);
    const { x, y } = centre(10, 10);
    await place(gm, { effect: 'damage', label: 'Flame Ring', damage: '2d6', damageType: 'fire', saveAbility: 'dex', saveDc: 30, anchorX: x, anchorY: y });
    await prisma.mapArea.updateMany({ where: { mapId }, data: { condition: 'restrained' } });
    const told = waitForEvent(gm, 'area.damage', DAMAGE_WAIT_MS);
    await move(goblin, 10, 10);
    await told;
    await sleep(QUIET_MS);
    expect(await goblinHp()).toBe(0);
    expect((await rowsOf({ tokenId: goblin })).filter((r) => JSON.stringify(r.effect).includes('"restrained"'))).toEqual([]);
  });

  it('works out a sheet change only on the maps with an area or an aura', async () => {
    const tokens = [tok(`brann-${runId}`, 2, 2, { characterId: paladinChar, type: 'player' })];
    const bare = (await prisma.map.create({ data: { campaignId, name: 'Road', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 20, gridSize: 50, annotations: [], tokens: toJson(tokens) } })).id;
    const locked = jest.spyOn(mapTokens, 'withMapsLocked');
    try {
      await zonesAfterCharacter(server.io, campaignId, paladinChar);
      expect(locked).not.toHaveBeenCalled();
      await place(gm, { effect: 'slowed', anchorX: 500, anchorY: 500 });
      locked.mockClear();
      await zonesAfterCharacter(server.io, campaignId, paladinChar);
      expect(locked.mock.calls.map(([maps]) => maps)).toEqual([[mapId]]);
    } finally {
      locked.mockRestore();
      await prisma.map.delete({ where: { id: bare } });
    }
  });

  it('refuses an area source in effect.apply', async () => {
    const effect = { name: 'Forged', source: { kind: 'area', name: 'Forged' }, modifiers: [] };
    expect(await call(gm, 'effect.apply', { targets: [{ tokenId: goblin }], effect })).toMatchObject({ ok: false });
  });
});

describe('Aura of Protection', () => {
  it('adds the paladin\'s Charisma modifier to its side\'s saves, and follows the paladin', async () => {
    await place(gm, { followTokenId: paladin, effect: 'protection', label: 'Aura of Protection' });
    const bonus = (r: { effect: unknown }) => (r.effect as { modifiers: Array<{ target: string; amount: number }> }).modifiers[0];
    expect((await rowsOf({ characterId: paladinChar })).map(bonus)).toEqual([{ kind: 'bonus', target: 'save.all', amount: 3 }]);
    expect((await rowsOf({ tokenId: ally })).map(bonus)).toEqual([{ kind: 'bonus', target: 'save.all', amount: 3 }]);
    await move(goblin, 2, 3);
    await sleep(QUIET_MS);
    expect(await rowsOf({ tokenId: goblin })).toEqual([]);
    await move(paladin, 10, 2);
    expect(await rowsSoon({ tokenId: ally }, 0)).toEqual([]);
    expect(await rowsOf({ characterId: paladinChar })).toHaveLength(1);
  });

  it('reaches a dead character once it is revived', async () => {
    const sheet = { characterName: 'Mira', level: 3, hp: { current: 0, maximum: 20, temporary: 0 }, deathSaves: { successes: 0, failures: 3 } };
    const dead = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Mira', gameSystem: 'FIFTH_EDITION', data: toJson(sheet) } })).id;
    const { tokens } = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([...readTokens(tokens), tok(`mira-${runId}`, 2, 3, { characterId: dead, controlledBy: playerId, type: 'player' })]) } });
    await place(gm, { followTokenId: paladin, effect: 'protection', label: 'Aura of Protection' });
    expect(await rowsOf({ characterId: dead })).toEqual([]);
    expect(await call(gm, 'character.hp.update', { characterId: dead, current: 5 })).toMatchObject({ ok: true });
    await rowsSoon({ characterId: dead }, 1);
  });
});

describe('the table rule for who is in an area changes', () => {
  afterEach(async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { rules: {} } });
  });

  it('gives the zone\'s row to a creature that counts only since the change, and takes it back, with no dice on entering', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { rules: { areaHit: 'centre' } } });
    // Large, beside the 10 ft circle: one of its squares is touched, the centre of its space is 132 px off.
    const tokens = readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens);
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens.map((t) => (t.id === goblin ? { ...t, position: { x: 12, y: 10 }, size: { width: 2, height: 2 } } : t))) } });
    const { x, y } = centre(10, 10);
    expect(await place(gm, { effect: 'slowed', label: 'Web', anchorX: x, anchorY: y })).toMatchObject({ ok: true });
    expect(await place(gm, { effect: 'damage', label: 'Moonbeam', damage: '2d10', damageType: 'radiant', anchorX: x, anchorY: y })).toMatchObject({ ok: true });
    expect(await rowsOf({ tokenId: goblin })).toEqual([]);

    const noDice = expectNoEvent(gm, 'area.damage', QUIET_MS);
    await prisma.campaign.update({ where: { id: campaignId }, data: { rules: { areaHit: 'touch' } } });
    await zonesAfterAreaRule(campaignId);
    expect((await rowsOf({ tokenId: goblin })).map((r) => (r.effect as { name: string }).name)).toContain('Web');
    await noDice;
    expect(await goblinHp()).toBe(60);

    await prisma.campaign.update({ where: { id: campaignId }, data: { rules: { areaHit: 'centre' } } });
    await zonesAfterAreaRule(campaignId);
    expect(await rowsOf({ tokenId: goblin })).toEqual([]);
  });
});

describe('dice on entering', () => {
  const zone = () => { const { x, y } = centre(10, 10); return { effect: 'damage', label: 'Moonbeam', damage: '2d10', damageType: 'radiant', saveAbility: 'wis', saveDc: 30, anchorX: x, anchorY: y }; };

  it('are proposed to the GM in suggest, the hit points left alone', async () => {
    await place(gm, zone());
    const told = waitForEvent<AreaDamageEvent>(gm, 'area.damage', DAMAGE_WAIT_MS);
    await move(goblin, 10, 10);
    const event = await told;
    expect(event).toMatchObject({ tokenId: goblin, name: 'Moonbeam', when: 'enter', mode: 'suggest', dice: '2d10', damageType: 'radiant', applied: false, save: { ability: 'wis', dc: 30, passed: false } });
    expect(event.amount).toBe(event.rolled);
    expect(event.rolled).toBeGreaterThanOrEqual(2);
    expect(await goblinHp()).toBe(60);
  });

  it('meet every token of a group move, not only the first', async () => {
    await place(gm, zone());
    const second = `second-${runId}`;
    const tokens = readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens);
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([
      ...tokens.map((t) => (t.id === goblin ? { ...t, position: { x: 10, y: 10 } } : t)),
      tok(second, 10, 11, { disposition: 'hostile', hp: { current: 60, max: 60, temp: 0 }, statBlock: { abilities: { wis: 10 } } }),
    ]) } });
    const told: string[] = [];
    gm.on('area.damage', (e: AreaDamageEvent) => { if (e.when === 'enter') told.push(e.tokenId); });
    const group = [goblin, second];
    for (const tokenId of group) {
      await afterTokenMoved({ campaignId, mapId, tokenId, from: { x: 15, y: 15 }, to: { x: 10, y: 10 }, kind: 'teleport', group });
    }
    await eventually(async () => told, (t) => t.length >= 2);
    await sleep(QUIET_MS);
    gm.off('area.damage');
    expect([...told].sort()).toEqual([goblin, second].sort());
  });

  it('are applied in auto', async () => {
    await setMode('auto');
    await place(gm, zone());
    const told = waitForEvent<AreaDamageEvent>(gm, 'area.damage', DAMAGE_WAIT_MS);
    await move(goblin, 10, 10);
    const event = await told;
    expect(event).toMatchObject({ mode: 'auto', applied: true });
    expect(await eventually(goblinHp, (hp) => hp !== 60)).toBe(60 - event.amount!);
  });

  it('ask and damage no dead creature', async () => {
    await setMode('auto');
    const { tokens } = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(readTokens(tokens).map((t) => (t.id === goblin ? { ...t, hp: { current: 0, max: 60, temp: 0 } } : t))) } });
    await place(gm, zone());
    const heard: unknown[] = [];
    const hear = (event: unknown) => heard.push(event);
    gm.on('area.damage', hear);
    await move(goblin, 10, 10);
    await sleep(QUIET_MS);
    gm.off('area.damage', hear);
    expect(heard).toEqual([]);
  });

  it('a zone a player placed is only proposed in auto, the hit points left alone', async () => {
    await setMode('auto');
    await place(gm, zone());
    await prisma.mapArea.updateMany({ where: { mapId }, data: { authorId: playerId } });
    const told = waitForEvent<AreaDamageEvent>(gm, 'area.damage', DAMAGE_WAIT_MS);
    await move(goblin, 10, 10);
    expect(await told).toMatchObject({ mode: 'suggest', applied: false });
    await sleep(QUIET_MS);
    expect(await goblinHp()).toBe(60);
  });

  it('a zone a player placed stays proposed in suggest', async () => {
    await place(gm, zone());
    await prisma.mapArea.updateMany({ where: { mapId }, data: { authorId: playerId } });
    const told = waitForEvent<AreaDamageEvent>(gm, 'area.damage', DAMAGE_WAIT_MS);
    await move(goblin, 10, 10);
    expect(await told).toMatchObject({ mode: 'suggest', applied: false });
  });

  it('meet a creature that starts its turn inside', async () => {
    await place(gm, zone());
    await move(goblin, 10, 10);
    await rowsSoon({ tokenId: goblin }, 1);
    await sleep(QUIET_MS); // the entering roll is told first
    const told = waitForEvent<AreaDamageEvent>(gm, 'area.damage', DAMAGE_WAIT_MS);
    await onAreaTurn(server.io, campaignId, { prev: null, next: goblin, roundWrapped: false });
    expect(await told).toMatchObject({ tokenId: goblin, when: 'turnStart', mode: 'suggest', applied: false });
  });

  it('an aura that waits for a condition follows one ticked on the token by hand', async () => {
    const effect = { name: 'Leaden Fear', source: { kind: 'feature', name: 'Leaden Fear' }, modifiers: [{ kind: 'aura', feet: 60, reach: 'all', grants: { speed: 0, onlyIf: 'frightened' } }] };
    const holder = await prisma.activeEffect.create({ data: { campaignId, targetTokenId: goblin, effect: toJson(effect) } });
    const agent = request.agent(createTestApp());
    await agent.post('/api/auth/login').send({ email: gmEmail, password: TEST_PASSWORD }).expect(200);
    const mark = (conditions: string[], hiddenConditions: string[] = []) => agent.put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/${goblin}`).send({ conditions, hiddenConditions }).expect(200);
    const rows = async () => (await rowsOf({ tokenId: goblin })).map((r) => r.hidden);
    try {
      await mark(['Frightened']);
      expect(await rows()).toEqual([false]);
      await mark(['Frightened'], ['Frightened']);
      expect(await rows()).toEqual([true]);
      await mark([]);
      expect(await rows()).toEqual([]);
    } finally {
      await prisma.activeEffect.delete({ where: { id: holder.id } });
    }
  });

  // Healed or set by hand: it takes the area's row where it stands, and has not entered anything.
  it.each([
    ['healed', async () => { await healToken(server.io, campaignId, goblin, 10); }],
    ['given hit points by the DM', async () => {
      const agent = request.agent(createTestApp());
      await agent.post('/api/auth/login').send({ email: gmEmail, password: TEST_PASSWORD }).expect(200);
      await agent.put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/${goblin}`).send({ hp: { current: 10, max: 60, temp: 0 } }).expect(200);
    }],
  ])('meet a dead creature %s inside at its next turn, not as one that entered', async (_how, revive) => {
    await goblinAt(0);
    const { x, y } = centre(15, 15);
    await place(gm, { ...zone(), anchorX: x, anchorY: y });
    expect(await rowsOf({ tokenId: goblin })).toEqual([]);
    const noEntry = expectNoEvent(gm, 'area.damage', QUIET_MS);
    await revive();
    await rowsSoon({ tokenId: goblin }, 1);
    await noEntry;
    const told = waitForEvent<AreaDamageEvent>(gm, 'area.damage', DAMAGE_WAIT_MS);
    await onAreaTurn(server.io, campaignId, { prev: null, next: goblin, roundWrapped: false });
    expect(await told).toMatchObject({ tokenId: goblin, when: 'turnStart' });
  });

  it('meet at its turn a creature that stands again without a row', async () => {
    await goblinAt(0);
    const { x, y } = centre(15, 15);
    await place(gm, { ...zone(), anchorX: x, anchorY: y });
    await goblinAt(10);
    const told = waitForEvent<AreaDamageEvent>(gm, 'area.damage', DAMAGE_WAIT_MS);
    await onAreaTurn(server.io, campaignId, { prev: null, next: goblin, roundWrapped: false });
    expect(await told).toMatchObject({ tokenId: goblin, when: 'turnStart' });
  });

  it('are only said in manual', async () => {
    await setMode('manual');
    await place(gm, zone());
    const told = waitForEvent<AreaDamageEvent>(gm, 'area.damage', DAMAGE_WAIT_MS);
    await move(goblin, 10, 10);
    const event = await told;
    expect(event).toMatchObject({ mode: 'manual', applied: false, dice: '2d10', save: { ability: 'wis', dc: 30 } });
    expect(event.rolled).toBeUndefined();
    expect(await goblinHp()).toBe(60);
  });
});

describe('damage dealt back for a zone\'s', () => {
  const WARD = { name: 'Bitter Ward', source: { kind: 'feature', name: 'Bitter Ward' }, modifiers: [{ kind: 'reflect', on: 'damage', types: ['psychic'], amount: 'same', type: 'psychic' }] };
  const at = centre(10, 10);
  const zone = async (concentrationOf: string | null) => {
    expect(await place(gm, { effect: 'damage', label: 'Mind Fog', damage: '1d4+5', damageType: 'psychic', anchorX: at.x, anchorY: at.y })).toMatchObject({ ok: true });
    await prisma.mapArea.updateMany({ where: { mapId }, data: { concentrationOf } });
  };
  const brannHp = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: paladinChar } })).data as { hp: { current: number } }).hp.current;
  const sheetWith = (features: object[]) => prisma.character.update({ where: { id: paladinChar }, data: { data: toJson({ characterName: 'Brann', level: 6, hp: { current: 50, maximum: 50, temporary: 0 }, stats: { charisma: { score: 16 } }, featuresAndTraits: features }) } });
  const enter = async (tokenId: string) => {
    const told = waitForEvent(gm, 'area.damage', DAMAGE_WAIT_MS);
    // The d4 shows a 1: 6 damage.
    const random = jest.spyOn(Math, 'random').mockReturnValue(0.1);
    await move(tokenId, 10, 10);
    await told;
    await sleep(QUIET_MS);
    random.mockRestore();
  };
  beforeEach(async () => { await setMode('auto'); await sheetWith([{ name: 'Bitter Ward', effects: [WARD] }]); });
  afterAll(() => sheetWith([]));

  it('comes once to the creature that keeps the zone up, and is not dealt back again', async () => {
    await prisma.activeEffect.create({ data: { campaignId, targetTokenId: goblin, effect: toJson(WARD) } });
    await zone(goblin);
    await enter(paladin);
    expect([await brannHp(), await goblinHp()]).toEqual([44, 54]);
  });

  it('comes to the character that keeps it up, from a creature without a sheet', async () => {
    await sheetWith([]);
    await prisma.activeEffect.create({ data: { campaignId, targetTokenId: goblin, effect: toJson(WARD) } });
    await zone(paladinChar);
    await enter(goblin);
    expect([await brannHp(), await goblinHp()]).toEqual([44, 54]);
  });

  it.each([['a zone nobody keeps up', () => null], ['one of its own', () => paladinChar]])('is nothing for %s', async (_what, by) => {
    await zone(by());
    await enter(paladin);
    expect([await brannHp(), await goblinHp()]).toEqual([44, 60]);
  });
});

describe('an instant spell\'s area (Fireball, 8d6)', () => {
  // What the map's Spell area card sends for it: no clock (Instantaneous has no rounds), effect, dice, save and type of the
  // spell. Its damage was dealt by the cast, so the template keeps none of them (utils/spells.ts spellAoE).
  const fireball = () => { const { x, y } = centre(10, 10); return { label: 'Fireball', element: 'fire', sizeFt: 20, anchorX: x, anchorY: y, remainingRounds: null, effect: 'none', damageWhen: 'enter' }; };

  it('deals nothing to a creature that walks into it later', async () => {
    await place(gm, fireball());
    const told: AreaDamageEvent[] = [];
    gm.on('area.damage', (e: AreaDamageEvent) => told.push(e));
    await move(goblin, 10, 10);
    await sleep(QUIET_MS);
    gm.off('area.damage');
    expect(told).toEqual([]);
    expect(await goblinHp()).toBe(60);
  });

  it('deals nothing to a creature that starts its turn inside', async () => {
    await place(gm, fireball());
    await move(goblin, 10, 10);
    await sleep(QUIET_MS); // what the entering would tell comes first
    const told: AreaDamageEvent[] = [];
    gm.on('area.damage', (e: AreaDamageEvent) => told.push(e));
    await onAreaTurn(server.io, campaignId, { prev: null, next: goblin, roundWrapped: false });
    await sleep(QUIET_MS);
    gm.off('area.damage');
    expect(told).toEqual([]);
    expect(await goblinHp()).toBe(60);
  });
});

describe('a passed save on a zone', () => {
  // DC 1: the goblin (Wisdom 10) always passes.
  const easy = (extra: Record<string, unknown>) => { const { x, y } = centre(10, 10); return { effect: 'damage', damage: '4d10', damageType: 'radiant', saveAbility: 'wis', saveDc: 1, anchorX: x, anchorY: y, ...extra }; };
  const passedOn = async (area: Record<string, unknown>) => {
    await setMode('auto');
    await place(gm, easy(area));
    const told = waitForEvent<AreaDamageEvent>(gm, 'area.damage', DAMAGE_WAIT_MS);
    await move(goblin, 10, 10);
    const event = await told;
    expect(event.save).toMatchObject({ passed: true });
    return event;
  };

  it('takes nothing where the zone\'s spell takes none on a success, by its id', async () => {
    const spell = await prisma.spellTemplate.create({ data: { name: `Glow ${runId}`, campaignId, level: 2, saveAbility: 'wisdom', saveEffect: 'none' } });
    const event = await passedOn({ label: 'Renamed glow', spellId: spell.id });
    expect(event).toMatchObject({ amount: 0, applied: false });
    await sleep(QUIET_MS);
    expect(await goblinHp()).toBe(60);
  });

  it('takes nothing where the zone is labelled with such a spell\'s name', async () => {
    await prisma.spellTemplate.create({ data: { name: `Shine ${runId}`, campaignId, level: 2, saveAbility: 'wisdom', saveEffect: 'none' } });
    expect(await passedOn({ label: `Shine ${runId}` })).toMatchObject({ amount: 0, applied: false });
  });

  it('takes half where the spell says half, and where the zone has no spell', async () => {
    const spell = await prisma.spellTemplate.create({ data: { name: `Beam ${runId}`, campaignId, level: 2, saveAbility: 'wisdom', saveEffect: 'half' } });
    const halved = await passedOn({ label: 'Beam', spellId: spell.id });
    expect(halved.amount).toBe(Math.floor(halved.rolled! / 2));
    await prisma.mapArea.deleteMany({ where: { mapId } });
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([tok(goblin, 15, 15, { disposition: 'hostile', hp: { current: 60, max: 60, temp: 0 }, statBlock: { abilities: { wis: 10 } } })]) } });
    const plain = await passedOn({ label: `Nameless ${runId}` });
    expect(plain.amount).toBe(Math.floor(plain.rolled! / 2));
  });
});

describe('a save on a zone that nothing decides', () => {
  const under = async (area: Record<string, unknown>) => {
    const { x, y } = centre(10, 10);
    await setMode('auto');
    expect(await place(gm, { effect: 'damage', damage: '4d10', damageType: 'radiant', saveAbility: 'wis', anchorX: x, anchorY: y, ...area })).toMatchObject({ ok: true });
    const told = waitForEvent<AreaDamageEvent>(gm, 'area.damage', DAMAGE_WAIT_MS);
    await move(goblin, 10, 10);
    const event = await told;
    await sleep(QUIET_MS);
    return event;
  };

  it('is the DM\'s under auto: a pass its spell does not say the damage of, and a save without a DC', async () => {
    const spell = await prisma.spellTemplate.create({ data: { name: `Unread ${runId}`, campaignId, level: 2, saveAbility: 'wisdom' } });
    const passed = await under({ label: spell.name, spellId: spell.id, saveDc: 1 });
    expect(passed).toMatchObject({ mode: 'suggest', applied: false, shareId: expect.any(String), save: { passed: true }, amount: Math.floor(passed.rolled! / 2) });
    expect(await goblinHp()).toBe(60);

    await prisma.mapArea.deleteMany({ where: { mapId } });
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([tok(goblin, 15, 15, { disposition: 'hostile', hp: { current: 60, max: 60, temp: 0 }, statBlock: { abilities: { wis: 10 } } })]) } });
    const noDc = await under({ label: `Nameless ${runId}` });
    expect(noDc).toMatchObject({ mode: 'suggest', applied: false, shareId: expect.any(String), save: { passed: null }, amount: noDc.rolled });
    expect(await goblinHp()).toBe(60);
  });

  it('lands a failure at once, whatever its spell leaves unsaid', async () => {
    const spell = await prisma.spellTemplate.create({ data: { name: `Unsaid ${runId}`, campaignId, level: 2, saveAbility: 'wisdom' } });
    const failed = await under({ label: spell.name, spellId: spell.id, saveDc: 30 });
    expect(failed).toMatchObject({ mode: 'auto', applied: true, amount: failed.rolled });
    expect(await goblinHp()).toBe(60 - failed.amount!);
  });
});

describe('a caster whose spells ignore a resistance', () => {
  it('does so with a zone it concentrates on, whose dice then count as at least so much', async () => {
    await setMode('auto');
    const spell = await prisma.spellTemplate.create({ data: { name: `Embers ${runId}`, campaignId, level: 2, saveAbility: 'dexterity', saveEffect: 'half' } });
    const { data } = await prisma.character.findUniqueOrThrow({ where: { id: paladinChar } });
    const pierce = { name: 'Test Pierce', description: '', effects: [{ name: 'Test Pierce', source: { kind: 'feature', name: 'Test Pierce' }, modifiers: [{ kind: 'defensePierce', damage: ['fire'], pierce: 'ignoreResistance', spell: true, leastDie: 4 }] }] };
    await prisma.character.update({ where: { id: paladinChar }, data: { data: toJson({ ...(data as object), concentration: { spell: spell.name, startedAt: new Date().toISOString() }, featuresAndTraits: [pierce] }) } });
    const { x, y } = centre(10, 10);
    const burn = async (held: string | null) => {
      await prisma.mapArea.deleteMany({ where: { mapId } });
      await prisma.activeEffect.deleteMany({ where: { campaignId } });
      await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([tok(goblin, 15, 15, { disposition: 'hostile', hp: { current: 60, max: 60, temp: 0 }, statBlock: { abilities: { dex: 10 }, damageResistances: 'fire' } })]) } });
      const answer = await place(gm, { effect: 'damage', label: spell.name, spellId: spell.id, damage: '5d4', damageType: 'fire', anchorX: x, anchorY: y, concentrationOf: held });
      expect(answer).toMatchObject({ ok: true });
      const told = waitForEvent<AreaDamageEvent>(gm, 'area.damage', DAMAGE_WAIT_MS);
      await move(goblin, 10, 10);
      const event = await told;
      return { rolled: event.rolled!, lost: 60 - (await eventually(goblinHp, (hp) => hp !== 60))! };
    };
    try {
      expect(await burn(paladinChar)).toEqual({ rolled: 20, lost: 20 });
      const plain = await burn(null);
      expect(plain.lost).toBe(Math.floor(plain.rolled / 2));
    } finally {
      await prisma.character.update({ where: { id: paladinChar }, data: { data: toJson(data) } });
    }
  });
});

describe('Evasion in a zone', () => {
  it('takes nothing on a passed Dexterity save and half on a failed one', async () => {
    await setMode('auto');
    const { x, y } = centre(10, 10);
    for (const [saveDc, share] of [[1, 0], [30, 0.5]]) {
      await prisma.mapArea.deleteMany({ where: { mapId } });
      await prisma.activeEffect.deleteMany({ where: { campaignId } });
      await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([tok(goblin, 15, 15, { disposition: 'hostile', hp: { current: 60, max: 60, temp: 0 }, statBlock: { abilities: { dex: 10 }, traits: [{ name: 'Evasion', description: '' }] } })]) } });
      await place(gm, { effect: 'damage', label: `Flames ${saveDc}`, damage: '4d10', damageType: 'fire', saveAbility: 'dex', saveDc, anchorX: x, anchorY: y });
      const told = waitForEvent<AreaDamageEvent>(gm, 'area.damage', DAMAGE_WAIT_MS);
      await move(goblin, 10, 10);
      const event = await told;
      expect(event.amount).toBe(Math.floor(event.rolled! * share));
    }
  });
});

describe('what a save on a zone is against', () => {
  it('counts a dwarf\'s advantage against poison in a poison cloud, and not in fire', async () => {
    await setMode('auto');
    const before = (await prisma.character.findUniqueOrThrow({ where: { id: paladinChar } })).data;
    await prisma.character.update({ where: { id: paladinChar }, data: { data: toJson({ ...(before as object), featuresAndTraits: [{ name: 'Dwarven Resilience', description: '', ...SRD_SPECIES_FEATURES['species:dwarf:dwarven resilience'] }] }) } });
    const { x, y } = centre(10, 10);
    const saves: string[] = [];
    for (const damageType of ['poison', 'fire']) {
      await place(gm, { effect: 'damage', label: `Cloud ${damageType}`, damage: '1d4', damageType, saveAbility: 'con', saveDc: 10, anchorX: x, anchorY: y });
      const told = waitForEvent<AreaDamageEvent>(gm, 'area.damage', DAMAGE_WAIT_MS);
      await move(paladin, 10, 10);
      await told;
      saves.push((await prisma.diceRoll.findFirstOrThrow({ where: { campaignId, kind: 'save' }, orderBy: { rolledAt: 'desc' } })).expression.slice(0, 7));
      await prisma.mapArea.deleteMany({ where: { mapId } });
      await prisma.activeEffect.deleteMany({ where: { campaignId } });
      await move(paladin, 2, 2);
    }
    await prisma.character.update({ where: { id: paladinChar }, data: { data: toJson(before) } });
    expect(saves).toEqual(['2d20kh1', expect.stringMatching(/^1d20/)]);
  });
});

// Mistwarden, 2026-12-14: cover from the area's point of origin on a Dexterity save (Campaign.optionalRules.cover).
describe('cover on a Dexterity save', () => {
  const zone = () => { const { x, y } = centre(10, 10); return { effect: 'damage', label: 'Flame Ring', damage: '2d6', damageType: 'fire', saveAbility: 'dex', saveDc: 30, anchorX: x, anchorY: y }; };
  // A wall on the grid line between square 10 and square 11, from end to end of the ring.
  const wallBetween = { id: 'w1', x1: 550, y1: 200, x2: 550, y2: 800, type: 'wall' };
  const dexGoblin = async () => {
    const tokens = readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens)
      .map((t) => (t.id === goblin ? { ...t, statBlock: { abilities: { dex: 10 } } } : t));
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens), wallSegments: toJson([wallBetween]) } });
  };
  const lastSave = () => prisma.diceRoll.findFirst({ where: { campaignId, purpose: { startsWith: 'Dexterity Save (Flame Ring)' } }, orderBy: { rolledAt: 'desc' } });

  afterEach(async () => {
    await prisma.map.update({ where: { id: mapId }, data: { wallSegments: toJson([]) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { optionalRules: {} } });
  });

  it('rolls the save with disadvantage where its caster\'s own aura says so, for a zone without a spell too', async () => {
    await dexGoblin();
    const effect = { name: 'Test Hex Ring', source: { kind: 'feature', name: 'Test Hex Ring' }, modifiers: [{ kind: 'aura', feet: 600, reach: 'enemies', grants: { saveDisadvantage: { ofHolder: true } } }] };
    expect(await call(gm, 'effect.apply', { targets: [{ characterId: paladinChar }], effect })).toMatchObject({ ok: true });
    await rowsSoon({ tokenId: goblin }, 1);
    for (const [followTokenId, dice] of [[paladin, '2d20kl1'], [ally, '1d20']]) {
      await move(followTokenId, 10, 10);
      await place(gm, { ...zone(), followTokenId });
      const told = waitForEvent<AreaDamageEvent>(gm, 'area.damage', DAMAGE_WAIT_MS);
      await move(goblin, 11, 10);
      await told;
      expect([followTokenId, (await lastSave())?.expression.split(/[+-]/)[0]]).toEqual([followTokenId, dice]);
      await prisma.mapArea.deleteMany({ where: { mapId, label: 'Flame Ring' } });
      await move(goblin, 18, 18);
      await move(followTokenId, 2, 2);
    }
  });

  it('adds the cover the walls give to the save, and names it', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { optionalRules: { cover: true } } });
    await dexGoblin();
    await place(gm, zone());
    const told = waitForEvent<AreaDamageEvent>(gm, 'area.damage', DAMAGE_WAIT_MS);
    await move(goblin, 11, 10);
    await told;
    const roll = await lastSave();
    expect(roll?.purpose).toBe('Dexterity Save (Flame Ring) (Total cover +5 Dex save)');
    expect(roll?.expression).toBe('1d20+5');
  });

  it('counts half cover an effect gives where the walls give less, never on top, and not one the DM alone knows of', async () => {
    await dexGoblin();
    const give = async (hidden: boolean) => prisma.activeEffect.create({ data: { campaignId, targetTokenId: goblin, hidden, effect: toJson({ name: 'Test Bulwark', source: { kind: 'feature', name: 'Test Bulwark' }, modifiers: [{ kind: 'cover', level: 'half' }] }) } });
    const saved = async () => {
      await place(gm, zone());
      const told = waitForEvent<AreaDamageEvent>(gm, 'area.damage', DAMAGE_WAIT_MS);
      await move(goblin, 11, 10);
      await told;
      const roll = await lastSave();
      await prisma.mapArea.deleteMany({ where: { mapId, label: 'Flame Ring' } });
      await move(goblin, 18, 18);
      return [roll?.expression, roll?.purpose];
    };
    const row = await give(false);
    expect(await saved()).toEqual(['1d20+2', 'Dexterity Save (Flame Ring) (Half cover +2 Dex save)']);
    await prisma.campaign.update({ where: { id: campaignId }, data: { optionalRules: { cover: true } } });
    expect((await saved())[0]).toBe('1d20+5');
    await prisma.campaign.update({ where: { id: campaignId }, data: { optionalRules: {} } });
    await prisma.activeEffect.delete({ where: { id: row.id } });
    const secret = await give(true);
    expect((await saved())[0]).toBe('1d20+0');
    await prisma.activeEffect.delete({ where: { id: secret.id } });
  });

  it('gives none in total cover to a creature that a spell reaches round the corner, and no save to one it does not reach', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { optionalRules: { cover: true } } });
    await dexGoblin();
    await place(gm, zone());
    const spell = (label: string) => prisma.mapArea.updateMany({ where: { mapId, damage: '2d6', damageType: 'fire' }, data: { spellId: 'spell', label } });
    await spell('Flame Ring');
    const rolls = () => prisma.diceRoll.count({ where: { campaignId } });
    const before = await rolls();
    await move(goblin, 11, 10);
    await new Promise((r) => setTimeout(r, 300));
    expect(await rolls()).toBe(before);
    await move(goblin, 18, 18);
    await spell('Fireball');
    const told = waitForEvent<AreaDamageEvent>(gm, 'area.damage', DAMAGE_WAIT_MS);
    await move(goblin, 11, 10);
    await told;
    const roll = await prisma.diceRoll.findFirst({ where: { campaignId, purpose: { startsWith: 'Dexterity Save (Fireball)' } }, orderBy: { rolledAt: 'desc' } });
    expect(roll).toMatchObject({ purpose: 'Dexterity Save (Fireball)', expression: '1d20+0' });
  });

  it('adds nothing while the campaign plays without cover', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { optionalRules: { cover: false } } });
    await dexGoblin();
    await place(gm, zone());
    const told = waitForEvent<AreaDamageEvent>(gm, 'area.damage', DAMAGE_WAIT_MS);
    await move(goblin, 11, 10);
    await told;
    const roll = await lastSave();
    expect(roll?.purpose).toBe('Dexterity Save (Flame Ring)');
    expect(roll?.expression).toBe('1d20+0');
  });
});

describe('the round clock', () => {
  it('ends an area at 0, and its effects with it', async () => {
    const { x, y } = centre(15, 15);
    const placed = await place(gm, { effect: 'slowed', anchorX: x, anchorY: y, remainingRounds: 2 });
    expect(await rowsOf({ tokenId: goblin })).toHaveLength(1);
    await onAreaTurn(server.io, campaignId, { prev: null, next: null, roundWrapped: true });
    expect(await prisma.mapArea.findUnique({ where: { id: placed.id! } })).toMatchObject({ remainingRounds: 1 });
    const removed = waitForEvent<{ areaId: string }>(player, 'area:removed');
    await onAreaTurn(server.io, campaignId, { prev: null, next: null, roundWrapped: true });
    expect((await removed).areaId).toBe(placed.id);
    expect(await prisma.mapArea.findUnique({ where: { id: placed.id! } })).toBeNull();
    expect(await rowsOf({ tokenId: goblin })).toEqual([]);
  });

  it('counts ten rounds a minute when time passes', async () => {
    const placed = await place(gm, { effect: 'slowed', remainingRounds: 15 });
    await passAreaTime(server.io, campaignId, 1);
    expect(await prisma.mapArea.findUnique({ where: { id: placed.id! } })).toMatchObject({ remainingRounds: 5 });
    await passAreaTime(server.io, campaignId, 1);
    expect(await prisma.mapArea.findUnique({ where: { id: placed.id! } })).toBeNull();
  });
});

describe('the round clock by hand', () => {
  it('counts an area to 0, keeps it, and tells the DM once', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effectClock: 'manual' } } });
    const told: string[] = [];
    const on = (payload: { text: string }) => { told.push(payload.text); };
    gm.on('effect.hook', on);
    try {
      const byTurn = await place(gm, { effect: 'slowed', remainingRounds: 1 });
      const byTime = await place(gm, { effect: 'slowed', remainingRounds: 5, label: 'Web' });
      await onAreaTurn(server.io, campaignId, { prev: null, next: null, roundWrapped: true });
      await passAreaTime(server.io, campaignId, 1);
      await passAreaTime(server.io, campaignId, 1);
      await new Promise((resolve) => setTimeout(resolve, 200));
      for (const id of [byTurn.id!, byTime.id!]) expect(await prisma.mapArea.findUnique({ where: { id } })).toMatchObject({ remainingRounds: 0 });
      expect(told).toEqual(['Slowed: its time is over. Remove the area to end it.', 'Web: its time is over. Remove the area to end it.']);
    } finally {
      gm.off('effect.hook', on);
      await prisma.campaign.update({ where: { id: campaignId }, data: { automation: {} } });
    }
  });
});

describe('a wall that blocks sight', () => {
  it('is a wall in the map players are sent, so a token behind it is not sent', async () => {
    // A wall down the map's middle, from top to bottom; the paladin on the left, the goblin on the right.
    await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: true, globalIllumination: true } });
    const before = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
    const sent = async () => tokensSentTo(NO_COVER, await withAreaWalls(await prisma.map.findUniqueOrThrow({ where: { id: mapId } })), 'PLAYER', false, playerId).map((t) => t.id);
    expect(await sent()).toContain(goblin);
    // A DM-only wall is no player's.
    expect(await place(gm, { shape: 'line', widthFt: 5, anchorX: 500, anchorY: 0, angle: Math.PI / 2, sizeFt: 100, blocksSight: true, audience: 'GM' })).toMatchObject({ ok: true });
    expect((await withAreaWalls(before)).wallSegments).toEqual(before.wallSegments);
    expect(await sent()).toContain(goblin);
    expect(await place(gm, { shape: 'line', widthFt: 5, anchorX: 500, anchorY: 0, angle: Math.PI / 2, sizeFt: 100, blocksSight: true })).toMatchObject({ ok: true });
    const walls = (await withAreaWalls(before)).wallSegments as Array<{ type: string; x1: number; x2: number }>;
    expect(walls).toEqual([expect.objectContaining({ type: 'wall', x1: 500, x2: 500 })]);
    expect(await sent()).not.toContain(goblin);
    await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: false } });
  });
});

// ── Once per creature, area and turn (SRD 5.1) ──

const combatant = (tokenId: string): CombatantEntry => ({
  tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: 'npc', disposition: null, characterId: null,
});
/** A fight in round `round` on `current`'s turn, its `begun`-th; the goblin and the paladin in it. */
const fightOn = (current: string, begun = 1, round = 1) => setState(campaignId, {
  active: true, round, currentTokenId: current, combatants: [combatant(goblin), combatant(paladin)], turnId: randomUUID(), turnsBegun: { [current]: begun },
});
interface Heard { told: AreaDamageEvent[]; cards: TriggerFiredEvent[]; closed: Array<{ id: string; choice: string }>; player: string[] }
/** What the GM is told (`area.damage`, `trigger.fired`) and every event the player gets while `act` runs, until `until` holds and then nothing more comes. */
async function during(act: () => Promise<void>, until: (heard: Heard) => boolean = () => true): Promise<Heard> {
  const heard: Heard = { told: [], cards: [], closed: [], player: [] };
  const told = (event: AreaDamageEvent) => { heard.told.push(event); };
  const card = (event: TriggerFiredEvent) => { heard.cards.push(event); };
  const any = (event: string) => { heard.player.push(event); };
  const closed = (event: { id: string; choice: string }) => { heard.closed.push(event); };
  gm.on('area.damage', told);
  gm.on('trigger.resolved', closed);
  gm.on('trigger.fired', card);
  player.onAny(any);
  try {
    await act();
    await eventually(async () => heard, until);
    await sleep(QUIET_MS * 2);
  } finally {
    gm.off('area.damage', told);
    gm.off('trigger.fired', card);
    gm.off('trigger.resolved', closed);
    player.offAny(any);
  }
  return heard;
}
/** Every `area.damage` the GM is told while `act` runs, once at least `atLeast` have come and then nothing more. */
const damageDuring = async (act: () => Promise<void>, atLeast = 0) => (await during(act, (h) => h.told.length >= atLeast)).told;
const onGoblin = (events: AreaDamageEvent[], when: AreaDamageEvent['when']) => events.filter((e) => e.tokenId === goblin && e.when === when);
const setGoblin = async (x: number, y: number) => {
  const tokens = readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens);
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens.map((t) => (t.id === goblin ? { ...t, position: { x, y } } : t))) } });
};

describe('a zone with dice on entering, once per creature, area and turn', () => {
  // Moonbeam: a 5 ft radius on cell (10, 10), so the cells next to it are inside too.
  const moonbeam = () => { const { x, y } = centre(10, 10); return { effect: 'damage', label: 'Moonbeam', damage: '2d10', damageType: 'radiant', saveAbility: 'wis', saveDc: 30, sizeFt: 5, anchorX: x, anchorY: y }; };
  afterEach(() => clearState(campaignId));

  it('in a fight, a counted move meets it on its way: across it at once, round it not at all', async () => {
    await setMode('auto');
    await place(gm, moonbeam());
    await setGoblin(6, 10);
    fightOn(goblin);
    const crossed = await during(() => move(goblin, 14, 10), (h) => h.told.length >= 1);
    expect(onGoblin(crossed.told, 'enter')).toEqual([expect.objectContaining({ mode: 'auto', applied: true })]);
    expect(crossed.cards).toEqual([]);
    await prisma.mapArea.deleteMany({ where: { mapId } });
    await place(gm, { ...moonbeam(), difficultTerrain: true });
    await setGoblin(6, 10);
    fightOn(goblin, 2, 2);
    const round = await during(() => move(goblin, 14, 10));
    expect([round.told, round.cards]).toEqual([[], []]);
  });

  /** The goblin dragged from one side of Moonbeam to the other in its turn, the movement rule off: no way is known, so only the straight line shows the crossing. */
  const dragAcross = async () => {
    const { automation } = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { automation: true } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { ...(automation as object), movement: 'manual' } } });
    await place(gm, moonbeam());
    await setGoblin(6, 10);
    fightOn(goblin);
    return during(() => move(goblin, 14, 10), (h) => h.cards.length >= 1);
  };

  it('in a fight, a drag across it is a card to the GMs alone: nothing rolled, nothing told, no hit points taken, under auto too', async () => {
    await setMode('auto');
    const heard = await dragAcross();
    expect(heard.cards).toEqual([expect.objectContaining({ areaId: expect.any(String), tokenId: goblin, name: 'Moonbeam', dice: '2d10', mode: 'auto', triggerOn: 'enter', onceOnly: false, crossingTurn: expect.any(String) })]);
    expect(heard.told).toEqual([]);
    expect(heard.player.filter((e) => /dice|trigger|area\.damage/.test(e))).toEqual([]);
    expect(await goblinHp()).toBe(60);
  });

  it('resolved, the crossing is dealt and is the turn\'s entry: landing in it later that turn deals nothing more', async () => {
    await setMode('auto');
    const [card] = (await dragAcross()).cards;
    const resolved = await during(async () => { expect(await call(gm, 'trigger.resolve', { id: card.id, choice: 'resolve' })).toMatchObject({ ok: true }); }, (h) => h.told.length >= 1);
    expect(onGoblin(resolved.told, 'trigger')).toEqual([expect.objectContaining({ mode: 'auto', applied: true })]);
    expect(await goblinHp()).toBe(60 - resolved.told[0].amount!);
    const landed = await damageDuring(() => move(goblin, 10, 10));
    expect(onGoblin(landed, 'enter')).toEqual([]);
  });

  it('skipped, the crossing leaves the turn\'s entry unused: landing in it later that turn deals once', async () => {
    const [card] = (await dragAcross()).cards;
    const skipped = await during(async () => { expect(await call(gm, 'trigger.resolve', { id: card.id, choice: 'skip' })).toMatchObject({ ok: true }); });
    expect(skipped.told).toEqual([]);
    const landed = await damageDuring(() => move(goblin, 10, 10), 1);
    expect(onGoblin(landed, 'enter')).toHaveLength(1);
  });

  describe('a crossing card', () => {
    const cardRows = () => prisma.triggerCard.findMany({ where: { campaignId }, orderBy: { createdAt: 'asc' } });
    /** Nothing of a crossing, its refresh or its drop reaches the player: no trigger event, no dice, no damage, no message. */
    const playerHeardNothing = (heard: Heard) => expect(heard.player.filter((e) => /dice|trigger|area\.damage|message|chat/.test(e))).toEqual([]);
    afterEach(() => prisma.triggerCard.deleteMany({ where: { campaignId } }));

    it('is one per zone, creature and turn: a second crossing refreshes it and makes no second, sending nothing', async () => {
      const [card] = (await dragAcross()).cards;
      const [was] = await cardRows();
      const again = await during(async () => {
        await move(goblin, 6, 10);
        await sleep(QUIET_MS);
        await move(goblin, 14, 10);
      });
      expect(again.cards).toEqual([]);
      expect(again.closed).toEqual([]);
      const rows = await cardRows();
      expect(rows.map((r) => r.id)).toEqual([card.id]);
      // The second crossing did happen: it refreshed the card's place in the queue.
      expect(rows[0].createdAt.getTime()).toBeGreaterThan(was.createdAt.getTime());
      playerHeardNothing(again);
    });

    it('drops at the turn change, silently for the players, and the next turn\'s crossing is a card of its own', async () => {
      const [first] = (await dragAcross()).cards;
      const changed = await during(async () => {
        fightOn(goblin, 2);
        await onTurnChange(server.io, campaignId, { prev: goblin, next: goblin, roundWrapped: false });
        await sleep(QUIET_MS);
      }, (h) => h.closed.length >= 1);
      expect(changed.closed).toEqual([{ id: first.id, areaId: first.areaId, mapId, choice: 'skip' }]);
      expect(await cardRows()).toEqual([]);
      playerHeardNothing(changed);
      const second = await during(async () => { await move(goblin, 6, 10); }, (h) => h.cards.length >= 1);
      expect(second.cards).toHaveLength(1);
      expect(second.cards[0].id).not.toBe(first.id);
      expect((await cardRows()).map((r) => r.id)).toEqual([second.cards[0].id]);
      expect(await goblinHp()).toBe(60);
      playerHeardNothing(second);
    });

    it('drops at the fight\'s end', async () => {
      const [card] = (await dragAcross()).cards;
      const ended = await during(async () => { gm.emit('initiative.end'); }, (h) => h.closed.length >= 1);
      expect(ended.closed.map((c) => c.id)).toEqual([card.id]);
      expect(await cardRows()).toEqual([]);
      playerHeardNothing(ended);
    });

    it('drops with its zone, and Resolve on a card whose zone is gone deals nothing', async () => {
      await setMode('auto');
      const [card] = (await dragAcross()).cards;
      const removed = await during(async () => { expect(await call(gm, 'area:remove', { mapId, areaId: card.areaId })).toMatchObject({ ok: true }); }, (h) => h.closed.length >= 1);
      expect(removed.closed.map((c) => c.id)).toEqual([card.id]);
      expect(await cardRows()).toEqual([]);
      playerHeardNothing(removed);
      // A card the sweep missed (held again by hand): Resolve answers and deals nothing.
      const zone = (await place(gm, moonbeam())).id!;
      const tokens = readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens);
      const held = await prisma.triggerCard.create({ data: { id: randomUUID(), campaignId, mapId, card: toJson({ ...card, areaId: zone }), area: toJson(await prisma.mapArea.findUniqueOrThrow({ where: { id: zone } })), token: toJson(tokens.find((t) => t.id === goblin)) } });
      await prisma.mapArea.delete({ where: { id: zone } });
      const resolved = await during(async () => { expect(await call(gm, 'trigger.resolve', { id: held.id, choice: 'resolve' })).toMatchObject({ ok: true }); });
      expect(resolved.told).toEqual([]);
      expect(await goblinHp()).toBe(60);
      playerHeardNothing(resolved);
    });

    it('drops with its creature, and Resolve on a card whose creature left the map deals nothing', async () => {
      await setMode('auto');
      const [card] = (await dragAcross()).cards;
      const tokens = readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens);
      const without = toJson(tokens.filter((t) => t.id !== goblin));
      await prisma.map.update({ where: { id: mapId }, data: { tokens: without } });
      const resolved = await during(async () => { expect(await call(gm, 'trigger.resolve', { id: card.id, choice: 'resolve' })).toMatchObject({ ok: true }); });
      expect(resolved.told).toEqual([]);
      await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens) } });
      expect(await goblinHp()).toBe(60);
      // The sweep drops a card whose creature is gone.
      await during(() => move(goblin, 6, 10), (h) => h.cards.length >= 1);
      expect(await cardRows()).toHaveLength(1);
      await prisma.map.update({ where: { id: mapId }, data: { tokens: without } });
      await dropStaleCrossings(server.io, campaignId);
      expect(await cardRows()).toEqual([]);
    });

    it('is kept for a reload within its turn and not brought back after it', async () => {
      const [card] = (await dragAcross()).cards;
      const reload = () => during(async () => { gm.emit('areas:request', { mapId }); }, (h) => h.cards.length >= 1);
      expect((await reload()).cards.map((c) => c.id)).toEqual([card.id]);
      // The turn passed with nobody listening (the state moved on, no sweep ran): a reload does not bring it back.
      fightOn(goblin, 2);
      const later = await during(async () => { gm.emit('areas:request', { mapId }); await sleep(QUIET_MS); });
      expect(later.cards).toEqual([]);
      expect(await cardRows()).toEqual([]);
      playerHeardNothing(later);
    });
  });

  it('under auto, applies a crossing along a path the move names (a push)', async () => {
    await setMode('auto');
    await place(gm, moonbeam());
    await setGoblin(14, 10);
    fightOn(paladin);
    const told = await damageDuring(() => afterTokenMoved({ campaignId, mapId, tokenId: goblin, from: { x: 6, y: 10 }, to: { x: 14, y: 10 }, path: [7, 8, 9, 10, 11, 12, 13, 14].map((x) => ({ x, y: 10 })), kind: 'push' }), 1);
    const [hit] = onGoblin(told, 'enter');
    expect(hit).toMatchObject({ mode: 'auto', applied: true });
    expect(await goblinHp()).toBe(60 - hit.amount!);
  });

  it('meets a creature again in a new fight, though its first turn has the same round, creature and count', async () => {
    await place(gm, moonbeam());
    fightOn(goblin);
    const first = await damageDuring(() => move(goblin, 10, 10), 1);
    expect(onGoblin(first, 'enter')).toHaveLength(1);
    clearState(campaignId);
    fightOn(goblin);
    const second = await damageDuring(async () => {
      await move(goblin, 14, 10);
      await sleep(QUIET_MS);
      await move(goblin, 10, 10);
    }, 1);
    expect(onGoblin(second, 'enter')).toHaveLength(1);
  });

  it('meets nobody the GM places across it over REST, only where one lands', async () => {
    await place(gm, moonbeam());
    fightOn(paladin);
    const across = await damageDuring(async () => {
      await setGoblin(14, 10);
      await afterTokenMoved({ campaignId, mapId, tokenId: goblin, from: { x: 6, y: 10 }, to: { x: 14, y: 10 }, kind: 'put' });
    });
    expect(onGoblin(across, 'enter')).toEqual([]);
    const onto = await damageDuring(async () => {
      await setGoblin(10, 10);
      await afterTokenMoved({ campaignId, mapId, tokenId: goblin, from: { x: 14, y: 10 }, to: { x: 10, y: 10 }, kind: 'put' });
    }, 1);
    expect(onGoblin(onto, 'enter')).toHaveLength(1);
  });

  it('meets a creature that goes in, out and in again on one turn once', async () => {
    await place(gm, moonbeam());
    fightOn(goblin);
    const told = await damageDuring(async () => {
      await move(goblin, 10, 10);
      await sleep(QUIET_MS);
      await move(goblin, 14, 10);
      await sleep(QUIET_MS);
      await move(goblin, 10, 10);
      await sleep(QUIET_MS);
    }, 1);
    expect(onGoblin(told, 'enter')).toHaveLength(1);
  });

  it('meets a creature that starts its turn inside and comes back in later that turn twice: the start and the first entry', async () => {
    await setGoblin(10, 10);
    await place(gm, moonbeam());
    await rowsSoon({ tokenId: goblin }, 1);
    fightOn(goblin);
    const told = await damageDuring(async () => {
      await onAreaTurn(server.io, campaignId, { prev: paladin, next: goblin, roundWrapped: false });
      await sleep(QUIET_MS);
      await move(goblin, 14, 10);
      await sleep(QUIET_MS);
      await move(goblin, 10, 10);
      await sleep(QUIET_MS);
      await move(goblin, 14, 10);
      await sleep(QUIET_MS);
      await move(goblin, 10, 10);
    }, 2);
    expect(onGoblin(told, 'turnStart')).toHaveLength(1);
    expect(onGoblin(told, 'enter')).toHaveLength(1);
  });

  it('meets a creature pushed in on another creature\'s turn once, and again on its own turn', async () => {
    await place(gm, moonbeam());
    await setGoblin(6, 10);
    fightOn(paladin);
    const pushed = await damageDuring(async () => {
      await setGoblin(10, 10);
      await afterTokenMoved({ campaignId, mapId, tokenId: goblin, from: { x: 6, y: 10 }, to: { x: 10, y: 10 }, path: [7, 8, 9, 10].map((x) => ({ x, y: 10 })), kind: 'push' });
    }, 1);
    expect(onGoblin(pushed, 'enter')).toHaveLength(1);
    fightOn(goblin, 1, 2);
    const own = await damageDuring(async () => {
      await move(goblin, 14, 10);
      await sleep(QUIET_MS);
      await move(goblin, 10, 10);
    }, 1);
    expect(onGoblin(own, 'enter')).toHaveLength(1);
  });

  it('outside a fight, meets nobody crossing it, and a creature on each move that lands in it', async () => {
    await place(gm, moonbeam());
    await setGoblin(6, 10);
    const crossed = await damageDuring(async () => { await move(goblin, 14, 10); });
    expect(onGoblin(crossed, 'enter')).toEqual([]);
    const told = await damageDuring(async () => {
      await move(goblin, 10, 10);
      await sleep(QUIET_MS);
      await move(goblin, 14, 10);
      await sleep(QUIET_MS);
      await move(goblin, 10, 10);
    }, 2);
    expect(onGoblin(told, 'enter')).toHaveLength(2);
  });
});

describe('Wall of Fire, as a wall and its burning side are stored', () => {
  // A 60 ft wall along row 10, aimed right (x 200 to 800); its burning side the 10 ft to the right of its aim (rows 9
  // and 8; a row's y on the map runs the other way), as the page's spellWalls.ts burningSideArea places it.
  const wallY = centre(0, 10).y;
  const wall = { shape: 'line', anchorX: 200, anchorY: wallY, angle: 0, sizeFt: 60, widthFt: 5, exact: true, element: 'fire', label: 'Wall of Fire', damage: '5d8', damageType: 'fire', saveAbility: 'dex', saveDc: 30, blocksSight: true };
  const side = {
    kind: 'trigger', shape: 'line', anchorX: 200, anchorY: wallY + 75, angle: 0, sizeFt: 60, widthFt: 10, exact: true, element: 'none', label: 'Wall of Fire (burning side)',
    damage: '5d8', damageType: 'fire', saveAbility: 'dex', saveDc: 30, triggerFiresOn: 'any', onceOnly: false, hiddenFromPlayers: false,
  };
  const placeWall = async () => {
    expect(await place(gm, wall)).toMatchObject({ ok: true });
    expect(await place(gm, side)).toMatchObject({ ok: true });
  };
  /** The goblin's turn ends, the paladin's begins. */
  const endTurn = () => onAreaTurn(server.io, campaignId, { prev: goblin, next: paladin, roundWrapped: false });
  afterEach(() => clearState(campaignId));

  it('deals its dice to a creature that ends its turn inside the wall, once', async () => {
    await setGoblin(8, 10);
    await placeWall();
    fightOn(goblin);
    const told = await damageDuring(endTurn, 1);
    expect(onGoblin(told, 'turnEnd')).toHaveLength(1);
    expect(onGoblin(told, 'turnEnd')[0]).toMatchObject({ name: 'Wall of Fire', dice: '5d8', damageType: 'fire', save: { ability: 'dex', dc: 30 } });
    expect(told.filter((e) => e.tokenId === goblin)).toHaveLength(1);
  });

  it('deals its dice to a creature that ends its turn within 10 ft of the burning side', async () => {
    await setGoblin(8, 8);
    await placeWall();
    fightOn(goblin);
    const told = await damageDuring(endTurn, 1);
    expect(onGoblin(told, 'turnEnd')).toHaveLength(1);
  });

  it('deals its dice once to a creature that goes through the wall, and no trigger card for the burning side', async () => {
    await setGoblin(8, 12);
    await placeWall();
    fightOn(goblin);
    const heard = await during(async () => {
      // Pushed through, along its path, so the crossing is known (a drag's is a card: see the zone above).
      await setGoblin(8, 7);
      await afterTokenMoved({ campaignId, mapId, tokenId: goblin, from: { x: 8, y: 12 }, to: { x: 8, y: 7 }, path: [11, 10, 9, 8, 7].map((y) => ({ x: 8, y })), kind: 'push' });
      await sleep(QUIET_MS);
      await endTurn();
    }, (h) => h.told.length >= 1);
    expect(onGoblin(heard.told, 'enter')).toHaveLength(1);
    expect(onGoblin(heard.told, 'turnEnd')).toHaveLength(0);
    expect(heard.cards).toEqual([]);
  });

  it('deals nothing to a creature on its cool side, at the start of its turn or the end', async () => {
    await setGoblin(8, 11);
    await placeWall();
    fightOn(goblin);
    const told = await damageDuring(async () => {
      await onAreaTurn(server.io, campaignId, { prev: paladin, next: goblin, roundWrapped: false });
      await endTurn();
    });
    expect(told.filter((e) => e.tokenId === goblin)).toEqual([]);
  });

  it('deals nothing at the start of a turn inside the wall: only its end does', async () => {
    await setGoblin(8, 10);
    await placeWall();
    await rowsSoon({ tokenId: goblin }, 1);
    fightOn(goblin);
    const told = await damageDuring(() => onAreaTurn(server.io, campaignId, { prev: paladin, next: goblin, roundWrapped: false }));
    expect(onGoblin(told, 'turnStart')).toEqual([]);
  });
});
