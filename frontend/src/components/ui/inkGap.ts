// Added for Mistwarden on 2026-12-26.
// ============================================
// inkGap: 6 px of ink from a small symbol to its word, everywhere alike (rules §5, Robin 22.12.). The drawings leave
// unlike air in their boxes, so one margin cannot do it: each marked symbol (`ink-gap`, part of the ICON_ON_CAPS
// classes) has its right margin set from its own ink. Masked pictures have no geometry and keep their margin.
// ============================================

import { inkOf } from './inkInset';

/** 6 px less the 1 px a letter brings as its own side bearing. */
const AIR = 5;

/** A word follows the symbol (its own, or its tooltip wrapper's); a trailing symbol keeps its margin. */
const wordFollows = (svg: SVGSVGElement) => {
  const next = svg.nextSibling ?? (svg.parentElement?.childNodes.length === 1 ? svg.parentElement.nextSibling : null);
  return !!next?.textContent?.trim();
};

/** The right margin a symbol needs: undefined where it keeps its own (no word follows, a fact list's label), null where it has no drawn size yet. Reads only. */
function gapOf(svg: SVGSVGElement, root: number): string | undefined | null {
  // The labels of a fact list stand under each other: their symbols are a column of one width, not a pair with the word.
  if (!wordFollows(svg) || svg.closest('dt')) return undefined;
  const ink = typeof svg.getBBox === 'function' ? inkOf(svg) : null;
  const width = ink ? parseFloat(getComputedStyle(svg).width) : 0;
  if (!ink || !width) return null;
  const parent = svg.parentElement && getComputedStyle(svg.parentElement);
  // In a flex line the gap already stands between the two.
  const gap = parent?.display.includes('flex') ? parseFloat(parent.columnGap) || 0 : 0;
  // In rem, so it grows with the text on a wide screen.
  return `${Math.round(((AIR - gap - ink.tail * width) / root) * 1000) / 1000}rem`;
}

/** Fits them together, every read before the first write: a long log lays out once, not once per symbol. Returns those without a size yet. */
export function fitInkGaps(svgs: readonly SVGSVGElement[]): SVGSVGElement[] {
  if (!svgs.length) return [];
  const root = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const gaps = svgs.map((svg) => gapOf(svg, root));
  gaps.forEach((gap, i) => { if (gap) svgs[i].style.marginRight = gap; });
  return svgs.filter((_, i) => gaps[i] === null);
}

/** Fits every marked symbol as it is drawn (main.tsx). One in a closed tab or details is fitted once it gets a size. */
export function watchInkGaps(root: Element): void {
  const sizes = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver((entries) => {
    const seen = entries.map((entry) => entry.target as SVGSVGElement);
    const waiting = new Set(fitInkGaps(seen));
    for (const svg of seen) if (!waiting.has(svg)) sizes!.unobserve(svg);
  });
  const fit = (nodes: Iterable<Node>) => {
    const found = new Set<SVGSVGElement>();
    for (const node of nodes) {
      if (!(node instanceof Element)) continue;
      if (node.matches('svg.ink-gap')) found.add(node as SVGSVGElement);
      else node.querySelectorAll<SVGSVGElement>('svg.ink-gap').forEach((svg) => found.add(svg));
    }
    for (const svg of fitInkGaps([...found])) sizes?.observe(svg);
  };
  fit([root]);
  new MutationObserver((records) => fit(records.flatMap((record) => [...record.addedNodes])))
    .observe(root, { childList: true, subtree: true });
}
