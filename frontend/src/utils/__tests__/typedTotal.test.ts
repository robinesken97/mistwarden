import { describe, expect, it } from 'vitest';
import { typedTotal } from '../typedTotal';
import { addedWords, totalHint } from '@/components/sheet/askedRoll';

describe('typedTotal', () => {
  it.each([['17', 17], ['-3', -3], ['99', 99], ['', null], ['-', null], ['1x', null], ['100', null], ['-21', null], ['4.5', null]])('%j', (text, total) => expect(typedTotal(text)).toBe(total));
});

describe('what real dice need to know', () => {
  it.each([['1d20+4+3', 'Bonus +7'], ['2d20kh1+5-4+1d4', 'Bonus +1 +1d4'], ['1d20-1', 'Bonus -1'], ['1d20', 'No bonus'], ['1d20+0-1d4', 'Bonus -1d4']])('%s', (expression, words) => expect(addedWords(expression)).toBe(words));
  it('says which of two d20 counts once', () => {
    expect(totalHint('disadvantage')).toContain('the lower');
    expect(totalHint('advantage', { said: true })).toBe('Real dice? Type the total with your bonus.');
    expect(totalHint(undefined, { byHand: true })).toBe('Type your total with your bonus.');
    expect(totalHint(undefined, { byHand: true, noBonus: true })).toBe('Type your whole total.');
    expect(totalHint(undefined, { die: { die: 4, featureName: 'Guidance' } })).toBe('Real dice? Type the total with your bonus. Add the d4 of Guidance.');
    expect(totalHint(undefined, { floor: 10 })).toMatch(/A d20 under 10 counts as 10\.$/);
  });
});
