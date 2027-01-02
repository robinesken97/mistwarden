// Added for Mistwarden on 2026-12-16.
/**
 * The typed parts a damage roll comes with (services/dice.ts `damageParts`):
 * stored in the breakdown and sent with the roll where they are sound, and
 * dropped otherwise, the roll made all the same. No database: what is stored
 * is read off the call that stores it.
 */
const create = jest.fn();
jest.mock('../../config/database', () => {
  const prisma = { character: { findMany: async () => [], findUnique: async () => null }, user: { findUnique: async () => ({ displayName: 'Robin' }) }, diceRoll: { create }, $transaction: (run: (tx: unknown) => unknown) => run(prisma) };
  return { prisma };
});
jest.mock('../../websocket/utils', () => ({ campaignSockets: jest.fn(async () => []), emitCharacterUpdated: jest.fn(async () => undefined) }));
const spent = { ok: true, character: { id: 'char-1' } };
jest.mock('../../utils/featureSpend', () => ({
  spendRefusal: async () => null,
  featuresOf: async () => [],
  dieActionOf: async () => ({ ok: true, action: { do: 'add' }, sides: 6 }),
  takeGrantedDie: async () => spent,
  takeDieCost: async () => spent,
  takeExtraD20Use: async () => spent,
}));

import type { Server } from 'socket.io';
import { rollForMember } from '../dice';
import { damageByType } from '../../utils/rules/effects/damageParts';

const emit = jest.fn();
const io = { to: () => ({ emit }) } as unknown as Server;
const PARTS = [{ expression: '1d8+4', type: 'piercing' }, { expression: '1d4', type: 'radiant' }];
const roll = (over: Record<string, unknown> = {}) => rollForMember(io, { campaignId: 'camp-1', userId: 'user-1', role: 'PLAYER' }, {
  expression: '1d8+4+1d4', purpose: 'Longbow Damage (piercing, radiant, Divine Favor +1d4)', kind: 'damage', damageParts: PARTS, ...over,
});

beforeEach(() => {
  emit.mockClear();
  create.mockReset().mockResolvedValue({ id: 'roll-1', rolledAt: new Date(0) });
});

it('stores sound parts beside the dice and sends them with the roll', async () => {
  const outcome = await roll();
  if (!outcome.ok) throw new Error(outcome.error);
  expect(outcome.roll.breakdown.parts).toEqual(PARTS);
  expect(emit.mock.calls[0][1].breakdown.parts).toEqual(PARTS);
  const row = create.mock.calls[0][0].data;
  expect(row.breakdown.parts).toEqual(PARTS);
  expect(damageByType(row)?.map((p) => p.type)).toEqual(['piercing', 'radiant']);
});

it('reads a flat-only part (a fixed damage, no dice) back by its type', async () => {
  const outcome = await roll({ expression: '5', purpose: 'Slam Damage (bludgeoning)', damageParts: [{ expression: '5', type: 'bludgeoning' }] });
  if (!outcome.ok) throw new Error(outcome.error);
  expect(damageByType(create.mock.calls[0][0].data)).toEqual([{ type: 'bludgeoning', amount: 5 }]);
});

it('reads a fixed damage with a rider by type', async () => {
  const parts = [{ expression: '5', type: 'bludgeoning' }, { expression: '1d4', type: 'radiant' }];
  const outcome = await roll({ expression: '5+1d4', purpose: 'Slam Damage (bludgeoning, radiant)', damageParts: parts });
  if (!outcome.ok) throw new Error(outcome.error);
  expect(damageByType(create.mock.calls[0][0].data)?.map((p) => p.type)).toEqual(['bludgeoning', 'radiant']);
});

const granted = { characterId: 'char-1', index: 0, die: 6, from: 'Lia', featureName: 'Bardic Inspiration' };
const feature = { characterId: 'char-1', featureIndex: 0, featureName: 'Second Chance' };
it.each<[string, Record<string, unknown>]>([
  ['none sent', { damageParts: undefined }],
  ['null', { damageParts: null }],
  ['no list', { damageParts: 'piercing' }],
  ['more than 8', { expression: Array(9).fill('1d4').join('+'), damageParts: Array(9).fill({ expression: '1d4', type: 'fire' }) }],
  ['a type there is not', { damageParts: [PARTS[0], { expression: '1d4', type: 'plasma' }] }],
  ['parts that are not the expression', { expression: '1d8+4+1d6' }],
  ['a part missing', { damageParts: [PARTS[0]] }],
  ['a granted die added to the roll', { grantedDie: granted }],
  ['a granted die rolled alone, even where the parts name that die', { grantedDie: { ...granted, alone: true }, damageParts: [{ expression: '1d6', type: 'fire' }] }],
  ["a dice action's die, likewise", { dieAction: feature, damageParts: [{ expression: '1d6', type: 'fire' }] }],
  ['an extra d20', { expression: '1d20+2', extraD20: feature, damageParts: [{ expression: '1d20+2', type: 'fire' }] }],
])('rolls and keeps no parts: %s', async (_what, over) => {
  const outcome = await roll(over);
  if (!outcome.ok) throw new Error(outcome.error);
  expect(outcome.roll.breakdown).not.toHaveProperty('parts');
  expect(create.mock.calls[0][0].data.breakdown).not.toHaveProperty('parts');
  expect(emit.mock.calls[0][1].breakdown).not.toHaveProperty('parts');
});
