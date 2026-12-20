import { describe, it, expect } from 'vitest';
import {
  fifthEditionSkillBreakdown,
  fifthEditionSkillBonus,
  fifthEditionSaveBreakdown,
  fifthEditionSpellSaveDCBreakdown,
  fifthEditionSpellAttackBreakdown,
  passiveBreakdown,
  passiveScore,
  breakdown,
} from '../rules/fifthEdition';
import { fifthEditionInitiativeBreakdown, fifthEditionInitiativeModifier } from '../rules/initiative';
import { breakdownText } from '../breakdownText';

const sheet = (extra: Record<string, unknown> = {}) => ({
  level: 5,
  proficiencyBonus: 3,
  stats: { dexterity: { score: 14, modifier: 2 }, wisdom: { score: 12, modifier: 1 }, intelligence: { score: 18, modifier: 4 } },
  skills: { stealth: { proficient: true, expertise: true }, perception: { proficient: true, expertise: false, otherBonus: 1 } },
  savingThrows: { dexterity: { proficient: true } },
  spellcasting: { ability: 'Intelligence', spellSaveDCOtherBonus: 1 },
  ...extra,
});

describe('breakdowns', () => {
  it('names each term of a skill and sums to the total', () => {
    const b = fifthEditionSkillBreakdown(sheet(), 'stealth');
    expect(b).toEqual({ total: 8, terms: [{ label: 'Dexterity', amount: 2, kind: 'ability', key: 'dexterity' }, { label: 'Expertise', amount: 6, kind: 'expertise' }] });
    expect(breakdownText(b)).toBe('Dexterity +2 + Expertise +6 = +8');
  });

  it('shows an other bonus, and hides an other bonus of 0', () => {
    expect(fifthEditionSkillBreakdown(sheet(), 'perception').terms).toEqual([
      { label: 'Wisdom', amount: 1, kind: 'ability', key: 'wisdom' }, { label: 'Proficiency', amount: 3, kind: 'proficiency' }, { label: 'Other', amount: 1 },
    ]);
    expect(fifthEditionSaveBreakdown(sheet(), 'dexterity').terms.map((t) => t.label)).toEqual(['Dexterity', 'Proficiency']);
  });

  it('keeps a stored total from an older sheet, as the difference', () => {
    const old = sheet({ skills: { stealth: { proficient: true, expertise: false, bonus: 9 } } });
    const b = fifthEditionSkillBreakdown(old, 'stealth');
    expect(b.total).toBe(9);
    expect(fifthEditionSkillBonus(old, 'stealth')).toBe(9);
    expect(b.terms[b.terms.length - 1]).toEqual({ label: 'Other', amount: 4 });
  });

  it('builds spell save DC, spell attack, passive and initiative', () => {
    const dc = fifthEditionSpellSaveDCBreakdown(sheet());
    expect(dc.total).toBe(16);
    expect(breakdownText(dc, 'score')).toBe('8 + Proficiency +3 + Intelligence +4 + Other +1 = 16');
    expect(fifthEditionSpellAttackBreakdown(sheet()).total).toBe(7);

    const perception = fifthEditionSkillBreakdown(sheet(), 'perception');
    const passive = passiveBreakdown(perception, 2);
    expect(passive.total).toBe(passiveScore(perception.total + 2));

    const init = fifthEditionInitiativeBreakdown(sheet({ initiativeBonus: 5 }));
    expect(init.total).toBe(fifthEditionInitiativeModifier(sheet({ initiativeBonus: 5 })));
    expect(breakdownText(init)).toBe('Dexterity +2 + Other +5 = +7');
  });

  it('treats non-finite amounts as 0 and merges other terms', () => {
    expect(breakdown([{ label: 'A', amount: NaN }, { label: 'Other', amount: 1 }, { label: 'Other', amount: 2 }]))
      .toEqual({ total: 3, terms: [{ label: 'A', amount: 0 }, { label: 'Other', amount: 3 }] });
  });
});

describe('term kinds', () => {
  it('survive breakdown(), where an "Other" term is merged and a zero one dropped', () => {
    const b = breakdown([
      { label: 'Strength', amount: 3, kind: 'ability', key: 'strength' },
      { label: 'Other', amount: 1 }, { label: 'Other', amount: -1 },
      { label: 'Bless', amount: 1, kind: 'effect' },
    ]);
    expect(b.terms).toEqual([{ label: 'Strength', amount: 3, kind: 'ability', key: 'strength' }, { label: 'Bless', amount: 1, kind: 'effect' }]);
  });

  it('are filled where the terms are made, with the sentence unchanged', () => {
    const b = fifthEditionSkillBreakdown(sheet(), 'stealth');
    expect(b.terms).toEqual([{ label: 'Dexterity', amount: 2, kind: 'ability', key: 'dexterity' }, { label: 'Expertise', amount: 6, kind: 'expertise' }]);
    expect(breakdownText(b)).toBe('Dexterity +2 + Expertise +6 = +8');
    expect(fifthEditionSaveBreakdown(sheet(), 'dexterity').terms.map((t) => t.kind)).toEqual(['ability', 'proficiency']);
    expect(fifthEditionSpellAttackBreakdown(sheet()).terms.map((t) => t.kind)).toEqual(['proficiency', 'ability']);
  });
});
