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
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Loader2 } from 'lucide-react';
import { BlockRow, Hint } from '@/components/ui/Block';
import { OnOff } from '@/components/ui/SettingsBlocks';
import { scrollFade, useScrollMore } from '@/components/ui/ScrollCue';
import { cn } from '@/utils/cn';
import { ButtonRow, CardButton, CardSelect, GroupHeading, Seg } from './map/cardParts';
import type { GridType } from '@/utils/tokenCentre';
import { calibrate, nudgePitch, nudgePoints, placeAxis, reframe, type Calibration, type Point } from '@/utils/gridCalibration';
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
const TYPES: { value: GridType; label: string }[] = [{ value: 'square', label: 'Squares' }, { value: 'hexPointy', label: 'Pointy hex' }, { value: 'hexFlat', label: 'Flat hex' }];
const NUDGES = [['Grid left', -1, 0, ChevronLeft], ['Grid up', 0, -1, ChevronUp], ['Grid down', 0, 1, ChevronDown], ['Grid right', 1, 0, ChevronRight]] as const;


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
  const { ref: scrollCue, more } = useScrollMore<HTMLDivElement>(undefined, 'y');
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

  // A box that changes size (the fine tune appearing, a phone turned, the window dragged) keeps the picture in view.
  const box = useRef({ w: 0, h: 0, fit: 0 });
  useEffect(() => {
    const was = box.current;
    const now = { w: size.w, h: size.h, fit };
    box.current = now;
    setView((v) => (!v || fit <= 0 ? v : reframe(v, was, now, imgW, imgH)));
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
    <div className="fields-mid flex min-h-0 flex-1 flex-col gap-u12">
      <div ref={scrollCue} className={cn('flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain', scrollFade(more, { axis: 'y' }))}>
        <div className="flex shrink-0 flex-col gap-u12">
          <Seg label="Grid type" options={TYPES} value={gridType} onChange={(type) => type && setGridType(type)} />
        </div>
        <div ref={wrap} className="relative mt-u24 min-h-[17.5rem] flex-1 overflow-hidden short:min-h-48 rounded-[10px] bg-fill">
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
        {/* The live region keeps its place when the line is empty (a one-line Hint is 1cap of its 14 px high, as nothing is). */}
        <div className="mt-u12 flow-root min-h-[1cap] shrink-0 text-center text-sm" aria-live="polite">{hint && <Hint>{hint}</Hint>}</div>
        <div className="shrink-0">
          <BlockRow label="Cells apart">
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
              className="input-field input-field-number w-20 text-center"
              aria-label="Cells between the two points"
              title="How many cells lie between the two points."
            />
          </BlockRow>
        </div>
        <div className="grid shrink-0">
          <CardButton onClick={() => { setPoints([]); cellsTyped.current = false; setCells(1); }} disabled={points.length === 0}>Clear points</CardButton>
        </div>

        {/* Nothing to tune before both points are set. */}
        {calibration && (
          <div className="flex shrink-0 flex-col" role="group" aria-label="Fine tune">
            <GroupHeading>Fine tune</GroupHeading>
            <div className="-mt-u16 pb-u8">
              <CardSelect label="Move by" title="0.5 px or 5 px." value={String(step)} onChange={(v) => setStep(OFFSET_STEPS.find((o) => String(o) === v) ?? OFFSET_STEPS[0])}>
                {OFFSET_STEPS.map((v) => <option key={v} value={v}>{v} px</option>)}
              </CardSelect>
            </div>
            <div className="grid grid-cols-4 gap-u8" role="group" aria-label="Move the grid">
              {NUDGES.map(([label, dx, dy, Arrow]) => (
                <CardButton key={label} label={label} onClick={() => nudgeOffset(dx, dy)}><Arrow className="mx-auto size-5" aria-hidden="true" /></CardButton>
              ))}
            </div>
            <div className="mt-u8 grid grid-cols-2 gap-u8" role="group" aria-label="Grid size">
              <CardButton label="Smaller by 0.05 px" onClick={() => nudgeSize(-1)}>Smaller by 0.05</CardButton>
              <CardButton label="Larger by 0.05 px" onClick={() => nudgeSize(1)}>Larger by 0.05</CardButton>
            </div>
            <div className="pt-u12">
              <BlockRow label="Overlay" hint="The pink grid over the picture.">
                <OnOff label="Overlay" checked={overlay} onChange={setOverlay} />
              </BlockRow>
            </div>
          </div>
        )}

        {calibration && (
          <dl className="mt-u12 grid shrink-0 grid-cols-4 gap-x-2 text-sm" aria-label="The grid found">
            {[
              ['Grid size', `${calibration.gridSize} px`],
              ['Offset X', `${calibration.gridOffsetX} px`],
              ['Offset Y', `${calibration.gridOffsetY} px`],
              ['Cells', `${calibration.width} × ${calibration.height}`],
            ].map(([name, value]) => (
              <div key={name} className="flex min-w-0 flex-col">
                <dt className="truncate text-sm text-ink-muted">{name}</dt>
                <dd className="whitespace-nowrap font-semibold tabular-nums text-ink">{value}</dd>
              </div>
            ))}
          </dl>
        )}
        {calibration && calibration.offAxis > 5 && (
          <p role="alert" className="mt-u12 shrink-0 text-sm text-warning-ink">
            The second point is {Math.round(calibration.offAxis)} degrees off a line of cells. Pick a cell straight along a row.
          </p>
        )}
      </div>

      <ButtonRow>
        <CardButton onClick={onCancel}>Cancel</CardButton>
        <CardButton primary disabled={!ready} onClick={() => calibration && onApply({ ...calibration, gridType })}>Use this grid</CardButton>
      </ButtonRow>
    </div>
  );
}
