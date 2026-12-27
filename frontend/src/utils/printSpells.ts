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
 * The printed paper (mm): its width, the white round the framed box (its padding, print.css; never a @page margin, which Safari
 * moves by the window's page zoom), and that box. WebKit puts a box on a second page unless it is about 2 mm shorter than
 * the sheet (measured: A4 with 8 mm holds 279 mm, not 280), which Letter's smaller foot allows for. `page`: the sheet's height
 * less the 1.8 to 2 mm that Safari needs to keep a page on its sheet.
 */
export const PAPERS = {
  a4: { sheet: 210, margin: '8mm', width: 193, height: 279, page: 295 },
  letter: { sheet: 216, margin: '10mm 10mm 8mm', width: 195, height: 258, page: 277.6 },
} as const;
export type PaperSize = keyof typeof PAPERS;

/** How far the screen preview is shrunk so a `sheet` mm wide paper fits `room` px: 1 where it fits, or before the room is measured. */
export const paperZoom = (room: number, sheet: number, most = 1): number => (room > 0 ? Math.min(most, room / (sheet * 96 / 25.4)) : 1);

/**
 * How much larger the browser sets the sheet's small type than asked: Safari never draws type under 9 px, so at 75 % page
 * zoom 9 px become 12, and the preview would wrap and part its pages unlike the paper. The preview is laid out larger by
 * this and drawn smaller again (print.css, --pp-lift).
 */
export function typeLift(box: HTMLElement): number {
  const probe = document.createElement('span');
  probe.className = 'pp-type-probe';
  box.append(probe);
  const lift = parseFloat(getComputedStyle(probe).fontSize) / 9;
  probe.remove();
  return lift > 1.01 ? +lift.toFixed(3) : 1;
}

/** Which page the preview shows, counted from 1: the last one that has reached `line` (its middle), or the very last once scrolled to the end. */
export const pageInView = (tops: readonly number[], line: number, atEnd: boolean): number =>
  Math.max(1, atEnd ? tops.length : tops.filter((top) => top <= line).length);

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

/**
 * What a page leaves (`left`), shared between empty rows (each `row` high) and the ruled lines (each `line` high) of the
 * block under them, which is `printed` high and has `min` lines at least: half and half over that. Where the block does
 * not fit (`fits`), the rows take the page and the block's lines fill the next one (`page`: what that holds).
 */
export function shareRoom({ left, page, printed, row, line, min }: { left: number; page: number; printed: number; row: number; line: number; min: number }): { rows: number; lines: number; fits: boolean } {
  const need = printed + min * line;
  // Half a pixel is left for rounding.
  const fits = need <= left - 0.5;
  const rows = row > 0 ? Math.max(0, Math.floor((fits ? (left - need - 0.5) / 2 : left - 0.5) / row)) : 0;
  const space = fits ? left - rows * row : page;
  return { rows, lines: min + (line > 0 ? Math.max(0, Math.floor((space - need - 0.5) / line)) : 0), fits };
}

/** A list in two columns, read down the left and then the right: how many entries go left for the lowest end, and that height. */
export function balanced(heights: readonly number[]): { cut: number; height: number } {
  const total = heights.reduce((sum, h) => sum + h, 0);
  let [left, cut, height] = [0, 0, total];
  heights.forEach((h, i) => {
    left += h;
    // At equal height the left column is the longer one.
    if (Math.max(left, total - left) <= height) [cut, height] = [i + 1, Math.max(left, total - left)];
  });
  return { cut, height };
}

/** Entries `from` to `to` of list `list`, those before `cut` in the left column; `breaks`: it opens a new page. */
export interface ColumnChunk { list: number; from: number; cut: number; to: number; height: number; breaks: boolean }

/**
 * Lists that stand one under the other, each over the full width in two columns (page one's class features, then
 * feats and traits). A list is cut only where the page is full; `head` and `again` (continued) stand over its chunks,
 * with two entries at least, `tail` under the last one. On the first page the second list may come first: where only
 * so it stands whole on that page, or where that leaves less of the page empty.
 */
export function columnLists(lists: ReadonlyArray<{ heights: readonly number[]; head: number; again: number }>, { used, room, tail, firstPage }: { used: number; room: number; tail: number; firstPage: boolean }): ColumnChunk[] {
  const plan = (order: number[]) => {
    const chunks: ColumnChunk[] = [];
    const whole = lists.map(() => true);
    let filled = used;
    let broke = false;
    let breaks = false;
    let empty = room - used;
    order.forEach((list, at) => {
      const { heights, head, again } = lists[list]!;
      let from = 0;
      while (from < heights.length) {
        const size = (to: number) => (from ? again : head) + balanced(heights.slice(from, to)).height + (at === order.length - 1 && to === heights.length ? tail : 0);
        let to = heights.length;
        while (to > from && room && filled + size(to) > room) to -= 1;
        const least = Math.min(2, heights.length - from);
        if (to - from < least) {
          if (filled > 0) { [filled, broke, breaks] = [0, true, true]; continue; }
          to = from + least;
        }
        // One entry alone behind a page break reads as a leftover.
        if (heights.length - to === 1 && to - from > 2) to -= 1;
        chunks.push({ list, from, cut: from + balanced(heights.slice(from, to)).cut, to, height: size(to), breaks });
        filled += size(to);
        breaks = false;
        if (broke) whole[list] = false;
        else empty = room - filled;
        from = to;
        if (from < heights.length) { [filled, broke, breaks] = [0, true, true]; whole[list] = false; }
      }
    });
    return { chunks, whole, empty };
  };
  const first = plan(lists.map((_, i) => i));
  if (!firstPage || lists.length !== 2) return first.chunks;
  const other = plan([1, 0]);
  const better = other.whole[1] !== first.whole[1] ? other.whole[1] : other.empty < first.empty - 1;
  return better ? other.chunks : first.chunks;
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
function rowsInOrder(heights: ReadonlyArray<Partial<Record<CardWidth, number>>>, { used, room, head, again, gap }: { used: number; room: number; head: number; again: number; gap: number }): { cost: number; rows: CardRow[] } {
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
  return from(0, used) ?? { cost: Infinity, rows: [] };
}

/** Past this many cards of a level the order stays: each move is tried on the whole level. */
const MOVES_UP_TO = 16;

/**
 * A level's cards into rows (rowsInOrder), in the sheet's order. Where that leaves more than 40 mm of a page empty, one
 * card at a time goes to where the pages fill best, as long as that helps.
 */
export function deckRows(heights: Parameters<typeof rowsInOrder>[0], place: Parameters<typeof rowsInOrder>[1]): CardRow[] {
  let order = heights.map((_, i) => i);
  let best = rowsInOrder(heights, place);
  for (let moved = heights.length <= MOVES_UP_TO; moved && best.cost > 100_000;) {
    moved = false;
    const now = order;
    now.forEach((card, from) => now.forEach((_, to) => {
      if (from === to) return;
      const next = now.filter((c) => c !== card);
      next.splice(to, 0, card);
      const plan = rowsInOrder(next.map((c) => heights[c]!), place);
      if (plan.cost < best.cost - 1) [best, order, moved] = [plan, next, true];
    }));
  }
  return best.rows.map((row) => ({ ...row, cards: row.cards.map((at) => order[at]!) }));
}

/**
 * Where two columns of a text end level, as an index into the places it may be
 * cut, each with what stands in either column then: at most `line` apart if any
 * place allows it, then the lowest, then the first column the longer one. -1
 * with no place to cut.
 */
export function levelCut(cuts: ReadonlyArray<{ left: number; right: number }>, line: number): number {
  const score = ({ left, right }: { left: number; right: number }) => {
    const apart = Math.abs(left - right);
    // Half a pixel against rounding.
    return [apart > line + 0.5 ? apart : 0, Math.max(left, right), right > left ? 1 : 0];
  };
  let best = -1;
  let held = [Infinity, Infinity, Infinity];
  cuts.forEach((cut, at) => {
    const now = score(cut);
    const first = now.findIndex((n, i) => n !== held[i]);
    if (first >= 0 && now[first]! < held[first]!) [best, held] = [at, now];
  });
  return best;
}

/**
 * Where a cut before the word at `index` of `node` goes, inside the paragraph `para`: before the wrappers the word opens, so that a
 * rule term's symbol, which stands before the word in them, goes with it.
 */
export function wordStart(node: Node, index: number, para: Node): [Node, number] {
  if (node.textContent!.slice(0, index).trim()) return [node, index];
  let at = node;
  const first = (n: Node) => { for (let p = n.previousSibling; p; p = p.previousSibling) if (p.textContent!.trim()) return false; return true; };
  while (at.parentNode && at.parentNode !== para && first(at)) at = at.parentNode;
  return at === node ? [node, index] : [at.parentNode!, [...at.parentNode!.childNodes].indexOf(at as ChildNode)];
}
