// Added for Mistwarden on 2026-12-23.
/** What the new sheet takes and what its four tabs get. The sheet's input is the old view's, so a host swaps one for the other. */

import type { ComponentProps } from 'react';
import type { FifthEditionCharacterView } from '@/components/character-sheets/fifth-edition/FifthEditionCharacterView';
import type { SheetLive } from '@/components/character-sheets/fifth-edition/sheetLive';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import type { Modifiers, SheetCore } from './model/core';
import type { SheetRoll } from './useSheetRoll';

export type SheetProps = ComponentProps<typeof FifthEditionCharacterView> & {
  /** "One column" (useSheetView) where this browser chose neither way. */
  oneColumnByDefault?: boolean;
  /** Set by the Sheet for its tabs: everything in one column, and nothing rolls (real dice). */
  column?: boolean;
  /** The player rolls real dice (the sheet's switch): what a roll came to may be typed. */
  realDice?: boolean;

  /** The table's: the token the sheet was opened from, and whom it is shown to. */
  tokenId?: string;
  viewerId?: string;
};

export type SheetTabId = 'sheet' | 'inventory' | 'spells' | 'effects';

/** One row of a tab is open at a time; the key is the row's own, held per tab by the sheet. */
export interface OpenRow {
  key: string | null;
  toggle: (key: string) => void;
}

export interface TabProps {
  data: FifthEditionCharacterData;
  mods: Modifiers;
  roll: SheetRoll;
  live?: SheetLive;
  /** The sheet's derivations: roll notes, locks, the form, load and the exhaustion rule. */
  core: SheetCore;
  openRow: OpenRow;
  props: SheetProps;
}
