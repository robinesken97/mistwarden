// Added for Mistwarden on 2026-12-13.
/** A sheet's fading penalty (Raise Dead) survives a save: the negative bonuses and the `fades` mark are kept, not stripped. */
import { describe, it, expect } from '@jest/globals';
import { GameSystem } from '../../../game-systems';
import { getBlankCharacterTemplate, validateCharacterData } from '../index';
import { revivalPenaltyModifiers } from '../../../utils/rules/effects/revival';

describe('5E active effect that fades', () => {
  it('keeps modifiers with negative amounts and the fades mark, and refuses fades: false', () => {
    const blank = getBlankCharacterTemplate(GameSystem.FIFTH_EDITION) as Record<string, unknown>;
    const effect = { id: 'e1', name: 'Returned from death', until: 'manual', fades: true, modifiers: revivalPenaltyModifiers(4) };
    const ok = validateCharacterData(GameSystem.FIFTH_EDITION, { ...blank, activeEffects: [effect] });
    expect(ok.success).toBe(true);
    expect(((ok as { data: { activeEffects: unknown[] } }).data.activeEffects[0])).toMatchObject({ fades: true, modifiers: [{ amount: -4 }, { amount: -4 }, { amount: -4 }] });
    expect(validateCharacterData(GameSystem.FIFTH_EDITION, { ...blank, activeEffects: [{ ...effect, fades: false }] }).success).toBe(false);
  });
});
