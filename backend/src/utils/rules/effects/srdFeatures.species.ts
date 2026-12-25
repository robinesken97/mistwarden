// Added for Mistwarden on 2026-12-12. Duplicated directory: see model.ts.
/**
 * SRD 5.1 species traits as data, merged into SRD_FEATURES by srdFeatures.ts.
 * Keys sorted, SRD names only. The owner is the species, or the subspecies
 * where the trait is its own (Hill Dwarf); `*` where two species share a trait.
 */

import { MAGICAL_SLEEP, type DamageType } from './model';
import type { FeatureMapping } from './srdFeatures';

const advantageOnSaves = (name: string, ...when: Array<'vsMagic' | 'vsPoison' | 'vsFrightened' | 'vsCharmed'>): FeatureMapping => ({
  effects: [{ name, source: { kind: 'feature', name }, modifiers: [{ kind: 'roll', on: { kind: 'save' }, mode: 'adv', when }] }],
});
const resistance = (name: string, ...damage: DamageType[]): FeatureMapping => ({
  effects: [{ name, source: { kind: 'feature', name }, modifiers: [{ kind: 'resist', damage, level: 'resistance' }] }],
});

export const SRD_SPECIES_FEATURES: Record<string, FeatureMapping> = {
  // Dwarven Resilience (Dwarf): advantage on saves against poison, and resistance to poison damage.
  'species:dwarf:dwarven resilience': {
    effects: [{
      name: 'Dwarven Resilience',
      source: { kind: 'feature', name: 'Dwarven Resilience' },
      modifiers: [{ kind: 'roll', on: { kind: 'save' }, mode: 'adv', when: ['vsPoison'] }, { kind: 'resist', damage: ['poison'], level: 'resistance' }],
    }],
  },
  // Dwarven Toughness (Hill Dwarf): +1 hit point maximum per level, added as each level is taken.
  'species:hill dwarf:dwarven toughness': {
    effects: [{ name: 'Dwarven Toughness', source: { kind: 'feature', name: 'Dwarven Toughness' }, modifiers: [{ kind: 'bonus', target: 'hpMaxPerLevel', amount: 1 }] }],
  },
  // Fey Ancestry (Elf, Half-Elf): advantage on saves against being charmed, and magic cannot put it to sleep.
  'species:*:fey ancestry': {
    effects: [{
      name: 'Fey Ancestry',
      source: { kind: 'feature', name: 'Fey Ancestry' },
      modifiers: [{ kind: 'roll', on: { kind: 'save' }, mode: 'adv', when: ['vsCharmed'] }, { kind: 'conditionImmunity', conditions: [MAGICAL_SLEEP] }],
    }],
  },
  // Gnome Cunning (Gnome): advantage on Intelligence, Wisdom and Charisma saves against magic.
  'species:gnome:gnome cunning': {
    effects: [{
      name: 'Gnome Cunning',
      source: { kind: 'feature', name: 'Gnome Cunning' },
      modifiers: (['int', 'wis', 'cha'] as const).map((ability) => ({ kind: 'roll' as const, on: { kind: 'save' as const, ability }, mode: 'adv' as const, when: ['vsMagic' as const] })),
    }],
  },
  // Hellish Resistance (Tiefling): resistance to fire damage.
  'species:tiefling:hellish resistance': resistance('Hellish Resistance', 'fire'),
  // Infernal Legacy (Tiefling): Thaumaturgy at will, Hellish Rebuke as a 2nd-level spell from level 3 and Darkness from level 5, each once until a long rest, Charisma.
  'species:tiefling:infernal legacy': {
    effects: [{
      name: 'Infernal Legacy',
      source: { kind: 'feature', name: 'Infernal Legacy' },
      modifiers: [
        { kind: 'spell', spell: 'Thaumaturgy', noSlot: true, level: 0, ability: 'cha' },
        { kind: 'spell', spell: 'Hellish Rebuke', noSlot: true, level: 2, minLevel: 3, uses: { max: 1, recharge: 'long' }, ability: 'cha' },
        { kind: 'spell', spell: 'Darkness', noSlot: true, level: 2, minLevel: 5, concentration: true, uses: { max: 1, recharge: 'long' }, ability: 'cha' },
      ],
    }],
  },
  // Brave (Halfling): advantage on saves against being frightened.
  'species:halfling:brave': advantageOnSaves('Brave', 'vsFrightened'),
  // Savage Attacks (Half-Orc): one of the weapon's damage dice more on a critical hit with a melee weapon attack (attacks.ts critDiceOf).
  'species:half-orc:savage attacks': {
    effects: [{ name: 'Savage Attacks', source: { kind: 'feature', name: 'Savage Attacks' }, modifiers: [{ kind: 'critDice', count: 1, on: 'melee' }] }],
  },
};
