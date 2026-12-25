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
}

interface OpenSheetState {
  /** A new object for each time it is asked for. `quiet`: the panel stays as it is. */
  asked: (SheetRef & { quiet?: boolean }) | null;
  /** Counts the sheets shown on request: the table brings its panel up on each. */
  raised: number;
  shown: ShownCharacter | null;
}

export const useOpenSheet = create<OpenSheetState>(() => ({ asked: null, raised: 0, shown: null }));

export const openSheet = (asked: SheetRef & { quiet?: boolean }) => useOpenSheet.setState({ asked: { ...asked } });
