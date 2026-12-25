/** A skill check made with another ability (SRD 5.1, "Variant: Skills with Different Abilities"). */

import { describe, it, expect } from 'vitest';
import { fifthEditionSkillBreakdown } from '../rules/fifthEdition';
import { collectModifiers } from '../rules/effects/evaluate';

const sheet = (intimidation: object = { proficient: true }) => ({
  level: 5, proficiencyBonus: 3,
  stats: { charisma: { score: 10 }, strength: { score: 18 } },
  skills: { intimidation },
});
const total = (data: unknown) => [fifthEditionSkillBreakdown(data, 'intimidation').total, fifthEditionSkillBreakdown(data, 'intimidation', undefined, 'str').total];

describe('a skill with another ability', () => {
  it('Strength (Intimidation): +7 in place of +3', () => {
    expect(total(sheet())).toEqual([3, 7]);
    expect(fifthEditionSkillBreakdown(sheet(), 'intimidation', undefined, 'str').terms).toEqual([
      { label: 'Strength', amount: 4, kind: 'ability', key: 'strength' }, { label: 'Proficiency', amount: 3, kind: 'proficiency' },
    ]);
  });

  it('keeps expertise and the other bonus, one a stored total implies too', () => {
    expect(total(sheet({ proficient: true, expertise: true, otherBonus: 2 }))).toEqual([8, 12]);
    // Stored as +5 where the maths gives +3: 2 more, whatever the ability.
    expect(total(sheet({ proficient: true, bonus: 5 }))).toEqual([5, 9]);
    expect(total(sheet({}))).toEqual([0, 4]);
  });

  it('counts the effects on the used ability\'s checks and on the skill, not those on its own ability\'s', () => {
    const bonus = (target: string, amount: number) => ({ name: target, source: { kind: 'manual', name: target }, modifiers: [{ kind: 'bonus', target, amount }] });
    const mods = collectModifiers({ sheet: sheet(), applied: [bonus('check.cha', 1), bonus('check.str', 2), bonus('skill.intimidation', 10), bonus('check.all', 20)] as never });
    expect(fifthEditionSkillBreakdown(sheet(), 'intimidation', mods).total).toBe(3 + 1 + 10 + 20);
    expect(fifthEditionSkillBreakdown(sheet(), 'intimidation', mods, 'str').total).toBe(7 + 2 + 10 + 20);
  });

  it('named with its own ability it is the same check', () => {
    expect(fifthEditionSkillBreakdown(sheet(), 'intimidation', undefined, 'cha')).toEqual(fifthEditionSkillBreakdown(sheet(), 'intimidation'));
  });
});
