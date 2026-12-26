// Added for Mistwarden on 2026-12-11.
/**
 * A spell's damage dice as the sheet rolls them: the library's `damage`
 * ("8d6 fire", several joined by "; ") grown by `higherLevel` when the spell
 * is cast with a higher slot, or, for a cantrip, at character level 5, 11
 * and 17. Pure; the formats are the backend's services/spellMechanics.ts:
 *
 *   higherLevel  "1d6" per slot level above the spell's, "1d8/2" per two
 *                levels (rounded down), "cantrip:1d10" per cantrip step
 *                ("cantrip:die": one more of each entry's own die),
 *                "steps:4=1d4,6=2d4" that much more from each slot level on.
 *                Anything else is text, and changes no dice.
 *   scaledDamage which of several damage entries grow: "all", or damage
 *                types; without it the first.
 */

export interface DamagePart {
  /** A dice expression the parser rolls: "9d6", "2d4+1". */
  expression: string;
  /** "fire"; empty when the library names none. */
  type: string;
  /** Grown by higher-level dice. */
  scaled: boolean;
}

export type HigherLevel =
  | { kind: 'slot'; dice: string; every: 1 | 2 }
  | { kind: 'cantrip'; dice: string }
  /** Uneven steps: from each slot level on, this much more in all. */
  | { kind: 'steps'; from: Array<[number, string]> };

const DICE = /^(\d+)d(\d+)([+-]\d+)?$/i;

/** The step a library's `higherLevel` describes, or null when it is text (or empty). */
export function readHigherLevel(text: string | null | undefined): HigherLevel | null {
  const raw = (text ?? '').trim().toLowerCase();
  const cantrip = raw.match(/^cantrip:(\d+d\d+|die)$/);
  if (cantrip) return { kind: 'cantrip', dice: cantrip[1] };
  if (/^steps:\d=\d+d\d+(,\d=\d+d\d+)*$/.test(raw)) return { kind: 'steps', from: raw.slice(6).split(',').map((s) => [Number(s[0]), s.slice(2)]) };
  // A flat step ("10", Heal) grows a flat healing amount only: addDice leaves damage dice alone for it.
  const slot = raw.match(/^(\d+d\d+|\d+)(?:\/(2))?$/);
  return slot ? { kind: 'slot', dice: slot[1], every: slot[2] ? 2 : 1 } : null;
}

/** Cantrip damage steps at a character level: one each at 5, 11 and 17. */
export const cantripSteps = (characterLevel: number): number => [5, 11, 17].filter((level) => characterLevel >= level).length;

/** `times` more of `extra` ("1d6") on `base` ("8d6", "1d4+1"); same dice merge, others are added after. */
export function addDice(base: string, extra: string, times: number): string {
  const b = base.replace(/\s+/g, '').match(DICE);
  const e = extra.match(DICE);
  if (!b || !e || times < 1) return base;
  const count = Number(e[1]) * times;
  if (b[2] === e[2]) return `${Number(b[1]) + count}d${b[2]}${b[3] ?? ''}`;
  return `${b[1]}d${b[2]}${b[3] ?? ''}+${count}d${e[2]}`;
}

export interface SpellHealingInput {
  /** The library's `healing`: "1d8+mod", "4d8+15" or "70". */
  healing: string | null | undefined;
  higherLevel: string | null | undefined;
  spellLevel: number;
  /** The slot it is cast with; leave out for the spell at its own level. */
  slotLevel?: number | null;
}

/** A healing spell's roll before any modifier: `expression` without the ability modifier ("2d8", "5d8+15", "80"), and whether the modifier is added to it. */
export interface SpellHealing { expression: string; addsAbilityMod: boolean }

/** The healing a cast gives, the library's grown by the slot above the spell's level; null when the spell heals nothing (or its text is not a roll). */
export function spellHealing({ healing, higherLevel, spellLevel, slotLevel }: SpellHealingInput): SpellHealing | null {
  const raw = (healing ?? '').trim().toLowerCase();
  const read = raw.match(/^(\d+d\d+(?:\+\d+)?|\d+)(\+mod)?$/);
  if (!read) return null;
  let expression = read[1];
  const step = readHigherLevel(higherLevel);
  if (step?.kind === 'slot' && spellLevel > 0 && slotLevel != null && slotLevel > spellLevel) {
    const times = Math.floor((slotLevel - spellLevel) / step.every);
    if (times > 0) expression = /^\d+$/.test(expression) && /^\d+$/.test(step.dice) ? String(Number(expression) + Number(step.dice) * times) : addDice(expression, step.dice, times);
  }
  return { expression, addsAbilityMod: !!read[2] };
}

/** The entries of a library's `damage`: "8d6 fire; 1d8 radiant". */
export function damageParts(damage: string | null | undefined): DamagePart[] {
  return (damage ?? '').split(';').flatMap((entry) => {
    const [expression, ...type] = entry.trim().split(/\s+/);
    return expression && DICE.test(expression) ? [{ expression: expression.toLowerCase(), type: type.join(' '), scaled: false }] : [];
  });
}

/**
 * SRD 5.1 spells whose damage entries add up in one cast (the server takes up to 8 typed parts and halves each on a passed
 * save), with the damage types a higher slot may grow: spellDamage grows the first entry only, so that entry must be one
 * of them (Flame Strike: the fire or the radiant, the caster's choice, the first entry; Ice Storm: the bludgeoning).
 */
export const ADDITIVE_SPELLS: ReadonlyMap<string, readonly string[]> = new Map([['flame strike', ['fire', 'radiant']], ['ice storm', ['bludgeoning']], ['meteor swarm', []]]);

/**
 * Whether a spell's damage entries are one sum ("+"); else they may be alternatives (Spirit Guardians) or fall at different
 * moments (Wall of Thorns). The library row says it (`damageAddsUp`); where it says nothing, the SRD name does.
 */
export const damageAddsUp = (name: string, flag?: boolean | null): boolean => flag ?? ADDITIVE_SPELLS.has(name.trim().toLowerCase());

/**
 * SRD spells whose damage is no part of casting them (a mishap, a rider on later hits, a punishment, retaliation, an accident):
 * no damage rolls with the cast, in any slot. The die stays in the Cast at block. A later attack, bite, failed save or blast counts here too.
 * Left out on purpose: spells whose area deals its damage on entering it or on a turn (Moonbeam, Cloudkill, Weird). Their cast rolls it.
 * A row's `noCastDamage` says it for any spell; the names are for rows that say nothing.
 */
export const NO_DAMAGE_ON_CAST: ReadonlySet<string> = new Set([
  'Bestow Curse', 'Branding Smite', 'Contact Other Plane', 'Delayed Blast Fireball', 'Dimension Door', 'Divine Favor', 'Dream', 'Earthquake',
  'Faithful Hound', 'Fire Shield', 'Flame Blade', 'Geas', 'Meld into Stone', 'Phantasmal Killer', 'Teleport', 'Web', 'Wish',
]);

/** Whether casting the spell rolls none of its damage or healing: the row's `noCastDamage`, else the SRD name. */
export const noDamageOnCast = (name: string, flag?: boolean | null): boolean => flag ?? NO_DAMAGE_ON_CAST.has(name);

/**
 * Of those, the ones whose attack or save is no part of casting them either: the cast asks none. The others of the list ask
 * their save with the cast (Bestow Curse, Contact Other Plane, Earthquake, Geas, Phantasmal Killer) or have none.
 */
export const ROLLS_LATER: ReadonlySet<string> = new Set(['Delayed Blast Fireball', 'Dream', 'Faithful Hound', 'Flame Blade', 'Web']);

/** Whether casting the spell asks no save and makes no attack; a row whose `noCastDamage` says the cast rolls keeps them. */
export const rollsLater = (name: string, flag?: boolean | null): boolean => noDamageOnCast(name, flag) && ROLLS_LATER.has(name);

/** The entries a step grows: all of them, the first of a type the row names, else the first. */
function grownEntries(parts: DamagePart[], scaled: string | null | undefined): number[] {
  if (scaled === 'all') return parts.map((_, i) => i);
  const types = (scaled ?? '').toLowerCase().split(',').map((t) => t.trim());
  return [Math.max(0, parts.findIndex((p) => types.includes(p.type.toLowerCase())))];
}

export interface SpellDamageInput {
  damage: string | null | undefined;
  higherLevel: string | null | undefined;
  spellLevel: number;
  /** The slot it is cast with; leave out for the spell at its own level. */
  slotLevel?: number | null;
  /** The character's total level, for a cantrip's steps. */
  characterLevel: number;
  /** The library's `scaledDamage`: which entries grow; leave out for the first. */
  scaledDamage?: string | null;
}

/** The damage a cast rolls: the library's, the entries it names (the first) grown by the slot above the spell's level or the cantrip's steps. */
export function spellDamage({ damage, higherLevel, spellLevel, slotLevel, characterLevel, scaledDamage }: SpellDamageInput): DamagePart[] {
  const parts = damageParts(damage);
  const step = readHigherLevel(higherLevel);
  if (parts.length === 0 || !step) return parts;
  let times = 0;
  let dice = '';
  if (step.kind === 'cantrip') {
    if (spellLevel === 0) times = cantripSteps(characterLevel);
    dice = step.dice;
  } else if (spellLevel > 0 && slotLevel != null && slotLevel > spellLevel) {
    if (step.kind === 'slot') {
      times = Math.floor((slotLevel - spellLevel) / step.every);
      dice = step.dice;
    } else {
      dice = step.from.filter(([from]) => slotLevel >= from).pop()?.[1] ?? '';
      times = dice ? 1 : 0;
    }
  }
  if (times < 1) return parts;
  const grows = grownEntries(parts, scaledDamage);
  return parts.map((part, i) => {
    if (!grows.includes(i)) return part;
    // "die": one more of the entry's own die, where alternatives have different ones.
    const expression = addDice(part.expression, dice === 'die' ? `1d${DICE.exec(part.expression)![2]}` : dice, times);
    return { ...part, expression, scaled: expression !== part.expression };
  });
}
