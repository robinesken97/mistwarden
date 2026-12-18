// Added for Mistwarden on 2026-12-12. Duplicated directory: see model.ts.
/**
 * What the effects on a creature that has a stat block (a token backed by a
 * creature template) do to its Armor Class, walking speed and saving throws:
 * the stored number plus the bonuses, each a term named after its source.
 *
 * Only `bonus` modifiers count. A `set` (Mage Armor's base) has no place on a
 * stat block, whose Armor Class is already as printed, and free-text
 * resistances stay text. The stat block is read loosely: a number that is not
 * there reads as missing, never as 0.
 */

import type { BreakdownTerm } from '../fifthEdition';
import { statTerms, type SourcedModifier } from './evaluate';
import type { AbilityKey, StatTarget } from './model';

export type NpcStat = 'ac' | 'speed' | `save.${AbilityKey}`;
export interface NpcStatValue { value: number; terms: BreakdownTerm[] }

const rec = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const num = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);

/** The walking speed of a stat block's speed text ("30 ft., fly 60 ft." gives 30), or null. */
export function npcWalkSpeed(speed: unknown): number | null {
  if (typeof speed !== 'string') return null;
  const walk = /(?:^|,)\s*(?:walk\s+)?(\d+)\s*(?:ft|feet)?/i.exec(speed);
  return walk ? Number(walk[1]) : null;
}

/** A stat block's speed of one kind ("30 ft., climb 30 ft., swim 40 ft." gives 30 for climb), or null where it lists none. */
export function npcSpeedOf(speed: unknown, kind: 'fly' | 'swim' | 'climb' | 'burrow'): number | null {
  if (typeof speed !== 'string') return null;
  const found = new RegExp(`\\b${kind}\\s+(\\d+)`, 'i').exec(speed);
  return found ? Number(found[1]) : null;
}

/**
 * Whether a sheet's effects give it a speed of `kind` (a feature's `set` or `bonus` on `speed.climb`): the speed's
 * number is the sheet's to show, this only says it has one, for what moving that way costs (utils/movementCost.ts).
 */
export function sheetHasSpeed(mods: readonly SourcedModifier[], kind: 'fly' | 'swim' | 'climb' | 'burrow'): boolean {
  const target: StatTarget = `speed.${kind}`;
  return mods.some(({ modifier: m }) => (m.kind === 'set' || m.kind === 'bonus') && m.target === target);
}

/** The stored value of a stat: its total as printed, a save derived from the ability score where it lists none. */
function stored(statBlock: unknown, stat: NpcStat): number | null {
  const block = rec(statBlock);
  if (stat === 'ac') return num(block.ac);
  if (stat === 'speed') return npcWalkSpeed(block.speed);
  const ability = stat.slice('save.'.length) as AbilityKey;
  const listed = num(rec(block.savingThrows)[ability]);
  if (listed !== null) return listed;
  const score = num(rec(block.abilities)[ability]);
  return score === null ? null : Math.floor((score - 10) / 2);
}

/**
 * A stat of an NPC's stat block with the bonuses of `mods` added, or null
 * where the stat block gives no number for it. The first term is the stored
 * value, labelled "Stat block".
 */
export function npcStatValue(statBlock: unknown, stat: NpcStat, mods: readonly SourcedModifier[]): NpcStatValue | null {
  const base = stored(statBlock, stat);
  if (base === null) return null;
  const targets: StatTarget[] = stat === 'ac' ? ['ac'] : stat === 'speed' ? ['speed.walk'] : [stat as StatTarget, 'save.all'];
  const terms = statTerms(targets, mods, {});
  return { value: base + terms.reduce((sum, t) => sum + t.amount, 0), terms: [{ label: 'Stat block', amount: base }, ...terms] };
}
