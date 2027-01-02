// Added for Mistwarden on 2026-12-22.

import type { ReactNode } from 'react';
import { cn } from '@/utils/cn';
import { bearing } from './bearing';

/** The sketches draw every symbol of the head with a 1.6 px line at any size. */
export const SKETCH_LINE = '[&_svg]:[stroke-width:1.6] [&_svg_*]:[vector-effect:non-scaling-stroke]';

/** Which sides of a symbol's box are cut to its ink. */
type Cut = 'sides' | 'all' | 'ends';

/**
 * The cut each drawing has had, by all it follows from. To read an svg's ink the browser lays out the page, and a list of
 * symbols changes it again after each: the same symbol is read once.
 */
const known = new Map<string, { viewBox: string; width: string; height: string }>();

/**
 * Cuts the svg's viewBox to its ink and sizes it, `size` px being the box's height ('ends': its width, the sides kept).
 * False while the svg has no box to read.
 */
function cutSvg(svg: SVGSVGElement, size: number, cut: Cut): boolean {
  const stroke = parseFloat(getComputedStyle(svg).strokeWidth) || 0;
  const key = `${cut} ${size} ${stroke} ${svg.innerHTML}`;
  const had = known.get(key);
  if (had) {
    // Cut already, as on every later drawing: nothing is written, so nothing is laid out again.
    if (svg.getAttribute('viewBox') !== had.viewBox) svg.setAttribute('viewBox', had.viewBox);
    if (svg.style.width !== had.width) svg.style.width = had.width;
    if (svg.style.height !== had.height) svg.style.height = had.height;
    return true;
  }
  const ink = svg.getBBox();
  if (!ink.width) return false;
  const view = svg.viewBox.baseVal;
  const [x, width] = cut === 'ends' ? [view.x, view.width] : [ink.x - stroke / 2, ink.width + stroke];
  const [y, height] = cut === 'sides' ? [view.y, view.height] : [ink.y - stroke / 2, ink.height + stroke];
  svg.setAttribute('viewBox', `${x} ${y} ${width} ${height}`);
  svg.style.width = `${(cut === 'ends' ? size : (size * width) / height) / 16}rem`;
  svg.style.height = `${(cut === 'ends' ? (size * height) / width : size) / 16}rem`;
  // As the browser writes them back, which is what is compared above.
  known.set(key, { viewBox: svg.getAttribute('viewBox')!, width: svg.style.width, height: svg.style.height });
  return true;
}

interface InkIconProps {
  size: number;
  cut?: Cut;
  /** False keeps the symbol's own line weight. */
  line?: boolean;
  className?: string;
  children: ReactNode;
}

/**
 * A symbol of the head, its box cut to its ink. Beside a word, the row's gap is then the gap the eye sees (rules §3): the
 * word's own side bearing is taken off it.
 */
export default function InkIcon({ size, cut = 'sides', line = true, className, children }: InkIconProps) {
  const ref = (box: HTMLSpanElement | null) => {
    const svg = box?.querySelector('svg');
    // jsdom has no getBBox; a symbol in a closed panel is read once it gets a size.
    if (!box || !svg || typeof svg.getBBox !== 'function') return;
    const word = box.nextElementSibling;
    if (word) box.style.marginRight = `${-bearing(word).left}px`;
    if (cutSvg(svg, size, cut) || typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(() => { if (cutSvg(svg, size, cut)) watch.disconnect(); });
    watch.observe(svg);
    return () => watch.disconnect();
  };
  // The cut writes over the svg's own box, so another cut starts from a fresh one: a tab bar whose page is turned.
  return <span key={cut} ref={ref} className={cn('flex shrink-0 items-center', line && SKETCH_LINE, className)}>{children}</span>;
}
