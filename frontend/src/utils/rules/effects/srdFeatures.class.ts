// Added for Mistwarden on 2026-12-12. Duplicated directory: see model.ts.
/**
 * SRD 5.1 class features as data, merged into SRD_FEATURES by srdFeatures.ts.
 * Keys sorted, one entry per feature, SRD names only. Each name is listed
 * with its SRD section in backend/src/__tests__/helpers/openContentNames.ts.
 */

import type { Effect, Modifier } from './model';
import type { FeatureMapping } from './srdFeatures';

/** Land's Stride: the ranger's from 8th level, the Circle of the Land's from 6th (srdFeatures.subclass.ts). */
export const LANDS_STRIDE: Effect[] = [{
  name: "Land's Stride", source: { kind: 'feature', name: "Land's Stride" },
  modifiers: [{ kind: 'terrain', ignores: 'nonmagical' }, { kind: 'roll', on: { kind: 'save' }, mode: 'adv', when: ['vsPlants'] }],
}];

/** Uncanny Dodge: the rogue's from 5th level, a Hunter's where Superior Hunter's Defense is that (srdFeatures.subclass.ts). */
export const UNCANNY_DODGE: Effect[] = [{ name: 'Uncanny Dodge', source: { kind: 'feature', name: 'Uncanny Dodge' }, modifiers: [{ kind: 'reaction', reaction: { on: 'hit', do: 'halve', sees: true } }] }];

/** Protection from Evil and Good: disadvantage on the attack rolls of otherworldly creatures, and neither charmed nor frightened by them: the spell's (srdSpells.ts) and Purity of Spirit's (srdFeatures.subclass.ts). */
export const OTHERWORLDLY_WARD: Modifier[] = [
  { kind: 'roll', on: { kind: 'attackAgainst' }, mode: 'dis', when: ['byOtherworldly'] },
  { kind: 'conditionImmunity', conditions: ['charmed', 'frightened'], by: ['aberration', 'celestial', 'elemental', 'fey', 'fiend', 'undead'] },
];

export const SRD_CLASS_FEATURES: Record<string, FeatureMapping> = {
  // "Channel Divinity" exists for the Cleric and the Paladin, "Great Weapon Fighting" for the Fighter and the Paladin.
  // One use, and by the cleric level alone a second at 6th and a third at 18th; a second class that gives it adds none (SRD 5.1, Multiclassing).
  'class:*:channel divinity': { uses: { max: { sum: [1, { class: 'cleric', steps: [{ level: 6, value: 1 }, { level: 18, value: 2 }] }] }, recharge: 'short' } },
  'class:*:great weapon fighting': { reroll: { type: 'reroll', on: ['damage'], atMost: 2, weaponOnly: true } },
  // Archery (Fighting Style; Fighter, Ranger): +2 to attack rolls with ranged weapons.
  'class:*:archery': {
    effects: [{ name: 'Archery', source: { kind: 'feature', name: 'Archery' }, modifiers: [{ kind: 'bonus', target: 'attack.ranged', amount: 2 }] }],
  },
  // Defense (Fighting Style; Fighter, Paladin, Ranger): +1 to AC while wearing armor.
  'class:*:defense': {
    effects: [{ name: 'Defense', source: { kind: 'feature', name: 'Defense' }, modifiers: [{ kind: 'bonus', target: 'ac', amount: 1, when: ['wearingArmor'] }] }],
  },
  // Dueling (Fighting Style; Fighter, Paladin, Ranger): +2 to damage rolls with a melee weapon in one hand and no other weapons.
  // shortcut: a damage.melee bonus that attacks.ts keeps off unarmed strikes; another feature's own attack still gets it, split once a bonus can name weapon rows only.
  'class:*:dueling': {
    effects: [{ name: 'Dueling', source: { kind: 'feature', name: 'Dueling' }, modifiers: [{ kind: 'bonus', target: 'damage.melee', amount: 2, when: ['oneMeleeWeaponOnly'] }] }],
  },
  // Protection (Fighting Style; Fighter, Paladin): with a shield in use, as a reaction disadvantage on an attack against another creature within 5 feet, by an attacker it can see.
  'class:*:protection': {
    effects: [{ name: 'Protection', source: { kind: 'feature', name: 'Protection' }, modifiers: [{ kind: 'reaction', reaction: { on: 'allyAttacked', do: 'disadvantage', feet: 5, sees: true, shield: true } }] }],
  },
  // Two-Weapon Fighting: the ability modifier is added to the damage of the off-hand attack.
  'class:*:two-weapon fighting': {
    effects: [{ name: 'Two-Weapon Fighting', source: { kind: 'feature', name: 'Two-Weapon Fighting' }, modifiers: [{ kind: 'offhandAbility' }] }],
  },
  // Danger Sense, from 2nd level: advantage on Dexterity saves against effects you can see. Whether it holds is the player's to tell (the roll menu), as is "can't be blinded, deafened or incapacitated".
  'class:barbarian:danger sense': {
    level: 2,
    effects: [{ name: 'Danger Sense', source: { kind: 'feature', name: 'Danger Sense' }, modifiers: [{ kind: 'roll', on: { kind: 'save', ability: 'dex' }, mode: 'adv', when: ['vsSeenEffect'] }] }],
  },
  // Fast Movement: +10 feet from 5th level "while you aren't wearing heavy armor".
  'class:barbarian:fast movement': {
    level: 5,
    effects: [{ name: 'Fast Movement', source: { kind: 'feature', name: 'Fast Movement' }, modifiers: [{ kind: 'bonus', target: 'speed.walk', amount: 10, when: ['noHeavyArmor'] }] }],
  },
  // Feral Instinct, from 7th level: advantage on initiative rolls; surprised, it can act on its first turn once it has entered its rage.
  'class:barbarian:feral instinct': {
    level: 7,
    effects: [{ name: 'Feral Instinct', source: { kind: 'feature', name: 'Feral Instinct' }, modifiers: [{ kind: 'roll', on: { kind: 'check', ability: 'dex', skill: 'initiative' }, mode: 'adv' }, { kind: 'actSurprised', state: 'rage' }] }],
  },
  // Indomitable Might, from 18th level: a Strength check's total counts as at least the Strength score.
  'class:barbarian:indomitable might': {
    level: 18,
    effects: [{ name: 'Indomitable Might', source: { kind: 'feature', name: 'Indomitable Might' }, modifiers: [{ kind: 'minRoll', on: { kind: 'check', ability: 'str' }, ofScore: 'str' }] }],
  },
  // Primal Champion, 20th level: Strength and Constitution +4, raised once when the level is taken (abilityScoreBonus; the maximum is now 24).
  'class:barbarian:primal champion': {
    level: 20,
    effects: [{ name: 'Primal Champion', source: { kind: 'feature', name: 'Primal Champion' }, modifiers: [{ kind: 'bonus', target: 'ability.str', amount: 4 }, { kind: 'bonus', target: 'ability.con', amount: 4 }] }],
  },
  // The count of rages is read from the class table the level-up reads (its "Rages" column); "Unlimited" at 20th level: no count at all.
  // A bonus action, 1 minute; over early where the barbarian falls unconscious, or ends its turn without an attack on an enemy or damage since
  // its last one. While raging without heavy armor: advantage on Strength checks and saves, more damage on melee attacks with Strength (the
  // rider, on by itself while the state is), and resistance to bludgeoning, piercing and slashing damage. No spells and no concentration.
  'class:barbarian:rage': {
    uses: { max: { class: 'barbarian', steps: [{ level: 1, value: 2 }, { level: 3, value: 3 }, { level: 6, value: 4 }, { level: 12, value: 5 }, { level: 17, value: 6 }] }, recharge: 'long', column: 'Rages', unlimitedFrom: 20 },
    rider: { bonus: { class: 'barbarian', steps: [{ level: 1, value: 2 }, { level: 9, value: 3 }, { level: 16, value: 4 }] }, when: ['noHeavyArmor'], always: 'state:rage' },
    effects: [{
      name: 'Rage', source: { kind: 'feature', name: 'Rage' }, tone: 'beneficial',
      state: { key: 'rage', duration: { rounds: 10 }, ends: ['unconscious', 'idle'], action: 'bonus', noSpells: true },
      modifiers: [
        ...(['check', 'save'] as const).map((kind) => ({ kind: 'roll' as const, on: { kind, ability: 'str' as const }, mode: 'adv' as const, when: ['state:rage' as const, 'noHeavyArmor' as const] })),
        { kind: 'resist', damage: ['bludgeoning', 'piercing', 'slashing'], level: 'resistance', when: ['state:rage', 'noHeavyArmor'] },
      ],
    }],
  },
  // Brutal Critical, from 9th level: one weapon damage die more on a critical hit with a melee attack, two from 13th, three from 17th (attacks.ts critDiceOf).
  'class:barbarian:brutal critical': {
    level: 9,
    effects: [{ name: 'Brutal Critical', source: { kind: 'feature', name: 'Brutal Critical' }, modifiers: [{ kind: 'critDice', count: { class: 'barbarian', steps: [{ level: 9, value: 1 }, { level: 13, value: 2 }, { level: 17, value: 3 }] }, on: 'melee' }] }],
  },
  // Relentless Rage, from 11th level: "If you drop to 0 hit points while you're raging and don't die outright, you can make a DC 10
  // Constitution saving throw. If you succeed, you drop to 1 hit point instead. Each time you use this feature after the first, the DC
  // increases by 5. When you finish a short or long rest, the DC resets to 10."
  'class:barbarian:relentless rage': {
    level: 11,
    effects: [{ name: 'Relentless Rage', source: { kind: 'feature', name: 'Relentless Rage' }, modifiers: [{ kind: 'zeroHpSave', ability: 'con', dc: 10, dcStep: 5, when: ['state:rage'] }] }],
  },
  // Persistent Rage, from 15th level: the rage "ends early only if you fall unconscious or if you choose to end it", so the end-of-turn hint stays away.
  'class:barbarian:persistent rage': {
    level: 15,
    effects: [{ name: 'Persistent Rage', source: { kind: 'feature', name: 'Persistent Rage' }, modifiers: [{ kind: 'turn', hook: { at: 'turnEnd', do: 'rage', persistent: true } }] }],
  },
  // Reckless Attack, from 2nd level: offered as a switch on a melee attack with Strength (attacks.ts attackOptions); on, it puts Reckless on the barbarian.
  'class:barbarian:reckless attack': {
    level: 2,
    effects: [{ name: 'Reckless Attack', source: { kind: 'feature', name: 'Reckless Attack' }, modifiers: [{ kind: 'attackOption', on: 'strengthMelee', reckless: true }] }],
  },
  // Unarmored Defense: 10 + DEX + CON "while you are not wearing any armor"; a shield still adds.
  'class:barbarian:unarmored defense': {
    effects: [{ name: 'Unarmored Defense', source: { kind: 'feature', name: 'Unarmored Defense' }, modifiers: [{ kind: 'set', target: 'ac', value: { sum: [10, { ability: 'con' }] }, plusAbility: 'dex', ifHigher: true, when: ['noBodyArmor'] }] }],
  },
  // Extra Attack, from 5th level: two attacks with the Attack action (several sources do not add up).
  'class:barbarian:extra attack': {
    level: 5,
    effects: [{ name: 'Extra Attack', source: { kind: 'feature', name: 'Extra Attack' }, modifiers: [{ kind: 'attackCount', count: 2 }] }],
  },
  'class:bard:bardic inspiration': {
    uses: { max: { ability: 'cha', min: 1 }, recharge: 'long' },
    grant: { die: { class: 'bard', steps: [{ level: 1, value: 6 }, { level: 5, value: 8 }, { level: 10, value: 10 }, { level: 15, value: 12 }] } },
  },
  // Superior Inspiration, 20th level: "when you roll initiative and have no uses of Bardic Inspiration left, you regain one use."
  'class:bard:superior inspiration': {
    level: 20,
    effects: [{ name: 'Superior Inspiration', source: { kind: 'feature', name: 'Superior Inspiration' }, modifiers: [{ kind: 'turn', hook: { at: 'initiative', do: 'regain', pool: 'Bardic Inspiration', amount: 1 } }] }],
  },
  // Font of Inspiration, from 5th level: every spent use of Bardic Inspiration back in a short rest too (its count stays a long-rest one before that).
  'class:bard:font of inspiration': {
    level: 5,
    effects: [{ name: 'Font of Inspiration', source: { kind: 'feature', name: 'Font of Inspiration' }, modifiers: [{ kind: 'rest', hook: { do: 'regain', pool: 'Bardic Inspiration', amount: 99 } }] }],
  },
  // Jack of All Trades, from 2nd level: half the proficiency bonus, rounded down, on any ability check without it (skills, plain checks, initiative).
  'class:bard:jack of all trades': {
    level: 2,
    effects: [{ name: 'Jack of All Trades', source: { kind: 'feature', name: 'Jack of All Trades' }, modifiers: [{ kind: 'proficiency', what: 'skill', key: '*', level: 'half' }] }],
  },
  // Song of Rest: from 2nd level an extra die for each creature that regains hit points by spending Hit Dice in the short rest, by the Bard table.
  'class:bard:song of rest': {
    level: 2,
    effects: [{
      name: 'Song of Rest',
      source: { kind: 'feature', name: 'Song of Rest' },
      modifiers: [{ kind: 'rest', hook: { do: 'heal', die: { count: 1, sides: { class: 'bard', steps: [{ level: 2, value: 6 }, { level: 9, value: 8 }, { level: 13, value: 10 }, { level: 17, value: 12 }] } } } }],
    }],
  },
  // Wild Shape, from 2nd level: twice per short or long rest, into a beast; the Beast Shapes table's limits by druid level, for hours equal to half the druid level (rules/transform.ts).
  'class:druid:wild shape': {
    level: 2,
    uses: { max: 2, recharge: 'short' },
    transform: {
      class: 'druid',
      types: ['beast'],
      maxCr: [{ level: 2, cr: 0.25 }, { level: 4, cr: 0.5 }, { level: 8, cr: 1 }],
      noSpeed: [{ speed: 'fly', below: 8 }, { speed: 'swim', below: 4 }],
      hoursDivisor: 2,
    },
  },
  'class:fighter:action surge': { uses: { max: 1, recharge: 'short' } },
  // Extra Attack: two attacks with the Attack action from 5th level, three from 11th, four from 20th.
  'class:fighter:extra attack': {
    level: 5,
    effects: [{ name: 'Extra Attack', source: { kind: 'feature', name: 'Extra Attack' }, modifiers: [{ kind: 'attackCount', count: { class: 'fighter', steps: [{ level: 5, value: 2 }, { level: 11, value: 3 }, { level: 20, value: 4 }] } }] }],
  },
  // Indomitable: a failed saving throw rolled again, and the new roll must be used (a reroll: the log's new roll is the one that counts).
  'class:fighter:indomitable': {
    uses: { max: { class: 'fighter', steps: [{ level: 9, value: 1 }, { level: 13, value: 2 }, { level: 17, value: 3 }] }, recharge: 'long' },
    die: { do: 'reroll', on: ['save'], whose: 'own' },
  },
  // Second Wind: a bonus action, 1d10 + the fighter level hit points back (heal.ts).
  'class:fighter:second wind': {
    uses: { max: 1, recharge: 'short' },
    effects: [{ name: 'Second Wind', source: { kind: 'feature', name: 'Second Wind' }, modifiers: [{ kind: 'heal', dice: { count: 1, sides: 10 }, amount: { class: 'fighter' }, to: 'self', action: 'bonus' }] }],
  },
  // Martial Arts: an unarmed strike with Dexterity or Strength, whichever is higher, and the Monk table's Martial Arts die; monk weapons use both too. Only without armor and shield (else the plain unarmed strike stands).
  'class:monk:martial arts': {
    effects: [{
      name: 'Martial Arts',
      source: { kind: 'feature', name: 'Martial Arts' },
      modifiers: [{ kind: 'attack', attack: { name: 'Unarmed Strike', abilities: ['str', 'dex'], die: { count: 1, sides: { class: 'monk', steps: [{ level: 1, value: 4 }, { level: 5, value: 6 }, { level: 11, value: 8 }, { level: 17, value: 10 }] } }, damageType: 'bludgeoning', monkWeapons: true, when: ['noBodyArmor', 'noShield'] } }],
    }],
  },
  // Deflect Missiles, from 3rd level: as a reaction to a hit by a ranged weapon attack, its damage less 1d10 + the Dexterity modifier + the monk
  // level (catching the missile and throwing it back for a ki point are the player's to say).
  'class:monk:deflect missiles': {
    level: 3,
    effects: [{
      name: 'Deflect Missiles', source: { kind: 'feature', name: 'Deflect Missiles' },
      modifiers: [{ kind: 'reaction', reaction: { on: 'hit', do: 'reduce', dice: { count: 1, sides: 10 }, amount: { sum: [{ ability: 'dex' }, { class: 'monk' }] }, attack: 'ranged', weapon: true } }],
    }],
  },
  // Extra Attack, from 5th level: two attacks with the Attack action (several sources do not add up).
  'class:monk:extra attack': {
    level: 5,
    effects: [{ name: 'Extra Attack', source: { kind: 'feature', name: 'Extra Attack' }, modifiers: [{ kind: 'attackCount', count: 2 }] }],
  },
  // Magical Secrets (Bard, 10th level, again at 14th and 18th): "Choose two spells from any class ... must be of a level you can cast ... The
  // chosen spells count as bard spells for you": the level-up's spell step offers them and writes them as the class's.
  'class:bard:magical secrets': { learn: { pick: { count: 2, level: 9, castable: true, withinKnown: true } } },
  // Divine Intervention (Cleric, 10th level): an action, and percentile dice at or below the cleric level bring help. Used until a long rest, for 7 days after it helped; at 20th level without a roll.
  'class:cleric:divine intervention': {
    level: 10,
    uses: { max: 1, recharge: 'long' },
    effects: [{
      name: 'Divine Intervention', source: { kind: 'feature', name: 'Divine Intervention' },
      modifiers: [{ kind: 'chance', atMost: { class: 'cleric', steps: [...Array.from({ length: 10 }, (_, i) => ({ level: 10 + i, value: 10 + i })), { level: 20, value: 100 }] }, restDays: 7, action: 'action' }],
    }],
  },
  // Countercharm (Bard), from 6th level: an action; until the end of the bard's next turn it and friendly creatures within 30 feet that hear it
  // have advantage on saves against being frightened or charmed. Over where the bard is incapacitated or silenced.
  'class:bard:countercharm': {
    level: 6,
    effects: [{
      name: 'Countercharm', source: { kind: 'feature', name: 'Countercharm' }, tone: 'beneficial',
      state: { key: 'countercharm', duration: { rounds: 2 }, turnEnd: true, ends: ['incapacitated', 'silenced'], action: 'action' },
      modifiers: [{ kind: 'aura', feet: 30, reach: 'allies', grants: { saveAdvantage: ['charmed', 'frightened'], heard: true }, when: ['state:countercharm'] }],
    }],
  },
  // Land's Stride (Ranger), from 8th level: nonmagical difficult terrain costs no extra movement, and advantage on saves against plants made or
  // moved by magic to impede movement. That nonmagical plants with thorns do not hurt is the table's to tell: no area says that it is one.
  "class:ranger:land's stride": { level: 8, effects: LANDS_STRIDE },
  // Hide in Plain Sight (Ranger), from 10th level: +10 to Dexterity (Stealth) checks after 1 minute of camouflage, until the ranger moves or acts.
  'class:ranger:hide in plain sight': {
    level: 10,
    effects: [{
      name: 'Hide in Plain Sight', source: { kind: 'feature', name: 'Hide in Plain Sight' }, tone: 'beneficial',
      state: { key: 'hide-in-plain-sight', duration: { until: 'long' }, note: 'ends with a move, an action or a reaction, and takes 1 minute of camouflage again' },
      modifiers: [{ kind: 'bonus', target: 'skill.stealth', amount: 10, when: ['state:hide-in-plain-sight'] }],
    }],
  },
  // Empty Body (Monk), from 18th level: an action and 4 ki points, invisible for 1 minute with resistance to all damage but force. The 8 ki points
  // for astral projection stay text.
  'class:monk:empty body': {
    level: 18,
    cost: { from: ['Ki', 'Ki Points'], amount: 4 },
    effects: [{
      name: 'Empty Body', source: { kind: 'feature', name: 'Empty Body' }, tone: 'beneficial',
      state: { key: 'empty-body', duration: { rounds: 10 }, condition: 'invisible', cost: { from: ['Ki', 'Ki Points'], amount: 4 }, action: 'action' },
      modifiers: [{ kind: 'resist', damage: ['acid', 'bludgeoning', 'cold', 'fire', 'lightning', 'necrotic', 'piercing', 'poison', 'psychic', 'radiant', 'slashing', 'thunder'], level: 'resistance', when: ['state:empty-body'] }],
    }],
  },
  // Stillness of Mind (Monk), from 7th level: an action ends one effect on the monk that charms or frightens it.
  'class:monk:stillness of mind': {
    level: 7,
    effects: [{ name: 'Stillness of Mind', source: { kind: 'feature', name: 'Stillness of Mind' }, modifiers: [{ kind: 'heal', to: 'self', action: 'action', cure: ['charmed', 'frightened'] }] }],
  },
  // Slow Fall (Monk), from 4th level: a reaction, five times the monk level less falling damage (services/falls.ts); the note is for a fall by hand.
  'class:monk:slow fall': { level: 4, effects: [{ name: 'Slow Fall', source: { kind: 'feature', name: 'Slow Fall' }, modifiers: [{ kind: 'reaction', reaction: { on: 'falls', do: 'soften', amount: { class: 'monk', times: 5 } } }] }], note: { text: 'Reaction when you fall: {n} less falling damage', amount: { class: 'monk', times: 5 } } },
  // Blindsense (Rogue), from 14th level: no blindsight, so no sense: a note on the sheet.
  'class:rogue:blindsense': { level: 14, note: { text: 'While you can hear, you know where any hidden or invisible creature within {n} feet is', amount: 10 } },
  // Ki-Empowered Strikes, from 6th level: unarmed strikes count as magical against resistance and immunity to nonmagical attacks and damage.
  // "When you hit another creature with a melee weapon attack, you can spend 1 ki point": offered on the hit (model.ts Trigger `cost`), against the ki save DC, until the end of the monk's next turn.
  'class:monk:stunning strike': {
    level: 5,
    effects: [{
      name: 'Stunning Strike', source: { kind: 'feature', name: 'Stunning Strike' }, modifiers: [],
      trigger: {
        on: 'hit', melee: true, cost: { from: ['Ki', 'Ki Points'], amount: 1 },
        save: { ability: 'con', dc: { sum: [8, { proficiency: true }, { ability: 'wis' }] } },
        action: { modifiers: [{ kind: 'condition', condition: 'stunned' }] },
        duration: { rounds: 2 }, hooks: [{ at: 'turnEnd', of: 'source', action: { end: true } }],
      },
    }],
  },
  'class:monk:ki-empowered strikes': {
    level: 6,
    effects: [{ name: 'Ki-Empowered Strikes', source: { kind: 'feature', name: 'Ki-Empowered Strikes' }, modifiers: [{ kind: 'magicStrikes' }] }],
  },
  // Diamond Soul, from 14th level: proficiency in all saving throws, and "whenever you make a saving throw and fail, you can spend 1 ki point to reroll it and take the second result".
  'class:monk:diamond soul': {
    level: 14,
    effects: [{ name: 'Diamond Soul', source: { kind: 'feature', name: 'Diamond Soul' }, modifiers: [{ kind: 'proficiency', what: 'save', key: '*', level: 'proficient' }] }],
    die: { do: 'reroll', on: ['save'], whose: 'own' },
    cost: { from: ['Ki', 'Ki Points'], amount: 1 },
  },
  // Perfect Self, 20th level: "when you roll for initiative and have no ki points remaining, you regain 4 ki points."
  'class:monk:perfect self': {
    level: 20,
    effects: [{ name: 'Perfect Self', source: { kind: 'feature', name: 'Perfect Self' }, modifiers: [{ kind: 'turn', hook: { at: 'initiative', do: 'regain', pool: ['Ki', 'Ki Points'], amount: 4 } }] }],
  },
  // Purity of Body, from 10th level: "immune to disease and poison": poison damage, the poisoned condition and disease.
  'class:monk:purity of body': {
    level: 10,
    effects: [{ name: 'Purity of Body', source: { kind: 'feature', name: 'Purity of Body' }, modifiers: [{ kind: 'resist', damage: ['poison'], level: 'immunity' }, { kind: 'conditionImmunity', conditions: ['poisoned', 'disease'] }] }],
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
  // Divine Health, from 3rd level: immune to disease.
  'class:paladin:divine health': {
    level: 3,
    effects: [{ name: 'Divine Health', source: { kind: 'feature', name: 'Divine Health' }, modifiers: [{ kind: 'conditionImmunity', conditions: ['disease'] }] }],
  },
  // Extra Attack, from 5th level: two attacks with the Attack action (several sources do not add up).
  'class:paladin:extra attack': {
    level: 5,
    effects: [{ name: 'Extra Attack', source: { kind: 'feature', name: 'Extra Attack' }, modifiers: [{ kind: 'attackCount', count: 2 }] }],
  },
  // Cleansing Touch, from 14th level: a number of times equal to the Charisma modifier, at least once.
  // "You can use your action to end one spell on yourself or on one willing creature that you touch."
  'class:paladin:cleansing touch': {
    level: 14, uses: { max: { ability: 'cha', min: 1 }, recharge: 'long' },
    effects: [{ name: 'Cleansing Touch', source: { kind: 'feature', name: 'Cleansing Touch' }, modifiers: [{ kind: 'heal', to: 'one', feet: 5, action: 'action', cure: 'spell' }] }],
  },
  // Divine Sense: 1 + the Charisma modifier times.
  'class:paladin:divine sense': { uses: { max: { sum: [1, { ability: 'cha' }] }, recharge: 'long' } },
  'class:paladin:divine smite': { rider: { dice: { count: 2, sides: 8 }, slot: { fromLevel: 1, perLevel: 1, maxDice: 5 }, versus: { types: ['undead', 'fiend'], dice: 1 }, type: 'radiant' } },
  // Improved Divine Smite, from 11th level: 1d8 radiant on every melee weapon hit, beside the Smite's own dice. On from the start (`always`).
  'class:paladin:improved divine smite': { level: 11, rider: { dice: { count: 1, sides: 8 }, type: 'radiant', always: true } },
  // Aura of Protection, from 6th level: the paladin and friendly creatures within 10 feet (30 from 18th) add the paladin's Charisma
  // modifier (at least +1) to saving throws, while the paladin is conscious. The map's zones work it out (services/areaZones.ts featureAuras).
  'class:paladin:aura of protection': {
    level: 6,
    effects: [{ name: 'Aura of Protection', source: { kind: 'feature', name: 'Aura of Protection' }, modifiers: [{ kind: 'aura', effect: 'protection', feet: { class: 'paladin', steps: [{ level: 6, value: 10 }, { level: 18, value: 30 }] } }] }],
  },
  // Aura of Courage, from 10th level: the paladin and friendly creatures within 10 feet (30 from 18th) can't be frightened, while the paladin is conscious.
  'class:paladin:aura of courage': {
    level: 10,
    effects: [{ name: 'Aura of Courage', source: { kind: 'feature', name: 'Aura of Courage' }, modifiers: [{ kind: 'aura', effect: 'courage', feet: { class: 'paladin', steps: [{ level: 10, value: 10 }, { level: 18, value: 30 }] } }] }],
  },
  // Lay on Hands: an action and a touch, hit points from the pool, or 5 points for each disease or poison ended; nothing for undead and constructs.
  'class:paladin:lay on hands': {
    pool: { max: { class: 'paladin', times: 5 }, used: 0, recharge: 'long' },
    effects: [{ name: 'Lay on Hands', source: { kind: 'feature', name: 'Lay on Hands' }, modifiers: [{ kind: 'heal', points: 'pool', to: 'one', feet: 5, notOn: ['undead', 'construct'], action: 'action', cure: 5 }] }],
  },
  // Extra Attack, from 5th level: two attacks with the Attack action (several sources do not add up).
  'class:ranger:extra attack': {
    level: 5,
    effects: [{ name: 'Extra Attack', source: { kind: 'feature', name: 'Extra Attack' }, modifiers: [{ kind: 'attackCount', count: 2 }] }],
  },
  // Feral Senses, from 18th level: "When you attack a creature you can't see, your inability to see it doesn't impose disadvantage on your
  // attack rolls against it": said with each weapon attack (a spell attack is the player's to tell). Knowing where an invisible creature
  // within 30 feet is, unless it is hidden or the ranger is blinded or deafened, is the table's to tell: no sense the model has is it.
  'class:ranger:feral senses': {
    level: 18,
    effects: [{
      name: 'Feral Senses',
      source: { kind: 'feature', name: 'Feral Senses' },
      modifiers: (['melee', 'ranged'] as const).map((on) => ({ kind: 'attackNote' as const, on, text: "a target you can't see gives no disadvantage for not seeing it" })),
    }],
  },
  // Foe Slayer, 20th level: the Wisdom modifier added to the damage roll of an attack against a favored enemy, once a turn (the attack-roll choice is the player's).
  'class:ranger:foe slayer': { level: 20, rider: { bonus: { ability: 'wis' }, oncePer: 'turn' } },
  // Vanish, from 14th level: Hide as a bonus action. That no nonmagical means tracks the ranger is the table's to tell.
  'class:ranger:vanish': {
    level: 14,
    effects: [{ name: 'Vanish', source: { kind: 'feature', name: 'Vanish' }, modifiers: [{ kind: 'bonusAction', does: ['hide'] }] }],
  },
  // Uncanny Dodge, from 5th level: as a reaction, half the damage of an attack that hits the rogue, from an attacker it can see.
  'class:rogue:uncanny dodge': { level: 5, effects: UNCANNY_DODGE },
  // Elusive, from 18th level: no attack roll has advantage against the rogue (while not incapacitated, which the table judges).
  'class:rogue:elusive': {
    level: 18,
    effects: [{ name: 'Elusive', source: { kind: 'feature', name: 'Elusive' }, modifiers: [{ kind: 'roll', on: { kind: 'attackAgainst' }, mode: 'noAdv' }] }],
  },
  // Reliable Talent, from 11th level: a d20 of 9 or lower counts as 10 on an ability check that adds the proficiency bonus.
  'class:rogue:reliable talent': {
    level: 11,
    effects: [{ name: 'Reliable Talent', source: { kind: 'feature', name: 'Reliable Talent' }, modifiers: [{ kind: 'minRoll', on: { kind: 'check' }, value: 10, when: ['withProficiency'] }] }],
  },
  // Slippery Mind, from 15th level: proficiency in Wisdom saving throws.
  'class:rogue:slippery mind': {
    level: 15,
    effects: [{ name: 'Slippery Mind', source: { kind: 'feature', name: 'Slippery Mind' }, modifiers: [{ kind: 'proficiency', what: 'save', key: 'wis', level: 'proficient' }] }],
  },
  'class:rogue:sneak attack': { rider: { dice: { count: { class: 'rogue', divideUp: 2 }, sides: 6 }, oncePer: 'turn' } },
  // Stroke of Luck, 20th level: a missed attack becomes a hit (no critical hit), or a failed ability check counts the d20 as 20; one use for both.
  'class:rogue:stroke of luck': {
    level: 20,
    uses: { max: 1, recharge: 'short' },
    die: { do: 'set20', on: ['check'], whose: 'own', or: { do: 'hit', on: ['attack'], whose: 'own' } },
  },
  'class:sorcerer:font of magic': { pool: { max: { class: 'sorcerer', fromLevel: 2 }, used: 0, recharge: 'long' } },
  'class:sorcerer:sorcery points': { pool: { max: { class: 'sorcerer', fromLevel: 2 }, used: 0, recharge: 'long' } },
  // Sorcerous Restoration: 4 sorcery points back in a short rest, from 20th level.
  'class:sorcerer:sorcerous restoration': {
    level: 20,
    effects: [{ name: 'Sorcerous Restoration', source: { kind: 'feature', name: 'Sorcerous Restoration' }, modifiers: [{ kind: 'rest', hook: { do: 'regain', pool: ['Font of Magic', 'Sorcery Points'], amount: 4 } }] }],
  },
  // Eldritch Master: every spent Pact Magic slot back, once until a long rest, from 20th level.
  'class:warlock:eldritch master': {
    level: 20,
    effects: [{ name: 'Eldritch Master', source: { kind: 'feature', name: 'Eldritch Master' }, modifiers: [{ kind: 'rest', hook: { do: 'slots', budget: 'all', maxLevel: 9, only: 'pact' } }] }],
  },
  // Arcane Recovery: spent slots of 5th level or lower back in a short rest, their levels adding up to half the wizard level rounded up.
  'class:wizard:arcane recovery': {
    uses: { max: 1, recharge: 'long' },
    effects: [{ name: 'Arcane Recovery', source: { kind: 'feature', name: 'Arcane Recovery' }, modifiers: [{ kind: 'rest', hook: { do: 'slots', budget: { class: 'wizard', divideUp: 2 }, maxLevel: 5 } }] }],
  },
  // Spell Mastery: a chosen 1st-level and a chosen 2nd-level wizard spell, cast at will at their lowest level.
  'class:wizard:spell mastery': {
    level: 18,
    effects: [{
      name: 'Spell Mastery', source: { kind: 'feature', name: 'Spell Mastery' },
      modifiers: [1, 2].map((level) => ({ kind: 'spell' as const, noSlot: true as const, pick: { id: `${level}`, level, list: 'wizard' }, ability: 'int' as const })),
    }],
  },
  // Signature Spell: two chosen 3rd-level wizard spells, each cast once without a slot, back on a short rest.
  'class:wizard:signature spell': {
    level: 20,
    effects: [{
      name: 'Signature Spell', source: { kind: 'feature', name: 'Signature Spell' },
      modifiers: ['a', 'b'].map((id) => ({ kind: 'spell' as const, noSlot: true as const, pick: { id, level: 3, list: 'wizard' }, uses: { max: 1, recharge: 'short' as const }, ability: 'int' as const })),
    }],
  },
  // Each arcanum spell cast once, back on a long rest; "Mystic Arcanum (7th level)" is a tracker of its own, not the 6th's raised.
  'class:warlock:mystic arcanum': { uses: { max: 1, recharge: 'long', distinct: true } },
};
