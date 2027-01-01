// Added for Mistwarden on 2026-12-18. Duplicated directory: see model.ts.
/**
 * Options a caster adds to one cast (SRD 5.1, 5E 2014): the sorcerer's
 * Metamagic, the evocation wizard's Sculpt Spells and Overchannel, and casting
 * a spell as a ritual. Pure, on both sides: the sheet's cast path spends the
 * sorcery points and says the cast (frontend useSheetActions), the server
 * checks a combat request's options against the actor's sheet and acts them on
 * the saves and the damage (services/combatEvents.ts).
 *
 * What each option does, in short:
 * - Careful: chosen creatures (up to the Charisma modifier, at least one) pass the save by themselves.
 * - Distant: the range doubles; a touch spell reaches 30 feet.
 * - Empowered: damage dice up to the Charisma modifier (at least one) are rolled again; may join another option.
 * - Extended: a duration of a minute or more doubles, to 24 hours at most.
 * - Heightened: one target makes its first save against the spell with disadvantage.
 * - Quickened: a casting time of one action becomes one bonus action.
 * - Subtle: no verbal or somatic component.
 * - Twinned: a spell on one creature (not self) takes a second one; costs the spell's level, 1 for a cantrip.
 * - Sculpt Spells: on an evocation spell, 1 + the spell's level chosen creatures pass the save and take nothing on it.
 * - Overchannel: a wizard spell of 1st to 5th level deals its most damage; after the first time between long
 *   rests, each use hurts the caster with necrotic d12s (2 per spell level the second time, one more per level
 *   each time after), which nothing reduces.
 */

import { collectSheetFeatures } from '../../featureEntries';
import { isOneAction } from '../castingTime';
import { bonusActionMoves } from './bonusAttacks';
import { readChoicePicks } from './choices';
import { namedLeft } from './dice';
import { baseFeatureName } from './srdFeatures';
import { sheetAbilityModifier, sheetClassLevels } from '../fifthEdition';
import { spellLists } from '../spellAbility';
import { replacedFeatures, type SourcedModifier } from './evaluate';

export const METAMAGIC = ['Careful Spell', 'Distant Spell', 'Empowered Spell', 'Extended Spell', 'Heightened Spell', 'Quickened Spell', 'Subtle Spell', 'Twinned Spell'] as const;
export type Metamagic = (typeof METAMAGIC)[number];
/** The choice the sorcerer picks its options with (srdFeatures.choices.ts). */
export const METAMAGIC_CHOICE = 'class:sorcerer:metamagic';
/** The features that hold the sorcery points (Font of Magic's pool); a payment asks sorceryPayer. */
export const SORCERY_POINTS = ['Font of Magic', 'Sorcery Points'];
export const SCULPT_SPELLS = 'Sculpt Spells';
export const OVERCHANNEL = 'Overchannel';

const COST: Record<Metamagic, number> = {
  'Careful Spell': 1, 'Distant Spell': 1, 'Empowered Spell': 1, 'Extended Spell': 1, 'Heightened Spell': 3, 'Quickened Spell': 2, 'Subtle Spell': 1, 'Twinned Spell': 1,
};

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const named = (name: string): Metamagic | undefined => METAMAGIC.find((m) => m.toLowerCase() === name.trim().toLowerCase());

/** Whether the sheet lists a feature by this name (its parenthesis aside). */
export const hasFeature = (sheet: unknown, name: string): boolean => collectSheetFeatures(sheet).some((f) => baseFeatureName(f.name) === baseFeatureName(name));

/**
 * The Metamagic options the sheet knows: its picks of the Metamagic choice or of another feature's that offers them, and the options named in a "Metamagic (...)" entry
 * typed by hand.
 */
export function knownMetamagic(sheet: unknown): Metamagic[] {
  const picked = readChoicePicks(rec(sheet).choices).map((p) => named(p.option));
  const typed = collectSheetFeatures(sheet)
    .filter((f) => baseFeatureName(f.name) === 'metamagic')
    .flatMap((f) => /\(([^)]*)\)\s*$/.exec(f.name)?.[1].split(',').map(named) ?? []);
  return METAMAGIC.filter((m) => [...picked, ...typed].includes(m));
}

/**
 * Whose points pay `amount` for Metamagic: a feature other than the sorcerer's that gives options and counts points of its own (they serve
 * nothing else, so they go first), then the sorcerer's; of these the first that has enough, else the one with the most left.
 */
export function sorceryPayer(sheet: unknown, amount = 1): string[] {
  const features = collectSheetFeatures(sheet);
  const own = readChoicePicks(rec(sheet).choices).flatMap((p) => (p.feature !== METAMAGIC_CHOICE && named(p.option) ? [p.feature.split(':').pop()!] : []));
  const holders = [...new Set([...own, ...SORCERY_POINTS])].flatMap((name) => {
    const left = namedLeft(features, [name], sheet);
    return left === undefined ? [] : [{ name, left }];
  });
  const most = holders.reduce<(typeof holders)[number] | undefined>((best, h) => (best && best.left >= h.left ? best : h), undefined);
  const payer = holders.find((h) => h.left >= amount) ?? most;
  return payer ? [payer.name] : SORCERY_POINTS;
}

/** The sorcery points an option costs on a spell of `spellLevel` (0 for a cantrip). */
export const metamagicCost = (option: Metamagic, spellLevel: number): number => (option === 'Twinned Spell' ? Math.max(1, spellLevel) : COST[option]);

/** What a set of options costs together. */
export const metamagicTotal = (options: readonly Metamagic[], spellLevel: number): number => options.reduce((sum, o) => sum + metamagicCost(o, spellLevel), 0);

/** Creatures Careful Spell protects, and damage dice Empowered Spell rolls again: the Charisma modifier, at least one. */
export const charismaCount = (sheet: unknown): number => Math.max(1, sheetAbilityModifier(sheet, 'charisma'));
/** Creatures Sculpt Spells protects: 1 + the spell's level (the slot's level where it is cast higher). */
export const sculptCount = (spellLevel: number): number => 1 + spellLevel;

/** What an option needs to know of the spell. Strings as the library row holds them. */
export interface CastFacts {
  level: number;
  range?: string | null;
  duration?: string | null;
  castingTime?: string | null;
  /** It asks for a save. */
  save?: boolean;
  /** It deals damage. */
  damage?: boolean;
  /** It covers an area (a cone, a sphere): not a spell on one creature. */
  area?: boolean;
}

const FEET = /^(\d+)\s*(feet|foot|ft\.?)$/i;
const MILES = /^(\d+)\s*(miles?)$/i;
const SPAN = /(\d+)\s*(minutes?|hours?)/i;

/** Distant Spell's range: doubled, a touch spell 30 feet; null where the range is neither (self, sight, unlimited). */
export function distantRange(range: string | null | undefined): string | null {
  const text = (range ?? '').trim();
  if (/^touch$/i.test(text)) return '30 feet';
  const feet = FEET.exec(text);
  if (feet && Number(feet[1]) >= 5) return `${Number(feet[1]) * 2} feet`;
  const miles = MILES.exec(text);
  return miles ? `${Number(miles[1]) * 2} miles` : null;
}

/** Extended Spell's duration: a span of a minute or more doubled, to 24 hours at most; null for any other (instantaneous, a round, until dispelled, days). */
export function extendedDuration(duration: string | null | undefined): string | null {
  const text = (duration ?? '').trim();
  const span = SPAN.exec(text);
  if (!span || /day/i.test(text)) return null;
  const minutes = Number(span[1]) * (/hour/i.test(span[2]) ? 60 : 1);
  if (minutes < 1 || minutes >= 24 * 60) return null;
  const doubled = Math.min(24 * 60, minutes * 2);
  const words = doubled % 60 === 0 ? `${doubled / 60} hour${doubled === 60 ? '' : 's'}` : `${doubled} minute${doubled === 1 ? '' : 's'}`;
  return text.slice(0, span.index) + words + text.slice(span.index + span[0].length);
}

/** Why `option` cannot go on this spell, or null. */
export function metamagicProblem(option: Metamagic, spell: CastFacts): string | null {
  switch (option) {
    case 'Careful Spell':
    case 'Heightened Spell':
      return spell.save ? null : `${option} needs a spell that asks for a save`;
    case 'Distant Spell':
      return distantRange(spell.range) ? null : `${option} needs a range of 5 feet or more, or touch`;
    case 'Empowered Spell':
      return spell.damage ? null : `${option} needs a spell that deals damage`;
    case 'Extended Spell':
      return extendedDuration(spell.duration) ? null : `${option} needs a duration of a minute or more, below 24 hours`;
    case 'Quickened Spell':
      return isOneAction(spell.castingTime) ? null : `${option} needs a casting time of 1 action`;
    case 'Twinned Spell':
      return spell.area || /^self/i.test((spell.range ?? '').trim()) ? `${option} needs a spell on one creature, not self` : null;
    default:
      return null;
  }
}

/**
 * Why this set of options cannot go on one cast, or null: each known, each fitting the spell, and one option per
 * cast, Empowered Spell aside, which may join another.
 */
export function metamagicSetProblem(options: readonly Metamagic[], known: readonly Metamagic[], spell: CastFacts): string | null {
  if (new Set(options).size !== options.length) return 'Each Metamagic option once';
  const unknown = options.find((o) => !known.includes(o));
  if (unknown) return `${unknown} is not one of the sheet's Metamagic options`;
  if (options.filter((o) => o !== 'Empowered Spell').length > 1) return 'One Metamagic option per spell, Empowered Spell aside';
  for (const option of options) {
    const problem = metamagicProblem(option, spell);
    if (problem) return problem;
  }
  return null;
}

/** Why Sculpt Spells cannot go on this spell, or null: the sheet has the feature, and the spell is an evocation. */
export function sculptProblem(sheet: unknown, school: string | null | undefined): string | null {
  if (!hasFeature(sheet, SCULPT_SPELLS)) return `${SCULPT_SPELLS} is not on the sheet`;
  return (school ?? '').trim().toLowerCase() === 'evocation' ? null : `${SCULPT_SPELLS} needs an evocation spell`;
}

/**
 * Why Overchannel cannot go on this spell, or null: the sheet has the feature, the spell is of 1st to 5th level and
 * deals damage, and is a wizard spell where the spell names its classes: one on the wizard's list, or `name`d and added to it by a feature.
 */
export function overchannelProblem(sheet: unknown, spell: { name?: string; level: number; damage?: boolean; classes?: readonly string[] | null }): string | null {
  if (!hasFeature(sheet, OVERCHANNEL)) return `${OVERCHANNEL} is not on the sheet`;
  if (spell.level < 1 || spell.level > 5) return `${OVERCHANNEL} needs a spell of 1st to 5th level`;
  if (!spell.damage) return `${OVERCHANNEL} needs a spell that deals damage`;
  if (spell.classes?.length && !spellLists(sheet, { name: spell.name ?? '', classes: spell.classes }).some((c) => c.trim().toLowerCase() === 'wizard')) return `${OVERCHANNEL} needs a Wizard spell`;
  return null;
}

/** The necrotic dice Overchannel deals the caster: none the first time after a long rest (`usedBefore` 0), then 2d12 per spell level, one d12 per level more each time after. */
export function overchannelSelfDamage(spellLevel: number, usedBefore: number): string | null {
  return usedBefore < 1 ? null : `${(usedBefore + 1) * spellLevel}d12`;
}

/**
 * A damage expression at its most (Overchannel on the sheet's own roll): each NdS term as the dice it keeps × S, the rest
 * as it is. "8d6+3" is "48+3", "4d6kh3" is "18", "4d6dl1" is "18".
 */
export const maximizedDice = (expression: string): string => expression.replace(/(\d*)d(\d+)(?:(kh|kl|dl)(\d+))?/gi, (_, n: string, sides: string, keep?: string, k?: string) => {
  const count = n ? Number(n) : 1;
  const kept = !keep ? count : keep.toLowerCase() === 'dl' ? Math.max(0, count - Number(k)) : Math.min(count, Number(k));
  return String(kept * Number(sides));
});

/**
 * Empowered Spell's reroll, as the dice parser takes one (utils/dice-parser.ts RerollRule): a die at or below its
 * middle is rolled again, until `count` are.
 * shortcut: the server picks the dice (the lowest half, in the order rolled); the player cannot pick them. A pick per die
 * needs the roll shown before the reroll.
 */
export function empoweredReroll(count: number, reason = 'Empowered Spell'): (sides: number, value: number) => string | null {
  let left = count;
  return (sides, value) => {
    if (left < 1 || value > sides / 2) return null;
    left -= 1;
    return reason;
  };
}

// ── A spell as a bonus action ──

/**
 * The feature that lets its holder cast this spell of 1 action as a bonus action (a `bonusAction` modifier: `castCantrip`, or
 * `cast` and a school), or undefined. `level` is the spell's own, so a slot makes no levelled spell of a cantrip.
 */
export function bonusCastFeature(mods: readonly SourcedModifier[], spell: { level: number; school?: string | null; castingTime?: string | null }): string | undefined {
  if (!isOneAction(spell.castingTime)) return undefined;
  const school = (spell.school ?? '').trim().toLowerCase();
  return bonusActionMoves(mods).find(({ does }) => does.some((move) => (move === 'castCantrip' ? spell.level === 0 : move.toLowerCase() === `cast${school}`)))?.feature;
}

// ── Rituals ──

/** The classes that cast rituals (each a Ritual Casting feature in SRD 5.1), and which of their spells: any listed, or only those prepared. */
const RITUAL_CLASSES: Record<string, 'listed' | 'prepared'> = { bard: 'listed', wizard: 'listed', cleric: 'prepared', druid: 'prepared' };

/** The warlock invocation whose book holds rituals (SRD 5.1, Eldritch Invocations). */
const RITUAL_BOOK = 'Book of Ancient Secrets';

/**
 * Whether a spell on the sheet may be cast as a ritual (10 minutes longer, no slot): it has the ritual tag, and the
 * class it is listed for (else any of the sheet's classes) casts rituals of it: a wizard any in its spellbook, a bard any
 * it knows, a cleric or druid only those prepared. Besides, a feature lets any listed ritual be cast as one: Book of
 * Ancient Secrets, or any other feature with "ritual" in its name (a feat or homebrew written that way). "Ritual Casting"
 * itself is the class feature above, so it counts this way only on a sheet without such a class. A feature may give one spell as a ritual (innate.ts `ritualOnly`).
 */
export function ritualCastable(sheet: unknown, spell: { ritual?: boolean; prepared?: boolean; alwaysPrepared?: boolean; class?: string; ritualOnly?: true }): boolean {
  if (spell.ritualOnly) return true;
  if (!spell.ritual) return false;
  const own = spell.class?.trim().toLowerCase();
  const replaced = replacedFeatures(sheet);
  const classes = sheetClassLevels(sheet).map((c) => c.name.trim().toLowerCase()).filter((c) => (!own || c === own) && !replaced.has(`${c}:ritual casting`));
  const rules = classes.flatMap((c) => (RITUAL_CLASSES[c] ? [RITUAL_CLASSES[c]] : []));
  if (rules.some((rule) => rule === 'listed' || !!spell.prepared || !!spell.alwaysPrepared)) return true;
  // An entry "Ritual Casting" another class gave (its origin says so) is that class's, not this spell's.
  const others = ({ origin }: { origin?: { kind: string; owner?: string } }) => !!own && origin?.kind === 'class' && !!origin.owner && origin.owner.trim().toLowerCase() !== own;
  const names = collectSheetFeatures(sheet).flatMap((f) => (baseFeatureName(f.name) === 'ritual casting' && others(f) ? [] : [baseFeatureName(f.name)]));
  return names.some((n) => n === baseFeatureName(RITUAL_BOOK) || (/\britual/.test(n) && (n !== 'ritual casting' || rules.length === 0)));
}
