// Added for Mistwarden on 2026-12-14.
/** The table's spell effects on a character reach its worked-out attacks as riders, each with its effect row's id. */
import { describe, expect, it } from 'vitest';
import { attackDamageRoll, sheetDerivedAttacks } from '../sheetAttacks';
import { srdSpellEffect } from '../rules/effects/srdSpells';
import type { EffectView } from '@/types/effects';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';

const sheet = { level: 5, proficiencyBonus: 3, stats: { dexterity: { score: 18 } }, inventory: [{ name: 'Longbow', equipped: true }] } as unknown as FifthEditionCharacterData;
const row = (id: string, name: string, extra: Partial<EffectView> = {}): EffectView => ({
  id, remainingRounds: 600, pending: false, concentration: true, canEnd: true, canAccept: false, targetCharacterId: 'char-1',
  effect: { ...srdSpellEffect(name)!, markTargetId: 'tok-wight' }, ...extra,
});

describe('sheetDerivedAttacks with the table\'s effects', () => {
  it('lists each rider with its row id, on against the marked target', () => {
    const [bow] = sheetDerivedAttacks(sheet, [], { applied: [row('fx-1', "Hunter's Mark")], target: { tokenId: 'tok-wight' } });
    expect(bow.riders).toEqual([expect.objectContaining({ name: "Hunter's Mark", effectId: 'fx-1', on: true })]);
  });

  it('leaves out a pending proposal, and without effects lists no rider', () => {
    expect(sheetDerivedAttacks(sheet, [], { applied: [row('fx-1', "Hunter's Mark", { pending: true })] })[0].riders).toEqual([]);
    expect(sheetDerivedAttacks(sheet)[0].riders).toEqual([]);
  });
});

describe('attackDamageRoll with dice the player added', () => {
  const dagger = { name: 'Dagger', damageRoll: '1d4+4', damageType: 'piercing', riders: [] };
  const added = [{ label: 'Sneak Attack', expression: '3d6', type: null }, { label: 'Rage', expression: '2', type: null }];

  it('doubles their dice on a critical hit, a flat bonus never', () => {
    const rolled = attackDamageRoll(dagger, { added, critical: true });
    expect(rolled.expression).toBe('2d4+4+6d6+2');
    expect(rolled.damageParts.map((p) => p.expression)).toEqual(['2d4+4', '6d6', '2']);
  });

  it('keeps Brutal Critical\'s extra die on the weapon, neither doubled again nor given to the added dice', () => {
    expect(attackDamageRoll(dagger, { added, critical: true, critDice: 1 }).expression).toBe('3d4+4+6d6+2');
  });

  it('leaves them as they are on a normal hit', () => {
    expect(attackDamageRoll(dagger, { added }).expression).toBe('1d4+4+3d6+2');
  });
});
