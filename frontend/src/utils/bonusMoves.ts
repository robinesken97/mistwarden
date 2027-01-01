// Added for Mistwarden on 2026-12-22.
/**
 * What a sheet's features let it do as a bonus action besides attacks and spells (SRD 5.1), as data: `bonusActions`.
 * `bonusMoves` reads from it which standard actions the turn card offers both ways: Dash, Disengage, Hide, Dodge and Use
 * an Object, the way that costs nothing (Cunning Action, Fast Hands) before the one that costs ki (Step of the Wind).
 */
import { collectSheetFeatures } from '@/utils/featureEntries';
import { baseFeatureName, bonusActionMoves, collectModifiers } from '@/utils/rules/effects';
import { sheetPools } from '@/utils/featureBlocks';
import type { EffectView } from '@/types/effects';
import type { FifthEditionCharacterData as Sheet } from '@/types/game-systems/fifthEdition';

const BONUS_MOVES = ['dash', 'disengage', 'hide', 'dodge', 'useObject'] as const;
export type BonusAction = (typeof BONUS_MOVES)[number];
export interface BonusMove { ki?: { left: number; max: number } }

/** A standard action by its key in the turn economy, or one of Fast Hands' own: a Sleight of Hand check, thieves' tools on a trap or a lock. */
export type BonusUse = BonusAction | 'sleightOfHand' | 'thievesTools';
/** What it costs, from the pool of the feature that goes by one of `from`. */
interface BonusCost { from: readonly string[]; amount: number }
/** One bonus action a feature gives: any one of `does`, for `cost` where it has one, with what is left to pay it. */
export interface BonusActionOption { feature: string; does: readonly BonusUse[]; cost?: BonusCost & { left: number; max: number } }

const KI = { from: ['Ki', 'Ki Points'], amount: 1 } as const;
/** The SRD's: the free ones are had by their name on the sheet, Ki gives its two (from 2nd level) and a sheet need not list them. */
const BONUS_ACTIONS: ReadonlyArray<{ feature: string; does: readonly BonusUse[]; cost?: BonusCost }> = [
  { feature: 'Cunning Action', does: ['dash', 'disengage', 'hide'] },
  { feature: 'Vanish', does: ['hide'] },
  { feature: 'Patient Defense', does: ['dodge'], cost: KI },
  { feature: 'Step of the Wind', does: ['disengage', 'dash'], cost: KI },
];

/** The sheet's ki pool, undefined where it has none (a monk has one from 2nd level). */
export const kiPool = (sheet: Sheet) => sheetPools(sheet).find((p) => KI.from.some((name) => baseFeatureName(name) === baseFeatureName(p.name)) && p.max > 0);

/** The bonus actions the sheet's features give: a free one where the feature is listed, one for ki where the sheet has a ki pool, an empty one included. `effects`: the table's on the character, which switch on the states some wait for. */
export function bonusActions(sheet: Sheet | undefined, effects: readonly EffectView[] = []): BonusActionOption[] {
  if (!sheet) return [];
  const listed = new Set(collectSheetFeatures(sheet).map((f) => baseFeatureName(f.name)));
  const pool = kiPool(sheet);
  // Those a feature or a species gives as data (`bonusAction`: Fast Hands), as free as the listed ones.
  // A kind of spell (`castCantrip`, `castEvocation`) is no standard action: the server takes it with the cast (combatCosts.ts).
  const written = bonusActionMoves(collectModifiers({ sheet, applied: effects.filter((e) => !e.pending).map((e) => e.effect) })).flatMap(({ feature, does }): BonusActionOption[] => {
    const uses = does.filter((move): move is Extract<typeof move, BonusUse> => !move.startsWith('cast'));
    return uses.length ? [{ feature, does: uses }] : [];
  });
  // Vanish comes by the ranger level as well: listed too, it is one.
  const given = new Set(written.map((w) => baseFeatureName(w.feature)));
  return [...BONUS_ACTIONS.filter((a) => !given.has(baseFeatureName(a.feature))).flatMap(({ cost, ...action }): BonusActionOption[] => {
    if (!cost) return listed.has(baseFeatureName(action.feature)) ? [action] : [];
    return pool ? [{ ...action, cost: { ...cost, left: pool.remaining, max: pool.max } }] : [];
  }), ...written];
}

export function bonusMoves(sheet: Sheet | undefined, effects?: readonly EffectView[]): Partial<Record<BonusAction, BonusMove>> {
  const given = bonusActions(sheet, effects);
  return Object.fromEntries(BONUS_MOVES.flatMap((action) => {
    const ways = given.filter((a) => a.does.includes(action));
    const way = ways.find((a) => !a.cost) ?? ways[0];
    return way ? [[action, way.cost ? { ki: { left: way.cost.left, max: way.cost.max } } : {}]] : [];
  }));
}
