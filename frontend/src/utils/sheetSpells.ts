// Added for Mistwarden on 2026-12-23.
/** The stored sheet's spells: what a feature gives, adding and removing. Adding and removing are pure and run again when a save is retried (saveSheet). */

import { listFullMessage } from '@/components/character-sheets/ListLimitNote';
import { SHEET_LIST_MAX } from '@/constants/sheetLimits';
import type { FifthEditionCharacterData as Sheet, FifthEditionSpell } from '@/types/game-systems';
import type { SpellSummary } from '@/types/spells';
import { withLibrarySpell } from '@/utils/libraryRows';
import { prepareSpell, type ClassSpells, type SpellToPrepare } from '@/utils/rules/classSpells';
import { innateSpells, type InnateSpell, type MappingRow } from '@/utils/rules/effects';

const spellsOf = (sheet: Sheet) => sheet.spellcasting?.spells ?? [];
const MOVED = 'The spell list changed meanwhile. Open the sheet again.';

function grown(sheet: Sheet, spells: FifthEditionSpell[]): Sheet {
  if (spells.length > SHEET_LIST_MAX && spells.length > spellsOf(sheet).length) throw new Error(listFullMessage(SHEET_LIST_MAX));
  return { ...sheet, spellcasting: { ...sheet.spellcasting, spells } };
}

/** The picked library spells, unprepared; one the sheet already has (added on another device) is left as it is. */
export const addLibrarySpells = (sheet: Sheet, picks: readonly (SpellSummary & { forClass?: string })[]): Sheet =>
  grown(sheet, picks.reduce<FifthEditionSpell[]>((spells, pick) => withLibrarySpell(spells, pick, sheet), spellsOf(sheet)));

/**
 * The spells of one class prepared or no longer, as one change (`SheetLive.changeSpells`): see rules/classSpells.ts prepareSpell. What is
 * taken away goes first, so a full list has room for what is added.
 */
export function prepareListSpells(sheet: Sheet, way: Pick<ClassSpells, 'name' | 'way' | 'ability'>, changes: ReadonlyArray<{ target: SpellToPrepare; on: boolean }>, mappings?: readonly MappingRow[]): Sheet {
  const next = [...changes].sort((a, b) => Number(a.on) - Number(b.on)).reduce((s, { target, on }) => prepareSpell(s, way, target, on, mappings), sheet);
  return next === sheet ? sheet : spellsOf(next).length > spellsOf(sheet).length ? grown(sheet, spellsOf(next)) : next;
}

/** A spell typed by hand (a character without a campaign). */
export const addTypedSpell = (sheet: Sheet, name: string, level: number, forClass?: string): Sheet =>
  grown(sheet, [...spellsOf(sheet), { name, level, prepared: false, ritual: false, concentration: false, ...(forClass && { class: forClass }) }]);

/**
 * The spell at `index`, checked to be the one the player tapped (name and library spell: two rows can share a name);
 * -1 is a cantrip typed by name alone, whatever the library knows under it. The editor's
 * removal: a prepared or always-prepared row goes the same way, and a concentration that is running stays (its End
 * then stands under Concentration).
 */
export function removeSpell(sheet: Sheet, index: number, name: string, librarySpellId?: string): Sheet {
  const typed = sheet.spellcasting?.cantrips ?? [];
  const at = index < 0 ? typed.indexOf(name) : index;
  const row = index < 0 ? undefined : spellsOf(sheet)[at];
  if ((index < 0 ? typed[at] !== name : row?.name !== name || row.librarySpellId !== librarySpellId)) throw new Error(MOVED);
  const keep = <T,>(list: readonly T[]) => list.filter((_, i) => i !== at);
  return {
    ...sheet,
    spellcasting: { ...sheet.spellcasting, ...(index < 0 ? { cantrips: keep(typed) } : { spells: keep(spellsOf(sheet)) }) },
  };
}

/**
 * The spells a feature gives without a slot that the Spells tab shows: those with a spell named (a pick made), but not a cantrip
 * cast at will that the sheet already lists, unless the player picked it: its row holds the only way to change the pick. Without a stored level the sheet's own row says whether it is one.
 */
export function innateEntries(sheet: Sheet | undefined): InnateSpell[] {
  if (!sheet) return [];
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  // Every list is optional on the stored sheet; reading a missing one threw.
  const { spells, cantrips } = sheet.spellcasting ?? {};
  const own = Array.isArray(spells) ? spells : [];
  const typed = Array.isArray(cantrips) ? cantrips : [];
  return innateSpells(sheet).filter((i) => i.spell && !(!i.pick && !i.uses && !i.level
    && (typed.some((name) => same(name, i.spell!)) || own.some((s) => same(s.name, i.spell!) && (i.level ?? s.level) === 0))));
}
