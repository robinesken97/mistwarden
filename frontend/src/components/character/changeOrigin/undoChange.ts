// Added for Mistwarden on 2027-01-02.
/** Takes a change of class, race or background back (utils/originUndo.ts). Says and draws nothing: its caller does, from what it answers. */
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { changedNames, changedSince, gearStays, wentBack } from '@/utils/originUndo';

type Sheet = FifthEditionCharacterData;

/** Where a change is taken back and for how long, said before it is saved (ChangeOriginWindow). */
export const whereUndoIs = (atTable: boolean) => `After saving, you can press Undo in the message at the top until you close it${atTable ? ', and after that the arrow in the top bar' : ''}.`;

/** What goes too, or does not come back, and the sheet it was asked about. Given to undoChange again it is the yes to it. */
export interface UndoAsked { /** As changedSince names them. */ parts: string[]; names: Record<string, string[]>; about: Sheet; /** The inventory stays as it is now. */ gear: boolean; /** The change traded it, so what it took does not come back. */ traded: boolean }
export type UndoneChange = { ask: UndoAsked } | { /** The inventory stayed as it is. */ gear: boolean; /** The abilities whose bonuses the server left as they were. */ kept: string[] };

/**
 * `save`: changes the sheet as stored now and saves it, again after a 409 (useSheetActions saveSheet). `change`: the sheets
 * from before it and right after it. With `ask` in the answer nothing was saved. Throws what `save` throws.
 */
export async function undoChange(
  save: (change: (sheet: Sheet) => Sheet, onKept: (abilities: string[]) => void) => Promise<unknown>,
  change: { before: Sheet; after: Sheet },
  agreed?: UndoAsked,
): Promise<UndoneChange> {
  const { before, after } = change;
  let kept: string[] = [], ask: UndoAsked | undefined, gear = false;
  try {
    await save((sheet) => {
      const back = wentBack(sheet, after, before), parts = changedSince(sheet, after);
      ask = undefined;
      gear = gearStays(sheet, after) && gearStays(sheet, before);
      // Undone already, its answer lost on the way.
      if (!changedSince(sheet, back).length) return sheet;
      const traded = gear && gearStays(after, before);
      // A yes is for the sheet it was asked about.
      if ((parts.length || traded) && !(agreed && agreed.traded === traded && !changedSince(sheet, agreed.about).length)) { ask = { parts, names: changedNames(sheet, after), about: sheet, gear, traded }; throw new Error('Ask first'); }
      return back;
    }, (abilities) => { kept = abilities; });
  } catch (error) {
    if (ask) return { ask };
    throw error;
  }
  return { gear, kept };
}
