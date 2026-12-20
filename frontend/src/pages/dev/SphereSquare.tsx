// Added for Mistwarden on 2026-12-20.
// ============================================
// /dev/sphere-square (dev builds only): the Flaming Sphere in its square, for pictures. The app's own layers on one canvas each:
// drawAreas (the area, its dots and its quiet reach), drawAoEOverlay (the placing preview) and drawAreaMoveTarget (where Move
// would put it). The rings round the creatures are page-local and follow the SERVER's rule (a creature is hit when it ends its
// turn within 5 ft of the square the anchor lies in, 8 neighbours and its own square), so what is drawn can be held against
// what is hit. Creatures are plain discs with an initial; sample names are SRD 5.1 or invented.
// ============================================

import { useEffect, useRef } from 'react';
import { drawAreas, drawAreaMoveTarget } from '@/components/campaign/map/layers/drawAreas';
import { drawAoEOverlay } from '@/components/campaign/map/layers/drawOverlays';
import { createAreaFxCache } from '@/components/campaign/map/layers/drawAreaFx';
import { areaShow } from '@/components/campaign/map/areaDisplay';
import type { AreaFrame } from '@/components/campaign/map/aoeGeometry';
import type { Viewport } from '@/components/campaign/map/layers/types';
import { themeRgb } from '@/components/campaign/map/themeRgb';
import type { MapArea } from '@/types/areas';
import { cellAt } from '@/utils/tokenCentre';
import { MockNote } from './targetPick/parts';

const CELL = 50;
const COLS = 11;
const ROWS = 7;
const FRAME: AreaFrame = { width: COLS, height: ROWS, gridSize: CELL, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0, feetPerSquare: 5, coneRule: 'width-equals-distance' };

/** A square's middle, counted from the top left as the picture reads (column, row from the top). */
const middle = (col: number, row: number) => ({ x: (col + 0.5) * CELL, y: (row + 0.5) * CELL });

/** The sphere's square, and the creatures round it: its eight neighbours, one two squares off (not hit), the caster far off. */
const HOME = { col: 4, row: 3 };
const AROUND: Array<[string, number, number]> = [
  ['Wolf', -1, -1], ['Goblin', 0, -1], ['Skeleton', 1, -1], ['Bandit', -1, 0], ['Ogre', 1, 0], ['Imp', -1, 1], ['Scout', 0, 1], ['Cultist', 1, 1],
];
const OFF: Array<[string, number, number]> = [['Giant Spider', 3, 0]];

interface Disc { name: string; col: number; row: number; friendly: boolean }
const discs = (home: { col: number; row: number }, free?: readonly string[]): Disc[] => [
  ...AROUND.map(([name, dx, dy]) => ({ name, col: home.col + dx, row: home.row + dy, friendly: false })),
  ...OFF.map(([name, dx, dy]) => ({ name, col: home.col + dx, row: home.row + dy, friendly: false })),
  { name: 'Ilse', col: 9, row: 5, friendly: true },
].filter((d) => !free?.includes(d.name));

const sphere = (anchorX: number, anchorY: number, exact: boolean): MapArea => ({
  id: 'fs', authorId: null, audience: 'ALL', shape: 'sphere', anchorX, anchorY, angle: 0, sizeFt: 5, widthFt: null,
  exact, element: 'fire', animated: false, label: 'Flaming Sphere', spellId: null,
  followTokenId: null, remainingRounds: 80, effect: 'damage', damage: '2d6', damageType: 'fire', saveAbility: 'dex', saveDc: 15, blocksSight: false, blocksMovement: false, difficultTerrain: false,
  movementCost: null, damageWhen: 'turnEnd', concentrationOf: null,
  kind: 'area', triggerFiresOn: null, triggerCreatureType: null, onceOnly: true, hiddenFromPlayers: false, triggerOn: 'enter', triggerDoorId: null, burstFt: null, storedSpellId: null, storedSpellName: null, storedSpellLevel: null, glyphSlotLevel: null,
  createdAt: '2026-12-20T00:00:00.000Z',
}) as unknown as MapArea;

/** The server's rule (areaZones.ts withinAreaReach): within 5 ft of the square the anchor lies in, its own square included. */
const hitByRule = (area: MapArea, d: Disc) => {
  const cell = cellAt({ x: area.anchorX, y: area.anchorY }, FRAME);
  const row = ROWS - 1 - cell.y;
  return Math.max(Math.abs(d.col - cell.x), Math.abs(d.row - row)) <= 1;
};

type Mode = 'placed' | 'selected' | 'preview' | 'move';
/** `lane`: creatures left out so the way Move takes is clear (a creature in it would stop the sphere and take its dice at once). */
interface State { id: string; title: string; note: string; mode: Mode; anchor: { x: number; y: number }; exact: boolean; to?: { x: number; y: number }; lane?: readonly string[] }

const HOME_MIDDLE = middle(HOME.col, HOME.row);
const STATES: State[] = [
  { id: '1', title: 'Placed on a square', note: 'The sphere in its square, its reach (3 x 3) quiet round it. Rings: who ends a turn there and is hit.', mode: 'placed', anchor: HOME_MIDDLE, exact: false },
  { id: '2', title: 'Left on a grid line by an earlier version', note: 'Stored freely on a crossing: the square its anchor lies in stays the truth, drawn there.', mode: 'placed', anchor: { x: HOME_MIDDLE.x - CELL / 2, y: HOME_MIDDLE.y - CELL / 2 }, exact: true },
  { id: '3', title: 'Placed freely (Alt held)', note: 'The point is off the middle: the sphere still stands in the square.', mode: 'preview', anchor: { x: HOME_MIDDLE.x + 17, y: HOME_MIDDLE.y - 14 }, exact: true },
  { id: '4', title: 'Tapped, Move picked', note: 'Where it would stop: the sphere in the middle of the square, its reach quiet.', mode: 'move', anchor: HOME_MIDDLE, exact: false, to: { x: middle(8, 3).x - 11, y: middle(8, 3).y + 9 }, lane: ['Ogre', 'Giant Spider'] },
  { id: '5', title: 'Tapped, what it covers', note: 'The white rings are those the dice meet; the Covers list of the card counts the same.', mode: 'selected', anchor: HOME_MIDDLE, exact: false },
];

function Stage({ state }: { state: State }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const cache = createAreaFxCache();
    const draw = () => {
      const dpr = window.devicePixelRatio || 1;
      const { width } = canvas.getBoundingClientRect();
      const zoom = width / (COLS * CELL);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(ROWS * CELL * zoom * dpr);
      ctx.setTransform(dpr * zoom, 0, 0, dpr * zoom, 0, 0);
      ctx.fillStyle = 'rgb(38, 42, 34)';
      ctx.fillRect(0, 0, COLS * CELL, ROWS * CELL);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
      ctx.lineWidth = 1 / zoom;
      for (let i = 0; i <= COLS; i++) { ctx.beginPath(); ctx.moveTo(i * CELL, 0); ctx.lineTo(i * CELL, ROWS * CELL); ctx.stroke(); }
      for (let i = 0; i <= ROWS; i++) { ctx.beginPath(); ctx.moveTo(0, i * CELL); ctx.lineTo(COLS * CELL, i * CELL); ctx.stroke(); }
      const viewport: Viewport = { zoom, panOffset: { x: 0, y: 0 }, gridSize: CELL, mapWidth: COLS, mapHeight: ROWS };
      const area = sphere(state.anchor.x, state.anchor.y, state.exact);
      const list = discs(HOME, state.lane);
      const dots = list.map((d) => ({ ...middle(d.col, d.row), r: CELL / 2 }));
      if (state.mode === 'preview') {
        drawAoEOverlay(ctx, {
          config: { shape: 'sphere', sizeFt: 5 }, anchor: null, hoverMapPx: state.anchor, aimMapPx: null, hoverExact: state.exact,
          feetPerSquare: 5, coneRule: 'width-equals-distance', turnEnd: true, avoid: [],
        }, viewport);
      } else {
        drawAreas(ctx, { areas: [area], frame: FRAME, showGmOnly: true, now: null, selectedId: state.mode === 'placed' ? null : 'fs', highlighted: [], visible: null, cache, show: areaShow(), dotTokens: dots }, viewport);
      }
      if (state.mode === 'move' && state.to) drawAreaMoveTarget(ctx, { area, to: state.to, frame: FRAME }, viewport);
      // The creatures: plain discs under their names.
      for (const d of list) {
        const c = middle(d.col, d.row);
        ctx.beginPath();
        ctx.arc(c.x, c.y, CELL * 0.34, 0, Math.PI * 2);
        ctx.fillStyle = d.friendly ? themeRgb('info', '108 157 226') : themeRgb('danger', '218 134 128');
        ctx.fill();
        ctx.fillStyle = themeRgb('bg-base', '20 20 19');
        ctx.font = `700 ${15}px 'Inter', system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(d.name[0], c.x, c.y + 1);
      }
      // The rings: whom the server's rule hits (page-local, from the anchor's square).
      if (state.mode !== 'preview') {
        ctx.lineWidth = 2.5 / zoom;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
        for (const d of list) {
          if (!hitByRule(area, d)) continue;
          const c = middle(d.col, d.row);
          ctx.beginPath(); ctx.arc(c.x, c.y, CELL * 0.4, 0, Math.PI * 2); ctx.stroke();
        }
      }
    };
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [state]);
  return <canvas ref={ref} role="img" aria-label={state.title} className="block aspect-[11/7] w-full rounded-[10px]" />;
}

export default function SphereSquare() {
  return (
    <main className="min-h-page bg-canvas p-4 text-ink">
      <h1 className="mb-4 text-xl font-semibold">Flaming Sphere in its square (dev)</h1>
      <div className="grid grid-cols-1 gap-6 min-[900px]:grid-cols-2">
        {STATES.map((s) => (
          <section key={s.id} data-state={s.id} className="flex flex-col gap-2">
            <MockNote><b>{s.id}. {s.title}.</b> {s.note}</MockNote>
            <Stage state={s} />
          </section>
        ))}
      </div>
    </main>
  );
}
