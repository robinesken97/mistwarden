// Added for Mistwarden on 2027-01-01.
import { describe, expect, it } from 'vitest';
import { originWords } from '../originWords';

describe('the word for a race or species', () => {
  it('is race and subrace under the 2014 rules', () => {
    expect(originWords('2014')).toMatchObject({ one: 'race', many: 'races', One: 'Race', Many: 'Races', SubOne: 'Subrace', subMany: 'subraces' });
  });
  it('is species under the 2024 rules', () => {
    expect(originWords('2024')).toMatchObject({ one: 'species', many: 'species', One: 'Species', Many: 'Species', SubOne: 'Subspecies', subMany: 'subspecies' });
  });
  it('is race where no edition is known', () => {
    for (const edition of [undefined, null, 'both', '']) expect(originWords(edition).One).toBe('Race');
  });
});
