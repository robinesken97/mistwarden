// Added for Mistwarden on 2026-12-20.
/** SRD 5.1, Sneak Attack: only a finesse or a ranged weapon. One check for the roll menu's "Applies" and for the extras line. */
import { describe, expect, it } from 'vitest';
import { sheetDerivedAttacks } from '../sheetAttacks';
import { canSneakAttack } from '../rules/effects';
import { appliesOnTarget, targetContext, type ContextToken } from '../rules/targetContext';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';

const attackWith = (weapon: string | null, name: string) => {
  const sheet = { level: 5, proficiencyBonus: 3, stats: { strength: { score: 10 }, dexterity: { score: 16 } }, inventory: weapon ? [{ name: weapon, equipped: true }] : [] } as unknown as FifthEditionCharacterData;
  return sheetDerivedAttacks(sheet).find((a) => a.name === name)!;
};

describe('canSneakAttack', () => {
  it.each([
    ['Longsword', false], ['Quarterstaff', false], ['Rapier', true], ['Shortbow', true], ['Dagger', true], ['Handaxe', false],
  ])('%s: %s', (weapon, expected) => {
    expect(canSneakAttack(attackWith(weapon, weapon))).toBe(expected);
  });

  it('an unarmed strike never', () => {
    expect(canSneakAttack(attackWith(null, 'Unarmed Strike'))).toBe(false);
  });

  it('reads a library row\'s capitalised property', () => {
    expect(canSneakAttack({ range: 5, properties: ['Finesse', 'Light'] })).toBe(true);
  });
});

describe('Sneak Attack on the target (appliesOnTarget)', () => {
  const tok = (id: string, x: number, extra: Partial<ContextToken> = {}): ContextToken => ({ id, position: { x, y: 0 }, size: { width: 1, height: 1 }, conditions: [], visible: true, layer: 'token' as ContextToken['layer'], ...extra });
  const ctx = targetContext(tok('rogue', 0), tok('gob', 2, { conditions: ['restrained'] }), { feetPerSquare: 5, diagonalRule: 'flat', tokens: [] });
  const rogue = { classes: [{ name: 'Rogue', level: 5 }] };

  it('a weapon that is neither finesse nor ranged does not apply, even with advantage', () => {
    expect(appliesOnTarget(rogue, ctx, 'advantage', false)).toEqual([{ feature: 'Sneak Attack', applies: false, reason: 'Needs a finesse or a ranged weapon' }]);
  });

  it('a finesse or ranged weapon, or one not known, follows the target alone', () => {
    expect(appliesOnTarget(rogue, ctx, 'advantage', true)[0]).toMatchObject({ applies: true });
    expect(appliesOnTarget(rogue, ctx, 'advantage')[0]).toMatchObject({ applies: true });
  });
});
