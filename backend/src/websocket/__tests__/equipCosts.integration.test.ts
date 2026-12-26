// Added for Mistwarden on 2026-12-15 (equipment slots, part C).
/**
 * What changing equipment costs in a fight (economy.equip, services/turnEconomy.ts
 * equipItem; the campaign's equipCost* / freeWeaponChanges / armorInCombat rules,
 * utils/rules/equipCosts.ts): the first weapon change free, then an action;
 * nothing marked off the creature's own turn or while surprised, only warned;
 * marks following `automation.standardActions`; the count of free changes gone
 * at the turn start and set by hand.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, expectNoEvent, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { toJson } from '../../utils/prisma-json';
import { clearOffers } from '../../services/reactions';
import { clearContests } from '../../services/turnEconomy';
import { clearState, getState, setState, type CombatState, type CombatantEntry, type TurnEconomy } from '../initiativeState';

jest.setTimeout(15000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string;
let playerId: string;
let spectatorId: string;
let campaignId: string;
let mapId: string;
let charId: string;
let gm: ClientSocket;
let player: ClientSocket;
let spectator: ClientSocket;

type Answer = { ok: boolean; error?: string; economy?: TurnEconomy; cost?: string; spent?: boolean; warning?: string };
const call = (socket: ClientSocket, event: string, payload?: unknown) => new Promise<Answer>((resolve) => { socket.emit(event, payload, resolve); });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const combatant = (tokenId: string, type: 'player' | 'npc'): CombatantEntry => ({
  tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type, disposition: type === 'npc' ? 'hostile' : null, characterId: null,
});
const economy = (tokenId: string) => getState(campaignId).combatants.find((c) => c.tokenId === tokenId)?.economy;
const order = (): CombatState => ({ active: false, round: 0, currentTokenId: null, combatants: [combatant('brann', 'player'), combatant('cultist', 'npc')] });
const start = async () => { gm.emit('initiative.start'); await sleep(250); };
const next = async () => { gm.emit('initiative.next'); await sleep(250); };
const tok = (id: string, x: number, extra: Record<string, unknown> = {}) => ({
  id, name: id === 'brann' ? 'Brann' : 'Cult Fanatic', imageUrl: '', position: { x, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
  conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', disposition: 'hostile', ...extra,
});
const placeTokens = () => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([
  tok('brann', 1, { controlledBy: playerId, type: 'player', disposition: null, characterId: charId }), tok('cultist', 2),
]) } });
const automation = (value: Record<string, string>) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: value } });
const rules = (value: Record<string, unknown>) => prisma.campaign.update({ where: { id: campaignId }, data: { rules: toJson(value) } });
const equip = (change: string, extra: Record<string, unknown> = {}, who: ClientSocket = player, tokenId = 'brann') => call(who, 'economy.equip', { tokenId, change, ...extra });

beforeAll(async () => {
  const users = await Promise.all(['gm', 'p', 's'].map((name) =>
    prisma.user.create({ data: { email: `equip-${name}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `Equip ${name}` } })));
  [gmId, playerId, spectatorId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Equip ${runId}`, ownerId: gmId, vibeSettings: {} } })).id;
  charId = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Brann', gameSystem: 'FIFTH_EDITION', data: toJson({ characterName: 'Brann', hp: { current: 10, maximum: 10, temporary: 0 } }) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: playerId, campaignId, role: 'PLAYER', characterIds: [charId] },
    { userId: spectatorId, campaignId, role: 'SPECTATOR', characterIds: [] },
  ] });
  mapId = (await prisma.map.create({ data: {
    fogEnabled: false,
    campaignId, name: 'Crypt', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 10, gridSize: 50, annotations: [], tokens: toJson([]),
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
  spectator = await server.connectAndAuth(await server.loginAs(spectatorId), campaignId);
});

beforeEach(async () => {
  await automation({});
  await rules({});
  await placeTokens();
  clearOffers();
  clearContests();
  clearState(campaignId);
  setState(campaignId, order());
});

afterAll(async () => {
  gm?.disconnect();
  player?.disconnect();
  spectator?.disconnect();
  await server?.close();
  clearState(campaignId);
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId, spectatorId] } } });
});

describe('the default costs', () => {
  it('make the first weapon change free, the next an action, then say the action is used', async () => {
    await start();
    const first = await equip('weapon');
    expect(first).toMatchObject({ ok: true, cost: 'free', spent: false });
    expect(first.warning).toBeUndefined();
    expect(first.economy).toEqual({ action: false, bonus: false, reaction: false, movementFt: 0, weaponChanges: 1 });
    const second = await equip('weapon');
    expect(second).toMatchObject({ ok: true, cost: 'action', spent: true, economy: { action: true, weaponChanges: 1 } });
    const third = await equip('weapon');
    expect(third).toMatchObject({ ok: true, cost: 'action', spent: false, warning: 'The action is already used this turn' });
    expect(economy('brann')).toMatchObject({ action: true, weaponChanges: 1 });
  });

  it('are an action for a shield and a worn item, and nothing for armor but a warning', async () => {
    await start();
    expect(await equip('shield')).toMatchObject({ ok: true, cost: 'action', spent: true });
    const armor = await equip('armor');
    expect(armor).toMatchObject({ ok: true, cost: 'none', spent: false });
    expect(armor.warning).toMatch(/minutes/);
    expect(economy('brann')).toMatchObject({ action: true });
    expect(economy('brann')?.weaponChanges).toBeUndefined();
  });

  it('read a partial setting over the defaults', async () => {
    await rules({ equipCostShield: 'bonus' });
    await start();
    expect(await equip('shield')).toMatchObject({ cost: 'bonus', spent: true, economy: { bonus: true, action: false } });
    expect(await equip('weapon')).toMatchObject({ cost: 'free' });
  });
});

describe('the settings', () => {
  it('give no free weapon change at 0 and two at 2', async () => {
    await rules({ freeWeaponChanges: 0 });
    await start();
    expect(await equip('weapon')).toMatchObject({ cost: 'action', spent: true });
    await rules({ freeWeaponChanges: 2 });
    await next(); await next(); // Brann again, a fresh turn
    const costs = [(await equip('weapon')).cost, (await equip('weapon')).cost, (await equip('weapon')).cost];
    expect(costs).toEqual(['free', 'free', 'action']);
    expect(economy('brann')).toMatchObject({ weaponChanges: 2, action: true });
  });

  it('charge each kind as set: none, a bonus action, an action', async () => {
    await rules({ equipCostWeapon: 'bonus', freeWeaponChanges: 0, equipCostShield: 'none', equipCostWorn: 'action' });
    await start();
    expect(await equip('weapon')).toMatchObject({ cost: 'bonus', spent: true });
    expect(await equip('shield')).toMatchObject({ cost: 'none', spent: false });
    expect(await equip('worn')).toMatchObject({ cost: 'action', spent: true });
    expect(economy('brann')).toMatchObject({ bonus: true, action: true });
  });

  it('count no free change when a weapon change costs nothing at all', async () => {
    await rules({ equipCostWeapon: 'none' });
    await start();
    expect(await equip('weapon')).toMatchObject({ cost: 'none', spent: false });
    expect(economy('brann')?.weaponChanges).toBeUndefined();
  });

  it('make armor an action where armor may change in a fight', async () => {
    await rules({ armorInCombat: true });
    await start();
    const armor = await equip('armor');
    expect(armor).toMatchObject({ cost: 'action', spent: true });
    expect(armor.warning).toBeUndefined();
  });
});

describe('the automation', () => {
  it('only answers the cost in manual, and counts and marks nothing', async () => {
    await automation({ standardActions: 'manual' });
    await start();
    expect(await equip('weapon')).toMatchObject({ cost: 'free', spent: false, economy: { action: false } });
    expect(await equip('shield')).toMatchObject({ cost: 'action', spent: false });
    expect(economy('brann')).toEqual({ action: false, bonus: false, reaction: false, movementFt: 0 });
  });

  it('keeps the slot in suggest when told, but a free change is counted whatever spend says', async () => {
    await automation({ standardActions: 'suggest' });
    await start();
    expect(await equip('shield', { spend: false })).toMatchObject({ cost: 'action', spent: false });
    expect(economy('brann')?.action).toBe(false);
    expect(await equip('weapon', { spend: false })).toMatchObject({ cost: 'free', spent: false, economy: { weaponChanges: 1 } });
    expect(await equip('weapon', { spend: false })).toMatchObject({ cost: 'action', spent: false });
    expect(economy('brann')).toMatchObject({ action: false, weaponChanges: 1 });
    expect(await equip('weapon', { spend: true })).toMatchObject({ cost: 'action', spent: true });
  });

  it('marks in auto, whatever spend says', async () => {
    await automation({ standardActions: 'auto' });
    await rules({ freeWeaponChanges: 0 });
    await start();
    expect(await equip('weapon', { spend: false })).toMatchObject({ cost: 'action', spent: true });
  });
});

describe('what is warned, not refused', () => {
  it('says nothing off the own turn where the change costs nothing', async () => {
    await rules({ equipCostWorn: 'none' });
    await start();
    const off = await equip('worn', {}, gm, 'cultist');
    expect(off).toMatchObject({ ok: true, cost: 'none', spent: false });
    expect(off.warning).toBeUndefined();
  });

  it('marks and counts nothing off the creature\'s own turn', async () => {
    await start();
    const off = await equip('weapon', {}, gm, 'cultist');
    expect(off).toMatchObject({ ok: true, cost: 'free', spent: false });
    expect(off.warning).toMatch(/not this creature's turn/);
    expect((await equip('shield', {}, gm, 'cultist')).spent).toBe(false);
    expect(economy('cultist')?.weaponChanges).toBeUndefined();
    expect(economy('cultist')).toMatchObject({ action: false, bonus: false });
    // Its next turn's count is fresh, not last turn's.
    await equip('weapon'); // Brann: free, counted
    await next(); // the cultist's turn
    expect(await equip('weapon', {}, gm, 'cultist')).toMatchObject({ cost: 'free', spent: false, economy: { weaponChanges: 1 } });
    await next(); // Brann, round 2
    expect(await equip('weapon')).toMatchObject({ cost: 'free' });
  });

  it('marks nothing for a surprised creature, and says so', async () => {
    await start();
    expect((await call(gm, 'economy.set', { tokenId: 'brann', patch: { surprised: true } })).ok).toBe(true);
    const surprised = await equip('shield');
    expect(surprised).toMatchObject({ ok: true, cost: 'action', spent: false });
    expect(surprised.warning).toMatch(/Surprised/);
    expect((await equip('weapon')).economy?.weaponChanges).toBeUndefined();
    expect(economy('brann')).toMatchObject({ action: false });
  });

  it('lets two changes at once take the one free change only once', async () => {
    await start();
    const [a, b] = await Promise.all([equip('weapon'), equip('weapon', {}, gm)]);
    expect([a.cost, b.cost].sort()).toEqual(['action', 'free']);
    expect(economy('brann')).toMatchObject({ weaponChanges: 1, action: true });
  });
});

describe('the turn start and the hand', () => {
  it('clear the count of free changes at the creature\'s own turn start', async () => {
    await start();
    await equip('weapon');
    await next(); // the cultist: Brann's count is kept
    expect(economy('brann')?.weaponChanges).toBe(1);
    await next(); // Brann, round 2
    expect(economy('brann')).toEqual({ action: false, bonus: false, reaction: false, movementFt: 0 });
    expect(await equip('weapon')).toMatchObject({ cost: 'free' });
  });

  it('can be set by hand from 0 to 20', async () => {
    await start();
    expect((await call(player, 'economy.set', { tokenId: 'brann', patch: { weaponChanges: 1 } })).economy).toMatchObject({ weaponChanges: 1 });
    expect(await equip('weapon')).toMatchObject({ cost: 'action' });
    expect((await call(gm, 'economy.set', { tokenId: 'brann', patch: { weaponChanges: 0 } })).economy).toMatchObject({ weaponChanges: 0 });
    expect(await equip('weapon', { spend: false })).toMatchObject({ cost: 'free', economy: { weaponChanges: 1 } });
    expect((await call(gm, 'economy.set', { tokenId: 'brann', patch: { weaponChanges: 21 } })).ok).toBe(false);
    expect((await call(gm, 'economy.set', { tokenId: 'brann', patch: { weaponChanges: -1 } })).ok).toBe(false);
  });
});

describe('who may', () => {
  it('refuses a stranger\'s token, a creature not in the fight, and a spectator', async () => {
    await start();
    expect(await equip('weapon', {}, player, 'cultist')).toEqual({ ok: false, error: 'You can only act for your own token' });
    expect(await equip('weapon', {}, gm, 'nobody')).toEqual({ ok: false, error: 'Only a creature in the fight has a turn to spend' });
    expect((await equip('weapon', {}, spectator)).ok).toBe(false);
    expect(economy('brann')?.weaponChanges).toBeUndefined();
  });

  it('refuses a request that carries a cost or an unknown kind', async () => {
    await start();
    expect((await equip('weapon', { cost: 'none' })).ok).toBe(false);
    expect((await equip('ring')).ok).toBe(false);
    expect((await call(player, 'economy.equip', { change: 'weapon' })).ok).toBe(false);
  });
});

describe('what is sent', () => {
  it('sends initiative.state again only when something changed', async () => {
    await automation({ standardActions: 'manual' });
    await start();
    const quiet = expectNoEvent(gm, 'initiative.state', 500);
    await equip('weapon');
    await equip('armor');
    await quiet;
    await automation({});
    const sent = waitForEvent<CombatState>(gm, 'initiative.state');
    await equip('weapon');
    expect((await sent).combatants.find((c) => c.tokenId === 'brann')?.economy).toMatchObject({ weaponChanges: 1 });
  });

  it('keeps the count of free changes to the GM and the token\'s own player', async () => {
    await start();
    const forPlayer = waitForEvent<CombatState>(player, 'initiative.state');
    await equip('weapon');
    const seen = (state: CombatState) => state.combatants.find((c) => c.tokenId === 'brann')?.economy;
    expect(seen(await forPlayer)).toMatchObject({ weaponChanges: 1 });
    // Nothing changed in the spectator's copy: it comes only when asked for.
    const forSpectator = waitForEvent<CombatState>(spectator, 'initiative.state');
    spectator.emit('initiative.request_state');
    const other = seen(await forSpectator);
    expect(other).toEqual({ action: false, bonus: false, reaction: false, movementFt: 0 });
  });
});
