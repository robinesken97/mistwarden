// Added for Mistwarden on 2026-12-14.
import { describe, it, expect } from 'vitest';
import { sheetModifiers } from '../rules/effects';
import { spellHealing } from '../spellDice';
import { spellHeal } from '../spellHeal';

const stat = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });
const cleric = (features: string[]) => ({
  level: 17, proficiencyBonus: 6, classes: [{ name: 'Cleric', level: 17 }],
  stats: { strength: stat(8), dexterity: stat(14), constitution: stat(14), intelligence: stat(10), wisdom: stat(16), charisma: stat(10) },
  featuresAndTraits: features.map((name) => ({ name })),
});
const mods = (features: string[]) => sheetModifiers(cleric(features));
// A healing spell as the library stores it: 1d8 plus the modifier, 1d8 more per slot level above 1st.
const cure = { healing: '1d8+mod', higherLevel: '1d8', spellLevel: 1 };

describe('spellHealing', () => {
  it('grows the dice by the slot above the spell\'s level', () => {
    expect(spellHealing({ ...cure })).toEqual({ expression: '1d8', addsAbilityMod: true });
    expect(spellHealing({ ...cure, slotLevel: 1 })?.expression).toBe('1d8');
    expect(spellHealing({ ...cure, slotLevel: 3 })?.expression).toBe('3d8');
  });
  it('keeps a flat bonus, and grows a flat amount by a flat step', () => {
    expect(spellHealing({ healing: '4d8+15', higherLevel: null, spellLevel: 7, slotLevel: 9 })).toEqual({ expression: '4d8+15', addsAbilityMod: false });
    expect(spellHealing({ healing: '70', higherLevel: '10', spellLevel: 6, slotLevel: 8 })).toEqual({ expression: '90', addsAbilityMod: false });
    expect(spellHealing({ healing: '3d8+mod', higherLevel: '1d8/2', spellLevel: 5, slotLevel: 9 })?.expression).toBe('5d8');
  });
  it('is null for a spell with no healing or text that is not a roll', () => {
    expect(spellHealing({ healing: null, higherLevel: null, spellLevel: 1 })).toBeNull();
    expect(spellHealing({ healing: 'a lot', higherLevel: null, spellLevel: 1 })).toBeNull();
  });
});

describe('spellHeal', () => {
  it('adds the ability modifier and Disciple of Life: 2d8+3+4 at 2nd level', () => {
    const heal = spellHeal({ ...cure, slotLevel: 2, abilityMod: 3, mods: mods(['Disciple of Life']) });
    expect(heal).toMatchObject({ expression: '2d8+3+4', abilityMod: 3, terms: [{ label: 'Disciple of Life', amount: 4 }], selfTerms: [] });
    expect(heal?.maximizedBy).toBeUndefined();
  });
  it('Supreme Healing puts the dice at their highest and names it: 16+3+4', () => {
    expect(spellHeal({ ...cure, slotLevel: 2, abilityMod: 3, mods: mods(['Disciple of Life', 'Supreme Healing']) })).toMatchObject({ expression: '16+3+4', maximizedBy: 'Supreme Healing' });
  });
  it('a DM\'s own feature adds a formula of the sheet, and counts the dice at their highest only on a creature shown as down', () => {
    const own = [
      { kind: 'spellMod' as const, mod: { do: 'heal' as const, flat: 0, amount: { proficiency: true as const }, to: 'target' as const } },
      { kind: 'spellMod' as const, mod: { do: 'maximize' as const, on: 'healing' as const, atZeroHp: true as const } },
    ].map((modifier) => ({ source: { kind: 'feature' as const, name: 'Test Mercy' }, effectName: 'Test Mercy', modifier }));
    const cast = (targetDown?: boolean) => spellHeal({ ...cure, slotLevel: 2, abilityMod: 3, mods: own, data: cleric([]), targetDown });
    expect(cast()).toMatchObject({ expression: '2d8+3+6', terms: [{ label: 'Test Mercy', amount: 6 }] });
    expect(cast()).not.toHaveProperty('maximizedBy');
    expect(cast(true)).toMatchObject({ expression: '16+3+6', maximizedBy: 'Test Mercy' });
  });
  it('without a feature it is the dice and the modifier; a negative modifier subtracts', () => {
    expect(spellHeal({ ...cure, slotLevel: 1, abilityMod: 3, mods: [] })?.expression).toBe('1d8+3');
    expect(spellHeal({ ...cure, abilityMod: -1, mods: [] })?.expression).toBe('1d8-1');
    expect(spellHeal({ ...cure, abilityMod: 0, mods: [] })?.expression).toBe('1d8');
  });
  it('a spell that adds no modifier leaves it out, and a flat heal is not maximised', () => {
    expect(spellHeal({ healing: '4d8+15', higherLevel: null, spellLevel: 7, abilityMod: 5, mods: [] })).toMatchObject({ expression: '4d8+15', abilityMod: 0 });
    expect(spellHeal({ healing: '70', higherLevel: null, spellLevel: 6, abilityMod: 5, mods: mods(['Supreme Healing']) })).toMatchObject({ expression: '70' });
    expect(spellHeal({ healing: '70', higherLevel: null, spellLevel: 6, abilityMod: 5, mods: mods(['Supreme Healing']) })?.maximizedBy).toBeUndefined();
  });
  it('Blessed Healer is reported for the caster, apart from the roll', () => {
    const heal = spellHeal({ ...cure, slotLevel: 3, abilityMod: 3, mods: mods(['Disciple of Life', 'Blessed Healer']) });
    expect(heal?.selfTerms).toEqual([{ label: 'Blessed Healer', amount: 5, kind: 'feature', key: 'class:cleric' }]);
    expect(heal?.expression).toBe('3d8+3+5');
  });
  it('a cantrip gets no modifiers', () => {
    expect(spellHeal({ healing: '1d4', higherLevel: null, spellLevel: 0, abilityMod: 3, mods: mods(['Disciple of Life', 'Blessed Healer', 'Supreme Healing']) }))
      .toMatchObject({ expression: '4', terms: [], selfTerms: [] });
  });
  it('is null for a spell that heals nothing', () => {
    expect(spellHeal({ healing: null, higherLevel: null, spellLevel: 1, abilityMod: 3, mods: [] })).toBeNull();
  });
});
