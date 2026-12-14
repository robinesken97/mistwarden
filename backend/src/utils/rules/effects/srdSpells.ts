// Added for Mistwarden on 2026-12-13. Duplicated directory: see model.ts.
/**
 * What an SRD 5.1 spell does, as an effect to put on its targets
 * (`effect.apply`). Keyed by the spell's lower-case name. SRD names only: this
 * is a public repository, a book's spells belong to an instance's data.
 * Only spells with a mechanic the effect model carries are listed.
 *
 * shortcut: no upcasting (False Life's +5 per slot level above 1st, Aid's +5
 * per slot level above 2nd, Branding Smite's +1d6 per slot level above 2nd,
 * Hunter's Mark's longer duration), and Aid's +5 to current hit points on the cast
 * is the caster's to heal by hand (only the maximum is read through). The
 * temporary hit points an effect granted go when it ends, while they are
 * still its own (tempHp.ts tempHpAfterEffectEnds, services/effects.ts).
 *
 * Left out, as the effect model has no kind for them: Bane (a die taken off
 * a roll), Barkskin (a floor on the Armor Class whatever the armor), Haste's
 * doubled speed, extra action and lethargy (its +2 AC and advantage on
 * Dexterity saves are here). The
 * caller edits the effect it applies, as it does for any hand-made one.
 */

import type { DamageType, Effect } from './model';

/** "Resistance to one damage type of your choice: acid, cold, fire, lightning, or thunder": one effect per choice, named "Protection from Energy (fire)". */
const ENERGY_TYPES: readonly DamageType[] = ['acid', 'cold', 'fire', 'lightning', 'thunder'];
const protectionFromEnergy = (type: DamageType): Effect => ({
  name: `Protection from Energy (${type})`, source: { kind: 'spell', name: 'Protection from Energy' }, duration: { rounds: 600 }, concentration: true,
  modifiers: [{ kind: 'resist', damage: [type], level: 'resistance' }],
});

const SRD_SPELL_EFFECTS: Readonly<Record<string, Effect>> = {
  ...Object.fromEntries(ENERGY_TYPES.map((type) => [`protection from energy (${type})`, protectionFromEnergy(type)])),
  // "1d4 + 4 temporary hit points for the duration" (1 hour).
  'false life': {
    name: 'False Life', source: { kind: 'spell', name: 'False Life' }, duration: { rounds: 600 },
    modifiers: [{ kind: 'tempHp', amount: 4, dice: { count: 1, sides: 4 } }],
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
  // "+2 bonus to AC", advantage on Dexterity saving throws. Up to 1 minute, concentration. Its doubled speed and extra action are the player's to take.
  haste: {
    name: 'Haste', source: { kind: 'spell', name: 'Haste' }, duration: { rounds: 10 }, concentration: true,
    modifiers: [{ kind: 'bonus', target: 'ac', amount: 2 }, { kind: 'roll', on: { kind: 'save', ability: 'dex' }, mode: 'adv' }],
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
  },
};

/** The names the table holds. */
export const SRD_SPELL_EFFECT_NAMES: readonly string[] = Object.keys(SRD_SPELL_EFFECTS);

/** The effect an SRD spell puts on its targets, as a fresh copy, or undefined for a spell the table lacks. */
export function srdSpellEffect(name: string): Effect | undefined {
  const effect = SRD_SPELL_EFFECTS[name.trim().toLowerCase()];
  return effect ? (JSON.parse(JSON.stringify(effect)) as Effect) : undefined;
}
