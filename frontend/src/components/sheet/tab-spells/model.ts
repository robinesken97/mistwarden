// Added for Mistwarden on 2026-12-23.
/** What the Spells tab derives from the sheet. The rows are SpellcastingBlock's, private there. */

import { innateEntries } from '@/components/character-sheets/fifth-edition/components/SpellcastingBlock';
import { castingTimeOf, spellCost, type Cost } from '@/components/character-sheets/fifth-edition/components/useSpellCast';
import type { FifthEditionCharacterData, FifthEditionSpell as Spell, FifthEditionSpellcasting as Spellcasting } from '@/types/game-systems';
import type { SpellSummary } from '@/types/spells';
import type { InnateSpell } from '@/utils/rules/effects';
import { countsAsPrepared, isPrepared, slotChips, spellIsToPrepare } from '@/utils/rules/fifthEdition';
import { levelName, type SlotPool } from '@/utils/sheetMechanics';

export type SpellFilter = 'all' | Cost | 'ritual' | 'concentration';

export interface SpellsRow {
  spell: Spell;
  linked: SpellSummary | null;
  /** Its place in the sheet's spell list; -1 for a cantrip typed by name alone and for an innate spell. */
  index: number;
  innate?: InnateSpell;
}

export interface SlotPoolCount { pool: SlotPool; total: number; left: number }
export interface LevelGroup { level: number; title: string; rows: SpellsRow[]; pools: SlotPoolCount[] }

const ownSpells = (s: Spellcasting | undefined): Spell[] => (Array.isArray(s?.spells) ? s.spells : []);
const typedCantrips = (s: Spellcasting | undefined): string[] => (Array.isArray(s?.cantrips) ? s.cantrips : []);

/** What the library is asked to link: the sheet's spells, then the innate ones by name (spellsRows reads them in this order). */
export function linkRows(sheet: FifthEditionCharacterData) {
  return [...ownSpells(sheet.spellcasting), ...innateEntries(sheet).map((innate) => ({ byName: innate.spell! }))];
}

/** The sheet's spells, the cantrips typed by name, and what a feature gives without a slot. */
export function spellsRows(sheet: FifthEditionCharacterData, linked: ReadonlyArray<SpellSummary | null | undefined>): SpellsRow[] {
  const spells = ownSpells(sheet.spellcasting);
  const innate = innateEntries(sheet).map((entry, k): SpellsRow => {
    const at = spells.findIndex((own) => own.name.toLowerCase() === entry.spell!.toLowerCase());
    const own = at >= 0 ? spells[at] : undefined;
    const lib = (at >= 0 ? linked[at] : null) ?? linked[spells.length + k] ?? null;
    return {
      spell: {
        ...own, name: own?.name ?? entry.spell!, level: lib?.level ?? own?.level ?? entry.level, prepared: true, ritual: false,
        concentration: entry.concentration || !!own?.concentration || !!lib?.concentration, alwaysPrepared: undefined, librarySpellId: own?.librarySpellId ?? lib?.id,
        ability: entry.ability, class: entry.class, fromChoice: undefined,
      },
      linked: lib, index: -1, innate: entry,
    };
  });
  return [
    ...spells.map((spell, index) => ({ spell, linked: linked[index] ?? null, index })),
    ...typedCantrips(sheet.spellcasting).map((name) => ({ spell: { name, level: 0, prepared: true, ritual: false, concentration: false }, linked: null, index: -1 })),
    ...innate,
  ];
}

/** An innate spell stands under the level it is cast at. */
export const levelOf = (row: SpellsRow) => row.innate?.level ?? row.spell.level;

/**
 * One group per level with a shown spell; unfiltered also each level that only has slots. A pact pool stands beside the level's own.
 * The spell concentrated on (`held`) stays under every filter: its row holds the only End.
 */
export function levelGroups(spellcasting: Spellcasting | undefined, rows: readonly SpellsRow[], filter: SpellFilter, held?: string): LevelGroup[] {
  const chips = slotChips({ spellcasting });
  const shown = rows.filter((row) => filter === 'all' || row.spell.name === held
    || (filter === 'ritual' || filter === 'concentration' ? row.spell[filter] : spellCost(castingTimeOf(row))?.cost === filter));
  const levels = [...new Set([...shown.map(levelOf), ...(filter === 'all' ? chips.map((chip) => chip.level) : [])])].sort((a, b) => a - b);
  return levels.map((level) => ({
    level,
    title: level === 0 ? 'Cantrips' : level > 0 ? levelName(level) : 'Other spells',
    rows: shown.filter((row) => levelOf(row) === level),
    pools: chips.filter((chip) => chip.level === level)
      .map((chip) => ({ pool: chip.label === 'Pact' ? 'pact' as const : chip.level, total: chip.total, left: chip.total - chip.expended })),
  }));
}

/** The ring's mark: a bonus action, a reaction, or a casting time longer than an action; an action has none. */
export function markOf(castingTime: string | null | undefined): 'bonus' | 'reaction' | 'long' | undefined {
  const read = spellCost(castingTime);
  if (!read || read.cost === 'action') return undefined;
  return read.cost ?? 'long';
}

/** A levelled spell of a class that prepares; one always prepared is listed too, locked. */
export const isPreparable = (sheet: FifthEditionCharacterData, row: SpellsRow, edition?: string) =>
  row.index >= 0 && row.spell.level > 0 && (!!row.spell.alwaysPrepared || spellIsToPrepare(sheet, row.spell.class, row.linked?.classes, edition));

export const isUnprepared = (sheet: FifthEditionCharacterData, row: SpellsRow, prepares: boolean, edition?: string) =>
  prepares && isPreparable(sheet, row, edition) && !isPrepared(row.spell);

/** A spell's identity through a list that moves under an open choice. */
export const spellKey = (spell: Spell) => `${spell.class ?? ''}/${spell.name}`;

/** Prepare mode's open choice: what stands on (`draft` over the sheet) and what closing would save. A spell that is gone is left out. */
export function prepareState(spells: readonly Spell[], preparable: readonly SpellsRow[], draft: ReadonlyMap<string, boolean>, max: number | undefined) {
  const next = spells.map((spell) => (draft.has(spellKey(spell)) ? { ...spell, prepared: draft.get(spellKey(spell))! } : spell));
  const count = next.filter(countsAsPrepared).length;
  return {
    count,
    /** The closing button's words say Done: nothing left to choose, or the maximum reached (over it is the DM's call). */
    complete: max === undefined || count >= max || preparable.every((row) => isPrepared(next[row.index]!)),
    changes: spells.flatMap((spell, index) => {
      const on = draft.get(spellKey(spell));
      return on === undefined || on === !!spell.prepared ? [] : [{ index, name: spell.name, on }];
    }),
  };
}
