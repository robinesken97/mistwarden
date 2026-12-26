// Added for Mistwarden on 2026-12-26.
/** What a roll's flat bonus is made of (rules/effects/rollTerms.ts, the same file on the server): what is kept and what is dropped whole. */
import { describe, expect, it } from 'vitest';
import { MAX_ROLL_TERMS, soundRollTerms } from '@/utils/rules/effects';
import { termLabel } from '@/utils/rules/effects/rollTerms';

const wis = { label: 'Wisdom', amount: 1, kind: 'ability', key: 'wisdom' };
const proficiency = { label: 'Proficiency', amount: 2, kind: 'proficiency' };
const bless = { label: 'Bless', amount: 0, kind: 'effect', dice: '1d4' };

describe('soundRollTerms', () => {
  it('keeps the terms that add up to the flat bonus, with known fields alone', () => {
    expect(soundRollTerms([{ ...wis, extra: 'x' }, proficiency], '1d20+3')).toEqual([wis, proficiency]);
    expect(soundRollTerms([wis, proficiency], '2d20kh1+1+2')).toEqual([wis, proficiency]);
    expect(soundRollTerms([{ ...wis, amount: -2 }], '1d8-2')).toEqual([{ ...wis, amount: -2 }]);
  });

  it('keeps a term with dice where the roll has them, by their sign', () => {
    expect(soundRollTerms([wis, proficiency, bless], '1d20+1d4+3')).toEqual([wis, proficiency, bless]);
    expect(soundRollTerms([{ ...bless, label: 'Bane', dice: '-1d4' }], '1d20-1d4')).toHaveLength(1);
    expect(soundRollTerms([wis, proficiency, bless], '1d20+3')).toBeNull();
    expect(soundRollTerms([bless, bless], '1d20+1d4')).toBeNull();
    expect(soundRollTerms([{ ...bless, dice: '-1d4' }], '1d20+1d4')).toBeNull();
  });

  it.each([
    ['ability', 'charisma'], ['skill', 'sleightOfHand'], ['damage', 'fire'], ['die', '8'], ['die', 'fire'], ['speed', 'burrow'], ['condition', 'exhaustion'],
    ['item', 'wondrous'], ['feature', 'class:rogue'], ['feature', 'class:blood warden'], ['feature', 'subclass'], ['feature', 'species'],
  ])('keeps the key of a term of kind %s: %s', (kind, key) => {
    expect(soundRollTerms([{ label: 'Known', amount: 3, kind, key }], '1d20+3')).toHaveLength(1);
  });

  it.each([
    ['a sum that is not the bonus', [wis], '1d20+3'],
    ['a typed total', [wis, proficiency], '3'],
    ['no list', 'Wisdom', '1d20+3'],
    ['an empty list', [], '1d20'],
    ['an unknown kind', [{ ...wis, kind: 'secret', amount: 3 }], '1d20+3'],
    ['an amount that is no whole number', [{ ...wis, amount: 1.5 }, { ...wis, amount: 1.5 }], '1d20+3'],
    ['an amount beside dice', [{ ...bless, amount: 3 }], '1d20+1d4+3'],
    ['a long label', [{ ...wis, label: 'x'.repeat(61), amount: 3 }], '1d20+3'],
    ['an empty label', [{ ...wis, label: ' ', amount: 3 }], '1d20+3'],
    ['a key that would be read as a pattern', [{ ...wis, key: '(', amount: 3 }], '1d20+3'],
    ['an item symbol that is none', [{ label: 'Ring', kind: 'item', key: 'zzz', amount: 3 }], '1d20+3'],
    ['a skill that is none', [{ label: 'Luck', kind: 'skill', key: 'constructor', amount: 3 }], '1d20+3'],
    ['a source that is none', [{ label: 'Rage', kind: 'feature', key: 'toString', amount: 3 }], '1d20+3'],
    ['a key on a kind that has none', [{ ...proficiency, key: 'x', amount: 3 }], '1d20+3'],
    ['a key without a kind', [{ label: 'Ring', key: 'ring', amount: 3 }], '1d20+3'],
    ['too many', Array.from({ length: MAX_ROLL_TERMS + 1 }, () => ({ label: 'Ring', amount: 0 })), '1d20'],
    ['an expression that cannot be read', [wis], '1d20+@foo'],
  ])('drops all of %s', (_what, terms, expression) => {
    expect(soundRollTerms(terms, expression)).toBeNull();
  });
});

it('makes a label of any name, never one so long that it drops the list', () => {
  expect(termLabel('Divine Smite (2nd level)')).toBe('Divine Smite');
  expect(termLabel('(x)')).toBe('(x)');
  expect(termLabel('Oath '.repeat(20))).toHaveLength(59);
});
