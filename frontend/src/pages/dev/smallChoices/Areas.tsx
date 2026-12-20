// Added for Mistwarden on 2026-12-20.
// ============================================
// The squares an area counts, lightly tinted under its true shape (owner, 20.12.: "Form behalten + zählende Felder leicht getönt").
// The app's own layers on one canvas each: drawAreas (shape, edge, label) with the tint drawn before it, page-local. The tinted
// cells come from the rule that hits: a cell whose centre lies inside the outline (areaDifficultCells with its audience and
// terrain filters set aside), a Flaming Sphere's from withinTurnEndReach. Creatures are plain discs; a ring says "hit", by the
// server's rule (token centre inside the outline; nearest square for the sphere). Names are SRD 5.1 or invented.
// Query: ?s=all | circle2 | fireball | cone | line | cube | sphere | large | free | hex | stats  ?map=dark|light  ?t=0 (today) | 1 | 2 (strength)  ?m=fill | edge | both
// ============================================

import { useEffect, useRef } from 'react';
import { drawAreas } from '@/components/campaign/map/layers/drawAreas';
import { areaStyle } from '@/components/campaign/map/layers/drawAreas';
import { createAreaFxCache } from '@/components/campaign/map/layers/drawAreaFx';
import { areaShow } from '@/components/campaign/map/areaDisplay';
import type { Viewport } from '@/components/campaign/map/layers/types';
import { areaDifficultCells, areaPath, pointInArea, withinTurnEndReach, type AreaFrame } from '@/utils/areaGeometry';
import { cellCentre } from '@/utils/tokenCentre';
import type { MapArea } from '@/types/areas';
import { MockNote } from '../targetPick/parts';

const q = new URLSearchParams(window.location.search);
const WHICH = q.get('s') ?? 'all';
const LIGHT = q.get('map') === 'light';
const MODE = q.get('m') === 'edge' ? 'edge' : q.get('m') === 'both' ? 'both' : 'fill';
const STRENGTH = q.get('t') === '2' ? 2 : 1;
/** ?t=0: today's look, no tint. */
const TINT = q.get('t') !== '0';
/** The tint's alpha: two strengths to choose from. */
const ALPHA = { 1: 0.2, 2: 0.36 } as const;

const frameOf = (width: number, height: number, cell: number, gridType = 'square'): AreaFrame => ({ width, height, gridSize: cell, gridType, gridOffsetX: 0, gridOffsetY: 0, feetPerSquare: 5, coneRule: 'width-equals-distance' });

const area = (over: Partial<MapArea>): MapArea => ({
  id: 'a', authorId: null, audience: 'ALL', shape: 'sphere', anchorX: 0, anchorY: 0, angle: 0, sizeFt: 5, widthFt: null,
  exact: false, element: 'fire', animated: false, label: null, spellId: null,
  followTokenId: null, remainingRounds: 10, effect: 'damage', damage: '8d6', damageType: 'fire', saveAbility: 'dex', saveDc: 15, blocksSight: false, blocksMovement: false, difficultTerrain: false,
  movementCost: null, damageWhen: null, concentrationOf: null,
  kind: 'area', triggerFiresOn: null, triggerCreatureType: null, onceOnly: false, hiddenFromPlayers: false, triggerOn: 'enter', triggerDoorId: null, burstFt: null, storedSpellId: null, storedSpellName: null, storedSpellLevel: null, glyphSlotLevel: null,
  createdAt: '2026-12-20T00:00:00.000Z', ...over,
}) as unknown as MapArea;

type Cre = { name: string; col: number; row: number; size: 1 | 2; friendly?: boolean };
interface Scene { id: string; title: string; note: string; cols: number; rows: number; cell: number; area: MapArea; creatures?: Cre[]; gridType?: string }

/** A cell's top-left corner and size in pixels: cell.y counts from the bottom, rows from the top. */
const middleOf = (col: number, row: number, cell: number) => ({ x: (col + 0.5) * cell, y: (row + 0.5) * cell });

/** The counted cells as "x,y" (y from the bottom): the same rule that hits. */
export function counted(a: MapArea, frame: AreaFrame): Set<string> {
  if (a.damageWhen === 'turnEnd') {
    const keys = new Set<string>();
    for (let x = 0; x < frame.width; x++) for (let y = 0; y < frame.height; y++) if (withinTurnEndReach(a, { position: { x, y } }, frame)) keys.add(`${x},${y}`);
    return keys;
  }
  if (frame.gridType !== 'square') {
    // Hexes: the same rule, every hex whose centre lies inside the outline (areaDifficultCells is square-only).
    const keys = new Set<string>();
    const { outline } = areaPath(a, frame);
    for (let x = 0; x < frame.width; x++) for (let y = 0; y < frame.height; y++) if (pointInArea(outline, cellCentre({ x, y }, frame))) keys.add(`${x},${y}`);
    return keys;
  }
  return areaDifficultCells([{ ...a, audience: 'ALL', difficultTerrain: true }], frame);
}

/** Whether a creature is hit: its centre inside the outline (the sphere: its nearest square within reach). */
function hitBy(a: MapArea, frame: AreaFrame, c: Cre): boolean {
  if (a.damageWhen === 'turnEnd') return withinTurnEndReach(a, { position: { x: c.col, y: frame.height - c.row - c.size }, size: { width: c.size, height: c.size } }, frame);
  const mid = middleOf(c.col + (c.size - 1) / 2, c.row + (c.size - 1) / 2, frame.gridSize);
  return pointInArea(areaPath(a, frame).outline, mid);
}

/** Large (2 x 2) creatures at every grid crossing: how many touch the area, are hit with a square untinted, or touch without being hit. */
export function largeStats(a: MapArea, frame: AreaFrame) {
  const cells = counted(a, frame);
  let touching = 0, hitPartial = 0, missTouch = 0, hitAll = 0;
  for (let col = 0; col < frame.width - 1; col++) {
    for (let row = 0; row < frame.height - 1; row++) {
      const squares = [[col, row], [col + 1, row], [col, row + 1], [col + 1, row + 1]].map(([c, r]) => cells.has(`${c},${frame.height - 1 - r}`));
      const n = squares.filter(Boolean).length;
      const hit = hitBy(a, frame, { name: '', col, row, size: 2 });
      if (n === 0 && !hit) continue;
      touching++;
      if (hit && n < 4) hitPartial++;
      else if (hit) hitAll++;
      else missTouch++;
    }
  }
  return { touching, hitAll, hitPartial, missTouch };
}

const A = (over: Partial<MapArea>, cell: number, at: [number, number], exactCrossing = false) =>
  area({ anchorX: at[0] * cell, anchorY: at[1] * cell, exact: exactCrossing, ...over });

const mk = (cols: number, rows: number, cell: number) => ({ cols, rows, cell });
const SCENES: Scene[] = (() => {
  const s1 = mk(7, 6, 60), s2 = mk(13, 11, 36), s3 = mk(9, 7, 54), s4 = mk(13, 6, 40), s5 = mk(8, 6, 56), s6 = mk(9, 7, 54);
  return [
    { id: 'circle2', title: '10 ft across (2 x 2)', note: 'A circle of 10 ft across (sphere, 5 ft radius) placed on a grid crossing: its four squares counted. The tint reaches into the corners the circle leaves.', ...s1,
      area: A({ shape: 'sphere', sizeFt: 5, label: '10 ft across' }, s1.cell, [3, 3], true), creatures: [{ name: 'Wolf', col: 2, row: 2, size: 1 }, { name: 'Goblin', col: 4, row: 2, size: 1 }, { name: 'Imp', col: 1, row: 3, size: 1 }, { name: 'Scout', col: 5, row: 4, size: 1 }] },
    { id: 'fireball', title: 'Fireball, 20 ft radius', note: 'Radius 20 ft = 4 squares, placed in a square: 49 squares counted, the ragged edge is the circle crossing cells.', ...s2,
      area: A({ shape: 'sphere', sizeFt: 20, label: 'Fireball' }, s2.cell, [6.5, 5.5]), creatures: [] },
    { id: 'cone', title: 'Cone, 15 ft', note: 'Burning Hands aimed at about 25 degrees: only squares whose middle lies in the cone count.', ...s3,
      area: A({ shape: 'cone', sizeFt: 15, angle: 0.43, label: 'Burning Hands' }, s3.cell, [1.5, 2.5]), creatures: [] },
    { id: 'line', title: 'Line, 40 ft x 5 ft', note: 'A line (Lightning Bolt) aimed off the grid: a square counts when its middle is in the 5 ft stripe.', ...s4,
      area: A({ shape: 'line', sizeFt: 40, widthFt: 5, angle: 0.22, element: 'lightning', label: 'Lightning Bolt' }, s4.cell, [1.5, 1.5]), creatures: [] },
    { id: 'cube', title: 'Cube, 15 ft', note: 'A cube lies on whole squares: tint and shape are the same squares.', ...s5,
      area: A({ shape: 'cube', sizeFt: 15, element: 'cold', label: 'Cube' }, s5.cell, [3.5, 2.5]), creatures: [] },
    { id: 'sphere', title: 'Flaming Sphere (3 x 3)', note: 'The ball (5 ft across) stands in the middle, the nine squares its dice meet at the end of a turn are tinted. This is the one area that is its tint exactly.', ...s6,
      area: A({ shape: 'sphere', sizeFt: 5, damageWhen: 'turnEnd', label: 'Flaming Sphere', remainingRounds: 80, damage: '2d6' }, s6.cell, [4.5, 3.5]), creatures: [{ name: 'Ogre', col: 5, row: 2, size: 1 }, { name: 'Imp', col: 2, row: 4, size: 1 }, { name: 'Giant Spider', col: 7, row: 3, size: 1 }] },
  ];
})();

/** Large creatures at the edge of a Fireball: one hit with squares untinted, one touching without being hit. Found by the page, not placed by hand. */
function largeScene(): Scene {
  const base = SCENES[1];
  const frame = frameOf(base.cols, base.rows, base.cell);
  const cells = counted(base.area, frame);
  const squaresOf = (col: number, row: number) => [[col, row], [col + 1, row], [col, row + 1], [col + 1, row + 1]].filter(([c, r]) => cells.has(`${c},${frame.height - 1 - r}`)).length;
  let hit: Cre | null = null, miss: Cre | null = null;
  for (let col = 9; col < frame.width - 1; col++) for (let row = 0; row < frame.height - 1; row++) {
    const c: Cre = { name: 'Ogre', col, row, size: 2 };
    const n = squaresOf(col, row);
    // the east side, in the upper half (hit) and the lower half (miss), so they do not crowd
    if (!hit && row < 5 && n === 2 && hitBy(base.area, frame, c)) hit = c;
    if (!miss && row >= 5 && n >= 1 && n < 4 && !hitBy(base.area, frame, c)) miss = { name: 'Troll', col, row, size: 2 };
  }
  return { ...base, id: 'large', title: 'Large creatures at the edge', note: 'Two Large creatures (2 x 2) on a Fireball’s edge.', creatures: [hit, miss].filter(Boolean) as Cre[] };
}

function freeScene(): Scene {
  const base = SCENES[0];
  return { ...base, id: 'free', title: 'Placed freely', note: 'Alt held, the circle between the crossings: the counted squares are those whose middle lies in it.', cols: 9, rows: 7, cell: 54,
    area: area({ shape: 'sphere', sizeFt: 10, exact: true, anchorX: 4.3 * 54, anchorY: 3.7 * 54, label: '20 ft across' }),
    creatures: [{ name: 'Wolf', col: 2, row: 2, size: 1 }, { name: 'Scout', col: 5, row: 4, size: 1 }] };
}

function hexScene(): Scene {
  return { id: 'hex', title: 'A hex map', note: 'Hexes: the same rule (a hex counts when its middle lies in the circle). Left: today, the outline alone. Right: the tinted hexes (areaDifficultCells is square-only, so a build adds this).', cols: 11, rows: 8, cell: 46, gridType: 'hexPointy',
    area: area({ shape: 'sphere', sizeFt: 15, exact: true, anchorX: 5.5 * 46, anchorY: 4 * 46, label: 'Fireball' }), creatures: [] };
}

const rgbaOf = (rgba: string, alpha: number) => rgba.replace(/rgba\(([^,]+),([^,]+),([^,]+),[^)]+\)/, `rgba($1,$2,$3,${alpha})`);

function Stage({ scene, tint = TINT, fill = 'square' }: { scene: Scene; tint?: boolean; fill?: 'square' | 'hex' }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const { cols, rows, cell } = scene;
    const frame = frameOf(cols, rows, cell, scene.gridType);
    const cache = createAreaFxCache();
    const draw = () => {
      const dpr = window.devicePixelRatio || 1;
      const { width } = canvas.getBoundingClientRect();
      const zoom = width / (cols * cell);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(rows * cell * zoom * dpr);
      ctx.setTransform(dpr * zoom, 0, 0, dpr * zoom, 0, 0);
      ctx.fillStyle = LIGHT ? 'rgb(226, 220, 203)' : 'rgb(38, 42, 34)';
      ctx.fillRect(0, 0, cols * cell, rows * cell);
      ctx.strokeStyle = LIGHT ? 'rgba(40, 30, 20, 0.28)' : 'rgba(255, 255, 255, 0.1)';
      ctx.lineWidth = 1 / zoom;
      if (frame.gridType === 'square') {
        for (let i = 0; i <= cols; i++) { ctx.beginPath(); ctx.moveTo(i * cell, 0); ctx.lineTo(i * cell, rows * cell); ctx.stroke(); }
        for (let i = 0; i <= rows; i++) { ctx.beginPath(); ctx.moveTo(0, i * cell); ctx.lineTo(cols * cell, i * cell); ctx.stroke(); }
      }
      const style = areaStyle(scene.area.element);
      const keys = counted(scene.area, frame);
      const hexPath = (cx: number, cy: number) => {
        const r = cell / Math.sqrt(3);
        ctx.beginPath();
        for (let k = 0; k < 6; k++) { const a = Math.PI / 6 + (k * Math.PI) / 3; const px = cx + r * Math.cos(a); const py = cy + r * Math.sin(a); if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py); }
        ctx.closePath();
      };
      if (frame.gridType !== 'square') {
        for (let x = 0; x < cols; x++) for (let y = 0; y < rows; y++) { const c = cellCentre({ x, y }, frame); hexPath(c.x, c.y); ctx.stroke(); }
      }
      if (tint && MODE !== 'fill' && frame.gridType === 'square') {
        // The other idea: no fill, the counted squares' outer boundary as a stepped line.
        ctx.strokeStyle = style.stroke;
        ctx.lineWidth = 2 / zoom;
        ctx.lineCap = 'square';
        const has = (x: number, y: number) => keys.has(`${x},${y}`);
        ctx.beginPath();
        for (const key of keys) {
          const [cx, cy] = key.split(',').map(Number);
          const x0 = cx * cell, y0 = (rows - 1 - cy) * cell;
          if (!has(cx, cy + 1)) { ctx.moveTo(x0, y0); ctx.lineTo(x0 + cell, y0); }
          if (!has(cx, cy - 1)) { ctx.moveTo(x0, y0 + cell); ctx.lineTo(x0 + cell, y0 + cell); }
          if (!has(cx - 1, cy)) { ctx.moveTo(x0, y0); ctx.lineTo(x0, y0 + cell); }
          if (!has(cx + 1, cy)) { ctx.moveTo(x0 + cell, y0); ctx.lineTo(x0 + cell, y0 + cell); }
        }
        ctx.stroke();
      }
      if (tint && !(MODE === 'edge' && frame.gridType === 'square')) {
        ctx.fillStyle = rgbaOf(style.stroke, ALPHA[STRENGTH]);
        for (const key of keys) {
          const [cx, cy] = key.split(',').map(Number);
          if (frame.gridType === 'square') ctx.fillRect(cx * cell, (rows - 1 - cy) * cell, cell, cell);
          else if (fill === 'hex') { const c = cellCentre({ x: cx, y: cy }, frame); hexPath(c.x, c.y); ctx.fill(); }
        }
      }
      const viewport: Viewport = { zoom, panOffset: { x: 0, y: 0 }, gridSize: cell, mapWidth: cols, mapHeight: rows };
      const list = scene.creatures ?? [];
      const dots = list.map((c) => ({ ...middleOf(c.col + (c.size - 1) / 2, c.row + (c.size - 1) / 2, cell), r: (c.size * cell) / 2 }));
      drawAreas(ctx, { areas: [scene.area], frame, showGmOnly: true, now: null, selectedId: null, highlighted: [], visible: null, cache, show: areaShow(), dotTokens: dots }, viewport);
      for (const c of list) {
        const m = middleOf(c.col + (c.size - 1) / 2, c.row + (c.size - 1) / 2, cell);
        // its footprint: the squares it stands on
        ctx.strokeStyle = LIGHT ? 'rgba(20, 20, 19, 0.7)' : 'rgba(255, 255, 255, 0.55)';
        ctx.lineWidth = 1.5 / zoom;
        ctx.strokeRect(c.col * cell + 2, c.row * cell + 2, c.size * cell - 4, c.size * cell - 4);
        ctx.beginPath(); ctx.arc(m.x, m.y, c.size * cell * 0.34, 0, Math.PI * 2);
        ctx.fillStyle = c.friendly ? 'rgb(108, 157, 226)' : 'rgb(218, 134, 128)'; ctx.fill();
        ctx.fillStyle = 'rgb(20, 20, 19)'; ctx.font = `700 ${Math.round(cell * 0.3 * (c.size === 2 ? 1.4 : 1))}px 'Inter', system-ui, sans-serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(c.name[0], m.x, m.y + 1);
        if (hitBy(scene.area, frame, c)) {
          ctx.lineWidth = 3 / zoom; ctx.strokeStyle = LIGHT ? 'rgb(20, 20, 19)' : 'rgba(255, 255, 255, 0.95)';
          ctx.beginPath(); ctx.arc(m.x, m.y, c.size * cell * 0.4, 0, Math.PI * 2); ctx.stroke();
        }
      }
    };
    draw();
    const o = new ResizeObserver(draw);
    o.observe(canvas);
    return () => o.disconnect();
  }, [scene, tint, fill]);
  return <canvas ref={ref} role="img" aria-label={scene.title} className="block w-full rounded-[10px]" style={{ aspectRatio: `${scene.cols} / ${scene.rows}` }} />;
}

function Panel({ scene, tint, fill }: { scene: Scene; tint?: boolean; fill?: 'square' | 'hex' }) {
  return (
    <section data-pic={scene.id} className="flex flex-col gap-2">
      <MockNote><b>{scene.title}.</b> {scene.note}</MockNote>
      <Stage scene={scene} tint={tint} fill={fill} />
    </section>
  );
}

/** The numbers for the sentence: every shape that has squares, with Large creatures at every crossing. */
function Stats() {
  const rows = [...SCENES, freeScene()].filter((s) => s.id !== 'cube').map((s) => {
    const frame = frameOf(s.cols, s.rows, s.cell);
    return { id: s.id, counted: counted(s.area, frame).size, ...largeStats(s.area, frame) };
  });
  (window as unknown as { __stats: unknown }).__stats = rows;
  return (
    <table data-pic="stats" className="text-sm">
      <thead><tr><th className="pr-4 text-left">shape</th><th className="pr-4">counted squares</th><th className="pr-4">Large touching</th><th className="pr-4">hit, all 4 tinted</th><th className="pr-4">hit, a square untinted</th><th>touching, not hit</th></tr></thead>
      <tbody>{rows.map((r) => <tr key={r.id}><td className="pr-4">{r.id}</td><td className="pr-4 text-center">{r.counted}</td><td className="pr-4 text-center">{r.touching}</td><td className="pr-4 text-center">{r.hitAll}</td><td className="pr-4 text-center">{r.hitPartial}</td><td className="text-center">{r.missTouch}</td></tr>)}</tbody>
    </table>
  );
}

export default function Areas() {
  const extra: Record<string, Scene> = { large: largeScene(), free: freeScene(), hex: hexScene() };
  const one = SCENES.find((s) => s.id === WHICH) ?? extra[WHICH];
  return (
    <main className="min-h-page bg-canvas p-4 text-ink">
      <div className="mx-auto flex max-w-[72rem] flex-col gap-6">
        {WHICH === 'stats' ? <Stats /> : WHICH === 'all' ? (
          <div className="grid grid-cols-1 gap-6 min-[900px]:grid-cols-3">{SCENES.map((s) => <Panel key={s.id} scene={s} />)}</div>
        ) : WHICH === 'hex' ? (
          <div className="grid grid-cols-1 gap-6 min-[900px]:grid-cols-2"><Panel scene={hexScene()} tint={false} /><Panel scene={hexScene()} fill="hex" /></div>
        ) : one ? <div className="max-w-[40rem]"><Panel scene={one} /></div> : null}
      </div>
    </main>
  );
}
