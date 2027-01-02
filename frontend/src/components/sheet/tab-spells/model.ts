// Added for Mistwarden on 2026-12-23.
/** What the Spells tab derives from the sheet. */

import { innateEntries } from '@/utils/sheetSpells';
import { castingTimeOf, spellCost, type Cost } from '@/components/character-sheets/fifth-edition/components/useSpellCast';
import type { FifthEditionCharacterData, FifthEditionConcentration, FifthEditionSpell as Spell, FifthEditionSpellcasting as Spellcasting } from '@/types/game-systems';
import type { SpellSummary } from '@/types/spells';
import { castsFreely, sheetModifiers, type InnateSpell, type SourcedModifier } from '@/utils/rules/effects';
import { mappingKeyParts } from '@/utils/rules/effects/srdFeatures';
import { countsAsPrepared, fifthEditionPreparedMax, isPrepared, sheetClassLevels, slotChips, spellIsToPrepare, type AbilityKey, type Breakdown } from '@/utils/rules/fifthEdition';
import type { OpenClassSpells, OpenSpell } from '@/utils/rules/classSpells';
import { castingClasses, spellClass } from '@/utils/rules/spellAbility';
import { concentratesOn, levelName, type SlotPool } from '@/utils/sheetMechanics';

export type SpellFilter = 'all' | Cost | 'ritual' | 'concentration';

export interface SpellsRow {
  spell: Spell;
  linked: SpellSummary | null;
  /** Its place in the sheet's spell list; -1 for a cantrip typed by name alone and for an innate spell. */
  index: number;
  innate?: InnateSpell;
  /** The feature whose spell this row casts with a slot, beside the free use of its innate row. */
  slotsBy?: string;
  /** In prepare mode, its place on the list of a class that prepares from the whole of it; with index -1 the sheet has no row of it yet. */
  list?: ListPlace;
}
export interface ListPlace { cls: OpenClassSpells<SpellSummary>; spell: OpenSpell<SpellSummary> }

export interface SlotPoolCount { pool: SlotPool; total: number; left: number }
export interface LevelGroup { level: number; title: string; rows: SpellsRow[]; pools: SlotPoolCount[] }

const ownSpells = (s: Spellcasting | undefined): Spell[] => (Array.isArray(s?.spells) ? s.spells : []);
const typedCantrips = (s: Spellcasting | undefined): string[] => (Array.isArray(s?.cantrips) ? s.cantrips : []);

/** What the library is asked to link: the sheet's spells, then the innate ones and the typed cantrips by name (spellsRows reads them in this order). */
export function linkRows(sheet: FifthEditionCharacterData) {
  return [...ownSpells(sheet.spellcasting), ...[...innateEntries(sheet).map((innate) => innate.spell!), ...typedCantrips(sheet.spellcasting)].map((byName) => ({ byName }))];
}

/** The sheet's spells, the cantrips typed by name, and what a feature gives without a slot. One a feature casts without concentration (`mods`) says it needs none. */
export function spellsRows(sheet: FifthEditionCharacterData, linked: ReadonlyArray<SpellSummary | null | undefined>, mods: readonly SourcedModifier[] = sheetModifiers(sheet)): SpellsRow[] {
  const spells = ownSpells(sheet.spellcasting);
  const slots = slotChips(sheet).some((chip) => chip.total > 0);
  const given = innateEntries(sheet);
  const innate = given.flatMap((entry, k): SpellsRow[] => {
    const at = spells.findIndex((own) => own.name.toLowerCase() === entry.spell!.toLowerCase());
    const own = at >= 0 ? spells[at] : undefined;
    const lib = (at >= 0 ? linked[at] : null) ?? linked[spells.length + k] ?? null;
    const row: SpellsRow = {
      spell: {
        // No level where nothing knows the name: the row then stands under "Other spells".
        ...own, name: own?.name ?? entry.spell!, level: (lib?.level ?? own?.level ?? entry.level) as number, prepared: true, ritual: false,
        concentration: entry.concentration || !!own?.concentration || !!lib?.concentration, alwaysPrepared: undefined, librarySpellId: own?.librarySpellId ?? lib?.id,
        ability: entry.ability, class: entry.class, fromChoice: undefined,
      },
      linked: lib, index: -1, innate: { ...entry, level: entry.level ?? lib?.level ?? own?.level },
    };
    return entry.slotsToo && slots && row.spell.level > 0 && !(own && isPrepared(own)) ? [row, { ...row, innate: undefined, slotsBy: entry.source }] : [row];
  });
  return [
    ...spells.map((spell, index) => ({ spell, linked: linked[index] ?? null, index })),
    ...typedCantrips(sheet.spellcasting).map((name, i) => {
      const lib = linked[spells.length + given.length + i] ?? null;
      return { spell: { name, level: 0, prepared: true, ritual: false, concentration: !!lib?.concentration, ...(lib && { librarySpellId: lib.id }) }, linked: lib, index: -1 };
    }),
    ...innate,
  ].map((row) => (castsFreely(mods, row.spell.name) ? { ...row, spell: { ...row.spell, concentration: false }, linked: row.linked && { ...row.linked, concentration: false } } : row));
}

/** Whether the sheet concentrates on the row's spell. */
export const concentratesOnRow = (held: FifthEditionConcentration | null | undefined, { spell, linked }: Pick<SpellsRow, 'spell' | 'linked'>) =>
  concentratesOn(held, { id: linked?.id ?? spell.librarySpellId, name: spell.name });

/** An innate spell stands under the level it is cast at. */
export const levelOf = (row: SpellsRow) => row.innate?.level ?? row.spell.level;

/**
 * One group per level with a shown spell; unfiltered also each level that only has slots. A pact pool stands beside the level's own.
 * The spell concentrated on (`held`) stays under every filter: its row holds the only End.
 */
export function levelGroups(spellcasting: Spellcasting | undefined, rows: readonly SpellsRow[], filter: SpellFilter, held?: FifthEditionConcentration | null): LevelGroup[] {
  const chips = slotChips({ spellcasting });
  const shown = rows.filter((row) => filter === 'all' || concentratesOnRow(held, row)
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

/** A feature keeps it prepared: nobody chooses it or takes it back. */
export const isLocked = (row: SpellsRow) => !!row.spell.alwaysPrepared || row.list?.spell.state === 'always';

/** Prepare mode's rows with the whole lists of `classes`, in each level what is always prepared first, then by name. */
export function withLists(preparable: readonly SpellsRow[], classes: ReadonlyArray<OpenClassSpells<SpellSummary>>): readonly SpellsRow[] {
  if (!classes.length) return preparable;
  const places = new Map<number, ListPlace>();
  const more: SpellsRow[] = [];
  for (const cls of classes) {
    for (const spell of cls.levels.flatMap((l) => l.spells)) {
      // A spell only a feature or species casts by its own rule is none to prepare.
      if (spell.state === 'given') continue;
      for (const i of spell.rows) if (!places.has(i)) places.set(i, { cls, spell });
      if (spell.rows.length) continue;
      const { name, level, spell: lib = null } = spell;
      more.push({
        spell: { name, level, prepared: false, ritual: !!lib?.ritual, concentration: !!lib?.concentration, class: cls.name, ...(lib && { librarySpellId: lib.id }) },
        linked: lib, index: -1, list: { cls, spell },
      });
    }
  }
  return [...preparable.map((row) => ({ ...row, list: places.get(row.index) })), ...more]
    .sort((a, b) => Number(isLocked(b)) - Number(isLocked(a)) || a.spell.name.localeCompare(b.spell.name));
}

/** Prepare mode's open choice: what stands on (`draft` over the sheet) and what closing would save. A spell that is gone is left out. */
export function prepareState(spells: readonly Spell[], preparable: readonly SpellsRow[], draft: ReadonlyMap<string, boolean>, max: number | undefined) {
  const next = spells.map((spell) => (draft.has(spellKey(spell)) ? { ...spell, prepared: draft.get(spellKey(spell))! } : spell));
  const added = preparable.filter((row) => row.index < 0 && draft.get(spellKey(row.spell)));
  const count = next.filter(countsAsPrepared).length + added.length;
  const changed = (spell: Spell) => { const on = draft.get(spellKey(spell)); return on === undefined || on === !!spell.prepared ? undefined : on; };
  const listed = new Set(preparable.flatMap((row) => (row.list ? [row.index] : [])));
  return {
    count,
    /** The closing button's words say Done: nothing left to choose, or the maximum reached (over it is the DM's call). */
    complete: max === undefined || count >= max || preparable.every((row) => isLocked(row) || (row.index < 0 ? added.includes(row) : isPrepared(next[row.index]!))),
    changes: spells.flatMap((spell, index) => {
      const on = listed.has(index) ? undefined : changed(spell);
      return on === undefined ? [] : [{ index, name: spell.name, on }];
    }),
    /** What changes on the whole list of a class: saved as one (prepareListSpells), since a row preparing wrote goes again and the rows after it move up. */
    listChanges: preparable.flatMap((row) => {
      const on = isLocked(row) ? undefined : changed(row.spell);
      return row.list && on !== undefined ? [{ cls: row.list.cls, target: row.list.spell, on }] : [];
    }),
  };
}

/** One casting class of a character with two or more: what its head row says. */
export interface ClassCast {
  name: string;
  level: number;
  ability: AbilityKey;
  /** Its own prepared maximum with its parts; null where the class prepares none (or the app has no table for it). */
  prepared: Breakdown | null;
}

/** A prepared maximum with the class's symbol on its level's part: "[wizard] Wizard level +5". */
export const classTerms = (computed: Breakdown, name: string): Breakdown =>
  ({ ...computed, terms: computed.terms.map((term, i) => (i === 0 ? { ...term, kind: 'feature' as const, key: `class:${name.toLowerCase()}` } : term)) });

/** The casting classes, each with the maximum it would have alone (SRD "Multiclassing": each class as if single-classed); none for one casting class. */
export function classCasts(sheet: FifthEditionCharacterData, edition?: string): ClassCast[] {
  const casting = castingClasses(sheet);
  if (casting.length < 2) return [];
  const levels = sheetClassLevels(sheet);
  return casting.map(({ name, ability }) => {
    const own = levels.find((c) => c.name === name)!;
    const computed = fifthEditionPreparedMax({ ...sheet, classes: [own] }, edition).computed;
    return { name, level: own.level, ability, prepared: computed && classTerms(computed, name) };
  });
}

/** The class a row is cast and prepared with; undefined for a feature's or feat's own spell. A row that says nothing is the class the sheet names. */
export function rowClassOf(sheet: FifthEditionCharacterData, row: SpellsRow, casting: readonly { name: string }[]): string | undefined {
  // A species' or feat's spell is nobody's, though a class list may have it: it brings its ability and names no class. A class feature's (an invocation's) names its class.
  const choice = row.spell.fromChoice && mappingKeyParts(row.spell.fromChoice.feature).kind;
  if ((row.innate && !row.spell.class) || (row.spell.ability && !row.spell.class && choice !== 'class' && choice !== 'subclass')) return undefined;
  const own = spellClass(sheet, row.spell, row.linked?.classes);
  if (own) return own;
  if (row.spell.ability) return undefined;
  const named = sheet.spellcasting?.class?.toLowerCase();
  return casting.find((c) => c.name.toLowerCase() === named)?.name;
}

/** Each class's prepared spells with `draft` over the sheet, and the classes that still have room and a spell to put in it. */
export function classRoom(sheet: FifthEditionCharacterData, rows: readonly SpellsRow[], preparable: readonly SpellsRow[], draft: ReadonlyMap<string, boolean>, casting: readonly ClassCast[]) {
  const on = (row: SpellsRow) => draft.get(spellKey(row.spell)) ?? !!row.spell.prepared;
  const counts = new Map<string, number>();
  for (const row of rows) {
    if ((row.index < 0 && !row.list) || !countsAsPrepared({ ...row.spell, prepared: on(row) })) continue;
    const name = rowClassOf(sheet, row, casting);
    if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const open = casting.filter((c) => c.prepared && (counts.get(c.name) ?? 0) < c.prepared.total
    && preparable.some((row) => !isLocked(row) && !on(row) && rowClassOf(sheet, row, casting) === c.name));
  return { counts, open };
}
