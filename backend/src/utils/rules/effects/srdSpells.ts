// Added for Mistwarden on 2026-12-13. Duplicated directory: see model.ts.
/**
 * What an SRD 5.1 spell does, as an effect to put on its targets
 * (`effect.apply`). Keyed by the spell's lower-case name. SRD names only: this
 * is a public repository, a book's spells belong to an instance's data.
 * Only spells with a mechanic the effect model carries are listed.
 *
 * shortcut: no upcasting (False Life's +5 per slot level above 1st). The
 * caller edits the effect it applies, as it does for any hand-made one. The
 * temporary hit points an effect granted go when it ends, while they are
 * still its own (tempHp.ts tempHpAfterEffectEnds, services/effects.ts).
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
};

/** The names the table holds. */
export const SRD_SPELL_EFFECT_NAMES: readonly string[] = Object.keys(SRD_SPELL_EFFECTS);

/** The effect an SRD spell puts on its targets, as a fresh copy, or undefined for a spell the table lacks. */
export function srdSpellEffect(name: string): Effect | undefined {
  const effect = SRD_SPELL_EFFECTS[name.trim().toLowerCase()];
  return effect ? (JSON.parse(JSON.stringify(effect)) as Effect) : undefined;
}
