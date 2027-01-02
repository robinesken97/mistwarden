/** The features grouped by origin for display: the stored origin, else the library row a held-back text points at, else Other. SRD names only. */
import { describe, it, expect } from 'vitest';
import { groupFeatures, originNames } from '../featureGroups';
import { readFeatureEntries, type FeatureEntry } from '../featureEntries';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';

const sheet = (over: Record<string, unknown> = {}) => ({
  class: 'Wizard', level: 7, race: 'High Elf', background: 'Acolyte',
  classes: [{ name: 'Wizard', level: 5, subclass: 'School of Evocation' }, { name: 'Fighter', level: 2 }], ...over,
}) as unknown as FifthEditionCharacterData;
const see = (owner: string, library = 'class library') => `See ${owner} in the ${library}.`;
const names = (groups: ReturnType<typeof groupFeatures>) => groups.map((g) => [g.kind, g.name, g.level, g.items.map((i) => i.feature.name)]);

describe('groupFeatures', () => {
  const features: FeatureEntry[] = [
    { name: 'Keen Eye', description: 'Entered by hand.' },
    { name: 'Second Wind', description: see('Fighter') },
    { name: 'Sculpt Spells', description: see('School of Evocation') },
    { name: 'Keen Senses', description: see('Elf', 'character options') },
    { name: 'Spellcasting', description: see('Wizard') },
    { name: 'Shelter of the Faithful', description: see('Acolyte', 'character options') },
    { name: 'Fey Ancestry', description: see('Elf', 'character options') },
    { name: 'Alert', description: see('Alert', 'character options') },
  ];

  it('groups by origin in the order each class then its subclass, species, background, Feats, Other last', () => {
    expect(names(groupFeatures(sheet(), features))).toEqual([
      ['Class', 'Wizard', 5, ['Spellcasting']],
      ['Subclass', 'School of Evocation', undefined, ['Sculpt Spells']],
      ['Class', 'Fighter', 2, ['Second Wind']],
      ['Species', 'High Elf', undefined, ['Keen Senses', 'Fey Ancestry']],
      ['Background', 'Acolyte', undefined, ['Shelter of the Faithful']],
      ['Feat', 'Feats', undefined, ['Alert']],
      ['Other', 'Other', undefined, ['Keen Eye']],
    ]);
  });

  it('names a subclass group\'s class, whose symbol its rows show', () => {
    const groups = groupFeatures(sheet(), features);
    expect(groups.find((g) => g.kind === 'Subclass')!.ofClass).toBe('Wizard');
    expect(groups.find((g) => g.kind === 'Class')!.ofClass).toBeUndefined();
  });

  it('keeps each feature\'s place in the sheet\'s list, which a use tick is saved by', () => {
    const groups = groupFeatures(sheet(), features);
    expect(groups.find((g) => g.kind === 'Class' && g.name === 'Fighter')!.items.map((i) => i.index)).toEqual([1]);
    expect(groups[groups.length - 2].items.map((i) => i.index)).toEqual([7]);
    expect(groups[groups.length - 1].items.map((i) => i.index)).toEqual([0]);
  });

  it('names a species as the sheet does, a subspecies’s traits with it, and keeps the library’s name for its text', () => {
    const trait = (name: string, owner: string) => ({ name, description: '', origin: { kind: 'species' as const, owner } });
    expect(groupFeatures(sheet(), [trait('Trance', 'Elf'), trait('Cantrip', 'High Elf')])).toMatchObject([{ kind: 'Species', name: 'High Elf', owner: 'Elf', items: [{}, {}] }]);
  });

  it('takes a stored origin before the sentence, and reads the level of a sheet with no class split', () => {
    // Read as the sheet stores it (effects, #203), so the test follows the real FeatureEntry.origin.
    const [lucky, savant, alert, ring] = readFeatureEntries([
      { name: 'Lucky', description: 'Text.', origin: { kind: 'species', owner: 'Halfling' } },
      { name: 'Divination Savant', description: 'Text.', origin: { kind: 'subclass', owner: 'School of Divination', level: 2 } },
      { name: 'Alert', description: 'Text.', origin: { kind: 'feat', owner: 'Alert' } },
      { name: 'Ring', description: 'Text.', origin: { kind: 'item', owner: 'Ring of Protection' } },
    ]);
    expect(lucky.origin).toEqual({ kind: 'species', owner: 'Halfling' });
    const groups = groupFeatures(sheet({ classes: undefined }), [lucky, { name: 'Spellcasting', description: see('Wizard') }, savant, alert, ring]);
    expect(names(groups)).toEqual([
      ['Class', 'Wizard', 7, ['Spellcasting']], ['Subclass', 'School of Divination', undefined, ['Divination Savant']], ['Species', 'Halfling', undefined, ['Lucky']],
      ['Feat', 'Feats', undefined, ['Alert']], ['Other', 'Other', undefined, ['Ring']],
    ]);
    expect(groups[2].library).toBe('character options');
    expect(groups[3].library).toBeUndefined();
  });

  it('puts a feature with no origin, a bare name or a copied text, in Other, and nothing in none', () => {
    expect(names(groupFeatures(sheet(), [{ name: 'Darkvision', description: 'You see in the dark.' }, { name: 'Stonecunning' }]))).toEqual([['Other', 'Other', undefined, ['Darkvision', 'Stonecunning']]]);
    expect(groupFeatures(sheet(), [])).toEqual([]);
  });

  it('places a mapped SRD feature with no origin under the sheet\'s own owner, and leaves an ambiguous or foreign one in Other', () => {
    const rage = { name: 'Rage', description: 'Copied text.' };
    const lucky = { name: 'Lucky (Halfling)', description: 'Copied text.' };
    const extra = { name: 'Great Weapon Fighting', description: 'Copied text.' };
    // Rage is the Barbarian's: no Barbarian on the sheet, no group.
    expect(names(groupFeatures(sheet(), [rage]))).toEqual([['Other', 'Other', undefined, ['Rage']]]);
    const barb = sheet({ class: 'Barbarian', race: 'Lightfoot Halfling', classes: [{ name: 'Barbarian', level: 3 }] });
    expect(names(groupFeatures(barb, [rage, lucky, extra]))).toEqual([
      ['Class', 'Barbarian', 3, ['Rage', 'Great Weapon Fighting']], ['Species', 'Lightfoot Halfling', undefined, ['Lucky (Halfling)']],
    ]);
    expect(groupFeatures(barb, [rage])[0].library).toBe('class library');
    // A "*" owner is a single class's only; two classes leave it in Other, a stored origin still wins.
    expect(names(groupFeatures(sheet({ classes: [{ name: 'Fighter', level: 2 }, { name: 'Barbarian', level: 1 }] }), [extra]))).toEqual([['Other', 'Other', undefined, ['Great Weapon Fighting']]]);
  });

  describe('with the library the sheet\'s names point at', () => {
    const library = {
      classes: [{ name: 'Barbarian', features: [{ name: 'Lantern Drill', level: 2 }, { name: 'Rage', level: 1 }, { name: 'Reckless Attack', level: 2 }, { name: 'Danger Sense', level: 2 }, { name: 'Extra Attack', level: 5 }] }],
      subclasses: [{ name: 'Path of the Wild', features: [{ name: 'Wild Cry', level: 3 }] }],
      species: [{ name: 'Halfling', traits: ['Lucky'], subspecies: [{ name: 'Lightfoot Halfling', traits: ['Naturally Stealthy'] }] }],
      backgrounds: [{ name: 'Acolyte', feature: 'Shelter of the Faithful' }],
      feats: ['Alert'],
    };
    const barb = sheet({ class: 'Barbarian', race: 'Lightfoot Halfling', background: 'Acolyte', classes: [{ name: 'Barbarian', level: 5, subclass: 'Path of the Wild' }] });
    const plain = (...n: string[]): FeatureEntry[] => n.map((name) => ({ name, description: 'Copied text.' }));

    it('puts the features the library lists under their class, subclass, species, background and Feats', () => {
      const groups = groupFeatures(barb, plain('Reckless Attack', 'Danger Sense', 'Wild Cry', 'Lucky', 'Naturally Stealthy', 'Shelter of the Faithful', 'Alert', 'Hand Made'), library);
      expect(names(groups)).toEqual([
        ['Class', 'Barbarian', 5, ['Reckless Attack', 'Danger Sense']], ['Subclass', 'Path of the Wild', undefined, ['Wild Cry']],
        ['Species', 'Lightfoot Halfling', undefined, ['Lucky', 'Naturally Stealthy']], ['Background', 'Acolyte', undefined, ['Shelter of the Faithful']],
        ['Feat', 'Feats', undefined, ['Alert']], ['Other', 'Other', undefined, ['Hand Made']],
      ]);
      expect(groups[0].library).toBe('class library');
      expect(groups[2].library).toBe('character options');
    });

    it('is the same without it for what the SRD table maps, and leaves the others in Other until it is there', () => {
      expect(names(groupFeatures(barb, plain('Lantern Drill', 'Rage')))).toEqual([['Class', 'Barbarian', 5, ['Rage']], ['Other', 'Other', undefined, ['Lantern Drill']]]);
    });

    it('keeps a stored origin and a sentence before the library, and a feature the library does not list in Other', () => {
      const [stored] = readFeatureEntries([{ name: 'Reckless Attack', description: 'Text.', origin: { kind: 'class', owner: 'Fighter' } }]);
      expect(names(groupFeatures(barb, [stored, ...plain('Unlisted')], library))).toEqual([['Class', 'Fighter', undefined, ['Reckless Attack']], ['Other', 'Other', undefined, ['Unlisted']]]);
    });

    it('never guesses between classes: a feature two of the sheet\'s classes list stays where it was, and a name the sheet lists twice is not asked of the library', () => {
      const multi = sheet({ class: 'Fighter', race: 'Human', background: 'Soldier', classes: [{ name: 'Fighter', level: 5 }, { name: 'Rogue', level: 5 }, { name: 'Wizard', level: 5 }] });
      const lib = {
        classes: [
          { name: 'Fighter', features: [{ name: 'Second Wind', level: 1 }, { name: 'Lantern Drill', level: 2 }, { name: 'Ability Score Improvement', level: 4 }] },
          { name: 'Rogue', features: [{ name: 'Sneak Attack', level: 1 }, { name: 'Lantern Drill', level: 2 }, { name: 'Ability Score Improvement', level: 4 }] },
          { name: 'Wizard', features: [{ name: 'Arcane Recovery', level: 1 }, { name: 'Ability Score Improvement', level: 4 }] },
        ],
      };
      // Lantern Drill: Fighter and Rogue. Ability Score Improvement: all three, and listed twice. Each stays in Other; the single-owner ones go to their class.
      expect(names(groupFeatures(multi, plain('Second Wind', 'Sneak Attack', 'Arcane Recovery', 'Lantern Drill', 'Ability Score Improvement', 'Ability Score Improvement'), lib))).toEqual([
        ['Class', 'Fighter', 5, ['Second Wind']], ['Class', 'Rogue', 5, ['Sneak Attack']], ['Class', 'Wizard', 5, ['Arcane Recovery']],
        ['Other', 'Other', undefined, ['Lantern Drill', 'Ability Score Improvement', 'Ability Score Improvement']],
      ]);
    });

    it('does not place a feature above the sheet\'s level in the class', () => {
      const low = sheet({ class: 'Barbarian', classes: [{ name: 'Barbarian', level: 1 }] });
      const book = { ...library, classes: [{ name: 'Barbarian', features: [{ name: 'Lantern Drill', level: 3 }] }] };
      expect(names(groupFeatures(low, plain('Lantern Drill'), book))).toEqual([['Other', 'Other', undefined, ['Lantern Drill']]]);
    });
  });
});

describe('originNames', () => {
  it('reads the names the server looks the library up by, as it reads a sheet', () => {
    expect(originNames(sheet())).toEqual({ classes: ['Wizard', 'Fighter'], subclasses: ['School of Evocation'], race: 'High Elf', background: 'Acolyte' });
    expect(originNames(sheet({ classes: undefined, class: 'Rogue 3 / Wizard 2', race: ' ', background: undefined }))).toEqual({ classes: ['Rogue', 'Wizard'], subclasses: [] });
  });
});
