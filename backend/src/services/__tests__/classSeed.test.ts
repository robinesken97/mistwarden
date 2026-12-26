// Added for Mistwarden on 2026-12-06.
/**
 * The SRD class seed reads a class's numbers and feature names from its own
 * table and its subclass's feature levels from its own words, as Open5e
 * serves them (fixtures/open5eSrdClasses.json: a full and a half caster).
 */

import fixture from './fixtures/open5eSrdClasses.json';
import { transformClass, transformSubclasses, firstLevelNamed, skillChoicesFrom, startingEquipmentFrom, type Open5eClass } from '../classSeed';

const byName = (name: string) => (fixture.results as Open5eClass[]).find((c) => c.name === name)!;

describe('transformClass', () => {
  it('reads a full caster (Wizard) from its table', () => {
    const wizard = transformClass(byName('Wizard'));
    const p = wizard.progression;
    expect(p).toMatchObject({
      hitDie: 6, savingThrows: ['intelligence', 'wisdom'], casterKind: 'full', spellcastingAbility: 'intelligence',
      subclassTitle: 'Arcane Tradition', subclassLevel: 2,
    });
    expect(p.levels).toHaveLength(20);
    expect(p.levels[0]).toEqual({ features: ['Spellcasting', 'Arcane Recovery'], cantripsKnown: 3 });
    // "Arcane Tradition Feature" stands for the subclass's own, so it is not a class feature.
    expect(p.levels[5].features).toEqual([]);
    expect(p.levels[19]).toMatchObject({ features: ['Signature Spell'], cantripsKnown: 5 });
    const asiLevels = p.levels.flatMap((l, i) => (l.features.includes('Ability Score Improvement') ? [i + 1] : []));
    expect(asiLevels).toEqual([4, 8, 12, 16, 19]);
    expect(wizard.featureTexts['Arcane Recovery']).toMatch(/^You have learned to regain/);
    expect(wizard.description).toContain('**Hit Points at 1st Level:** 6 + your Constitution modifier');
  });

  it('reads a half caster (Ranger), with its spells known', () => {
    const p = transformClass(byName('Ranger')).progression;
    expect(p).toMatchObject({ hitDie: 10, savingThrows: ['strength', 'dexterity'], casterKind: 'half', spellcastingAbility: 'wisdom', subclassLevel: 3 });
    expect(p.levels[0].spellsKnown).toBeUndefined();
    expect(p.levels[1]).toEqual({ features: ['Fighting Style', 'Spellcasting'], spellsKnown: 2 });
    expect(p.levels[19].spellsKnown).toBe(11);
  });

  it('refuses a table without 20 levels', () => {
    const ranger = byName('Ranger');
    expect(() => transformClass({ ...ranger, table: ranger.table.split('\n').slice(0, 10).join('\n') })).toThrow(/not 20/);
  });
});

describe('transformSubclasses', () => {
  it("keeps the SRD's subclasses only, each feature at the level its text names", () => {
    const subs = transformSubclasses(byName('Wizard'), 2);
    expect(subs.map((s) => s.name)).toEqual(['School of Evocation']);
    expect(subs[0]).toMatchObject({ className: 'Wizard' });
    expect(subs[0].progression.features).toEqual([
      { level: 2, name: 'Evocation Savant' }, { level: 2, name: 'Sculpt Spells' }, { level: 6, name: 'Potent Cantrip' },
      { level: 10, name: 'Empowered Evocation' }, { level: 14, name: 'Overchannel' },
    ]);
    expect(subs[0].featureTexts['Potent Cantrip']).toMatch(/^Starting at 6th level/);
    expect(transformSubclasses(byName('Ranger'), 3)[0].progression.features.map((f) => f.level)).toEqual([3, 7, 11, 15]);
  });

  it('reads the first of several levels, and a feature naming none comes with the subclass', () => {
    expect(firstLevelNamed('At 3rd, 5th, 7th, and 9th level you gain access to circle spells')).toBe(3);
    expect(firstLevelNamed('Starting at 14th level, you can')).toBe(14);
    expect(firstLevelNamed('Your tenets are these.')).toBeNull();
    const [sub] = transformSubclasses({ ...byName('Ranger'), archetypes: [{ name: 'X', document__slug: 'wotc-srd', desc: '##### Tenets\n\nNo level here.' }] }, 3);
    expect(sub.progression.features).toEqual([{ level: 3, name: 'Tenets' }]);
  });
});

describe('the builder fields (stage 3)', () => {
  it('reads the skill choices, Open5e\'s quirks included', () => {
    expect(skillChoicesFrom('Choose two from History, Insight, Medicine, Persuasion, and Religion'))
      .toEqual({ count: 2, from: ['History', 'Insight', 'Medicine', 'Persuasion', 'Religion'] });
    // Fighter, as Open5e serves it: "Animal, Handling".
    expect(skillChoicesFrom('Choose two skills from Acrobatics, Animal, Handling, Athletics')?.from).toEqual(['Acrobatics', 'Animal Handling', 'Athletics']);
    expect(skillChoicesFrom('Choose any three')).toEqual({ count: 3, from: [] });
    expect(skillChoicesFrom(undefined)).toBeUndefined();
  });

  it('reads the starting equipment as lines of options', () => {
    const text = 'You start with the following equipment, in addition to the equipment granted by your background: \n \n'
      + '* (*a*) a greataxe or (*b*) any martial melee weapon \n'
      + '* *(a)* a scholar\'s pack or (*b*) an explorer\'s pack \n'
      + '* (*a*) a mace or (*b*) a warhammer (if proficient) \n'
      + '* (*a*) a rapier, (*b*) a longsword, or (*c*) any simple weapon \n'
      + '* (*a*) Leather armor, two daggers, and thieves\' tools \n'
      + '* An explorer\'s pack and four javelins';
    expect(startingEquipmentFrom(text)).toEqual([
      ['Greataxe', 'Any martial melee weapon'],
      ["Scholar's pack", "Explorer's pack"],
      ['Mace', 'Warhammer (if proficient)'],
      ['Rapier', 'Longsword', 'Any simple weapon'],
      ["Leather armor, two daggers, and thieves' tools"],
      ["Explorer's pack and four javelins"],
    ]);
  });
});

// Mistwarden (2026-12-26): the Life domain's spells stand in a table of its opening words, under no heading.
describe('a spell table under no heading', () => {
  it('is a feature of the subclass, at the level the subclass comes, and leaves the opening words', () => {
    const cleric = { ...byName('Ranger'), name: 'Cleric', archetypes: [{ name: 'Life Domain', document__slug: 'wotc-srd', desc: 'The domain.\n \n**Life Domain Spells (table)** \n \n| Cleric Level | Spells |\n|---|---|\n| 1st | bless, cure wounds |\n \n##### Disciple of Life\n\nAlso starting at 1st level.' }] };
    const [life] = transformSubclasses(cleric, 1);
    expect(life.description).toBe('The domain.');
    expect(life.progression.features).toEqual([{ level: 1, name: 'Domain Spells' }, { level: 1, name: 'Disciple of Life' }]);
    expect(life.featureTexts['Domain Spells']).toBe('| Cleric Level | Spells |\n|---|---|\n| 1st | bless, cure wounds |');
  });
});
