// Added for Mistwarden on 2026-12-27.
// ============================================
// The table's side panels come and go as Unfold does: 180 ms ease-out, what they show is held until they are gone, a new
// press mid-way turns round from where it stands, reduced motion: at once. Only transform and opacity move.
// ============================================

import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { still, UNFOLD_MS } from './Unfold';

const TIMING = { duration: UNFOLD_MS, easing: 'ease-out' } as const;
const THERE = { opacity: 1, transform: 'none' };
// Never 0: WebKit then drops what the box painted and draws it anew, 100 ms with a long list in it.
const FAINT = 0.01;

/** What appears can take longer to lay out and paint than the whole movement: it starts once that frame is out. */
function afterPaint(run: Animation) {
  run.pause();
  requestAnimationFrame(() => requestAnimationFrame(() => { if (run.playState === 'paused') run.play(); }));
}

/**
 * True while `ref`'s box shows or is on its way out; `away` is the transform it comes from and goes back to. As `place`
 * changes (the table turns), the box is another one: it stands as `shown` says at once, without a movement.
 */
export function useSlideAway(ref: RefObject<HTMLElement | null>, shown: boolean, away: string, place: string): boolean {
  const [held, setHeld] = useState(shown);
  const [at, setAt] = useState(place);
  if (at !== place) { setAt(place); setHeld(shown); } else if (shown && !held) setHeld(true);
  const was = useRef({ shown, place });
  const run = useRef<Animation | null>(null);

  useLayoutEffect(() => {
    const before = was.current;
    was.current = { shown, place };
    if (before.shown === shown && before.place === place) return;
    const el = ref.current;
    if (before.place !== place || !el?.animate || still()) {
      run.current?.cancel();
      if (!shown) setHeld(false);
      return;
    }
    const gone = { opacity: FAINT, transform: away };
    // Read before the cancel: turned mid-way, it goes on from where it stands.
    const now = ['running', 'paused'].includes(run.current?.playState ?? '') ? getComputedStyle(el) : null;
    const from = now ? { opacity: now.opacity, transform: now.transform } : shown ? gone : THERE;
    run.current?.cancel();
    // Gone it stays gone until `held` has gone, a render later.
    run.current = el.animate([from, shown ? THERE : gone], { ...TIMING, fill: shown ? 'none' : 'forwards' });
    if (shown) afterPaint(run.current);
    else run.current.onfinish = () => setHeld(false);
  }, [shown, place, ref, away]);

  useLayoutEffect(() => { if (!held) run.current?.cancel(); }, [held]);
  return held;
}

/** `value`, or while `keep` the one given last before: what closes shows what it showed. */
export function useKept<T>(keep: boolean, value: T): T {
  const last = useRef(value);
  if (!keep) last.current = value;
  return last.current;
}

/** A light fade of the box's content as `key` changes while the box stays: no slide, and never empty. */
export function useContentFade(ref: RefObject<HTMLElement | null>, key: string, shown: boolean, place: string) {
  const last = useRef({ key, shown, place });
  useLayoutEffect(() => {
    const was = last.current;
    last.current = { key, shown, place };
    const el = ref.current;
    if (!shown || !was.shown || was.key === key || was.place !== place || !el?.animate || still()) return;
    // A `contents` box has nothing to fade: what stands in it does.
    for (const part of el.querySelectorAll(':scope > :not(.contents), :scope > .contents > *')) afterPaint(part.animate([{ opacity: 0.4 }, { opacity: 1 }], TIMING));
  }, [ref, key, shown, place]);
}

const DOWN = 'translateY(0.75rem)';

/**
 * A big window (settings, sheet, builder) comes and goes as the panels do. A callback ref for its layer: the layer fades, its
 * first child also slides. A window is dropped by its parent, however it was closed, so what goes is a copy left on the body.
 */
export function windowMotion(layer: HTMLElement | null) {
  if (!layer?.animate || still()) return undefined;
  const move = (el: HTMLElement, out: boolean) => {
    const frames = [{ opacity: FAINT }, { opacity: 1 }];
    const slide = [{ transform: DOWN }, { transform: 'none' }];
    if (out) { frames.reverse(); slide.reverse(); }
    const timing: KeyframeAnimationOptions = { ...TIMING, fill: out ? 'forwards' : 'none' };
    const fade = el.animate(frames, timing);
    const rise = el.firstElementChild?.animate(slide, timing);
    return [fade, rise];
  };
  for (const run of move(layer, false)) if (run) afterPaint(run);
  return () => {
    // Copied now: React has not yet taken out what portals put inside. A copy loses the scrolling, so that is noted too.
    const ghost = layer.cloneNode(true) as HTMLElement;
    const parts = ghost.querySelectorAll('*');
    const scrolled = [...layer.querySelectorAll('*')].map((el, i) => [parts[i], el.scrollTop, el.scrollLeft] as const).filter(([, top, left]) => top || left);
    queueMicrotask(() => {
      // Still there: React only re-attached the ref (StrictMode).
      if (layer.isConnected) return;
      ghost.setAttribute('inert', '');
      ghost.setAttribute('aria-hidden', 'true');
      ghost.setAttribute('data-window-leaving', '');
      ghost.style.pointerEvents = 'none';
      document.body.append(ghost);
      // Entry animations of its parts would start over in the copy.
      ghost.getAnimations?.({ subtree: true }).forEach((a) => a.cancel());
      for (const [part, top, left] of scrolled) { part.scrollTop = top; part.scrollLeft = left; }
      move(ghost, true)[0]!.onfinish = () => ghost.remove();
    });
  };
}
