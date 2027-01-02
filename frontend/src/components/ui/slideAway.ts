// Added for Mistwarden on 2026-12-27.
// ============================================
// What appears on the screen comes and goes as Unfold does: ease-out, reduced motion: at once, and only transform and opacity
// move. The table's side panels (useSlideAway) are held until they are gone, a new press mid-way turns round from where it
// stands. Everything else is dropped by its parent, so a copy of it goes: windowMotion, cardMotion, menuMotion, hintMotion.
// ============================================

import { useCallback, useLayoutEffect, useRef, useState, type Ref, type RefCallback, type RefObject } from 'react';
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

/** What goes is a copy, inert and out of the way at once: React has dropped the real one, whoever closed it and however. */
function leave(el: HTMLElement, home: HTMLElement[], go: (ghost: HTMLElement) => (Animation | undefined)[]) {
  // Copied now: React has not yet taken out what portals put inside. A copy loses the scrolling and a canvas its picture, so those are noted too.
  const ghost = el.cloneNode(true) as HTMLElement;
  const parts = ghost.querySelectorAll<HTMLElement>('*');
  const scrolled: [Element, number, number][] = [];
  const drawn: [HTMLCanvasElement, HTMLCanvasElement][] = [];
  el.querySelectorAll('*').forEach((was, i) => {
    if (was.scrollTop || was.scrollLeft) scrolled.push([parts[i], was.scrollTop, was.scrollLeft]);
    if (was instanceof HTMLCanvasElement && was.width && was.height) drawn.push([was, parts[i] as HTMLCanvasElement]);
  });
  const [top, left] = [el.scrollTop, el.scrollLeft];
  // Its place among what comes in the same commit, where a menu that opens then stands over it.
  const spot = document.createComment('');
  el.before(spot);
  // One that stood among others keeps its place on the window; what floats keeps its own.
  const pin = !/fixed|absolute/.test(getComputedStyle(el).position) || home[0] !== el.parentElement ? el.getBoundingClientRect() : null;
  queueMicrotask(() => {
    // Still there: React only re-attached the ref (StrictMode).
    if (el.isConnected) return spot.remove();
    const place = home.find((h) => h.isConnected);
    // The whole page went with it.
    if (!place) return spot.remove();
    ghost.setAttribute('inert', '');
    ghost.setAttribute('aria-hidden', 'true');
    ghost.setAttribute('data-window-leaving', '');
    ghost.style.pointerEvents = 'none';
    // Nobody finds or measures the copy for the real one, and its choices do not turn off those of a new one.
    for (const part of [ghost, ...parts]) for (const name of ['id', 'name', 'aria-label', 'data-tour', 'data-table-card', 'data-stat-id']) part.removeAttribute(name);
    ghost.querySelectorAll('iframe, video, audio').forEach((media) => media.removeAttribute('src'));
    if (pin) Object.assign(ghost.style, { position: 'fixed', margin: '0', inset: 'auto', boxSizing: 'border-box', top: `${pin.top}px`, left: `${pin.left}px`, width: `${pin.width}px`, height: `${pin.height}px`, maxWidth: 'none', maxHeight: 'none' });
    if (spot.parentNode === place) spot.replaceWith(ghost);
    else { spot.remove(); place.append(ghost); }
    // Entry animations of its parts would start over in the copy.
    ghost.getAnimations?.({ subtree: true }).forEach((a) => a.cancel());
    if (pin) {
      // A moved or filtered parent holds what is fixed in it.
      const at = ghost.getBoundingClientRect();
      if (at.top !== pin.top || at.left !== pin.left) Object.assign(ghost.style, { top: `${2 * pin.top - at.top}px`, left: `${2 * pin.left - at.left}px` });
    }
    for (const [was, copy] of drawn) copy.getContext('2d')?.drawImage(was, 0, 0);
    for (const [part, y, x] of [[ghost, top, left] as const, ...scrolled]) if (y || x) { part.scrollTop = y; part.scrollLeft = x; }
    const run = go(ghost).find(Boolean);
    if (run) run.onfinish = () => ghost.remove();
    else ghost.remove();
  });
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
  return () => leave(layer, [document.body], (ghost) => move(ghost, true));
}

/** A callback ref that moves what it is given in, and what goes out; module constants, so a new draw never starts one again. */
export type Motion = (el: HTMLElement | null) => (() => void) | undefined;

interface Movement {
  into: number;
  out: number;
  /** The transform it comes from and goes back to; none: it only fades. */
  away?: string | ((el: HTMLElement) => string);
  /** Long to draw: it starts once that frame is out. */
  heavy?: boolean;
  /** Where its copy may stand, the first that is still there; none: where it stood. */
  home?: (el: HTMLElement) => (Element | null | undefined)[];
  /** What it takes the place of, at once and without a movement: a copy beside it that still goes. */
  swaps?: string;
}

/** `of` is asked as it comes and again as it goes: a hover card can have become a pressed one. */
function motion(of: (el: HTMLElement) => Movement): Motion {
  return (el) => {
    if (!el?.animate || still()) return undefined;
    // A `contents` box has nothing to move: what stands in it does.
    const moving = (box: HTMLElement) => (box.classList.contains('contents') ? [...box.children] as HTMLElement[] : [box]);
    const frame = (part: HTMLElement, { away }: Movement): Keyframe => {
      // What dims the page behind a menu stays at the window's edges, a long menu's faded rows at its own.
      const by = part.matches('.inset-0, .inset-x-0.top-0, [data-menu-fade]') ? undefined : typeof away === 'function' ? away(part) : away;
      return { opacity: FAINT, ...(by && { transform: `${by} ${part.style.transform}`.trim() }) };
    };
    const runs: [HTMLElement, Animation][] = [];
    let [gone, seen] = [false, false];
    // Once everything that measures it in this draw has: its place, and the side it opens to, stand.
    queueMicrotask(() => {
      if (gone || !el.isConnected) return;
      seen = true;
      const as = of(el);
      const before = as.swaps && [...(el.parentElement?.children ?? [])].find((c) => c.hasAttribute('data-window-leaving') && c.matches(as.swaps!));
      if (before) return before.remove();
      for (const part of moving(el)) {
        const run = part.animate([{ offset: 0, ...frame(part, as) }], { duration: as.into, easing: 'ease-out' });
        if (as.heavy) afterPaint(run);
        runs.push([part, run]);
      }
    });
    return () => {
      gone = true;
      // Never seen.
      if (!seen || getComputedStyle(el).visibility === 'hidden') return;
      const as = of(el);
      // Closed while it still came in: it turns round from where it stands.
      const now = moving(el).map((part) => {
        if (!runs.some(([of, run]) => of === part && run.playState !== 'finished')) return {};
        const { opacity, transform } = getComputedStyle(part);
        return { opacity, transform };
      });
      runs.forEach(([, run]) => run.cancel());
      const homes = (as.home?.(el) ?? [el.parentElement]).filter((h): h is HTMLElement => h instanceof HTMLElement);
      leave(el, homes, (ghost) => moving(ghost).map((part, i) => part.animate([{ offset: 0, ...now[i] }, { offset: 1, ...frame(part, as) }], { duration: as.out, easing: 'ease-out', fill: 'forwards' })));
    };
  };
}

const card = (away: string): Movement => ({ into: UNFOLD_MS, out: UNFOLD_MS, away, heavy: true, home: (el) => [el.parentElement, el.parentElement?.parentElement] });
const HINT: Movement = { into: 90, out: 90 };
const BELOW = card(DOWN);
/** A card or banner, 12 px from the side it belongs to. */
export const cardMotion = { above: motion(() => card('translateY(-0.75rem)')), below: motion(() => BELOW), right: motion(() => card('translateX(0.75rem)')) };
const MENU_AWAY: Record<string, string> = { top: 'translateY(0.25rem)', left: 'translateX(0.25rem)', right: 'translateX(-0.25rem)' };
/** A menu, select or popover, 4 px from its button (`data-side`, as anchorPanel.ts sets it: top, over it; else under it). There to press from the first frame. */
export const menuMotion = motion(() => ({ into: 120, out: 90, away: (el) => MENU_AWAY[el.dataset.side ?? ''] ?? 'translateY(-0.25rem)' }));
/** A tooltip: a fade alone. */
export const hintMotion = motion(() => HINT);
/** The token card in the map's corner: under a pointer it only fades, pressed it is a card from below; from token to token it stands. */
export const tokenCardMotion = motion((el) => ({ ...('tokenHover' in el.dataset ? HINT : BELOW), swaps: '[data-token-hover], [data-token-card]' }));

/** Whether `el` is scrolled out of the stack it stands in: outside it, its copy would show there. */
function scrolledOut(el: HTMLElement) {
  const [at, stack] = [el, el.closest('.overflow-y-auto')].map((box) => box?.getBoundingClientRect());
  return !!at?.height && !!stack && (at.bottom <= stack.top || at.top >= stack.bottom);
}
/** A notice in the stack over the map. Its copy goes outside the stack, which at once stands as if it were gone. */
export const noticeMotion = motion(() => ({ ...BELOW, heavy: false, home: (el) => (scrolledOut(el) ? [] : [el.closest('[data-notice-host]')]) }));

/** `change` adds or takes one of `stack`'s children; the others glide to their new places instead of jumping there. */
export function glide(stack: HTMLElement, change: () => void) {
  const was = still() ? [] : ([...stack.children] as HTMLElement[]).filter((el) => el.animate).map((el) => [el, el.getBoundingClientRect().top] as const);
  // One still on its way goes on from where it stands.
  for (const [el] of was) for (const run of el.getAnimations()) if (run.id === 'glide') run.cancel();
  change();
  for (const [el, top] of was) {
    const by = el.parentElement === stack ? Math.round(top - el.getBoundingClientRect().top) : 0;
    if (by) el.animate([{ transform: `translateY(${by}px)` }, { transform: 'none' }], { ...TIMING, id: 'glide' });
  }
}

/** One stable callback ref of a motion and the ref a component has already. */
export function useMotionRef<T extends HTMLElement>(move: Motion | null, ref: Ref<T>): RefCallback<T> {
  return useCallback((el: T | null) => {
    const set = (value: T | null) => { if (typeof ref === 'function') return ref(value); if (ref) ref.current = value; return undefined; };
    const undo = set(el);
    const end = move?.(el);
    return () => { end?.(); if (typeof undo === 'function') undo(); else set(null); };
  }, [move, ref]);
}
