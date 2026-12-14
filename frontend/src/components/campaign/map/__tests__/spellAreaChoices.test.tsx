// Added for Mistwarden on 2026-12-14.
/**
 * What the Spell area card adds to `area:add` (p04): the clock, the token it
 * follows, what it does to the tokens inside, the dice, type, save and DC,
 * and a DM's wall flags on a line; Damage with no dice places nothing.
 */
import { describe, it, expect } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { spellAoE } from '@/utils/spells';
import { useAreaChoices } from '../SpellAreaCard';

const spiritGuardians = spellAoE({
  id: 'sg', name: 'Spirit Guardians', level: 3, school: 'Conjuration', area: { shape: 'sphere', sizeFt: 15 }, element: 'radiant',
  duration: 'Concentration, up to 10 minutes', damage: '3d8 radiant', saveAbility: 'wisdom',
})!;

describe('the Spell area card\'s choices for a placed area', () => {
  it('places nothing for Damage without dice, and says why', () => {
    const { result } = renderHook(() => useAreaChoices());
    act(() => result.current.setEffect('damage'));
    expect(result.current.zone('sphere', true)).toBe('Type the damage dice first, as 3d8');
    act(() => result.current.setDice('2d10+2'));
    expect(result.current.zone('sphere', true)).toMatchObject({ effect: 'damage', damage: '2d10+2', damageType: 'fire' });
  });

  it('keeps a spell\'s clock, dice and save, the token it follows and a typed DC', () => {
    const { result } = renderHook(() => useAreaChoices());
    act(() => result.current.applySpell(spiritGuardians));
    act(() => result.current.setFollowTokenId('ilse'));
    expect(result.current.unit).toBe('minutes');
    expect(result.current.count).toBe(10);
    expect(result.current.zone('sphere', false)).toEqual({
      followTokenId: 'ilse', remainingRounds: 100, effect: 'damage', damage: '3d8', damageType: 'radiant', saveAbility: 'wis', saveDc: null,
    });
    act(() => result.current.setSaveDc(15));
    expect(result.current.zone('sphere', false)).toMatchObject({ saveDc: 15 });
    // Nothing: no dice, save or DC go with it, whatever was typed.
    act(() => result.current.setEffect('none'));
    expect(result.current.zone('sphere', false)).toMatchObject({ effect: 'none', damage: null, damageType: null, saveAbility: null, saveDc: null });
  });

  it('sends the wall flags for a DM\'s line only', () => {
    const { result } = renderHook(() => useAreaChoices());
    act(() => result.current.setBlocksSight(true));
    expect(result.current.zone('line', true)).toMatchObject({ blocksSight: true, blocksMovement: false });
    expect(result.current.zone('line', false)).not.toHaveProperty('blocksSight');
    expect(result.current.zone('sphere', true)).not.toHaveProperty('blocksSight');
  });
});
