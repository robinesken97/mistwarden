// Added for Mistwarden on 2026-12-22.
/**
 * Stabilize and Revive on the sheet's Death Saves block (owner and GM). Each is checked inside the save, on the sheet as
 * stored then: a second press or a second device that finds nothing to do writes nothing.
 */
import { useRef } from 'react';
import { randomId } from '@/utils/uuid';
import { reviveSheet, stabilizeSheet } from '@/utils/sheetMechanics';
import { deathSaveStatus, diedOfExhaustion, makesDeathSave } from '@/utils/rules/hitPoints';
import type { FifthEditionCharacterData as Sheet } from '@/types/game-systems/fifthEdition';

export const isDying = (sheet: Sheet) => makesDeathSave(sheet.hp, sheet.deathSaves, sheet.exhaustionLevel);
export const isDead = (sheet: Sheet) => diedOfExhaustion(sheet.exhaustionLevel) || (sheet.hp?.current === 0 && deathSaveStatus(sheet.deathSaves).dead);

export function stabilized(sheet: Sheet): Sheet {
  if (!isDying(sheet)) throw new Error('This creature is not dying.');
  return stabilizeSheet(sheet);
}

/** Exhaustion 6 killed it: it comes back at 5, else it would be dead again at once. */
export function revived(sheet: Sheet, spell: string, id: string): Sheet {
  if (!isDead(sheet)) throw new Error('This creature is not dead.');
  const next = reviveSheet(sheet, spell, id);
  return diedOfExhaustion(sheet.exhaustionLevel) ? { ...next, exhaustionLevel: 5 } : next;
}

export interface DeathActions {
  stabilize: () => void;
  revive: (spell: string) => void;
}

export function useDeathActions(move: (change: (sheet: Sheet) => Sheet, failed: string) => Promise<boolean>): DeathActions {
  const running = useRef(false);
  const once = (change: (sheet: Sheet) => Sheet, failed: string) => {
    if (running.current) return;
    running.current = true;
    void move(change, failed).finally(() => { running.current = false; });
  };
  return {
    stabilize: () => once(stabilized, 'The sheet could not be saved.'),
    revive: (spell) => {
      const id = randomId();
      once((sheet) => revived(sheet, spell, id), 'The sheet could not be saved.');
    },
  };
}
