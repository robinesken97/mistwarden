// Added for Mistwarden on 2026-12-14.
/** The table's spell effects on a character reach its worked-out attacks as riders, each with its effect row's id. */
import { describe, expect, it } from 'vitest';
import { sheetDerivedAttacks } from '../sheetAttacks';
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
