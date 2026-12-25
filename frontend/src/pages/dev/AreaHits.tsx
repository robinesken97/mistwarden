// Added for Mistwarden on 2026-12-20.
// ============================================
// "Squares that are hit" on the app's own area layers, for pictures: a dev-only route (/dev/area-hits, App.tsx, never in a
// production build). One canvas of the real drawAreas (placed areas, an aura, a monster's breath, a hex map) and drawAoEOverlay
// (a shape being aimed). ?p=fireball|line|cone|aura|breath|hex|aim|all  ?map=dark|light  ?pair (off and on side by side)  ?hits=0|1 (left out: this device's
// Show on map, areaShow)  ?s=0 hides the name plates' tokens. Names are SRD 5.1 or invented.
// ============================================

import { useEffect, useRef, useState } from 'react';
import type { MapArea } from '@/types/areas';
import { areaShow, AREA_SHOW_EVENT } from '@/components/campaign/map/areaDisplay';
import { drawAreas } from '@/components/campaign/map/layers/drawAreas';
import { drawAoEOverlay } from '@/components/campaign/map/layers/drawOverlays';
import { createAreaFxCache } from '@/components/campaign/map/layers/drawAreaFx';
import type { AreaFrame } from '@/components/campaign/map/aoeGeometry';
import { cellCentre, cellOnMap, isHexGrid } from '@/utils/tokenCentre';
import { DisplaySettings } from '@/components/campaign/DisplaySettings';

const CELL = 50;
const q = new URLSearchParams(typeof window === 'undefined' ? '' : window.location.search);
const LIGHT = q.get('map') === 'light';

const area = (id: string, over: Partial<MapArea>): MapArea => ({
  id, authorId: null, audience: 'ALL', shape: 'sphere', anchorX: 0, anchorY: 0, angle: 0, sizeFt: 15, widthFt: null,
  exact: true, element: 'none', animated: false, label: null, spellId: null,
  followTokenId: null, remainingRounds: null, effect: 'none', damage: null, damageType: null, saveAbility: null, saveDc: null, blocksSight: false, blocksMovement: false, difficultTerrain: false,
  movementCost: null, damageWhen: 'enter', concentrationOf: null,
  kind: 'area', triggerFiresOn: null, triggerCreatureType: null, onceOnly: true, hiddenFromPlayers: false, triggerOn: 'enter', triggerDoorId: null, burstFt: null, storedSpellId: null, storedSpellName: null, storedSpellLevel: null, glyphSlotLevel: null,
  createdAt: '2026-12-20T00:00:00.000Z', ...over,
});

interface Disc { x: number; y: number; size?: number; letter: string; hostile?: boolean }
interface Scene {
  title: string;
  gridType?: 'square' | 'hexPointy';
  areas: MapArea[];
  discs: Disc[];
  aim?: { shape: 'sphere' | 'cone' | 'line'; sizeFt: number; anchor: { x: number; y: number }; to: { x: number; y: number } };
}

/** A point in squares from the left and top, in map pixels. */
const at = (x: number, y: number) => ({ anchorX: x * CELL, anchorY: y * CELL });

const SCENES: Record<string, Scene> = {
  fireball: {
    title: 'Fireball, 20 ft',
    areas: [area('fb', { ...at(7, 5), element: 'fire', label: 'Fireball', sizeFt: 20 })],
    discs: [{ x: 6, y: 4, letter: 'W', hostile: true }, { x: 9, y: 4, letter: 'G', hostile: true }, { x: 2, y: 2, letter: 'S' }],
  },
  line: {
    title: 'Lightning Bolt, slanted',
    areas: [area('lb', { ...at(2, 4.5), shape: 'line', element: 'lightning', label: 'Lightning Bolt', sizeFt: 40, widthFt: 5, angle: (12 * Math.PI) / 180 })],
    discs: [{ x: 6, y: 4, letter: 'O', hostile: true }, { x: 9, y: 6, letter: 'G', hostile: true }],
  },
  cone: {
    title: 'Burning Hands, 15 ft',
    areas: [area('bh', { ...at(4, 5), shape: 'cone', element: 'fire', label: 'Burning Hands', sizeFt: 15, angle: 0.44, exact: false })],
    discs: [{ x: 4, y: 5, letter: 'P' }, { x: 5, y: 5, letter: 'W', hostile: true }, { x: 6, y: 6, letter: 'G', hostile: true }],
  },
  aura: {
    title: 'Aura of Protection, 10 ft',
    areas: [area('ap', { ...at(7.5, 5.5), exact: false, element: 'cold', label: 'Aura of Protection', sizeFt: 10, followTokenId: 'pal', effect: 'protection' })],
    discs: [{ x: 7, y: 5, letter: 'P' }, { x: 5, y: 5, letter: 'W' }, { x: 10, y: 5, letter: 'G', hostile: true }],
  },
  breath: {
    title: 'Fire breath, 30 ft cone',
    areas: [area('br', { ...at(4.5, 5.5), exact: false, shape: 'cone', element: 'fire', label: 'Fire Breath', sizeFt: 30, angle: -0.25 })],
    discs: [{ x: 2, y: 4, size: 2, letter: 'D', hostile: true }, { x: 6, y: 5, letter: 'P' }, { x: 8, y: 4, letter: 'W' }],
  },
  hex: {
    title: 'Fireball on a hex map',
    gridType: 'hexPointy',
    areas: [area('fbh', { ...at(7, 5), element: 'fire', label: 'Fireball', sizeFt: 20 })],
    discs: [],
  },
  'flaming-sphere': {
    title: 'Flaming Sphere, 3 x 3 squares',
    areas: [area('fs', { ...at(7.5, 5.5), element: 'fire', label: 'Flaming Sphere', sizeFt: 5, damageWhen: 'turnEnd', exact: false })],
    discs: [{ x: 6, y: 4, letter: 'W', hostile: true }, { x: 9, y: 6, letter: 'G', hostile: true }, { x: 7, y: 7, letter: 'P' }],
  },
  aim: {
    title: 'Aiming a Fireball',
    areas: [],
    discs: [{ x: 8, y: 4, letter: 'G', hostile: true }],
    aim: { shape: 'sphere', sizeFt: 20, anchor: { x: 7 * CELL, y: 5 * CELL }, to: { x: 7 * CELL, y: 5 * CELL } },
  },
  aimline: {
    title: 'Aiming a Lightning Bolt',
    areas: [],
    discs: [{ x: 8, y: 4, letter: 'G', hostile: true }],
    aim: { shape: 'line', sizeFt: 40, anchor: { x: 2 * CELL, y: 4.5 * CELL }, to: { x: 12 * CELL, y: 6 * CELL } },
  },
};

const FRAME = (gridType: 'square' | 'hexPointy'): AreaFrame => ({
  width: 14, height: 10, gridSize: CELL, gridType, gridOffsetX: 0, gridOffsetY: 0, feetPerSquare: 5, coneRule: 'quarter-circle', areaHit: 'touch', lineHit: 'centre',
});

function Stage({ name, hits }: { name: string; hits: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const scene = SCENES[name];
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const frame = FRAME(scene.gridType ?? 'square');
    const cache = createAreaFxCache();
    const draw = () => {
      const dpr = window.devicePixelRatio || 1;
      const { width } = canvas.getBoundingClientRect();
      const zoom = width / (14 * CELL);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(width * (10 / 14) * dpr);
      ctx.setTransform(dpr * zoom, 0, 0, dpr * zoom, 0, 0);
      ctx.fillStyle = LIGHT ? 'rgb(226, 220, 203)' : 'rgb(38, 42, 34)';
      ctx.fillRect(0, 0, 14 * CELL, 10 * CELL);
      ctx.strokeStyle = LIGHT ? 'rgba(40, 30, 20, 0.28)' : 'rgba(255, 255, 255, 0.1)';
      ctx.lineWidth = 1 / zoom;
      if (isHexGrid(frame)) {
        for (let x = -2; x < 20; x++) for (let y = -2; y < 20; y++) {
          if (!cellOnMap({ x, y }, frame)) continue;
          const c = cellCentre({ x, y }, frame);
          const r = CELL / Math.sqrt(3);
          ctx.beginPath();
          for (let i = 0; i < 6; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 3; ctx[i ? 'lineTo' : 'moveTo'](c.x + r * Math.cos(a), c.y + r * Math.sin(a)); }
          ctx.closePath();
          ctx.stroke();
        }
      } else {
        for (let i = 0; i <= 14; i++) { ctx.beginPath(); ctx.moveTo(i * CELL, 0); ctx.lineTo(i * CELL, 10 * CELL); ctx.stroke(); }
        for (let i = 0; i <= 10; i++) { ctx.beginPath(); ctx.moveTo(0, i * CELL); ctx.lineTo(14 * CELL, i * CELL); ctx.stroke(); }
      }
      // Each disc stands on its squares as a token does (position from the left and the bottom), so the zone dots read the squares.
      const centres = scene.discs.map((d) => ({
        x: (d.x + (d.size ?? 1) / 2) * CELL, y: (d.y + (d.size ?? 1) / 2) * CELL, r: ((d.size ?? 1) * CELL) / 2,
        position: { x: d.x, y: 10 - d.y - (d.size ?? 1) }, size: { width: d.size ?? 1, height: d.size ?? 1 },
      }));
      scene.discs.forEach((d, i) => {
        const c = centres[i];
        ctx.beginPath();
        ctx.arc(c.x, c.y, c.r * 0.82, 0, Math.PI * 2);
        ctx.fillStyle = LIGHT ? 'rgb(250, 249, 245)' : 'rgb(30, 30, 29)';
        ctx.fill();
        ctx.lineWidth = 3 / zoom;
        ctx.strokeStyle = d.hostile ? 'rgb(239, 68, 68)' : 'rgb(59, 130, 246)';
        ctx.stroke();
        ctx.fillStyle = LIGHT ? 'rgb(20, 20, 19)' : 'rgb(236, 235, 232)';
        ctx.font = `600 20px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(d.letter, c.x, c.y);
      });
      const viewport = { zoom, panOffset: { x: 0, y: 0 }, gridSize: CELL, mapWidth: 14, mapHeight: 10, gridType: frame.gridType, gridOffsetX: 0, gridOffsetY: 0 };
      drawAreas(ctx, { areas: scene.areas, frame, showGmOnly: true, now: null, selectedId: null, highlighted: [], visible: null, cache, show: { ...areaShow(), hits }, dotTokens: q.get('s') === '0' ? [] : centres, lightMap: LIGHT }, viewport);
      if (scene.aim) {
        drawAoEOverlay(ctx, {
          config: { shape: scene.aim.shape, sizeFt: scene.aim.sizeFt, widthFt: 5 }, anchor: { point: scene.aim.anchor, exact: true }, hoverMapPx: null, aimMapPx: scene.aim.to, hoverExact: true,
          feetPerSquare: 5, coneRule: frame.coneRule, hits: hits ? { areaHit: frame.areaHit, lineHit: frame.lineHit } : undefined, lightMap: LIGHT,
        }, viewport);
      }
    };
    draw();
    window.addEventListener('resize', draw);
    return () => window.removeEventListener('resize', draw);
  }, [scene, hits]);
  return (
    <figure className="m-0">
      <figcaption className="mb-2 text-sm text-ink-muted">{scene.title}, {hits ? 'squares that are hit: on' : 'off'}</figcaption>
      <canvas ref={ref} aria-label={`${scene.title}, squares that are hit ${hits ? 'on' : 'off'}`} className="block aspect-[14/10] w-full rounded-[10px]" />
    </figure>
  );
}

export default function AreaHits() {
  const [show, setShow] = useState(areaShow);
  useEffect(() => {
    const read = () => setShow(areaShow());
    window.addEventListener(AREA_SHOW_EVENT, read);
    return () => window.removeEventListener(AREA_SHOW_EVENT, read);
  }, []);
  const hits = q.has('hits') ? q.get('hits') === '1' : show.hits;
  const p = q.get('p') ?? 'all';
  const names = p === 'all' ? Object.keys(SCENES) : [p];
  if (q.has('pair') && SCENES[p]) {
    // ?pair: the scene off and on, side by side from a tablet up, one under the other on a phone.
    return (
      <main className="min-h-page bg-canvas p-4 text-ink">
        <div id="pair" className="grid gap-4 bg-canvas md:grid-cols-2"><Stage name={p} hits={false} /><Stage name={p} hits /></div>
      </main>
    );
  }
  return (
    <main className="min-h-page bg-canvas p-4 text-ink">
      <h1 className="mb-4 text-xl font-semibold">Squares that are hit (dev)</h1>
      <div className="grid gap-6 md:grid-cols-2">
        {names.filter((n) => SCENES[n]).map((n) => <Stage key={n} name={n} hits={hits} />)}
      </div>
      {q.has('settings') && <div data-card-body="" className="mt-6 flex max-w-[24rem] flex-col"><DisplaySettings /></div>}
    </main>
  );
}
