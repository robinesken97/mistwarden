// Added for Mistwarden on 2026-12-20.
/** The line under a token's name in the phone's sheet: its player, and the hit points this viewer sees. */
import { describe, it, expect } from 'vitest';
import { tokenSheetLine } from '../tokenSheetHeader';

describe('tokenSheetLine', () => {
  it('shows a character\'s form\'s hit points while it is in one (Wild Shape, Polymorph), its own otherwise', () => {
    expect(tokenSheetLine({ controlledBy: null }, undefined, [], { current: 30, max: 40, temp: 3, form: { current: 7, max: 11 } })).toEqual(['7 / 11 HP +3']);
    expect(tokenSheetLine({ controlledBy: null }, undefined, [], { current: 30, max: 40, temp: 0 })).toEqual(['30 / 40 HP']);
  });

  it('gives whose it is and the hit points as two parts, not one dotted string', () => {
    expect(tokenSheetLine({ controlledBy: 'u1' }, 'u1', [{ userId: 'u1', role: 'PLAYER' as never }], { current: 7, max: 7, temp: 0 })).toEqual(['Yours', '7 / 7 HP']);
  });
});
