// Added for Mistwarden on 2026-12-26.
// ============================================
// inkGap: 6 px of ink from a small symbol to its word, everywhere alike (rules §5, Robin 22.12.). The drawings leave
// unlike air in their boxes, so one margin cannot do it: each marked symbol (`ink-gap`, part of the ICON_ON_CAPS
// classes) has its right margin set from its own ink. Masked pictures have no geometry and keep their margin.
// ============================================

import { measure } from './inkInset';

/** 6 px less the 1 px a letter brings as its own side bearing. */
const AIR = 5;

/** A word follows the symbol (its own, or its tooltip wrapper's); a trailing symbol keeps its margin. */
const wordFollows = (svg: SVGSVGElement) => {
  const next = svg.nextSibling ?? (svg.parentElement?.childNodes.length === 1 ? svg.parentElement.nextSibling : null);
  return !!next?.textContent?.trim();
};

/** False where the symbol has no drawn size yet. */
export function fitInkGap(svg: SVGSVGElement): boolean {
  if (!wordFollows(svg)) return true;
  if (typeof svg.getBBox !== 'function' || !measure(svg)) return false;
  const width = parseFloat(getComputedStyle(svg).width);
  if (!width) return false;
  const parent = svg.parentElement && getComputedStyle(svg.parentElement);
  // In a flex line the gap already stands between the two.
  const gap = parent?.display.includes('flex') ? parseFloat(parent.columnGap) || 0 : 0;
  const root = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const tail = Number(svg.style.getPropertyValue('--ink-tail')) * width;
  // In rem, so it grows with the text on a wide screen.
  svg.style.marginRight = `${Math.round(((AIR - gap - tail) / root) * 1000) / 1000}rem`;
  return true;
}

/** Fits every marked symbol as it is drawn (main.tsx). One in a closed tab or details is fitted once it gets a size. */
export function watchInkGaps(root: Element): void {
  const sizes = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver((entries) => {
    for (const { target } of entries) if (fitInkGap(target as SVGSVGElement)) sizes!.unobserve(target);
  });
  const fit = (svg: SVGSVGElement) => { if (!fitInkGap(svg)) sizes?.observe(svg); };
  const scan = (node: Node) => {
    if (!(node instanceof Element)) return;
    if (node.matches('svg.ink-gap')) fit(node as SVGSVGElement);
    else node.querySelectorAll<SVGSVGElement>('svg.ink-gap').forEach(fit);
  };
  scan(root);
  new MutationObserver((records) => { for (const record of records) record.addedNodes.forEach(scan); })
    .observe(root, { childList: true, subtree: true });
}
