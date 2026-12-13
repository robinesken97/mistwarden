// Added for Mistwarden on 2026-12-12. Duplicated directory: see model.ts.
/**
 * SRD 5.1 species traits as data, merged into SRD_FEATURES by srdFeatures.ts.
 * Keys sorted, SRD names only. The owner is the species, or the subspecies
 * where the trait is its own (Hill Dwarf); `*` where two species share a trait.
 */

import type { FeatureMapping } from './srdFeatures';

const advantageOnSaves = (name: string, ...when: Array<'vsMagic' | 'vsPoison' | 'vsFrightened' | 'vsCharmed'>): FeatureMapping => ({
  effects: [{ name, source: { kind: 'feature', name }, modifiers: [{ kind: 'roll', on: { kind: 'save' }, mode: 'adv', when }] }],
});

export const SRD_SPECIES_FEATURES: Record<string, FeatureMapping> = {
  // Dwarven Resilience (Dwarf): advantage on saves against poison (the resistance is a defence, not here).
  'species:dwarf:dwarven resilience': advantageOnSaves('Dwarven Resilience', 'vsPoison'),
  // Dwarven Toughness (Hill Dwarf): +1 hit point maximum per level, added as each level is taken.
  'species:hill dwarf:dwarven toughness': {
    effects: [{ name: 'Dwarven Toughness', source: { kind: 'feature', name: 'Dwarven Toughness' }, modifiers: [{ kind: 'bonus', target: 'hpMaxPerLevel', amount: 1 }] }],
  },
  // Fey Ancestry (Elf, Half-Elf): advantage on saves against being charmed.
  'species:*:fey ancestry': advantageOnSaves('Fey Ancestry', 'vsCharmed'),
  // Gnome Cunning (Gnome): advantage on Intelligence, Wisdom and Charisma saves against magic.
  'species:gnome:gnome cunning': {
    effects: [{
      name: 'Gnome Cunning',
      source: { kind: 'feature', name: 'Gnome Cunning' },
      modifiers: (['int', 'wis', 'cha'] as const).map((ability) => ({ kind: 'roll' as const, on: { kind: 'save' as const, ability }, mode: 'adv' as const, when: ['vsMagic' as const] })),
    }],
  },
  // Brave (Halfling): advantage on saves against being frightened.
  'species:halfling:brave': advantageOnSaves('Brave', 'vsFrightened'),
};
