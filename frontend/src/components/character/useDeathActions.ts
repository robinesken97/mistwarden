// Added for Mistwarden on 2026-12-22.
/**
 * Stabilize and Revive on the sheet's Death Saves block (owner and GM). Each is checked inside the save, on the sheet as
 * stored then: a second press or a second device that finds nothing to do writes nothing. A saved one is said in the log.
 */
import { useRef } from 'react';
import { randomId } from '@/utils/uuid';
import { reviveSheet, stabilizeSheet } from '@/utils/sheetMechanics';
import { lineText } from '@/utils/logLine';
import { exhaustionHitPointMaximum, type ExhaustionRule } from '@/utils/rules/fifthEdition';
import { deathSaveStatus, diedOfExhaustion, makesDeathSave } from '@/utils/rules/hitPoints';
import type { FifthEditionCharacterData as Sheet } from '@/types/game-systems/fifthEdition';

export const isDying = (sheet: Sheet) => makesDeathSave(sheet.hp, sheet.deathSaves, sheet.exhaustionLevel);
export const isDead = (sheet: Sheet) => diedOfExhaustion(sheet.exhaustionLevel) || (sheet.hp?.current === 0 && deathSaveStatus(sheet.deathSaves).dead);

export function stabilized(sheet: Sheet): Sheet {
  if (!isDying(sheet)) throw new Error('This creature is not dying.');
  return stabilizeSheet(sheet);
}

/** Exhaustion 6 killed it: it comes back at 5, else it would be dead again at once. No more hit points than the exhaustion left allows. */
export function revived(sheet: Sheet, spell: string, id: string, rule?: ExhaustionRule): Sheet {
  if (!isDead(sheet)) throw new Error('This creature is not dead.');
  const back = reviveSheet(sheet, spell, id);
  const next = diedOfExhaustion(sheet.exhaustionLevel) ? { ...back, exhaustionLevel: 5 } : back;
  const hp = next.hp!;
  return { ...next, hp: { ...hp, current: Math.max(1, Math.min(hp.current, exhaustionHitPointMaximum(hp.maximum, next.exhaustionLevel, rule))) } };
}

export interface DeathActions {
  stabilize: () => void;
  revive: (spell: string) => void;
}

/** `say` puts a line in the log; absent where the sheet's rolls are secret. */
export function useDeathActions(move: (change: (sheet: Sheet) => Sheet, failed: string) => Promise<boolean>, say?: (line: string) => Promise<void>, rule?: ExhaustionRule): DeathActions {
  const running = useRef(false);
  const once = (change: (sheet: Sheet) => Sheet, line: string) => {
    if (running.current) return;
    running.current = true;
    void move(change, 'The sheet could not be saved.').then((done) => (done ? say?.(line) : undefined)).finally(() => { running.current = false; });
  };
  return {
    stabilize: () => once(stabilized, lineText('is now', 'stable')),
    revive: (spell) => {
      const id = randomId();
      once((sheet) => revived(sheet, spell, id, rule), lineText('is revived with', spell));
    },
  };
}
