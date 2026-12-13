// Added for Mistwarden on 2026-12-12. Duplicated directory: see model.ts.
/**
 * SRD 5.1 subclass features as data, merged into SRD_FEATURES by srdFeatures.ts.
 * Keys sorted, SRD names only. A subclass feature applies where the sheet lists
 * it by name (a subclass is not a class the sheet always names).
 */

import type { FeatureMapping } from './srdFeatures';

export const SRD_SUBCLASS_FEATURES: Record<string, FeatureMapping> = {
  // Remarkable Athlete (Champion, 7th level): half the proficiency bonus, rounded up, on Strength, Dexterity and Constitution checks without it.
  'subclass:champion:remarkable athlete': {
    effects: [{
      name: 'Remarkable Athlete',
      source: { kind: 'feature', name: 'Remarkable Athlete' },
      modifiers: [{ kind: 'proficiency', what: 'skill', key: 'str', level: 'halfUp' }, { kind: 'proficiency', what: 'skill', key: 'dex', level: 'halfUp' }, { kind: 'proficiency', what: 'skill', key: 'con', level: 'halfUp' }],
    }],
  },
  // Draconic Resilience (Draconic Bloodline, Sorcerer): +1 hit point maximum per sorcerer level (added as each level is taken), and 13 + Dexterity as the Armor Class "when you aren't wearing armor" (a shield adds as it does to any base).
  'subclass:draconic bloodline:draconic resilience': {
    effects: [{
      name: 'Draconic Resilience',
      source: { kind: 'feature', name: 'Draconic Resilience' },
      modifiers: [
        { kind: 'bonus', target: 'hpMaxPerLevel', amount: { class: 'sorcerer', steps: [{ level: 1, value: 1 }] } },
        { kind: 'set', target: 'ac', value: 13, plusAbility: 'dex', ifHigher: true, when: ['noBodyArmor'] },
      ],
    }],
  },
  // Nature's Ward (Circle of the Land, 10th level): "immune to poison and disease", so poison damage too.
  "subclass:circle of the land:nature's ward": {
    effects: [{ name: "Nature's Ward", source: { kind: 'feature', name: "Nature's Ward" }, modifiers: [{ kind: 'resist', damage: ['poison'], level: 'immunity' }] }],
  },
  // Supreme Sneak (Thief, 9th level): advantage on a Stealth check if you move no more than half your speed.
  'subclass:thief:supreme sneak': {
    effects: [{ name: 'Supreme Sneak', source: { kind: 'feature', name: 'Supreme Sneak' }, modifiers: [{ kind: 'roll', on: { kind: 'check', ability: 'dex', skill: 'stealth' }, mode: 'adv', when: ['movedHalfSpeed'] }] }],
  },
};
