// Added for Mistwarden on 2026-12-12. Duplicated directory: see model.ts.
/**
 * SRD 5.1 subclass features as data, merged into SRD_FEATURES by srdFeatures.ts.
 * Keys sorted, SRD names only. A subclass feature applies where the sheet lists
 * it by name (a subclass is not a class the sheet always names).
 */

import { DAMAGE_TYPES, type Effect, type Trigger } from './model';
import type { FeatureMapping } from './srdFeatures';
import { LANDS_STRIDE, OTHERWORLDLY_WARD, UNCANNY_DODGE } from './srdFeatures.class';

/** The Bardic Inspiration die by bard level: the die Cutting Words and Peerless Skill roll. */
const BARDIC_DIE = { class: 'bard', steps: [{ level: 1, value: 6 }, { level: 5, value: 8 }, { level: 10, value: 10 }, { level: 15, value: 12 }] };

/** Draconic Presence, by the choice: the aura of awe or of fear, each a state of its own. */
const presence = (option: 'Awe' | 'Fear', gives: 'charmed' | 'frightened'): Effect => {
  const key = `draconic-${option.toLowerCase()}`;
  return {
    name: `Draconic Presence (${option})`, source: { kind: 'feature', name: 'Draconic Presence' }, tone: 'beneficial',
    state: { key, duration: { rounds: 10 }, ends: ['incapacitated'], cost: { from: ['Sorcery Points', 'Font of Magic'], amount: 5 }, action: 'action', concentration: true },
    modifiers: [{ kind: 'aura', feet: 60, reach: 'enemies', grants: { save: { ability: 'wis', dc: 'spellDC', class: 'sorcerer', gives, immuneRounds: 14400 } }, when: [`state:${key}`] }],
  };
};

/**
 * Subclass features the library lists under another name (Sacred Weapon stands in the text of "Channel Divinity"): the class
 * whose level, with the subclass the key names, gives each without being listed.
 */
export const SRD_UNLISTED_FEATURES: Readonly<Record<string, { class: string; level: number }>> = {
  'subclass:oath of devotion:channel divinity: sacred weapon': { class: 'Paladin', level: 3 },
};

/** Expanded Spell List (The Fiend, 1st level), by spell level 1 to 5: "added to the warlock spell list for you". */
const FIEND_SPELLS: FeatureMapping = {
  listSpells: ['Burning Hands', 'Command', 'Blindness/Deafness', 'Scorching Ray', 'Fireball', 'Stinking Cloud', 'Fire Shield', 'Wall of Fire', 'Flame Strike', 'Hallow'],
};

/** The ki save DC: 8 + the proficiency bonus + the Wisdom modifier. */
const KI_DC = { sum: [8, { proficiency: true as const }, { ability: 'wis' as const }] };
/** One of Open Hand Technique's three, on a hit of Flurry of Blows. */
const openHand = (option: string, does: Omit<Trigger, 'on' | 'bonus' | 'option'>) => ({
  name: `Open Hand Technique: ${option}`, source: { kind: 'feature' as const, name: 'Open Hand Technique' }, modifiers: [], trigger: { on: 'hit' as const, bonus: 'flurry' as const, option, ...does },
});

export const SRD_SUBCLASS_FEATURES: Record<string, FeatureMapping> = {
  'subclass:fiend:expanded spell list': FIEND_SPELLS,
  'subclass:the fiend:expanded spell list': FIEND_SPELLS,
  // Domain Spells (Life Domain, 1st level): always prepared, not counted against the spells prepared each day, by cleric level.
  'subclass:life domain:domain spells': {
    alwaysSpells: [
      { level: 1, spells: ['Bless', 'Cure Wounds'] },
      { level: 3, spells: ['Lesser Restoration', 'Spiritual Weapon'] },
      { level: 5, spells: ['Beacon of Hope', 'Revivify'] },
      { level: 7, spells: ['Death Ward', 'Guardian of Faith'] },
      { level: 9, spells: ['Mass Cure Wounds', 'Raise Dead'] },
    ],
  },
  // Oath Spells (Oath of Devotion, 3rd level): always prepared, not counted against the spells prepared each day, by paladin level.
  'subclass:oath of devotion:oath spells': {
    alwaysSpells: [
      { level: 3, spells: ['Protection from Evil and Good', 'Sanctuary'] },
      { level: 5, spells: ['Lesser Restoration', 'Zone of Truth'] },
      { level: 9, spells: ['Beacon of Hope', 'Dispel Magic'] },
      { level: 13, spells: ['Freedom of Movement', 'Guardian of Faith'] },
      { level: 17, spells: ['Commune', 'Flame Strike'] },
    ],
  },
  // Channel Divinity: Sacred Weapon (Oath of Devotion, 3rd level): for 1 minute the Charisma modifier (at least +1) on attack rolls with
  // one weapon, not on its damage. Over early where the paladin falls unconscious; the use of Channel Divinity is that feature's.
  // The library lists it only as "Channel Divinity", so the oath at 3rd level gives it too.
  // The weapon marked for it (`sacredWeapon`) alone, which is magical meanwhile; every weapon while none is marked. It ends as the marked weapon is let go (services/weaponStates.ts). Its light is the table's.
  'subclass:oath of devotion:channel divinity: sacred weapon': {
    effects: [{
      name: 'Sacred Weapon', source: { kind: 'feature', name: 'Sacred Weapon' }, tone: 'beneficial',
      state: { key: 'sacred-weapon', duration: { rounds: 10 }, ends: ['unconscious'], cost: { from: 'Channel Divinity' }, action: 'action' },
      modifiers: [
        ...(['attack.melee', 'attack.ranged'] as const).map((target) => ({ kind: 'bonus' as const, target, amount: { ability: 'cha' as const, min: 1 }, onWeapon: 'sacredWeapon' as const, when: ['state:sacred-weapon' as const] })),
        { kind: 'magicStrikes', onWeapon: 'sacredWeapon', when: ['state:sacred-weapon'] },
      ],
    }],
  },
  // Aura of Devotion (Oath of Devotion, 7th level): the paladin and friendly creatures within 10 feet (30 from 18th) can't be charmed,
  // while the paladin is conscious. A generic aura (effects/aura.ts): the map's zones work it out (services/areaZones.ts).
  'subclass:oath of devotion:aura of devotion': {
    effects: [{
      name: 'Aura of Devotion', source: { kind: 'feature', name: 'Aura of Devotion' },
      modifiers: [{ kind: 'aura', feet: { class: 'paladin', steps: [{ level: 7, value: 10 }, { level: 18, value: 30 }] }, reach: 'allies', grants: { conditionImmunity: ['charmed'] } }],
    }],
  },
  // Purity of Spirit (Oath of Devotion, 15th level): "always under the effects of a protection from evil and good spell".
  'subclass:oath of devotion:purity of spirit': {
    effects: [{ name: 'Purity of Spirit', source: { kind: 'feature', name: 'Purity of Spirit' }, modifiers: OTHERWORLDLY_WARD }],
  },
  // Holy Nimbus (Oath of Devotion, 20th level): an action, once until a long rest. For 1 minute an enemy that starts its turn within 30 feet
  // takes 10 radiant damage, and the paladin has advantage on saves against spells cast by fiends or undead. Its light is the table's.
  'subclass:oath of devotion:holy nimbus': {
    uses: { max: 1, recharge: 'long' },
    effects: [{
      name: 'Holy Nimbus', source: { kind: 'feature', name: 'Holy Nimbus' }, tone: 'beneficial',
      state: { key: 'holy-nimbus', duration: { rounds: 10 }, action: 'action' },
      modifiers: [
        { kind: 'aura', feet: 30, reach: 'enemies', grants: { turns: [{ at: 'turnStart', damage: 10, type: 'radiant' }] }, when: ['state:holy-nimbus'] },
        { kind: 'roll', on: { kind: 'save' }, mode: 'adv', when: ['state:holy-nimbus', 'vsFiendUndeadSpell'] },
      ],
    }],
  },
  // Channel Divinity: Preserve Life (Life Domain, 2nd level): an action and a use of Channel Divinity, 5 x cleric level hit points shared out
  // among creatures within 30 feet, none above half of its maximum; nothing for undead and constructs. A sheet from before 2026-12-25 may
  // still hold a pool for it: a counter of the player's own, which the healing neither reads nor spends.
  'subclass:life domain:channel divinity: preserve life': {
    cost: { from: 'Channel Divinity' },
    effects: [{
      name: 'Channel Divinity: Preserve Life', source: { kind: 'feature', name: 'Channel Divinity: Preserve Life' },
      modifiers: [{ kind: 'heal', points: { class: 'cleric', times: 5 }, to: 'several', feet: 30, atMostHalf: true, notOn: ['undead', 'construct'], action: 'action', cost: { from: 'Channel Divinity' } }],
    }],
  },
  // Divine Strike (Life Domain, 8th level): once a turn on a weapon hit, 1d8 radiant, 2d8 from 14th level.
  'subclass:life domain:divine strike': { rider: { dice: { count: { class: 'cleric', steps: [{ level: 8, value: 1 }, { level: 14, value: 2 }] }, sides: 8 }, type: 'radiant', oncePer: 'turn' } },
  // Disciple of Life (Life Domain, 1st level): a healing spell of 1st level or higher heals 2 + the spell's level more.
  'subclass:life domain:disciple of life': {
    effects: [{ name: 'Disciple of Life', source: { kind: 'feature', name: 'Disciple of Life' }, modifiers: [{ kind: 'spellMod', mod: { do: 'heal', flat: 2, plusSpellLevel: true, to: 'target' } }] }],
  },
  // Blessed Healer (Life Domain, 6th level): healing another creature with a spell of 1st level or higher heals the caster 2 + the spell's level.
  'subclass:life domain:blessed healer': {
    effects: [{ name: 'Blessed Healer', source: { kind: 'feature', name: 'Blessed Healer' }, modifiers: [{ kind: 'spellMod', mod: { do: 'heal', flat: 2, plusSpellLevel: true, to: 'caster' } }] }],
  },
  // Supreme Healing (Life Domain, 17th level): the dice of a healing spell are the highest number.
  'subclass:life domain:supreme healing': {
    effects: [{ name: 'Supreme Healing', source: { kind: 'feature', name: 'Supreme Healing' }, modifiers: [{ kind: 'spellMod', mod: { do: 'maximize', on: 'healing' } }] }],
  },
  // Dragon Wings (Draconic Bloodline, 14th level): "a flying speed equal to your current speed" while the wings are out, which "you can't
  // manifest ... while wearing armor unless the armor is made to accommodate them" (such armor is the player's to tell). Sprouting and
  // dismissing them is a bonus action: the feature's effect switch.
  'subclass:draconic bloodline:dragon wings': {
    effects: [{ name: 'Dragon Wings', source: { kind: 'feature', name: 'Dragon Wings' }, modifiers: [{ kind: 'set', target: 'speed.fly', value: 0, asWalk: true, when: ['noBodyArmor'] }] }],
  },
  // Draconic Presence (Draconic Bloodline, 18th level): an action and 5 sorcery points, an aura of awe or fear 60 feet about you. "For 1 minute or
  // until you lose your concentration (as if you were casting a concentration spell), each hostile creature that starts its turn in this
  // aura must succeed on a Wisdom saving throw or be charmed (if you chose awe) or frightened (if you chose fear) until the aura ends. A
  // creature that succeeds on this saving throw is immune to your aura for 24 hours."
  'subclass:draconic bloodline:draconic presence': { effects: [presence('Awe', 'charmed'), presence('Fear', 'frightened')] },
  // Elemental Affinity (Draconic Bloodline, 6th level): the Charisma modifier on one damage roll of a spell of the ancestry's damage type.
  // The type is read from a listed "Dragon Ancestor (Red)" or "Elemental Affinity (Fire)"; without one the bonus is not counted. A sorcery
  // point buys resistance to that type for 1 hour, with the spell and for no action of its own.
  'subclass:draconic bloodline:elemental affinity': {
    effects: [{
      name: 'Elemental Affinity', source: { kind: 'feature', name: 'Elemental Affinity' }, tone: 'beneficial',
      state: { key: 'elemental-affinity', duration: { rounds: 600 }, cost: { from: ['Sorcery Points', 'Font of Magic'], amount: 1 } },
      modifiers: [
        { kind: 'spellMod', mod: { do: 'damage', amount: { ability: 'cha' }, type: 'ancestry' } },
        { kind: 'resist', damage: [], ofAncestry: true, level: 'resistance', when: ['state:elemental-affinity'] },
      ],
    }],
  },
  // Potent Cantrip (School of Evocation, 6th level): a creature that makes its save against any cantrip of the wizard takes half its damage, "but suffers no additional effect".
  'subclass:school of evocation:potent cantrip': {
    effects: [{ name: 'Potent Cantrip', source: { kind: 'feature', name: 'Potent Cantrip' }, modifiers: [{ kind: 'spellMod', mod: { do: 'saveHalf', cantrip: true } }] }],
  },
  // Empowered Evocation (School of Evocation, 10th level): the Intelligence modifier on one damage roll of a wizard evocation spell.
  'subclass:school of evocation:empowered evocation': {
    effects: [{ name: 'Empowered Evocation', source: { kind: 'feature', name: 'Empowered Evocation' }, modifiers: [{ kind: 'spellMod', mod: { do: 'damage', amount: { ability: 'int' }, school: 'Evocation', list: 'Wizard' } }] }],
  },
  // Improved Critical (Champion, 3rd level): weapon attacks score a critical hit on a roll of 19 or 20.
  'subclass:champion:improved critical': {
    effects: [{ name: 'Improved Critical', source: { kind: 'feature', name: 'Improved Critical' }, modifiers: [{ kind: 'critRange', min: 19 }] }],
  },
  // Superior Critical (Champion, 15th level): weapon attacks score a critical hit on a roll of 18-20.
  'subclass:champion:superior critical': {
    effects: [{ name: 'Superior Critical', source: { kind: 'feature', name: 'Superior Critical' }, modifiers: [{ kind: 'critRange', min: 18 }] }],
  },
  // Mindless Rage (Path of the Berserker, 6th level): can't be charmed or frightened while raging.
  // shortcut: the condition is not set while raging; one held as the rage starts is the table's to suspend until it ends.
  'subclass:path of the berserker:mindless rage': {
    effects: [{
      name: 'Mindless Rage', source: { kind: 'feature', name: 'Mindless Rage' },
      modifiers: [{ kind: 'conditionImmunity', conditions: ['charmed', 'frightened'], when: ['state:rage'] }],
    }],
  },
  // Intimidating Presence (Path of the Berserker, 10th level): an action, one creature within 30 feet that can see or hear the berserker, Wisdom
  // against 8 + proficiency bonus + Charisma modifier; frightened until the end of the berserker's next turn, an action on a later turn extends it,
  // over where it ends its turn out of line of sight or more than 60 feet away. One that succeeds is safe from it for 24 hours.
  'subclass:path of the berserker:intimidating presence': {
    effects: [{
      name: 'Intimidating Presence', source: { kind: 'feature', name: 'Intimidating Presence' },
      modifiers: [{
        kind: 'saveAttack', area: { shape: 'one', feet: 30 }, ability: 'wis', dc: { sum: [8, { proficiency: true }, { ability: 'cha' }] },
        condition: { gives: 'frightened', rounds: 1, untilTurnEnd: true, endsApart: { feet: 60, outOfSight: true }, extend: true },
        senses: 'seeOrHear', immuneRounds: 14400, action: 'action', atWill: true,
      }],
    }],
  },
  // Retaliation (Path of the Berserker, 14th level): "When you take damage from a creature that is within 5 feet of you, you can use your
  // reaction to make a melee weapon attack against that creature."
  'subclass:path of the berserker:retaliation': {
    effects: [{ name: 'Retaliation', source: { kind: 'feature', name: 'Retaliation' }, modifiers: [{ kind: 'reaction', reaction: { on: 'damaged', do: 'attack', feet: 5 } }] }],
  },
  // Remarkable Athlete (Champion, 7th level): half the proficiency bonus, rounded up, on Strength, Dexterity and Constitution checks without it.
  'subclass:champion:remarkable athlete': {
    effects: [{
      name: 'Remarkable Athlete',
      source: { kind: 'feature', name: 'Remarkable Athlete' },
      modifiers: [{ kind: 'proficiency', what: 'skill', key: 'str', level: 'halfUp' }, { kind: 'proficiency', what: 'skill', key: 'dex', level: 'halfUp' }, { kind: 'proficiency', what: 'skill', key: 'con', level: 'halfUp' }],
    }],
  },
  // Additional Magical Secrets (College of Lore, 6th level): two spells from any class, not counted against the bard spells known.
  'subclass:college of lore:additional magical secrets': { learn: { pick: { count: 2, level: 9, castable: true } } },
  // Cutting Words (College of Lore, 3rd level): a Bardic Inspiration die taken off another creature's attack roll, ability check or damage roll, for a use of Bardic Inspiration.
  'subclass:college of lore:cutting words': {
    die: { do: 'reduce', on: ['attack', 'check', 'damage'], die: BARDIC_DIE, whose: 'other', from: 'Bardic Inspiration' },
  },
  // Peerless Skill (College of Lore, 14th level): a Bardic Inspiration die added to your own ability check, for a use of Bardic Inspiration.
  'subclass:college of lore:peerless skill': {
    die: { do: 'add', on: ['check'], die: BARDIC_DIE, whose: 'own', from: 'Bardic Inspiration' },
  },
  // Dark One's Blessing (The Fiend, 1st level): reducing a hostile creature to 0 hit points gives temporary hit points equal to the
  // Charisma modifier + warlock level (minimum of 1). Run by the server where it can name the warlock as the attacker (services/featureKill.ts).
  "subclass:*:dark one's blessing": {
    effects: [{
      name: "Dark One's Blessing",
      source: { kind: 'feature', name: "Dark One's Blessing" },
      modifiers: [{ kind: 'kill', hook: { do: 'tempHp', amount: { sum: [{ ability: 'cha' }, { class: 'warlock' }] }, min: 1, hostile: true } }],
    }],
  },
  // Dark One's Own Luck (The Fiend, 6th level): a d10 added to an ability check or a saving throw, once until a short or long rest. Under any subclass name, as the SRD's is "Fiend".
  "subclass:*:dark one's own luck": {
    uses: { max: 1, recharge: 'short' },
    die: { do: 'add', on: ['check', 'save'], die: 10, whose: 'own' },
  },
  // Hurl Through Hell (The Fiend, 14th level): on a hit of any attack, once until a long rest: the creature disappears and hurtles through a
  // nightmare landscape. At the end of the warlock's next turn it returns "to the space it previously occupied, or the nearest unoccupied
  // space", and takes 10d10 psychic damage if it is no fiend. Gone, it is shown as incapacitated.
  'subclass:*:hurl through hell': {
    uses: { max: 1, recharge: 'long' },
    effects: [{
      name: 'Hurl Through Hell', source: { kind: 'feature', name: 'Hurl Through Hell' }, modifiers: [],
      trigger: {
        on: 'hit', cost: { from: 'Hurl Through Hell' }, action: { modifiers: [{ kind: 'condition', condition: 'incapacitated', gone: true }] }, duration: { rounds: 2 },
        hooks: [
          { at: 'turnEnd', of: 'source', last: true, notOn: ['fiend'], action: { damage: { count: 10, sides: 10 }, type: 'psychic' } },
          { at: 'turnEnd', of: 'source', last: true, action: { prompt: 'it is gone until now: it returns to the space it left, or the nearest free one' } },
          { at: 'turnEnd', of: 'source', action: { end: true } },
        ],
      },
    }],
  },
  // Fiendish Resilience (The Fiend, 10th level): "you can choose one damage type when you finish a short or long rest. You gain resistance
  // to that damage type until you choose a different one with this feature. Damage from magical weapons or silver weapons ignores this resistance."
  'subclass:*:fiendish resilience': {
    choice: { name: 'Fiendish Resilience', count: 1, swap: 'shortRest', options: DAMAGE_TYPES.map((type) => ({ name: type[0].toUpperCase() + type.slice(1) })), write: 'suffix' },
    effects: [{ name: 'Fiendish Resilience', source: { kind: 'feature', name: 'Fiendish Resilience' }, modifiers: [{ kind: 'resist', damage: [], ofPick: true, level: 'resistance', notMagicWeapons: true }] }],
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
  // Land's Stride (Circle of the Land, 6th level): the ranger's.
  "subclass:circle of the land:land's stride": { effects: LANDS_STRIDE },
  // Nature's Ward (Circle of the Land, 10th level): "immune to poison and disease": poison damage, the poisoned condition and disease.
  // "You can't be charmed or frightened by elementals or fey" besides.
  "subclass:circle of the land:nature's ward": {
    effects: [{ name: "Nature's Ward", source: { kind: 'feature', name: "Nature's Ward" }, modifiers: [{ kind: 'resist', damage: ['poison'], level: 'immunity' }, { kind: 'conditionImmunity', conditions: ['poisoned', 'disease'] }, { kind: 'conditionImmunity', conditions: ['charmed', 'frightened'], by: ['elemental', 'fey'] }] }],
  },
  // Nature's Sanctuary (Circle of the Land, 14th level): "When a beast or plant creature attacks you, that creature must make a Wisdom saving
  // throw against your druid spell save DC. On a failed save, the creature must choose a different target, or the attack automatically
  // misses. On a successful save, the creature is immune to this effect for 24 hours."
  "subclass:circle of the land:nature's sanctuary": {
    effects: [{ name: "Nature's Sanctuary", source: { kind: 'feature', name: "Nature's Sanctuary" }, modifiers: [{ kind: 'ward', ability: 'wis', dc: 'spellDC', class: 'druid', by: ['beast', 'plant'], immuneRounds: 14400 }] }],
  },
  // Survivor (Champion, 18th level): 5 + Constitution modifier at the start of each of your turns, "if you have no more than half of your hit points left", not at 0.
  'subclass:champion:survivor': {
    effects: [{ name: 'Survivor', source: { kind: 'feature', name: 'Survivor' }, modifiers: [{ kind: 'turn', hook: { at: 'turnStart', do: 'heal', amount: { sum: [5, { ability: 'con' }] }, atMostHalf: true } }] }],
  },
  // Steel Will (Defensive Tactics, Hunter, 7th level): "advantage on saving throws against being frightened". Listed as "Defensive Tactics: Steel Will".
  'subclass:hunter:steel will': {
    effects: [{ name: 'Steel Will', source: { kind: 'feature', name: 'Steel Will' }, modifiers: [{ kind: 'roll', on: { kind: 'save' }, mode: 'adv', when: ['vsFrightened'] }] }],
  },
  // Escape the Horde (Defensive Tactics, Hunter, 7th level): "Opportunity attacks against you are made with disadvantage." Listed as Steel Will is.
  'subclass:hunter:escape the horde': {
    effects: [{ name: 'Escape the Horde', source: { kind: 'feature', name: 'Escape the Horde' }, modifiers: [{ kind: 'opportunity', rule: { do: 'hindered' } }] }],
  },
  // Multiattack Defense (Defensive Tactics, Hunter, 7th level): "When a creature hits you with an attack, you gain a +4 bonus to AC against all subsequent attacks made by that creature for the rest of the turn."
  'subclass:hunter:multiattack defense': {
    effects: [{ name: 'Multiattack Defense', source: { kind: 'feature', name: 'Multiattack Defense' }, modifiers: [{ kind: 'knack', does: 'guardAfterHit' }] }],
  },
  // Uncanny Dodge (Superior Hunter's Defense, Hunter, 15th level): the rogue's. Listed as Steel Will is. Evasion, another of the three, is had by its name (services/combatEvents.ts).
  'subclass:hunter:uncanny dodge': { effects: UNCANNY_DODGE },
  // Stand Against the Tide (Superior Hunter's Defense, Hunter, 15th level): "When a hostile creature misses you with a melee attack, you can use
  // your reaction to force that creature to repeat the same attack against another creature (other than itself) of your choice." Listed as Steel Will is.
  'subclass:hunter:stand against the tide': {
    effects: [{ name: 'Stand Against the Tide', source: { kind: 'feature', name: 'Stand Against the Tide' }, modifiers: [{ kind: 'reaction', reaction: { on: 'missed', do: 'redirect', attack: 'melee' } }] }],
  },
  // Multiattack (Hunter, 11th level), listed as Steel Will is. Whirlwind Attack: "You can use your action to make a melee attack against any
  // number of creatures within 5 feet of you, with a separate attack roll for each target."
  'subclass:hunter:whirlwind attack': {
    effects: [{ name: 'Whirlwind Attack', source: { kind: 'feature', name: 'Whirlwind Attack' }, modifiers: [{ kind: 'attackOption', on: 'melee', sweep: { ofSelf: 5 } }] }],
  },
  // Volley: "a ranged attack against any number of creatures within 10 feet of a point you can see within your weapon's range", with
  // ammunition for each target and a separate attack roll for each. The point is nobody's to name: the targets must lie near enough to have one.
  'subclass:hunter:volley': {
    effects: [{ name: 'Volley', source: { kind: 'feature', name: 'Volley' }, modifiers: [{ kind: 'attackOption', on: 'ranged', sweep: { ofPoint: 10 } }] }],
  },
  // Colossus Slayer (Hunter's Prey, Hunter, 3rd level): 1d8 once a turn against a creature below its hit point maximum. Listed as "Hunter's Prey: Colossus Slayer", the way a Fighting Style is.
  'subclass:hunter:colossus slayer': { rider: { dice: { count: 1, sides: 8 }, oncePer: 'turn', needs: ['hurt'] } },
  // Horde Breaker (the same choice): "Once on each of your turns when you make a weapon attack, you can make another attack with the same
  // weapon against a different creature that is within 5 feet of the original target and within range of your weapon."
  'subclass:hunter:horde breaker': {
    effects: [{ name: 'Horde Breaker', source: { kind: 'feature', name: 'Horde Breaker' }, modifiers: [{ kind: 'extraAttack', after: 'nearTarget' }] }],
  },
  // Open Hand Technique (Way of the Open Hand, 3rd level): "Whenever you hit a creature with one of the attacks granted by your Flurry of
  // Blows, you can impose one of the following effects on that target": prone, a push of up to 15 feet, or no reactions until the end of the monk's next turn.
  'subclass:way of the open hand:open hand technique': {
    effects: [
      openHand('Prone', { save: { ability: 'dex', dc: KI_DC }, action: { modifiers: [{ kind: 'condition', condition: 'prone' }] } }),
      openHand('Push 15 ft', { save: { ability: 'str', dc: KI_DC }, action: { push: 15 } }),
      openHand('No reactions', { action: { modifiers: [{ kind: 'noReactions' }] }, duration: { rounds: 2 }, hooks: [{ at: 'turnEnd', of: 'source', action: { end: true } }] }),
    ],
  },
  // Tranquility (Way of the Open Hand, 11th level): "At the end of a long rest, you gain the effect of a sanctuary spell that lasts until the
  // start of your next long rest (the spell can end early as normal)", its DC 8 + Wisdom modifier + proficiency bonus. Switched on by hand, once until a long rest.
  'subclass:way of the open hand:tranquility': {
    uses: { max: 1, recharge: 'long' },
    effects: [{
      name: 'Tranquility', source: { kind: 'feature', name: 'Tranquility' }, tone: 'beneficial',
      state: { key: 'tranquility', duration: { until: 'long' }, ends: ['harming'] },
      modifiers: [{ kind: 'ward', ability: 'wis', dc: KI_DC, spells: true, when: ['state:tranquility'] }],
    }],
  },
  // Wholeness of Body (Way of the Open Hand, 6th level): an action, one use until a long rest: three times the monk level in hit points back (heal.ts).
  'subclass:way of the open hand:wholeness of body': {
    uses: { max: 1, recharge: 'long' },
    effects: [{ name: 'Wholeness of Body', source: { kind: 'feature', name: 'Wholeness of Body' }, modifiers: [{ kind: 'heal', amount: { class: 'monk', times: 3 }, to: 'self', action: 'action' }] }],
  },
  // Quivering Palm (Way of the Open Hand, 17th level): "When you hit a creature with an unarmed strike, you can spend 3 ki points to start these
  // imperceptible vibrations, which last for a number of days equal to your monk level. The vibrations are harmless unless you use your action
  // to end them. To do so, you and the target must be on the same plane of existence. When you use this action, the creature must make a
  // Constitution saving throw. If it fails, it is reduced to 0 hit points. If it succeeds, it takes 10d10 necrotic damage. You can have only one
  // creature under the effect of this feature at a time." Ending them harmlessly is taking the effect off by hand.
  'subclass:way of the open hand:quivering palm': {
    effects: [{
      name: 'Quivering Palm', source: { kind: 'feature', name: 'Quivering Palm' },
      modifiers: [{ kind: 'saveAttack', area: { shape: 'one', feet: 500 }, ability: 'con', dc: KI_DC, damage: { dice: { count: 10, sides: 10 }, type: 'necrotic' }, marked: true, toZero: true, action: 'action', atWill: true }],
      trigger: { on: 'hit', melee: true, weapon: 'Unarmed Strike', cost: { from: ['Ki', 'Ki Points'], amount: 3 }, action: { modifiers: [] }, mark: { days: { class: 'monk' } } },
    }],
  },
  // Fast Hands (Thief, 3rd level): "You can use the bonus action granted by your Cunning Action to make a Dexterity (Sleight of Hand) check,
  // use your thieves' tools to disarm a trap or open a lock, or take the Use an Object action."
  'subclass:thief:fast hands': {
    effects: [{ name: 'Fast Hands', source: { kind: 'feature', name: 'Fast Hands' }, modifiers: [{ kind: 'bonusAction', does: ['useObject', 'sleightOfHand', 'thievesTools'] }] }],
  },
  // Second-Story Work (Thief, 3rd level): "climbing no longer costs you extra movement", as a climbing speed equal to the walking speed.
  // The running jump's extra feet (the Dexterity modifier) are the player's to add.
  'subclass:thief:second-story work': {
    effects: [{ name: 'Second-Story Work', source: { kind: 'feature', name: 'Second-Story Work' }, modifiers: [{ kind: 'set', target: 'speed.climb', value: 0, asWalk: true }] }],
  },
  // Supreme Sneak (Thief, 9th level): advantage on a Stealth check if you move no more than half your speed.
  'subclass:thief:supreme sneak': {
    effects: [{ name: 'Supreme Sneak', source: { kind: 'feature', name: 'Supreme Sneak' }, modifiers: [{ kind: 'roll', on: { kind: 'check', ability: 'dex', skill: 'stealth' }, mode: 'adv', when: ['movedHalfSpeed'] }] }],
  },
  // Thief's Reflexes (Thief, 17th level): two turns in the first round, "your second turn at your initiative minus 10", not while surprised. Said where the combat starts.
  "subclass:thief:thief's reflexes": {
    effects: [{ name: "Thief's Reflexes", source: { kind: 'feature', name: "Thief's Reflexes" }, modifiers: [{ kind: 'turn', hook: { at: 'combatStart', do: 'prompt', text: 'take a second turn in the first round, at your initiative minus 10, unless you are surprised. The initiative order does this' } }] }],
  },
};
