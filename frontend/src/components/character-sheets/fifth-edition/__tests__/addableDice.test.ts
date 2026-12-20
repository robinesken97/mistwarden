// Added for Mistwarden on 2026-12-20 (draft round 6).
/** The dice that can come on top of a weapon's damage, once per weapon: Sneak Attack only on a finesse or ranged weapon, a rider that is off after it. */
import { describe, expect, it } from 'vitest';
import { addableDice } from '../components/attackParts';
import { sheetDerivedAttacks } from '@/utils/sheetAttacks';
import { srdFeatureBlocks } from '@/utils/rules/fifthEdition';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';

const sheet = (weapon: string) => ({
  level: 11, proficiencyBonus: 4, class: 'Rogue', classes: [{ name: 'Rogue', level: 11 }],
  stats: { strength: { score: 10 }, dexterity: { score: 16 } }, inventory: [{ name: weapon, equipped: true }],
  featuresAndTraits: [{ name: 'Sneak Attack', description: '', ...srdFeatureBlocks('Sneak Attack') }],
} as unknown as FifthEditionCharacterData);
const hunters = { name: "Hunter's Mark", effectName: "Hunter's Mark", on: false, type: null, damage: { expression: '+1d6', dice: 1, sides: 6, bonus: 0, label: "Hunter's Mark" } };
const of = (weapon: string) => { const s = sheet(weapon); return addableDice({ ...sheetDerivedAttacks(s).find((a) => a.name === weapon)!, riders: [hunters] }, s); };

describe('addableDice', () => {
  it('a finesse or ranged weapon lists Sneak Attack, then the rider that is off, dice without a sign', () => {
    for (const weapon of ['Shortsword', 'Rapier', 'Shortbow']) expect(of(weapon)).toEqual([{ label: 'Sneak Attack', dice: '6d6' }, { label: "Hunter's Mark", dice: '1d6' }]);
  });

  it('a longsword or a quarterstaff lists only the rider', () => {
    for (const weapon of ['Longsword', 'Quarterstaff']) expect(of(weapon)).toEqual([{ label: "Hunter's Mark", dice: '1d6' }]);
  });

  it('a rider that is on stays in the number\'s own line, not here', () => {
    const s = sheet('Shortsword');
    expect(addableDice({ ...sheetDerivedAttacks(s)[0], riders: [{ ...hunters, on: true }] }, s).map((d) => d.label)).toEqual(['Sneak Attack']);
  });
});
