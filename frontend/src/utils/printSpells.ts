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
 * `bare`: a head alone, which stays in the foot's margin and never opens a page.
 */
export function packPages(heights: readonly number[], starts: readonly boolean[], room: number, lead: readonly number[] = [], offFirst: readonly boolean[] = [], bare: readonly boolean[] = []): Array<{ blocks: number[]; framed: boolean }> {
  const pages: Array<{ blocks: number[]; framed: boolean }> = [];
  let used = 0;
  heights.forEach((height, i) => {
    const framed = !room || height <= room;
    const page = pages[pages.length - 1];
    if (!page || starts[i] || !framed || !page.framed || (room && !bare[i] && (used + height > room || (offFirst[i] && pages.length === 1)))) {
      pages.push({ blocks: [i], framed });
      used = height + (starts[i] ? 0 : lead[i] ?? 0);
    } else {
      page.blocks.push(i);
      used += height;
    }
  });
  return pages;
}

/** A spell card's width in sixths of the page: a third, a half, two thirds, the whole. */
export type CardWidth = 2 | 3 | 4 | 6;
export const CARD_WIDTHS: readonly CardWidth[] = [2, 3, 4, 6];
/**
 * The only ways a row is filled, thirds first (at equal cost they win). `end`:
 * only for the two cards a level ends with. The calmer set to try is the
 * thirds, the halves as `end`, and the whole width.
 */
const ROW_SPLITS: ReadonlyArray<{ widths: readonly CardWidth[]; end?: boolean }> = [
  { widths: [2, 2, 2] },
  { widths: [3, 3] },
  { widths: [4, 2] },
  { widths: [2, 4] },
  { widths: [6] },
];
/** What a row costs beside its empty paper, and the empty foot (40 mm) a page break must not leave. */
const ROW_COST = 8;
const FOOT_LIMIT = 151;

export interface CardRow { cards: number[]; widths: CardWidth[]; height: number }

/**
 * A level's cards into rows that fill the width, each row as high as its
 * highest card, the order kept: of all such splits the one that takes the least
 * paper, the foot of a page it leaves included (never more than 40 mm of it
 * where a split avoids that). Counted as height, not as the space inside each
 * card: a card alone over the whole width would always count as full. `heights`: each card's height at each width.
 * `used`: what the page already holds, `head` and `again`: the level's head over
 * its first row and over a next page's. A level of two shares one row; a row
 * higher than a page is only ever one card over the whole width.
 */
export function deckRows(heights: ReadonlyArray<Partial<Record<CardWidth, number>>>, { used, room, head, again, gap }: { used: number; room: number; head: number; again: number; gap: number }): CardRow[] {
  const n = heights.length;
  type Plan = { cost: number; rows: CardRow[] };
  const seen = new Map<string, Plan | null>();
  const from = (i: number, filled: number): Plan | null => {
    if (i === n) return { cost: 0, rows: [] };
    const key = `${i}:${Math.round(filled)}`;
    let best = seen.get(key);
    if (best !== undefined) return best;
    best = null;
    for (const { widths, end } of ROW_SPLITS) {
      const k = widths.length;
      if (k > n - i || (end && i + k !== n) || (n === 2 && k !== 2)) continue;
      const height = Math.max(...widths.map((w, j) => heights[i + j]![w] ?? 0));
      let next = filled + (i === 0 ? head : 0) + height + gap;
      let foot = 0;
      if (room > 0 && next > room) {
        foot = Math.max(0, room - filled);
        if (foot > FOOT_LIMIT) foot += 100_000;
        next = (i === 0 ? head : again) + height + gap;
        if (next > room && k > 1) continue;
      }
      const after = from(i + k, next);
      if (!after) continue;
      // A hair against uneven widths, so that thirds win where nothing else differs.
      const cost = height + gap + foot + ROW_COST + (k === 2 ? 1 : 0) + after.cost;
      if (!best || cost < best.cost) best = { cost, rows: [{ cards: widths.map((_, j) => i + j), widths: [...widths], height }, ...after.rows] };
    }
    // Two cards that fit no page beside each other stand under one another.
    if (!best && n === 2) best = { cost: 0, rows: [0, 1].map((c) => ({ cards: [c], widths: [6 as const], height: heights[c]![6] ?? 0 })) };
    seen.set(key, best);
    return best;
  };
  return from(0, used)?.rows ?? [];
}

/**
 * A spell's Markdown into `count` columns of about equal length, in its order:
 * WebKit prints no CSS columns. A paragraph parts between two sentences (never
 * inside its bold), a list between two items, a table stays whole.
 */
export function textColumns(text: string, count: number): string[] {
  type Unit = { text: string; block: number; join: string; weight: number };
  const units: Unit[] = [];
  text.trim().split(/\n\s*\n/).forEach((block, at) => {
    const list = /^\s*([-*+]|\d+\.)\s/.test(block);
    const table = block.trimStart().startsWith('|');
    const parts = table ? [block] : block.split(list ? /\n(?=\s*(?:[-*+]|\d+\.)\s)/ : /(?<=[.!?])\s+/)
      .reduce<string[]>((done, part) => {
        const last = done[done.length - 1];
        if (last !== undefined && last.split('**').length % 2 === 0) done[done.length - 1] = `${last} ${part}`;
        else done.push(part);
        return done;
      }, []);
    // A list's line and a table's row take a line, however short.
    for (const part of parts) units.push({ text: part, block: at, join: list ? '\n' : ' ', weight: table ? 60 * part.split('\n').length : list ? Math.max(60, part.length) : part.length });
  });
  const columns: Unit[][] = [];
  let rest = units.reduce((sum, u) => sum + u.weight, 0);
  let i = 0;
  for (let left = count; left > 0 && i < units.length; left -= 1) {
    const column = [units[i]!];
    let held = units[i++]!.weight;
    // Takes the next while that keeps the column nearer to its share of what is left.
    while (i < units.length && (left === 1 || held + units[i]!.weight / 2 <= rest / left)) {
      held += units[i]!.weight;
      column.push(units[i++]!);
    }
    rest -= held;
    columns.push(column);
  }
  return columns.map((column) => column.reduce((all, u, n) => all + (n === 0 ? '' : u.block === column[n - 1]!.block ? u.join : '\n\n') + u.text, ''));
}
