// Added for Mistwarden on 2027-01-01.
import { describe, expect, it } from 'vitest';
import { attackSituation, fromBehind, type ContextToken } from './rules/targetContext';
import { OPTIONAL_RULE_DEFAULTS } from './rules/optionalRules';
import { TABLE_RULE_DEFAULTS } from './rules/tableRules';

const token = (id: string, x: number, y: number, more: Partial<ContextToken> = {}): ContextToken => ({ id, position: { x, y }, size: { width: 1, height: 1 }, conditions: [], ...more });
const target = token('t', 5, 5, { rotation: 0 });

describe('an attack from behind', () => {
  it('is from the quarter circle at the back of the way the token faces', () => {
    // Facing up: the three squares below.
    for (const [x, y] of [[4, 4], [5, 4], [6, 4]]) expect(fromBehind(token('a', x!, y!), target)).toBe(true);
    for (const [x, y] of [[4, 5], [6, 5], [5, 6], [4, 6], [5, 5]]) expect(fromBehind(token('a', x!, y!), target)).toBe(false);
    // Turned to face right, its back is to the left.
    expect(fromBehind(token('a', 4, 5), { ...target, rotation: 90 })).toBe(true);
    expect(fromBehind(token('a', 6, 5), { ...target, rotation: 90 })).toBe(false);
  });

  const situation = (rearAdvantage: boolean, seen: Partial<ContextToken> = {}) => attackSituation(token('a', 5, 4), { ...target, ...seen },
    { feetPerSquare: 5, tokens: [] }, { reach: 5 }, OPTIONAL_RULE_DEFAULTS, { areas: [], weapon: null, rules: { ...TABLE_RULE_DEFAULTS, rearAdvantage } }).reasons;

  it('has advantage only where the campaign plays it, and never on an obscured target', () => {
    expect(situation(true)).toEqual([{ label: 'From behind', effect: 'adv' }]);
    expect(situation(false)).toEqual([]);
    expect(situation(true, { obscured: true })).toEqual([]);
  });
});
