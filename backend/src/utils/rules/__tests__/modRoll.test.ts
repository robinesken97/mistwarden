// Added for Mistwarden on 2026-12-12.
/** The server side of MOD and ROLL: the initiative a character rolls takes the advantage its features give. */
import { resolveCharacterInitiative } from '../initiative';
import { sheetModifiers } from '../effects';
import { fifthEditionSaveBreakdown } from '../fifthEdition';
import { deathSaveBonus, otherConflicts } from '../effects';
import { deathSaveRoll } from '../hitPoints';

const stat = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });
const sheet = (over: Record<string, unknown> = {}) => ({
  class: 'Barbarian', level: 7, proficiencyBonus: 3, classes: [{ name: 'Barbarian', level: 7 }],
  stats: { strength: stat(16), dexterity: stat(14), constitution: stat(14), intelligence: stat(10), wisdom: stat(10), charisma: stat(10) },
  savingThrows: { wisdom: { proficient: false } },
  ...over,
});
const table = { automation: {}, rules: {}, tokenConditions: [] as string[] };

describe('initiative rolled for a character', () => {
  it('Feral Instinct rolls two d20s and keeps the higher, Jack of All Trades adds half the proficiency bonus', () => {
    expect(resolveCharacterInitiative('FIFTH_EDITION', sheet(), table)).toMatchObject({ kind: 'roll', expression: '2d20kh1+2', label: '2d20kh1+2' });
    const bard = sheet({ class: 'Bard', classes: [{ name: 'Bard', level: 5 }], level: 5 });
    expect(resolveCharacterInitiative('FIFTH_EDITION', bard, table)).toMatchObject({ kind: 'roll', expression: '1d20+3', label: '1d20+3', terms: [{ label: 'Dexterity', amount: 2 }, { amount: 1 }] });
  });

  it('is not changed by a feature where the campaign keeps conditions on rolls manual', () => {
    expect(resolveCharacterInitiative('FIFTH_EDITION', sheet(), { ...table, automation: { conditionsOnRolls: 'manual' } })).toMatchObject({ expression: '1d20+2' });
  });

  it('cancels with a disadvantage, as the rules say', () => {
    expect(resolveCharacterInitiative('FIFTH_EDITION', sheet({ conditions: ['poisoned'] }), table)).toMatchObject({ expression: '1d20+2' });
  });
});

describe('the breakdowns the server reads', () => {
  it('Slippery Mind is a term of the Wisdom save it rolls', () => {
    const rogue = sheet({ class: 'Rogue', classes: [{ name: 'Rogue', level: 15 }], level: 15, proficiencyBonus: 5 });
    expect(fifthEditionSaveBreakdown(rogue, 'wisdom').terms).toEqual([expect.objectContaining({ label: 'Wisdom', amount: 0 }), expect.objectContaining({ label: 'Slippery Mind', amount: 5 })]);
    expect(sheetModifiers(rogue).map((m) => m.source.name)).toEqual(['Uncanny Dodge', 'Reliable Talent', 'Slippery Mind']);
  });
});

describe('the re-sync dry run', () => {
  it('lists initiative where a feature term meets a typed other bonus: Jack of All Trades typed by hand counts twice', () => {
    const bard = sheet({ class: 'Bard', classes: [{ name: 'Bard', level: 5 }], level: 5, initiativeBonus: 1 });
    expect(otherConflicts(bard)).toEqual([{ kind: 'initiative', key: 'initiative', other: 1, effects: ['Jack of All Trades'] }]);
  });
});

describe('a death saving throw with Stone of Good Luck (a saving throw like any)', () => {
  const stone = sheet({ inventory: [{ name: 'Stone of Good Luck (Luckstone)', equipped: true, requiresAttunement: true, attuned: true }] });
  it('adds the +1 of the item, and nothing without it', () => {
    expect(deathSaveBonus(stone)).toBe(1);
    expect(deathSaveBonus(sheet())).toBe(0);
  });
  it('lets a 9 reach the 10 that makes a success, and changes neither a natural 1 nor a natural 20', () => {
    expect(deathSaveRoll(null, 9)).toMatchObject({ proposed: { failures: 1 } });
    expect(deathSaveRoll(null, 9, 1)).toMatchObject({ proposed: { successes: 1 } });
    expect(deathSaveRoll(null, 8, 1)).toMatchObject({ proposed: { failures: 1 } });
    expect(deathSaveRoll(null, 1, 1)).toMatchObject({ proposed: { failures: 2 } });
    expect(deathSaveRoll(null, 20, 1)).toMatchObject({ regainsHitPoint: true });
  });
});
