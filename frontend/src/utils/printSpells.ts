/**
 * The spells a 5E sheet's spellbook prints, in the order it prints them.
 *
 * A sheet keeps a thin copy of each spell (name, level, prepared, ritual,
 * concentration) and, when it was added from the Spell Library, the link
 * `librarySpellId`; its stats and text are read from the library when shown.
 * Cantrips may also sit in `cantrips`, a list of bare names typed by hand.
 * Both kinds print: a row the player typed is as much the character's as one
 * picked from the library.
 */

import type { FifthEditionCharacterData, FifthEditionSpell } from '@/types/game-systems';
import { ABILITY_LABELS, isPrepared } from '@/utils/rules/fifthEdition';
import { castingClasses, withSpellAbility } from '@/utils/rules/spellAbility';

export interface PrintSpellRow {
  name: string;
  level: number;
  prepared: boolean;
  ritual: boolean;
  concentration: boolean;
  alwaysPrepared: boolean;
  /** The class the row is prepared or known for, where the sheet names one. */
  class?: string;
  /** Its own casting ability (a feat's, a feature's), and the choice that wrote the row. */
  ability?: FifthEditionSpell['ability'];
  fromChoice?: FifthEditionSpell['fromChoice'];
  librarySpellId?: string;
  description?: string;
  /** What the player typed of a spell of their own. */
  school?: string;
  castingTime?: string;
  range?: string;
  duration?: string;
  components?: string;
}

const levelOf = (value: unknown) =>
  (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 9 ? value : 0);

/** Every spell on the sheet, cantrips first, then by level; within a level, as the sheet lists them. */
export function collectPrintSpells(data: FifthEditionCharacterData): PrintSpellRow[] {
  const spellcasting = data.spellcasting;
  const stored: FifthEditionSpell[] = Array.isArray(spellcasting?.spells) ? spellcasting.spells : [];
  const rows: PrintSpellRow[] = stored
    .filter((spell) => spell && typeof spell.name === 'string' && spell.name.trim() !== '')
    .map((spell) => ({
      ...Object.fromEntries((['class', 'ability', 'fromChoice', 'librarySpellId', 'description', 'school', 'castingTime', 'range', 'duration', 'components'] as const)
        .flatMap((key) => (spell[key] ? [[key, spell[key]]] : []))),
      name: spell.name.trim(),
      level: levelOf(spell.level),
      // A spell that is always prepared counts as prepared.
      prepared: isPrepared(spell),
      alwaysPrepared: spell.alwaysPrepared === true,
      ritual: spell.ritual === true,
      concentration: spell.concentration === true,
    }));
  // A cantrip typed into the cantrip list and also added as a level-0 spell prints once.
  const known = new Set(rows.filter((r) => r.level === 0).map((r) => r.name.toLowerCase()));
  const cantrips: string[] = Array.isArray(spellcasting?.cantrips) ? spellcasting.cantrips : [];
  for (const name of cantrips) {
    if (typeof name !== 'string' || name.trim() === '' || known.has(name.trim().toLowerCase())) continue;
    known.add(name.trim().toLowerCase());
    rows.push({ name: name.trim(), level: 0, prepared: false, alwaysPrepared: false, ritual: false, concentration: false });
  }
  // Array.prototype.sort is stable, so the sheet's own order holds within a level.
  return rows.sort((a, b) => a.level - b.level);
}

/** The casting classes beside the one the sheet names, each with its ability and the sheet as it casts that class's spells. */
export function otherCastingSheets(data: FifthEditionCharacterData): Array<{ name: string; ability: string; sheet: FifthEditionCharacterData }> {
  const named = data.spellcasting?.class?.trim().toLowerCase();
  const casting = castingClasses(data);
  return casting.length < 2 ? [] : casting.filter((c) => c.name.trim().toLowerCase() !== named)
    .map(({ name, ability }) => ({ name, ability: ABILITY_LABELS[ability], sheet: withSpellAbility(data, { class: name }) }));
}

/**
 * The printed paper (mm): its width, the @page margin, and the framed box that fills it, so that the white above and below
 * the frame is equal. WebKit puts a box on a second page unless it is about 2 mm shorter than the printable height
 * (measured: A4 at 8 mm holds 279 mm, not 280), which Letter's smaller foot margin allows for.
 */
export const PAPERS = {
  a4: { sheet: 210, margin: '8mm', width: 193, height: 279 },
  letter: { sheet: 216, margin: '10mm 10mm 8mm', width: 195, height: 258 },
} as const;
export type PaperSize = keyof typeof PAPERS;

/** Letter where it is the office paper (United States, Canada, Mexico), else A4. */
export function defaultPaper(locale: string = navigator.language): PaperSize {
  try { return ['US', 'CA', 'MX'].includes(new Intl.Locale(locale).region ?? '') ? 'letter' : 'a4'; } catch { return 'a4'; }
}

/**
 * Blocks of known height onto pages of `room` height (0: not measured, all
 * fit): a block with `starts` opens a new page, a block never splits, and one
 * taller than a page stands alone on a page that is not `framed`. `lead`: what
 * a block takes besides when a full page pushes it to the next (a head there).
 * `offFirst`: a block that never stands on the first page (the spells' head).
 */
export function packPages(heights: readonly number[], starts: readonly boolean[], room: number, lead: readonly number[] = [], offFirst: readonly boolean[] = []): Array<{ blocks: number[]; framed: boolean }> {
  const pages: Array<{ blocks: number[]; framed: boolean }> = [];
  let used = 0;
  heights.forEach((height, i) => {
    const framed = !room || height <= room;
    const page = pages[pages.length - 1];
    if (!page || starts[i] || !framed || !page.framed || (room && (used + height > room || (offFirst[i] && pages.length === 1)))) {
      pages.push({ blocks: [i], framed });
      used = height + (starts[i] ? 0 : lead[i] ?? 0);
    } else {
      page.blocks.push(i);
      used += height;
    }
  });
  return pages;
}

/**
 * A spell card is one, two or three columns wide by the length of its text, so
 * that none grows higher than about 90 mm and no text is ever cut: estimated
 * from the characters, never measured, so a card's size does not depend on
 * where it lands. At 7.5 pt a column takes about 40 characters a line and 19
 * lines under the card's head and facts. `tall`: longer than a page even at
 * full width, so it must run on a next page and takes no columns.
 */
export const CARD_LINE = 40;
export const CARD_LINES = 19;
export function cardSize(text: string, components = '', extra = 0): { span: 1 | 2 | 3; tall: boolean } {
  // An empty line between paragraphs stands as space, about half a line.
  const lines = text.split('\n').reduce((sum, line) => sum + (line.trim() ? Math.ceil(line.trim().length / CARD_LINE) : 0.5), 0)
    + Math.max(0, Math.ceil(components.length / 18) - 1) + extra;
  return { span: lines <= CARD_LINES ? 1 : lines <= 2 * CARD_LINES ? 2 : 3, tall: lines > 9 * CARD_LINES };
}

/** Cards into rows of three columns, in the sheet's order; a card too wide for what a row has left waits, and a later one that fits takes the place. */
export function cardRows(spans: readonly number[]): number[][] {
  const left = spans.map((_, i) => i);
  const rows: number[][] = [];
  while (left.length > 0) {
    const row: number[] = [];
    let free = 3;
    for (let k = 0; k < left.length && free > 0;) {
      const span = Math.min(3, spans[left[k]!]!);
      if (span > free) { k++; continue; }
      row.push(...left.splice(k, 1));
      free -= span;
    }
    rows.push(row);
  }
  return rows;
}
