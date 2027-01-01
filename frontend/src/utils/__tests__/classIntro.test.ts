// Added for Mistwarden on 2027-01-01.
import { describe, expect, it } from 'vitest';
import { classIntro } from '../classIntro';
import library from './fixtures/srdLibrary.json';

describe('classIntro', () => {
  it.each(library.classes.map((c) => [c.name, c.description] as const))('%s: a sentence in place of the list of numbers', (name, description) => {
    expect(classIntro(name, description)).toMatch(/^An? [^*|]+\.$/);
    expect(classIntro(name, null)).toBe(classIntro(name, description));
  });

  it('keeps a description of its own, and the list of a class it does not know', () => {
    expect(classIntro('Rogue', 'A thief of Harbour Town.')).toBe('A thief of Harbour Town.');
    expect(classIntro('Lamplighter', '**Hit Dice:** 1d8')).toBe('**Hit Dice:** 1d8');
    expect(classIntro('Lamplighter', null)).toBeUndefined();
  });
});
