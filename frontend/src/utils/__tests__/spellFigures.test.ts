// Added for Mistwarden on 2026-12-26.
import { describe, expect, it } from 'vitest';
import type { FifthEditionCharacterData } from '@/types/game-systems';
import { spellFigures } from '../spellFigures';

const cleric = (score: number) => ({
  level: 5, proficiencyBonus: 3, stats: { wisdom: { score, modifier: Math.floor((score - 10) / 2) } }, spellcasting: { class: 'Cleric', ability: 'wisdom' },
} as unknown as FifthEditionCharacterData);
const plus = (label: string, amount: number) => ({ label, amount, kind: 'feature' as const });

describe('spellFigures', () => {
  it('says a modifier of 0 beside what a feature adds', () => {
    expect(spellFigures(cleric(10), null, [plus('Disciple of Life', 3)], []).modifier!.map((t) => [t.label, t.amount])).toEqual([['Wisdom', 0], ['Disciple of Life', 3]]);
  });

  it('leaves out a term that is dice alone, and a damage with nothing added', () => {
    const figures = spellFigures(cleric(16), { attackType: 'ranged', saveAbility: 'dexterity' }, [], [{ type: 'Fire', terms: [plus('Spark', 0)] }, { type: 'Radiant', terms: [plus('Potent', 3)] }]);
    expect(Object.keys(figures.damage!)).toEqual(['radiant']);
    expect(figures.save).toEqual({ ability: 'dexterity', text: 'DC 14' });
    expect(figures.attack!.map((t) => t.amount)).toEqual([3, 3]);
  });
});
