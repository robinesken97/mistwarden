// Added for Mistwarden on 2026-12-25.
/**
 * How this browser shows a character's sheet, chosen in its "...": everything in one column, and real dice at the table
 * (the sheet rolls nothing). Kept per character; the menu, the sheet and its actions read the same.
 */

import { useCallback, useEffect } from 'react';
import { create } from 'zustand';
import { optionalStorage } from '@/utils/optionalStorage';

export interface SheetViewChoice {
  /** Unset: the page's default. */
  oneColumn?: boolean;
  realDice?: boolean;
}

const PREFIX = 'sheet-view:';
const key = (characterId: string) => `${PREFIX}${characterId}`;

/** The choice as stored, for code that asks outside a render. */
export function readSheetView(characterId: string): SheetViewChoice {
  try {
    const stored: unknown = JSON.parse(optionalStorage.getItem(key(characterId)) ?? '{}');
    return stored && typeof stored === 'object' ? stored : {};
  } catch {
    return {};
  }
}

/** The characters whose dice this browser's player throws by hand, as stored. */
export const handDiceHere = (): string[] => optionalStorage.keys().flatMap((k) => (k.startsWith(PREFIX) && readSheetView(k.slice(PREFIX.length)).realDice ? [k.slice(PREFIX.length)] : [])).slice(0, 100);

/** Drawn again after a choice; the choice itself is read from the storage. */
const useChoices = create(() => ({ made: 0 }));

export function useSheetView(characterId: string) {
  useChoices((s) => s.made);
  const view = readSheetView(characterId);
  const set = useCallback((patch: SheetViewChoice) => {
    optionalStorage.setItem(key(characterId), JSON.stringify({ ...readSheetView(characterId), ...patch }));
    useChoices.setState((s) => ({ made: s.made + 1 }));
  }, [characterId]);
  return { ...view, set };
}

/** Tell the server whose dice are thrown by hand here, on each join and with each change: it asks for their saves then, and rolls none of them by itself. */
export function useTellHandDice(socket: { emitDiceHand: (characterIds: string[]) => void }, joinedEpoch: number): void {
  const made = useChoices((s) => s.made);
  useEffect(() => { if (joinedEpoch) socket.emitDiceHand(handDiceHere()); }, [socket, joinedEpoch, made]);
}
