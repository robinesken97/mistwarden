/** The features grouped by origin for display: the stored origin, else the library row a held-back text points at, else Other. SRD names only. */
import { describe, it, expect } from 'vitest';
import { groupFeatures } from '../featureGroups';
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

  it('groups by origin in the order species, background, each class then its subclass, Feats, Other last', () => {
    expect(names(groupFeatures(sheet(), features))).toEqual([
      ['Species', 'Elf', undefined, ['Keen Senses', 'Fey Ancestry']],
      ['Background', 'Acolyte', undefined, ['Shelter of the Faithful']],
      ['Class', 'Wizard', 5, ['Spellcasting']],
      ['Subclass', 'School of Evocation', undefined, ['Sculpt Spells']],
      ['Class', 'Fighter', 2, ['Second Wind']],
      ['Feat', 'Feats', undefined, ['Alert']],
      ['Other', 'Other', undefined, ['Keen Eye']],
    ]);
  });

  it('keeps each feature\'s place in the sheet\'s list, which a use tick is saved by', () => {
    const groups = groupFeatures(sheet(), features);
    expect(groups.find((g) => g.kind === 'Class' && g.name === 'Fighter')!.items.map((i) => i.index)).toEqual([1]);
    expect(groups[groups.length - 2].items.map((i) => i.index)).toEqual([7]);
    expect(groups[groups.length - 1].items.map((i) => i.index)).toEqual([0]);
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
      ['Species', 'Halfling', undefined, ['Lucky']], ['Class', 'Wizard', 7, ['Spellcasting']], ['Subclass', 'School of Divination', undefined, ['Divination Savant']],
      ['Feat', 'Feats', undefined, ['Alert']], ['Other', 'Other', undefined, ['Ring']],
    ]);
    expect(groups[0].library).toBe('character options');
    expect(groups[3].library).toBeUndefined();
  });

  it('puts a feature with no origin, a bare name or a copied text, in Other, and nothing in none', () => {
    expect(names(groupFeatures(sheet(), [{ name: 'Darkvision', description: 'You see in the dark.' }, { name: 'Keen Senses' }]))).toEqual([['Other', 'Other', undefined, ['Darkvision', 'Keen Senses']]]);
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
      ['Species', 'Lightfoot Halfling', undefined, ['Lucky (Halfling)']], ['Class', 'Barbarian', 3, ['Rage', 'Great Weapon Fighting']],
    ]);
    expect(groupFeatures(barb, [rage])[0].library).toBe('class library');
    // A "*" owner is a single class's only; two classes leave it in Other, a stored origin still wins.
    expect(names(groupFeatures(sheet({ classes: [{ name: 'Fighter', level: 2 }, { name: 'Barbarian', level: 1 }] }), [extra]))).toEqual([['Other', 'Other', undefined, ['Great Weapon Fighting']]]);
  });
});
