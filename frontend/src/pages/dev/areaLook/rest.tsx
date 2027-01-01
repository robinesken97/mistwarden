// Dev only (/dev/area-look?view=rest): what else is drawn on the map, each with the app's own drawing, on one sheet.
import { useEffect, useRef } from 'react';
import courtyard from '../../../../../backend/assets/practice/courtyard.png';
import WeatherLayer from '@/components/campaign/map/weather/WeatherLayer';
import { drawAreas } from '@/components/campaign/map/layers/drawAreas';
import { createAreaFxCache } from '@/components/campaign/map/layers/drawAreaFx';
import { createDrawingCache, drawDrawings } from '@/components/campaign/map/layers/drawDrawings';
import { drawLightIcons } from '@/components/campaign/map/layers/drawLights';
import { drawAoEOverlay, drawRuler } from '@/components/campaign/map/layers/drawOverlays';
import { drawPings } from '@/components/campaign/map/layers/drawPings';
import type { Viewport } from '@/components/campaign/map/layers/types';
import type { AreaFrame } from '@/utils/areaGeometry';
import type { MapArea } from '@/types/areas';
import type { Drawing } from '@/types/drawings';
import type { LightSource } from '@/types/walls';
import type { WeatherKind } from '@/utils/weather';

const CELL = 70, COLS = 6, ROWS = 4, W = 270, H = 180;
const FRAME: AreaFrame = { width: COLS, height: ROWS, gridSize: CELL, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0, feetPerSquare: 5, coneRule: 'width-equals-distance' };

type Paint = (ctx: CanvasRenderingContext2D, vp: Viewport) => void;

const mark = (kind: string, color: string, points: Array<[number, number]>, extra: Partial<Drawing> = {}): Drawing => ({
  id: `${kind}-${points[0].join('-')}`, authorId: null, audience: 'ALL', layer: 'MARKUP', kind, color, fillColor: null, width: 4, rotation: 0,
  sortKey: 0, points, text: null, createdAt: '2026-01-01T00:00:00.000Z', ...extra,
});

const aim = (shape: 'cone' | 'line', hover: { x: number; y: number }, anchor: { x: number; y: number }): Paint => (ctx, vp) => drawAoEOverlay(ctx, {
  config: { shape, sizeFt: shape === 'cone' ? 15 : 25, widthFt: 5 }, anchor: { point: anchor, exact: false }, hoverMapPx: hover, aimMapPx: null, hoverExact: true,
  feetPerSquare: 5, coneRule: 'width-equals-distance', turnEnd: false, avoid: [],
}, vp);

const TILES: Array<[string, Paint]> = [
  ['Zeichnungen', (ctx, vp) => drawDrawings(ctx, {
    drawings: [
      mark('freehand', '#ef4444', [[40, 200], [80, 150], [130, 170], [170, 110], [220, 130]]),
      mark('arrow', '#38bdf8', [[240, 230], [360, 100]]),
      mark('rect', '#eab308', [[250, 60], [390, 200]]),
      mark('text', '#ffffff', [[60, 60]], { text: 'Ambush', width: 6 }),
    ], layer: 'MARKUP', showGmOnly: true, cache: createDrawingCache(),
  }, vp)],
  ['Eigene Fläche', (ctx, vp) => drawAreas(ctx, {
    areas: [{
      id: 'own', authorId: 'p1', audience: 'ALL', shape: 'sphere', anchorX: 210, anchorY: 140, angle: 0, sizeFt: 10, widthFt: null, exact: true, element: 'fire',
      animated: false, label: 'Fireball', kind: 'area', followTokenId: null, createdAt: '2026-01-01T00:00:00.000Z',
    } as unknown as MapArea], frame: FRAME, showGmOnly: false, now: null, selectedId: null, highlighted: [], visible: null, cache: createAreaFxCache(),
  }, vp)],
  ['Lineal', (ctx, vp) => drawRuler(ctx, { origin: { x: 0, y: 0 }, target: { x: 3, y: 2 }, color: 'amber', feetPerSquare: 5, diagonalRule: 'flat' }, vp)],
  ['Ping', (ctx, vp) => drawPings(ctx, { pings: [{ id: 'p', x: 210, y: 140, name: 'Maren', color: '#a78bfa', startedAt: 0 }], now: 500, reducedMotion: false }, vp)],
  ['Schablone beim Zielen', (ctx, vp) => { aim('cone', { x: 230, y: 100 }, { x: 70, y: 175 })(ctx, vp); aim('line', { x: 390, y: 180 }, { x: 70, y: 245 })(ctx, vp); }],
  ['Falle / Auslöser', (ctx, vp) => drawAreas(ctx, {
    areas: [{
      id: 'trap', audience: 'ALL', shape: 'cube', anchorX: 210, anchorY: 140, angle: 0, sizeFt: 10, widthFt: null, exact: true, element: 'none',
      animated: false, label: 'Pit Trap', kind: 'trigger', hiddenFromPlayers: true, followTokenId: null, createdAt: '2026-01-01T00:00:00.000Z',
    } as unknown as MapArea], frame: FRAME, showGmOnly: true, now: null, selectedId: null, highlighted: [], visible: null, cache: createAreaFxCache(),
  }, vp)],
  ['Lichtringe (Spielleitung)', (ctx, vp) => drawLightIcons(ctx, {
    lights: [{ id: 'l', x: 210, y: 140, brightRadius: 0.8, dimRadius: 1.6, color: '#f59e0b', enabled: true } as unknown as LightSource],
    selectedLightId: 'l', lightMode: 'light-select', isGM: true,
  }, vp)],
];

function Tile({ paint, weather }: { paint?: Paint; weather?: WeatherKind }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const map = new Image();
    map.onload = () => void document.fonts.ready.then(() => {
      const ctx = ref.current!.getContext('2d')!;
      const zoom = W / (COLS * CELL), scale = window.devicePixelRatio || 1;
      ref.current!.width = W * scale;
      ref.current!.height = H * scale;
      ctx.setTransform(scale * zoom, 0, 0, scale * zoom, 0, 0);
      ctx.drawImage(map, 2 * CELL, 2 * CELL, COLS * CELL, ROWS * CELL, 0, 0, COLS * CELL, ROWS * CELL);
      ctx.fillStyle = 'rgba(6, 9, 20, 0.66)';
      ctx.fillRect(0, 0, COLS * CELL, ROWS * CELL);
      paint?.(ctx, { zoom, panOffset: { x: 0, y: 0 }, gridSize: CELL, mapWidth: COLS, mapHeight: ROWS });
    });
    map.src = courtyard;
  }, [paint]);
  return (
    <div className="relative overflow-hidden" style={{ width: W, height: H }}>
      <canvas ref={ref} className="block" style={{ width: W, height: H }} />
      {weather && <WeatherLayer weather={{ kind: weather, wind: 0.5, direction: 180, density: 0.5 }} zoom={W / (COLS * CELL)} pan={{ x: 0, y: 0 }} map={{ width: COLS * CELL, height: ROWS * CELL }} sheltered={[]} />}
    </div>
  );
}

export default function Rest() {
  return (
    <main className="grid grid-cols-2 gap-x-1 gap-y-3 bg-canvas pb-3 text-ink" style={{ width: W * 2 + 4 }}>
      {[...TILES.map(([title, paint]) => ({ title, paint, weather: undefined })),
        { title: 'Wetter: Regen', paint: undefined, weather: 'rain' as const }, { title: 'Wetter: Nebel', paint: undefined, weather: 'mist' as const }].map((t) => (
        <section key={t.title}>
          <h2 className="px-2 py-1 font-sans text-sm font-bold">{t.title}</h2>
          <Tile paint={t.paint} weather={t.weather} />
        </section>
      ))}
    </main>
  );
}
