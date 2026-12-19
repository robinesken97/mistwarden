// Added for Mistwarden on 2026-12-13. Duplicated directory: see model.ts.
/**
 * What an SRD 5.1 spell does, as an effect to put on its targets
 * (`effect.apply`). Keyed by the spell's lower-case name. SRD names only: this
 * is a public repository, a book's spells belong to an instance's data.
 * Only spells with a mechanic the effect model carries are listed.
 *
 * A higher slot scales an effect by its `upcast` (upcast.ts castSpellEffect):
 * False Life's +5 per slot level above 1st, Aid's +5 per slot level above 2nd,
 * Branding Smite's +1d6 per slot level above 2nd, Spiritual Weapon's +1d8 per
 * two slot levels above 2nd, Hunter's Mark's longer duration. More targets for
 * a higher slot (Bane, Bless, Heroism) are the caster's to pick. Aid's +5 to
 * current hit points on the cast is the caster's to heal by hand (only the
 * maximum is read through). The temporary hit points an effect granted go
 * when it ends, while they are still its own (tempHp.ts tempHpAfterEffectEnds,
 * services/effects.ts).
 *
 * An instance's own spell mappings (the FeatureMapping table, kind `spell`)
 * come before this table (spellEffectFor): that is where a book's spells go.
 */

import { DAMAGE_TYPES, type AbilityKey, type DamageType, type Effect, type Modifier } from './model';
import { baseFeatureName, type FeatureMapping } from './srdFeatures';
import { castSpellEffect } from './upcast';

/** "Resistance to one damage type of your choice: acid, cold, fire, lightning, or thunder": one effect per choice, named "Protection from Energy (fire)". */
const ENERGY_TYPES: readonly DamageType[] = ['acid', 'cold', 'fire', 'lightning', 'thunder'];
const protectionFromEnergy = (type: DamageType): Effect => ({
  name: `Protection from Energy (${type})`, source: { kind: 'spell', name: 'Protection from Energy' }, duration: { rounds: 600 }, concentration: true,
  modifiers: [{ kind: 'resist', damage: [type], level: 'resistance' }],
});

/**
 * Enhance Ability: "Choose one of the following effects", each advantage on one ability's checks (its skills and, for Dexterity,
 * initiative too), named "Enhance Ability (Cat's Grace)". Up to 1 hour, concentration; more targets for a higher slot are the caster's to pick.
 * Bear's Endurance: also "2d6 temporary hit points, which are lost when the spell ends". Bull's Strength: also "carrying capacity doubles"
 * (`carry` 1: one size larger). Cat's Grace's "no damage from falling 20 feet or less" is the player's to tell.
 */
const ENHANCEMENTS: ReadonlyArray<{ name: string; ability: AbilityKey; extra?: Modifier[] }> = [
  { name: "Bear's Endurance", ability: 'con', extra: [{ kind: 'tempHp', dice: { count: 2, sides: 6 } }] },
  { name: "Bull's Strength", ability: 'str', extra: [{ kind: 'bonus', target: 'carry', amount: 1 }] },
  { name: "Cat's Grace", ability: 'dex' },
  { name: "Eagle's Splendor", ability: 'cha' },
  { name: "Fox's Cunning", ability: 'int' },
  { name: "Owl's Wisdom", ability: 'wis' },
];
const enhanceAbility = ({ name, ability, extra = [] }: (typeof ENHANCEMENTS)[number]): Effect => ({
  name: `Enhance Ability (${name})`, source: { kind: 'spell', name: 'Enhance Ability' }, duration: { rounds: 600 }, concentration: true,
  modifiers: [{ kind: 'roll', on: { kind: 'check', ability }, mode: 'adv' }, ...extra],
});

/**
 * Enlarge/Reduce on a willing creature (an unwilling one's Constitution save is the save-outcome package's), named "Enlarge/Reduce (enlarge)".
 * Enlarge: "advantage on Strength checks and Strength saving throws", and "attacks with them deal 1d4 extra damage" (a rider: the weapon's own type).
 * Reduce: "disadvantage on Strength checks and Strength saving throws"; its "1d4 less damage" (not below 1) is the player's to take,
 * as a damage die taken off an attack is not read yet. The size change is the token's. Up to 1 minute, concentration.
 */
const SIZE_CHANGES = ['enlarge', 'reduce'] as const;
const enlargeReduce = (change: (typeof SIZE_CHANGES)[number]): Effect => {
  const mode = change === 'enlarge' ? 'adv' : 'dis';
  return {
    name: `Enlarge/Reduce (${change})`, source: { kind: 'spell', name: 'Enlarge/Reduce' }, duration: { rounds: 10 }, concentration: true,
    tone: change === 'enlarge' ? 'beneficial' : 'harmful',
    modifiers: [
      { kind: 'roll', on: { kind: 'check', ability: 'str' }, mode },
      { kind: 'roll', on: { kind: 'save', ability: 'str' }, mode },
      ...(change === 'enlarge' ? [{ kind: 'rider' as const, rider: { dice: { count: 1, sides: 4 } } }] : []),
    ],
  };
};

const SRD_SPELL_EFFECTS: Readonly<Record<string, Effect>> = {
  ...Object.fromEntries(ENERGY_TYPES.map((type) => [`protection from energy (${type})`, protectionFromEnergy(type)])),
  ...Object.fromEntries(ENHANCEMENTS.map((e) => [`enhance ability (${e.name.toLowerCase()})`, enhanceAbility(e)])),
  ...Object.fromEntries(SIZE_CHANGES.map((change) => [`enlarge/reduce (${change})`, enlargeReduce(change)])),
  // "1d4 + 4 temporary hit points for the duration" (1 hour).
  'false life': {
    name: 'False Life', source: { kind: 'spell', name: 'False Life' }, duration: { rounds: 600 },
    modifiers: [{ kind: 'tempHp', amount: 4, dice: { count: 1, sides: 4 } }],
    upcast: { base: 1, amount: 5 },
  },
  // "Immune to psychic damage ... and the charmed condition" for 24 hours.
  'mind blank': {
    name: 'Mind Blank', source: { kind: 'spell', name: 'Mind Blank' }, duration: { rounds: 14400 },
    modifiers: [{ kind: 'resist', damage: ['psychic'], level: 'immunity' }, { kind: 'conditionImmunity', conditions: ['charmed'] }],
  },
  // "Resistance to poison damage" for 1 hour (its advantage on saves against being poisoned is the player's to tell).
  'protection from poison': {
    name: 'Protection from Poison', source: { kind: 'spell', name: 'Protection from Poison' }, duration: { rounds: 600 },
    modifiers: [{ kind: 'resist', damage: ['poison'], level: 'resistance' }],
  },
  // "Resistance to nonmagical bludgeoning, piercing, and slashing damage", up to 1 hour, concentration.
  stoneskin: {
    name: 'Stoneskin', source: { kind: 'spell', name: 'Stoneskin' }, duration: { rounds: 600 }, concentration: true,
    modifiers: [{ kind: 'resist', damage: ['bludgeoning', 'piercing', 'slashing'], level: 'resistance', nonmagical: true }],
  },
  // Immune to being frightened, and "temporary hit points equal to your spellcasting ability modifier at the start of each of its turns"
  // (Charisma on both of the spell's lists, Bard and Paladin). Up to 1 minute, concentration.
  heroism: {
    name: 'Heroism', source: { kind: 'spell', name: 'Heroism' }, duration: { rounds: 10 }, concentration: true,
    modifiers: [{ kind: 'conditionImmunity', conditions: ['frightened'] }],
    hooks: [{ at: 'turnStart', of: 'target', action: { tempHp: { ability: 'cha' } } }],
  },
  // "Roll a d20 at the end of each of your turns": only said. Up to 1 minute.
  blink: {
    name: 'Blink', source: { kind: 'spell', name: 'Blink' }, duration: { rounds: 10 },
    modifiers: [],
    hooks: [{ at: 'turnEnd', of: 'target', action: { prompt: 'roll a d20. On 11 or higher you vanish to the Ethereal Plane and return at the start of your next turn' } }],
  },
  // "If at the end of your turn the bead has not yet detonated, the damage increases by 1d6" (base 12d6): only said. Up to 1 minute, concentration; put it on the caster.
  'delayed blast fireball': {
    name: 'Delayed Blast Fireball', source: { kind: 'spell', name: 'Delayed Blast Fireball' }, duration: { rounds: 10 }, concentration: true,
    modifiers: [],
    hooks: [{ at: 'turnEnd', of: 'source', action: { prompt: 'if the bead has not detonated, its damage grows by 1d6 (12d6 to start)' } }],
  },
  // "Regains 1 hit point at the start of each of its turns" for 1 hour (the 4d8 + 15 on the cast, and the limbs, are the caster's to roll and tell).
  regenerate: {
    name: 'Regenerate', source: { kind: 'spell', name: 'Regenerate' }, duration: { rounds: 600 },
    modifiers: [],
    hooks: [{ at: 'turnStart', of: 'target', action: { heal: 1 } }],
  },
  // "You take 1d4 + 1 turns in a row": only said, at the end of the caster's turn. Put it on the caster, on the clock of the caster's token.
  'time stop': {
    name: 'Time Stop', source: { kind: 'spell', name: 'Time Stop' }, duration: { rounds: 1 },
    modifiers: [],
    hooks: [{ at: 'turnEnd', of: 'target', action: { prompt: 'take 1d4 + 1 turns in a row, with no other creature acting. The spell ends if an action or effect of yours affects another creature or an object someone else carries, or you move more than 1,000 feet from where you cast it' } }],
  },
  // "Hit point maximum and current hit points increase by 5" for 8 hours: the maximum is read through (hitPoints.ts hitPointsWithMaxBonus).
  aid: {
    name: 'Aid', source: { kind: 'spell', name: 'Aid' }, duration: { rounds: 4800 },
    modifiers: [{ kind: 'bonus', target: 'hpMax', amount: 5 }],
    upcast: { base: 2, amount: 5 },
  },
  // "Roll a d4 and add the number rolled to the attack roll or saving throw". Up to 1 minute, concentration.
  bless: {
    name: 'Bless', source: { kind: 'spell', name: 'Bless' }, duration: { rounds: 10 }, concentration: true,
    modifiers: [{ kind: 'bonus', target: 'attack.all', dice: { count: 1, sides: 4 } }, { kind: 'bonus', target: 'save.all', dice: { count: 1, sides: 4 } }],
  },
  // "Darkvision out to a range of 60 feet" for 8 hours: the token's sight while it lasts.
  darkvision: {
    name: 'Darkvision', source: { kind: 'spell', name: 'Darkvision' }, duration: { rounds: 4800 },
    modifiers: [{ kind: 'sense', sense: 'darkvision', feet: 60 }],
  },
  // "Speed is doubled, it gains a +2 bonus to AC, it has advantage on Dexterity saving throws". Up to 1 minute, concentration. Its extra action is the player's to take.
  // "When the spell ends, the target can't move or take actions until after its next turn": the lethargy, its end hook.
  haste: {
    name: 'Haste', source: { kind: 'spell', name: 'Haste' }, duration: { rounds: 10 }, concentration: true, tone: 'beneficial',
    modifiers: [{ kind: 'speedScale', factor: 2 }, { kind: 'bonus', target: 'ac', amount: 2 }, { kind: 'roll', on: { kind: 'save', ability: 'dex' }, mode: 'adv' }],
    onEnd: {
      // Two rounds on the creature's own clock: it ends as the turn after its next one starts.
      name: 'Haste (lethargy)', source: { kind: 'spell', name: 'Haste' }, duration: { rounds: 2 }, tone: 'harmful',
      modifiers: [{ kind: 'speedScale', factor: 0 }],
      hooks: [{ at: 'turnStart', of: 'target', action: { prompt: 'Haste\'s lethargy: you can\'t move or take actions this turn' } }],
    },
  },
  // "Speed is halved, it takes a -2 penalty to AC and Dexterity saving throws, and it can't use reactions", one action or bonus action
  // and one attack a turn; "at the end of each of its turns, the target can make another Wisdom saving throw". Up to 1 minute, concentration.
  slow: {
    name: 'Slow', source: { kind: 'spell', name: 'Slow' }, duration: { rounds: 10 }, concentration: true, tone: 'harmful',
    modifiers: [{ kind: 'speedScale', factor: 0.5 }, { kind: 'bonus', target: 'ac', amount: -2 }, { kind: 'bonus', target: 'save.dex', amount: -2 }],
    hooks: [
      { at: 'turnStart', of: 'target', action: { prompt: 'Slow: no reactions; an action or a bonus action, not both; one attack at most. A spell with a casting time of 1 action works only on a d20 of 11 or higher (cast next turn)' } },
      { at: 'turnEnd', of: 'target', action: { save: { ability: 'wis', dc: 'sourceSpellDC' }, onSuccess: 'end' } },
    ],
  },
  // "Roll a d4 and subtract the number rolled from the attack roll or saving throw". Up to 1 minute, concentration.
  bane: {
    name: 'Bane', source: { kind: 'spell', name: 'Bane' }, duration: { rounds: 10 }, concentration: true, tone: 'harmful',
    modifiers: [{ kind: 'minusDice', target: 'attack.all', dice: { count: 1, sides: 4 } }, { kind: 'minusDice', target: 'save.all', dice: { count: 1, sides: 4 } }],
  },
  // "The target's AC can't be less than 16, regardless of what kind of armor it is wearing". Up to 1 hour, concentration.
  barkskin: {
    name: 'Barkskin', source: { kind: 'spell', name: 'Barkskin' }, duration: { rounds: 600 }, concentration: true,
    modifiers: [{ kind: 'acFloor', value: 16 }],
  },
  // "Make a melee spell attack ... 1d8 + your spellcasting ability modifier" force, as a bonus action, for 1 minute; +1d8 for every two slot levels above 2nd.
  // Put it on the caster: an attack row of its own (attacks.ts deriveAttacks).
  // shortcut: an attack an effect gives reads one ability; Wisdom, as the spell is on the Cleric's list. Map it on the instance (kind spell) for another caster.
  'spiritual weapon': {
    name: 'Spiritual Weapon', source: { kind: 'spell', name: 'Spiritual Weapon' }, duration: { rounds: 10 },
    modifiers: [{ kind: 'attack', attack: { name: 'Spiritual Weapon', abilities: ['wis'], die: { count: 1, sides: 8 }, damageType: 'force' } }],
    upcast: { base: 2, every: 2, dice: 1 },
  },
  // "Speed increases by 10 feet" for 1 hour.
  longstrider: {
    name: 'Longstrider', source: { kind: 'spell', name: 'Longstrider' }, duration: { rounds: 600 },
    modifiers: [{ kind: 'bonus', target: 'speed.walk', amount: 10 }],
  },
  // "Base AC becomes 13 + its Dexterity modifier" while it wears no armor, for 8 hours.
  'mage armor': {
    name: 'Mage Armor', source: { kind: 'spell', name: 'Mage Armor' }, duration: { rounds: 4800 },
    modifiers: [{ kind: 'set', target: 'ac', value: 13, plusAbility: 'dex', ifHigher: true, when: ['noBodyArmor'] }],
  },
  // Riders: put on the caster, whose weapon attacks they add to (attacks.ts AttackRider).
  // "Extra 1d6 damage to the target whenever you hit it with a weapon attack". Up to 1 hour, concentration; the mark is the instance's markTargetId.
  "hunter's mark": {
    name: "Hunter's Mark", source: { kind: 'spell', name: "Hunter's Mark" }, duration: { rounds: 600 }, concentration: true,
    modifiers: [{ kind: 'rider', rider: { dice: { count: 1, sides: 6 }, onlyMarked: true } }],
    // "Up to 8 hours" with a 3rd- or 4th-level slot, "up to 24 hours" with a 5th-level slot or higher.
    upcast: { base: 1, rounds: [{ from: 3, rounds: 4800 }, { from: 5, rounds: 14400 }] },
  },
  // "Your weapon attacks deal an extra 1d4 radiant damage on a hit". Up to 1 minute, concentration.
  'divine favor': {
    name: 'Divine Favor', source: { kind: 'spell', name: 'Divine Favor' }, duration: { rounds: 10 }, concentration: true,
    modifiers: [{ kind: 'rider', rider: { dice: { count: 1, sides: 4 }, type: 'radiant' } }],
  },
  // "The next time you hit a creature with a weapon attack ... an extra 2d6 radiant damage". Up to 1 minute, concentration.
  // Spent on that hit, and the effect then ends (the table's choice; the target's light is the GM's to tell).
  'branding smite': {
    name: 'Branding Smite', source: { kind: 'spell', name: 'Branding Smite' }, duration: { rounds: 10 }, concentration: true,
    modifiers: [{ kind: 'rider', rider: { dice: { count: 2, sides: 6 }, type: 'radiant', oneHit: true } }],
    upcast: { base: 2, dice: 1 },
  },
  // Charmed while it lasts (Apply effect's condition). Dominate's hand-over of the creature is the ActiveEffect row's control (services/effectControl.ts), never here.
  // "Charmed by you" for 1 hour.
  'charm person': {
    name: 'Charm Person', source: { kind: 'spell', name: 'Charm Person' }, duration: { rounds: 600 },
    modifiers: [{ kind: 'condition', condition: 'charmed' }],
  },
  // Charmed, up to 1 minute (Beast, Person) or 1 hour (Monster), concentration.
  'dominate beast': {
    name: 'Dominate Beast', source: { kind: 'spell', name: 'Dominate Beast' }, duration: { rounds: 10 }, concentration: true,
    modifiers: [{ kind: 'condition', condition: 'charmed' }],
  },
  'dominate person': {
    name: 'Dominate Person', source: { kind: 'spell', name: 'Dominate Person' }, duration: { rounds: 10 }, concentration: true,
    modifiers: [{ kind: 'condition', condition: 'charmed' }],
  },
  'dominate monster': {
    name: 'Dominate Monster', source: { kind: 'spell', name: 'Dominate Monster' }, duration: { rounds: 600 }, concentration: true,
    modifiers: [{ kind: 'condition', condition: 'charmed' }],
  },
  // "+2 bonus to AC". Up to 10 minutes, concentration.
  'shield of faith': {
    name: 'Shield of Faith', source: { kind: 'spell', name: 'Shield of Faith' }, duration: { rounds: 100 }, concentration: true,
    modifiers: [{ kind: 'bonus', target: 'ac', amount: 2 }],
  },  // "Until the start of your next turn, you have a +5 bonus to AC, including against the triggering attack". One round on the caster's clock:
  // it ends as the caster's next turn starts. The reaction is the caster's to take; "no damage from magic missile" is the player's to tell.
  // As a reaction to a hit (reactions.ts), the +5 counts against the triggering attack too.
  shield: {
    name: 'Shield', source: { kind: 'spell', name: 'Shield' }, duration: { rounds: 1 },
    modifiers: [{ kind: 'bonus', target: 'ac', amount: 5 }, { kind: 'reaction', reaction: { on: 'hit', do: 'ac', amount: 5, rounds: 1 } }],
  },
  // "Becomes invisible until the spell ends". Up to 1 hour, concentration. "The spell ends for a target that attacks or casts a spell":
  // the player's to end. More targets for a higher slot are the caster's to pick.
  invisibility: {
    name: 'Invisibility', source: { kind: 'spell', name: 'Invisibility' }, duration: { rounds: 600 }, concentration: true, tone: 'beneficial',
    modifiers: [{ kind: 'condition', condition: 'invisible' }],
  },
  // "Becomes invisible until the spell ends", and it does not end on an attack. Up to 1 minute, concentration.
  'greater invisibility': {
    name: 'Greater Invisibility', source: { kind: 'spell', name: 'Greater Invisibility' }, duration: { rounds: 10 }, concentration: true, tone: 'beneficial',
    modifiers: [{ kind: 'condition', condition: 'invisible' }],
  },
  // "Any creature has disadvantage on attack rolls against you". Up to 1 minute, concentration. An attacker that doesn't rely on sight
  // (blindsight) or sees through illusions (truesight) is immune: the table's to tell.
  blur: {
    name: 'Blur', source: { kind: 'spell', name: 'Blur' }, duration: { rounds: 10 }, concentration: true,
    modifiers: [{ kind: 'roll', on: { kind: 'attackAgainst' }, mode: 'dis' }],
  },
  // "Any creature who targets the warded creature with an attack or a harmful spell must first make a Wisdom saving throw": the attacker's
  // save, the table's to roll; a marker on the warded creature. "If the warded creature makes an attack or casts a spell that affects an
  // enemy creature, this spell ends": the player's to end. 1 minute.
  sanctuary: {
    name: 'Sanctuary', source: { kind: 'spell', name: 'Sanctuary' }, duration: { rounds: 10 }, tone: 'beneficial',
    modifiers: [],
  },
  // "A climbing speed equal to its walking speed". Up to 1 hour, concentration.
  'spider climb': {
    name: 'Spider Climb', source: { kind: 'spell', name: 'Spider Climb' }, duration: { rounds: 600 }, concentration: true, tone: 'beneficial',
    modifiers: [{ kind: 'set', target: 'speed.climb', value: 0, asWalk: true }],
  },
  // "The creature has truesight ... out to a range of 120 feet" for 1 hour.
  'true seeing': {
    name: 'True Seeing', source: { kind: 'spell', name: 'True Seeing' }, duration: { rounds: 600 },
    modifiers: [{ kind: 'sense', sense: 'truesight', feet: 120 }],
  },
  // "A flying speed of 60 feet for the duration". Up to 10 minutes, concentration. The fall when it ends is the table's; more targets for a higher slot are the caster's to pick.
  fly: {
    name: 'Fly', source: { kind: 'spell', name: 'Fly' }, duration: { rounds: 100 }, concentration: true, tone: 'beneficial',
    modifiers: [{ kind: 'set', target: 'speed.fly', value: 60 }],
  },
  // "Advantage on attack rolls, ability checks, and saving throws", and "other creatures have disadvantage on attack rolls against the target",
  // for 8 hours. "Can't be surprised" is the table's to tell.
  foresight: {
    name: 'Foresight', source: { kind: 'spell', name: 'Foresight' }, duration: { rounds: 4800 },
    modifiers: [
      { kind: 'roll', on: { kind: 'attack' }, mode: 'adv' },
      { kind: 'roll', on: { kind: 'check' }, mode: 'adv' },
      { kind: 'roll', on: { kind: 'save' }, mode: 'adv' },
      { kind: 'roll', on: { kind: 'attackAgainst' }, mode: 'dis' },
    ],
  },
  // "Advantage on Wisdom saving throws and death saving throws". Up to 1 minute, concentration. "Regains the maximum number of hit points
  // possible from any healing" is the healer's to count.
  'beacon of hope': {
    name: 'Beacon of Hope', source: { kind: 'spell', name: 'Beacon of Hope' }, duration: { rounds: 10 }, concentration: true,
    modifiers: [{ kind: 'roll', on: { kind: 'save', ability: 'wis' }, mode: 'adv' }, { kind: 'roll', on: { kind: 'death' }, mode: 'adv' }],
  },
  // "A +1 bonus to AC and saving throws, and it has resistance to all damage" while within 60 feet of the caster, for 1 hour.
  // The caster taking the same damage, and the end at 0 hit points or past 60 feet, are the table's.
  'warding bond': {
    name: 'Warding Bond', source: { kind: 'spell', name: 'Warding Bond' }, duration: { rounds: 600 },
    modifiers: [{ kind: 'bonus', target: 'ac', amount: 1 }, { kind: 'bonus', target: 'save.all', amount: 1 }, { kind: 'resist', damage: [...DAMAGE_TYPES], level: 'resistance' }],
  },
};

/** The names the table holds. */
export const SRD_SPELL_EFFECT_NAMES: readonly string[] = Object.keys(SRD_SPELL_EFFECTS);

/** The effect an SRD spell puts on its targets, as a fresh copy, or undefined for a spell the table lacks. */
export function srdSpellEffect(name: string): Effect | undefined {
  const effect = SRD_SPELL_EFFECTS[name.trim().toLowerCase()];
  return effect ? (JSON.parse(JSON.stringify(effect)) as Effect) : undefined;
}

/** One instance mapping row, as services/featureMappings.ts mappingRows gives it (resync.ts MappingRow). */
export interface SpellMappingRow { kind: string; owner: string; name: string; mapping: Pick<FeatureMapping, 'effects'> }

/**
 * The effect a spell puts on its targets, as cast with a slot of `slotLevel`
 * (upcast.ts): the instance's own mapping first (kind `spell`, key
 * `spell:*:<name>`, its first effect), then the SRD table; undefined for
 * neither. A fresh copy.
 */
export function spellEffectFor(name: string, rows: readonly SpellMappingRow[] = [], slotLevel?: number): Effect | undefined {
  const key = baseFeatureName(name);
  const own = rows.find((r) => r.kind === 'spell' && r.owner === '*' && r.name === key)?.mapping.effects?.[0];
  const effect = own ?? SRD_SPELL_EFFECTS[name.trim().toLowerCase()];
  return effect ? castSpellEffect(effect, slotLevel) : undefined;
}
