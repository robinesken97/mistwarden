// Added for Mistwarden on 2026-12-25. Duplicated directory: see model.ts.
/**
 * What the SRD 5.1 spells that bring a creature to the table scale with the
 * slot, and how each lets its creature go. Pure; services/summons.ts acts on it.
 */

/** One option a conjuring spell offers: how many creatures, and the highest challenge rating of each. */
export interface ConjureOption { count: number; maxCr: number }

/** A spell's own level and, from a slot level on, how many times its options' numbers appear. */
interface Many { level: number; times: ReadonlyArray<{ from: number; times: number }> }

const MANY: ReadonlyMap<string, Many> = new Map(Object.entries({
  'conjure animals': { level: 3, times: [{ from: 3, times: 1 }, { from: 5, times: 2 }, { from: 7, times: 3 }, { from: 9, times: 4 }] },
  'conjure minor elementals': { level: 4, times: [{ from: 4, times: 1 }, { from: 6, times: 2 }, { from: 8, times: 3 }] },
  'conjure woodland beings': { level: 4, times: [{ from: 4, times: 1 }, { from: 6, times: 2 }, { from: 8, times: 3 }] },
}));
const MANY_OPTIONS: readonly ConjureOption[] = [{ count: 1, maxCr: 2 }, { count: 2, maxCr: 1 }, { count: 4, maxCr: 0.5 }, { count: 8, maxCr: 0.25 }];

/** Spells for one creature: their own level, and its highest challenge rating by slot. */
const ONE: ReadonlyMap<string, { level: number; maxCr: (slot: number) => number }> = new Map(Object.entries({
  'conjure celestial': { level: 7, maxCr: (slot: number) => (slot >= 9 ? 5 : 4) },
  'conjure elemental': { level: 5, maxCr: (slot: number) => slot },
  'conjure fey': { level: 6, maxCr: (slot: number) => slot },
}));

/** A spell's name as the tables here are keyed. */
export const spellKey = (name: string): string => name.trim().toLowerCase();

const isSlot = (slot: number, from: number): boolean => Number.isInteger(slot) && slot >= from && slot <= 9;

/** The options of a conjuring spell cast with this slot, one of which the caster picks; null for another spell or a slot it cannot use. */
export function conjureOptions(spell: string, slot: number): ConjureOption[] | null {
  const key = spellKey(spell);
  const one = ONE.get(key);
  if (one) return isSlot(slot, one.level) ? [{ count: 1, maxCr: one.maxCr(slot) }] : null;
  const many = MANY.get(key);
  if (!many || !isSlot(slot, many.level)) return null;
  const times = Math.max(...many.times.filter((t) => slot >= t.from).map((t) => t.times));
  return MANY_OPTIONS.map((o) => ({ ...o, count: o.count * times }));
}

/** Animate Dead: how many it raises, or how many already raised it keeps control of instead; null for a slot below 3rd. */
export function animateDeadCount(slot: number): { animate: number; reassert: number } | null {
  if (!isSlot(slot, 3)) return null;
  const more = 2 * (slot - 3);
  return { animate: 1 + more, reassert: 4 + more };
}
export const ANIMATE_DEAD_FORMS = ['skeleton', 'zombie'] as const;

/** Create Undead: the choices at this slot, each a number of creatures of one of its forms; null for a slot below 6th. */
export function createUndeadOptions(slot: number): Array<{ count: number; forms: string[] }> | null {
  if (!isSlot(slot, 6)) return null;
  return [
    { count: slot - 3, forms: ['ghoul'] },
    ...(slot >= 8 ? [{ count: slot - 6, forms: ['ghast', 'wight'] }] : []),
    ...(slot === 9 ? [{ count: 2, forms: ['mummy'] }] : []),
  ];
}

/** The forms Find Familiar offers. */
export const FIND_FAMILIAR_FORMS = [
  'bat', 'cat', 'crab', 'frog', 'hawk', 'lizard', 'octopus', 'owl', 'poisonous snake', 'quipper', 'rat', 'raven', 'sea horse', 'spider', 'weasel',
] as const;

/**
 * Spells whose creature stays when the caster's concentration is broken: it
 * turns hostile and disappears this many rounds after it was summoned (1 hour).
 */
const STAYS_HOSTILE: ReadonlyMap<string, number> = new Map([['conjure elemental', 600], ['conjure fey', 600]]);
export const hostileRounds = (spell: string): number | null => STAYS_HOSTILE.get(spellKey(spell)) ?? null;

/** Spells whose creature is real: once their time is over only the control ends, and at 0 hit points a body stays. */
const RAISES: ReadonlySet<string> = new Set(['animate dead', 'create undead']);
export const outlastsControl = (spell: string): boolean => RAISES.has(spellKey(spell));

/** Spells whose creature disappears at 0 hit points. Any other spell's stays for the DM. */
const GONE_AT_ZERO: ReadonlySet<string> = new Set([...MANY.keys(), ...ONE.keys(), 'find familiar', 'find steed']);
export const goneAtZero = (spell: string): boolean => GONE_AT_ZERO.has(spellKey(spell));
