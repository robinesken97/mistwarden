// Added for Mistwarden on 2026-12-25.
/** Symbols and separated parts on the printed sheet (styles/print.css). */

import { Fragment, createElement, type ReactNode } from 'react';
import AbilityIcon from '@/components/ui/AbilityIcon';
import DiceTerm from '@/components/ui/DiceTerm';
import DamageTypeIcon from '@/components/ui/DamageTypeIcon';
import { weaponFactIcon } from '@/components/ui/TermParts';
import { diceExpressionProblem } from '@/utils/diceExpression';
import { spellSymbol, type SpellIconInput } from '@/utils/libraryRowContent';
import { readDamageType } from '@/utils/rules/effects/res';
import { formatModifier } from '@/utils/rules/fifthEdition';
import type { DamageType } from '@/utils/rules/effects';

// The library drawings, inline: they print black and stay vectors, which a CSS mask (the screen's SymbolGlyph) or an <img> filter would not.
const RAW = import.meta.glob(['../../../../assets/library-icons/*.svg', '../../../../assets/dice/d20-20.svg', '../../../sheet/tab-sheet/fight/sword.svg'], { eager: true, query: '?raw', import: 'default' }) as Record<string, string>;
const URLS = import.meta.glob(['../../../../assets/library-icons/*.svg', '../../../../assets/dice/d20-20.svg', '../../../sheet/tab-sheet/fight/sword.svg'], { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const BY_URL = new Map(Object.entries(URLS).map(([path, url]) => [url, RAW[path]!.replace(/#fff\b/g, 'currentColor').replace(/>\s+</g, '><').trim()]));
const BY_NAME = new Map(Object.entries(URLS).map(([path, url]) => [path.split('/').pop()!.replace('.svg', ''), BY_URL.get(url)!]));

/** A drawing by its file name, placed at x/y with a side of `size`, to stand inside another SVG (PrintArt). */
export function placedDrawing(name: string, x: number, y: number, size: number): string {
  return (BY_NAME.get(name) ?? '').replace(/^.*?(<svg)([^>]*>)/s, (_, svg: string, rest: string) => `${svg} x="${x}" y="${y}" width="${size}" height="${size}"${rest.replace(/ (width|height)="[^"]*"/g, '')}`);
}

/** A modifier as the paper writes it: with a real minus sign, not the keyboard's hyphen. */
export const paperModifier = (n: number) => formatModifier(n).replace('-', '\u2212');

/** A symbol before its word; hidden from screen readers, which read the word. */
export function Ico({ children }: { children: ReactNode }) {
  return <span className="pp-ico" aria-hidden="true">{children}</span>;
}

/** How much of its box a symbol's ink takes, on its larger side. */
const INK_SHARE = 0.9;

/**
 * Every symbol under `root` at one size by eye: the drawings leave unlike air in
 * their boxes, so each view box is set round its ink. A stroke keeps its width.
 * Before an item's name the ink ends at the box's right side, so that a narrow
 * drawing stands no further from its word than a wide one.
 */
export function evenSymbols(root: ParentNode): void {
  // All are read before one is changed: each change would have the browser lay out the whole paper for the next reading.
  const even: Array<() => void> = [];
  for (const svg of root.querySelectorAll<SVGSVGElement>('.pp-ico svg:not([data-even]), svg.lucide:not([data-even]), .pp-inv-legend svg:not([data-even])')) {
    const ink = typeof svg.getBBox === 'function' ? svg.getBBox() : undefined;
    const width = svg.viewBox?.baseVal?.width;
    if (!ink || !width || !(ink.width || ink.height)) continue;
    const { stroke, strokeWidth } = getComputedStyle(svg);
    const pen = stroke && stroke !== 'none' ? parseFloat(strokeWidth) || 0 : 0;
    const side = (Math.max(ink.width, ink.height) + pen) / INK_SHARE;
    const x = svg.closest('.pp-inv-name') ? ink.x + ink.width + pen / 2 - side * (1 + INK_SHARE) / 2 : ink.x + (ink.width - side) / 2;
    even.push(() => {
      if (pen) svg.style.strokeWidth = String((pen * side) / width);
      svg.setAttribute('viewBox', `${x} ${ink.y + (ink.height - side) / 2} ${side} ${side}`);
      svg.setAttribute('data-even', '');
    });
  }
  for (const set of even) set();
}

/** Where a word's capitals stand under the top of its line, by its font. */
const fonts = new Map<string, { baseline: number; cap: number }>();
let pen: CanvasRenderingContext2D | null | undefined;
function letters(el: Element): { baseline: number; cap: number } | null {
  const { fontStyle, fontWeight, fontSize, fontFamily } = getComputedStyle(el);
  const font = `${fontStyle} ${fontWeight} ${fontSize} ${fontFamily}`;
  const known = fonts.get(font);
  if (known) return known;
  pen ??= document.createElement('canvas').getContext('2d');
  if (!pen) return null;
  pen.font = font;
  const m = pen.measureText('H');
  const found = { baseline: Math.round(m.fontBoundingBoxAscent), cap: m.actualBoundingBoxAscent };
  fonts.set(font, found);
  return found;
}

/** The word on a mark's line that stands nearest to it. */
function wordBeside(mark: DOMRect, from: Element, page: Element): { node: Text; box: DOMRect } | null {
  const middle = (mark.top + mark.bottom) / 2;
  for (let up = from.parentElement, step = 0; up && up !== page && step < 4; up = up.parentElement, step += 1) {
    let best: { node: Text; box: DOMRect; far: number } | null = null;
    const walk = document.createTreeWalker(up, NodeFilter.SHOW_TEXT);
    for (let node = walk.nextNode() as Text | null; node; node = walk.nextNode() as Text | null) {
      if (!/[\p{L}\p{N}]/u.test(node.data)) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const box of range.getClientRects()) {
        if (box.top > middle || box.bottom < middle) continue;
        const far = Math.max(box.left - mark.right, mark.left - box.right);
        if (!best || far < best.far) best = { node, box, far };
      }
    }
    if (best) return best;
  }
  return null;
}

/**
 * Every symbol and circle on the middle of its word's capitals. A browser prints
 * each line of text and each drawing on whole pixels, every one rounded by itself,
 * so one row was off by up to 1.7 px and the next was not. Here the word's line is
 * moved onto a whole pixel (by less than one), and so is the drawing, whose view
 * box takes up what is left: nothing remains to be rounded.
 */
export function levelSymbols(root: ParentNode): void {
  // The first run may have met a stand-in for a font still loading.
  fonts.clear();
  const pages = [...root.querySelectorAll<HTMLElement>('.pp-framed')];
  // Measured at the paper's real size: the preview shrinks it to the window, print does not.
  const papers = [...new Set(pages.flatMap((page) => page.closest<HTMLElement>('.print-paper') ?? []))].map((paper) => ({ paper, shrunk: paper.style.zoom }));
  for (const { paper } of papers) paper.style.zoom = '1';
  // Nothing is moved until all is read: after each move the browser would lay out the whole paper for the next reading.
  // A move is relative and shifts only what stands in it, so where a thing will stand is where it stands now and the moves round it.
  const moves = new Map<Element, { by: number; write: () => void }>();
  const views: Array<() => void> = [];
  const movedWith = (el: Element) => {
    let by = 0;
    for (let at: Element | null = moves.size ? el : null; at; at = at.parentElement) by += moves.get(at)?.by ?? 0;
    return by;
  };
  const topOf = (el: Element, box = el.getBoundingClientRect()) => box.top + movedWith(el);
  const down = (el: HTMLElement | SVGElement, by: number) => {
    if (Math.abs(by) < 0.02) return;
    const style = getComputedStyle(el);
    const fixed = style.position !== 'static';
    const from = (parseFloat(el.style.top || style.top) || 0) + (moves.get(el)?.by ?? 0);
    moves.set(el, { by: (moves.get(el)?.by ?? 0) + by, write: () => {
      if (!fixed) el.style.position = 'relative';
      el.style.top = `${from + by}px`;
    } });
  };
  for (const page of pages) {
    const zero = page.getBoundingClientRect().top;
    // A row goes by its first word: a second one in another size cannot stand on a whole pixel too.
    const rows = new Set<Element>();
    for (const mark of page.querySelectorAll<HTMLElement | SVGSVGElement>('.pp-ico > svg, .pp-stat svg, svg.lucide, .pp-circles, .pp-mark i, .pp-coins .rounded-full, .pp-values [data-dice-term] svg')) {
      // In the Inventory's tables every mark stays on its row's middle, as the row put it.
      if (mark.closest('.pp-inv')) continue;
      const box = mark.getBoundingClientRect();
      const word = box.height && box.height < 25 ? wordBeside(box, mark, page) : null;
      const type = word && letters(word.node.parentElement!);
      let middle: number;
      if (type) {
        const line = topOf(word!.node.parentElement!, word!.box) - zero;
        let row = word!.node.parentElement!;
        while (row !== page && getComputedStyle(row).display.startsWith('inline')) row = row.parentElement!;
        // A table cell stays where it is: moved alone it would leave the baseline of its row.
        const stays = row.matches('td, th');
        const whole = stays ? line : Math.round(line);
        if (row !== page && !stays && !rows.has(row) && getComputedStyle(row).position !== 'absolute') down(row, whole - line);
        rows.add(row);
        // A box trimmed to its capitals (the Inventory's columns) says where they stand: no need to reckon them from the font.
        const style = getComputedStyle(row);
        middle = style.getPropertyValue('text-box-trim') === 'trim-both'
          ? topOf(row) - zero + parseFloat(style.paddingTop) + type.cap / 2
          : whole + type.baseline - type.cap / 2;
      } else {
        // No word: a symbol goes by the circle before it, a circle stays, on a whole pixel.
        const circle = mark.closest('.pp-save')?.querySelector('.pp-circles');
        if (!circle) continue;
        const ring = circle.getBoundingClientRect();
        middle = Math.round(topOf(circle, ring) - zero) + ring.height / 2;
      }
      const { height } = box;
      // On a whole pixel, and a drawing's view box takes the rest; the Mark's small ring has none to take it.
      const place = mark.matches('.pp-mark i') ? middle - height / 2 : Math.round(middle - height / 2);
      down(mark, place - (topOf(mark, box) - zero));
      if (!(mark instanceof SVGSVGElement)) continue;
      const view = mark.viewBox.baseVal;
      const y = Number(mark.dataset.view ?? view.y) - ((middle - place - height / 2) * view.height) / height;
      const shown = [view.x, y, view.width, view.height].map((n) => +n.toFixed(3)).join(' ');
      const kept = String(view.y);
      views.push(() => { mark.dataset.view ??= kept; mark.setAttribute('viewBox', shown); });
    }
  }
  for (const { write } of moves.values()) write();
  for (const set of views) set();
  for (const { paper, shrunk } of papers) paper.style.zoom = shrunk;
}

/**
 * Runs `read` with the preview's zoom off. Under it lines round differently, and what is laid out from them (pages,
 * columns, symbols) would print by the width of the window.
 */
export function atFullSize<T>(node: Element, read: () => T): T {
  const root = node.closest<HTMLElement>('.print-root');
  const zoom = root?.style.getPropertyValue('--pp-zoom') ?? '';
  root?.style.setProperty('--pp-zoom', '1');
  try {
    return read();
  } finally {
    root?.style.setProperty('--pp-zoom', zoom);
  }
}

/** A library drawing by the URL the app's symbol helpers give (utils/libraryRowContent). */
export function PrintPicture({ src }: { src: string | undefined }) {
  const svg = src ? BY_URL.get(src) : undefined;
  return svg ? <span className="pp-ico" aria-hidden="true" dangerouslySetInnerHTML={{ __html: svg }} /> : null;
}

/** On a magic item's card the parts stand centred: a hairline that would open a wrapped line is left out, its place kept. */
export function quietLineStarts(root: ParentNode): void {
  for (const parts of root.querySelectorAll('[data-item-card] .pp-parts')) {
    let top: number | undefined;
    for (const part of parts.children as HTMLCollectionOf<HTMLElement>) {
      part.toggleAttribute('data-first', part.offsetTop !== top);
      top = part.offsetTop;
    }
  }
}

/** Parts of one line, set apart by short vertical hairlines; what is false or empty is left out. */
export function Parts({ parts }: { parts: readonly ReactNode[] }) {
  return (
    <span className="pp-parts">
      {parts.filter(Boolean).map((part, i) => <Fragment key={i}><span>{part}</span>{' '}</Fragment>)}
    </span>
  );
}

const ABILITY_KEYS = { str: 'strength', dex: 'dexterity', con: 'constitution', int: 'intelligence', wis: 'wisdom', cha: 'charisma' } as const;

/** An ability as the app writes it: its symbol and three letters; a word that names none stays as it is. */
export function Ability({ name }: { name: string }) {
  const short = name.trim().slice(0, 3).toLowerCase();
  const key = ABILITY_KEYS[short as keyof typeof ABILITY_KEYS];
  return key ? <><Ico><AbilityIcon ability={key} /></Ico>{short.toUpperCase()}</> : <>{name || '—'}</>;
}

/** Empty circles to tick by hand, one per use, slot or save; `label` says what they count. */
export function Circles({ count, label }: { count: number; label: string }) {
  return (
    <span className="pp-circles" role="img" aria-label={`${count} ${label}`}>
      {Array.from({ length: count }, (_, i) => <i key={i} />)}
    </span>
  );
}

/** The type whose symbol says it all behind the dice; undefined where the word has to stand: a damage typed as words, or a type of the table's own. */
export const symbolType = (roll?: string, type?: string) => (roll && diceExpressionProblem(roll) === null ? readDamageType(type) ?? undefined : undefined);

/** The dice as the app writes them, the damage type's symbol behind them; on paper a legend names it, a tooltip does not print. */
export function Damage({ roll, type }: { roll?: string; type?: string }) {
  const dice = !!roll && diceExpressionProblem(roll) === null;
  return (
    <span className={dice || !roll ? 'pp-one' : undefined}>
      {/* A damage typed as words ("1d8 (1d10 two-handed)") prints as it stands, and may break. */}
      {roll && (dice ? <DiceTerm groups={[{ expression: roll, type: readDamageType(type) }]} size={12} tap={false} /> : roll)}
      {type && !symbolType(roll, type) && <>{roll && ' '}{type}</>}
    </span>
  );
}

/** The line under a list that names its symbols: damage types, then weapon properties. */
export function Legend({ types, words }: { types: readonly DamageType[]; words: readonly string[] }) {
  if (types.length + words.length === 0) return null;
  return (
    <p className="pp-marks pp-marks-grid" aria-hidden="true">
      {types.map((type) => <span key={type} data-damage={type}><DamageTypeIcon type={type} size={12} />{type.replace(/^./, (letter) => letter.toUpperCase())}</span>)}
      {words.map((word) => <span key={word}><FactIcon word={word} />{word}</span>)}
    </p>
  );
}

/** A weapon property's symbol, the app's own (ui/TermParts WEAPON_FACTS). */
export function FactIcon({ word }: { word: string }) {
  const icon = weaponFactIcon(word);
  return typeof icon === 'string' ? <PrintPicture src={icon} /> : icon ? <Ico>{createElement(icon)}</Ico> : null;
}

/** A spell's own symbol, as its row in the Spells tab shows it. */
export function SpellPicture({ spell }: { spell: SpellIconInput }) {
  const { icon: Icon, src } = spellSymbol(spell);
  return Icon ? <Ico><Icon className="size-full" /></Ico> : <PrintPicture src={src} />;
}
