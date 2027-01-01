/**
 * What a choice and a mapping do by themselves: a pick made again with a rest, a mapping that raises the picks of a choice,
 * learned spells that are always prepared, and another class's whole spell list (invented names: no book's).
 */
import {
  learnChoiceSpell, pickChoice, restSwaps, sheetChoices, swapChoice,
  type ChoiceResult, type MappingRow,
} from '../effects';
import { joinedLists, spellLists } from '../spellAbility';
import { featureMappingSchema } from '../../../validators/featureMappings';
import { ClassProgressionSchema } from '../../../validators/classes';

const stats = { strength: { score: 10 }, dexterity: { score: 10 }, constitution: { score: 10 }, intelligence: { score: 10 }, wisdom: { score: 10 }, charisma: { score: 16 } };
const sheet = (name: string, level: number, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  characterName: 'Test', stats, proficiencyBonus: 2, classes: [{ name, level }], level, featuresAndTraits: [], ...extra,
});
const ok = (result: ChoiceResult): Record<string, unknown> => {
  if (!result.ok) throw new Error(result.error);
  return result.sheet;
};
const RESILIENCE = 'subclass:*:fiendish resilience';
const METAMAGIC = 'class:sorcerer:metamagic';

describe('a choice made again with a rest', () => {
  const fiend = sheet('Warlock', 10, { featuresAndTraits: [{ name: 'Fiendish Resilience', description: '' }] });

  it('Fiendish Resilience is offered with a short and a long rest, once something is picked', () => {
    expect(restSwaps(sheetChoices(fiend, []), 'short')).toEqual([]);
    const picked = ok(pickChoice(fiend, [], { feature: RESILIENCE, option: 'Fire' }));
    for (const kind of ['short', 'long'] as const) expect(restSwaps(sheetChoices(picked, []), kind).map((v) => v.feature)).toEqual([RESILIENCE]);
    // It is no swap of a level: no Replace one button, and the swap step refuses it.
    expect(restSwaps(sheetChoices(picked, []), 'short')[0].swapOpen).toBeUndefined();
    expect(swapChoice(picked, [], { feature: RESILIENCE, out: 'Fire', option: 'Cold' }).ok).toBe(false);
  });

  it('a long rest choice is not offered with a short one', () => {
    const rows: MappingRow[] = [{ kind: 'class', owner: 'lamplighter', name: 'wick', mapping: { choice: { name: 'Wick', count: 1, swap: 'longRest', options: [{ name: 'Tallow' }] } } }];
    const picked = ok(pickChoice(sheet('Lamplighter', 1), rows, { feature: 'class:lamplighter:wick', option: 'Tallow' }));
    expect(restSwaps(sheetChoices(picked, rows), 'short')).toEqual([]);
    expect(restSwaps(sheetChoices(picked, rows), 'long')).toHaveLength(1);
  });
});

describe('a mapping that raises the picks of a choice', () => {
  const rows: MappingRow[] = [{ kind: 'feat', owner: '*', name: 'quick tongue', mapping: { morePicks: { choice: METAMAGIC, count: 1 } } }];
  const count = (data: unknown) => sheetChoices(data, rows).find((v) => v.feature === METAMAGIC)!.count;

  it('counts for a character who has the feature, and for nobody else', () => {
    expect(count(sheet('Sorcerer', 3))).toBe(2);
    expect(count(sheet('Sorcerer', 3, { featuresAndTraits: [{ name: 'Quick Tongue', description: '' }] }))).toBe(3);
  });

  it('is a mapping the server takes', () => {
    expect(featureMappingSchema.safeParse(rows[0].mapping).success).toBe(true);
  });
});

describe('spells a pick keeps always prepared', () => {
  const rows: MappingRow[] = [{ kind: 'class', owner: '*', name: 'lit page', mapping: { learn: { pick: { count: 2, level: 1, alwaysPrepared: true } } } },
    { kind: 'class', owner: 'lamplighter', name: 'pages', mapping: { choice: { name: 'Pages', count: 1, options: [{ name: 'Lit Page' }] } } }];
  const feature = 'class:lamplighter:pages';

  it('marks a levelled spell, never a cantrip', () => {
    let data = ok(pickChoice(sheet('Lamplighter', 1), rows, { feature, option: 'Lit Page' }));
    data = ok(learnChoiceSpell(data, rows, { feature, option: 'Lit Page', spell: { name: 'Bless', level: 1 } }));
    data = ok(learnChoiceSpell(data, rows, { feature, option: 'Lit Page', spell: { name: 'Light', level: 0 } }));
    const spells = (data.spellcasting as { spells: Array<{ name: string; alwaysPrepared?: boolean }> }).spells;
    expect(spells.map((s) => [s.name, s.alwaysPrepared])).toEqual([['Bless', true], ['Light', undefined]]);
  });

  it('is a mapping the server takes', () => {
    expect(featureMappingSchema.safeParse(rows[0].mapping).success).toBe(true);
  });
});

describe('another class\'s whole spell list', () => {
  const listSpells = [{ list: 'Druid', level: 3 }];
  const with_ = (level: number) => sheet('Warlock', level, { featuresAndTraits: [{ name: 'Green Pact', description: '', listSpells, origin: { kind: 'class', owner: 'Warlock' } }] });

  it('joins the class from its level on', () => {
    expect(joinedLists(with_(2))).toEqual([]);
    expect(spellLists(with_(3), { name: 'Entangle', classes: ['Druid'] })).toEqual(['Druid', 'Warlock']);
    expect(spellLists(with_(3), { name: 'Bless', classes: ['Cleric'] })).toEqual(['Cleric']);
  });

  it('is a mapping the server takes', () => {
    expect(featureMappingSchema.safeParse({ listSpells }).success).toBe(true);
  });
});

describe('a class row\'s school limit and starting wealth', () => {
  const base = { hitDie: 8, subclassLevel: 3, levels: Array.from({ length: 20 }, () => ({})) };

  it('checks', () => {
    const row = { ...base, spellSchools: { schools: ['Evocation'], freeAt: [3] }, startingWealth: { dice: '5d4', times: 10 }, startingAtLevel: [{ level: 5, gold: 500, items: ['Rope'] }] };
    expect(ClassProgressionSchema.parse(row)).toMatchObject(row);
    expect(ClassProgressionSchema.safeParse({ ...base, startingWealth: { dice: '500d4' } }).success).toBe(false);
    expect(ClassProgressionSchema.safeParse({ ...base, spellSchools: { schools: [] } }).success).toBe(false);
  });
});

// Mistwarden (2027-01-01): SRD 5.1, Divine Domain: an always prepared spell that is not on the class's list "is nonetheless a cleric spell for you".
describe('a spell a feature of the class keeps always prepared', () => {
  const oath = (level: number, other = {}) => sheet('Paladin', level, { classes: [{ name: 'Paladin', level, subclass: 'Oath of Devotion' }], featuresAndTraits: [{ name: 'Oath Spells', description: '', origin: { kind: 'subclass', owner: 'Oath of Devotion' } }], ...other });

  it('is on that class\'s list from the level it comes at, and no other spell is', () => {
    expect(spellLists(oath(3), { name: 'Sanctuary', classes: ['Cleric'] })).toEqual(['Cleric', 'Paladin']);
    expect(spellLists(oath(2), { name: 'Sanctuary', classes: ['Cleric'] })).toEqual(['Cleric']);
    expect(spellLists(oath(3), { name: 'Augury', classes: ['Cleric'] })).toEqual(['Cleric']);
  });

  it('is read off the sheet\'s row where a campaign\'s own domain or an option gave it, for the class the row names alone', () => {
    const row = { name: 'Burning Hands', level: 1, prepared: false, alwaysPrepared: true, class: 'Cleric' };
    const cleric = (spells: unknown[]) => sheet('Cleric', 1, { classes: [{ name: 'Cleric', level: 1, subclass: 'Ember Domain' }, { name: 'Druid', level: 1 }], spellcasting: { class: 'Cleric', ability: 'wisdom', spells } });
    const burning = { name: 'Burning Hands', classes: ['Sorcerer', 'Wizard'] };
    expect(spellLists(cleric([row]), burning)).toEqual(['Sorcerer', 'Wizard', 'Cleric']);
    expect(spellLists(cleric([{ ...row, alwaysPrepared: undefined, prepared: true }]), burning)).toEqual(['Sorcerer', 'Wizard']);
    expect(spellLists(cleric([{ ...row, class: undefined, ability: 'cha' }]), burning)).toEqual(['Sorcerer', 'Wizard']);
  });
});
