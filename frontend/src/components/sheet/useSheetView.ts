// Added for Mistwarden on 2026-12-25.
/**
 * How this browser shows a character's sheet, chosen in its "...": everything in one column, and real dice at the table
 * (the sheet rolls nothing). Kept per character; the menu, the sheet and its actions read the same.
 */

import { useCallback } from 'react';
import { create } from 'zustand';
import { optionalStorage } from '@/utils/optionalStorage';

export interface SheetViewChoice {
  /** Unset: the page's default. */
  oneColumn?: boolean;
  realDice?: boolean;
}

const key = (characterId: string) => `sheet-view:${characterId}`;

/** The choice as stored, for code that asks outside a render. */
export function readSheetView(characterId: string): SheetViewChoice {
  try {
    const stored: unknown = JSON.parse(optionalStorage.getItem(key(characterId)) ?? '{}');
    return stored && typeof stored === 'object' ? stored : {};
  } catch {
    return {};
  }
}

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
