// Added for Mistwarden on 2027-01-02.
import { describe, expect, it } from 'vitest';
import { ABILITIES, POINT_BUY_BUDGET, STANDARD_ARRAY, pointBuySpent } from '@/utils/characterBuilder';
import { CLASS_ABILITIES, abilityUses, mainAbility, pointBuyStop, suggestScores } from '@/utils/abilitySuggestions';

const scores = (...v: number[]) => Object.fromEntries(ABILITIES.map((a, i) => [a, v[i]])) as Record<(typeof ABILITIES)[number], number>;
const LOW = scores(8, 8, 8, 8, 8, 8);

describe('suggested ability scores', () => {
  it('spend exactly the budget for each of the twelve classes, the main ability highest', () => {
    expect(Object.keys(CLASS_ABILITIES)).toHaveLength(12);
    for (const name of Object.keys(CLASS_ABILITIES)) {
      const next = suggestScores(name, 'pointBuy', LOW, [])!;
      expect(pointBuySpent(next), name).toBe(POINT_BUY_BUDGET);
      expect(next[mainAbility(name)!.ability], name).toBe(15);
      expect(new Set(CLASS_ABILITIES[name].order).size, name).toBe(6);
    }
  });

  it('never lower what somebody bought, and stop at the budget', () => {
    const next = suggestScores('Cleric', 'pointBuy', scores(15, 8, 8, 14, 8, 8), [])!;
    expect(next).toMatchObject({ strength: 15, intelligence: 14, wisdom: 15 });
    expect(pointBuySpent(next)).toBeLessThanOrEqual(POINT_BUY_BUDGET);
    expect(suggestScores('Cleric', 'pointBuy', scores(15, 15, 15, 8, 8, 8), [])).toBeNull();
  });

  it('place the array and rolls only while nobody has placed them', () => {
    expect(suggestScores('Cleric', 'standard', scores(15, 14, 13, 12, 10, 8), STANDARD_ARRAY)).toEqual(scores(12, 13, 14, 8, 15, 10));
    expect(suggestScores('Wizard', 'roll', scores(17, 14, 14, 11, 9, 7), [17, 14, 14, 11, 9, 7])).toMatchObject({ intelligence: 17, strength: 7 });
    expect(suggestScores('Cleric', 'standard', scores(14, 15, 13, 12, 10, 8), STANDARD_ARRAY)).toBeNull();
    expect(suggestScores('Cleric', 'manual', LOW, [])).toBeNull();
    expect(suggestScores('Tinker', 'pointBuy', LOW, [])).toBeNull();
  });
});

it('the six lines begin with the main ability of the class', () => {
  expect(abilityUses('Cleric')[0]).toEqual(['wisdom', 'Your spells, noticing things.']);
  expect(abilityUses(undefined).map(([a]) => a)).toEqual([...ABILITIES]);
  expect(mainAbility('Cleric')?.why).toBe('Wisdom matters most: it makes a Cleric’s spells stronger.');
});

it('a point-buy step that cannot be taken says why', () => {
  const base = scores(14, 15, 13, 10, 8, 9);
  expect(pointBuySpent(base)).toBe(24);
  expect(pointBuyStop(scores(14, 15, 14, 10, 8, 9), 'strength', 1, 'race')).toBe('15 costs 2 more points, you have 1.');
  expect(pointBuyStop(base, 'dexterity', 1, 'race')).toBe('15 is the most before your race bonus.');
  expect(pointBuyStop(base, 'wisdom', -1, 'race')).toBe('8 is the lowest score you can have here.');
  expect(pointBuyStop(base, 'wisdom', 1, 'race')).toBe('');
});
