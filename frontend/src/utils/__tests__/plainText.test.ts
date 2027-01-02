// Added for Mistwarden on 2027-01-02.
import { expect, it } from 'vitest';
import { plainLine } from '../plainText';

it('joins a word its source broke at the hyphen, and leaves pairs and dashes', () => {
  expect(plainLine('Elves love variety, and self- expression. A two- handed blade.')).toBe('Elves love variety, and self-expression. A two-handed blade.');
  expect(plainLine('two- and three-story houses, wood- or stone-built, spells- that end')).toBe('two- and three-story houses, wood- or stone-built, spells- that end');
  expect(plainLine('Hieb- und Stichwaffen, ein- oder zweimal, drei- bis viermal')).toBe('Hieb- und Stichwaffen, ein- oder zweimal, drei- bis viermal');
});
