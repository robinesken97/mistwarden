// Added for Mistwarden on 2027-01-01.
/**
 * Fortune dice (the campaign's `fortuneDice` rule): 5 plus half the level, rounded down, new at each level and none kept
 * from the one before. One adds a d6 to an attack roll, check or save after it, or turns the failed death save just rolled
 * into a success (backend services/fortuneSave.ts, which alone does that). The sheet keeps what is left with the level it was counted at, so a new level refills it by itself.
 */

import { totalLevel } from '@/utils/rules/fifthEdition';
import type { FifthEditionCharacterData as Sheet } from '@/types/game-systems';

export const fortuneDiceMax = (sheet: Sheet): number => 5 + Math.floor(totalLevel(sheet) / 2);

export function fortuneDiceLeft(sheet: Sheet): number {
  const kept = sheet.fortuneDice;
  const max = fortuneDiceMax(sheet);
  return kept && kept.level === totalLevel(sheet) ? Math.min(max, Math.max(0, kept.left)) : max;
}

export function setFortuneDice(sheet: Sheet, left: number): Sheet {
  return { ...sheet, fortuneDice: { level: totalLevel(sheet), left: Math.min(fortuneDiceMax(sheet), Math.max(0, Math.floor(left))) } };
}

export function spendFortuneDie(sheet: Sheet): Sheet {
  const left = fortuneDiceLeft(sheet);
  if (left < 1) throw new Error('No fortune dice left.');
  return setFortuneDice(sheet, left - 1);
}
