// ============================================
// useMapControls Hook
// Manages zoom, pan, and coordinate conversions for map canvas
// ============================================

import { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { flushSync } from 'react-dom';
import { cellAt, cellCentre, cellOnMap, type GridFrame } from '@/utils/tokenCentre';
import { gridFrame } from '@/components/campaign/map/layers/types';

interface MapControlsConfig {
  /** Grid size in pixels (e.g., 50 means each grid cell is 50x50 pixels at 1x zoom) */
  gridSize: number;
  /** Map width in grid cells */
  mapWidth: number;
  /** Map height in grid cells */
  mapHeight: number;
  /** The map's grid (utils/tokenCentre.ts); absent means squares from the corner. */
  gridType?: string;
  gridOffsetX?: number;
  gridOffsetY?: number;
  /** Minimum zoom level */
  minZoom?: number;
  /** Maximum zoom level */
  maxZoom?: number;
  /**
   * The view has moved and a frame is due (map/useMovingView.ts). A gesture's
   * steps (drag, wheel, pinch) then stay in `viewRef` until `commitMove` or
   * the view rests. Without it every step sets state at once.
   */
  onMove?: () => void;
}

interface GridCoordinates {
  x: number;
  y: number;
}

interface ScreenCoordinates {
  x: number;
  y: number;
}

interface PanOffset {
  x: number;
  y: number;
}

/** How far past the whole-map fit a filling fit may zoom (fitToScreen). */
const FILL_LIMIT = 3;
/** The zoom buttons and Ctrl/Cmd + and - scale by a tenth: fine steps, the same share at every zoom. */
const BUTTON_STEP = 1.1;
/** A gesture's view rests once it has not moved for this long (ms). */
const REST_MS = 120;

/**
 * The zoom that fits the whole map in the canvas with a 5% margin on each
 * side, or Infinity before the canvas or the map has a size. Mistwarden,
 * 2026-12-04: the zoom floor goes down to it, so a 16,000 pixel map fits.
 */
export function wholeMapFit(
  canvas: { width: number; height: number },
  map: { width: number; height: number; gridSize: number } | null | undefined
): number {
  const fit = map ? Math.min((canvas.width * 0.9) / (map.width * map.gridSize), (canvas.height * 0.9) / (map.height * map.gridSize)) : NaN;
  return fit > 0 && Number.isFinite(fit) ? fit : Infinity;
}

/**
 * The pan that keeps the map point under the screen point `about` where it
 * is when the zoom is multiplied by `ratio`:
 * (about - pan) / zoom = (about - newPan) / newZoom.
 */
function panKeeping(about: ScreenCoordinates, pan: PanOffset, ratio: number): PanOffset {
  return { x: about.x + (pan.x - about.x) * ratio, y: about.y + (pan.y - about.y) * ratio };
}

export function useMapControls(config: MapControlsConfig) {
  const {
    gridSize,
    mapWidth,
    mapHeight,
    minZoom = 0.5,
    maxZoom = 3,
    onMove,
  } = config;
  const { gridType, gridOffsetX, gridOffsetY } = config;
  const frame: GridFrame = useMemo(
    () => gridFrame({ width: mapWidth, height: mapHeight, gridSize, gridType, gridOffsetX, gridOffsetY }),
    [mapWidth, mapHeight, gridSize, gridType, gridOffsetX, gridOffsetY]
  );

  // State
  const [zoom, setZoom] = useState<number>(1);
  const [panOffset, setPanOffset] = useState<PanOffset>({ x: 0, y: 0 });

  // Refs for drag tracking
  const isDraggingRef = useRef(false);
  const dragStartRef = useRef<ScreenCoordinates>({ x: 0, y: 0 });
  const panStartRef = useRef<PanOffset>({ x: 0, y: 0 });

  /**
   * Clamp zoom level to min/max bounds
   */
  const clampZoom = useCallback(
    (value: number): number => {
      return Math.max(minZoom, Math.min(maxZoom, value));
    },
    [minZoom, maxZoom]
  );

  // Zooming out never raises the zoom: the floor rises when the map's
  // uncovered part grows, which leaves the view under it.
  const zoomedTo = useCallback(
    (value: number, current: number) =>
      value <= current ? Math.min(current, clampZoom(value)) : clampZoom(value),
    [clampZoom]
  );

  // The view as it was last set, which every change works from. State only
  // updates on the next render, so two wheel notches before it both read the
  // old zoom and the second undid the first.
  const viewRef = useRef<{ zoom: number; pan: PanOffset }>({ zoom: 1, pan: { x: 0, y: 0 } });
  // Whether a gesture is moving the view, and whether state is behind it.
  const movingRef = useRef(false);
  const behindRef = useRef(false);
  const restTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(restTimerRef.current), []);
  const setView = useCallback((nextZoom: number, nextPan: PanOffset) => {
    clearTimeout(restTimerRef.current);
    movingRef.current = behindRef.current = false;
    viewRef.current = { zoom: nextZoom, pan: nextPan };
    setZoom(nextZoom);
    setPanOffset(nextPan);
    onMove?.();
  }, [onMove]);

  /** The gesture is over, or holds still: state is the view it came to. */
  const settleMove = useCallback(() => {
    if (movingRef.current) setView(viewRef.current.zoom, viewRef.current.pan);
  }, [setView]);

  // A render for every step would cost a fast screen its frames.
  const moveView = useCallback((nextZoom: number, nextPan: PanOffset) => {
    if (!onMove) {
      setView(nextZoom, nextPan);
      return;
    }
    viewRef.current = { zoom: nextZoom, pan: nextPan };
    movingRef.current = behindRef.current = true;
    clearTimeout(restTimerRef.current);
    restTimerRef.current = setTimeout(settleMove, REST_MS);
    onMove();
  }, [onMove, setView, settleMove]);

  /** Render the view a gesture has moved to, now; nothing when state is there. */
  const commitMove = useCallback(() => {
    if (!behindRef.current) return;
    behindRef.current = false;
    flushSync(() => {
      setZoom(viewRef.current.zoom);
      setPanOffset(viewRef.current.pan);
    });
  }, []);

  /**
   * Zoom to `value`, keeping the screen point `about` where it is. Without
   * one the pan is left alone, which zooms about the map's top-left corner.
   */
  const zoomTo = useCallback(
    (value: number, about?: ScreenCoordinates, set = setView) => {
      const { zoom: current, pan } = viewRef.current;
      const next = zoomedTo(value, current);
      if (!about) {
        set(next, pan);
        return;
      }
      set(next, panKeeping(about, pan, next / current));
    },
    [zoomedTo, setView]
  );

  /** Zoom in by a tenth, about `about` (the canvas centre, for the button). */
  const zoomIn = useCallback((about?: ScreenCoordinates) => {
    zoomTo(viewRef.current.zoom * BUTTON_STEP, about);
  }, [zoomTo]);

  /** Zoom out by a tenth, about `about` (the canvas centre, for the button). */
  const zoomOut = useCallback((about?: ScreenCoordinates) => {
    zoomTo(viewRef.current.zoom / BUTTON_STEP, about);
  }, [zoomTo]);

  /**
   * Fit the entire map within the canvas, centered with a small margin.
   * This is the preferred "reset view" for map switches and the Reset button.
   * With `fill` (the compact layout) the map fills the canvas's other side
   * instead, centred, its middle on screen and the rest a pan away: a
   * landscape map fitted to a phone's width was a fifth of its size, its
   * tokens 14 px. At most FILL_LIMIT times the whole-map fit, so a long thin
   * map still shows a third of its length. A filling fit centres on `focus`
   * (map pixels, y from the top; a player's own token) instead of the map's
   * middle, as far as the map's edges allow: a side the map overfills keeps
   * its edges at or past the canvas's, so no more empty space shows than the
   * centred fit has.
   */
  const fitToScreen = useCallback(
    (canvasWidth: number, canvasHeight: number, fill = false, focus?: { x: number; y: number }, at: { x: number; y: number } = { x: 0, y: 0 }) => {
      if (!canvasWidth || !canvasHeight) return;

      const mapWidthPx = mapWidth * gridSize;
      const mapHeightPx = mapHeight * gridSize;
      if (!mapWidthPx || !mapHeightPx) return;

      // Scale down to fit entirely inside the canvas with a 5% margin on each side
      const fitWidth = (canvasWidth * 0.9) / mapWidthPx;
      const fitHeight = (canvasHeight * 0.9) / mapHeightPx;
      const whole = wholeMapFit({ width: canvasWidth, height: canvasHeight }, { width: mapWidth, height: mapHeight, gridSize });
      const fitZoom = clampZoom(fill ? Math.min(Math.max(fitWidth, fitHeight), whole * FILL_LIMIT) : whole);

      // Center the scaled map in the canvas, or the focus where the map overfills it
      const along = (canvas: number, size: number, at: number | undefined) => {
        const centred = (canvas - size * fitZoom) / 2;
        if (!fill || at === undefined || centred >= 0) return centred;
        return Math.min(0, Math.max(canvas - size * fitZoom, canvas / 2 - at * fitZoom));
      };
      const panX = along(canvasWidth, mapWidthPx, focus?.x);
      const panY = along(canvasHeight, mapHeightPx, focus?.y);

      // `at` is where that area begins on the canvas, past what lies over the map.
      setView(fitZoom, { x: at.x + panX, y: at.y + panY });
    },
    [mapWidth, mapHeight, gridSize, clampZoom, setView]
  );

  /** Pan the view by `dx`, `dy` canvas pixels, keeping the zoom. */
  const panBy = useCallback((dx: number, dy: number) => {
    const { zoom: current, pan } = viewRef.current;
    setView(current, { x: pan.x + dx, y: pan.y + dy });
  }, [setView]);

  /** Brings a part of the map (map pixels) into `area` of the canvas, zoomed out where it is too large for it; where all of it is there already nothing moves. */
  const bringIntoView = useCallback((part: { x: number; y: number; width: number; height: number }, area: { x: number; y: number; width: number; height: number }) => {
    const { zoom: current, pan } = viewRef.current;
    const next = clampZoom(Math.min(current, area.width / Math.max(1, part.width), area.height / Math.max(1, part.height)));
    // Zoomed out about the area's middle, then moved only as far as it stands out.
    const along = (at: number, size: number, panned: number, from: number, room: number) => {
      const middle = from + room / 2, start = middle - ((middle - panned) / current) * next + at * next;
      return Math.max(from, Math.min(from + room - size * next, start)) - at * next;
    };
    const moved = { x: along(part.x, part.width, pan.x, area.x, area.width), y: along(part.y, part.height, pan.y, area.y, area.height) };
    if (next === current && Math.hypot(moved.x - pan.x, moved.y - pan.y) < 1) return;
    setView(next, moved);
  }, [clampZoom, setView]);

  /**
   * A wheel event: a trackpad's two-finger scroll (or a mouse wheel) pans
   * the map; a trackpad pinch, which browsers send as a wheel with Ctrl
   * held, or Ctrl/Cmd with the wheel, zooms towards the pointer.
   */
  const handleWheel = useCallback(
    (e: WheelEvent, canvasRect: DOMRect) => {
      e.preventDefault();
      // Lines (a mouse notch is 3) and pages in pixels.
      const unit = e.deltaMode === 1 ? 100 / 3 : e.deltaMode === 2 ? 800 : 1;
      if (!e.ctrlKey && !e.metaKey) {
        const { zoom: current, pan } = viewRef.current;
        moveView(current, { x: pan.x - e.deltaX * unit, y: pan.y - e.deltaY * unit });
        return;
      }
      // A pinch's small deltas zoom a little each, continuously; a mouse
      // notch (100 px) is capped near a button's step.
      const step = Math.max(-0.1, Math.min(0.1, -e.deltaY * unit / 100));
      // Zoom towards the cursor: the world coordinate under the mouse stays fixed.
      zoomTo(viewRef.current.zoom * Math.exp(step), { x: e.clientX - canvasRect.left, y: e.clientY - canvasRect.top }, moveView);
    },
    [zoomTo, moveView]
  );

  // The zoom a two-finger pinch began at, which each step of it scales.
  const pinchZoomRef = useRef(1);

  /** A pinch begins: its scale is measured from the zoom now. */
  const pinchStart = useCallback(() => {
    pinchZoomRef.current = viewRef.current.zoom;
  }, []);

  /** A step of Safari's trackpad pinch (a GestureEvent's scale since it began), about `about`. */
  const gestureBy = useCallback((scale: number, about: ScreenCoordinates) => {
    zoomTo(pinchZoomRef.current * scale, about, moveView);
  }, [zoomTo, moveView]);

  /**
   * A step of a pinch: the pan follows the fingers' centre by `dx`, `dy`, then
   * the zoom becomes the pinch's starting zoom times `scale`, about `centre`,
   * clamped as the wheel's is. Moving the pan first keeps the map under the
   * fingers; zooming about the new centre first would drift by the centre's
   * move times the change in zoom. All in canvas pixels.
   */
  const pinchBy = useCallback(
    (scale: number, centre: ScreenCoordinates, dx: number, dy: number) => {
      const { zoom: current, pan } = viewRef.current;
      const next = zoomedTo(pinchZoomRef.current * scale, current);
      moveView(next, panKeeping(centre, { x: pan.x + dx, y: pan.y + dy }, next / current));
    },
    [zoomedTo, moveView]
  );

  /**
   * Start dragging (pan) from a pointer's page position
   */
  const startDrag = useCallback(
    (e: { clientX: number; clientY: number }) => {
      isDraggingRef.current = true;
      dragStartRef.current = { x: e.clientX, y: e.clientY };
      panStartRef.current = { ...viewRef.current.pan };
    },
    []
  );

  /**
   * Handle drag movement (pan)
   */
  const handleDrag = useCallback((e: { clientX: number; clientY: number }) => {
    if (!isDraggingRef.current) return;

    const deltaX = e.clientX - dragStartRef.current.x;
    const deltaY = e.clientY - dragStartRef.current.y;

    moveView(viewRef.current.zoom, {
      x: panStartRef.current.x + deltaX,
      y: panStartRef.current.y + deltaY,
    });
  }, [moveView]);

  /**
   * Stop dragging (pan)
   */
  const stopDrag = useCallback(() => {
    isDraggingRef.current = false;
    settleMove();
  }, [settleMove]);

  /**
   * Convert screen coordinates to grid coordinates
   * Screen coords = mouse position on canvas
   * Grid coords = grid cell position (0,0 = bottom-left, the usual VTT convention)
   */
  const screenToGrid = useCallback(
    (screen: ScreenCoordinates): GridCoordinates => {
      // Remove pan offset and zoom to get world coordinates, of the view now on screen
      const { zoom: shown, pan } = viewRef.current;
      const worldX = (screen.x - pan.x) / shown;
      const worldY = (screen.y - pan.y) / shown;

      // The cell under that point, y counted from the bottom (the usual VTT
      // convention): a square, or the hex whose centre is nearest.
      return cellAt({ x: worldX, y: worldY }, frame);
    },
    [frame]
  );

  /**
   * Convert grid coordinates to screen coordinates
   * Grid coords = grid cell position (0,0 = bottom-left)
   * Screen coords = top-left pixel position on canvas (accounting for zoom and pan)
   */
  const gridToScreen = useCallback(
    (grid: GridCoordinates): ScreenCoordinates => {
      // The top-left corner of the cell's box: its centre less half a cell
      const centre = cellCentre(grid, frame);
      const worldX = centre.x - gridSize / 2;
      const worldY = centre.y - gridSize / 2;

      // Apply zoom and pan to get screen coordinates
      const screenX = worldX * zoom + panOffset.x;
      const screenY = worldY * zoom + panOffset.y;

      return { x: screenX, y: screenY };
    },
    [zoom, panOffset, gridSize, frame]
  );

  /**
   * Check if grid coordinates are within map bounds
   */
  const isWithinBounds = useCallback(
    (grid: GridCoordinates): boolean => cellOnMap(grid, frame),
    [frame]
  );

  /**
   * Get current scaled grid size (accounting for zoom)
   */
  const getScaledGridSize = useCallback((): number => {
    return gridSize * zoom;
  }, [gridSize, zoom]);

  return {
    // State, and the view on screen, which state is behind while a gesture moves it
    zoom,
    panOffset,
    viewRef,
    movingRef,
    isDragging: isDraggingRef.current,

    // Zoom controls
    zoomIn,
    zoomOut,
    fitToScreen,
    setView,
    bringIntoView,

    // Pan controls
    panBy,
    startDrag,
    handleDrag,
    stopDrag,

    // Coordinate conversion
    screenToGrid,
    gridToScreen,
    isWithinBounds,
    getScaledGridSize,

    // Event handlers
    handleWheel,
    pinchStart,
    pinchBy,
    gestureBy,
    commitMove,
    settleMove,

    // Bounds
    minZoom,
    maxZoom,
  };
}
