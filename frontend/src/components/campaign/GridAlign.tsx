// Added for Mistwarden on 2026-12-12.
// ============================================
// GridAlign
// Align on map: the whole dialog body shows the map's picture at its own
// pixels or larger, to lay the drawn grid on the grid printed on it. The GM
// taps the centre of one cell and of another a known number of cells away
// along a line of cells; the pitch, the offsets, the frame and the picture's
// size follow (utils/gridCalibration.ts) and the drawn grid shows in magenta
// at full strength over the picture. Both points stay draggable, and the
// buttons nudge the offset and the pitch.
//
// Drag pans, a pinch or the wheel zooms, a tap places the next point.
// ============================================

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Loader2, Minus, Plus } from 'lucide-react';
import { Button } from '@/components/ui';
import ChoiceSegments, { SEGMENT_BUTTON, SEGMENT_OFF, SEGMENT_ON, SEGMENT_TRACK } from '@/components/ui/ChoiceSegments';
import { Hint } from '@/components/ui/Block';
import { cn } from '@/utils/cn';
import type { GridType } from '@/utils/tokenCentre';
import { calibrate, nudgePitch, nudgePoints, type Calibration, type Point } from '@/utils/gridCalibration';
import { effectiveDpr } from './map/layerCanvas';
import { drawGrid } from './map/layers/drawGrid';
import { holdsLittle, pictureAddress } from './map/mapPictureLevel';

export interface AlignResult extends Calibration {
  gridType: GridType;
}

interface View { k: number; tx: number; ty: number }

const GRID_COLOUR = '#ff00ff';
const MAX_SCALE = 8;
const HIT = 24;
const OFFSET_STEPS = [0.5, 5] as const;
const PITCH_STEP = 0.05;
const TYPES: readonly (readonly [GridType, string])[] = [['square', 'Squares'], ['hexPointy', 'Pointy hex'], ['hexFlat', 'Flat hex']];

/** Where the picture's edge goes along one axis: centred where it is smaller than the box, else not past the box's edges. */
const placeAxis = (t: number, extent: number, box: number) => (extent <= box ? (box - extent) / 2 : Math.min(0, Math.max(box - extent, t)));

/** Text trimmed to its cap height, so it centres in a button (Safari 17 falls back to the line box). */
const Cap = ({ children }: { children: React.ReactNode }) => <span className="[text-box:trim-both_cap_alphabetic]">{children}</span>;

const NUDGE_BUTTON = 'inline-flex size-11 shrink-0 items-center justify-center rounded-lg border border-ink/20 text-ink hover:bg-warm-amber/10 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand';

export default function GridAlign({
  imageUrl,
  gridType: initialType,
  cellsAcross,
  onApply,
  onCancel,
}: {
  /** The map picture's address (its stored one, without a size). */
  imageUrl: string;
  gridType: GridType;
  /** How many cells of the grid now set the picture spans across, to guess how many cells apart the two points are. */
  cellsAcross: number | null;
  onApply: (result: AlignResult) => void;
  onCancel: () => void;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [failed, setFailed] = useState(false);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState<View | null>(null);
  const [gridType, setGridType] = useState<GridType>(initialType);
  const [points, setPoints] = useState<Point[]>([]);
  const [cells, setCells] = useState(1);
  const cellsTyped = useRef(false);
  const [step, setStep] = useState<(typeof OFFSET_STEPS)[number]>(OFFSET_STEPS[0]);
  // The pink grid can be put away to see the printed one bare.
  const [overlay, setOverlay] = useState(true);
  const dpr = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1;

  // The picture, whole on a device that holds it, else the 8192 copy; only ratios matter after that.
  useEffect(() => {
    const img = new Image();
    let cancelled = false;
    img.onload = () => { if (!cancelled) setImage(img); };
    img.onerror = () => { if (!cancelled) setFailed(true); };
    img.src = pictureAddress(imageUrl, holdsLittle() ? 8192 : 'full');
    return () => { cancelled = true; img.onload = null; img.onerror = null; };
  }, [imageUrl]);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const imgW = image?.naturalWidth ?? 0;
  const imgH = image?.naturalHeight ?? 0;
  const fit = imgW > 0 && size.w > 0 ? Math.min(size.w / imgW, size.h / imgH) : 0;

  // Fit the picture once both it and the box are known.
  useEffect(() => {
    if (fit > 0 && view === null) setView({ k: fit, tx: (size.w - imgW * fit) / 2, ty: (size.h - imgH * fit) / 2 });
  }, [fit, view, size.w, size.h, imgW, imgH]);

  // A box that changes size (a phone turned, the window dragged) keeps the picture in it.
  useEffect(() => {
    setView((v) => {
      if (!v || fit <= 0) return v;
      const k = Math.max(v.k, fit);
      return { k, tx: placeAxis(v.tx, imgW * k, size.w), ty: placeAxis(v.ty, imgH * k, size.h) };
    });
  }, [fit, imgW, imgH, size.w, size.h]);

  const calibration = useMemo(
    () => (points.length === 2 && image ? calibrate({ gridType, imageWidth: imgW, imageHeight: imgH, first: points[0], second: points[1], cells }) : null),
    [points, image, imgW, imgH, gridType, cells],
  );

  // The two points far enough apart, as many cells as the grid now set would make of them.
  const dist = points.length === 2 ? Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y) : 0;
  const guessPitch = cellsAcross && cellsAcross > 0 && imgW > 0 ? imgW / cellsAcross : null;
  useEffect(() => {
    if (cellsTyped.current || !(dist > 0)) return;
    setCells(guessPitch ? Math.max(1, Math.round(dist / guessPitch)) : 1);
  }, [dist, guessPitch]);

  // ── Drawing ──────────────────────────────────────────────────────────────
  const scale = effectiveDpr(dpr, size.w, size.h);
  useEffect(() => {
    const c = canvas.current;
    if (!c || !view || !image) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.fillStyle = '#2b2622';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.setTransform(scale * view.k, 0, 0, scale * view.k, scale * view.tx, scale * view.ty);
    ctx.imageSmoothingEnabled = view.k < 2;
    ctx.drawImage(image, 0, 0);
    if (calibration && overlay) {
      // The grid lives in map pixels; a picture pixel is `s` of them.
      const s = calibration.gridSize / calibration.pitch;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, imgW, imgH); // only over the picture: the frame's last cells reach past it
      ctx.clip();
      ctx.scale(1 / s, 1 / s);
      const visible = {
        minX: (-view.tx / view.k) * s, minY: (-view.ty / view.k) * s,
        maxX: ((size.w - view.tx) / view.k) * s, maxY: ((size.h - view.ty) / view.k) * s,
      };
      drawGrid(ctx, { color: GRID_COLOUR, opacity: 1, lineWidth: 1, visible }, {
        zoom: view.k / s, panOffset: { x: 0, y: 0 }, gridSize: calibration.gridSize, mapWidth: calibration.width, mapHeight: calibration.height,
        gridType, gridOffsetX: calibration.gridOffsetX, gridOffsetY: calibration.gridOffsetY,
      });
      ctx.restore();
    }
    // The points, a ring and a cross at the centre, sized for a finger.
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    points.forEach((p, i) => {
      const x = view.tx + p.x * view.k;
      const y = view.ty + p.y * view.k;
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(x, y, 14, 0, Math.PI * 2); ctx.stroke();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#00b4ff';
      ctx.beginPath(); ctx.arc(x, y, 14, 0, Math.PI * 2);
      ctx.moveTo(x - 20, y); ctx.lineTo(x + 20, y); ctx.moveTo(x, y - 20); ctx.lineTo(x, y + 20);
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 13px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(String(i + 1), x + 18, y - 14);
    });
  }, [view, image, calibration, overlay, points, gridType, scale, size.w, size.h, imgW, imgH]);

  // ── Pan, zoom, points ────────────────────────────────────────────────────
  // The picture never leaves the box: it is centred where it is smaller than the box, and its edges stop at the box's where it is larger.
  const keepInBox = useCallback((v: View): View => {
    return { k: v.k, tx: placeAxis(v.tx, imgW * v.k, size.w), ty: placeAxis(v.ty, imgH * v.k, size.h) };
  }, [imgW, imgH, size.w, size.h]);
  const zoomAt = useCallback((v: View, k: number, sx: number, sy: number): View => {
    const next = Math.min(MAX_SCALE, Math.max(fit, k));
    const px = (sx - v.tx) / v.k;
    const py = (sy - v.ty) / v.k;
    return keepInBox({ k: next, tx: sx - px * next, ty: sy - py * next });
  }, [fit, keepInBox]);

  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<
    | { kind: 'pan'; moved: number }
    | { kind: 'drag'; index: number }
    | { kind: 'pinch'; dist: number; view: View; cx: number; cy: number }
    | null
  >(null);
  const viewRef = useRef(view);
  viewRef.current = view;
  const pointsRef = useRef(points);
  pointsRef.current = points;

  const local = (e: { clientX: number; clientY: number }) => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const toPicture = (p: { x: number; y: number }, v: View): Point => ({ x: (p.x - v.tx) / v.k, y: (p.y - v.ty) / v.k });

  const onPointerDown = (e: React.PointerEvent) => {
    const v = viewRef.current;
    if (!v) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const at = local(e);
    pointers.current.set(e.pointerId, at);
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      gesture.current = { kind: 'pinch', dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, view: v, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
      return;
    }
    const hit = pointsRef.current.findIndex((p) => Math.hypot(v.tx + p.x * v.k - at.x, v.ty + p.y * v.k - at.y) <= HIT);
    gesture.current = hit >= 0 ? { kind: 'drag', index: hit } : { kind: 'pan', moved: 0 };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const g = gesture.current;
    const before = pointers.current.get(e.pointerId);
    if (!g || !before || !viewRef.current) return;
    const at = local(e);
    pointers.current.set(e.pointerId, at);
    if (g.kind === 'pinch' && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const cx = (a.x + b.x) / 2;
      const cy = (a.y + b.y) / 2;
      const zoomed = zoomAt(g.view, g.view.k * (d / g.dist), g.cx, g.cy);
      setView(keepInBox({ ...zoomed, tx: zoomed.tx + (cx - g.cx), ty: zoomed.ty + (cy - g.cy) }));
    } else if (g.kind === 'drag') {
      const p = toPicture(at, viewRef.current);
      setPoints((list) => list.map((q, i) => (i === g.index ? p : q)));
    } else if (g.kind === 'pan') {
      g.moved += Math.abs(at.x - before.x) + Math.abs(at.y - before.y);
      setView((v) => (v ? keepInBox({ ...v, tx: v.tx + at.x - before.x, ty: v.ty + at.y - before.y }) : v));
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const g = gesture.current;
    pointers.current.delete(e.pointerId);
    if (pointers.current.size > 0) {
      // One finger of a pinch lifted: the other carries on as a pan.
      gesture.current = { kind: 'pan', moved: 99 };
      return;
    }
    gesture.current = null;
    // A tap that dragged nothing places the next point.
    const v = viewRef.current;
    if (g?.kind === 'pan' && g.moved < 8 && v) {
      const p = toPicture(local(e), v);
      if (p.x >= 0 && p.y >= 0 && p.x <= imgW && p.y <= imgH) setPoints((list) => (list.length < 2 ? [...list, p] : list));
    }
  };

  // The wheel zooms around the pointer; a trackpad pinch arrives as a wheel with ctrl held.
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = c.getBoundingClientRect();
      const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015));
      setView((v) => (v ? zoomAt(v, v.k * factor, e.clientX - r.left, e.clientY - r.top) : v));
    };
    c.addEventListener('wheel', onWheel, { passive: false });
    return () => c.removeEventListener('wheel', onWheel);
  }, [zoomAt, image]);

  // ── Nudges: both points move together for the offset, the second alone for the pitch ──
  const s = calibration ? calibration.gridSize / calibration.pitch : 1;
  const nudgeOffset = (dx: number, dy: number, amount = step) => {
    setPoints((list) => {
      if (list.length < 2) return list;
      const moved = nudgePoints(list[0], list[1], (dx * amount) / s, (dy * amount) / s);
      return [moved.first, moved.second];
    });
  };
  const nudgeSize = (sign: 1 | -1) => {
    setPoints((list) => (list.length < 2 ? list : [list[0], nudgePitch(list[0], list[1], cells, (sign * PITCH_STEP) / s)]));
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!d || !calibration) return;
    e.preventDefault();
    nudgeOffset(d[0], d[1], e.shiftKey ? 5 : 0.5);
  };

  const ready = calibration !== null;
  const hint = !image ? '' : points.length === 0
    ? 'Tap the centre of one cell.'
    : points.length === 1
      ? 'Now tap another cell in the same line, far from the first.'
      : 'Nudge or drag until the pink grid sits on the printed one.';

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <ChoiceSegments label="Grid type" hideLabel value={gridType} options={TYPES} onChange={setGridType} />
      <div className="flex items-center justify-between gap-3">
        <label className="flex items-center gap-2 text-sm text-ink-muted">
          <Cap>Cells apart</Cap>
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={500}
            value={cells}
            onChange={(e) => {
              cellsTyped.current = true;
              setCells(Math.max(1, Math.min(500, Math.round(Number(e.target.value)) || 1)));
            }}
            className="input-field w-20"
            aria-label="Cells between the two points"
          />
        </label>
        <Button
          type="button"
          variant="secondary"
          onClick={() => { setPoints([]); cellsTyped.current = false; setCells(1); }}
          disabled={points.length === 0}
        >
          <Cap>Clear points</Cap>
        </Button>
      </div>
      {/* The live region keeps its place when the line is empty (a one-line Hint is 1cap of its 14 px high, as nothing is). */}
      <div className="flow-root min-h-[1cap] text-sm" aria-live="polite">{hint && <Hint>{hint}</Hint>}</div>

      <div ref={wrap} className="relative min-h-48 flex-1 overflow-hidden rounded-lg border border-ink/20 bg-ink/10">
        {!image && !failed && (
          <div className="absolute inset-0 flex items-center justify-center gap-2 text-sm text-ink-muted">
            <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Loading the picture
          </div>
        )}
        {failed && <div role="alert" className="absolute inset-0 flex items-center justify-center p-4 text-center text-sm text-danger-ink">The picture could not be loaded.</div>}
        <canvas
          ref={canvas}
          width={Math.max(1, Math.floor(size.w * scale))}
          height={Math.max(1, Math.floor(size.h * scale))}
          style={{ width: size.w, height: size.h, touchAction: 'none' }}
          className={cn('block outline-none focus-visible:ring-2 focus-visible:ring-brand', !image && 'invisible')}
          role="img"
          aria-label="Map picture. Drag to move, pinch or scroll to zoom, tap to place a point."
          tabIndex={0}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onKeyDown={onKeyDown}
          data-testid="grid-align-canvas"
          // The view and the picture's size, for a test that places a point to the subpixel.
          data-view={view ? `${view.k} ${view.tx} ${view.ty} ${imgW} ${imgH}` : undefined}
        />
      </div>

      <div className="flex flex-col gap-3" role="group" aria-label="Fine tune">
        <div className="flex items-center gap-3">
        <div className="flex items-center gap-1" role="group" aria-label="Move the grid">
          <button type="button" className={NUDGE_BUTTON} disabled={!ready} aria-label="Grid left" onClick={() => nudgeOffset(-1, 0)}><ArrowLeft className="size-4" aria-hidden="true" /></button>
          <button type="button" className={NUDGE_BUTTON} disabled={!ready} aria-label="Grid up" onClick={() => nudgeOffset(0, -1)}><ArrowUp className="size-4" aria-hidden="true" /></button>
          <button type="button" className={NUDGE_BUTTON} disabled={!ready} aria-label="Grid down" onClick={() => nudgeOffset(0, 1)}><ArrowDown className="size-4" aria-hidden="true" /></button>
          <button type="button" className={NUDGE_BUTTON} disabled={!ready} aria-label="Grid right" onClick={() => nudgeOffset(1, 0)}><ArrowRight className="size-4" aria-hidden="true" /></button>
        </div>
        <div className={cn('grid grid-cols-2', SEGMENT_TRACK)} role="group" aria-label="Move by">
          {OFFSET_STEPS.map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={step === v}
              onClick={() => setStep(v)}
              className={cn(SEGMENT_BUTTON, 'whitespace-nowrap', step === v ? SEGMENT_ON : SEGMENT_OFF)}
            >
              <Cap>{v} px</Cap>
            </button>
          ))}
        </div>
        </div>
        <div className="flex items-center gap-3">
        <div className="flex items-center gap-1" role="group" aria-label="Grid size">
          <button type="button" className={NUDGE_BUTTON} disabled={!ready} aria-label="Smaller by 0.05 px" onClick={() => nudgeSize(-1)}><Minus className="size-4" aria-hidden="true" /></button>
          <span className="w-16 text-center text-sm text-ink-muted"><Cap>0.05 px</Cap></span>
          <button type="button" className={NUDGE_BUTTON} disabled={!ready} aria-label="Larger by 0.05 px" onClick={() => nudgeSize(1)}><Plus className="size-4" aria-hidden="true" /></button>
        </div>
        <button
          type="button"
          aria-pressed={overlay}
          disabled={!calibration}
          onClick={() => setOverlay((on) => !on)}
          className={cn(
            'inline-flex h-11 items-center justify-center rounded-lg border px-3 text-sm disabled:cursor-not-allowed disabled:opacity-50',
            overlay ? 'border-brand bg-brand/15 font-semibold text-brand-ink' : 'border-ink/20 text-ink-muted',
          )}
        >
          <Cap>{overlay ? 'Overlay on' : 'Overlay off'}</Cap>
        </button>
        </div>
      </div>

      <dl className="grid grid-cols-4 gap-x-2 text-sm" aria-label="The grid found">
        {[
          ['Grid size', calibration ? `${calibration.gridSize} px` : '-'],
          ['Offset X', calibration ? `${calibration.gridOffsetX} px` : '-'],
          ['Offset Y', calibration ? `${calibration.gridOffsetY} px` : '-'],
          ['Cells', calibration ? `${calibration.width} × ${calibration.height}` : '-'],
        ].map(([name, value]) => (
          <div key={name} className="flex min-w-0 flex-col">
            <dt className="truncate text-sm text-ink-muted">{name}</dt>
            <dd className="whitespace-nowrap font-semibold tabular-nums text-ink">{value}</dd>
          </div>
        ))}
      </dl>
      {calibration && calibration.offAxis > 5 && (
        <p role="alert" className="text-sm text-warning-ink">
          The second point is {Math.round(calibration.offAxis)} degrees off a line of cells. Pick a cell straight along a row.
        </p>
      )}

      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onCancel}><Cap>Cancel</Cap></Button>
        <Button type="button" disabled={!ready} onClick={() => calibration && onApply({ ...calibration, gridType })}><Cap>Use this grid</Cap></Button>
      </div>
    </div>
  );
}
