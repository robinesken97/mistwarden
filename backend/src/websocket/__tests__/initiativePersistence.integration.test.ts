/**
 * The initiative tracker's state outlives a restart (Mistwarden, 2026-12-12).
 *
 * It lived in memory only: the round, whose turn it was, the combatants and
 * which of them a player had rolled for were gone after every restart. Each
 * change is now written to Campaign.combatState a moment later, and the
 * server reads every stored fight at start.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import { prisma } from '../../config/database';
import { toJson } from '../../utils/prisma-json';
import {
  clearAllState, clearState, deathSaveRolledNow, deathSavesOwedNow, flushCombatStates, getState, loadCombatStates, markDeathSaveRolled, markPlayerRolled, oweDeathSave, playerHasRolled, setState,
  WRITE_DELAY_MS, type CombatState,
} from '../initiativeState';

const runId = randomUUID().slice(0, 8);
let gmId: string;
let campaignId: string;
let mapId: string;

let fight: CombatState;
const makeFight = (): CombatState => ({
  active: true,
  round: 3,
  currentTokenId: 'b',
  turnId: 'turn-b3',
  combatants: [
    { tokenId: 'a', mapId, name: 'Ogre', imageUrl: '', initiative: 17, hp: { current: 40, max: 59, temp: 0 }, type: 'npc', disposition: 'hostile', characterId: null },
    { tokenId: 'b', mapId, name: 'Liora', imageUrl: '', initiative: 12, hp: null, type: 'player', disposition: 'friendly', characterId: 'c1' },
  ],
});
const token = (id: string) => ({ id, name: id, imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0, conditions: [], metadata: {}, visible: true });
const storedValue = async () =>
  (await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { combatState: true } })).combatState;

beforeAll(async () => {
  gmId = (await prisma.user.create({ data: { email: `initpersist-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: 'GM' } })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Persist ${runId}`, ownerId: gmId, vibeSettings: {} } })).id;
  mapId = (await prisma.map.create({
    data: { campaignId, name: 'Keep', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 10, height: 10, gridSize: 50, annotations: [], tokens: [token('a'), token('b')] },
  })).id;
  fight = makeFight();
});

afterAll(async () => {
  clearState(campaignId);
  await flushCombatStates();
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: gmId } });
});

it('writes a change a moment later, several changes in one write', async () => {
  setState(campaignId, structuredClone(fight));
  markPlayerRolled(campaignId, 'b');
  expect(await storedValue()).toBeNull();
  await new Promise((resolve) => setTimeout(resolve, WRITE_DELAY_MS * 4));
  expect(await storedValue()).toMatchObject({ round: 3, currentTokenId: 'b', playerRolls: ['b'] });
  // A turn counts as play (services/sessionEnd.ts): the write stamps its time, in UTC.
  const { combatChangedAt } = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { combatChangedAt: true } });
  expect(Math.abs(Date.now() - combatChangedAt!.getTime())).toBeLessThan(60_000);
});

it('survives a restart: a fresh copy of the module reads the fight back', async () => {
  setState(campaignId, structuredClone(fight));
  markPlayerRolled(campaignId, 'b');
  await flushCombatStates();

  // A new process: the module loaded afresh, with nothing in memory.
  let restarted!: typeof import('../initiativeState');
  let itsDatabase!: typeof import('../../config/database');
  jest.isolateModules(() => {
    restarted = require('../initiativeState') as typeof import('../initiativeState');
    itsDatabase = require('../../config/database') as typeof import('../../config/database');
  });
  expect(restarted.getState(campaignId).combatants).toEqual([]);
  expect(await restarted.loadCombatStates()).toBeGreaterThanOrEqual(1);
  expect(restarted.getState(campaignId)).toEqual(fight);
  expect(restarted.playerHasRolled(campaignId, 'b')).toBe(true);
  expect(restarted.playerHasRolled(campaignId, 'a')).toBe(false);
  await itsDatabase.prisma.$disconnect();
});

it('reloads after the memory is dropped, as a restore does', async () => {
  setState(campaignId, structuredClone(fight));
  await flushCombatStates();
  clearAllState();
  expect(getState(campaignId).active).toBe(false);
  await loadCombatStates();
  expect(getState(campaignId)).toEqual(fight);
});

it('keeps a death save owed from a passed turn across a restore, and forgets it with the fight', async () => {
  setState(campaignId, structuredClone(fight));
  oweDeathSave(campaignId, 'c1');
  await flushCombatStates();
  clearAllState();
  expect(deathSavesOwedNow(campaignId)).toEqual([]);
  await loadCombatStates();
  expect(deathSavesOwedNow(campaignId)).toEqual(['c1']);
  expect(getState(campaignId)).toEqual(fight);
  clearState(campaignId);
  expect(deathSavesOwedNow(campaignId)).toEqual([]);
});

it('stores the death saves made in the round, reads the one an older fight kept, and drops one of a token gone since', async () => {
  const back = async (stored?: object) => {
    if (stored) await prisma.campaign.update({ where: { id: campaignId }, data: { combatState: toJson(stored) } });
    else await flushCombatStates();
    clearAllState();
    await loadCombatStates();
  };
  const turn = (currentTokenId: string) => setState(campaignId, { ...getState(campaignId), currentTokenId });
  setState(campaignId, structuredClone(fight));
  expect(markDeathSaveRolled(campaignId, 'c1')).toBe('marked');
  turn('a');
  await back();
  expect(getState(campaignId)).toEqual({ ...fight, currentTokenId: 'a' });
  expect(deathSaveRolledNow(campaignId)).toBe(false);
  turn('b');
  expect(deathSaveRolledNow(campaignId)).toBe(true);

  await back({ ...fight, playerRolls: [], deathSaveTurn: '3/b' });
  expect(getState(campaignId)).toEqual(fight);
  expect(deathSaveRolledNow(campaignId)).toBe(true);

  await back({ ...fight, playerRolls: [] });
  expect(deathSaveRolledNow(campaignId)).toBe(false);

  await back({ ...fight, playerRolls: [], deathSaveTurns: ['3/b', '3/gone', '2/b'] });
  await flushCombatStates();
  turn('b');
  await flushCombatStates();
  expect(await storedValue()).toMatchObject({ deathSaveTurns: ['3/b'] });
});

it('gives a fight stored before turns had ids a turn id, so its player can end the turn', async () => {
  const { turnId: _turnId, ...older } = structuredClone(fight);
  setState(campaignId, older);
  await flushCombatStates();
  clearAllState();
  await loadCombatStates();
  expect(getState(campaignId)).toEqual({ ...older, turnId: expect.stringMatching(/^[0-9a-f-]{36}$/) });
});

it('stores null when the fight ends, and nothing is read back', async () => {
  setState(campaignId, structuredClone(fight));
  await flushCombatStates();
  clearState(campaignId);
  await flushCombatStates();
  expect(await storedValue()).toBeNull();
  clearAllState();
  await loadCombatStates();
  expect(getState(campaignId).combatants).toEqual([]);
  expect(playerHasRolled(campaignId, 'b')).toBe(false);
});

it('drops a pending write when the memory is dropped, so it never lands in a restored database', async () => {
  setState(campaignId, structuredClone(fight));
  await flushCombatStates();
  setState(campaignId, { ...structuredClone(fight), round: 9 });
  clearAllState();
  await new Promise((resolve) => setTimeout(resolve, WRITE_DELAY_MS * 3));
  expect(await storedValue()).toMatchObject({ round: 3 });
  await loadCombatStates();
  clearState(campaignId);
  await flushCombatStates();
});

it('leaves out a combatant whose token or map is gone, passes the turn on, and does not crash', async () => {
  const otherMap = (await prisma.map.create({
    data: { campaignId, name: 'Gone', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 10, height: 10, gridSize: 50, annotations: [], tokens: [token('c')] },
  })).id;
  const c = { ...makeFight().combatants[0], tokenId: 'c', mapId: otherMap, name: 'Wight', initiative: 5 };
  setState(campaignId, { ...structuredClone(fight), currentTokenId: 'b', combatants: [...structuredClone(fight).combatants, c] });
  markPlayerRolled(campaignId, 'b');
  await flushCombatStates();
  // While the server is down: token b is deleted, and the map holding c.
  await prisma.map.update({ where: { id: mapId }, data: { tokens: [token('a')] } });
  await prisma.map.delete({ where: { id: otherMap } });

  clearAllState();
  await expect(loadCombatStates()).resolves.toBeGreaterThanOrEqual(1);
  const state = getState(campaignId);
  expect(state.combatants.map((x) => x.tokenId)).toEqual(['a']);
  expect(state.currentTokenId).toBe('a');
  expect(state.round).toBe(4);
  expect(playerHasRolled(campaignId, 'b')).toBe(false);
  await flushCombatStates();
  expect(((await storedValue()) as { combatants: unknown[] }).combatants).toHaveLength(1);

  await prisma.map.update({ where: { id: mapId }, data: { tokens: [token('a'), token('b')] } });
  clearState(campaignId);
  await flushCombatStates();
});

it('leaves out a stored value not in the shape written', async () => {
  await prisma.campaign.update({ where: { id: campaignId }, data: { combatState: { round: 'three' } } });
  clearAllState();
  await loadCombatStates();
  expect(getState(campaignId).combatants).toEqual([]);
  await prisma.campaign.update({ where: { id: campaignId }, data: { combatState: undefined } });
});

it('is never read with a campaign row: the client omits it, as it holds hidden combatants', async () => {
  setState(campaignId, structuredClone(fight));
  await flushCombatStates();
  const row = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } });
  expect(row).not.toHaveProperty('combatState');
  clearState(campaignId);
  await flushCombatStates();
});

it('skips a campaign that is gone', async () => {
  setState('00000000-0000-4000-8000-000000000000', structuredClone(fight));
  await expect(flushCombatStates()).resolves.toBeUndefined();
  clearState('00000000-0000-4000-8000-000000000000');
});
