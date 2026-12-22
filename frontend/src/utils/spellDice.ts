// Added for Mistwarden on 2026-12-11.
/**
 * A spell's damage dice as the sheet rolls them: the library's `damage`
 * ("8d6 fire", several joined by "; ") grown by `higherLevel` when the spell
 * is cast with a higher slot, or, for a cantrip, at character level 5, 11
 * and 17. Pure; the formats are the backend's services/spellMechanics.ts:
 *
 *   higherLevel  "1d6" per slot level above the spell's, "1d8/2" per two
 *                levels (rounded down), "cantrip:1d10" per cantrip step.
 *                Anything else is text, and changes no dice.
 *
 * shortcut: with several damage entries only the first one grows; the
 * library does not say which entry its higher-level dice belong to.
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
  | { kind: 'cantrip'; dice: string };

const DICE = /^(\d+)d(\d+)([+-]\d+)?$/i;

/** The step a library's `higherLevel` describes, or null when it is text (or empty). */
export function readHigherLevel(text: string | null | undefined): HigherLevel | null {
  const raw = (text ?? '').trim().toLowerCase();
  const cantrip = raw.match(/^cantrip:(\d+d\d+)$/);
  if (cantrip) return { kind: 'cantrip', dice: cantrip[1] };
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

/** Whether a spell's damage entries are one sum ("+"); else they may be alternatives (Spirit Guardians) or fall at different moments (Wall of Thorns). */
export const damageAddsUp = (name: string): boolean => ADDITIVE_SPELLS.has(name.trim().toLowerCase());

/**
 * SRD spells whose damage is no part of casting them (a mishap, a rider on later hits, a punishment, retaliation, an accident):
 * no damage rolls with the cast, in any slot. The die stays in the Cast at block. A later attack, bite, failed save or blast counts here too.
 * Left out on purpose: spells whose area deals its damage on entering it or on a turn (Moonbeam, Cloudkill, Weird). Their cast rolls it.
 */
export const NO_DAMAGE_ON_CAST: ReadonlySet<string> = new Set([
  'Bestow Curse', 'Branding Smite', 'Contact Other Plane', 'Delayed Blast Fireball', 'Dimension Door', 'Divine Favor', 'Dream', 'Earthquake',
  'Faithful Hound', 'Fire Shield', 'Flame Blade', 'Geas', 'Meld into Stone', 'Phantasmal Killer', 'Teleport', 'Web', 'Wish',
]);

export interface SpellDamageInput {
  damage: string | null | undefined;
  higherLevel: string | null | undefined;
  spellLevel: number;
  /** The slot it is cast with; leave out for the spell at its own level. */
  slotLevel?: number | null;
  /** The character's total level, for a cantrip's steps. */
  characterLevel: number;
}

/** The damage a cast rolls: the library's, the first entry grown by the slot above the spell's level or the cantrip's steps. */
export function spellDamage({ damage, higherLevel, spellLevel, slotLevel, characterLevel }: SpellDamageInput): DamagePart[] {
  const parts = damageParts(damage);
  const step = readHigherLevel(higherLevel);
  if (parts.length === 0 || !step) return parts;
  let times = 0;
  if (spellLevel === 0 && step.kind === 'cantrip') times = cantripSteps(characterLevel);
  else if (spellLevel > 0 && step.kind === 'slot' && slotLevel != null && slotLevel > spellLevel) times = Math.floor((slotLevel - spellLevel) / step.every);
  if (times < 1) return parts;
  const grown = addDice(parts[0].expression, step.dice, times);
  return [{ ...parts[0], expression: grown, scaled: grown !== parts[0].expression }, ...parts.slice(1)];
}
