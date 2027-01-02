// Added for Mistwarden on 2026-12-26.
// ============================================
// inkGap: 6 px of ink from a small symbol to its word, everywhere alike (rules §5, Robin 22.12.). The drawings leave
// unlike air in their boxes, so one margin cannot do it: each marked symbol (`ink-gap`, part of the ICON_ON_CAPS
// classes) has its right margin set from its own ink; where a box round the
// symbol holds the margin (a field label's, a sense row's), the box is marked `data-ink-gap`. Masked pictures have no geometry and keep their margin.
// ============================================

import { inkOf } from './inkInset';

/** 6 px less the 1 px a letter brings as its own side bearing. */
const AIR = 5;

/** A word follows the symbol (its own, or its tooltip wrapper's); a trailing symbol keeps its margin. */
const wordFollows = (svg: Element) => {
  const next = svg.nextSibling ?? (svg.parentElement?.childNodes.length === 1 ? svg.parentElement.nextSibling : null);
  return !!next?.textContent?.trim();
};

/**
 * In a column of names or values (a fact's `dt`, `dd`) the first symbols stand in one slot and the words begin on one line, whatever the symbol (Robin 1.1.2027).
 * The slot is the symbol's 14 px box, its drawing centred in it and 13 px at its larger side; 6 px after that the word's own ink.
 */
const AFTER_SLOT = 5.5;

/** On a list of facts: where one value has a symbol before it, a value without one leaves the slot empty, so its words begin on the same line (the slot, less the 1 px a letter brings).
 * A value that says there is none (`data-none`) leaves no slot for a symbol it never has. */
export const EMPTY_SLOTS = '[&:has(dd_[data-leads])_dd:not(:has([data-leads],[data-none]))]:pl-[1.15625rem]';

/** The text a symbol leads in its cell; none where words or another symbol stand before it, or outside a column. */
function columnWord(marked: Element): Text | null {
  const cell = marked.closest('dt, dd');
  if (!cell || cell.querySelector('svg, [data-ink-gap]') !== marked) return null;
  // A drawing's own name (<title>) is no word of the line.
  const words = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT, (node) => (node.textContent?.trim() && !node.parentElement?.closest('svg') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP));
  const first = words.nextNode() as Text | null;
  return first && marked.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING ? first : null;
}

/** The air a word's first letter brings on its left: 0.3 px at a W, 1.3 at an I. Drawn and read, eight times as large: WebKit's measureText says 0 for every letter. */
const bearings = new Map<string, number>();
function bearing(word: Text): number {
  const style = getComputedStyle(word.parentElement!);
  const first = word.data.trim()[0];
  const letter = style.textTransform === 'uppercase' ? first.toUpperCase() : first;
  const font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  const key = `${letter} ${font}`;
  const known = bearings.get(key);
  if (known !== undefined) return known;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const pen = canvas.getContext('2d');
  if (!pen) return 1;
  pen.scale(8, 8);
  pen.font = font;
  pen.fillText(letter, 2, 22);
  const { data } = pen.getImageData(0, 0, 256, 256);
  let left = 256;
  for (let i = 3; i < data.length; i += 4) if (data[i] > 127) left = Math.min(left, (i >> 2) % 256);
  const air = left === 256 ? 1 : left / 8 - 2;
  bearings.set(key, air);
  return air;
}

/** The right margin a symbol needs: undefined where it keeps its own (no word follows), null where it has no drawn size yet. Reads only. */
function gapOf(marked: Element, root: number): string | undefined | null {
  const parent = marked.parentElement && getComputedStyle(marked.parentElement);
  // In a flex line the gap already stands between the two.
  const gap = parent?.display.includes('flex') ? parseFloat(parent.columnGap) || 0 : 0;
  // In rem, so it grows with the text on a wide screen.
  const rem = (px: number) => `${Math.round((px / root) * 1000) / 1000}rem`;
  const column = columnWord(marked);
  if (column) return rem((AFTER_SLOT * root) / 16 - gap - bearing(column));
  // Marked on the symbol itself, or on the box round it (a field label's, a sense row's).
  const svg = marked instanceof SVGSVGElement ? marked : marked.querySelector('svg');
  if (!svg || !wordFollows(marked)) return undefined;
  const ink = typeof svg.getBBox === 'function' ? inkOf(svg) : null;
  const width = ink ? parseFloat(getComputedStyle(svg).width) : 0;
  if (!ink || !width) return null;
  // A symbol wider than its box (the slot gem) reaches into the margin.
  const over = svg === marked ? 0 : svg.getBoundingClientRect().right - marked.getBoundingClientRect().right;
  return rem(AIR - gap + over - ink.tail * width);
}

/** Fits them together, every read before the first write: a long log lays out once, not once per symbol. Returns those without a size yet. */
export function fitInkGaps<T extends Element & ElementCSSInlineStyle>(marked: readonly T[]): T[] {
  if (!marked.length) return [];
  const root = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const gaps = marked.map((el) => gapOf(el, root));
  const leads = marked.map((el) => !!el.closest('dd') && !!columnWord(el));
  gaps.forEach((gap, i) => {
    if (gap) marked[i].style.marginRight = gap;
    marked[i].toggleAttribute('data-leads', leads[i]);
  });
  return marked.filter((_, i) => gaps[i] === null);
}

const MARKED = 'svg.ink-gap, [data-ink-gap]';

/** Fits every marked symbol as it is drawn (main.tsx). One in a closed tab or details is fitted once it gets a size. */
export function watchInkGaps(root: Element): void {
  const sizes = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver((entries) => {
    const seen = entries.map((entry) => entry.target as SVGElement);
    const waiting = new Set(fitInkGaps(seen));
    for (const svg of seen) if (!waiting.has(svg)) sizes!.unobserve(svg);
  });
  const fit = (nodes: Iterable<Node>) => {
    const found = new Set<SVGElement | HTMLElement>();
    for (const node of nodes) {
      if (!(node instanceof Element)) continue;
      if (node.matches(MARKED)) found.add(node as SVGElement);
      else node.querySelectorAll<HTMLElement>(MARKED).forEach((el) => found.add(el));
    }
    for (const svg of fitInkGaps([...found])) sizes?.observe(svg);
  };
  fit([root]);
  new MutationObserver((records) => fit(records.flatMap((record) => [...record.addedNodes])))
    .observe(root, { childList: true, subtree: true });
}
