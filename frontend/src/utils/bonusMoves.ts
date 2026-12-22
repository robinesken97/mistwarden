// Added for Mistwarden on 2026-12-22.
/**
 * Which standard actions a sheet also takes as a bonus action (SRD 5.1): Cunning Action's Dash, Disengage and Hide at no
 * cost; else Step of the Wind's Dash and Disengage for 1 ki, read from the Ki feature's pool.
 */
import { collectSheetFeatures } from '@/utils/featureEntries';
import { baseFeatureName } from '@/utils/rules/effects';
import { sheetPools } from '@/utils/featureBlocks';
import type { FifthEditionCharacterData as Sheet } from '@/types/game-systems/fifthEdition';

export type BonusAction = 'dash' | 'disengage' | 'hide';
export interface BonusMove { ki?: { left: number; max: number } }

/** The sheet's ki pool, undefined where it has none (a monk has one from 2nd level). */
export const kiPool = (sheet: Sheet) => sheetPools(sheet).find((p) => ['ki', 'ki points'].includes(baseFeatureName(p.name)) && p.max > 0);

export function bonusMoves(sheet: Sheet | undefined): Partial<Record<BonusAction, BonusMove>> {
  if (!sheet) return {};
  if (collectSheetFeatures(sheet).some((f) => baseFeatureName(f.name) === 'cunning action')) return { dash: {}, disengage: {}, hide: {} };
  const pool = kiPool(sheet);
  if (!pool) return {};
  const ki = { left: pool.remaining, max: pool.max };
  return { dash: { ki }, disengage: { ki } };
}
