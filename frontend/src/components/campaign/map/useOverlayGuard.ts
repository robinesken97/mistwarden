// ============================================
// No map without its fog.
//
// A player's fog and darkness lie on the topmost canvas. A browser short of
// memory may give that canvas no context, lose it later, or (Safari on an
// iPhone or iPad) take every draw and show nothing, and the map and the
// tokens below would be in full view. While the top canvas does not hold what
// is drawn on it the two below are hidden, and it is tried again until it does.
// ============================================

import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { holdsMark, LOOK_EVERY_MS, markCanvas } from './canvasMark';
import type { MapLayer } from './useRenderLoop';

const RETRY_MS = 500;

interface OverlayGuardArgs {
  overlayRef: RefObject<HTMLCanvasElement | null>;
  /** The canvases that must not be seen without it. */
  belowRefs: readonly RefObject<HTMLCanvasElement | null>[];
  /** A viewer something is hidden from: the GM keeps a map whose overlay is gone. */
  guarded: boolean;
  markDirty: (...layers: MapLayer[]) => void;
  /** The overlay does not hold: a chance to use less memory. */
  onLost: () => void;
  /** The canvas changed size or the page came back: the darkness's canvases want a look too. */
  onLook: () => void;
}

/** The check to run before each draw of the overlay, and a way to have the map drawn again soon where the darkness could not be. */
export function useOverlayGuard({ overlayRef, belowRefs, guarded, markDirty, onLost, onLook }: OverlayGuardArgs): { checkOverlay: () => void; drawAgainSoon: () => void } {
  // What the canvas was when it was last found to hold, and when; null asks for a new look.
  const heldRef = useRef<{ size: string; at: number } | null>(null);
  const retryRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const belowRef = useRef(belowRefs);

  const show = useCallback((shown: boolean) => {
    for (const { current } of belowRef.current) if (current) current.style.visibility = shown ? '' : 'hidden';
  }, []);

  const again = useCallback(() => {
    heldRef.current = null;
    markDirty('terrain', 'tokens', 'overlay');
  }, [markDirty]);

  const drawAgainSoon = useCallback(() => {
    retryRef.current ??= setTimeout(() => {
      retryRef.current = null;
      // A size set anew, even to what it was, asks the browser for the pixels again.
      const canvas = overlayRef.current;
      if (canvas && guarded && !heldRef.current) canvas.width = canvas.width; // eslint-disable-line no-self-assign
      again();
    }, RETRY_MS);
  }, [overlayRef, guarded, again]);
  useEffect(() => () => {
    if (retryRef.current !== null) clearTimeout(retryRef.current);
    retryRef.current = null;
  }, []);

  useEffect(() => {
    const canvas = overlayRef.current;
    if (!canvas || !guarded) return;
    const lost = () => { heldRef.current = null; show(false); };
    // A page that was in the background may come back with its canvases emptied and no word of it.
    const back = () => { if (document.visibilityState === 'visible') again(); };
    canvas.addEventListener('contextlost', lost);
    canvas.addEventListener('contextrestored', again);
    document.addEventListener('visibilitychange', back);
    window.addEventListener('pageshow', back);
    window.addEventListener('focus', back);
    return () => {
      canvas.removeEventListener('contextlost', lost);
      canvas.removeEventListener('contextrestored', again);
      document.removeEventListener('visibilitychange', back);
      window.removeEventListener('pageshow', back);
      window.removeEventListener('focus', back);
      show(true);
    };
  }, [overlayRef, guarded, show, again]);

  const checkOverlay = useCallback(() => {
    const canvas = overlayRef.current;
    if (!guarded || !canvas || canvas.width === 0 || canvas.height === 0) return;
    const ctx = canvas.getContext('2d');
    const size = `${canvas.width}x${canvas.height}`;
    const now = performance.now();
    const held = heldRef.current?.size === size ? heldRef.current : null;
    if (!held) onLook();
    let holds = ctx !== null && ctx.isContextLost?.() !== true;
    if (ctx && holds && (!held || now - held.at >= LOOK_EVERY_MS)) {
      markCanvas(ctx);
      holds = holdsMark(canvas);
      heldRef.current = { size, at: now };
    }
    if (!holds) heldRef.current = null;
    show(holds);
    if (holds) return;
    onLost();
    drawAgainSoon();
  }, [overlayRef, guarded, show, onLost, onLook, drawAgainSoon]);

  return { checkOverlay, drawAgainSoon };
}
