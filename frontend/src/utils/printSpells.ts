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
  librarySpellId?: string;
  description?: string;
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
      name: spell.name.trim(),
      level: levelOf(spell.level),
      // A spell that is always prepared prints as prepared.
      prepared: isPrepared(spell),
      ritual: spell.ritual === true,
      concentration: spell.concentration === true,
      ...(spell.description ? { description: spell.description } : {}),
      ...(spell.librarySpellId ? { librarySpellId: spell.librarySpellId } : {}),
    }));
  // A cantrip typed into the cantrip list and also added as a level-0 spell prints once.
  const known = new Set(rows.filter((r) => r.level === 0).map((r) => r.name.toLowerCase()));
  const cantrips: string[] = Array.isArray(spellcasting?.cantrips) ? spellcasting.cantrips : [];
  for (const name of cantrips) {
    if (typeof name !== 'string' || name.trim() === '' || known.has(name.trim().toLowerCase())) continue;
    known.add(name.trim().toLowerCase());
    rows.push({ name: name.trim(), level: 0, prepared: false, ritual: false, concentration: false });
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

/** Groups of `size` (a printed page of cards). */
export function inPages<T>(items: readonly T[], size: number): T[][] {
  const pages: T[][] = [];
  for (let i = 0; i < items.length; i += size) pages.push(items.slice(i, i + size));
  return pages;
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
 */
export function packPages(heights: readonly number[], starts: readonly boolean[], room: number, lead: readonly number[] = []): Array<{ blocks: number[]; framed: boolean }> {
  const pages: Array<{ blocks: number[]; framed: boolean }> = [];
  let used = 0;
  heights.forEach((height, i) => {
    const framed = !room || height <= room;
    const page = pages[pages.length - 1];
    if (!page || starts[i] || !framed || !page.framed || (room && used + height > room)) {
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
 * A spell text cut to what fits on a card, at a word; `cut` says whether
 * anything was left out.
 *
 * About this many characters fill a card's text box; the card measures the
 * box and asks for fewer where its facts take more lines (PrintSpellbook).
 */
export const CARD_TEXT_MAX = 340;
export function cardText(full: string, max = CARD_TEXT_MAX): { text: string; cut: boolean } {
  // An empty line between paragraphs takes a line the card does not have.
  const text = full.replace(/\n{2,}/g, '\n');
  if (text.length <= max) return { text, cut: false };
  const head = text.slice(0, max);
  const lastSpace = head.lastIndexOf(' ');
  return { text: `${head.slice(0, lastSpace > max / 2 ? lastSpace : max).trimEnd()}…`, cut: true };
}
