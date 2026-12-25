// Added for Mistwarden on 2026-12-25.
/**
 * What a stat block's traits do to its rolls (SRD 5.1, Monsters): a table from the trait's name to modifiers of the
 * effect engine (effects/model.ts), and `undeadFortitude`, which no modifier kind says. Names only, never the text: a
 * trait that is not in the table does nothing.
 *
 * A trait's name is the DM's alone, as the stat block is (utils/tokenMask.ts): whoever makes a reason of it keeps the
 * name out of what a player is sent.
 *
 * Not in the table, as nothing here can tell when they hold: Turn Resistance and Turn Defiance (being turned), Sure-Footed
 * (being knocked prone), the part of Two Heads against being knocked unconscious, Sunlight Sensitivity (the light of day),
 * Blood Frenzy, Grappler, Ambusher, Assassinate and Reckless; Relentless, whose number is only in its text.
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
import type { AbilityKey, ContextTag, Modifier, RollSelector } from './effects/model';
import type { RollModeReason } from './fifthEdition';

export interface CreatureTrait {
  /** As the SRD writes it. */
  name: string;
  modifiers: Modifier[];
  /** Damage that takes it to 0 hit points asks a Constitution save, and a success leaves it 1 (fortitudeDc). */
  undeadFortitude?: true;
}

/** Advantage on saves against any one of these: a modifier each, since all tags of one `when` must hold. */
const savesAgainst = (name: string, tags: readonly ContextTag[], abilities: ReadonlyArray<AbilityKey | undefined> = [undefined]): CreatureTrait => ({
  name,
  modifiers: abilities.flatMap((ability) => tags.map((tag): Modifier => ({ kind: 'roll', on: { kind: 'save', ...(ability && { ability }) }, mode: 'adv', when: [tag] }))),
});
/** What two heads are awake to; "knocked unconscious" has no tag. */
const HEADS: readonly ContextTag[] = ['vsBlinded', 'vsCharmed', 'vsDeafened', 'vsFrightened', 'vsStunned'];

export const CREATURE_TRAITS: readonly CreatureTrait[] = [
  savesAgainst('Brave', ['vsFrightened']),
  savesAgainst('Dark Devotion', ['vsCharmed', 'vsFrightened']),
  // Illusions have no tag: a spell's illusion counts as the spell it is.
  savesAgainst('Duergar Resilience', ['vsPoison', 'vsSpell', 'vsCharmed', 'vsParalyzed']),
  savesAgainst('Dwarven Resilience', ['vsPoison']),
  savesAgainst('Fey Ancestry', ['vsCharmed']),
  savesAgainst('Gnome Cunning', ['vsMagic'], ['int', 'wis', 'cha']),
  // The Rakshasa's: the spells it cannot be affected by at all stay the DM's.
  savesAgainst('Limited Magic Immunity', ['vsMagic']),
  savesAgainst('Magic Resistance', ['vsMagic']),
  // The Hydra's, "while it has more than one head": its heads are not counted.
  savesAgainst('Multiple Heads', HEADS),
  { name: 'Pack Tactics', modifiers: [{ kind: 'roll', on: { kind: 'attack' }, mode: 'adv', when: ['allyNearTarget'] }] },
  savesAgainst('Two Heads', HEADS),
  // The Death Dog's name for it.
  savesAgainst('Two-Headed', HEADS),
  { name: 'Undead Fortitude', modifiers: [], undeadFortitude: true },
];

/** A trait's name as the table is asked: without its notes in brackets, as creatureActions.ts baseEntryName reads one, in lower case. */
const keyOf = (name: string): string => name.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
const BY_KEY: ReadonlyMap<string, CreatureTrait> = new Map(CREATURE_TRAITS.map((t) => [keyOf(t.name), t]));

/** The traits of a stat block the table knows, each once; none for anything that is no stat block. */
export function creatureTraits(statBlock: unknown): CreatureTrait[] {
  const list = (statBlock as { traits?: unknown } | null | undefined)?.traits;
  if (!Array.isArray(list)) return [];
  const names = list.flatMap((t: unknown) => {
    const name = (t as { name?: unknown } | null | undefined)?.name;
    return typeof name === 'string' ? [name] : [];
  });
  return [...new Set(names.flatMap((n) => BY_KEY.get(keyOf(n)) ?? []))];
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
