// Added for Mistwarden on 2026-12-12. Duplicated directory: see model.ts.
/**
 * SRD 5.1 class features as data, merged into SRD_FEATURES by srdFeatures.ts.
 * Keys sorted, one entry per feature, SRD names only. Each name is listed
 * with its SRD section in backend/src/__tests__/helpers/openContentNames.ts.
 */

import type { FeatureMapping } from './srdFeatures';

export const SRD_CLASS_FEATURES: Record<string, FeatureMapping> = {
  // "Channel Divinity" exists for the Cleric and the Paladin, "Great Weapon Fighting" for the Fighter and the Paladin.
  'class:*:channel divinity': { uses: { max: 1, recharge: 'short' } },
  'class:*:great weapon fighting': { reroll: { type: 'reroll', on: ['damage'], atMost: 2, weaponOnly: true } },
  // Two-Weapon Fighting: the ability modifier is added to the damage of the off-hand attack.
  'class:*:two-weapon fighting': {
    effects: [{ name: 'Two-Weapon Fighting', source: { kind: 'feature', name: 'Two-Weapon Fighting' }, modifiers: [{ kind: 'offhandAbility' }] }],
  },
  // Fast Movement: +10 feet from 5th level "while you aren't wearing heavy armor".
  'class:barbarian:fast movement': {
    level: 5,
    effects: [{ name: 'Fast Movement', source: { kind: 'feature', name: 'Fast Movement' }, modifiers: [{ kind: 'bonus', target: 'speed.walk', amount: 10, when: ['noHeavyArmor'] }] }],
  },
  // The count of rages is read from the class table the level-up reads (its "Rages" column; "Unlimited" gives none).
  'class:barbarian:rage': {
    uses: { max: { class: 'barbarian', steps: [{ level: 1, value: 2 }, { level: 3, value: 3 }, { level: 6, value: 4 }, { level: 12, value: 5 }, { level: 17, value: 6 }] }, recharge: 'long', column: 'Rages' },
    rider: { bonus: { class: 'barbarian', steps: [{ level: 1, value: 2 }, { level: 9, value: 3 }, { level: 16, value: 4 }] } },
  },
  // Unarmored Defense: 10 + DEX + CON "while you are not wearing any armor"; a shield still adds.
  'class:barbarian:unarmored defense': {
    effects: [{ name: 'Unarmored Defense', source: { kind: 'feature', name: 'Unarmored Defense' }, modifiers: [{ kind: 'set', target: 'ac', value: { sum: [10, { ability: 'con' }] }, plusAbility: 'dex', ifHigher: true, when: ['noBodyArmor'] }] }],
  },
  'class:bard:bardic inspiration': {
    uses: { max: { ability: 'cha', min: 1 }, recharge: 'long' },
    grant: { die: { class: 'bard', steps: [{ level: 1, value: 6 }, { level: 5, value: 8 }, { level: 10, value: 10 }, { level: 15, value: 12 }] } },
  },
  'class:fighter:action surge': { uses: { max: 1, recharge: 'short' } },
  'class:fighter:second wind': { uses: { max: 1, recharge: 'short' } },
  // Martial Arts: an unarmed strike with Dexterity or Strength, whichever is higher, and the Monk table's Martial Arts die.
  'class:monk:martial arts': {
    effects: [{
      name: 'Martial Arts',
      source: { kind: 'feature', name: 'Martial Arts' },
      modifiers: [{ kind: 'attack', attack: { name: 'Unarmed Strike', abilities: ['str', 'dex'], die: { count: 1, sides: { class: 'monk', steps: [{ level: 1, value: 4 }, { level: 5, value: 6 }, { level: 11, value: 8 }, { level: 17, value: 10 }] } }, damageType: 'bludgeoning' } }],
    }],
  },
  'class:monk:ki': { uses: { max: { class: 'monk' }, recharge: 'short' }, pool: { max: { class: 'monk', fromLevel: 2 }, used: 0, recharge: 'short' } },
  // Unarmored Defense: 10 + DEX + WIS "while you are wearing no armor and not wielding a shield".
  'class:monk:unarmored defense': {
    effects: [{ name: 'Unarmored Defense', source: { kind: 'feature', name: 'Unarmored Defense' }, modifiers: [{ kind: 'set', target: 'ac', value: { sum: [10, { ability: 'wis' }] }, plusAbility: 'dex', ifHigher: true, when: ['noBodyArmor', 'noShield'] }] }],
  },
  // Unarmored Movement: from 2nd level "while you are not wearing armor or wielding a shield", by the Monk table.
  'class:monk:unarmored movement': {
    level: 2,
    effects: [{
      name: 'Unarmored Movement',
      source: { kind: 'feature', name: 'Unarmored Movement' },
      modifiers: [{ kind: 'bonus', target: 'speed.walk', amount: { class: 'monk', steps: [{ level: 2, value: 10 }, { level: 6, value: 15 }, { level: 10, value: 20 }, { level: 14, value: 25 }, { level: 18, value: 30 }] }, when: ['noBodyArmor', 'noShield'] }],
    }],
  },
  'class:paladin:divine smite': { rider: { dice: { count: 2, sides: 8 }, slot: { fromLevel: 1, perLevel: 1, maxDice: 5 }, versus: { types: ['undead', 'fiend'], dice: 1 } } },
  'class:paladin:lay on hands': { pool: { max: { class: 'paladin', times: 5 }, used: 0, recharge: 'long' } },
  'class:rogue:sneak attack': { rider: { dice: { count: { class: 'rogue', divideUp: 2 }, sides: 6 }, oncePer: 'turn' } },
  'class:sorcerer:font of magic': { pool: { max: { class: 'sorcerer', fromLevel: 2 }, used: 0, recharge: 'long' } },
  'class:sorcerer:sorcery points': { pool: { max: { class: 'sorcerer', fromLevel: 2 }, used: 0, recharge: 'long' } },
  // Each arcanum spell cast once, back on a long rest; "Mystic Arcanum (7th level)" is a tracker of its own, not the 6th's raised.
  'class:warlock:mystic arcanum': { uses: { max: 1, recharge: 'long', distinct: true } },
};
