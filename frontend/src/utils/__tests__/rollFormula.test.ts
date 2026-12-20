import { describe, it, expect } from 'vitest';
import { dieForExpression, formatFormula } from '../rollFormula';

describe('dieForExpression', () => {
  it.each([
    ['1d20+7', 20],
    ['2d20kh1+5', 20],
    ['2d20kl1-1', 20],
    ['1d20+1d4+3', 20],
    ['1d4+1d20', 20],
    ['1d8+3', 8],
    ['2d6+1d8', 6],
    ['1d4', 4],
    ['3d10-2', 10],
    ['4d6dl1', 6],
    ['1d12', 12],
  ])('%s shows the d%i', (expression, die) => expect(dieForExpression(expression)).toBe(die));

  it('draws a d100 as the percentile d10 and a size without a picture as the plain cube', () => {
    expect(dieForExpression('1d100')).toBe(10);
    expect(dieForExpression('1d3+1')).toBe(6);
  });

  it('gives no die for a flat number or text that is no formula', () => {
    expect(dieForExpression('5')).toBeNull();
    expect(dieForExpression('+3')).toBeNull();
    expect(dieForExpression('not dice')).toBeNull();
    expect(dieForExpression('')).toBeNull();
  });
});

describe('formatFormula', () => {
  it('sets a space before each sign', () => {
    expect(formatFormula('1d20+7')).toBe('1d20 + 7');
    expect(formatFormula('1d20-1')).toBe('1d20 - 1');
    expect(formatFormula('2d6+1d4+3')).toBe('2d6 + 1d4 + 3');
    expect(formatFormula('1d20 + 7')).toBe('1d20 + 7');
    expect(formatFormula('2d20kh1')).toBe('2d20kh1');
    expect(formatFormula('-1')).toBe('-1');
  });
});
