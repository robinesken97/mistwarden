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

/** The right margin a symbol needs: undefined where it keeps its own (no word follows, a fact list's label), null where it has no drawn size yet. Reads only. */
function gapOf(marked: Element, root: number): string | undefined | null {
  // Marked on the symbol itself, or on the box round it (a field label's, a sense row's).
  const svg = marked instanceof SVGSVGElement ? marked : marked.querySelector('svg');
  // The labels of a fact list stand under each other: their symbols are a column of one width, not a pair with the word.
  if (!svg || !wordFollows(marked) || svg.closest('dt')) return undefined;
  const ink = typeof svg.getBBox === 'function' ? inkOf(svg) : null;
  const width = ink ? parseFloat(getComputedStyle(svg).width) : 0;
  if (!ink || !width) return null;
  const parent = marked.parentElement && getComputedStyle(marked.parentElement);
  // In a flex line the gap already stands between the two.
  const gap = parent?.display.includes('flex') ? parseFloat(parent.columnGap) || 0 : 0;
  // In rem, so it grows with the text on a wide screen.
  // A symbol wider than its box (the slot gem) reaches into the margin.
  const over = svg === marked ? 0 : svg.getBoundingClientRect().right - marked.getBoundingClientRect().right;
  return `${Math.round(((AIR - gap + over - ink.tail * width) / root) * 1000) / 1000}rem`;
}

/** Fits them together, every read before the first write: a long log lays out once, not once per symbol. Returns those without a size yet. */
export function fitInkGaps<T extends Element & ElementCSSInlineStyle>(marked: readonly T[]): T[] {
  if (!marked.length) return [];
  const root = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const gaps = marked.map((el) => gapOf(el, root));
  gaps.forEach((gap, i) => { if (gap) marked[i].style.marginRight = gap; });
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
