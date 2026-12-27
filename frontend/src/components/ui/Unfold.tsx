// Added for Mistwarden on 2026-12-26.
// ============================================
// Unfold: what a row opens in its place. One movement both ways: height and a light fade, 180 ms ease-out. The content
// stays mounted until it has closed (inert meanwhile), grows as calmly when it comes late (a text read from the server),
// and a row opened under one that closes stays where it was pressed. Reduced motion: at once.
// Closed it draws nothing, so the rows' sibling rules in index.css see what they saw before; open, index.css reads through
// its two boxes where a rule needs to ([data-unfold]).
// ============================================

import { useLayoutEffect, useRef, useState, type HTMLAttributes, type ReactNode } from 'react';
import { cn } from '@/utils/cn';

export const UNFOLD_MS = 180;
/** The row's own surface, margins and edge go with what it opens (index.css sets every duration to 0 under reduced motion). */
export const UNFOLD_SURFACE = 'transition-[margin,padding,background-color,box-shadow] duration-180 ease-out';

/** Reduced motion is on: what moves does it at once. */
export const still = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

/** The ones on their way shut, for the one that opens under them. */
const closing = new Set<Element>();

const scrollerOf = (el: Element): Element => {
  for (let at = el.parentElement; at; at = at.parentElement) {
    if (at.scrollHeight > at.clientHeight && /auto|scroll/.test(getComputedStyle(at).overflowY)) return at;
  }
  return document.scrollingElement ?? document.documentElement;
};

/** Keeps `row` where it stands while something above it closes. */
function holdPlace(row: Element, running: () => boolean) {
  const scroller = scrollerOf(row);
  const top = row.getBoundingClientRect().top;
  const step = () => {
    if (!row.isConnected) return;
    const moved = row.getBoundingClientRect().top - top;
    if (Math.abs(moved) >= 0.5) scroller.scrollTop += moved;
    if (running()) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

export default function Unfold({ open, className, children, ...rest }: { open: boolean; children: ReactNode } & HTMLAttributes<HTMLDivElement>) {
  const [held, setHeld] = useState(open);
  if (open && !held) setHeld(true);
  // While it closes it shows what it showed: a caller's row drops its content the moment it is pressed.
  const last = useRef(children);
  if (open) last.current = children;
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const was = useRef(open);
  const anim = useRef<Animation | null>(null);
  /** The content's height as last drawn. */
  const height = useRef(0);

  // Height and fade from where it stands now, to `to` px; `shut` closes, which `to` alone does not say: content that is
  // still to come measures 0 on its way open.
  const move = (to: number, from = outer.current!.getBoundingClientRect().height, shut = false) => {
    const el = outer.current!;
    // A parent's gap comes and goes with this box, so it opens and closes with it; below, so the content stands still.
    const parent = el.parentElement!;
    const gap = parent.childElementCount > 1 ? parseFloat(getComputedStyle(parent).rowGap) || 0 : 0;
    const margin = from === 0 ? -gap : parseFloat(getComputedStyle(el).marginBottom) || 0;
    anim.current?.cancel();
    el.style.overflow = 'clip';
    // For what watches the size from outside (ui/ScrollCue): the height is final once this is gone.
    el.setAttribute('data-unfolding', '');
    const run = el.animate(
      [
        { height: `${from}px`, opacity: from === 0 ? 0 : 1, marginBottom: `${margin}px` },
        { height: `${to}px`, opacity: shut ? 0 : 1, marginBottom: `${shut ? -gap : 0}px` },
      ],
      // Closed it stays closed until the content is gone, a frame later.
      { duration: UNFOLD_MS, easing: 'ease-out', fill: shut ? 'forwards' : 'none' },
    );
    anim.current = run;
    run.onfinish = () => {
      closing.delete(el);
      if (shut) setHeld(false);
      else {
        el.style.overflow = '';
        el.removeAttribute('data-unfolding');
      }
    };
  };

  // In a column the two boxes are columns of its gap too, so what stands in them stands as far apart as before (index.css).
  // Ahead of the next effect, which measures.
  useLayoutEffect(() => {
    const parent = outer.current?.parentElement;
    if (!parent) return;
    const { display, flexDirection } = getComputedStyle(parent);
    outer.current!.toggleAttribute('data-column', display.endsWith('flex') && flexDirection === 'column');
  }, [held]);

  useLayoutEffect(() => {
    if (was.current === open) return;
    was.current = open;
    const el = outer.current;
    if (!el?.animate || still()) {
      if (!open) setHeld(false);
      return;
    }
    if (open) {
      const to = inner.current!.getBoundingClientRect().height;
      // Read before anything moves. The other row's effect has run already where it stands above this one.
      const above = [...closing].some((other) => other !== el && other.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
      // Shut again half way, it goes on from where it is.
      const from = closing.delete(el) ? el.getBoundingClientRect().height : 0;
      move(to, from);
      height.current = to;
      if (above && el.parentElement) holdPlace(el.parentElement, () => anim.current?.playState === 'running');
    } else {
      closing.add(el);
      move(0, undefined, true);
    }
  }, [open]);

  // Content that comes late or changes: on to its new height, never a jump.
  useLayoutEffect(() => {
    const content = inner.current;
    if (!held || !content || !content.parentElement?.animate || typeof ResizeObserver === 'undefined') return;
    height.current = content.getBoundingClientRect().height;
    const watch = new ResizeObserver(() => {
      const now = content.getBoundingClientRect().height;
      const before = height.current;
      height.current = now;
      // Not under someone's fingers: a text field that grows with what is typed must not lag. Nor while a row opened
      // inside moves: this box simply takes its height, frame by frame.
      if (!was.current || Math.abs(now - before) < 1 || content.contains(document.activeElement) || content.querySelector('[data-unfolding]') || still()) return;
      move(now, anim.current?.playState === 'running' ? undefined : before);
    });
    watch.observe(content);
    return () => watch.disconnect();
  }, [held]);

  useLayoutEffect(() => () => { if (outer.current) closing.delete(outer.current); }, []);

  if (!held) return null;
  return (
    <div ref={outer} data-unfold="" className={cn('flow-root min-h-0 shrink-0', className)} inert={!open} {...rest}>
      <div ref={inner} className="flow-root">{open ? children : last.current}</div>
    </div>
  );
}
