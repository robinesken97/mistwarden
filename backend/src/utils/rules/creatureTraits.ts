// Added for Mistwarden on 2026-12-25.
/**
 * What a stat block's traits do to its rolls (SRD 5.1, Monsters): a table from the trait's name to modifiers of the
 * effect engine (effects/model.ts), and what no modifier kind says: `undeadFortitude`, `turning` and `harms`. Names only,
 * never the text: a trait that is not in the table does nothing.
 *
 * A trait's name is the DM's alone, as the stat block is (utils/tokenMask.ts): whoever makes a reason of it keeps the
 * name out of what a player is sent.
 *
 * What hangs on sunlight waits on the tag `inSunlight`, which no roll sets: the DM says when it holds, and services/turnUndead.ts
 * puts it on the creature (weaknessOf).
 *
 * Not in the table, as nothing here can tell when they hold: Sure-Footed (being knocked prone), the part of Two Heads against
 * being knocked unconscious, Blood Frenzy, Grappler, Ambusher, Assassinate and Reckless; Relentless, whose number is only in its text.
 *
 * ---------------------------------------------------------------------------
 * DUPLICATED FILE — it exists in
 *   backend/src/utils/rules/creatureTraits.ts
 *   frontend/src/utils/rules/creatureTraits.ts
 * byte for byte. backend/src/__tests__/keepInStep.test.ts compares the two.
 * It imports only files that are duplicated the same way.
 * ---------------------------------------------------------------------------
 */

import { rollReasons, type SourcedModifier } from './effects/evaluate';
import { MAGICAL_SLEEP, type AbilityKey, type ContextTag, type DamageType, type Modifier, type RollSelector } from './effects/model';
import type { RollModeReason } from './fifthEdition';

/** What the DM can say befalls a creature that a trait makes it suffer from. */
export const WEAKNESSES = ['sunlight', 'runningWater', 'stake'] as const;
export type Weakness = (typeof WEAKNESSES)[number];
/** What one weakness does: damage each time it is met, modifiers while it lasts, or its end. */
export interface Harm {
  damage?: { amount: number; type: DamageType };
  modifiers?: Modifier[];
  /** Destroyed outright. */
  destroys?: true;
}

export interface CreatureTrait {
  /** As the SRD writes it. */
  name: string;
  modifiers: Modifier[];
  /** Damage that takes it to 0 hit points asks a Constitution save, and a success leaves it 1 (fortitudeDc). */
  undeadFortitude?: true;
  /** Advantage on saves against effects that turn undead: its own, and with `kin` that of every creature of that name within `feet`. */
  turning?: { kin?: { name: string; feet: number } };
  /** What a weakness does beside the modifiers that wait on `inSunlight`. */
  harms?: Partial<Record<Weakness, Harm>>;
}

/** Advantage on saves against any one of these: a modifier each, since all tags of one `when` must hold. */
const savesAgainst = (name: string, tags: readonly ContextTag[], abilities: ReadonlyArray<AbilityKey | undefined> = [undefined]): CreatureTrait => ({
  name,
  modifiers: abilities.flatMap((ability) => tags.map((tag): Modifier => ({ kind: 'roll', on: { kind: 'save', ...(ability && { ability }) }, mode: 'adv', when: [tag] }))),
});
/** What two heads are awake to; "knocked unconscious" has no tag. */
const HEADS: readonly ContextTag[] = ['vsBlinded', 'vsCharmed', 'vsDeafened', 'vsFrightened', 'vsStunned'];
/** Disadvantage in sunlight on these rolls. */
const dimmedBySun = (...on: RollSelector[]): Modifier[] => on.map((sel) => ({ kind: 'roll', on: sel, mode: 'dis', when: ['inSunlight'] }));

export const CREATURE_TRAITS: readonly CreatureTrait[] = [
  savesAgainst('Brave', ['vsFrightened']),
  savesAgainst('Dark Devotion', ['vsCharmed', 'vsFrightened']),
  // Illusions have no tag: a spell's illusion counts as the spell it is.
  savesAgainst('Duergar Resilience', ['vsPoison', 'vsSpell', 'vsCharmed', 'vsParalyzed']),
  savesAgainst('Dwarven Resilience', ['vsPoison']),
  // Magic cannot put it to sleep either (sheetConditions.ts effectImmunities).
  { name: 'Fey Ancestry', modifiers: [...savesAgainst('Fey Ancestry', ['vsCharmed']).modifiers, { kind: 'conditionImmunity', conditions: [MAGICAL_SLEEP] }] },
  savesAgainst('Gnome Cunning', ['vsMagic'], ['int', 'wis', 'cha']),
  // The Rakshasa's: the spells it cannot be affected by at all stay the DM's.
  savesAgainst('Limited Magic Immunity', ['vsMagic']),
  savesAgainst('Magic Resistance', ['vsMagic']),
  // The Hydra's, "while it has more than one head": its heads are not counted.
  savesAgainst('Multiple Heads', HEADS),
  { name: 'Pack Tactics', modifiers: [{ kind: 'roll', on: { kind: 'attack' }, mode: 'adv', when: ['allyNearTarget'] }] },
  // The part on Wisdom (Perception) checks is for those that rely on sight: which do is the DM's to say.
  { name: 'Sunlight Sensitivity', modifiers: dimmedBySun({ kind: 'attack' }, { kind: 'check', ability: 'wis', skill: 'perception' }) },
  { name: 'Sunlight Weakness', modifiers: dimmedBySun({ kind: 'attack' }, { kind: 'check' }, { kind: 'save' }) },
  { name: 'Turn Defiance', modifiers: [], turning: { kin: { name: 'Ghoul', feet: 30 } } },
  { name: 'Turn Resistance', modifiers: [], turning: {} },
  savesAgainst('Two Heads', HEADS),
  // The Death Dog's name for it.
  savesAgainst('Two-Headed', HEADS),
  { name: 'Undead Fortitude', modifiers: [], undeadFortitude: true },
  // The Vampire's and the Vampire Spawn's. The stake is the spawn's here: a vampire's is another (weaknessOf).
  {
    name: 'Vampire Weaknesses', modifiers: dimmedBySun({ kind: 'attack' }, { kind: 'check' }),
    harms: { sunlight: { damage: { amount: 20, type: 'radiant' } }, runningWater: { damage: { amount: 20, type: 'acid' } }, stake: { destroys: true } },
  },
];
/** The trait the Vampire has and the Vampire Spawn lacks: the two share the name of their weaknesses, and a stat block does not hold its creature's. */
const TRUE_VAMPIRE = 'misty escape';
const VAMPIRE_STAKED: Harm = { modifiers: [{ kind: 'condition', condition: 'paralyzed' }] };

/** A trait's name as the table is asked: without its notes in brackets, as creatureActions.ts baseEntryName reads one, in lower case. */
const keyOf = (name: string): string => name.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
const BY_KEY: ReadonlyMap<string, CreatureTrait> = new Map(CREATURE_TRAITS.map((t) => [keyOf(t.name), t]));

/** The keys of a stat block's traits, each as often as it is listed; none for anything that is no stat block. */
function traitKeys(statBlock: unknown): string[] {
  const list = (statBlock as { traits?: unknown } | null | undefined)?.traits;
  if (!Array.isArray(list)) return [];
  return list.flatMap((t: unknown) => {
    const name = (t as { name?: unknown } | null | undefined)?.name;
    return typeof name === 'string' ? [keyOf(name)] : [];
  });
}

/** The traits of a stat block the table knows, each once. */
export function creatureTraits(statBlock: unknown): CreatureTrait[] {
  return [...new Set(traitKeys(statBlock).flatMap((key) => BY_KEY.get(key) ?? []))];
}

/** Those traits as modifiers a roll reads (effects/evaluate.ts rollReasons), each named after its trait. */
export const traitModifiers = (statBlock: unknown): SourcedModifier[] =>
  creatureTraits(statBlock).flatMap(({ name, modifiers }) => modifiers.map((modifier) => ({ source: { kind: 'feature' as const, name }, effectName: name, modifier })));

/**
 * The reasons the traits give a roll, each trait once: those whose tags `ctx` says hold, less any that `have` counts
 * already under the same name (an effect the DM put on the creature by hand).
 */
export function traitReasons(statBlock: unknown, sel: RollSelector, ctx: Partial<Record<ContextTag, boolean>>, have: readonly RollModeReason[] = []): RollModeReason[] {
  const named = new Set(have.filter((r) => !r.conditional).map((r) => keyOf(r.label)));
  return rollReasons(sel, traitModifiers(statBlock), ctx).filter((r) => {
    if (r.conditional || named.has(keyOf(r.label))) return false;
    named.add(keyOf(r.label));
    return true;
  });
}

/**
 * The DC of the Constitution save that keeps a creature at 1 hit point (Undead Fortitude), or null where it has none to
 * make: the trait missing, a critical hit, radiant damage, no damage taken. `taken`: the parts of the hit after its
 * defenses. A hit with radiant damage in it (a rider's) counts as radiant.
 */
export function fortitudeDc(statBlock: unknown, taken: ReadonlyArray<{ amount: number; type: string | null }>, critical: boolean): number | null {
  const damage = taken.reduce((sum, p) => sum + p.amount, 0);
  if (critical || damage <= 0 || taken.some((p) => p.type === 'radiant' && p.amount > 0)) return null;
  return creatureTraits(statBlock).some((t) => t.undeadFortitude) ? 5 + damage : null;
}

/** What this weakness does to the creature of a stat block, all its traits together; null where it has none. */
export function weaknessOf(statBlock: unknown, weakness: Weakness): Harm | null {
  const found = creatureTraits(statBlock);
  const harms = found.flatMap((t) => t.harms?.[weakness] ?? []);
  if (weakness === 'stake' && harms.length > 0 && traitKeys(statBlock).includes(TRUE_VAMPIRE)) return VAMPIRE_STAKED;
  const modifiers = weakness !== 'sunlight' ? [] : found.flatMap((t) => t.modifiers.flatMap((m): Modifier[] => {
    if (m.kind !== 'roll' || !m.when?.includes('inSunlight')) return [];
    const { when: _held, ...rest } = m;
    return [rest];
  }));
  if (harms.length === 0 && modifiers.length === 0) return null;
  return { ...Object.assign({}, ...harms) as Harm, ...(modifiers.length > 0 && { modifiers }) };
}

/** The trait that gives a creature advantage on saves against being turned, its own or (`kin`) one it lends to others. */
export const turningTrait = (statBlock: unknown): CreatureTrait | undefined => creatureTraits(statBlock).find((t) => t.turning);
