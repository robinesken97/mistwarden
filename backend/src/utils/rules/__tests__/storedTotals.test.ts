// Added for Mistwarden on 2026-12-25.
/**
 * Totals stored without an other bonus, as the character builder writes them, beside a score or proficiency bonus an item in use
 * raises: "Other" is read against the numbers as stored, so the item counts in full and leaves nothing behind once it is off.
 */
import {
  fifthEditionBackfilledSaveOtherBonus, fifthEditionBackfilledSkillOtherBonus, fifthEditionBackfilledSpellAttackBonus, fifthEditionBackfilledSpellSaveDCBonus,
  fifthEditionSaveBreakdown, fifthEditionSkillBreakdown, fifthEditionSpellSaveDC,
} from '../fifthEdition';
import { fifthEditionBackfilledInitiativeBonus, fifthEditionInitiativeModifier } from '../initiative';
import { readAbilityBook } from '../itemUse';
import { withStoredTotals } from '../storedTotals';

const worn = (name: string) => ({ name, equipped: true, requiresAttunement: true, attuned: true });
const stat = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });
/** Proficiency +2; Athletics is proficient, Acrobatics holds a typed +1 more, no entry names an other bonus. */
const sheet = (inventory: object[] = []) => ({
  level: 3, proficiencyBonus: 2, inventory,
  stats: { strength: stat(10), dexterity: stat(14), constitution: stat(10), intelligence: stat(14), wisdom: stat(10), charisma: stat(10) },
  savingThrows: { strength: { proficient: false, bonus: 0 }, dexterity: { proficient: true, bonus: 4 } },
  skills: { athletics: { proficient: true, bonus: 2 }, acrobatics: { proficient: false, bonus: 3 }, perception: { proficient: false, bonus: 0 } },
  initiative: 2, passivePerception: 10,
  spellcasting: { ability: 'intelligence', spellSaveDC: 12, spellAttackBonus: 4 },
});
const numbers = (data: object) => ({
  save: fifthEditionSaveBreakdown(data, 'strength').total, athletics: fifthEditionSkillBreakdown(data, 'athletics').total,
  acrobatics: fifthEditionSkillBreakdown(data, 'acrobatics').total, initiative: fifthEditionInitiativeModifier(data),
});
const PLAIN = { save: 0, athletics: 2, acrobatics: 3, initiative: 2 };

describe('a stored total beside an item', () => {
  it('Gauntlets of Ogre Power count in the save and the skill, and nothing stays once they are off', () => {
    expect(numbers(sheet())).toEqual(PLAIN);
    expect(numbers(sheet([worn('Gauntlets of Ogre Power')]))).toEqual({ ...PLAIN, save: 4, athletics: 6 });
    expect(numbers(sheet([{ ...worn('Gauntlets of Ogre Power'), equipped: false }]))).toEqual(PLAIN);
  });

  it('an Ioun Stone counts in initiative and beside a typed bonus, one of Mastery in what is proficient', () => {
    expect(numbers(sheet([worn('Ioun Stone of Agility')]))).toEqual({ ...PLAIN, acrobatics: 4, initiative: 3 });
    expect(numbers(sheet([worn('Ioun Stone of Mastery')]))).toEqual({ ...PLAIN, athletics: 3 });
  });

  it('what the editor reads back holds the typed bonus alone, whatever is worn', () => {
    const data = sheet([worn('Gauntlets of Ogre Power'), worn('Headband of Intellect'), worn('Ioun Stone of Agility'), worn('Ioun Stone of Mastery')]);
    expect(fifthEditionBackfilledSaveOtherBonus(data, 'strength')).toBeNull();
    expect(fifthEditionBackfilledSaveOtherBonus(data, 'dexterity')).toBeNull();
    expect(fifthEditionBackfilledSkillOtherBonus(data, 'athletics')).toBeNull();
    expect(fifthEditionBackfilledSkillOtherBonus(data, 'acrobatics')).toBe(1);
    expect(fifthEditionBackfilledInitiativeBonus(data)).toBe(0);
    expect([fifthEditionBackfilledSpellSaveDCBonus(data), fifthEditionBackfilledSpellAttackBonus(data)]).toEqual([0, 0]);
  });
});

describe('a Manual or Tome on such a sheet', () => {
  const read = (data: ReturnType<typeof sheet>, ability: 'strength' | 'dexterity' | 'intelligence' | 'wisdom') => {
    const done = readAbilityBook(data, ability);
    if (!done.ok) throw new Error(done.error);
    return { ...data, ...done.sheet };
  };

  it('moves the totals of its ability, a typed bonus kept', () => {
    expect(numbers(read(sheet(), 'strength'))).toEqual({ ...PLAIN, save: 1, athletics: 3 });
    const quick = read(sheet(), 'dexterity');
    expect(numbers(quick)).toEqual({ ...PLAIN, acrobatics: 4, initiative: 3 });
    expect(quick.savingThrows.dexterity.bonus).toBe(5);
    expect(read(sheet(), 'wisdom')).toMatchObject({ skills: { perception: { bonus: 1 } }, passivePerception: 11 });
    const wise = read(sheet(), 'intelligence');
    expect(wise.spellcasting).toMatchObject({ spellSaveDC: 13, spellAttackBonus: 5 });
    expect([fifthEditionSpellSaveDC(wise), fifthEditionBackfilledSpellSaveDCBonus(wise)]).toEqual([13, 0]);
  });

  it('read with the item on, the stored totals follow the stored score', () => {
    const data = read(sheet([worn('Gauntlets of Ogre Power')]), 'strength');
    expect(numbers(data)).toEqual({ ...PLAIN, save: 4, athletics: 6 });
    expect(numbers({ ...data, inventory: [] })).toEqual({ ...PLAIN, save: 1, athletics: 3 });
  });
});

it('an initiative of 0 was never filled in and stays so; one beside its other bonus moves', () => {
  const raised = (more: object) => { const data = { ...sheet(), ...more }; return withStoredTotals(data, { ...data, stats: { ...data.stats, dexterity: stat(16) } }).initiative; };
  expect([raised({ initiative: 0 }), raised({ initiative: 0, initiativeBonus: -2 }), raised({})]).toEqual([0, 1, 3]);
});
