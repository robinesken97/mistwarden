// Added for Mistwarden on 2026-12-14.
/**
 * The Attack and damage rule on the sheet's attacks (utils/rules/attackAutomation.ts): auto rolls the damage once after a hit,
 * with the riders and options that are on; suggest, and a hit the sheet cannot tell, offer it with the tile's line; manual
 * only shows. A kill (the server's `creature.reducedToZero`) says the `after: 'critOrKill'` note as a critical hit does.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { AttacksList } from '../components/AttacksList';
import { useGameStore } from '@/stores/gameStore';
import { sheetAttackModifiers, sheetDerivedAttacks } from '@/utils/sheetAttacks';
import { afterAttack, attackDamageMode, attackOutcome } from '@/utils/rules/attackAutomation';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';

const socket = { emitEffectEnd: vi.fn(), emitEffectApply: vi.fn() };
vi.mock('@/contexts/WebSocketContext', () => ({ useOptionalWebSocket: () => ({ socket }) }));

const heavySwing = {
  name: 'Heavy Swing',
  effects: [{ name: 'Heavy Swing', source: { kind: 'feature', name: 'Heavy Swing' }, modifiers: [
    { kind: 'attackNote', on: 'melee', text: 'Bonus action: one melee weapon attack', after: 'critOrKill' },
  ] }],
};
// Every sheet lists an Unarmed Strike (deriveAttacks); a stored one keeps these tests to the weapons.
const fighter = {
  attacks: [{ name: 'Unarmed Strike', attackBonus: 1, damageRoll: '1', damageType: 'bludgeoning' }], level: 5, proficiencyBonus: 3, stats: { strength: { score: 16 }, dexterity: { score: 12 } }, classes: [{ name: 'Fighter', level: 5 }],
  featuresAndTraits: [heavySwing], inventory: [{ name: 'Greatsword', equipped: true }],
} as unknown as FifthEditionCharacterData;
const list = (extra: Partial<React.ComponentProps<typeof AttacksList>> = {}) => (
  <AttacksList attacks={[]} derived={sheetDerivedAttacks(fighter, [])} mods={sheetAttackModifiers(fighter)} onRollAttack={vi.fn()} {...extra} />
);

beforeEach(() => {
  cleanup();
  useGameStore.getState().clearGameState();
});

describe('what follows an attack roll', () => {
  it('reads the rule, suggest where it was never set', () => {
    expect(attackDamageMode({ attackDamage: 'auto' })).toBe('auto');
    expect(attackDamageMode({ attackDamage: 'manual' })).toBe('manual');
    expect(attackDamageMode({})).toBe('suggest');
    expect(attackDamageMode(null)).toBe('suggest');
    expect(attackDamageMode({ attackDamage: 'sometimes' })).toBe('suggest');
  });

  it('hits on a natural 20, misses on a natural 1, else the total against the AC, unknown without one', () => {
    expect(attackOutcome(5, 20, 30)).toBe('hit');
    expect(attackOutcome(25, 1, 10)).toBe('miss');
    expect(attackOutcome(15, null, 15)).toBe('hit');
    expect(attackOutcome(14, null, 15)).toBe('miss');
    expect(attackOutcome(14, null, null)).toBe('unknown');
    // A miss by itself is logged as 0: no damage is offered.
    expect(attackOutcome(0, null, null)).toBe('miss');
  });

  it('auto rolls a known hit and offers an unknown one; suggest offers; manual and a miss do nothing', () => {
    expect(afterAttack('auto', 'hit')).toBe('roll');
    expect(afterAttack('auto', 'unknown')).toBe('offer');
    expect(afterAttack('auto', 'miss')).toBe('none');
    expect(afterAttack('suggest', 'hit')).toBe('offer');
    expect(afterAttack('suggest', 'unknown')).toBe('offer');
    expect(afterAttack('manual', 'hit')).toBe('none');
  });
});

describe('the attack after a hit', () => {
  it('auto: rolls the damage once for each attack roll, and says the app did', () => {
    const onRollDamage = vi.fn();
    const { rerender } = render(list({ onRollDamage, hitFor: { name: 'Greatsword', then: 'roll', at: 1 } }));
    expect(onRollDamage).toHaveBeenCalledTimes(1);
    expect(onRollDamage).toHaveBeenLastCalledWith('2d6+3', 'Greatsword Damage (slashing)', [{ expression: '2d6+3', type: 'slashing' }], true);
    expect(screen.getByText(/A hit: the app rolled the damage/)).toBeTruthy();
    rerender(list({ onRollDamage, hitFor: { name: 'Greatsword', then: 'roll', at: 1 } }));
    expect(onRollDamage).toHaveBeenCalledTimes(1);
    rerender(list({ onRollDamage, hitFor: { name: 'Greatsword', then: 'roll', at: 2 } }));
    expect(onRollDamage).toHaveBeenCalledTimes(2);
  });

  it('auto after a natural 20 rolls the critical damage', () => {
    const onRollDamage = vi.fn();
    render(list({ onRollDamage, critFor: 'Greatsword', hitFor: { name: 'Greatsword', then: 'roll', at: 3 } }));
    expect(onRollDamage.mock.calls[0][0]).toBe('4d6+3');
  });

  it('suggest: offers the damage with the tile and rolls nothing', () => {
    const onRollDamage = vi.fn();
    render(list({ onRollDamage, hitFor: { name: 'Greatsword', then: 'offer', at: 1 } }));
    expect(onRollDamage).not.toHaveBeenCalled();
    expect(screen.getByText(/Roll the damage if it hits/)).toBeTruthy();
    expect(screen.getByText('Automation, Attack and damage')).toBeTruthy();
  });

  it('manual: only shows the damage line', () => {
    const onRollDamage = vi.fn();
    render(list({ onRollDamage }));
    expect(onRollDamage).not.toHaveBeenCalled();
    expect(screen.queryByText(/Roll the damage if it hits/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Damage 2d6+3' })).toBeTruthy();
  });
});

describe('a kill', () => {
  it('says the note waiting for a critical hit or a kill, on the attack that killed', () => {
    render(list({ killFor: 'Greatsword' }));
    expect(screen.getByText('Bonus action: one melee weapon attack (Heavy Swing)')).toBeTruthy();
    expect(screen.queryByText(/after a critical hit or a kill/)).toBeNull();
  });

  it('keeps it in the line before', () => {
    render(list({ killFor: 'Longbow' }));
    expect(screen.getAllByText(/after a critical hit or a kill \(Heavy Swing\)/).length).toBeGreaterThan(0);
  });
});
