// Added for Mistwarden on 2026-12-23.
/** Adds and removes spells on the stored sheet. Pure: each runs again when a save is retried (saveSheet). */

import { listFullMessage } from '@/components/character-sheets/ListLimitNote';
import { SHEET_LIST_MAX } from '@/constants/sheetLimits';
import type { FifthEditionCharacterData as Sheet, FifthEditionSpell } from '@/types/game-systems';
import type { SpellSummary } from '@/types/spells';
import { withLibrarySpell } from '@/utils/libraryRows';

const spellsOf = (sheet: Sheet) => sheet.spellcasting?.spells ?? [];
const MOVED = 'The spell list changed meanwhile. Open the sheet again.';

function grown(sheet: Sheet, spells: FifthEditionSpell[]): Sheet {
  if (spells.length > SHEET_LIST_MAX && spells.length > spellsOf(sheet).length) throw new Error(listFullMessage(SHEET_LIST_MAX));
  return { ...sheet, spellcasting: { ...sheet.spellcasting, spells } };
}

/** The picked library spells, unprepared; one the sheet already has (added on another device) is left as it is. */
export const addLibrarySpells = (sheet: Sheet, picks: readonly (SpellSummary & { forClass?: string })[]): Sheet =>
  grown(sheet, picks.reduce<FifthEditionSpell[]>((spells, pick) => withLibrarySpell(spells, pick, sheet), spellsOf(sheet)));

/** A spell typed by hand (a character without a campaign). */
export const addTypedSpell = (sheet: Sheet, name: string, level: number, forClass?: string): Sheet =>
  grown(sheet, [...spellsOf(sheet), { name, level, prepared: false, ritual: false, concentration: false, ...(forClass && { class: forClass }) }]);

/**
 * The spell at `index`, checked to be the one the player tapped (name and library spell: two rows can share a name);
 * -1 is a cantrip typed by name alone. The editor's
 * removal: a prepared or always-prepared row goes the same way, and a concentration that is running stays (its End
 * then stands under Concentration).
 */
export function removeSpell(sheet: Sheet, index: number, name: string, librarySpellId?: string): Sheet {
  const typed = sheet.spellcasting?.cantrips ?? [];
  const at = index < 0 ? typed.indexOf(name) : index;
  const row = index < 0 ? undefined : spellsOf(sheet)[at];
  if ((index < 0 ? typed[at] : row?.name) !== name || row?.librarySpellId !== librarySpellId) throw new Error(MOVED);
  const keep = <T,>(list: readonly T[]) => list.filter((_, i) => i !== at);
  return {
    ...sheet,
    spellcasting: { ...sheet.spellcasting, ...(index < 0 ? { cantrips: keep(typed) } : { spells: keep(spellsOf(sheet)) }) },
  };
}
