// Added for Mistwarden on 2027-01-01.
/**
 * Hero points (the campaign's `heroPoints` rule): 5 plus half the level, rounded down, new at each level and none kept
 * from the one before. One adds a d6 to an attack roll, check or save after it, or turns a failed death save into a
 * success. The sheet keeps what is left with the level it was counted at, so a new level refills it by itself.
 */

import { totalLevel } from '@/utils/rules/fifthEdition';
import type { FifthEditionCharacterData as Sheet } from '@/types/game-systems';

export const heroPointsMax = (sheet: Sheet): number => 5 + Math.floor(totalLevel(sheet) / 2);

export function heroPointsLeft(sheet: Sheet): number {
  const kept = sheet.heroPoints;
  const max = heroPointsMax(sheet);
  return kept && kept.level === totalLevel(sheet) ? Math.min(max, Math.max(0, kept.left)) : max;
}

export function setHeroPoints(sheet: Sheet, left: number): Sheet {
  return { ...sheet, heroPoints: { level: totalLevel(sheet), left: Math.min(heroPointsMax(sheet), Math.max(0, Math.floor(left))) } };
}

export function spendHeroPoint(sheet: Sheet): Sheet {
  const left = heroPointsLeft(sheet);
  if (left < 1) throw new Error('No hero points left.');
  return setHeroPoints(sheet, left - 1);
}

/** One failed death save turned into a success, for a hero point. */
export function turnDeathSave(sheet: Sheet): Sheet {
  const saves = sheet.deathSaves;
  if (!saves?.failures) throw new Error('No failed death save to turn.');
  return spendHeroPoint({ ...sheet, deathSaves: { ...saves, failures: saves.failures - 1, successes: Math.min(3, saves.successes + 1) } });
}
