// Added for Mistwarden on 2027-01-01.
import { actionRolls } from './npcRolls';
import { damageRolls } from '@/components/campaign/map/creature/model';
import { afterEach, describe, expect, it } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { attackPressed, clearLastDamageCrit, doubleDice, noteRoll, setCritViewer, useCriticalDamage } from './critDamage';

const attack = (face: number) => ({
  userId: 'dm', kind: 'attack', purpose: 'Bite Attack',
  breakdown: { rolls: [{ type: 'dice' as const, sides: 20, results: [face], kept: [face], value: face }], total: face },
});

describe('a critical hit of a stat block attack', () => {
  afterEach(() => clearLastDamageCrit());

  it('doubles the dice and not the flat number', () => {
    expect(doubleDice('2d6+3')).toBe('4d6+3');
    expect(doubleDice('d8+1d6')).toBe('2d8+2d6');
    expect(doubleDice('1')).toBe('1');
  });

  it("rolls that attack's damage with twice the dice, and no other", () => {
    setCritViewer('dm');
    const { result } = renderHook(() => useCriticalDamage('goblin'));
    const bite = { expression: '1d8+2', purpose: 'Bite Damage' };
    const hit = (face: number, more: object = {}) => act(() => { attackPressed('goblin', 'Bite Attack'); noteRoll({ ...attack(face), ...more } as never); });
    expect(result.current(bite)).toBe(bite);
    hit(20);
    expect(result.current(bite).expression).toBe('2d8+2');
    expect(result.current({ expression: '1d6', purpose: 'Bite Damage 2' }).expression).toBe('2d6');
    expect(result.current({ expression: '1d6', purpose: 'Claw Damage' }).expression).toBe('1d6');
    // A player's roll meanwhile changes nothing.
    act(() => noteRoll({ ...attack(3), userId: 'player' } as never));
    act(() => noteRoll({ userId: 'player', kind: 'save', purpose: 'Dexterity Saving Throw' }));
    expect(result.current(bite).expression).toBe('2d8+2');
    // Another creature with an entry of the same name is not the one that hit.
    expect(renderHook(() => useCriticalDamage('other goblin')).result.current(bite)).toBe(bite);
    for (const mode of ['Advantage', 'Disadvantage: Poisoned']) {
      hit(20, { purpose: `Bite Attack (${mode})` });
      expect(result.current(bite).expression).toBe('2d8+2');
    }
    hit(12);
    expect(result.current(bite)).toBe(bite);
  });

  it("leaves a save's damage of the same entry as it is", () => {
    setCritViewer('dm');
    const description = 'Melee Weapon Attack: +4 to hit. Hit: 7 (1d10 + 2) piercing damage plus 3 (1d6) fire damage, and the target must make a DC 11 Constitution saving throw, taking 10 (3d6) poison damage on a failed save.';
    const rolls = damageRolls(description, actionRolls({ name: 'Bite', description }).damage);
    const { result } = renderHook(() => useCriticalDamage('snake'));
    act(() => { attackPressed('snake', 'Bite Attack'); noteRoll(attack(20) as never); });
    expect(rolls.map((roll) => result.current(roll).expression)).toEqual(['2d10+2+2d6', '3d6']);
  });
});
