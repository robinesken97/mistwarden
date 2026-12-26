// ============================================
// The map moved without drawing it again.
//
// The three canvases are drawn a margin larger than the map's box. While the
// view moves, each one is only shifted and scaled (a CSS transform, which the
// browser's compositor does), and drawn again when its margin runs low, the
// zoom has gone too far for its pixels, or the view rests. Then one canvas a
// frame, so no single frame carries all three; each is placed by the view it
// was drawn at, so they lie on each other all the same.
//
// A canvas that no longer covers the map's box is drawn in the same frame,
// whatever else is: a player's fog and darkness lie on the top one, and must
// never leave a strip of the ones below in view. New data marks its canvas
// dirty (useRenderLoop.ts) and is drawn at once, moving or not.
// ============================================

import { useCallback, useLayoutEffect, useMemo, useRef, type RefObject } from 'react';
import { MAX_BACKING_PIXELS, sizeBackingStore } from './layerCanvas';
import type { MapLayer } from './useRenderLoop';

export interface MapView { zoom: number; pan: { x: number; y: number } }
interface Size { width: number; height: number }
interface Point { x: number; y: number }

const LAYERS: readonly MapLayer[] = ['terrain', 'tokens', 'overlay'];
/** How much larger than the map's box a canvas is drawn, on each side of it together. */
const GROWTH = 1.5;
/** How far a drawn canvas is scaled before it is drawn again: its text and rings keep their size on screen. */
const MAX_SCALE = 1.2;

/**
 * What all the view-sized canvases of a map may hold together on a touch
 * screen, in map boxes: 90 MB on an iPhone, 200 on a large iPad. Safari there
 * blanks or refuses canvases past a total of its own, and seven of them, one
 * box each, were in use before they had a margin.
 */
const TOUCH_BOXES = 8.9;

/** How many canvases of the view's size a map has at once (canvasMargin's `canvases`), and whether the touch budget holds for them. */
export interface CanvasBudget { canvases: number; touch: boolean }

/** The margin on each side in CSS pixels, whole canvas pixels, within what one canvas may hold and, on a touch screen, what all may. */
export function canvasMargin({ width, height }: Size, dpr: number, { canvases, touch }: CanvasBudget): Point {
  const area = width * height * dpr * dpr;
  if (!(area > 0)) return { x: 0, y: 0 };
  const boxes = Math.min(MAX_BACKING_PIXELS / area, touch ? TOUCH_BOXES / canvases : Infinity);
  const share = Math.max(0, Math.min(GROWTH, Math.sqrt(boxes)) - 1) / 2;
  return { x: Math.floor(width * dpr * share) / dpr, y: Math.floor(height * dpr * share) / dpr };
}

/** The bytes all of a map's view-sized canvases hold together. The lighting's canvases, which are the map's size, and the picture come on top. */
export function canvasMemory(size: Size, dpr: number, budget: CanvasBudget): number {
  const margin = canvasMargin(size, dpr, budget);
  return budget.canvases * 4 * (size.width + 2 * margin.x) * (size.height + 2 * margin.y) * dpr * dpr;
}

/** Where a canvas drawn at `drawn` lies when the view is `live`: scaled about its corner, then shifted, by whole screen pixels where it is not scaled. */
export function canvasShift(live: MapView, drawn: MapView, margin: Point, dpr: number): Point & { scale: number } {
  const scale = live.zoom / drawn.zoom;
  const along = (to: number, from: number, m: number) => {
    const shift = to + m - scale * (from + m);
    return scale === 1 ? Math.round(shift * dpr) / dpr : shift;
  };
  return { x: along(live.pan.x, drawn.pan.x, margin.x), y: along(live.pan.y, drawn.pan.y, margin.y), scale };
}

/** The part of the margin left on the side with the least: 1 as drawn, under 0 where the canvas no longer covers the map's box. */
export function marginLeft(live: MapView, drawn: MapView, size: Size, margin: Point, dpr: number): number {
  if (sameView(live, drawn)) return 1;
  if (!(margin.x > 0 && margin.y > 0)) return -1;
  const { x, y, scale } = canvasShift(live, drawn, margin, dpr);
  const along = (shift: number, m: number, length: number) =>
    Math.min(m - shift, shift - m + scale * (length + 2 * m) - length) / m;
  return Math.min(along(x, margin.x, size.width), along(y, margin.y, size.height));
}

const sameView = (a: MapView, b: MapView) => a.zoom === b.zoom && a.pan.x === b.pan.x && a.pan.y === b.pan.y;

interface MovingViewArgs {
  canvases: Record<MapLayer, RefObject<HTMLCanvasElement | null>>;
  size: Size;
  dpr: number;
  budget: CanvasBudget;
  /** useMapControls: the view now, whether a gesture is moving it, and the render that brings the page's own parts to it. */
  controls: { viewRef: RefObject<MapView>; movingRef: RefObject<boolean>; commitMove: () => void };
  /** Whether something of the page stands at a point of the map, and follows every step. */
  anchoredRef: RefObject<boolean>;
  markDirty: (...layers: MapLayer[]) => void;
}

export function useMovingView({ canvases, size, dpr, budget: { canvases: count, touch }, controls, anchoredRef, markDirty }: MovingViewArgs) {
  const { viewRef, movingRef, commitMove } = controls;
  const margin = useMemo(() => canvasMargin(size, dpr, { canvases: count, touch }), [size, dpr, count, touch]);
  // The view the canvases are drawn at, and the one each was last drawn at.
  const paintRef = useRef<MapView>(viewRef.current);
  const drawnRef = useRef<Partial<Record<MapLayer, MapView>>>({});
  const canvasesRef = useRef(canvases);

  const place = useCallback((layer: MapLayer, drawn: MapView) => {
    const canvas = canvasesRef.current[layer].current;
    if (!canvas) return;
    const { x, y, scale } = canvasShift(viewRef.current, drawn, margin, dpr);
    const transform = `translate(${x}px, ${y}px) scale(${scale})`;
    if (canvas.style.transform !== transform) canvas.style.transform = transform;
  }, [viewRef, margin, dpr]);

  /**
   * Size the three canvases and lay each out by its margin. Done here, after
   * React has written the page and before the browser paints, since assigning
   * a canvas's size clears it; a change draws every one of them.
   */
  useLayoutEffect(() => {
    let changed = false;
    for (const layer of LAYERS) {
      const canvas = canvasesRef.current[layer].current;
      if (!canvas) continue;
      if (sizeBackingStore(canvas, size.width + 2 * margin.x, size.height + 2 * margin.y, dpr)) changed = true;
      canvas.style.left = `${-margin.x}px`;
      canvas.style.top = `${-margin.y}px`;
      // The corner canvasShift counts from; CSS scales about the middle otherwise.
      canvas.style.transformOrigin = '0 0';
    }
    if (!changed) return;
    drawnRef.current = {};
    markDirty(...LAYERS);
  }, [size, margin, dpr, markDirty]);

  /** Before a frame draws: move the canvases, and mark those whose turn it is. Answers whether some are left for the next frame. */
  const beforeDraw = useCallback((dirty: Record<MapLayer, boolean>): boolean => {
    const live = viewRef.current;
    const left = (view: MapView | undefined) => (view ? marginLeft(live, view, size, margin, dpr) : -1);
    const behind = () => LAYERS.filter((layer) => drawnRef.current[layer] !== paintRef.current);
    const worn = () => {
      const scale = live.zoom / paintRef.current.zoom;
      return left(paintRef.current) < 0.5 || scale > MAX_SCALE || scale < 1 / MAX_SCALE;
    };
    // A new view waits until every canvas has had its turn at the last one: with a zoom key held the
    // view rests at another step each frame, and the later canvases would never be drawn.
    const repaint = !sameView(live, paintRef.current)
      && (left(paintRef.current) < 0 || (behind().length === 0 && (!movingRef.current || worn())));
    if (repaint) paintRef.current = live;
    if (repaint || anchoredRef.current) commitMove();

    const stale = behind();
    stale.forEach((layer, i) => { if (i === 0 || left(drawnRef.current[layer]) < 0) dirty[layer] = true; });
    // The top canvas copies from the two below it, pixel for pixel.
    if (dirty.overlay) for (const layer of stale) dirty[layer] = true;
    for (const layer of LAYERS) {
      const drawn = drawnRef.current[layer];
      if (drawn && !dirty[layer]) place(layer, drawn);
    }
    return stale.some((layer) => !dirty[layer]) || (!movingRef.current && !sameView(live, paintRef.current));
  }, [viewRef, movingRef, commitMove, size, margin, dpr, anchoredRef, place]);

  /** A canvas is about to be drawn: at the paint view, and laid out by it. */
  const willDraw = useCallback((layer: MapLayer) => {
    drawnRef.current[layer] = paintRef.current;
    place(layer, paintRef.current);
  }, [place]);

  /** The view to draw at, its pan from the canvas's corner, and the part of the map that is on the canvas. */
  const paintView = useCallback(() => {
    const { zoom, pan } = paintRef.current;
    const panOffset = { x: pan.x + margin.x, y: pan.y + margin.y };
    const visible = size.width > 0 && size.height > 0
      ? {
        minX: -panOffset.x / zoom,
        minY: -panOffset.y / zoom,
        maxX: (size.width + 2 * margin.x - panOffset.x) / zoom,
        maxY: (size.height + 2 * margin.y - panOffset.y) / zoom,
      }
      : null;
    return { zoom, panOffset, visible };
  }, [size, margin]);

  return { margin, beforeDraw, willDraw, paintView };
}
