// Added for Mistwarden on 2026-12-13.
/** Rolling a roll-menu row that spends a feature: what the table roll carries, and what a sheet with no table pays and rolls. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ spendFeatureDie: vi.fn(), spendGrantedDie: vi.fn() }));
vi.mock('@/services/api', () => ({ default: api, api }));

import { offTableDieRoll, tableDieRoll } from '../dieRolls';
import type { DieUse } from '../featureBlocks';

const add: DieUse = { type: 'die', index: 2, name: 'Edge', do: 'add', sides: 10 };
const reduce: DieUse = { type: 'die', index: 3, name: 'Cutting', do: 'reduce', sides: 6 };
const set20: DieUse = { type: 'die', index: 4, name: 'Twenty', do: 'set20' };
const granted: DieUse = { type: 'granted', die: { index: 1, die: 4, from: 'Lia', featureName: 'Guidance', on: ['check'] } };
const reroll: DieUse = { type: 'die', index: 6, name: 'Again', do: 'reroll' };
const extra: DieUse = { type: 'extraD20', index: 5, name: 'Spare Roll' };

beforeEach(() => { vi.resetAllMocks(); });

describe('at a table', () => {
  it('names the feature for the server to pay and roll, with the roll\'s kind; a die rolled alone is a placeholder the server replaces', () => {
    expect(tableDieRoll('c1', add, '1d20+5', 'Athletics Check')).toEqual({ expression: '1d10', purpose: 'Athletics Check', kind: 'check', dieAction: { characterId: 'c1', featureIndex: 2, featureName: 'Edge' } });
    expect(tableDieRoll('c1', reduce, '1d20+5', 'Dexterity Save')).toMatchObject({ expression: '1d6', kind: 'save' });
    expect(tableDieRoll('c1', set20, '1d20+5', 'Athletics Check')).toMatchObject({ expression: '1d20+5', dieAction: { featureIndex: 4 } });
    expect(tableDieRoll('c1', reroll, '1d20+5', 'Dexterity Save')).toMatchObject({ expression: '1d20+5', kind: 'save', dieAction: { featureIndex: 6, featureName: 'Again' } });
  });

  it('sends a granted die to be rolled alone, as a die action\'s is, and an extra d20 as the field the server already takes', () => {
    expect(tableDieRoll('c1', granted, '1d20+5', 'Athletics Check')).toMatchObject({ expression: '1d4', kind: 'check', grantedDie: { characterId: 'c1', index: 1, die: 4, from: 'Lia', featureName: 'Guidance', alone: true } });
    expect(tableDieRoll('c1', extra, '1d20+5', 'Dexterity Save')).toEqual({ expression: '1d20+5', purpose: 'Dexterity Save', kind: 'save', extraD20: { characterId: 'c1', featureIndex: 5, featureName: 'Spare Roll' } });
  });

  it('reads an initiative roll as a check', () => {
    expect(tableDieRoll('c1', add, '1d20+2', 'Initiative').kind).toBe('check');
  });
});

describe('without a table', () => {
  it('rolls the number of all picks the server names, and tells what the disadvantage taken back means', async () => {
    api.spendFeatureDie.mockResolvedValue({ die: { do: 'add', flat: 4 } });
    const aim: DieUse = { type: 'die', index: 2, name: 'Aim', do: 'add', picks: 2 };
    expect(tableDieRoll('c1', aim, '1d20+5', 'Bow Attack')).toMatchObject({ kind: 'attack', dieAction: { featureIndex: 2, featureName: 'Aim', picks: 2 } });
    expect(await offTableDieRoll('c1', aim, '1d20+5', 'Bow Attack')).toEqual({ expression: '4', purpose: 'Bow Attack (+4 Aim)' });
    expect(api.spendFeatureDie).toHaveBeenCalledWith('c1', 'die', 2, 'Aim', 'attack', 2);
    api.spendFeatureDie.mockResolvedValue({ die: { do: 'straight' } });
    expect((await offTableDieRoll('c1', { type: 'die', index: 1, name: 'Calm', do: 'straight' }, '2d20kl1+5', 'Bow Attack')).purpose).toBe('Bow Attack (No disadvantage, the first d20 counts: Calm)');
  });

  it('pays on the server, then gives the die to roll here, named as the server names it', async () => {
    api.spendFeatureDie.mockResolvedValue({ die: { do: 'add', sides: 10 } });
    expect(await offTableDieRoll('c1', add, '1d20+5', 'Athletics Check')).toEqual({ expression: '1d10', purpose: 'Athletics Check (+d10 Edge)' });
    expect(api.spendFeatureDie).toHaveBeenCalledWith('c1', 'die', 2, 'Edge', 'check');
    api.spendFeatureDie.mockResolvedValue({ die: { do: 'reduce', sides: 6 } });
    expect(await offTableDieRoll('c1', reduce, '1d20+5', 'Goblin Attack')).toEqual({ expression: '1d6', purpose: 'Goblin Attack (-d6 Cutting)' });
  });

  it('gives the d20 test with 20 as its d20, the granted die alone, and the extra d20 as one d20', async () => {
    api.spendFeatureDie.mockResolvedValue({});
    api.spendGrantedDie.mockResolvedValue({});
    expect(await offTableDieRoll('c1', set20, '1d20+5', 'Athletics Check')).toEqual({ expression: '20+5', purpose: 'Athletics Check (The d20 counts as 20: Twenty)' });
    expect(await offTableDieRoll('c1', reroll, '1d20+3', 'Dexterity Save')).toEqual({ expression: '1d20+3', purpose: 'Dexterity Save (Rerolled: Again, the new roll counts)' });
    expect(await offTableDieRoll('c1', granted, '1d20+5', 'Athletics Check')).toEqual({ expression: '1d4', purpose: 'Athletics Check (+d4 Guidance from Lia)' });
    expect(api.spendGrantedDie).toHaveBeenCalledWith('c1', 1, { die: 4, from: 'Lia', featureName: 'Guidance' }, 'check');
    expect(await offTableDieRoll('c1', extra, '2d20kh1+5', 'Dexterity Save')).toEqual({ expression: '1d20+5', purpose: 'Dexterity Save (Extra d20: Spare Roll)' });
    expect(api.spendFeatureDie).toHaveBeenCalledWith('c1', 'extraD20', 5, 'Spare Roll', 'save');
  });

  it('pays nothing for a roll it cannot make as asked, and says what the server refused', async () => {
    await expect(offTableDieRoll('c1', set20, '2d20kh1+5', 'Athletics Check')).rejects.toThrow('plain d20 test');
    await expect(offTableDieRoll('c1', add, '1d20', 'Hit Die')).rejects.toThrow('not a roll a feature can add to');
    expect(api.spendFeatureDie).not.toHaveBeenCalled();
    api.spendFeatureDie.mockRejectedValue(new Error('No uses of Edge left'));
    await expect(offTableDieRoll('c1', add, '1d20+5', 'Athletics Check')).rejects.toThrow('No uses of Edge left');
  });
});
