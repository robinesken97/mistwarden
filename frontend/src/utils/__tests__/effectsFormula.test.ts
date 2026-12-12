// Added for Mistwarden on 2026-12-12.
/** What each Formula form (rules/effects/model.ts) gives on a sheet, and its terms. */
import { describe, expect, it } from 'vitest';
import { formulaReadsAbility, formulaTerms, formulaValue, sheetTotalLevel } from '../rules/effects';

const stat = (score: number) => ({ score });
const sheet = {
  classes: [{ name: 'Monk', level: 6 }, { name: 'Rogue', level: 3 }],
  proficiencyBonus: 4,
  stats: { strength: stat(8), dexterity: stat(16), constitution: stat(14), intelligence: stat(10), wisdom: stat(17), charisma: stat(12) },
};

describe('formulaValue', () => {
  it.each([
    ['a number', 7, 7],
    ['a negative number', -2, -2],
    ['an ability modifier', { ability: 'wis' }, 3],
    ['a negative ability modifier', { ability: 'str' }, -1],
    ['an ability with a floor', { ability: 'str', min: 1 }, 1],
    ['the proficiency bonus', { proficiency: true }, 4],
    ['the proficiency bonus twice', { proficiency: true, times: 2 }, 8],
    ['the total level', { totalLevel: true }, 9],
    ['half the total level, rounded up', { totalLevel: true, divideUp: 2 }, 5],
    ['a class level', { class: 'monk' }, 6],
    ['a class table', { class: 'monk', steps: [{ level: 2, value: 10 }, { level: 6, value: 15 }] }, 15],
    ['a class the sheet lacks', { class: 'bard', times: 5 }, 0],
    ['a sum', { sum: [10, { ability: 'dex' }, { ability: 'wis' }] }, 16],
    ['a nested sum', { sum: [1, { sum: [2, { proficiency: true }] }] }, 7],
    ['anything else', { luck: 3 }, 0],
    ['not a number', Number.NaN, 0],
  ])('%s', (_name, formula, expected) => {
    expect(formulaValue(formula, sheet)).toBe(expected);
  });

  it('stops at a depth of four sums', () => {
    let deep: unknown = 1;
    for (let i = 0; i < 6; i++) deep = { sum: [1, deep] };
    expect(formulaValue(deep, sheet)).toBe(4);
  });

  // Stored formulas are user input: a walk over JSON, never code, bounded whatever it is given.
  it.each([
    ['a huge number', 1e12, 999],
    ['a huge negative number', -1e12, -999],
    ['infinity', Number.POSITIVE_INFINITY, 0],
    ['a huge floor', { ability: 'str', min: 1e9 }, 999],
    ['a huge factor', { proficiency: true, times: 1e9 }, 999],
    ['a divisor of 0', { totalLevel: true, divideUp: 0 }, 9],
    ['a class factor past its reader', { class: 'monk', times: 1e9 }, 0],
    ['a sum past four parts', { sum: [1, 1, 1, 1, 1, 1] }, 4],
    ['a sum of huge parts', { sum: [999, 999, 999, 999] }, 999],
    ['a string', '1+1', 0],
    ['code in a string', 'process.exit(1)', 0],
    ['unknown identifiers', { luck: 3, constructor: 'x' }, 0],
    // As stored JSON reads it: `__proto__` an own key, never the prototype.
    ['a __proto__ key', JSON.parse('{"__proto__": {"ability": "wis"}}'), 0],
    ['null', null, 0],
    ['an array', [1, 2], 0],
  ])('bounds hostile input: %s', (_name, formula, expected) => {
    expect(formulaValue(formula, sheet)).toBe(expected);
  });

  it('takes the level when the sheet keeps no classes', () => {
    expect(sheetTotalLevel({ level: 4 })).toBe(4);
    expect(sheetTotalLevel({})).toBe(0);
  });
});

describe('formulaReadsAbility', () => {
  it.each([
    [{ ability: 'cha', min: 1 }, true],
    [{ sum: [1, { ability: 'cha' }] }, true],
    [1, false],
    [{ class: 'monk' }, false],
  ])('%j → %s', (formula, expected) => expect(formulaReadsAbility(formula)).toBe(expected));
});

describe('formulaTerms', () => {
  it('names a lone value after the source', () => {
    expect(formulaTerms(13, sheet, 'Mage Armor')).toEqual([{ label: 'Mage Armor', amount: 13 }]);
    expect(formulaTerms({ ability: 'wis' }, sheet, 'Feature')).toEqual([{ label: 'Feature (Wisdom)', amount: 3 }]);
  });
  it('names the number in a sum Base, an ability after the source', () => {
    expect(formulaTerms({ sum: [10, { ability: 'wis' }] }, sheet, 'Unarmored Defense')).toEqual([
      { label: 'Base', amount: 10 },
      { label: 'Unarmored Defense (Wisdom)', amount: 3 },
    ]);
  });
});
