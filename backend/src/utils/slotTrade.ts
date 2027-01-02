// Added for Mistwarden on 2027-01-02.
/** A trade of a feature's points or uses for a spell slot, and of a slot for them, on a 5E sheet (rules/effects/model.ts SlotTrade). Pure; services/featureUse.ts writes it. */

import { SPELL_SLOTS_MAX } from '../validators/game-systems/sheetLimits';
import { collectSheetFeatures, type FeatureEntry } from './featureEntries';
import { spellcastingAfterSlot, withFeatures } from './featureSpend';
import { namedCostAfter, namedCostBack } from './rules/effects/dice';
import type { SlotTrade } from './rules/effects/model';
import { readFeaturePool } from './rules/fifthEdition';
import { readFeatureUses } from './featureEntries';
import { baseFeatureName } from './rules/effects/srdFeatures';

type Slot = { total: number; expended: number };
interface Casting { slots?: Record<string, Slot>; pactSlots?: Slot & { level: number }; createdSlots?: Record<string, number> }
const LEVELS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
const ORDINAL = (n: number): string => `${n}${['st', 'nd', 'rd'][n - 1] ?? 'th'}`;

/** Spellcasting with one slot more of `level`: a new one, which a long rest takes away again, or with `spent` a spent one back. */
function withSlot(casting: Casting, level: number, spent: boolean): Casting | string {
  const key = String(level);
  const own = casting.slots?.[key] ?? { total: 0, expended: 0 };
  if (spent) {
    if (own.expended > 0) return { ...casting, slots: { ...casting.slots, [key]: { ...own, expended: own.expended - 1 } } };
    const pact = casting.pactSlots;
    return pact?.level === level && pact.expended > 0 ? { ...casting, pactSlots: { ...pact, expended: pact.expended - 1 } } : `No spent slot of ${ORDINAL(level)} level`;
  }
  if (own.total >= SPELL_SLOTS_MAX) return `A sheet holds no more than ${SPELL_SLOTS_MAX} slots of a level`;
  return {
    ...casting,
    slots: { ...Object.fromEntries(LEVELS.map((l) => [l, { total: 0, expended: 0 }])), ...casting.slots, [key]: { ...own, total: own.total + 1 } },
    createdSlots: { ...casting.createdSlots, [key]: (casting.createdSlots?.[key] ?? 0) + 1 },
  };
}

/** What `name` has spent of its pool, else of its uses; null where it counts neither. */
const spentOf = (entry: FeatureEntry | undefined): number | null => (entry ? readFeaturePool(entry.pool)?.used ?? readFeatureUses(entry.uses)?.used ?? null : null);

/** The names of the feature whose points or uses the trade is of. */
export const traded = (trade: SlotTrade, name: string): string[] => (trade.from ? [trade.from].flat() : [name]);

/** The sheet after one trade by the feature `name`, or why there is none. What it takes of the feature's own uses as a limit is the caller's. */
export function sheetAfterTrade(sheet: Record<string, unknown>, name: string, trade: SlotTrade, way: 'slot' | 'points', level: number): Record<string, unknown> | string {
  const features = collectSheetFeatures(sheet);
  const casting = (sheet.spellcasting ?? {}) as Casting;
  const names = traded(trade, name);
  if (way === 'slot') {
    if (!trade.slot) return `${name} gives no spell slot`;
    const cost = trade.slot.costs[level - 1];
    if (cost === undefined) return `${name} gives a slot of ${ORDINAL(trade.slot.costs.length)} level at most`;
    const spent = namedCostAfter(features, names, cost, sheet);
    if ('problem' in spent) return spent.problem;
    const spellcasting = withSlot(casting, level, trade.slot.spent === true);
    return typeof spellcasting === 'string' ? spellcasting : { ...withFeatures(sheet, spent.features), spellcasting };
  }
  const { points } = trade;
  if (!points) return `${name} takes no spell slot`;
  if (level > (points.highest ?? 9)) return `${name} takes a slot of ${ORDINAL(points.highest!)} level at most`;
  const wanted = names.map(baseFeatureName);
  const payer = features.find((f) => wanted.includes(baseFeatureName(f.name)));
  const spent = spentOf(payer);
  if (!payer || spent === null) return `${names[0]} counts nothing on the sheet`;
  if (spent === 0) return `${payer.name} is full`;
  const spellcasting = spellcastingAfterSlot(sheet, level);
  if (!spellcasting) return `No level ${level} slot left`;
  return { ...withFeatures(sheet, namedCostBack(features, payer.name, points.each ?? points.perLevel! * level)), spellcasting };
}
