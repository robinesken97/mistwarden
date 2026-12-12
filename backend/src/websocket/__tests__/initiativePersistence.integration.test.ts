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
import {
  clearAllState, clearState, flushCombatStates, getState, loadCombatStates, markPlayerRolled, playerHasRolled, setState,
  WRITE_DELAY_MS, type CombatState,
} from '../initiativeState';

const runId = randomUUID().slice(0, 8);
let gmId: string;
let campaignId: string;

const fight: CombatState = {
  active: true,
  round: 3,
  currentTokenId: 'b',
  combatants: [
    { tokenId: 'a', mapId: 'm', name: 'Ogre', imageUrl: '', initiative: 17, hp: { current: 40, max: 59, temp: 0 }, type: 'npc', disposition: 'hostile', characterId: null },
    { tokenId: 'b', mapId: 'm', name: 'Liora', imageUrl: '', initiative: 12, hp: null, type: 'player', disposition: 'friendly', characterId: 'c1' },
  ],
};
const storedValue = async () =>
  (await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { combatState: true } })).combatState;

beforeAll(async () => {
  gmId = (await prisma.user.create({ data: { email: `initpersist-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: 'GM' } })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Persist ${runId}`, ownerId: gmId, vibeSettings: {} } })).id;
});

afterAll(async () => {
  clearState(campaignId);
  await flushCombatStates();
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: gmId } });
});

it('writes a change a moment later, several changes in one write', async () => {
  setState(campaignId, structuredClone(fight));
  markPlayerRolled(campaignId, 'b');
  expect(await storedValue()).toBeNull();
  await new Promise((resolve) => setTimeout(resolve, WRITE_DELAY_MS * 4));
  expect(await storedValue()).toMatchObject({ round: 3, currentTokenId: 'b', playerRolls: ['b'] });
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
