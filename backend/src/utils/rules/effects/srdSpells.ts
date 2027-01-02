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

import { DAMAGE_TYPES, SPEED_KINDS, type AbilityKey, type DamageType, type Effect, type Modifier } from './model';
import { LASTING_RESULTS } from './lastingResults';
import { baseFeatureName, type FeatureMapping } from './srdFeatures';
import { OTHERWORLDLY_WARD } from './srdFeatures.class';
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
 * as a damage die taken off an attack is not read yet. The size goes one category up or down. Up to 1 minute, concentration.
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
      { kind: 'size', steps: change === 'enlarge' ? 1 : -1 },
      ...(change === 'enlarge' ? [{ kind: 'rider' as const, rider: { dice: { count: 1, sides: 4 } } }] : []),
    ],
  };
};

/**
 * Blindness/Deafness: "You can blind or deafen a foe", named "Blindness/Deafness (blinded)". 1 minute, no concentration;
 * "at the end of each of its turns, the target can make a Constitution saving throw. On a success, the spell ends."
 * More targets for a higher slot are the caster's to pick.
 */
const SENSE_LOSSES = ['blinded', 'deafened'] as const;
const blindnessDeafness = (condition: (typeof SENSE_LOSSES)[number]): Effect => ({
  name: `Blindness/Deafness (${condition})`, source: { kind: 'spell', name: 'Blindness/Deafness' }, duration: { rounds: 10 }, tone: 'harmful',
  modifiers: [{ kind: 'condition', condition }],
  hooks: [{ at: 'turnEnd', of: 'target', action: { save: { ability: 'con', dc: 'sourceSpellDC' }, onSuccess: 'end' } }],
});

/**
 * Bestow Curse, its first option: disadvantage on checks and saves with one ability, named "Bestow Curse (Wisdom)".
 * Up to 1 minute, concentration; a 4th-level slot makes it 10 minutes, 5th 8 hours, 7th 24 hours (rounds upcast).
 * From a 5th-level slot it needs no concentration: the Apply effect dialog's switch. The 9th-level "until dispelled",
 * and the other options (disadvantage against the caster only, the wasted turn, the caster's extra 1d8 necrotic), are the table's.
 */
const CURSE_ABILITIES: ReadonlyArray<{ name: string; ability: AbilityKey }> = [
  { name: 'Strength', ability: 'str' }, { name: 'Dexterity', ability: 'dex' }, { name: 'Constitution', ability: 'con' },
  { name: 'Intelligence', ability: 'int' }, { name: 'Wisdom', ability: 'wis' }, { name: 'Charisma', ability: 'cha' },
];
const bestowCurse = ({ name, ability }: (typeof CURSE_ABILITIES)[number]): Effect => ({
  name: `Bestow Curse (${name})`, source: { kind: 'spell', name: 'Bestow Curse' }, duration: { rounds: 10 }, concentration: true, tone: 'harmful',
  modifiers: [{ kind: 'roll', on: { kind: 'check', ability }, mode: 'dis' }, { kind: 'roll', on: { kind: 'save', ability }, mode: 'dis' }],
  upcast: { base: 3, rounds: [{ from: 4, rounds: 100 }, { from: 5, rounds: 4800 }, { from: 7, rounds: 14400 }] },
});

/**
 * Fire Shield: "The warm shield grants you resistance to cold damage, and the chill shield grants you resistance to fire damage",
 * named "Fire Shield (warm)". 10 minutes, no concentration. The 2d8 back at a creature within 5 feet that hits with a melee
 * attack, and the light it sheds, are the table's.
 */
const FIRE_SHIELDS: ReadonlyArray<{ kind: 'warm' | 'chill'; resists: DamageType }> = [{ kind: 'warm', resists: 'cold' }, { kind: 'chill', resists: 'fire' }];
const fireShield = ({ kind, resists }: (typeof FIRE_SHIELDS)[number]): Effect => ({
  name: `Fire Shield (${kind})`, source: { kind: 'spell', name: 'Fire Shield' }, duration: { rounds: 100 }, tone: 'beneficial',
  modifiers: [{ kind: 'resist', damage: [resists], level: 'resistance' }],
});

/**
 * Contagion: one disease of the caster's choice for 7 days, named "Contagion (Filth Fever)". A Constitution save at the end of
 * each of the creature's turns: three successes end it, three failures end the saves. What the app cannot do itself is said as
 * its turn starts. It is a disease: who is immune to one does not get it (services/effects.ts), and what cures one ends it.
 */
const against = (ability: AbilityKey, kinds: ReadonlyArray<'check' | 'save' | 'attack'>): Modifier[] => kinds.map((kind) => ({ kind: 'roll', on: { kind, ability }, mode: 'dis' }));
const CONTAGIONS: ReadonlyArray<{ name: string; modifiers: Modifier[]; says?: string }> = [
  { name: 'Blinding Sickness', modifiers: [...against('wis', ['check', 'save']), { kind: 'condition', condition: 'blinded' }] },
  { name: 'Filth Fever', modifiers: against('str', ['check', 'save', 'attack']) },
  { name: 'Flesh Rot', modifiers: [...against('cha', ['check']), { kind: 'resist', damage: [...DAMAGE_TYPES], level: 'vulnerability' }] },
  { name: 'Mindfire', modifiers: against('int', ['check', 'save']), says: 'in a fight you act as under the Confusion spell' },
  { name: 'Seizure', modifiers: against('dex', ['check', 'save', 'attack']) },
  { name: 'Slimy Doom', modifiers: against('con', ['check', 'save']), says: 'whenever you take damage you are stunned until the end of your next turn' },
];
const contagion = ({ name, modifiers, says }: (typeof CONTAGIONS)[number]): Effect => ({
  name: `Contagion (${name})`, source: { kind: 'spell', name: 'Contagion' }, duration: { rounds: 7 * 14400 }, tone: 'harmful', modifiers,
  hooks: [
    { at: 'turnEnd', of: 'target', action: { save: { ability: 'con', dc: 'sourceSpellDC' }, onSuccess: 'end', tally: 3 } },
    ...(says ? [{ at: 'turnStart' as const, of: 'target' as const, action: { prompt: `${name}: ${says}` } }] : []),
  ],
});

/** "At the end of each of its turns, the target can make another <ability> saving throw. On a success, the spell ends": the repeat save. */
const saveEnds = (ability: AbilityKey): NonNullable<Effect['hooks']>[number] => ({ at: 'turnEnd', of: 'target', action: { save: { ability, dc: 'sourceSpellDC' }, onSuccess: 'end' } });
const said = (at: 'turnStart' | 'turnEnd', of: 'target' | 'source', prompt: string): NonNullable<Effect['hooks']>[number] => ({ at, of, action: { prompt } });

const SRD_SPELL_EFFECTS: Readonly<Record<string, Effect>> = {
  ...Object.fromEntries(ENERGY_TYPES.map((type) => [`protection from energy (${type})`, protectionFromEnergy(type)])),
  ...Object.fromEntries(ENHANCEMENTS.map((e) => [`enhance ability (${e.name.toLowerCase()})`, enhanceAbility(e)])),
  ...Object.fromEntries(SIZE_CHANGES.map((change) => [`enlarge/reduce (${change})`, enlargeReduce(change)])),
  ...Object.fromEntries(SENSE_LOSSES.map((c) => [`blindness/deafness (${c})`, blindnessDeafness(c)])),
  ...Object.fromEntries(CURSE_ABILITIES.map((c) => [`bestow curse (${c.name.toLowerCase()})`, bestowCurse(c)])),
  ...Object.fromEntries(CONTAGIONS.map((c) => [`contagion (${c.name.toLowerCase()})`, contagion(c)])),
  ...Object.fromEntries(FIRE_SHIELDS.map((f) => [`fire shield (${f.kind})`, fireShield(f)])),
  // Charmed for 30 days, a year with a 7th- or 8th-level slot, with a 9th-level one until a spell ends it (lasting.ts endsSpell).
  // The 5d10 psychic for acting against the command, once a day, is the GM's to call: `effect.defied` (services/spellResults.ts).
  geas: {
    name: 'Geas', source: { kind: 'spell', name: 'Geas' }, duration: { rounds: 30 * 14400 }, tone: 'harmful',
    modifiers: [{ kind: 'condition', condition: 'charmed' }],
    upcast: { base: 5, rounds: [{ from: 7, rounds: 365 * 14400 }], endless: 9 },
  },
  // Intelligence and Charisma become 1, no spells, no magic items, no language, until a save every 30 days or a spell ends it. On a
  // character it is a lasting change of the sheet, where the scores are read (lasting.ts LASTING_RESULTS); this is a creature's.
  feeblemind: {
    name: 'Feeblemind', source: { kind: 'spell', name: 'Feeblemind' }, duration: { until: 'manual' }, tone: 'harmful',
    modifiers: LASTING_RESULTS.feeblemind.modifiers,
  },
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
  // A d20 at the end of each of its turns: 11 or more takes the creature to the Ethereal Plane until its next turn starts (services/planes.ts). 1 minute.
  blink: {
    name: 'Blink', source: { kind: 'spell', name: 'Blink' }, duration: { rounds: 10 },
    modifiers: [],
    hooks: [{ at: 'turnEnd', of: 'target', action: { blink: 'away' } }, { at: 'turnStart', of: 'target', action: { blink: 'back' } }],
  },
  // On the Ethereal Plane for up to 8 hours, or until its creature comes back with an action: the effect is ended then. More creatures for a higher slot are the caster's to pick.
  etherealness: {
    name: 'Etherealness', source: { kind: 'spell', name: 'Etherealness' }, duration: { rounds: 4800 }, tone: 'beneficial',
    modifiers: [{ kind: 'knack', does: 'ethereal' }],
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
    modifiers: [{ kind: 'speedScale', factor: 0.5 }, { kind: 'bonus', target: 'ac', amount: -2 }, { kind: 'bonus', target: 'save.dex', amount: -2 }, { kind: 'noReactions' }],
    hooks: [
      { at: 'turnStart', of: 'target', action: { prompt: 'Slow: no reactions. An action or a bonus action, not both. One attack at most. A spell with a casting time of 1 action works only on a d20 of 11 or higher (cast next turn)' } },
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
  'spiritual weapon': {
    name: 'Spiritual Weapon', source: { kind: 'spell', name: 'Spiritual Weapon' }, duration: { rounds: 10 },
    modifiers: [{ kind: 'attack', attack: { name: 'Spiritual Weapon', abilities: ['wis'], casting: ['Cleric'], die: { count: 1, sides: 8 }, damageType: 'force' } }],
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
  // it ends as the caster's next turn starts. The reaction is the caster's to take; "no damage from magic missile" is the server's (reactions.ts shieldStops).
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
  // Against aberrations, celestials, elementals, fey, fiends and undead: "Creatures of those types have disadvantage on attack rolls against
  // the target. The target also can't be charmed, frightened, or possessed by them": possession is the table's to tell.
  // Up to 10 minutes, concentration.
  'protection from evil and good': {
    name: 'Protection from Evil and Good', source: { kind: 'spell', name: 'Protection from Evil and Good' }, duration: { rounds: 100 }, concentration: true, tone: 'beneficial',
    modifiers: OTHERWORLDLY_WARD,
  },
  // "Any creature who targets the warded creature with an attack or a harmful spell must first make a Wisdom saving throw. On a failed
  // save, the creature must choose a new target or lose the attack or spell" (services/wards.ts), area effects aside. "If the warded creature
  // makes an attack or casts a spell that affects an enemy creature, this spell ends." 1 minute.
  sanctuary: {
    name: 'Sanctuary', source: { kind: 'spell', name: 'Sanctuary' }, duration: { rounds: 10 }, tone: 'beneficial',
    modifiers: [{ kind: 'ward', ability: 'wis', dc: 'spellDC', spells: true }],
    inState: { key: 'sanctuary', ends: ['harming'] },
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
  // --- Conditions on a failed save (the save on the cast is the spell row's `saveAbility`; who failed is the caster's to pick). ---
  // Paralyzed; "at the end of each of its turns, the target can make another Wisdom saving throw". Up to 1 minute, concentration.
  // Whom it works on: SPELL_TAKES. More targets for a higher slot are the caster's to pick.
  'hold person': {
    name: 'Hold Person', source: { kind: 'spell', name: 'Hold Person' }, duration: { rounds: 10 }, concentration: true, tone: 'harmful',
    modifiers: [{ kind: 'condition', condition: 'paralyzed' }],
    hooks: [saveEnds('wis')],
  },
  'hold monster': {
    name: 'Hold Monster', source: { kind: 'spell', name: 'Hold Monster' }, duration: { rounds: 10 }, concentration: true, tone: 'harmful',
    modifiers: [{ kind: 'condition', condition: 'paralyzed' }],
    hooks: [saveEnds('wis')],
  },
  // Attack rolls against an outlined creature have advantage if the attacker can see it, and it gains nothing from being invisible.
  // Up to 1 minute, concentration. The dim light it sheds is the area preset's (spellAreaPresets.ts tokenLight).
  // shortcut: advantage on every attack against it; no roll context says whether the attacker sees the target, so a blinded attacker's is the GM's to take off.
  'faerie fire': {
    name: 'Faerie Fire', source: { kind: 'spell', name: 'Faerie Fire' }, duration: { rounds: 10 }, concentration: true, tone: 'harmful',
    modifiers: [{ kind: 'roll', on: { kind: 'attackAgainst' }, mode: 'adv' }],
  },
  // Unconscious for 1 minute, no save: the hit point pool (5d8, +2d8 a slot level) is the spell row's `hpPool`, who falls the caster's
  // to pick. Waking on damage, or when shaken awake with an action, is the GM's to end.
  sleep: {
    name: 'Sleep', source: { kind: 'spell', name: 'Sleep' }, duration: { rounds: 10 }, tone: 'harmful',
    modifiers: [{ kind: 'condition', condition: 'unconscious', sleep: true }],
  },
  // Frightened; it drops what it holds, and dashes away from the caster each turn. A save "if it ends its turn where it has no line
  // of sight to you" only: said, not rolled. Up to 1 minute, concentration.
  fear: {
    name: 'Fear', source: { kind: 'spell', name: 'Fear' }, duration: { rounds: 10 }, concentration: true, tone: 'harmful',
    modifiers: [{ kind: 'condition', condition: 'frightened' }],
    hooks: [
      said('turnStart', 'target', 'Fear: take the Dash action and move away from the caster by the safest route, unless there is nowhere to go'),
      said('turnEnd', 'target', 'Fear: if you end this turn with no line of sight to the caster, make a Wisdom save against the spell. On a success it ends for you'),
    ],
  },
  // Charmed, and while charmed incapacitated with a speed of 0. Up to 1 minute, concentration. It ends for a creature that takes
  // damage or is shaken out of it with an action: the GM's to end.
  'hypnotic pattern': {
    name: 'Hypnotic Pattern', source: { kind: 'spell', name: 'Hypnotic Pattern' }, duration: { rounds: 10 }, concentration: true, tone: 'harmful',
    modifiers: [{ kind: 'condition', condition: 'charmed' }, { kind: 'condition', condition: 'incapacitated' }, { kind: 'speedScale', factor: 0 }],
  },
  // Put on a holder that took the damage, failed its Constitution save and kept the object: disadvantage on attack rolls and ability
  // checks "until the start of your next turn", one round on the caster's clock. The 2d8 fire (1d8 more a slot level above 2nd) is the
  // spell row's; the caster's bonus action deals it again on each later turn of the spell (up to 1 minute, concentration), and the GM
  // puts this on again after each such failed save. No turn hook: it would end before the caster's turn starts.
  'heat metal': {
    name: 'Heat Metal', source: { kind: 'spell', name: 'Heat Metal' }, duration: { rounds: 1 }, tone: 'harmful',
    modifiers: [{ kind: 'roll', on: { kind: 'attack' }, mode: 'dis' }, { kind: 'roll', on: { kind: 'check' }, mode: 'dis' }],
  },
  // Disadvantage on Wisdom (Perception) checks to notice anyone other than the caster. 1 minute, no concentration.
  // shortcut: every Perception check, as no roll says whom it looks for; it ends early once the target can't hear the caster (the GM's).
  enthrall: {
    name: 'Enthrall', source: { kind: 'spell', name: 'Enthrall' }, duration: { rounds: 10 }, tone: 'harmful',
    modifiers: [{ kind: 'roll', on: { kind: 'check', ability: 'wis', skill: 'perception' }, mode: 'dis' }],
  },
  // Prone and incapacitated, unable to stand. Up to 1 minute, concentration; a Wisdom save at the end of each of its turns (and with
  // advantage each time it takes damage: the table's to roll). Prone comes off with the effect, the stand-up cost is the table's.
  'hideous laughter': {
    name: 'Hideous Laughter', source: { kind: 'spell', name: 'Hideous Laughter' }, duration: { rounds: 10 }, concentration: true, tone: 'harmful',
    modifiers: [{ kind: 'condition', condition: 'prone' }, { kind: 'condition', condition: 'incapacitated' }],
    hooks: [saveEnds('wis')],
  },
  // Restrained by the plants or the strands; its action buys a Strength check against the caster's spell save DC to break free.
  // Entangle: up to 1 minute; Web: up to 1 hour; both concentration. The difficult terrain is the area preset's.
  entangle: {
    name: 'Entangle', source: { kind: 'spell', name: 'Entangle' }, duration: { rounds: 10 }, concentration: true, tone: 'harmful',
    modifiers: [{ kind: 'condition', condition: 'restrained' }],
    hooks: [said('turnStart', 'target', 'Entangle: you may use your action for a Strength check against the spell save DC. On a success you are free')],
  },
  web: {
    name: 'Web', source: { kind: 'spell', name: 'Web' }, duration: { rounds: 600 }, concentration: true, tone: 'harmful',
    modifiers: [{ kind: 'condition', condition: 'restrained' }],
    hooks: [said('turnStart', 'target', 'Web: you may use your action for a Strength check against the spell save DC. On a success you are free')],
  },
  // No reactions, and a d10 at the start of each turn decides what it does; a Wisdom save at the end of each turn ends it.
  // Up to 1 minute, concentration.
  confusion: {
    name: 'Confusion', source: { kind: 'spell', name: 'Confusion' }, duration: { rounds: 10 }, concentration: true, tone: 'harmful',
    modifiers: [{ kind: 'noReactions' }],
    hooks: [
      said('turnStart', 'target', 'Confusion: no reactions. Roll a d10: 1 move in a random direction, no action; 2-6 no move, no action; 7-8 melee attack a random creature in reach (else nothing); 9-10 act and move as you like'),
      saveEnds('wis'),
    ],
  },
  // Frightened; at the end of each of its turns a Wisdom save: a success ends it, a failure deals 4d10 psychic (said, not dealt).
  // Phantasmal Killer: up to 1 minute, concentration, 1d10 more per slot level above 4th. Weird: the same, to each creature it picks.
  // The damage is said as the turn starts, while the effect still holds: a prompt after the save would be said after a success too
  // (services/effectClock.ts runs each hook on its own), and a damage hook would deal it on a success.
  'phantasmal killer': {
    name: 'Phantasmal Killer', source: { kind: 'spell', name: 'Phantasmal Killer' }, duration: { rounds: 10 }, concentration: true, tone: 'harmful',
    modifiers: [{ kind: 'condition', condition: 'frightened' }],
    hooks: [said('turnStart', 'target', 'Phantasmal Killer: if your Wisdom save at the end of this turn fails, take 4d10 psychic damage (1d10 more per slot level above 4th)'), saveEnds('wis')],
  },
  weird: {
    name: 'Weird', source: { kind: 'spell', name: 'Weird' }, duration: { rounds: 10 }, concentration: true, tone: 'harmful',
    modifiers: [{ kind: 'condition', condition: 'frightened' }],
    hooks: [said('turnStart', 'target', 'Weird: if your Wisdom save at the end of this turn fails, take 4d10 psychic damage'), saveEnds('wis')],
  },
  // Dances in place: no movement, disadvantage on Dexterity saves and attack rolls, attacks against it with advantage. Its action
  // buys a Wisdom save that ends it. Up to 1 minute, concentration. A creature that can't be charmed is immune (the GM's).
  'irresistible dance': {
    name: 'Irresistible Dance', source: { kind: 'spell', name: 'Irresistible Dance' }, duration: { rounds: 10 }, concentration: true, tone: 'harmful',
    modifiers: [
      { kind: 'speedScale', factor: 0 },
      { kind: 'roll', on: { kind: 'save', ability: 'dex' }, mode: 'dis' },
      { kind: 'roll', on: { kind: 'attack' }, mode: 'dis' },
      { kind: 'roll', on: { kind: 'attackAgainst' }, mode: 'adv' },
    ],
    hooks: [said('turnStart', 'target', 'Irresistible Dance: you may use your action for a Wisdom save against the spell. On a success it ends')],
  },
  // Restrained as its flesh hardens; a Constitution save at the end of each of its turns, three successes end it and three failures
  // petrify it for the rest of the duration (counted by the table). Up to 1 minute, concentration.
  'flesh to stone': {
    name: 'Flesh to Stone', source: { kind: 'spell', name: 'Flesh to Stone' }, duration: { rounds: 10 }, concentration: true, tone: 'harmful',
    modifiers: [{ kind: 'condition', condition: 'restrained' }],
    hooks: [said('turnEnd', 'target', 'Flesh to Stone: make a Constitution save. Three successes end it. Three failures turn you to stone (petrified) until the spell ends')],
  },
  // Stunned, no save on the cast (150 hit points or fewer: the GM's to check); a Constitution save at the end of each of its turns ends it.
  // The spell is instantaneous: the effect lasts until that save, no clock.
  'power word stun': {
    name: 'Power Word Stun', source: { kind: 'spell', name: 'Power Word Stun' }, duration: { until: 'manual' }, tone: 'harmful',
    modifiers: [{ kind: 'condition', condition: 'stunned' }],
    hooks: [saveEnds('con')],
  },
  // Blinded for 1 minute on a failed Constitution save (the 12d6 radiant are the spell row's); a Constitution save at the end of
  // each of its turns ends the blindness. Instantaneous spell: no concentration.
  sunburst: {
    name: 'Sunburst', source: { kind: 'spell', name: 'Sunburst' }, duration: { rounds: 10 }, tone: 'harmful',
    modifiers: [{ kind: 'condition', condition: 'blinded' }],
    hooks: [saveEnds('con')],
  },
  // The caster is invisible while an illusory double acts for it. Up to 1 hour, concentration; the invisibility ending on an attack
  // or a spell is the player's to end. Put it on the caster.
  mislead: {
    name: 'Mislead', source: { kind: 'spell', name: 'Mislead' }, duration: { rounds: 600 }, concentration: true, tone: 'beneficial',
    modifiers: [{ kind: 'condition', condition: 'invisible' }],
  },
  // --- Buffs ---
  // A misty form: a flying speed of 10 feet, resistance to nonmagical damage, advantage on Strength, Dexterity and Constitution saves.
  // Up to 1 hour, concentration. That it can't attack, cast, talk or fall, and moves only by flying, is the table's.
  'gaseous form': {
    name: 'Gaseous Form', source: { kind: 'spell', name: 'Gaseous Form' }, duration: { rounds: 600 }, concentration: true, tone: 'beneficial',
    modifiers: [
      { kind: 'set', target: 'speed.fly', value: 10 },
      { kind: 'resist', damage: [...DAMAGE_TYPES], level: 'resistance', nonmagical: true },
      { kind: 'roll', on: { kind: 'save', ability: 'str' }, mode: 'adv' },
      { kind: 'roll', on: { kind: 'save', ability: 'dex' }, mode: 'adv' },
      { kind: 'roll', on: { kind: 'save', ability: 'con' }, mode: 'adv' },
    ],
  },
  // +10 to Dexterity (Stealth) checks for the caster and each creature within 30 feet of it. Up to 1 hour, concentration.
  // Put it on each creature in reach; one that leaves the 30 feet is the GM's to take it off. Not tracked by magic: the table's.
  'pass without trace': {
    name: 'Pass without Trace', source: { kind: 'spell', name: 'Pass without Trace' }, duration: { rounds: 600 }, concentration: true, tone: 'beneficial',
    modifiers: [{ kind: 'bonus', target: 'skill.stealth', amount: 10 }],
  },
  // Immune to poison (damage and the poisoned condition) and to being frightened, advantage on Wisdom saves, for 24 hours.
  // The 2d10 more to the hit point maximum (and as many hit points) is the caster's to roll and add by hand.
  "heroes' feast": {
    name: "Heroes' Feast", source: { kind: 'spell', name: "Heroes' Feast" }, duration: { rounds: 14400 }, tone: 'beneficial',
    modifiers: [
      { kind: 'resist', damage: ['poison'], level: 'immunity' },
      { kind: 'conditionImmunity', conditions: ['frightened', 'poisoned'] },
      { kind: 'roll', on: { kind: 'save', ability: 'wis' }, mode: 'adv' },
    ],
  },
  // Advantage on all saving throws, and disadvantage on attack rolls against the creature, within 30 feet of the caster.
  // Up to 1 minute, concentration. Put it on each creature the caster picks; a fiend or undead blinded on a melee hit is the table's.
  'holy aura': {
    name: 'Holy Aura', source: { kind: 'spell', name: 'Holy Aura' }, duration: { rounds: 10 }, concentration: true, tone: 'beneficial',
    modifiers: [{ kind: 'roll', on: { kind: 'save' }, mode: 'adv' }, { kind: 'roll', on: { kind: 'attackAgainst' }, mode: 'dis' }],
  },
  // --- Movement ---
  // On a hit, "its speed is reduced by 10 feet until the start of your next turn": every speed it has, one round on the caster's clock.
  // The damage is the spell row's. A bonus counts only on a speed the creature has, and never below 0 (fifthEdition.ts fifthEditionOtherSpeeds).
  // shortcut: a speed equal to the walking speed (`asWalk`, Spider Climb) loses the 10 feet twice, once through the walking speed; the GM's to set right.
  'ray of frost': {
    name: 'Ray of Frost', source: { kind: 'spell', name: 'Ray of Frost' }, duration: { rounds: 1 }, tone: 'harmful',
    modifiers: SPEED_KINDS.map((kind) => ({ kind: 'bonus' as const, target: `speed.${kind}` as const, amount: -10 })),
  },
  // Rises up to 20 feet and hangs there; moves only by pushing or pulling against something fixed, as if climbing. Up to 10 minutes,
  // concentration. A marker: the height is the token's, the caster's 20-foot change each turn is said to the caster; the fall when it ends is the table's.
  levitate: {
    name: 'Levitate', source: { kind: 'spell', name: 'Levitate' }, duration: { rounds: 100 }, concentration: true,
    modifiers: [],
    hooks: [said('turnStart', 'source', 'Levitate: you may raise or lower the target by up to 20 feet this turn')],
  },
  // Markers: what they allow is the table's to tell; the clock is theirs. Water Breathing: breathe underwater, 24 hours.
  // Water Walk: walk across any liquid as if it were solid ground, 1 hour. Neither needs concentration.
  'water breathing': {
    name: 'Water Breathing', source: { kind: 'spell', name: 'Water Breathing' }, duration: { rounds: 14400 }, tone: 'beneficial',
    modifiers: [],
  },
  'water walk': {
    name: 'Water Walk', source: { kind: 'spell', name: 'Water Walk' }, duration: { rounds: 600 }, tone: 'beneficial',
    modifiers: [],
  },
};

/** A spell's name as the table's keys are written: an iPad types "Hunter\u2019s Mark" with a curly apostrophe. */
export const spellKey = (name: string): string => name.trim().toLowerCase().replace(/[\u2018\u2019\u02BC]/g, "'");

/**
 * The creature types a spell of the SRD that harms works on: `types` alone, or any but `notTypes` (transform.ts names them so).
 * No type at all where what limits it is no type: a language (Command), an Intelligence of 4 or less (Hideous Laughter), a body made
 * of flesh (Flesh to Stone).
 */
const SPELL_TAKES: Readonly<Record<string, { types: readonly string[] } | { notTypes: readonly string[] }>> = {
  'animal friendship': { types: ['beast'] },
  blight: { notTypes: ['construct', 'undead'] },
  'calm emotions': { types: ['humanoid'] },
  'charm person': { types: ['humanoid'] },
  command: { types: [] },
  'dominate beast': { types: ['beast'] },
  'dominate person': { types: ['humanoid'] },
  'flesh to stone': { types: [] },
  geas: { types: [] },
  'hideous laughter': { types: [] },
  'hold monster': { notTypes: ['undead'] },
  'hold person': { types: ['humanoid'] },
};

/** Whether a spell works on a creature of this type (null: not known), as far as SPELL_TAKES says; true for a spell it does not name. */
export function spellTakes(name: string, type: string | null): boolean {
  const takes = SPELL_TAKES[spellKey(name)];
  return !takes || (type !== null && ('types' in takes ? takes.types.includes(type) : !takes.notTypes.includes(type)));
}

/** The names the table holds. */
export const SRD_SPELL_EFFECT_NAMES: readonly string[] = Object.keys(SRD_SPELL_EFFECTS);

/**
 * The effects an SRD spell of several choices comes in, by the spell's own name ("Blindness/Deafness": blinded, deafened;
 * "Bestow Curse": one per ability): each one's table key, for spellEffectFor, and its words ("blinded"). None for a spell
 * of one effect. The Apply effect dialog offers them.
 */
export function srdSpellVariants(name: string): Array<{ key: string; label: string }> {
  const base = `${spellKey(name)} (`;
  return Object.entries(SRD_SPELL_EFFECTS)
    .filter(([key]) => key.startsWith(base))
    .map(([key, effect]) => ({ key, label: effect.name.slice(effect.name.lastIndexOf('(') + 1, -1) }));
}

/** The effect an SRD spell puts on its targets, as a fresh copy, or undefined for a spell the table lacks. */
export function srdSpellEffect(name: string): Effect | undefined {
  const effect = SRD_SPELL_EFFECTS[spellKey(name)];
  return effect ? (JSON.parse(JSON.stringify(effect)) as Effect) : undefined;
}

/**
 * Concentration spells of the table that go on when no creature has their effect any more, so its end is not theirs: what
 * they made stays (Web's strands, Entangle's plants, Mislead's double, the aura of Pass without Trace, the objects Faerie
 * Fire outlines), the mark moves to a new creature (Hunter's Mark), or the creature hit is still held (Branding Smite).
 */
const GO_ON_WITHOUT_EFFECT: ReadonlySet<string> = new Set(['web', 'entangle', 'mislead', 'pass without trace', 'faerie fire', "hunter's mark", 'branding smite']);

/** Whether a concentration spell of the table is nothing but its effect, so it is over once the last creature loses it. False for a spell the table lacks. */
export function effectIsWholeSpell(name: string): boolean {
  // The options of a spell (Bestow Curse) do not differ in concentration: the first one tells.
  const effect = SRD_SPELL_EFFECTS[spellKey(name)] ?? SRD_SPELL_EFFECTS[srdSpellVariants(name)[0]?.key];
  return effect?.concentration === true && !GO_ON_WITHOUT_EFFECT.has(spellKey(name));
}

/** One instance mapping row, as services/featureMappings.ts mappingRows gives it (resync.ts MappingRow). */
export interface SpellMappingRow { kind: string; owner: string; name: string; mapping: Pick<FeatureMapping, 'effects'> }

const isSpellRow = (r: SpellMappingRow): boolean => r.kind === 'spell' && r.owner === '*';
/** The effects the instance's own mapping gives a spell, or undefined where it has none. */
const ownEffects = (name: string, rows: readonly SpellMappingRow[]): Effect[] | undefined => {
  const key = baseFeatureName(name);
  return rows.find((r) => isSpellRow(r) && r.name === key)?.mapping.effects;
};
const ownVariantKey = (spell: string, effect: Effect): string => spellKey(`${spell} (${effect.name})`);

/**
 * The effects a spell comes in where its caster picks one, as srdSpellVariants gives them: the instance's own mapping's, each by its
 * effect's name, else the SRD table's. None where the spell has one effect or none.
 */
export function spellVariantsFor(name: string, rows: readonly SpellMappingRow[] = []): Array<{ key: string; label: string }> {
  const own = ownEffects(name, rows);
  if (!own) return srdSpellVariants(name);
  return own.length > 1 ? own.map((effect) => ({ key: ownVariantKey(baseFeatureName(name), effect), label: effect.name })) : [];
}

/**
 * The effect a spell puts on its targets, as cast with a slot of `slotLevel`
 * (upcast.ts): the instance's own mapping first (kind `spell`, key
 * `spell:*:<name>`), then the SRD table; undefined for neither, and for a
 * spell of several effects, whose caster picks one: `name` is then its key
 * (spellVariantsFor). A fresh copy.
 */
export function spellEffectFor(name: string, rows: readonly SpellMappingRow[] = [], slotLevel?: number): Effect | undefined {
  const several = rows.filter(isSpellRow).flatMap((r) => ((r.mapping.effects?.length ?? 0) > 1 ? r.mapping.effects!.map((e) => ({ key: ownVariantKey(r.name, e), effect: e })) : []));
  const picked = several.find((v) => v.key === spellKey(name))?.effect;
  const own = picked ? undefined : ownEffects(name, rows);
  if (own && own.length > 1) return undefined;
  const effect = picked ?? own?.[0] ?? SRD_SPELL_EFFECTS[spellKey(name)];
  return effect ? castSpellEffect(effect, slotLevel) : undefined;
}
