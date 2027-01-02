// Added for Mistwarden on 2026-12-25.
/**
 * The character sheet the table was last asked for. The map's token menu, Initiative, Party and the DM's overview ask;
 * the sheet's host (components/sheet/SheetHost.tsx), mounted once for the table, reads the character and shows it.
 */

import { create } from 'zustand';

/** `tokenId`, `mapId`: the token it is opened from and its map, which decide under which name its rolls go and to whom. */
export interface SheetRef {
  characterId: string;
  tokenId?: string;
  mapId?: string;
}

/** Whose ring the rail's Sheet entry shows. */
export interface ShownCharacter {
  name: string;
  player: boolean;
  /** The colour round the panel while the sheet has the character's picture (DesktopTable). */
  edge?: string;
}

interface OpenSheetState {
  /** A new object for each time it is asked for. `quiet`: the panel stays as it is. */
  asked: (SheetRef & { quiet?: boolean }) | null;
  /** Counts the sheets shown on request: the table brings its panel up on each. */
  raised: number;
  shown: ShownCharacter | null;
  /** The character whose sheet opens its rest window once it shows: a rest card's (`openRest`). */
  resting: string | null;
}

export const useOpenSheet = create<OpenSheetState>(() => ({ asked: null, raised: 0, shown: null, resting: null }));

/** Bring up a character's sheet with the rest window of its open card (tableCardsStore `rests`). */
export const openRest = (characterId: string) => useOpenSheet.setState({ asked: { characterId }, resting: characterId });

export const openSheet = (asked: SheetRef & { quiet?: boolean }) => useOpenSheet.setState({ asked: { ...asked } });
