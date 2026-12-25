// Dev only (/dev/area-look, nacht/briefs/5l): spell areas today (the app's own drawAreas) beside the proposed look
// (areaLook/proposal.ts), on the practice courtyard. Nothing here is used by the app. Names are SRD 5.1 or invented.
// ?view=bild (three panels) | film (one canvas, window.areaFrame(seconds)) | licht (light map) | bench (window.areaBench()) | rest (the older map drawings).
import { useEffect, useRef } from 'react';
import courtyard from '../../../../backend/assets/practice/courtyard.png';
import { createAreaFxCache } from '@/components/campaign/map/layers/drawAreaFx';
import { drawAreas, areaStyle } from '@/components/campaign/map/layers/drawAreas';
import { areaHitLoops, drawHitLoops } from '@/components/campaign/map/layers/drawHitCells';
import { drawTokens, type TokenDrawState } from '@/components/campaign/map/layers/drawTokens';
import { areaPlateY, drawAoEOverlay } from '@/components/campaign/map/layers/drawOverlays';
import { drawMapTip } from '@/components/campaign/map/mapTip';
import { NAME_PLATE_HEIGHT, plateFont, plateHeight } from '@/components/campaign/map/namePlates';
import type { Viewport } from '@/components/campaign/map/layers/types';
import { areaBounds, areaHitFor, areaHitsToken, areaPath, type AreaFrame } from '@/utils/areaGeometry';
import { TokenDisposition, TokenLayer, TokenType, type Token } from '@/types';
import type { MapArea } from '@/types/areas';
import { COLOUR, drawBurst, drawGround, drawOver, edge, type Look } from './areaLook/proposal';
import Rest from './areaLook/rest';

const CELL = 70; // the practice map's own square
const COLS = 12;
const ROWS = 13;
const CSS_W = 540;
const view = new URLSearchParams(window.location.search).get('view') ?? 'bild';

const FRAME: AreaFrame = {
  width: COLS, height: ROWS, gridSize: CELL, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0,
  feetPerSquare: 5, coneRule: 'width-equals-distance', areaHit: 'touch',
};

interface Spell { look: Look; area: MapArea }

const spell = (look: Look, label: string, element: string, shape: string, col: number, row: number, sizeFt: number, extra: Partial<MapArea> = {}): Spell => ({
  look,
  area: {
    id: look, authorId: null, audience: 'ALL', shape, anchorX: col * CELL, anchorY: row * CELL, angle: 0, sizeFt, widthFt: null, exact: true,
    element, animated: true, label, spellId: null, followTokenId: null, remainingRounds: null, effect: 'none', damage: null, damageType: null,
    saveAbility: null, saveDc: null, blocksSight: false, blocksMovement: false, difficultTerrain: false, movementCost: null, damageWhen: null,
    concentrationOf: null, kind: 'area', hiddenFromPlayers: false, createdAt: '2026-01-01T00:00:00.000Z', ...extra,
  } as unknown as MapArea,
});

const FIREBALL = spell('fire', 'Fireball', 'fire', 'sphere', 4, 4, 20);
const LASTING = [
  spell('web', 'Web', 'none', 'cube', 2, 11, 20),
  spell('darkness', 'Darkness', 'none', 'sphere', 8.5, 9, 15),
  spell('moonbeam', 'Moonbeam', 'radiant', 'cylinder', 10, 2, 5),
];
const MAIN = [...LASTING, FIREBALL];
// The other spells with a look of their own, for the coordinator's sheet.
const OTHERS = [
  spell('fogCloud', 'Fog Cloud', 'none', 'sphere', 2.5, 2.5, 10),
  spell('spiritGuardians', 'Spirit Guardians', 'radiant', 'sphere', 8.5, 2.5, 10),
  spell('silence', 'Silence', 'none', 'sphere', 2.5, 7, 10),
  spell('spikeGrowth', 'Spike Growth', 'none', 'sphere', 8.5, 7, 10),
  spell('entangle', 'Entangle', 'none', 'cube', 2, 11, 15),
  spell('grease', 'Grease', 'none', 'cube', 6, 11, 15),
  spell('wallOfFire', 'Wall of Fire', 'fire', 'line', 8, 11.5, 20, { widthFt: 5 }),
];

const token = (name: string, col: number, row: number, type: TokenType, hp: number, max: number): Token => ({
  id: name.toLowerCase(), name, imageUrl: undefined, position: { x: col, y: ROWS - 1 - row }, size: { width: 1, height: 1 },
  layer: TokenLayer.TOKEN, visible: true, type, disposition: type === TokenType.PLAYER ? TokenDisposition.FRIENDLY : TokenDisposition.HOSTILE,
  conditions: [], rotation: 0, controlledBy: null, characterId: null, metadata: {}, hp: { current: hp, max, temp: 0 }, showHpBar: true,
}) as unknown as Token;
const NPC = TokenType.NPC, PC = TokenType.PLAYER;
const tokensFor = (hurt: boolean): Token[] => [
  token('Goblin', 1, 2, NPC, hurt ? 2 : 7, 7),
  token('Bandit', 5, 3, NPC, hurt ? 0 : 11, 11),
  token('Hobgoblin', 3, 5, NPC, hurt ? 4 : 11, 11),
  token('Ghoul', 9, 1, NPC, 14, 22),
  token('Cultist', 8, 8, NPC, 8, 9),
  token('Skeleton', 1, 10, NPC, 9, 13),
  token('Odo', 3, 11, PC, 17, 24),
  token('Maren', 5, 11, PC, 21, 28),
  token('Tamsin', 7, 11, PC, 15, 17),
];

/** The centre of a token in map pixels (y from the top). */
const middle = (t: Token) => ({ x: (t.position.x + 0.5) * CELL, y: (ROWS - 1 - t.position.y + 0.5) * CELL });

const viewport = (zoom: number): Viewport => ({ zoom, panOffset: { x: 0, y: 0 }, gridSize: CELL, mapWidth: COLS, mapHeight: ROWS });

const layer = document.createElement('canvas');

interface Scene {
  t: number;
  dark: boolean;
  today?: boolean;
  player?: boolean;
  spells: Spell[];
  others?: boolean;
  /** Seconds since the Fireball was cast; below 0 it is not there yet, null it is gone. */
  cast?: number | null;
  /** Where the caster's cursor is while aiming the Fireball, map pixels. */
  aim?: { x: number; y: number } | null;
  hurt?: boolean;
  /** 1 to 0: the instant spell's outline leaving after the damage. */
  left?: number;
}

function paint(ctx: CanvasRenderingContext2D, map: HTMLImageElement, s: Scene, scale: number) {
  const zoom = CSS_W / (COLS * CELL);
  const vp = viewport(zoom);
  const w = COLS * CELL, h = ROWS * CELL;
  const fit = () => ctx.setTransform(scale * zoom, 0, 0, scale * zoom, 0, 0);
  fit();
  ctx.drawImage(map, 2 * CELL, CELL, w, h, 0, 0, w, h);
  if (s.dark) {
    ctx.fillStyle = 'rgba(6, 9, 20, 0.66)';
    ctx.fillRect(0, 0, w, h);
  }
  ctx.strokeStyle = s.dark ? 'rgba(255, 255, 255, 0.09)' : 'rgba(0, 0, 0, 0.16)';
  ctx.lineWidth = 1 / zoom;
  ctx.beginPath();
  for (let i = 0; i <= COLS; i++) { ctx.moveTo(i * CELL, 0); ctx.lineTo(i * CELL, h); }
  for (let i = 0; i <= ROWS; i++) { ctx.moveTo(0, i * CELL); ctx.lineTo(w, i * CELL); }
  ctx.stroke();

  const instant = s.spells.includes(FIREBALL) && s.cast !== null && (s.cast ?? 9) >= 0;
  const lasting = s.spells.filter((x) => x !== FIREBALL);
  const draw = (x: Spell) => ({ ctx, outline: areaPath(x.area, FRAME).outline, look: x.look, t: s.t, cell: CELL, zoom, seed: x.area.id });

  if (!s.today) {
    for (const x of lasting) { ctx.save(); drawGround(draw(x)); ctx.restore(); }
    if (instant) {
      const d = draw(FIREBALL);
      drawBurst(d, areaPath(FIREBALL.area, FRAME).origin, s.cast ?? 9, 1);
      edge(ctx, d.outline, COLOUR.fire, zoom, s.left ?? 1);
    }
  }

  // Aiming: the app's template, and as the proposal has it the squares that are hit and the creatures' outer ring.
  const tokens = tokensFor(!!s.hurt);
  const marks = new Map<string, 'can'>();
  if (s.aim) {
    const aimed = { ...FIREBALL.area, anchorX: s.aim.x, anchorY: s.aim.y } as MapArea;
    const outline = areaPath(aimed, FRAME).outline;
    drawHitLoops(ctx, areaHitLoops(aimed, outline, FRAME), areaStyle('fire').stroke, zoom, !s.dark);
    drawAoEOverlay(ctx, {
      config: { shape: 'sphere', sizeFt: 20 }, anchor: null, hoverMapPx: s.aim, aimMapPx: null, hoverExact: true,
      feetPerSquare: 5, coneRule: 'width-equals-distance', turnEnd: false, avoid: [],
    }, vp);
    for (const t of tokens) if (areaHitsToken(outline, FRAME, t, areaHitFor(aimed, FRAME))) marks.set(t.id, 'can');
  }

  const tokenState: TokenDrawState = {
    tokens, tokenImages: new Map(), animatingTokens: new Map(), heldAt: {}, now: 0, draggedToken: null, heldDrawnAt: null,
    hoverTokenId: null, revealedCells: null, isGM: !s.player, gmShowSpiritTokens: true, gmViewBothPlanes: false, spiritAccentColor: '#7c6df2',
    characterHpCache: {}, isOwnToken: () => true, currentTurnTokenId: null, pulsePhase: 0.5, peekTokenId: null,
    selectedTokenId: null, selectedTokenIds: null, targets: marks.size ? { shade: false, marks, rays: null } : null,
    symbolSprites: new Map(), classIcons: {}, nameMode: 'always', hpNumbers: false,
  };
  ctx.save();
  drawTokens(ctx, tokenState, vp);
  ctx.restore();
  fit();

  if (s.today) {
    // As in the app: a canvas of its own above the tokens.
    layer.width = ctx.canvas.width;
    layer.height = ctx.canvas.height;
    const over = layer.getContext('2d')!;
    over.setTransform(scale * zoom, 0, 0, scale * zoom, 0, 0);
    drawAreas(over, {
      areas: s.spells.map((x) => x.area), frame: FRAME, showGmOnly: true, now: s.t * 1000, selectedId: null, highlighted: [], visible: null,
      cache: createAreaFxCache(), lightMap: !s.dark, dotTokens: tokens.map((t) => ({ ...middle(t), r: CELL / 2, position: t.position, size: t.size })),
    }, vp);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(layer, 0, 0);
    return;
  }

  for (const x of lasting) { ctx.save(); drawOver(draw(x), !!s.player); ctx.restore(); }
  if (instant) drawBurst(draw(FIREBALL), areaPath(FIREBALL.area, FRAME).origin, s.cast ?? 9, 0.18);

  // The dots on a token for each area it stands in stay as today, but none for a creature the dark or the fog hides from a player.
  const unseen = (t: Token) => !!s.player && lasting.some((x) => (x.look === 'darkness' || x.look === 'fogCloud')
    && areaHitsToken(areaPath(x.area, FRAME).outline, FRAME, t, areaHitFor(x.area, FRAME)));
  for (const t of tokens.filter((x) => !unseen(x))) {
    const p = middle(t);
    const hit = s.spells.filter((x) => (x !== FIREBALL || instant) && areaHitsToken(areaPath(x.area, FRAME).outline, FRAME, t, areaHitFor(x.area, FRAME)));
    hit.slice(0, 3).forEach((x, i) => {
      ctx.beginPath();
      ctx.arc(p.x + CELL * 0.45 - i * (CELL * 0.25 + 2 / zoom), p.y - CELL * 0.45, CELL * 0.125, 0, Math.PI * 2);
      ctx.fillStyle = `rgb(${COLOUR[x.look]})`;
      ctx.fill();
      ctx.lineWidth = 1.5 / zoom;
      ctx.strokeStyle = 'rgb(9, 9, 8)';
      ctx.stroke();
    });
  }

  // The names, on the top edge as today.
  for (const x of s.spells) {
    if (x === FIREBALL && (!instant || (s.left ?? 1) < 0.5)) continue;
    const box = areaBounds(areaPath(x.area, FRAME).outline);
    const font = 12 / zoom, cx = (box.minX + box.maxX) / 2;
    ctx.font = plateFont(font);
    const wide = ctx.measureText(x.area.label ?? '').width + font * 2.45;
    const boxes = tokens.map((t) => ({ x: middle(t).x - CELL / 2, y: middle(t).y - CELL / 2, w: CELL, h: CELL + NAME_PLATE_HEIGHT / zoom }));
    const y = areaPlateY(box.minY, box.maxY, { x: cx - wide / 2, y: 0, w: wide, h: plateHeight(font) }, boxes, ROWS * CELL);
    drawMapTip(ctx, x.area.label ?? '', cx, Math.max(y, 14 / zoom), font, 1 / zoom, { edge: `rgb(${COLOUR[x.look]})` });
  }
}

/** The film: 10.5 s. Aiming, the burst, the outline until the damage, then what lasts. */
function film(t: number): Scene {
  const ease = (x: number) => { const k = Math.min(1, Math.max(0, x)); return k * k * (3 - 2 * k); };
  const k = ease((t - 0.8) / 2.3);
  const from = { x: 7.6 * CELL, y: 8.4 * CELL };
  const to = { x: 4 * CELL, y: 4 * CELL };
  const aim = t >= 0.8 && t < 3.5 ? { x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k } : null;
  const cast = t < 3.5 || t >= 7.4 ? null : t - 3.5;
  return { t, dark: true, spells: MAIN, aim, cast, hurt: t >= 6.8, left: 1 - ease((t - 6.9) / 0.5) };
}

const PANELS: Array<{ title: string; note: string; scene: Scene }> = [
  { title: 'Heute', note: 'Alles liegt über den Tokens. Web und Darkness sind dieselbe graue Fläche.', scene: { t: 3, dark: true, today: true, spells: MAIN } },
  { title: 'Vorschlag', note: 'Fläche liegt auf dem Boden, die Mitte bleibt frei. Fireball zeigt nach dem Knall nur noch den Rand.', scene: { t: 3, dark: true, spells: MAIN, cast: 2 } },
  { title: 'Vorschlag beim Zielen', note: 'Neu gegenüber deiner Regel vom 20.12.: getroffene Felder und Ringe leuchten beim Zielen von selbst.', scene: { t: 3, dark: true, spells: MAIN, cast: null, aim: { x: 4 * CELL, y: 4 * CELL } } },
];
const LIGHT: Array<{ title: string; note: string; scene: Scene }> = [
  { title: 'Vorschlag, helle Karte', note: 'Dieselbe Szene im Moment des Knalls, Sicht der Spielleitung.', scene: { t: 3, dark: false, spells: MAIN, cast: 0.3 } },
  { title: 'Die übrigen eigenen Looks', note: 'Fog Cloud, Spirit Guardians, Silence, Spike Growth, Entangle, Grease, Wall of Fire.', scene: { t: 3, dark: false, spells: OTHERS, cast: null } },
  { title: 'Sicht der Spieler', note: 'Darkness und Fog Cloud decken ab, was in ihnen steht.', scene: { t: 3, dark: false, player: true, spells: [LASTING[1], OTHERS[0]], cast: null } },
];

function useMap(then: (map: HTMLImageElement) => void) {
  useEffect(() => {
    const map = new Image();
    map.onload = () => void document.fonts.ready.then(() => then(map));
    map.src = courtyard;
    // Once on mount: the pictures are fixed by the address.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

function Panel({ scene }: { scene: Scene }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useMap((map) => {
    const canvas = ref.current!;
    const scale = window.devicePixelRatio || 1;
    canvas.width = CSS_W * scale;
    canvas.height = ((CSS_W * ROWS) / COLS) * scale;
    paint(canvas.getContext('2d')!, map, scene, scale);
  });
  return <canvas ref={ref} className="block" style={{ width: CSS_W, height: (CSS_W * ROWS) / COLS }} />;
}

function Film() {
  const ref = useRef<HTMLCanvasElement>(null);
  useMap((map) => {
    const canvas = ref.current!;
    canvas.width = CSS_W * 2;
    canvas.height = ((CSS_W * ROWS) / COLS) * 2;
    const ctx = canvas.getContext('2d')!;
    Object.assign(window, { areaFrame: (t: number) => { paint(ctx, map, film(t), 2); return canvas.toDataURL('image/png'); } });
    paint(ctx, map, film(2), 2);
  });
  return <canvas ref={ref} className="block" style={{ width: CSS_W, height: (CSS_W * ROWS) / COLS }} />;
}

/** Frame time of the areas alone: six of them on 1180 x 820 at a device pixel ratio of 2. */
function bench() {
  const six = [FIREBALL, ...LASTING, OTHERS[1], OTHERS[6]];
  const canvas = document.createElement('canvas');
  canvas.width = 2360;
  canvas.height = 1640;
  const ctx = canvas.getContext('2d')!;
  const zoom = 820 / (ROWS * CELL);
  const flush = () => ctx.getImageData(0, 0, 1, 1);
  const measure = (frames: number, draw: (t: number) => void) => {
    const times: number[] = [];
    for (let i = 0; i < frames + 5; i++) {
      const started = performance.now();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(2 * zoom, 0, 0, 2 * zoom, 0, 0);
      draw(i / 30);
      flush();
      if (i >= 5) times.push(performance.now() - started);
    }
    times.sort((a, b) => a - b);
    return { median: times[Math.floor(times.length / 2)], p90: times[Math.floor(times.length * 0.9)] };
  };
  const state = (cache: ReturnType<typeof createAreaFxCache>, t: number) => ({
    areas: six.map((x) => x.area), frame: FRAME, showGmOnly: true, now: t * 1000, selectedId: null, highlighted: [], visible: null, cache,
  });
  const cache = createAreaFxCache();
  const proposal = (t: number, cast: number | null) => {
    for (const x of six) {
      const d = { ctx, outline: areaPath(x.area, FRAME).outline, look: x.look, t, cell: CELL, zoom, seed: x.area.id };
      ctx.save();
      if (x !== FIREBALL) { drawGround(d); drawOver(d, false); } else {
        if (cast !== null) drawBurst(d, areaPath(x.area, FRAME).origin, cast, 1);
        edge(ctx, d.outline, COLOUR.fire, zoom);
        if (cast !== null) drawBurst(d, areaPath(x.area, FRAME).origin, cast, 0.18);
      }
      ctx.restore();
    }
  };
  // Today's drawing: a fresh cache per frame is the cost of a first frame (the effects are made), a kept cache a running one (todayLevel 0 = full effects).
  const todayFirst = measure(40, (t) => drawAreas(ctx, state(createAreaFxCache(), t), viewport(zoom)));
  const today = measure(90, (t) => drawAreas(ctx, state(cache, t), viewport(zoom)));
  return {
    todayFirst, today, todayLevel: cache.budget.level,
    proposal: measure(90, (t) => proposal(t, null)),
    proposalBurst: measure(40, (t) => proposal(t, 0.3)),
  };
}

export default function AreaLook() {
  if (view === 'bench') {
    Object.assign(window, { areaBench: bench });
    return <main className="min-h-page bg-canvas p-4 text-ink">window.areaBench()</main>;
  }
  if (view === 'rest') return <Rest />;
  if (view === 'film') return <main className="bg-canvas"><Film /></main>;
  const panels = view === 'licht' ? LIGHT : PANELS;
  return (
    <main className="bg-canvas text-ink" style={{ width: CSS_W }}>
      {view === 'bild' && <h1 className="px-4 pb-2 pt-4 font-sans text-xl font-bold">Zauberflächen liegen auf der Karte und lassen die Tokens frei</h1>}
      {panels.map((p) => (
        <section key={p.title}>
          <h2 className="px-4 pt-4 font-sans text-base font-bold">{p.title}</h2>
          <p className="px-4 pb-3 pt-1 text-sm text-muted">{p.note}</p>
          <Panel scene={p.scene} />
        </section>
      ))}
    </main>
  );
}
