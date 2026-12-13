// Added for Mistwarden on 2026-12-13. Duplicated directory: see model.ts.
/**
 * Resistance, immunity and vulnerability: what a creature's `resist`
 * modifiers do to one typed hit. Pure, on both sides.
 *
 * SRD 5.1, Damage Resistance and Vulnerability: resistance halves the damage
 * (rounded down), vulnerability doubles it, immunity takes it all. They are
 * applied after every other change to the damage and before temporary hit
 * points, and several instances of one kind count as one. Resistance, then
 * vulnerability, in that order: a creature with both takes half, rounded
 * down, and then double that (7 becomes 6, 8 stays 8).
 *
 * A `nonmagical` modifier (Stoneskin) holds only against damage that is not
 * magical; damage the caller does not call magical counts as nonmagical.
 * Damage with no type is never changed: nothing here knows what it was.
 *
 * Also here: the effects a hand-added active effect gets by its name where it
 * lists no modifiers of its own (Rage, the SRD spells that grant a defence),
 * and the Dragonborn's resistance, which follows the ancestry the sheet names.
 */

import type { SourcedModifier } from './evaluate';
import { DAMAGE_TYPES, type DamageType, type Effect, type Modifier } from './model';
import { srdSpellEffect } from './srdSpells';

export type DefenseLevel = 'immunity' | 'resistance' | 'vulnerability';
type Resist = Extract<Modifier, { kind: 'resist' }>;

export interface DefenseResult {
  /** The damage after the defenses. */
  amount: number;
  /** What changed it: `both` where a resistance and a vulnerability met. Null when nothing did. */
  level: DefenseLevel | 'both' | null;
  /** The effects and features behind it, each once. */
  sources: string[];
}

/** The damage types a hit is of, as the sheet's attacks name them ("Slashing" or "slashing"); null for anything else. */
export function readDamageType(raw: unknown): DamageType | null {
  const text = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return (DAMAGE_TYPES as readonly string[]).includes(text) ? (text as DamageType) : null;
}

/** Whether the modifier holds against a hit of this kind. */
const holds = (m: Resist, type: DamageType, magical: boolean): boolean => m.damage.includes(type) && !(m.nonmagical && magical);

/** What a typed hit of `amount` comes to once the creature's defenses are applied. */
export function damageAfterDefenses(amount: number, type: DamageType | null | undefined, magical: boolean | undefined, mods: readonly SourcedModifier[]): DefenseResult {
  if (!type) return { amount, level: null, sources: [] };
  const by: Record<DefenseLevel, string[]> = { immunity: [], resistance: [], vulnerability: [] };
  for (const { source, modifier: m } of mods) {
    if (m.kind === 'resist' && holds(m, type, magical === true) && !by[m.level].includes(source.name)) by[m.level].push(source.name);
  }
  if (by.immunity.length) return { amount: 0, level: 'immunity', sources: by.immunity };
  const half = by.resistance.length > 0;
  const double = by.vulnerability.length > 0;
  if (!half && !double) return { amount, level: null, sources: [] };
  const after = (half ? Math.floor(amount / 2) : amount) * (double ? 2 : 1);
  return { amount: after, level: half && double ? 'both' : half ? 'resistance' : 'vulnerability', sources: [...by.resistance, ...by.vulnerability] };
}

const BLUDGEONING_PIERCING_SLASHING: DamageType[] = ['bludgeoning', 'piercing', 'slashing'];

/**
 * States a player puts on the sheet by name in the active effects (Rage, "while raging"),
 * for a name that is not a spell. SRD 5.1: the Barbarian's Rage, the Monk's Empty Body.
 */
const RAGE: Effect = {
  name: 'Rage', source: { kind: 'feature', name: 'Rage' },
  modifiers: [{ kind: 'resist', damage: BLUDGEONING_PIERCING_SLASHING, level: 'resistance' }],
};
const STATE_EFFECTS: Readonly<Record<string, Effect>> = {
  rage: RAGE,
  raging: RAGE,
  // Empty Body: "resistance to all damage but force damage" while invisible.
  'empty body': {
    name: 'Empty Body', source: { kind: 'feature', name: 'Empty Body' },
    modifiers: [{ kind: 'resist', damage: DAMAGE_TYPES.filter((t) => t !== 'force'), level: 'resistance' }],
  },
};

/** The defenses an active effect added by this name gives, as modifiers; none for a name the SRD tables lack. Instance data beats this: an effect with modifiers of its own never asks. */
export function namedDefenseModifiers(name: string): Modifier[] {
  const key = name.trim().toLowerCase();
  const effect = STATE_EFFECTS[key] ?? srdSpellEffect(key);
  return effect ? effect.modifiers.filter((m) => m.kind === 'resist') : [];
}

/** SRD 5.1, the Dragonborn's Draconic Ancestry table. */
const ANCESTRY: Readonly<Record<string, DamageType>> = {
  black: 'acid', blue: 'lightning', brass: 'fire', bronze: 'lightning', copper: 'acid', gold: 'fire', green: 'poison', red: 'fire', silver: 'cold', white: 'cold',
};
const baseName = (name: string): string => name.replace(/\s*\([^)]*\)\s*$/, '').trim().toLowerCase();

/** The damage type a text names: a dragon colour ("Red") through the ancestry table, else a damage type ("Fire"). */
export function ancestryDamageType(text: string): DamageType | undefined {
  const lower = text.toLowerCase();
  const color = Object.keys(ANCESTRY).find((c) => new RegExp(`\\b${c}\\b`).test(lower));
  return color ? ANCESTRY[color] : DAMAGE_TYPES.find((t) => new RegExp(`\\b${t}\\b`).test(lower));
}

/**
 * The Dragonborn's Damage Resistance: to the damage type of the ancestry. The
 * ancestry is read from the sheet's race or a listed feature named for it
 * ("Draconic Ancestry (Red)", "Damage Resistance (Red)" or "(Fire)").
 * `featureNames` are the sheet's listed names as typed.
 */
export function dragonbornResistance(race: unknown, featureNames: readonly string[]): Effect | undefined {
  const raceText = typeof race === 'string' ? race : '';
  const ancestry = featureNames.filter((n) => baseName(n) === 'draconic ancestry');
  if (!/dragonborn/i.test(raceText) && ancestry.length === 0) return undefined;
  const type = ancestryDamageType([raceText, ...ancestry, ...featureNames.filter((n) => baseName(n) === 'damage resistance')].join(' '));
  if (!type || !featureNames.some((n) => baseName(n) === 'damage resistance')) return undefined;
  return { name: 'Damage Resistance', source: { kind: 'feature', name: 'Damage Resistance' }, modifiers: [{ kind: 'resist', damage: [type], level: 'resistance' }] };
}
