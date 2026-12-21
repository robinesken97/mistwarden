// Added for Mistwarden on 2026-12-18 (table rules).
import { describe, expect, it } from 'vitest';
import { takeRest } from '../featureUses';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';

const hurt = () => ({
  hp: { current: 9, maximum: 30, temporary: 0 },
  hitDice: [{ class: 'Fighter', die: 'd10', maximum: 5, remaining: 1 }],
  spellcasting: { slots: { 1: { total: 2, expended: 2 } } },
  exhaustionLevel: 2,
}) as unknown as FifthEditionCharacterData;

describe('a long rest by the table\'s healing rule', () => {
  it('heals all hit points under the SRD rule, with no rule stored, or a rule that is no choice', () => {
    for (const table of [undefined, {}, { longRestHealing: 'full' as const }]) {
      const rested = takeRest(hurt(), 'long', undefined, undefined, undefined, undefined, table);
      expect(rested.sheet.hp?.current).toBe(30);
      expect(rested.changes).toContain('Hit points 9 → 30');
    }
  });

  it('leaves the hit points to Hit Dice under slow natural healing, and brings back all the rest as before', () => {
    const longRestHealing = 'slow' as const;
    const rested = takeRest(hurt(), 'long', undefined, undefined, undefined, undefined, { longRestHealing });
    expect(rested.sheet.hp?.current).toBe(9);
    expect(rested.changes).toContain('Hit points stay as they are: Hit Dice heal');
    expect(rested.changes.join()).not.toMatch(/Hit points 9/);
    // Half the Hit Dice (rounded down, at least one), the slots and a level of exhaustion stay per SRD.
    expect(rested.sheet.hitDice?.[0].remaining).toBe(3);
    expect(rested.sheet.spellcasting?.slots?.[1]?.expended).toBe(0);
    expect(rested.sheet.exhaustionLevel).toBe(1);
  });

  it('says nothing of hit points for a character at full health, and a short rest never heals by the rest', () => {
    const well = { ...hurt(), hp: { current: 30, maximum: 30, temporary: 0 } } as FifthEditionCharacterData;
    expect(takeRest(well, 'long', undefined, undefined, undefined, undefined, { longRestHealing: 'slow' }).changes.join()).not.toMatch(/Hit points/);
    expect(takeRest(hurt(), 'short', undefined, undefined, undefined, undefined, { longRestHealing: 'full' }).sheet.hp?.current).toBe(9);
  });
});

describe('temporary hit points at a rest (SRD 5.1, Temporary Hit Points)', () => {
  const warded = () => ({ ...hurt(), hp: { current: 30, maximum: 30, temporary: 7, temporaryFrom: { effectId: 'x', amount: 7 } } }) as FifthEditionCharacterData;

  it('end with a long rest, whatever the healing rule, and stay over a short one', () => {
    for (const longRestHealing of ['full', 'none'] as const) {
      const rested = takeRest(warded(), 'long', undefined, undefined, undefined, undefined, { longRestHealing });
      expect(rested.sheet.hp).toEqual({ current: 30, maximum: 30, temporary: 0 });
      expect(rested.changes).toContain('Temporary hit points 7 → 0');
    }
    expect(takeRest(warded(), 'short').sheet.hp?.temporary).toBe(7);
  });
});
