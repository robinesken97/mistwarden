/** The features grouped by origin for display: the stored origin, else the library row a held-back text points at, else Other. SRD names only. */
import { describe, it, expect } from 'vitest';
import { groupFeatures } from '../featureGroups';
import type { FeatureEntry } from '../featureEntries';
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

  it('groups by origin in the order species, background, each class then its subclass, Other last', () => {
    expect(names(groupFeatures(sheet(), features))).toEqual([
      ['Species', 'Elf', undefined, ['Keen Senses', 'Fey Ancestry']],
      ['Background', 'Acolyte', undefined, ['Shelter of the Faithful']],
      ['Class', 'Wizard', 5, ['Spellcasting']],
      ['Subclass', 'School of Evocation', undefined, ['Sculpt Spells']],
      ['Class', 'Fighter', 2, ['Second Wind']],
      ['Other', 'Other', undefined, ['Keen Eye', 'Alert']],
    ]);
  });

  it('keeps each feature\'s place in the sheet\'s list, which a use tick is saved by', () => {
    const groups = groupFeatures(sheet(), features);
    expect(groups.find((g) => g.kind === 'Class' && g.name === 'Fighter')!.items.map((i) => i.index)).toEqual([1]);
    expect(groups[groups.length - 1].items.map((i) => i.index)).toEqual([0, 7]);
  });

  it('takes a stored origin before the sentence, and reads the level of a sheet with no class split', () => {
    const stored = { name: 'Lucky', description: 'Text.', origin: { kind: 'species', owner: 'Halfling' } } as FeatureEntry;
    const groups = groupFeatures(sheet({ classes: undefined }), [stored, { name: 'Spellcasting', description: see('Wizard') }]);
    expect(names(groups)).toEqual([['Species', 'Halfling', undefined, ['Lucky']], ['Class', 'Wizard', 7, ['Spellcasting']]]);
    expect(groups[0].library).toBe('character options');
  });

  it('puts a feature with no origin, a bare name or a copied text, in Other, and nothing in none', () => {
    expect(names(groupFeatures(sheet(), [{ name: 'Darkvision', description: 'You see in the dark.' }, { name: 'Keen Senses' }]))).toEqual([['Other', 'Other', undefined, ['Darkvision', 'Keen Senses']]]);
    expect(groupFeatures(sheet(), [])).toEqual([]);
  });
});
