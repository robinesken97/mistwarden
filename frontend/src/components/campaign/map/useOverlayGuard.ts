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
import type { MapLayer } from './useRenderLoop';

const RETRY_MS = 500;

/** Whether a pixel put on the canvas can be read back, by way of a canvas of one pixel, so the large one stays with the graphics card. */
function holdsPixels(ctx: CanvasRenderingContext2D): boolean {
  const probe = document.createElement('canvas');
  probe.width = 1;
  probe.height = 1;
  const read = probe.getContext('2d', { willReadFrequently: true });
  if (!read) return false;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, 1, 1);
  read.drawImage(ctx.canvas, 0, 0, 1, 1, 0, 0, 1, 1);
  return read.getImageData(0, 0, 1, 1).data[3] > 0;
}

interface OverlayGuardArgs {
  overlayRef: RefObject<HTMLCanvasElement | null>;
  /** The canvases that must not be seen without it. */
  belowRefs: readonly RefObject<HTMLCanvasElement | null>[];
  /** A viewer something is hidden from: the GM keeps a map whose overlay is gone. */
  guarded: boolean;
  markDirty: (...layers: MapLayer[]) => void;
  /** The overlay does not hold: a chance to use less memory. */
  onLost: () => void;
}

/** Answers the check to run before each draw of the overlay. */
export function useOverlayGuard({ overlayRef, belowRefs, guarded, markDirty, onLost }: OverlayGuardArgs): () => void {
  // What the canvas was when it was last found to hold; null asks for a new look.
  const heldRef = useRef<string | null>(null);
  const retryRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const belowRef = useRef(belowRefs);

  const show = useCallback((shown: boolean) => {
    for (const { current } of belowRef.current) if (current) current.style.visibility = shown ? '' : 'hidden';
  }, []);

  const again = useCallback(() => {
    heldRef.current = null;
    markDirty('terrain', 'tokens', 'overlay');
  }, [markDirty]);

  useEffect(() => {
    const canvas = overlayRef.current;
    if (!canvas || !guarded) return;
    const lost = () => { heldRef.current = null; show(false); };
    // A page that was in the background may come back with its canvases emptied and no word of it.
    const back = () => { if (document.visibilityState === 'visible') again(); };
    canvas.addEventListener('contextlost', lost);
    canvas.addEventListener('contextrestored', again);
    document.addEventListener('visibilitychange', back);
    return () => {
      canvas.removeEventListener('contextlost', lost);
      canvas.removeEventListener('contextrestored', again);
      document.removeEventListener('visibilitychange', back);
      if (retryRef.current !== null) clearTimeout(retryRef.current);
      retryRef.current = null;
      show(true);
    };
  }, [overlayRef, guarded, show, again]);

  return useCallback(() => {
    const canvas = overlayRef.current;
    if (!guarded || !canvas || canvas.width === 0 || canvas.height === 0) return;
    const ctx = canvas.getContext('2d');
    const size = `${canvas.width}x${canvas.height}`;
    const holds = ctx !== null && ctx.isContextLost?.() !== true && (heldRef.current === size || holdsPixels(ctx));
    heldRef.current = holds ? size : null;
    show(holds);
    if (holds) return;
    onLost();
    retryRef.current ??= setTimeout(() => {
      retryRef.current = null;
      // A size set anew, even to what it was, asks the browser for the pixels again.
      const { width } = canvas;
      canvas.width = width;
      again();
    }, RETRY_MS);
  }, [overlayRef, guarded, show, again, onLost]);
}
