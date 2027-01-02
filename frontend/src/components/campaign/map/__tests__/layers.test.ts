/**
 * Pure draw-layer tests.
 *
 * The layers are `(ctx, state, viewport) => void` with no React — so
 * they can be exercised with a recording mock context. These tests
 * assert call shape (what got drawn), not pixels: enough to catch a
 * broken guard (players seeing hidden tokens, fog filling revealed
 * cells) without being brittle about styling.
 */

import { TOKEN_RING_HUES, hueColour } from '@/utils/tokenColours';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { drawGrid, gridLookOf, gridStroke, GRID_LOOK_DEFAULT } from '../layers/drawGrid';
import { cellCentre, cellOnMap } from '@/utils/tokenCentre';
import { drawFog } from '../layers/drawFog';
import { drawTokens, linkPath, TOKEN_RINGS_CLEARANCE, placeholderColor, type TokenDrawState } from '../layers/drawTokens';
import { drawWalls } from '../layers/drawWalls';
import { badgeLayout, badgeReach } from '../stateBadges';
import { coveredBy, furnitureScale, drawNamePlate, type MapBox } from '../namePlates';
import { drawFogSelection, type FogSelectionState } from '../layers/drawOverlays';
import { drawPings, PING_DURATION_MS, type ActivePing, type PingDrawState } from '../layers/drawPings';
import { drawSpiritLayer } from '../layers/drawBackground';
import { drawDynamicLighting, drawLightIcons, releaseMoving, GM_PREVIEW_DARKNESS_ALPHA } from '../layers/drawLights';
import type { MemoryPicture } from '../exploration';
import { flickers, moveFlames } from '../layers/fireGlow';
import { recordingContext } from '@/test/recordingCanvas';
import { computeVisionState, createVisionCache, wholeMapSight } from '../vision';
import { MAX_BACKING_PIXELS } from '../layerCanvas';
import type { Viewport } from '../layers/types';
import type { AreaOutline } from '@/utils/areaGeometry';
import { wallForPlayers } from '@/utils/doorLocks';
import type { Token } from '@/types';
import { TokenDisposition, TokenLayer, TokenType } from '@/types';
import type { FogState, LightSource, WallSegment } from '@/types/walls';

// ── Recording mock 2D context ────────────────────────────────────────────────

interface RecordedCall {
  method: string;
  args: unknown[];
  /** The fillStyle in force when a fillRect or fill was recorded. */
  fillStyle?: string;
}

type MockCtx = CanvasRenderingContext2D & { calls: RecordedCall[] };

function makeMockCtx(): MockCtx {
  const calls: RecordedCall[] = [];
  const record = (method: string) => (...args: unknown[]) => {
    calls.push({ method, args });
  };
  const gradient = { addColorStop: () => {} };
  return {
    calls,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 0,
    font: '',
    textAlign: 'start',
    textBaseline: 'alphabetic',
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    lineCap: 'butt',
    lineJoin: 'miter',
    filter: 'none',
    save: record('save'),
    restore: record('restore'),
    beginPath: record('beginPath'),
    closePath: record('closePath'),
    moveTo: record('moveTo'),
    lineTo: record('lineTo'),
    arc: record('arc'),
    rect: record('rect'),
    roundRect: record('roundRect'),
    stroke: record('stroke'),
    fill(this: { fillStyle: unknown }, ...args: unknown[]) { calls.push({ method: 'fill', args, fillStyle: String(this.fillStyle) }); },
    clip: record('clip'),
    fillRect(this: { fillStyle: unknown }, ...args: unknown[]) { calls.push({ method: 'fillRect', args, fillStyle: String(this.fillStyle) }); },
    strokeRect: record('strokeRect'),
    clearRect: record('clearRect'),
    drawImage: record('drawImage'),
    fillText: record('fillText'),
    strokeText: record('strokeText'),
    setLineDash: record('setLineDash'),
    setTransform: record('setTransform'),
    translate: record('translate'),
    scale: record('scale'),
    ellipse: record('ellipse'),
    measureText: (text: string) => ({ width: text.length * 6 }),
    createRadialGradient: () => gradient,
    getTransform: () => ({ a: 1 }),
  } as unknown as MockCtx;
}

function count(ctx: MockCtx, method: string): number {
  return ctx.calls.filter((c) => c.method === method).length;
}

function methods(ctx: MockCtx): string[] {
  return ctx.calls.map((c) => c.method);
}

// ── Fixtures ─────────────────────────────────────────────────────────────────

const viewport3x3: Viewport = {
  zoom: 1,
  panOffset: { x: 0, y: 0 },
  gridSize: 50,
  mapWidth: 3,
  mapHeight: 3,
};

function makeToken(id: string, overrides: Partial<Token> = {}): Token {
  return {
    id,
    characterId: null,
    name: `Token ${id}`,
    // A cached image always has an address in real use; the address decides
    // whether cached art is drawn (an obscured token arrives without one).
    imageUrl: `/api/assets/tokens/${id}`,
    position: { x: 0, y: 0 },
    size: { width: 1, height: 1 },
    layer: TokenLayer.TOKEN,
    visible: true,
    controlledBy: null,
    rotation: 0,
    conditions: [],
    metadata: {},
    type: TokenType.NPC,
    disposition: null,
    hp: null,
    showHpBar: false,
    ...overrides,
  } as Token;
}

const fakeImage = {} as HTMLImageElement;

function baseTokenState(overrides: Partial<TokenDrawState> = {}): TokenDrawState {
  return {
    tokens: [],
    // Each test token's picture is in the cache: without one it is drawn as a lettered disc with its own ring.
    tokenImages: new Map((overrides.tokens ?? []).map((t) => [t.id, fakeImage])),
    animatingTokens: new Map(),
    heldAt: {},
    now: Date.now(),
    draggedToken: null,
    heldDrawnAt: null,
    hoverTokenId: null,
    revealedCells: null,
    isGM: false,
    gmShowSpiritTokens: true,
    gmViewBothPlanes: true,
    spiritAccentColor: '#9370DB',
    characterHpCache: {},
    isOwnToken: () => false,
    currentTurnTokenId: null,
    pulsePhase: 0.5,
    peekTokenId: null,
    selectedTokenId: null,
    symbolSprites: new Map(),
    classIcons: {},
    nameMode: 'never',
    hpNumbers: true,
    ...overrides,
  };
}

// ── Tests ────────────────────────────────────────────────────────────────────

/** The canvases the browser has emptied without a word: no test canvas has pixels to look at. */
const emptied = vi.hoisted(() => new Set<HTMLCanvasElement>());
vi.mock('../canvasMark', () => ({ LOOK_EVERY_MS: 1000, markCanvas: () => undefined, holdsMark: (canvas: HTMLCanvasElement) => !emptied.has(canvas) }));

describe('grid look', () => {
  it('draws a map saved before the look as every grid was: black at 40 %, 2 px', () => {
    expect(gridLookOf({})).toEqual({ color: '#000000', opacity: 0.4, lineWidth: 2 });
    expect(gridStroke(gridLookOf({}), 1)).toEqual({ strokeStyle: 'rgba(0, 0, 0, 0.4)', lineWidth: 2 });
  });

  it("strokes in the scene's colour and opacity, its width kept on screen whatever the zoom", () => {
    const look = gridLookOf({ gridColor: '#38bdf8', gridOpacity: 0.6, gridLineWidth: 3 });
    expect(gridStroke(look, 2)).toEqual({ strokeStyle: 'rgba(56, 189, 248, 0.6)', lineWidth: 1.5 });
    expect(gridStroke({ ...look, lineWidth: 1 }, 0.5).lineWidth).toBe(2);
  });

  it('sets the stroke on the context it draws with', () => {
    const ctx = makeMockCtx();
    drawGrid(ctx, { color: '#ffffff', opacity: 1, lineWidth: 1 }, viewport3x3);
    expect(ctx.strokeStyle).toBe('rgba(255, 255, 255, 1)');
    expect(ctx.lineWidth).toBe(1 / viewport3x3.zoom);
  });
});

describe('drawGrid', () => {
  it('draws one line per grid boundary (N+1 vertical + N+1 horizontal), stroked once', () => {
    const ctx = makeMockCtx();
    drawGrid(ctx, GRID_LOOK_DEFAULT, viewport3x3);
    // 3×3 map → 4 vertical + 4 horizontal lines
    expect(count(ctx, 'moveTo')).toBe(8);
    expect(count(ctx, 'lineTo')).toBe(8);
    expect(count(ctx, 'stroke')).toBe(1);
  });

  it('moves the lines by the offset, within the frame', () => {
    const ctx = makeMockCtx();
    drawGrid(ctx, GRID_LOOK_DEFAULT, { ...viewport3x3, gridOffsetX: 10, gridOffsetY: 40 });
    const starts = ctx.calls.filter((c) => c.method === 'moveTo').map((c) => c.args as [number, number]);
    // x lines at 10, 60, 110; y lines at -10 (outside), 40, 90, 140
    expect(starts.filter(([, y]) => y === 0).map(([x]) => x)).toEqual([10, 60, 110]);
    expect(starts.filter(([x]) => x === 0).map(([, y]) => y)).toEqual([40, 90, 140]);
  });

  it('draws only the lines on screen', () => {
    const ctx = makeMockCtx();
    drawGrid(ctx, { ...GRID_LOOK_DEFAULT, visible: { minX: 60, minY: -20, maxX: 140, maxY: 40 } }, viewport3x3);
    const starts = ctx.calls.filter((c) => c.method === 'moveTo').map((c) => c.args as [number, number]);
    expect(starts).toEqual([[100, 0], [60, 0]]);
  });

  // Every edge of every hex on screen, and none twice: a segment drawn twice
  // shows darker where the grid's colour is see-through.
  it.each(['hexPointy', 'hexFlat'])('draws each edge of a %s grid once', (gridType) => {
    const ctx = makeMockCtx();
    const viewport: Viewport = { ...viewport3x3, mapWidth: 6, mapHeight: 5, gridType, gridOffsetX: 7, gridOffsetY: -3 };
    drawGrid(ctx, GRID_LOOK_DEFAULT, viewport);
    expect(count(ctx, 'clip')).toBe(1);
    expect(count(ctx, 'stroke')).toBe(1);
    const key = (a: number[], b: number[]) => [a, b].map((p) => p.map((n) => n.toFixed(3)).join(',')).sort().join('|');
    const segments: string[] = [];
    let at: number[] = [];
    for (const c of ctx.calls) {
      if (c.method === 'moveTo') at = c.args as number[];
      if (c.method === 'lineTo') { segments.push(key(at, c.args as number[])); at = c.args as number[]; }
    }
    expect(new Set(segments).size).toBe(segments.length);
    const frame = { width: 6, height: 5, gridSize: 50, gridType, gridOffsetX: 7, gridOffsetY: -3 };
    const drawn = new Set(segments);
    const r = 50 / Math.sqrt(3);
    for (let x = 0; x < 12; x++) {
      for (let y = 0; y < 12; y++) {
        if (!cellOnMap({ x, y }, frame)) continue;
        const c = cellCentre({ x, y }, frame);
        const corner = (k: number) => {
          const angle = (Math.PI / 3) * k + (gridType === 'hexPointy' ? Math.PI / 6 : 0);
          return [c.x + r * Math.cos(angle), c.y + r * Math.sin(angle)];
        };
        for (let k = 0; k < 6; k++) expect(drawn.has(key(corner(k), corner(k + 1)))).toBe(true);
      }
    }
  });
});

describe('drawFog', () => {
  // The cells covered by fog: those in the one shape filled for the hidden
  // cells, and those filled one by one as they fade.
  const fogged = (ctx: MockCtx) => count(ctx, 'rect') + count(ctx, 'fillRect');

  // Squares filled one by one each leave their edge part-painted where it
  // falls between screen pixels, and two part-painted edges side by side let
  // the picture under the fog through: a player saw the walls and the grid,
  // which lie on those edges, as faint lines. The hidden cells are now one
  // shape, filled once.
  it('fills every hidden cell as one shape, so no seam between two cells shows what is under them', () => {
    const ctx = makeMockCtx();
    drawFog(ctx, { isGM: false, fogState: null, revealedCells: new Set([4]), revealOpacity: new Map() }, viewport3x3);
    expect(count(ctx, 'fillRect')).toBe(0);
    expect(count(ctx, 'rect')).toBe(8);
    const fills = ctx.calls.filter((c) => c.method === 'fill');
    expect(fills).toHaveLength(1);
    expect(fills[0].fillStyle).toBe('rgba(15, 12, 25, 1)');
  });

  it('fills the DM\'s hidden cells as one shape too, so its fog has no lighter lines', () => {
    const ctx = makeMockCtx();
    drawFog(ctx, {
      isGM: true,
      fogState: { fogCols: 3, fogRows: 3, cellPx: 50, revealed: [true, false, false, false, false, false, false, false, true] },
      revealedCells: null,
      revealOpacity: new Map(),
    }, viewport3x3);
    expect(count(ctx, 'fillRect')).toBe(0);
    expect(ctx.calls.filter((c) => c.method === 'fill').map((c) => c.fillStyle)).toEqual(['rgba(15, 12, 25, 0.55)']);
  });

  it('player fog fills only unrevealed cells', () => {
    const ctx = makeMockCtx();
    drawFog(ctx, {
      isGM: false,
      fogState: null,
      revealedCells: new Set([0, 4]), // 2 of 9 cells revealed
      revealOpacity: new Map(),
    }, viewport3x3);
    expect(fogged(ctx)).toBe(7);
  });

  it('skips player fog entirely until fog data arrives (revealedCells null)', () => {
    const ctx = makeMockCtx();
    drawFog(ctx, { isGM: false, fogState: null, revealedCells: null, revealOpacity: new Map() }, viewport3x3);
    expect(ctx.calls).toHaveLength(0);
  });

  it('paints a player\'s unrevealed cells fully opaque, so nothing under them shows through', () => {
    const ctx = makeMockCtx();
    drawFog(ctx, { isGM: false, fogState: null, revealedCells: new Set([4]), revealOpacity: new Map() }, viewport3x3);
    expect(fogged(ctx)).toBe(8);
    for (const f of ctx.calls.filter((c) => c.method === 'fill')) expect(f.fillStyle).toBe('rgba(15, 12, 25, 1)');
  });

  it('keeps the DM\'s fog translucent, so the DM can still work under it', () => {
    const ctx = makeMockCtx();
    drawFog(ctx, {
      isGM: true,
      fogState: { fogCols: 3, fogRows: 3, cellPx: 50, revealed: [true, false, false, false, false, false, false, false, true] },
      revealedCells: null,
      revealOpacity: new Map(),
    }, viewport3x3);
    const fills = ctx.calls.filter((c) => c.method === 'fill' || c.method === 'fillRect');
    expect(fills.length).toBeGreaterThan(0);
    for (const f of fills) expect(f.fillStyle).toBe('rgba(15, 12, 25, 0.55)');
  });

  it('leaves the cells a player\'s own tokens stand on clear, even when unrevealed', () => {
    const ctx = makeMockCtx();
    drawFog(ctx, {
      isGM: false,
      fogState: null,
      revealedCells: new Set([0]),
      exemptCells: new Set([4, 8]),
      revealOpacity: new Map(),
    }, viewport3x3);
    expect(fogged(ctx)).toBe(6);
  });

  it('player fog never reads the full fog grid, only the revealed set', () => {
    const ctx = makeMockCtx();
    drawFog(ctx, {
      isGM: false,
      fogState: { fogCols: 3, fogRows: 3, cellPx: 50, revealed: [true, false, false, false, false, false, false, false, true] },
      revealedCells: null,
      revealOpacity: new Map(),
    }, viewport3x3);
    expect(ctx.calls).toHaveLength(0);
  });

  // The fade was read only for cells still hidden, while the cells it was
  // started for were the ones just revealed, so nothing ever faded.
  it('fades the fog out over a cell a player has just had revealed', () => {
    const ctx = makeMockCtx();
    drawFog(ctx, { isGM: false, fogState: null, revealedCells: new Set([4]), revealOpacity: new Map([[4, 0.5]]) }, viewport3x3);
    expect(fogged(ctx)).toBe(9);
    expect(ctx.calls.filter((f) => f.method === 'fillRect' && f.fillStyle === 'rgba(15, 12, 25, 0.5)')).toHaveLength(1);
  });

  it('fades the DM\'s fog out the same way, from its own strength', () => {
    const ctx = makeMockCtx();
    drawFog(ctx, {
      isGM: true,
      fogState: { fogCols: 3, fogRows: 3, cellPx: 50, revealed: [true, false, false, false, false, false, false, false, true] },
      revealedCells: null,
      revealOpacity: new Map([[0, 0.5]]),
    }, viewport3x3);
    expect(fogged(ctx)).toBe(8);
    expect(ctx.calls.filter((f) => f.method === 'fillRect' && f.fillStyle === 'rgba(15, 12, 25, 0.275)')).toHaveLength(1);
  });

  it('draws a hidden cell at full strength whatever the fade holds', () => {
    const ctx = makeMockCtx();
    drawFog(ctx, { isGM: false, fogState: null, revealedCells: new Set([4]), revealOpacity: new Map([[0, 0.5]]) }, viewport3x3);
    expect(count(ctx, 'fillRect')).toBe(0);
    expect(ctx.calls.filter((c) => c.method === 'fill').map((c) => c.fillStyle)).toEqual(['rgba(15, 12, 25, 1)']);
  });

  it('DM fog uses the full fog grid, not revealedCells', () => {
    const ctx = makeMockCtx();
    drawFog(ctx, {
      isGM: true,
      fogState: { fogCols: 3, fogRows: 3, cellPx: 50, revealed: [true, false, false, false, false, false, false, false, true] },
      revealedCells: null,
      revealOpacity: new Map(),
    }, viewport3x3);
    expect(fogged(ctx)).toBe(7);
  });
});

describe('drawTokens', () => {
  it('pog tokens clip to a circle before drawing the image', () => {
    const ctx = makeMockCtx();
    drawTokens(ctx, baseTokenState({
      tokens: [makeToken('a')],
      tokenImages: new Map([['a', fakeImage]]),
    }), viewport3x3);

    const seq = methods(ctx);
    const arcIdx = seq.indexOf('arc');
    const clipIdx = seq.indexOf('clip');
    const drawIdx = seq.indexOf('drawImage');
    expect(arcIdx).toBeGreaterThanOrEqual(0);
    expect(clipIdx).toBeGreaterThan(arcIdx);
    expect(drawIdx).toBeGreaterThan(clipIdx);
  });

  // Someone else is carrying it: drawn where the frames put it, while the
  // position that sight and explored memory read stays where it was.
  it('draws a token someone is carrying where it is held', () => {
    const firstArcX = (heldAt: Record<string, { x: number; y: number }>) => {
      const ctx = makeMockCtx();
      drawTokens(ctx, baseTokenState({ tokens: [makeToken('a')], tokenImages: new Map([['a', fakeImage]]), heldAt }), viewport3x3);
      return ctx.calls.find((c) => c.method === 'arc')?.args[0];
    };
    expect(firstArcX({})).toBe(25);
    expect(firstArcX({ a: { x: 2, y: 0 } })).toBe(125);
  });

  it('full-art tokens clip to a rounded rect, not a circle', () => {
    const ctx = makeMockCtx();
    drawTokens(ctx, baseTokenState({
      tokens: [makeToken('a', { displayMode: 'full-art' } as Partial<Token>)],
      tokenImages: new Map([['a', fakeImage]]),
    }), viewport3x3);

    const seq = methods(ctx);
    expect(seq.indexOf('roundRect')).toBeGreaterThanOrEqual(0);
    expect(seq.indexOf('clip')).toBeGreaterThan(seq.indexOf('roundRect'));
    expect(count(ctx, 'drawImage')).toBe(1);
  });

  it('an obscured token is a plain shape with a question mark, even when its art is cached', () => {
    // A player receives it with no image address, as a plain creature with no
    // disposition. The GM's preview holds the real art under the same id, so
    // the address decides, not the cache.
    const veiled = makeToken('v', { obscured: true, name: '', imageUrl: '', type: TokenType.NPC, disposition: null });
    const ctx = makeMockCtx();
    drawTokens(ctx, baseTokenState({ tokens: [veiled], tokenImages: new Map([['v', fakeImage]]), isGM: false }), viewport3x3);
    expect(count(ctx, 'drawImage')).toBe(0);
    expect(ctx.calls.filter((c) => c.method === 'fillText' && c.args[0] === '?')).toHaveLength(1);
    expect(placeholderColor(veiled)).toBe(hueColour(TOKEN_RING_HUES.object));
  });

  it('keeps an obscured token\'s own colour for the DM, who sees it as it is', () => {
    // The grey the table sees comes from the mask (no kind, no disposition),
    // not from the flag, so the GM's lettered circle stays blue for a
    // character and red for a hostile.
    expect(placeholderColor(makeToken('v', { obscured: true, type: TokenType.PLAYER }))).toBe(hueColour(TOKEN_RING_HUES.player));
    expect(placeholderColor(makeToken('v', { obscured: true, type: TokenType.NPC, disposition: TokenDisposition.HOSTILE }))).toBe(hueColour(TOKEN_RING_HUES.hostile));
  });

  it('draws a token without a picture as the sketch: a ring a sixth of the radius, the letter 16 of 18', () => {
    const ctx = makeMockCtx();
    drawTokens(ctx, baseTokenState({ tokens: [makeToken('v', { name: 'Vex', imageUrl: '' })] }), viewport3x3);
    const radii = ctx.calls.filter((c) => c.method === 'arc').map((c) => c.args[2] as number);
    const disc = radii[0];
    expect(radii).toContain(disc - disc / 12);
    expect(ctx.font).toBe(`bold ${Math.max(12, disc * (16 / 18))}px 'Inter', system-ui, sans-serif`);
  });

  it('paints a letter in the ink on the sketch\'s disc', () => {
    const ctx = makeMockCtx();
    const letters: string[] = [];
    ctx.fillText = (text: string) => { letters.push(`${text} ${String(ctx.fillStyle)}`); };
    drawTokens(ctx, baseTokenState({ tokens: [makeToken('v', { name: 'Vex', imageUrl: '' })] }), viewport3x3);
    expect(ctx.calls.filter((c) => c.method === 'fill').map((c) => c.fillStyle)).toContain('rgb(32, 32, 30)');
    expect(letters).toContain('V rgb(236, 235, 232)');
  });

  it('rings a picture token in the lighter hue of its disposition, in every display mode', () => {
    for (const [disposition, colour] of [
      [TokenDisposition.HOSTILE, 'rgb(244 129 129)'], [TokenDisposition.FRIENDLY, 'rgb(29 181 85)'], [TokenDisposition.NEUTRAL, 'rgb(251 191 36)'],
    ] as const) {
      for (const displayMode of ['pog', 'top-down', 'full-art']) {
        const ctx = makeMockCtx();
        const painted: unknown[] = [];
        ctx.stroke = () => { painted.push(ctx.strokeStyle); };
        ctx.fillRect = () => { painted.push(ctx.fillStyle); };
        drawTokens(ctx, baseTokenState({
          tokens: [makeToken('a', { disposition, displayMode } as Partial<Token>)], tokenImages: new Map([['a', fakeImage]]),
        }), viewport3x3);
        expect(painted, `${displayMode} ${disposition}`).toContain(colour);
      }
    }
  });

  it('draws the drag ghost from cached art only when the token has an address', () => {
    // In Player Preview the dragged token is the masked one, whose id the
    // GM's image cache still holds under the real art.
    const veiled = makeToken('v', { obscured: true, name: '', imageUrl: '' });
    const ctx = makeMockCtx();
    drawTokens(ctx, baseTokenState({
      tokens: [veiled], tokenImages: new Map([['v', fakeImage]]), isGM: false,
      draggedToken: veiled, heldDrawnAt: { x: 1, y: 1 },
    }), viewport3x3);
    expect(count(ctx, 'drawImage')).toBe(0);
    expect(ctx.calls.filter((c) => c.method === 'fillText' && c.args[0] === '?').length).toBeGreaterThanOrEqual(1);
  });

  it('marks an obscured token for the DM, who still sees its art', () => {
    const veiled = makeToken('v', { obscured: true, imageUrl: '/api/assets/tokens/v' });
    const ctx = makeMockCtx();
    drawTokens(ctx, baseTokenState({ tokens: [veiled], tokenImages: new Map([['v', fakeImage]]), isGM: true }), viewport3x3);
    expect(count(ctx, 'drawImage')).toBe(1);
    expect(ctx.calls.filter((c) => c.method === 'fillText' && c.args[0] === '?')).toHaveLength(1);

    const plain = makeMockCtx();
    drawTokens(plain, baseTokenState({ tokens: [makeToken('p', { imageUrl: '/api/assets/tokens/p' })], tokenImages: new Map([['p', fakeImage]]), isGM: true }), viewport3x3);
    expect(plain.calls.filter((c) => c.method === 'fillText' && c.args[0] === '?')).toHaveLength(0);
  });

  // Mistwarden, 2026-11-27: the symbol look and the name plates.
  describe('a token with no picture', () => {
    const sprite = {} as HTMLCanvasElement;
    const goblin = makeToken('g', {
      name: 'Goblin', imageUrl: '', disposition: TokenDisposition.HOSTILE,
      statBlock: { creatureType: 'Small humanoid (goblinoid)' } as Token['statBlock'],
    });

    it('is drawn from its symbol\'s sprite, ringed in its disposition\'s colour, with no second ring', () => {
      const ctx = makeMockCtx();
      drawTokens(ctx, baseTokenState({ tokens: [goblin], symbolSprites: new Map([['humanoid', sprite]]), isGM: true }), viewport3x3);
      expect(ctx.calls.filter((c) => c.method === 'drawImage' && c.args[0] === sprite)).toHaveLength(1);
      expect(count(ctx, 'stroke')).toBe(2);
      expect(ctx.calls.some((c) => c.method === 'fillText' && c.args[0] === 'G')).toBe(false);
    });

    it('keeps its letter until the sprite is made, and for a token masked as obscured', () => {
      const loading = makeMockCtx();
      drawTokens(loading, baseTokenState({ tokens: [goblin], isGM: true }), viewport3x3);
      expect(loading.calls.some((c) => c.method === 'fillText' && c.args[0] === 'G')).toBe(true);
      const veiled = makeToken('v', { obscured: true, name: '', imageUrl: '', icon: 'person' });
      const masked = makeMockCtx();
      drawTokens(masked, baseTokenState({ tokens: [veiled], symbolSprites: new Map([['person', sprite]]), isGM: false }), viewport3x3);
      expect(count(masked, 'drawImage')).toBe(0);
      expect(masked.calls.some((c) => c.method === 'fillText' && c.args[0] === '?')).toBe(true);
    });

    it('shows its name\'s letter, ringed like a symbol, when nothing gives it a symbol', () => {
      const ctx = makeMockCtx();
      const varnir = makeToken('n', { name: 'Varnir', imageUrl: '', statBlock: null, disposition: TokenDisposition.HOSTILE });
      drawTokens(ctx, baseTokenState({ tokens: [varnir], symbolSprites: new Map([['person', sprite]]), isGM: true, nameMode: 'never' }), viewport3x3);
      expect(count(ctx, 'drawImage')).toBe(0);
      expect(ctx.calls.filter((c) => c.method === 'fillText').map((c) => c.args[0])).toEqual(['V']);
      expect(count(ctx, 'stroke')).toBe(2);
    });
  });

  describe('name plates', () => {
    const named = makeToken('n', { name: 'Goblin Archer' });
    const plates = (ctx: MockCtx, text: string) => ctx.calls.filter((c) => c.method === 'fillText' && c.args[0] === text).length;

    it('shows a name always, on the token pointed at or selected, or never', () => {
      const always = makeMockCtx();
      drawTokens(always, baseTokenState({ tokens: [named], nameMode: 'always' }), viewport3x3);
      expect(plates(always, 'Goblin Archer')).toBe(1);
      const idle = makeMockCtx();
      drawTokens(idle, baseTokenState({ tokens: [named], nameMode: 'hover' }), viewport3x3);
      expect(plates(idle, 'Goblin Archer')).toBe(0);
      for (const pointed of [{ hoverTokenId: 'n' }, { selectedTokenId: 'n' }]) {
        const ctx = makeMockCtx();
        drawTokens(ctx, baseTokenState({ tokens: [named], nameMode: 'hover', ...pointed }), viewport3x3);
        expect(plates(ctx, 'Goblin Archer')).toBe(1);
      }
      const never = makeMockCtx();
      drawTokens(never, baseTokenState({ tokens: [named], nameMode: 'never', hoverTokenId: 'n' }), viewport3x3);
      expect(plates(never, 'Goblin Archer')).toBe(0);
    });

    it('draws it smaller with the map zoomed out, never leaving it off', () => {
      const ctx = makeMockCtx();
      drawTokens(ctx, baseTokenState({ tokens: [named], nameMode: 'always' }), { ...viewport3x3, zoom: 0.5 });
      expect(plates(ctx, 'Goblin Archer')).toBe(1);
      // A cell of 25 screen pixels draws the plate at 25/56 of its full size.
      expect(ctx.calls.some((c) => c.method === 'scale' && Math.abs((c.args[0] as number) - (25 / 56) / 0.5) < 1e-9)).toBe(true);
    });

    it('shortens a long name with an ellipsis', () => {
      const ctx = makeMockCtx();
      drawTokens(ctx, baseTokenState({ tokens: [makeToken('l', { name: 'A'.repeat(40) })], nameMode: 'always' }), viewport3x3);
      const text = ctx.calls.filter((c) => c.method === 'fillText').pop()?.args[0] as string;
      expect(text.endsWith('…')).toBe(true);
      expect(text.length * 6).toBeLessThanOrEqual(120);
    });

    it('shows a question mark for a token masked as obscured, none for a blank name, and marks a hidden name for the DM', () => {
      const veiled = makeToken('v', { obscured: true, name: '', imageUrl: '' });
      const masked = makeMockCtx();
      drawTokens(masked, baseTokenState({ tokens: [veiled], nameMode: 'always', isGM: false }), viewport3x3);
      // The question mark on the shape and the one on its plate.
      expect(plates(masked, '?')).toBe(2);
      const blank = makeMockCtx();
      drawTokens(blank, baseTokenState({ tokens: [makeToken('b', { name: '' })], tokenImages: new Map([['b', fakeImage]]), nameMode: 'always' }), viewport3x3);
      expect(count(blank, 'fillText')).toBe(0);
      const gm = makeMockCtx();
      drawTokens(gm, baseTokenState({ tokens: [makeToken('h', { name: 'Spy', nameHidden: true })], nameMode: 'always', isGM: true }), viewport3x3);
      expect(plates(gm, 'Spy')).toBe(1);
      expect(count(gm, 'ellipse')).toBe(1);
    });
  });

  it('players never see hidden tokens; the DM sees them', () => {
    const hidden = makeToken('h', { visible: false });
    const images = new Map([['h', fakeImage]]);

    const playerCtx = makeMockCtx();
    drawTokens(playerCtx, baseTokenState({ tokens: [hidden], tokenImages: images, isGM: false }), viewport3x3);
    expect(count(playerCtx, 'drawImage')).toBe(0);

    const gmCtx = makeMockCtx();
    drawTokens(gmCtx, baseTokenState({ tokens: [hidden], tokenImages: images, isGM: true }), viewport3x3);
    expect(count(gmCtx, 'drawImage')).toBe(1);
  });

  it('fog hides other tokens from players but never their own', () => {
    // Token at (0,0) on a 3×3 map → fog row 2, col 0 → index 6. Not revealed.
    const token = makeToken('a');
    const images = new Map([['a', fakeImage]]);
    const revealedCells = new Set<number>(); // nothing revealed

    const strangerCtx = makeMockCtx();
    drawTokens(strangerCtx, baseTokenState({
      tokens: [token], tokenImages: images, revealedCells, isOwnToken: () => false,
    }), viewport3x3);
    expect(count(strangerCtx, 'drawImage')).toBe(0);

    const ownerCtx = makeMockCtx();
    drawTokens(ownerCtx, baseTokenState({
      tokens: [token], tokenImages: images, revealedCells, isOwnToken: () => true,
    }), viewport3x3);
    expect(count(ownerCtx, 'drawImage')).toBe(1);
  });

  it('tokens without images get a lettered placeholder circle', () => {
    const ctx = makeMockCtx();
    drawTokens(ctx, baseTokenState({ tokens: [makeToken('a', { name: 'Goblin' })], tokenImages: new Map() }), viewport3x3);
    expect(count(ctx, 'fillText')).toBe(1);
    expect(ctx.calls.find((c) => c.method === 'fillText')?.args[0]).toBe('G');
  });

  it('counts a condition named like a property every object has as a harmful state', () => {
    // A badge table read as a plain object found Object and its prototype for these.
    const ctx = makeMockCtx();
    drawTokens(ctx, baseTokenState({
      tokens: [makeToken('a', { name: 'Goblin', conditions: ['constructor', '__proto__', 'Prone'] })],
      tokenImages: new Map(),
    }), viewport3x3);
    const texts = ctx.calls.filter((c) => c.method === 'fillText').map((c) => c.args[0]);
    // The letter, then one harmful badge with its count.
    expect(texts).toEqual(['G', '3']);
  });

  // ── Turn highlight ───────────────────────────────────────────────────────
  // A plain NPC token with no disposition, HP, conditions or hover draws no
  // strokes at all, so stroke count isolates the turn ring: 2 (casing + core).

  describe('turn highlight', () => {
    /** Radii of every arc drawn, in call order. */
    function arcRadii(ctx: MockCtx): number[] {
      return ctx.calls.filter((c) => c.method === 'arc').map((c) => c.args[2] as number);
    }

    it('rings only the token whose turn it is', () => {
      const ctx = makeMockCtx();
      drawTokens(ctx, baseTokenState({
        tokens: [makeToken('a'), makeToken('b'), makeToken('c')],
        currentTurnTokenId: 'b',
      }), viewport3x3);

      expect(count(ctx, 'stroke')).toBe(2);
    });

    it('draws no ring when combat is inactive', () => {
      const ctx = makeMockCtx();
      drawTokens(ctx, baseTokenState({
        tokens: [makeToken('a'), makeToken('b')],
        currentTurnTokenId: null,
      }), viewport3x3);

      expect(count(ctx, 'stroke')).toBe(0);
    });

    it('draws no ring when the acting token is not on this map', () => {
      // Combat is keyed by campaign, not map — after a map switch the id can
      // reference a token that is no longer drawn.
      const ctx = makeMockCtx();
      drawTokens(ctx, baseTokenState({
        tokens: [makeToken('a')],
        currentTurnTokenId: 'gone',
      }), viewport3x3);

      expect(count(ctx, 'stroke')).toBe(0);
    });

    it('never reveals an acting token the player cannot see', () => {
      // The leak case: a GM-hidden ambusher takes its turn. The ring must be
      // skipped by the same guard that skips the token, or it betrays them.
      const hidden = makeToken('h', { visible: false });

      const playerCtx = makeMockCtx();
      drawTokens(playerCtx, baseTokenState({
        tokens: [hidden], currentTurnTokenId: 'h', isGM: false,
      }), viewport3x3);
      expect(count(playerCtx, 'stroke')).toBe(0);

      const gmCtx = makeMockCtx();
      drawTokens(gmCtx, baseTokenState({
        tokens: [hidden], currentTurnTokenId: 'h', isGM: true,
      }), viewport3x3);
      // The gold ring's two strokes: a hidden token has no ring of its own, only a mark.
      expect(count(gmCtx, 'stroke')).toBe(2);
    });

    it('never reveals an acting token hidden by fog', () => {
      // Token at (0,0) on a 3×3 map → fog index 6, unrevealed.
      const ctx = makeMockCtx();
      drawTokens(ctx, baseTokenState({
        tokens: [makeToken('a')],
        currentTurnTokenId: 'a',
        revealedCells: new Set<number>(),
        isOwnToken: () => false,
      }), viewport3x3);

      expect(count(ctx, 'stroke')).toBe(0);
    });

    it('is a dark band and a gold ring tight round the token: 3 px of dark, 5 px of gold, 1 px of dark edge', () => {
      const ctx = makeMockCtx();
      const strokes: string[] = [];
      const stroke = ctx.stroke.bind(ctx);
      ctx.stroke = () => { strokes.push(String(ctx.strokeStyle)); stroke(); };
      drawTokens(ctx, baseTokenState({ tokens: [makeToken('a')], currentTurnTokenId: 'a' }), viewport3x3);

      // The palette's background, then its warning gold (the theme's fallbacks in a test), no hex.
      expect(strokes).toEqual(['rgb(9, 9, 8)', 'rgb(232, 156, 24)']);
      // 1x1 token on a 50 px grid, radius 25: the band 25..34 (centre 29.5, 9 wide), the gold 28..33 (centre 30.5, 5 wide).
      expect(ctx.calls.filter((c) => c.method === 'arc' && (c.args[2] as number) > 25).map((c) => c.args[2])).toEqual([29.5, 30.5]);
      expect(ctx.calls.filter((c) => c.method === 'stroke').length).toBe(2);
      expect(ctx.calls.some((c) => c.method === 'setLineDash' && (c.args[0] as number[]).length > 0)).toBe(false);
    });

    it('does not breathe: the same ring at every pulse phase', () => {
      const radii = (phase: number) => {
        const ctx = makeMockCtx();
        drawTokens(ctx, baseTokenState({ tokens: [makeToken('a')], currentTurnTokenId: 'a', pulsePhase: phase }), viewport3x3);
        return arcRadii(ctx).filter((r) => r > 25);
      };
      expect(radii(0)).toEqual(radii(1));
    });

    it('starts past an NPC\'s disposition ring, so the ring never hides under it', () => {
      const ctx = makeMockCtx();
      drawTokens(ctx, baseTokenState({
        tokens: [makeToken('a', { disposition: TokenDisposition.HOSTILE })], currentTurnTokenId: 'a',
      }), viewport3x3);

      // The disposition ring is 3 wide (25..28): the band 28..37 (centre 32.5), the gold centre 33.5.
      expect(arcRadii(ctx).filter((r) => r > 28)).toEqual([32.5, 33.5]);
    });

    it('stays tight when state badges hang over the token\'s edge: they are drawn over the ring, they do not push it out', () => {
      const ctx = makeMockCtx();
      drawTokens(ctx, baseTokenState({ tokens: [makeToken('a', { conditions: ['Prone', 'Blessed'] })], currentTurnTokenId: 'a' }), viewport3x3);
      expect(arcRadii(ctx).filter((r) => r > 25 && r < 40)).toEqual([29.5, 30.5]);
    });

    it('follows the token shape — rounded rect for full-art', () => {
      const ctx = makeMockCtx();
      drawTokens(ctx, baseTokenState({
        tokens: [makeToken('a', { displayMode: 'full-art' } as Partial<Token>)],
        currentTurnTokenId: 'a',
        tokenImages: new Map(),
      }), viewport3x3);

      // No image, so the lettered disc still draws its circle with its ring
      // and edge; the turn ring itself must be the two rounded rects, not arcs.
      expect(count(ctx, 'roundRect')).toBe(2);
      expect(count(ctx, 'stroke')).toBe(4);
    });
  });

  describe('the acting token\'s name plate', () => {
    function plateOf(active: boolean) {
      const ctx = makeMockCtx();
      const fills: string[] = [];
      const fill = ctx.fill.bind(ctx);
      ctx.fill = () => { fills.push(String(ctx.fillStyle)); fill(); };
      drawTokens(ctx, baseTokenState({ tokens: [makeToken('a', { name: 'Maren' })], nameMode: 'always', currentTurnTokenId: active ? 'a' : null }), viewport3x3);
      // The plate is the translate to its top centre, then its pill fill.
      const at = ctx.calls.filter((c) => c.method === 'translate').map((c) => c.args as number[]).slice(-1)[0];
      return { y: at[1], fills };
    }

    it('is filled in the palette gold and stands under the ring, 2 px clear of its edge', () => {
      const plain = plateOf(false);
      const active = plateOf(true);
      expect(active.fills).toContain('rgb(232, 156, 24)');
      expect(plain.fills).not.toContain('rgb(232, 156, 24)');
      // Plain: 3 px (at the furniture scale) under the token. Active: under the ring's 9 px and 2 px more.
      expect(active.y - plain.y).toBeCloseTo(11 - 3 * furnitureScale(50), 5);
    });

    it('hangs under the outermost ring of a token that is only selected: the lilac ring, its edge and 2 px more', () => {
      const plateAt = (selected: boolean) => {
        const ctx = makeMockCtx();
        drawTokens(ctx, baseTokenState({ tokens: [makeToken('a', { name: 'Tamsin' })], nameMode: 'always', selectedTokenId: selected ? 'a' : null }), viewport3x3);
        return (ctx.calls.filter((c) => c.method === 'translate').map((c) => c.args as number[]).slice(-1)[0])[1];
      };
      // Plain: 3 px (at the furniture scale) under the token. Selected: 2 gap + 4 lilac + 1 edge, then 2.
      expect(plateAt(true) - plateAt(false)).toBeCloseTo(9 - 3 * furnitureScale(50), 5);
    });

    it('hangs 3 px of visible gap under a hostile NPC\'s disposition rim too: the rim (3) counts with the 1 px edge the other rings have', () => {
      const plateAt = (extra: Record<string, unknown>) => {
        const ctx = makeMockCtx();
        drawTokens(ctx, baseTokenState({ tokens: [makeToken('a', { name: 'Goblin', ...extra })], nameMode: 'always' }), viewport3x3);
        return (ctx.calls.filter((c) => c.method === 'translate').map((c) => c.args as number[]).slice(-1)[0])[1];
      };
      expect(plateAt({ disposition: TokenDisposition.HOSTILE }) - plateAt({})).toBeCloseTo(6 - 3 * furnitureScale(50), 5);
    });

    it('inks the name in the map\'s dark on the gold', () => {
      const ctx = makeMockCtx();
      const inks: string[] = [];
      const text = ctx.fillText.bind(ctx);
      ctx.fillText = (...a: Parameters<typeof ctx.fillText>) => { inks.push(String(ctx.fillStyle)); text(...a); };
      drawNamePlate(ctx, 0, 0, 1, 'Maren', { active: true });
      expect(inks).toEqual(['rgb(9, 9, 8)']);
    });
  });

  // ── Tracker-hover highlight ──────────────────────────────────────────────

  describe('tracker-hover highlight', () => {
    function arcRadii(ctx: MockCtx): number[] {
      return ctx.calls.filter((c) => c.method === 'arc').map((c) => c.args[2] as number);
    }

    it('washes only the pointed-at token and marks it with a pointer, no ring', () => {
      const peeked = makeMockCtx();
      drawTokens(peeked, baseTokenState({
        tokens: [makeToken('a'), makeToken('b')],
        peekTokenId: 'b',
      }), viewport3x3);

      const plain = makeMockCtx();
      drawTokens(plain, baseTokenState({
        tokens: [makeToken('a'), makeToken('b')],
      }), viewport3x3);

      expect(count(peeked, 'stroke')).toBe(0);
      // The wash over the pointed-at token, and the pointer's three discs (ring, edge, fill).
      expect(count(peeked, 'fill')).toBe(count(plain, 'fill') + 1 + 3);
    });

    it('leaves the mouse hover as its own thin outline: one stroke, no wash, no mark', () => {
      const hovered = makeMockCtx();
      drawTokens(hovered, baseTokenState({ tokens: [makeToken('a')], hoverTokenId: 'a', isGM: false }), viewport3x3);
      const plain = makeMockCtx();
      drawTokens(plain, baseTokenState({ tokens: [makeToken('a')], isGM: false }), viewport3x3);
      expect(count(hovered, 'stroke')).toBe(1);
      expect(count(hovered, 'fill')).toBe(count(plain, 'fill'));
    });

    it('draws nothing when no row is hovered', () => {
      const ctx = makeMockCtx();
      drawTokens(ctx, baseTokenState({
        tokens: [makeToken('a')], peekTokenId: null,
      }), viewport3x3);

      expect(count(ctx, 'stroke')).toBe(0);
    });

    it('never reveals a token the player cannot see', () => {
      // Hovering a hidden ambusher's row must not give its position away.
      const hidden = makeToken('h', { visible: false });

      const playerCtx = makeMockCtx();
      drawTokens(playerCtx, baseTokenState({
        tokens: [hidden], peekTokenId: 'h', isGM: false,
      }), viewport3x3);
      expect(count(playerCtx, 'stroke')).toBe(0);
      // Nor the wash or the pointer mark: nothing at all is drawn for it.
      expect(count(playerCtx, 'fill')).toBe(0);

      const gmCtx = makeMockCtx();
      drawTokens(gmCtx, baseTokenState({
        tokens: [hidden], peekTokenId: 'h', isGM: true,
      }), viewport3x3);
      expect(count(gmCtx, 'stroke')).toBe(0);
      expect(count(gmCtx, 'fill')).toBeGreaterThan(0);
    });

    it('leaves the gold ring as it is: a pointed-at acting token shows one ring, not two', () => {
      const ctx = makeMockCtx();
      drawTokens(ctx, baseTokenState({
        tokens: [makeToken('a')],
        currentTurnTokenId: 'a',
        peekTokenId: 'a',
      }), viewport3x3);

      expect(count(ctx, 'stroke')).toBe(2);
      expect(arcRadii(ctx).filter((r) => r > 25 && r < 40)).toEqual([29.5, 30.5]);
    });
  });
});

describe('the selection ring', () => {
  function arcRadii(ctx: MockCtx): number[] {
    return ctx.calls.filter((c) => c.method === 'arc').map((c) => c.args[2] as number);
  }

  it('rings only the selected token: solid, in the accent, 2 px of background between it and the token', () => {
    const ctx = makeMockCtx();
    const strokes: string[] = [];
    const stroke = ctx.stroke.bind(ctx);
    ctx.stroke = () => { strokes.push(String(ctx.strokeStyle)); stroke(); };
    drawTokens(ctx, baseTokenState({
      tokens: [makeToken('a'), makeToken('b', { position: { x: 2, y: 0 } })],
      selectedTokenId: 'b',
    }), viewport3x3);

    expect(count(ctx, 'stroke')).toBe(3); // background band + accent ring + dark edge
    expect(ctx.calls.some((c) => c.method === 'setLineDash' && (c.args[0] as number[]).length > 0)).toBe(false);
    // The palette's background, then its accent (the theme's fallbacks in a test), never the old cyan, then the background again as the edge.
    expect(strokes).toEqual(['rgb(9, 9, 8)', 'rgb(186, 175, 230)', 'rgb(9, 9, 8)']);
    // Around b, whose centre is (125, 125) on a 3-square map: the band 25..27, the ring 27..31, the edge 31..32.
    const ring = ctx.calls.filter((c) => c.method === 'arc' && (c.args[2] as number) > 25);
    expect(ring.map((c) => [c.args[0], c.args[1], c.args[2]])).toEqual([[125, 125, 26], [125, 125, 29], [125, 125, 31.5]]);
  });

  it("starts past an NPC's disposition ring, so the ring never paints over it", () => {
    const ctx = makeMockCtx();
    drawTokens(ctx, baseTokenState({
      tokens: [makeToken('a', { disposition: TokenDisposition.HOSTILE })],
      selectedTokenId: 'a',
    }), viewport3x3);

    // The disposition ring is 3 wide (25..28); the band 28..30, the ring 30..34, the edge 34..35.
    const ring = ctx.calls.filter((c) => c.method === 'arc' && (c.args[2] as number) > 27);
    expect(ring.map((c) => c.args[2])).toEqual([29, 32, 34.5]);
  });

  it('draws nothing with no token selected', () => {
    const ctx = makeMockCtx();
    drawTokens(ctx, baseTokenState({ tokens: [makeToken('a')] }), viewport3x3);

    expect(count(ctx, 'stroke')).toBe(0);
  });

  it("sits tight on a hidden token for the GM: the mark is no ring, so nothing lies between", () => {
    const ctx = makeMockCtx();
    drawTokens(ctx, baseTokenState({ tokens: [makeToken('a', { visible: false })], selectedTokenId: 'a', isGM: true }), viewport3x3);

    const ring = ctx.calls.filter((c) => c.method === 'arc' && (c.args[2] as number) > 25 && (c.args[2] as number) < 40);
    expect(ring.map((c) => c.args[2])).toEqual([26, 29, 31.5]);
  });

  it('sits inside the gold turn ring, which moves out past it, so both show at once', () => {
    const ctx = makeMockCtx();
    drawTokens(ctx, baseTokenState({
      tokens: [makeToken('a')],
      currentTurnTokenId: 'a',
      peekTokenId: 'a',
      selectedTokenId: 'a',
      pulsePhase: 1,
    }), viewport3x3);

    expect(count(ctx, 'stroke')).toBe(4); // no edge on the lilac: the gold's dark band lies outside it
    // Selection ring (band 26, lilac 29) reaches 31; the gold ring starts there (band 35.5, gold 36.5: 3 dark between, 5 gold).
    expect(arcRadii(ctx).filter((r) => r > 25 && r < 40)).toEqual([35.5, 36.5, 26, 29]);
  });

  it('keeps every ring inside the clearance the action bar and effect links start past, even on a hostile token acting and selected', () => {
    const ctx = makeMockCtx();
    drawTokens(ctx, baseTokenState({
      tokens: [makeToken('a', { disposition: TokenDisposition.HOSTILE })], currentTurnTokenId: 'a', selectedTokenId: 'a',
    }), viewport3x3);
    // The gold's dark band is the outermost ink, 9 wide from 25 + 3 (disposition) + 6 (selection): its centre is 38.5, its edge 43.
    expect(arcRadii(ctx).filter((r) => r > 25 && r < 39)).toContain(38.5);
    expect(43 - 25).toBeLessThanOrEqual(TOKEN_RINGS_CLEARANCE);
  });

  it('keeps the lilac ring inside the clearance with its dark edge, on a hostile token that is only selected', () => {
    const ctx = makeMockCtx();
    drawTokens(ctx, baseTokenState({
      tokens: [makeToken('a', { disposition: TokenDisposition.HOSTILE })], selectedTokenId: 'a',
    }), viewport3x3);
    // The edge is the outermost ink: 1 wide from 25 + 3 (disposition) + 6 (selection), its centre 34.5, its outer edge 35.
    expect(Math.max(...arcRadii(ctx).filter((r) => r > 25))).toBe(34.5);
    expect(35 - 25).toBeLessThanOrEqual(TOKEN_RINGS_CLEARANCE);
  });

  it('leaves the token itself the same size: the disc is 25 with and without the rings', () => {
    const discs = (extra: Partial<TokenDrawState>) => {
      const ctx = makeMockCtx();
      drawTokens(ctx, baseTokenState({ tokens: [makeToken('a')], ...extra }), viewport3x3);
      return arcRadii(ctx).filter((r) => r <= 25);
    };
    expect(discs({ currentTurnTokenId: 'a', selectedTokenId: 'a' })).toEqual(discs({}));
  });

  it('never shows where a token the player cannot see stands', () => {
    const hidden = makeToken('h', { visible: false });
    const fogged = makeToken('f', { position: { x: 2, y: 2 } });

    const ctx = makeMockCtx();
    drawTokens(ctx, baseTokenState({ tokens: [hidden], selectedTokenId: 'h' }), viewport3x3);
    expect(count(ctx, 'stroke')).toBe(0);

    // Fogged: only the middle cell (4) is revealed, and f stands in the top-right corner.
    const inFog = makeMockCtx();
    drawTokens(inFog, baseTokenState({ tokens: [fogged], selectedTokenId: 'f', revealedCells: new Set([4]) }), viewport3x3);
    expect(count(inFog, 'stroke')).toBe(0);
  });

  it('follows a held token on its ghost, which faces the way the token now faces', () => {
    const held = makeToken('a', { rotation: 0 });
    const ctx = makeMockCtx() as MockCtx & { rotate: (r: number) => void };
    ctx.rotate = (r: number) => { ctx.calls.push({ method: 'rotate', args: [r] }); };
    drawTokens(ctx, baseTokenState({
      // The store has turned it since it was picked up.
      tokens: [{ ...held, rotation: 90 }],
      draggedToken: held,
      heldDrawnAt: { x: 1, y: 1 },
      selectedTokenId: 'a',
    }), viewport3x3);

    const rotations = ctx.calls.filter((c) => c.method === 'rotate').map((c) => c.args[0] as number);
    expect(rotations).toHaveLength(1);
    expect(rotations[0]).toBeCloseTo(Math.PI / 2);
    // The ghost stands on the middle square, centre (75, 75), and carries the ring.
    const ring = ctx.calls.filter((c) => c.method === 'arc' && (c.args[2] as number) > 25);
    expect(ring.map((c) => [c.args[0], c.args[1], c.args[2]])).toEqual([[75, 75, 26], [75, 75, 29], [75, 75, 31.5]]);
  });
});

describe('the HP bar under a token', () => {
  const hurt = () => makeToken('a', { position: { x: 1, y: 1 }, hp: { current: 7, max: 13, temp: 4 } });
  it('writes current/max in it and temporary HP as +x after it, for the DM', () => {
    const ctx = makeMockCtx();
    drawTokens(ctx, baseTokenState({ tokens: [hurt()], isGM: true }), viewport3x3);
    expect(ctx.calls.some((c) => c.method === 'fillText' && c.args[0] === '7/13')).toBe(true);
    expect(ctx.calls.some((c) => c.method === 'fillText' && c.args[0] === '+4')).toBe(true);
  });

  it('leaves the numbers out when this device turned them off', () => {
    const ctx = makeMockCtx();
    drawTokens(ctx, baseTokenState({ tokens: [hurt()], isGM: true, hpNumbers: false }), viewport3x3);
    expect(ctx.calls.some((c) => c.method === 'fillText' && (c.args[0] === '7/13' || c.args[0] === '+4'))).toBe(false);
  });

  it('stands clear of the lilac selection ring, its dark edge and 2 px more, also with every bar level (a selected token\'s bar lay over the ring by about 4 px)', () => {
    const figureY = (extra: Record<string, unknown>, token = hurt()) => {
      const ctx = makeMockCtx();
      drawTokens(ctx, baseTokenState({ tokens: [token], isGM: true, ...extra }), viewport3x3);
      // The bar's top: the last translate before its figures.
      const at = ctx.calls.findIndex((c) => c.method === 'fillText' && String(c.args[0]).includes('7'));
      return (ctx.calls.slice(0, at).filter((c) => c.method === 'translate').slice(-1)[0].args as number[])[1];
    };
    // Plain: 3 px (at the furniture scale) over the token. Selected: 2 gap + 4 lilac + 1 edge, then 2.
    expect(figureY({}) - figureY({ selectedTokenId: 'a' })).toBeCloseTo(9 - 3 * furnitureScale(50), 5);
    // The level variant lifts every bar to the tallest badge's slot, which a plain token's ring (9 px) already clears; a hostile NPC's rim (3 px) pushes its ring past the slot, so its bar rises.
    const hostile = () => ({ ...hurt(), disposition: TokenDisposition.HOSTILE });
    expect(figureY({ barsLevel: true }) - figureY({ barsLevel: true, selectedTokenId: 'a' })).toBeGreaterThanOrEqual(0);
    expect(figureY({ barsLevel: true }, hostile()) - figureY({ barsLevel: true, selectedTokenId: 'a' }, hostile())).toBeGreaterThan(0);
  });

  it("shows a player no bar for a creature whose HP bar the DM keeps hidden", () => {
    const ctx = makeMockCtx();
    drawTokens(ctx, baseTokenState({ tokens: [{ ...hurt(), showHpBar: false }], isGM: false }), viewport3x3);
    expect(ctx.calls.some((c) => c.method === 'fillText' && String(c.args[0]).includes('/13'))).toBe(false);
  });
});

describe('a token hidden from the players', () => {
  it('is drawn for the DM at three quarters, with a mark at its upper left and no ring round it', () => {
    const hidden = makeToken('a', { position: { x: 1, y: 1 }, visible: false });
    const ctx = makeMockCtx();
    const alphas: number[] = [];
    const arc = ctx.arc.bind(ctx);
    ctx.arc = (x: number, y: number, r: number, s0: number, e: number, ccw?: boolean) => { alphas.push(ctx.globalAlpha); arc(x, y, r, s0, e, ccw); };
    drawTokens(ctx, baseTokenState({ tokens: [hidden], isGM: true }), viewport3x3);
    expect(alphas[0]).toBe(0.75);
    expect(ctx.calls.some((c) => c.method === 'setLineDash' && (c.args[0] as number[]).length > 0)).toBe(false);
    expect(count(ctx, 'stroke')).toBe(0);
    // The mark's three discs, centred on the rim at the upper left (drawn in the badges' own units, from the token's centre).
    expect(ctx.calls.filter((c) => c.method === 'arc' && Math.abs((c.args[0] as number) + 25 * Math.SQRT1_2) < 0.01).length).toBe(3);
  });

  it('draws no mark for a visible token, and none for a player', () => {
    const ctx = makeMockCtx();
    drawTokens(ctx, baseTokenState({ tokens: [makeToken('a', { position: { x: 1, y: 1 } })], isGM: true }), viewport3x3);
    expect(ctx.calls.some((c) => c.method === 'setLineDash' && (c.args[0] as number[]).length > 0)).toBe(false);
    expect(ctx.calls.filter((c) => c.method === 'arc' && Math.abs((c.args[0] as number) + 25 * Math.SQRT1_2) < 0.01).length).toBe(0);
  });

  it('shows a spirit-layer token to the GM with a mark and no dashed ring', () => {
    const ctx = makeMockCtx();
    drawTokens(ctx, baseTokenState({ tokens: [makeToken('a', { position: { x: 1, y: 1 }, layer: TokenLayer.SPIRIT })], isGM: true, gmShowSpiritTokens: true }), viewport3x3);
    expect(ctx.calls.some((c) => c.method === 'setLineDash' && (c.args[0] as number[]).length > 0)).toBe(false);
    expect(count(ctx, 'stroke')).toBe(0);
  });
});

describe('a held token', () => {
  /** Each arc drawn, with the opacity it was drawn at. */
  function recordArcs(ctx: MockCtx): Array<{ x: number; y: number; r: number; alpha: number }> {
    const arcs: Array<{ x: number; y: number; r: number; alpha: number }> = [];
    const record = ctx.arc.bind(ctx);
    ctx.arc = (x: number, y: number, r: number, start: number, end: number, ccw?: boolean) => {
      arcs.push({ x, y, r, alpha: ctx.globalAlpha });
      record(x, y, r, start, end, ccw);
    };
    return arcs;
  }

  // A finger has lifted, or a pen has gone out of range: no pointer is over
  // the map, and the held token was not drawn at all.
  it('is drawn faded on its own square while no pointer carries it', () => {
    const held = makeToken('a', { position: { x: 2, y: 0 } });
    const ctx = makeMockCtx();
    const arcs = recordArcs(ctx);
    drawTokens(ctx, baseTokenState({ tokens: [held], draggedToken: held, heldDrawnAt: { x: 2, y: 0 } }), viewport3x3);

    // Square (2, 0) is the bottom-right corner, centre (125, 125).
    expect(arcs).toEqual([{ x: 125, y: 125, r: 25, alpha: 0.6 }]);
    expect(count(ctx, 'stroke')).toBe(0);
  });

  it('carries the selection ring there when it is selected', () => {
    const held = makeToken('a', { position: { x: 2, y: 0 } });
    const ctx = makeMockCtx();
    const arcs = recordArcs(ctx);
    drawTokens(ctx, baseTokenState({ tokens: [held], draggedToken: held, heldDrawnAt: { x: 2, y: 0 }, selectedTokenId: 'a' }), viewport3x3);

    expect(arcs.map(({ x, y, r }) => [x, y, r])).toEqual([[125, 125, 25], [125, 125, 26], [125, 125, 29], [125, 125, 31.5]]);
    expect(count(ctx, 'stroke')).toBe(3);
  });

  it('is drawn once, as the faded copy, and nowhere else', () => {
    const held = makeToken('a', { position: { x: 2, y: 0 } });
    const ctx = makeMockCtx();
    const arcs = recordArcs(ctx);
    drawTokens(ctx, baseTokenState({ tokens: [held], draggedToken: held, heldDrawnAt: { x: 0, y: 2 } }), viewport3x3);

    expect(arcs).toEqual([{ x: 25, y: 25, r: 25, alpha: 0.6 }]);
  });
});

describe('drawWalls', () => {
  const wall: WallSegment = { id: 'w1', x1: 0, y1: 0, x2: 100, y2: 0, type: 'wall' };
  const door: WallSegment = { id: 'd1', x1: 100, y1: 0, x2: 150, y2: 0, type: 'door-closed' };

  function wallsState(overrides: Record<string, unknown> = {}) {
    return {
      wallSegments: [wall, door],
      isGM: false,
      wallColor: '#ff6600',
      hoveredWallId: null,
      selectedWallIds: new Set<string>(),
      hoveredDoorId: null,
      showEndpoints: false,
      showMarkers: true,
      dragEndpoint: null,
      selectedEndpoint: null,
      lightingEnabled: false,
      canSee: () => true,
      ...overrides,
    };
  }

  it('marks a secret and a stuck door for the DM, and draws a player none of it', () => {
    const secret: WallSegment = { ...door, type: 'door-locked', secret: true, stuck: true };
    const dm = makeMockCtx();
    drawWalls(dm, wallsState({ isGM: true, wallSegments: [secret] }), viewport3x3);
    expect(dm.calls.filter((c) => c.method === 'fillText').map((c) => c.args[0])).toEqual(['S']);
    const player = makeMockCtx();
    drawWalls(player, wallsState({ wallSegments: [secret].map(wallForPlayers) }), viewport3x3);
    const plain = makeMockCtx();
    drawWalls(plain, wallsState({ wallSegments: [] }), viewport3x3);
    expect(player.calls).toEqual(plain.calls);
    const open = makeMockCtx();
    drawWalls(open, wallsState({ isGM: true, wallSegments: [{ ...secret, type: 'door-open', stuck: undefined }] }), viewport3x3);
    expect(count(open, 'fillText')).toBe(0);
  });

  it('players with lighting OFF see doors and windows, and no wall: its lines would be the floor plan', () => {
    const ctx = makeMockCtx();
    drawWalls(ctx, wallsState({ wallSegments: [wall, door, { ...wall, id: 'w2', type: 'window' }] }), viewport3x3);
    // The door and the window: one moveTo/lineTo pair each, plus the door indicator arc
    expect(count(ctx, 'moveTo')).toBe(2);
    expect(count(ctx, 'arc')).toBe(1); // closed-door center dot
  });

  it('players with lighting ON see no doors they cannot see (the rule says so)', () => {
    const ctx = makeMockCtx();
    drawWalls(ctx, wallsState({ lightingEnabled: true, canSee: () => false }), viewport3x3);
    // Door filtered by the rule; walls not drawn under lighting
    expect(count(ctx, 'moveTo')).toBe(0);
  });

  it('players with lighting ON see a door the rule says they can see', () => {
    const ctx = makeMockCtx();
    drawWalls(ctx, wallsState({ lightingEnabled: true, canSee: () => true }), viewport3x3);
    expect(count(ctx, 'arc')).toBe(1); // the closed-door dot
  });

  it('DM sees all segments and endpoint nodes while a wall tool is active', () => {
    const ctx = makeMockCtx();
    drawWalls(ctx, wallsState({ isGM: true, showEndpoints: true }), viewport3x3);
    // 2 segments + 3 unique endpoints (100,0 shared junction)
    expect(count(ctx, 'moveTo')).toBeGreaterThanOrEqual(2);
    expect(count(ctx, 'arc')).toBe(1 + 3); // door dot + 3 endpoint nodes
  });

  it('DM with markers hidden is drawn the doors alone, which they open by clicking', () => {
    const ctx = makeMockCtx();
    drawWalls(ctx, wallsState({ isGM: true, showMarkers: false }), viewport3x3);
    expect(count(ctx, 'moveTo')).toBe(1); // the door, not the wall
    expect(count(ctx, 'arc')).toBe(1); // its closed-door dot
  });
});

describe('drawSpiritLayer', () => {
  const base = {
    spiritLayerImage: fakeImage,
    spiritLayerOpacity: 1,
    spiritActive: true,
    isInSpiritRealm: true,
    isGM: false,
    gmViewBothPlanes: true,
  };

  it('draws for a player in the spirit realm', () => {
    const ctx = makeMockCtx();
    drawSpiritLayer(ctx, base, viewport3x3);
    expect(count(ctx, 'drawImage')).toBe(1);
  });

  it('does not draw for a player outside the spirit realm', () => {
    const ctx = makeMockCtx();
    drawSpiritLayer(ctx, { ...base, spiritActive: false, isInSpiritRealm: false }, viewport3x3);
    expect(count(ctx, 'drawImage')).toBe(0);
  });

  it('DM in dual-plane mode sees a ghost hint even when spirit is inactive', () => {
    const ctx = makeMockCtx();
    drawSpiritLayer(ctx, { ...base, isGM: true, spiritActive: false, isInSpiritRealm: false }, viewport3x3);
    expect(count(ctx, 'drawImage')).toBe(1);
  });
});

describe('computeVisionState', () => {
  it('computes token centers in canvas coordinates (grid-Y flipped)', () => {
    const token = makeToken('a', { position: { x: 0, y: 0 }, sightRadius: 2 } as Partial<Token>);
    const vision = computeVisionState([token], [], [], viewport3x3);
    expect(vision.tokenVision).toHaveLength(1);
    // Token at bottom-left cell → center (25, (3 - 0 - 0.5) * 50 = 125)
    expect(vision.tokenVision[0].cx).toBe(25);
    expect(vision.tokenVision[0].cy).toBe(125);
    expect(vision.tokenVision[0].poly.points.length).toBeGreaterThan(2);
  });

  it('keeps every per-token list index-aligned with the tokens it was given', () => {
    // The canvas pairs tokens with their sight and vision entries by index to
    // build the viewers the visibility rule reads.
    const a = makeToken('a', { position: { x: 0, y: 0 }, sightRadius: 2 } as Partial<Token>);
    const b = makeToken('b', { position: { x: 2, y: 2 }, sightRadius: 0 } as Partial<Token>);
    const vision = computeVisionState([a, b], [], [], viewport3x3);
    expect(vision.tokenSight).toHaveLength(2);
    expect(vision.tokenVision).toHaveLength(2);
    expect(vision.tokenSight[0].cx).toBe(vision.tokenVision[0].cx);
    expect(vision.tokenSight[1].cx).toBe(vision.tokenVision[1].cx);
    expect(vision.tokenVision[0].poly.points.length).toBeGreaterThan(2); // has darkvision
    expect(vision.tokenVision[1].poly.points).toHaveLength(0);           // has none
  });
});

/**
 * Dynamic lighting: what a light is allowed to reveal.
 *
 * Each light is clipped to its own visibility polygon, which gives it wall
 * shadows — but that only says where the light falls, not who can see where it
 * falls. Adding it straight to the coverage mask meant every lit patch anywhere
 * was subtracted from the fog, so a lamp inside a sealed room lit that room for
 * a player standing outside it, and the server sent them the creatures in it.
 *
 * The light layer is therefore intersected with the viewer's line of sight
 * before it joins the mask. These pin that the intersection happens at all,
 * which a refactor could otherwise drop in silence.
 */
describe('drawDynamicLighting', () => {
  interface OpCall { method: string; op: string; fillStyle: string; filter: string; alpha: number; src?: unknown; args: unknown[] }

  /**
   * A context that records the composite operation and fill style in force at
   * each call, what each drawImage draws from, and every radial gradient made.
   */
  function makeOpRecorder(): { ctx: CanvasRenderingContext2D; ops: OpCall[]; gradients: number[][] } {
    const ops: OpCall[] = [];
    const gradients: number[][] = [];
    const gradient = { addColorStop: () => {} };
    const ctx = {
      canvas: { width: 150, height: 150 },
      getTransform: () => ({ a: 1, e: 0, f: 0 }),
      globalCompositeOperation: 'source-over',
      fillStyle: '', filter: 'none', globalAlpha: 1, imageSmoothingEnabled: true,
      createRadialGradient: (...args: number[]) => { gradients.push(args); return gradient; },
    } as unknown as CanvasRenderingContext2D & { globalCompositeOperation: string; fillStyle: string; filter: string };
    for (const m of ['save', 'restore', 'beginPath', 'closePath', 'moveTo', 'lineTo', 'rect',
      'arc', 'fill', 'stroke', 'clip', 'fillRect', 'clearRect', 'drawImage', 'setTransform', 'translate', 'scale']) {
      (ctx as unknown as Record<string, unknown>)[m] = (...args: unknown[]) =>
        ops.push({ method: m, op: ctx.globalCompositeOperation, fillStyle: String(ctx.fillStyle), filter: String(ctx.filter), alpha: Number(ctx.globalAlpha), src: args[0], args });
    }
    return { ctx, ops, gradients };
  }

  /** Remembered ground of a map of `width` by `height` parts, with no wall it ends at. */
  const remembered = (width: number, height: number): MemoryPicture => ({
    corners: { width: width + 1, height: height + 1 } as unknown as HTMLCanvasElement,
    upToWalls: [],
    behindWalls: [],
  });

  /** A holder whose canvas is already the right size, so ensureCanvas reuses it. */
  const holderFor = (ctx: CanvasRenderingContext2D, w: number, h: number) => ({
    current: { width: w, height: h, getContext: () => ctx } as unknown as HTMLCanvasElement,
  });

  const viewport: Viewport = { zoom: 1, panOffset: { x: 0, y: 0 }, gridSize: 50, mapWidth: 3, mapHeight: 3 };
  const W = 150, H = 150;
  const terrain = { width: W, height: H } as unknown as HTMLCanvasElement;
  const light = { id: 'l1', x: 75, y: 75, brightRadius: 1, dimRadius: 2, color: '#ffaa00', enabled: true };

  function run(opts: {
    withLight: boolean; globalIllumination?: boolean; sightRadius?: number; noTokens?: boolean; withMemory?: boolean;
    /** The GM's lighting preview: no viewer token, the whole map in sight. */
    wholeMap?: boolean;
    /** The whole map as the sight, without the GM's preview flag, as nothing a player draws sets it. */
    wholeMapUnflagged?: boolean;
    /** The viewer's token, but no sight polygon for it (none drawn yet). */
    noSight?: boolean;
    /** Magical darkness on the map. */
    darkness?: AreaOutline[];
    /** The viewer's senses beyond darkvision (utils/visibilityRule.ts sensesOf). */
    senses?: Partial<Token>;
  }) {
    const main = makeOpRecorder();
    const lighting = makeOpRecorder();
    const coverage = makeOpRecorder();
    const lightOnly = makeOpRecorder();
    const memory = makeOpRecorder();
    const edge = makeOpRecorder();
    const explored = opts.withMemory ? remembered(24, 24) : null;
    const token = makeToken('a', { sightRadius: opts.sightRadius ?? 0, ...opts.senses } as Partial<Token>);
    const myTokens = opts.noTokens || opts.wholeMap || opts.wholeMapUnflagged ? [] : [token];
    const gi = opts.globalIllumination ?? false;
    const vision = computeVisionState(myTokens, opts.withLight ? [light] : [], [], viewport, { globalIllumination: gi });

    const lightHolder = holderFor(lightOnly.ctx, W, H);
    const lightingHolder = holderFor(lighting.ctx, W, H);
    const coverageHolder = holderFor(coverage.ctx, W, H);
    const edgeHolder = holderFor(edge.ctx, W / 2, H / 2);
    drawDynamicLighting(main.ctx, {
      myTokens,
      enabledLights: opts.withLight ? [light] : [],
      tokenVision: vision.tokenVision,
      tokenSight: opts.wholeMap || opts.wholeMapUnflagged ? [wholeMapSight(W, H)] : opts.noSight ? [] : vision.tokenSight,
      lightVision: vision.lightVision,
      globalIllumination: gi,
      darkness: opts.darkness,
      lightingCanvas: lightingHolder,
      coverageCanvas: coverageHolder,
      lightCanvas: lightHolder,
      explored,
      ground: (ctx) => ctx.drawImage(terrain, 0, 0),
      edgeCanvas: edgeHolder,
      blurCanvas: holderFor(edge.ctx, W / 2, H / 2),
      wideCanvas: holderFor(makeOpRecorder().ctx, W / 2, H / 2),
      greyCanvas: holderFor(memory.ctx, W / 2, H / 2),
      compositeCache: { current: null },
      gmPreview: opts.wholeMap,
    }, viewport);

    return { main, lighting, lightOnly, coverage, memory, edge, explored, edgeCanvas: edgeHolder.current, lightCanvas: lightHolder.current, coverageCanvas: coverageHolder.current, lightingCanvas: lightingHolder.current };
  }

  // Remembered ground out of sight is dimmed by the memory pass, so it comes
  // out of the darkness. Ground in sight is remembered too, though, and taking
  // all of it out left dim light as clear as bright on any map that remembers:
  // the darkness is cut by the remembered ground less what is in sight now.
  it('takes only remembered ground out of sight out of the darkness, so dim light in sight stays dim', () => {
    const { lighting, edge, explored, edgeCanvas, lightCanvas } = run({ withLight: false, withMemory: true });
    // What the picture lacks, twice, and what that leaves: all on one canvas, so a blank picture shows nothing.
    const from = edge.ops.findIndex((c) => c.src === explored!.corners);
    expect(edge.ops.slice(from, from + 4).map((c) => [c.method, c.op])).toEqual([['drawImage', 'copy'], ['fillRect', 'source-out'], ['drawImage', 'lighter'], ['fillRect', 'source-out']]);
    expect(edge.ops[from + 2].src).toBe(edgeCanvas);
    const at = lighting.ops.findIndex((c) => c.src === edgeCanvas);
    expect(lighting.ops[at].op).toBe('copy');
    const draws = lighting.ops.slice(at + 1).filter((c) => c.method === 'drawImage').map((c) => [c.src, c.op]);
    expect(draws).toEqual([
      // Kept where it is dark now, and then taken out of that darkness.
      [lightCanvas, 'destination-in'], [lightCanvas, 'destination-in'], [lightCanvas, 'destination-in'], [lightCanvas, 'destination-in'],
      [lightCanvas, 'source-out'],
    ]);
  });

  // Magical darkness (visibilityRule.ts): nothing but the viewer's own square
  // is lit in it, and a light in it is smothered.
  describe('with magical darkness', () => {
    const around = (x: number, y: number): AreaOutline => ({ kind: 'circle', centre: { x, y }, radius: 20 });
    const clips = (ops: { method: string; args: unknown[] }[]) => ops.filter((c) => c.method === 'clip' && c.args[0] === 'evenodd');

    it('a light inside it makes no glow, one outside does', () => {
      expect(run({ withLight: true, darkness: [around(75, 75)] }).lightOnly.gradients).toHaveLength(0);
      expect(run({ withLight: true, darkness: [around(10, 10)] }).lightOnly.gradients).toHaveLength(2);
      expect(run({ withLight: true }).lightOnly.gradients).toHaveLength(2);
    });

    it('keeps global light and the light layer out of it by clipping, and only then', () => {
      expect(clips(run({ withLight: false, globalIllumination: true }).coverage.ops)).toHaveLength(0);
      // The sight fill and the light layer each draw clear of the one area.
      expect(clips(run({ withLight: false, globalIllumination: true, darkness: [around(75, 75)] }).coverage.ops)).toHaveLength(2);
    });

    it('darkvision is clipped clear of the area and of the ground behind it', () => {
      const { coverage } = run({ withLight: false, sightRadius: 3, darkness: [around(100, 75)] });
      // Per sight fill: the area and its shadow; the light layer: the area.
      expect(clips(coverage.ops)).toHaveLength(3);
    });
  });

  // Senses beyond darkvision (visibilityRule.ts): one union of what each reaches, drawn at dim,
  // so a creature's overlapping senses stay dim and do not add up to bright.
  describe('with senses beyond darkvision', () => {
    const around = (x: number, y: number): AreaOutline => ({ kind: 'circle', centre: { x, y }, radius: 20 });
    const clips = (ops: { method: string; args: unknown[] }[]) => ops.filter((c) => c.method === 'clip' && c.args[0] === 'evenodd');
    // What is added to the coverage at dim: a drawImage of the scratch canvas (the fog canvas, before the fog is built on it).
    const dimUnions = (r: ReturnType<typeof run>) => r.coverage.ops.filter((c) => c.method === 'drawImage' && c.op === 'lighter' && c.src === r.lightingCanvas);

    it('draws nothing of its own for a viewer with darkvision alone', () => {
      expect(dimUnions(run({ withLight: false, sightRadius: 3 }))).toHaveLength(0);
    });

    it('draws one union per viewer with truesight, blindsight or darkvision that ignores magical darkness', () => {
      for (const senses of [{ truesightRadius: 2 }, { blindsightRadius: 2 }, { ignoresMagicalDarkness: true }] as Partial<Token>[]) {
        expect(dimUnions(run({ withLight: false, sightRadius: 3, senses }))).toHaveLength(1);
      }
    });

    it('blindsight is a disc with no clip: not by line of sight, not clear of darkness', () => {
      const { lighting } = run({ withLight: false, senses: { blindsightRadius: 2 }, darkness: [around(75, 75)] });
      expect(lighting.ops.filter((c) => c.method === 'arc' && c.args[2] === 100)).toHaveLength(1);
      // Only the darkvision pass (none here, no radius) would clip clear of the darkness.
      expect(clips(lighting.ops)).toHaveLength(0);
    });

    it('truesight is drawn clipped to its radius, not clear of the darkness', () => {
      const { lighting } = run({ withLight: false, senses: { truesightRadius: 2 }, darkness: [around(75, 75)] });
      expect(clips(lighting.ops)).toHaveLength(0);
      expect(lighting.ops.some((c) => c.method === 'clip' && c.args.length === 0)).toBe(true);
    });

    it('darkvision that ignores magical darkness is not clipped clear of it, one that does not is', () => {
      const dark = [around(100, 75)];
      expect(clips(run({ withLight: false, sightRadius: 3, senses: { ignoresMagicalDarkness: true }, darkness: dark }).lighting.ops)).toHaveLength(0);
      // The plain darkvision draws on the coverage canvas itself, clear of the area and its shadow.
      expect(clips(run({ withLight: false, sightRadius: 3, darkness: dark }).coverage.ops)).toHaveLength(3);
      // A truesight viewer with plain darkvision keeps its darkvision clear of the darkness, in the union.
      expect(clips(run({ withLight: false, sightRadius: 3, senses: { truesightRadius: 1 }, darkness: dark }).lighting.ops).length).toBeGreaterThan(0);
    });

    it('under global illumination, a viewer with truesight is still drawn', () => {
      expect(dimUnions(run({ withLight: false, globalIllumination: true, senses: { truesightRadius: 2 }, darkness: [around(75, 75)] }))).toHaveLength(1);
    });
  });

  // Hard circles read as stickers on the map; each zone's edge now fades over
  // a band centred on its radius, so bright blends into dim and dim into dark.
  it('feathers each light zone into the next with a radial gradient across its edge', () => {
    const { lightOnly } = run({ withLight: true });
    // light: bright 1 square (50 px), dim 2 squares (100 px), at (75, 75)
    const bands = lightOnly.gradients.map(([, , r0, , , r1]) => [r0, r1]);
    expect(bands).toHaveLength(2);
    for (const [[r0, r1], radius] of [[bands[0], 100], [bands[1], 50]] as const) {
      expect(r0).toBeLessThan(radius);
      expect(r1).toBeGreaterThan(radius);
      expect((r0 + r1) / 2).toBeCloseTo(radius);
    }
  });

  it('draws remembered ground as a grey, darker copy of the terrain, masked to what is out of sight', () => {
    const { memory, main, lightOnly, lightCanvas } = run({ withLight: false, withMemory: true });
    // terrain copy, desaturated, darkened, then kept only where it is dark now
    // The last quarter: the others are on the soft edge's canvases.
    expect(memory.ops.filter((c) => c.method === 'fillRect' || c.method === 'drawImage').map((c) => [c.op, c.method === 'drawImage' ? c.args : c.fillStyle])).toEqual([
      ['source-over', [terrain, 0, 0]],
      ['saturation', '#808080'],
      ['source-over', 'rgba(15, 12, 25, 0.65)'],
      ['destination-in', [lightCanvas, -75, -75]],
    ]);
    // One draw does for four: the mask is taken by itself twice when it is made, after the darkness was made from it.
    expect(lightOnly.ops.slice(-2).map((c) => [c.method, c.op, c.src])).toEqual([
      ['drawImage', 'destination-in', lightCanvas], ['drawImage', 'destination-in', lightCanvas],
    ]);
    expect(main.ops.filter((c) => c.method === 'drawImage')).toHaveLength(5); // the memory's quarters, the darkness
  });

  // WebKit's canvas has no filter, so a blur by one left every edge hard on
  // an iPad. What the edge looks like is e2e/lighting.spec.ts.
  it('uses no canvas filter, and lays the darkness over the map in one piece', () => {
    const { main, lighting, lightOnly, coverage, memory, edge, lightingCanvas } = run({ withLight: true, withMemory: true });
    for (const { ops } of [main, lighting, lightOnly, coverage, memory, edge]) expect(ops.every((c) => c.filter === 'none')).toBe(true);
    expect(main.ops.filter((c) => c.method === 'drawImage' && c.src === lightingCanvas).map((c) => c.args)).toEqual([[lightingCanvas, 0, 0, W, H]]);
  });

  it('runs no memory pass when nothing is remembered', () => {
    const { memory, lighting, lightCanvas } = run({ withLight: false });
    expect(memory.ops).toHaveLength(0);
    expect(lighting.ops.filter((c) => c.op === 'destination-in')).toHaveLength(0);
    expect(lighting.ops[lighting.ops.length - 1]).toMatchObject({ method: 'drawImage', src: lightCanvas });
  });

  const fillsAt = (r: { ops: OpCall[] }, alpha: string) =>
    r.ops.filter((c) => c.method === 'fill' && c.op === 'lighter' && c.fillStyle === `rgba(255, 255, 255, ${alpha})`);

  it('under global illumination, fills the whole line of sight as bright', () => {
    const { coverage } = run({ withLight: false, globalIllumination: true });
    expect(fillsAt(coverage, '1').length).toBeGreaterThan(0);
    expect(fillsAt(coverage, '0.5')).toHaveLength(0);
  });

  it('with no darkvision, fills only the viewer\'s own square, and as dim', () => {
    const { coverage } = run({ withLight: false });
    expect(fillsAt(coverage, '1')).toHaveLength(0);
    const dim = fillsAt(coverage, '0.5');
    expect(dim).toHaveLength(1); // the own-square disc
    expect(coverage.ops.some((c) => c.method === 'arc' && c.op === 'lighter')).toBe(true);
  });

  it('darkvision fills its reach as dim', () => {
    const { coverage } = run({ withLight: false, sightRadius: 2 });
    expect(fillsAt(coverage, '0.5').length).toBeGreaterThanOrEqual(2); // reach polygon + own square
    expect(fillsAt(coverage, '1')).toHaveLength(0);
  });

  it('paints the darkness fully opaque', () => {
    const { lightOnly } = run({ withLight: true });
    expect(lightOnly.ops.some((c) => c.method === 'fillRect' && c.fillStyle === 'rgba(15, 12, 25, 1)')).toBe(true);
    expect(lightOnly.ops.some((c) => c.fillStyle === 'rgba(15, 12, 25, 0.95)')).toBe(false);
  });

  it('with no viewer token, paints everything dark even when lights are on', () => {
    const { main, coverage } = run({ withLight: true, noTokens: true });
    expect(main.ops.filter((c) => c.method === 'fillRect' && c.fillStyle === 'rgba(15, 12, 25, 1)')).toHaveLength(1);
    expect(main.ops.some((c) => c.method === 'drawImage')).toBe(false);
    expect(coverage.ops).toHaveLength(0);
  });

  // The GM's lighting preview looks through no token: the whole map is in
  // sight, so the lights alone decide what is dark.
  it('with the whole map in sight and no token, cuts the lights out of the darkness', () => {
    const { main, lightOnly, coverage } = run({ withLight: true, wholeMap: true });
    expect(main.ops.filter((c) => c.method === 'fillRect' && c.fillStyle === 'rgba(15, 12, 25, 1)')).toHaveLength(0);
    expect(lightOnly.ops.some((c) => c.method === 'fillRect' && c.fillStyle === 'rgba(15, 12, 25, 1)')).toBe(true);
    expect(lightOnly.gradients).toHaveLength(2); // the light's dim and bright zones
    expect(coverage.ops.some((c) => c.method === 'drawImage')).toBe(true);
    expect(fillsAt(coverage, '0.5')).toHaveLength(0); // no token's own square
    expect(main.ops.some((c) => c.method === 'drawImage')).toBe(true);
  });

  it('with the whole map in sight under global illumination, lights all of it', () => {
    const { coverage } = run({ withLight: false, wholeMap: true, globalIllumination: true });
    expect(fillsAt(coverage, '1')).toHaveLength(1);
  });

  // Unlit rooms stay readable for the GM; a player's darkness stays whole.
  it('draws the preview\'s darkness at GM_PREVIEW_DARKNESS_ALPHA, and a player\'s at full', () => {
    const darkness = (r: { main: { ops: OpCall[] }; lighting: { ctx: CanvasRenderingContext2D } }) => r.main.ops
      .filter((c) => c.method === 'drawImage' && (c.src as { getContext: () => unknown }).getContext() === r.lighting.ctx)
      .map((c) => c.alpha);
    expect(darkness(run({ withLight: true, wholeMap: true }))).toEqual([GM_PREVIEW_DARKNESS_ALPHA]);
    expect(GM_PREVIEW_DARKNESS_ALPHA).toBe(0.6);
    expect(darkness(run({ withLight: true }))).toEqual([1]);
  });

  // Only the GM's preview flag lets a frame with no viewer token through: the
  // same frame drawn for a player, whatever sight it is passed, is dark.
  it('with no viewer token and no preview flag, paints everything dark even with a whole-map sight', () => {
    const { main, coverage } = run({ withLight: true, wholeMapUnflagged: true });
    expect(main.ops.filter((c) => c.method === 'fillRect' && c.fillStyle === 'rgba(15, 12, 25, 1)')).toHaveLength(1);
    expect(main.ops.some((c) => c.method === 'drawImage')).toBe(false);
    expect(coverage.ops).toHaveLength(0);
  });

  // A viewer token with no sight polygon yet is not a viewer-less frame: its
  // own square, the darkness and the remembered ground are drawn as always.
  it('with a viewer token but no sight polygon, draws its square, the darkness and its memory', () => {
    const { main, coverage, memory } = run({ withLight: true, withMemory: true, noSight: true });
    expect(main.ops.filter((c) => c.method === 'fillRect' && c.fillStyle === 'rgba(15, 12, 25, 1)')).toHaveLength(0);
    expect(fillsAt(coverage, '0.5')).toHaveLength(1); // the own-square disc
    expect(memory.ops.some((c) => c.method === 'drawImage' && c.op === 'destination-in')).toBe(true);
    expect(main.ops.filter((c) => c.method === 'drawImage')).toHaveLength(5); // the memory's quarters, the darkness
  });

  it('intersects the light layer with the viewer line of sight', () => {
    const { lightOnly } = run({ withLight: true });
    // The sight-mask union is composited in with the intersection operator.
    expect(lightOnly.ops.some((c) => c.method === 'drawImage' && c.op === 'destination-in')).toBe(true);
  });

  it('composites the clipped light layer into the coverage mask', () => {
    const { coverage } = run({ withLight: true });
    expect(coverage.ops.some((c) => c.method === 'drawImage')).toBe(true);
  });

  it('leaves the light layer alone when there are no lights', () => {
    const { lightOnly } = run({ withLight: false });
    expect(lightOnly.ops.some((c) => c.method === 'arc')).toBe(false);
  });

  /**
   * The three lighting canvases are the size of the map. Safari on an iPhone
   * or iPad draws no canvas over MAX_BACKING_PIXELS, so on a bigger map they
   * are made smaller, evenly, and everything drawn from them is drawn at the
   * map's size.
   */
  describe('on a map over the canvas limit', () => {
    /** Where a drawImage puts its picture: its own size, unless it was given one. */
    const destination = (c: OpCall) => {
      const src = c.src as { width: number; height: number };
      return c.args.length >= 5 ? [c.args[3], c.args[4]] : [src.width, src.height];
    };

    /** What is drawn through a scale: the rest is put on a canvas of the same size, pixel on pixel. */
    const inMapPixels = (ops: OpCall[]) => {
      let scaled = true;
      const saved: boolean[] = [];
      return ops.filter((c) => {
        if (c.method === 'setTransform') scaled = c.args[0] !== 1;
        else if (c.method === 'save') saved.push(scaled);
        else if (c.method === 'restore') scaled = saved.pop() ?? true;
        return scaled;
      });
    };

    afterEach(() => { vi.restoreAllMocks(); });

    /** Draws a map of cols by rows squares into holders that start empty. */
    function drawLarge(cols: number, rows: number, withMemory = true) {
      const view: Viewport = { zoom: 0.2, panOffset: { x: 0, y: 0 }, gridSize: 50, mapWidth: cols, mapHeight: rows };
      const made = new Map<HTMLCanvasElement, ReturnType<typeof makeOpRecorder>>();
      const create = document.createElement.bind(document);
      vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => {
        if (tag !== 'canvas') return create(tag);
        const rec = makeOpRecorder();
        const canvas = Object.assign(new EventTarget(), { width: 300, height: 150, getContext: () => rec.ctx }) as unknown as HTMLCanvasElement;
        made.set(canvas, rec);
        return canvas;
      }) as unknown as typeof document.createElement);

      const viewer = makeToken('a', { position: { x: 50, y: 34 }, sightRadius: 6 } as Partial<Token>);
      const main = makeOpRecorder();
      Object.assign(main.ctx.canvas, { width: cols * 50, height: rows * 50 });
      const ground = vi.fn();
      const holders = {
        lightingCanvas: { current: null as HTMLCanvasElement | null },
        coverageCanvas: { current: null as HTMLCanvasElement | null },
        lightCanvas: { current: null as HTMLCanvasElement | null },
        explored: withMemory ? remembered(cols * 8, rows * 8) : null,
        ground,
        edgeCanvas: { current: null },
        blurCanvas: { current: null },
        wideCanvas: holderFor(makeOpRecorder().ctx, W / 2, H / 2),
        greyCanvas: { current: null },
        compositeCache: { current: null },
      };
      const cache = createVisionCache();
      const walls: WallSegment[] = [];
      /** With the lamp at `x`, shining `dimRadius` squares. */
      const draw = (x: number, dimRadius = 8) => {
        const lamp = { id: 'l1', x, y: 1700, brightRadius: 4, dimRadius, color: '#ffaa00', enabled: true };
        return drawDynamicLighting(main.ctx, {
          ...holders, ...cache.compute([viewer], [lamp], walls, view, { globalIllumination: false }), myTokens: [viewer], enabledLights: [lamp], globalIllumination: false,
        }, view);
      };
      draw(2500);

      const canvases = [holders.lightingCanvas.current!, holders.coverageCanvas.current!, holders.lightCanvas.current!];
      return { main, canvases, recorders: canvases.map((c) => made.get(c)!), made, draw, ground };
    }

    it('draws only around a light that moves', () => {
      const { draw, ground, recorders, made } = drawLarge(100, 68);
      const before = recorders.map((rec) => rec.ops.length);
      const canvasesBefore = made.size;
      ground.mockClear();
      draw(2550);

      // Eight squares of light, the step of one and the soft edge's reach: 17 squares and 128 pixels, at the canvases' scale.
      recorders.forEach((rec, i) => {
        const [cleared, ...more] = rec.ops.slice(before[i]).filter((c) => c.method === 'clearRect').map((c) => c.args as number[]);
        expect(more).toEqual([]);
        expect(cleared[2]).toBeCloseTo((17 * 50 + 128) * 0.9934, -1);
        expect(cleared[3]).toBeCloseTo((16 * 50 + 128) * 0.9934, -1);
      });
      // The four quarters of the remembered ground meet in it, and are painted in that box only.
      expect(ground).toHaveBeenCalledTimes(4);
      for (const [, , box] of ground.mock.calls) {
        expect(box.maxX - box.minX).toBeLessThan(700);
        expect(box.maxY - box.minY).toBeLessThan(700);
      }

      // Its canvases go when the whole is drawn next, as it is where the light reaches most of the map.
      const own = [...made.keys()].slice(canvasesBefore);
      expect(own).toHaveLength(6);
      expect(own.every((canvas) => canvas.width > 0)).toBe(true);
      draw(2550, 60);
      expect(own.every((canvas) => canvas.width === 0)).toBe(true);

      // And with the map.
      draw(2550);
      const whole = made.size;
      draw(2600);
      const next = [...made.keys()].slice(whole);
      expect(next).toHaveLength(6);
      releaseMoving();
      expect(next.every((canvas) => canvas.width === 0)).toBe(true);
    });

    it('makes each lighting canvas smaller, evenly, to fit within the limit', () => {
      // 100 by 68 squares of 50 pixels: 5,000 by 3,400, 17,000,000 pixels.
      const { canvases } = drawLarge(100, 68);
      const scale = Math.sqrt(MAX_BACKING_PIXELS / (5000 * 3400));
      for (const canvas of canvases) {
        expect([canvas.width, canvas.height]).toEqual([Math.floor(5000 * scale), Math.floor(3400 * scale)]);
        expect(canvas.width * canvas.height).toBeLessThanOrEqual(MAX_BACKING_PIXELS);
      }
    });

    it('draws into each lighting canvas in map pixels, through its scale', () => {
      const { canvases, recorders } = drawLarge(100, 68);
      canvases.forEach((canvas, i) => {
        const transforms = recorders[i].ops.filter((c) => c.method === 'setTransform').map((c) => c.args);
        expect(transforms).toContainEqual([canvas.width / 5000, 0, 0, canvas.height / 3400, 0, 0]);
      });
    });

    it('draws every composite of the lighting canvases at the map size', () => {
      const { main, canvases, made } = drawLarge(100, 68);
      const lighting = new Set<unknown>(canvases);
      const composites = [main, ...made.values()]
        .flatMap((r) => inMapPixels(r.ops))
        .filter((c) => c.method === 'drawImage' && lighting.has(c.src));
      // light into coverage, coverage into light, the darkness onto the map
      expect(composites).toHaveLength(3);
      for (const c of composites) expect(destination(c)).toEqual([5000, 3400]);
    });

    it('leaves the canvases of a map within the limit at the map size', () => {
      // 80 by 60 squares of 50 pixels: 4,000 by 3,000.
      const { main, canvases, made } = drawLarge(80, 60);
      for (const canvas of canvases) expect([canvas.width, canvas.height]).toEqual([4000, 3000]);
      const lighting = new Set<unknown>(canvases);
      const composites = [main, ...made.values()]
        .flatMap((r) => inMapPixels(r.ops))
        .filter((c) => c.method === 'drawImage' && lighting.has(c.src));
      for (const c of composites) expect(destination(c)).toEqual([4000, 3000]);
    });
  });

  /**
   * The lighting canvases hold the map-space composite: the light, the line
   * of sight, the coverage and the darkness cut from it. None of it moves
   * with the view, and the overlay repaints on every pan frame, ping and
   * ruler step, so it is drawn again only when something it is made from
   * changes, and the grey copy of the remembered ground with it. Both are laid
   * over the map every frame.
   */
  describe('the composite cache', () => {
    afterEach(() => { vi.restoreAllMocks(); });

    const lamp = (over: Partial<LightSource> = {}): LightSource =>
      ({ id: 'l1', x: 75, y: 75, brightRadius: 1, dimRadius: 2, color: '#ffaa00', enabled: true, ...over }) as LightSource;

    /** A lit scene drawn frame after frame into the same canvases and cache. */
    function scene() {
      const main = makeOpRecorder();
      const lighting = makeOpRecorder();
      const coverage = makeOpRecorder();
      const lightOnly = makeOpRecorder();
      const ground = vi.fn();
      const viewer = makeToken('a', { sightRadius: 2 } as Partial<Token>);
      const light = lamp();
      const vision = computeVisionState([viewer], [light], [], viewport, { globalIllumination: false });
      const explored = remembered(24, 24);
      const base: Parameters<typeof drawDynamicLighting>[1] = {
        myTokens: [viewer],
        enabledLights: [light],
        tokenVision: vision.tokenVision,
        tokenSight: vision.tokenSight,
        lightVision: vision.lightVision,
        globalIllumination: false,
        lightingCanvas: holderFor(lighting.ctx, W, H),
        coverageCanvas: holderFor(coverage.ctx, W, H),
        lightCanvas: holderFor(lightOnly.ctx, W, H),
        explored,
        ground,
        edgeCanvas: holderFor(makeOpRecorder().ctx, W / 2, H / 2),
        blurCanvas: holderFor(makeOpRecorder().ctx, W / 2, H / 2),
        wideCanvas: holderFor(makeOpRecorder().ctx, W / 2, H / 2),
        greyCanvas: holderFor(makeOpRecorder().ctx, W / 2, H / 2),
        compositeCache: { current: null },
      };
      const composite = [lighting, coverage, lightOnly];
      /** The fills made on the lighting canvases so far. */
      const fills = () => composite.flatMap((r) => r.ops).filter((c) => c.method === 'fill' || c.method === 'fillRect').length;
      const draw = (patch: Partial<typeof base> = {}, view: Partial<Viewport> = {}) =>
        drawDynamicLighting(main.ctx, { ...base, ...patch }, { ...viewport, ...view });
      return { base, draw, fills, main, ground, viewer, light, vision };
    }

    it('draws the composite once while nothing it is made from changes', () => {
      const s = scene();
      s.draw();
      const first = s.fills();
      expect(first).toBeGreaterThan(0);

      s.draw({}, { panOffset: { x: 40, y: -10 } });
      s.draw({}, { zoom: 2 });

      expect(s.fills()).toBe(first);
    });

    it('hands a fire light to the flame layer and leaves what is lit as it was', () => {
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
        return recordingContext(this).ctx;
      } as never);
      const s = scene(); // its light is amber, a flame's colour
      const flames = document.createElement('div');
      s.draw({ flames });
      const composited = s.fills();

      expect(flames.children).toHaveLength(1);
      // The light's own still glow, round (75, 75); the viewer's torch glow is another.
      const still = () => s.main.ops.filter((c) => c.method === 'arc' && c.args[0] === 75).length;
      expect(still()).toBe(0);

      // Reduced motion: the glow is drawn still, as without a layer.
      s.draw({ flames, still: true });
      expect(flames.children).toHaveLength(0);
      expect(still()).toBe(2);

      // Switched off on the light, or a colour that is no fire: the same, at once.
      s.draw({ flames, enabledLights: [{ ...s.light, flicker: false }] });
      s.draw({ flames, enabledLights: [{ ...s.light, color: '#aabbdd' }] });
      expect(flames.children).toHaveLength(0);
      expect(still()).toBe(6);

      expect(s.fills()).toBe(composited); // never a new composite for a glow
    });

    it('paints a flame again only when its light or its clip changes', () => {
      const painted: number[] = [];
      const flames = document.createElement('div');
      moveFlames(flames, { current: { zoom: 1, pan: { x: 0, y: 0 } } }, { width: 150, height: 150 });
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
        // Its picture, not the canvas all flames are drawn on at each frame.
        if (!flames.contains(this)) painted.push(1);
        return recordingContext(this).ctx;
      } as never);
      const s = scene();
      s.draw({ flames });
      s.draw({ flames }, { zoom: 2 });
      expect(painted).toHaveLength(1);

      s.draw({ flames, enabledLights: [{ ...s.light, color: '#ff9933' }] });
      s.draw({ flames, enabledLights: [{ ...s.light, color: '#ff9933' }], tokenSight: [...s.vision.tokenSight.map((t) => ({ ...t, poly: { ...t.poly } }))] });
      expect(painted).toHaveLength(3);
    });

    it('makes no flame for a light whose circle misses every sight', () => {
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
        return recordingContext(this).ctx;
      } as never);
      const s = scene(); // dim radius 2 squares: 100 map pixels
      const flames = document.createElement('div');
      const sight = (right: number) => [{ ...s.vision.tokenSight[0], poly: { ...s.vision.tokenSight[0].poly, points: [{ x: 0, y: 0 }, { x: right, y: 0 }, { x: right, y: 150 }, { x: 0, y: 150 }] } }];
      const at = (x: number) => s.draw({ flames, enabledLights: [{ ...s.light, x }], tokenSight: sight(50) });

      at(140);
      expect(flames.children).toHaveLength(1);
      at(160);
      expect(flames.children).toHaveLength(0);
    });

    it('clips a player\'s flame to what the walls let them see, and out of magical darkness', () => {
      const ops: Array<ReturnType<typeof recordingContext>['calls']> = [];
      const flames = document.createElement('div');
      moveFlames(flames, { current: { zoom: 1, pan: { x: 0, y: 0 } } }, { width: 150, height: 150 });
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
        const recorder = recordingContext(this);
        // The flame's own picture, not the canvas all are drawn on.
        if (!flames.contains(this)) ops.push(recorder.calls);
        return recorder.ctx;
      } as never);
      const s = scene();
      const wall = { id: 'w', x1: 100, y1: 0, x2: 100, y2: 150, type: 'wall' } as WallSegment;
      const vision = computeVisionState([s.viewer], [s.light], [wall], viewport, { globalIllumination: false });
      const walled = { flames, tokenSight: vision.tokenSight, lightVision: vision.lightVision };
      s.draw(walled);

      const path = (calls: (typeof ops)[number]) => calls.filter((c) => c.method === 'moveTo' || c.method === 'lineTo').map((c) => c.args);
      expect(path(ops[0]).slice(0, vision.tokenSight[0].poly.points.length)).toEqual(vision.tokenSight[0].poly.points.map((p) => [p.x, p.y]));
      expect(Math.max(...vision.tokenSight[0].poly.points.map((p) => p.x))).toBeLessThanOrEqual(100.5);
      const evenodd = (calls: (typeof ops)[number]) => calls.filter((c) => c.method === 'clip' && c.args[0] === 'evenodd').length;
      expect(evenodd(ops[0])).toBe(0);

      // Magical darkness appears: the flame is painted again, clear of it.
      s.draw({ ...walled, darkness: [{ kind: 'circle', centre: { x: 10, y: 10 }, radius: 20 }] });
      expect(ops.slice(1).map(evenodd)).toContain(1);

      // The light inside it is smothered: no flame at all.
      s.draw({ ...walled, darkness: [{ kind: 'circle', centre: { x: 75, y: 75 }, radius: 20 }] });
      expect(flames.children).toHaveLength(0);
    });

    it('still lays the darkness and the remembered ground over the map on every frame', () => {
      const s = scene();
      s.draw();
      s.draw({}, { panOffset: { x: 40, y: -10 } });

      const offscreen = s.base.lightingCanvas.current;
      expect(s.main.ops.filter((c) => c.method === 'drawImage' && c.src === offscreen)).toHaveLength(2);
      const quarters = [s.base.edgeCanvas, s.base.blurCanvas, s.base.wideCanvas, s.base.greyCanvas].map((h) => h.current);
      expect(s.main.ops.filter((c) => c.method === 'drawImage' && quarters.includes(c.src as HTMLCanvasElement)).map((c) => c.src)).toEqual([...quarters, ...quarters]);
      // The terrain itself is drawn once for each.
      expect(s.ground).toHaveBeenCalledTimes(4);
    });

    it('copies the terrain again for another picture, and for another zoom once the view rests', () => {
      const s = scene();
      s.draw();
      s.draw({ moving: true }, { zoom: 2 });
      s.draw({}, { zoom: 1.05 });
      expect(s.ground).toHaveBeenCalledTimes(4);
      s.draw({}, { zoom: 2 });
      expect(s.ground).toHaveBeenCalledTimes(8);
      const other = vi.fn();
      s.draw({ ground: other, moving: true }, { zoom: 2 });
      s.draw({ ground: other }, { zoom: 2 });
      expect(other).toHaveBeenCalledTimes(4);
    });

    it('copies the terrain only where it is on screen', () => {
      const s = scene();
      s.main.ctx.getTransform = () => ({ a: 1, e: 0, f: 100 }) as DOMMatrix;
      s.draw();
      expect(s.ground).toHaveBeenCalledTimes(2);
    });

    // A blank quarter would leave the hole the darkness has for it open; a blank mask would leave it blank.
    it.each(['greyCanvas', 'lightCanvas'] as const)('is dark all over when %s is emptied as the terrain is copied', (key) => {
      const s = scene();
      s.ground.mockImplementation(() => emptied.add(s.base[key].current!));
      expect(s.draw()).toBe(false);
      expect(s.main.ops[s.main.ops.length - 2]).toMatchObject({ method: 'fillRect', fillStyle: 'rgba(15, 12, 25, 1)', args: [0, 0, W, H] });
      emptied.clear();
      s.ground.mockImplementation(() => undefined);
      expect(s.draw()).toBe(true);
    });

    // The canvas builds its light list afresh on every frame.
    it('keeps the composite for a new list of lights with the same values', () => {
      const s = scene();
      s.draw();
      const first = s.fills();

      s.draw({ enabledLights: [lamp()] });

      expect(s.fills()).toBe(first);
    });

    it.each([
      ['x', { x: 80 }],
      ['y', { y: 70 }],
      ['bright radius', { brightRadius: 1.5 }],
      ['dim radius', { dimRadius: 3 }],
    ] as const)('draws the composite again when a light\'s %s changes', (_field, change) => {
      const s = scene();
      s.draw();
      const first = s.fills();

      s.draw({ enabledLights: [lamp(change)] });

      expect(s.fills()).toBeGreaterThan(first);
    });

    it.each([
      ['position', { position: { x: 1, y: 0 } }],
      ['row', { position: { x: 0, y: 1 } }],
      ['width', { size: { width: 2, height: 1 } }],
      ['height', { size: { width: 1, height: 2 } }],
    ] as const)('draws the composite again when a viewer token\'s %s changes', (_field, change) => {
      const s = scene();
      s.draw();
      const first = s.fills();

      s.draw({ myTokens: [{ ...s.viewer, ...change }] });

      expect(s.fills()).toBeGreaterThan(first);
    });

    it('draws the composite again for a new line of sight, darkvision reach or light reach', () => {
      const s = scene();
      s.draw();
      for (const field of ['tokenSight', 'tokenVision', 'lightVision'] as const) {
        const before = s.fills();
        const again = computeVisionState([s.viewer], [s.light], [], viewport, { globalIllumination: false });
        s.draw({ [field]: again[field] });
        expect(s.fills()).toBeGreaterThan(before);
      }
    });

    it('draws the composite again when Global Illumination or the explored ground changes', () => {
      const s = scene();
      s.draw();
      let before = s.fills();
      s.draw({ globalIllumination: true });
      expect(s.fills()).toBeGreaterThan(before);

      before = s.fills();
      s.draw({ globalIllumination: true, explored: remembered(24, 24) });
      expect(s.fills()).toBeGreaterThan(before);
    });

    // 3 by 3 squares of 50, 5 by 5 of 30 and 6 by 6 of 25 are all 150 by 150
    // pixels: the same canvases and polygons, and only the map is different.
    // Its height and grid size place the square a viewer always sees.
    it('draws the composite again for another map or grid size of the same pixel size', () => {
      const s = scene();
      s.draw();
      let before = s.fills();
      s.draw({}, { mapWidth: 5, mapHeight: 5, gridSize: 30 });
      expect(s.fills()).toBeGreaterThan(before);

      before = s.fills();
      s.draw({}, { mapWidth: 6, mapHeight: 6, gridSize: 25 });
      expect(s.fills()).toBeGreaterThan(before);

      before = s.fills();
      s.draw({}, { mapWidth: 6, mapHeight: 6, gridSize: 25 });
      expect(s.fills()).toBe(before);
    });

    it('draws the composite again into a new set of canvases', () => {
      const made: Array<ReturnType<typeof makeOpRecorder>> = [];
      const create = document.createElement.bind(document);
      vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => {
        if (tag !== 'canvas') return create(tag);
        const rec = makeOpRecorder();
        made.push(rec);
        return Object.assign(new EventTarget(), { width: 300, height: 150, getContext: () => rec.ctx });
      }) as unknown as typeof document.createElement);
      const s = scene();
      const builds = () => made.flatMap((r) => r.ops).filter((c) => c.method === 'fill' || c.method === 'fillRect').length + s.fills();

      s.draw();
      // A map switch drops the canvases.
      const before = builds();
      s.base.lightingCanvas.current = null;
      s.base.coverageCanvas.current = null;
      s.base.lightCanvas.current = null;
      s.draw();
      expect(builds()).toBeGreaterThan(before);
    });

    // Safari empties a canvas and tells nobody.
    it('draws the composite again when the browser has emptied a canvas without a word', () => {
      const clock = vi.spyOn(performance, 'now').mockReturnValue(0);
      for (const key of ['lightingCanvas', 'lightCanvas', 'greyCanvas'] as const) {
        const s = scene();
        s.draw();
        const built = s.fills();
        emptied.add(s.base[key].current!);
        // Trusted for a second, since a look is slow.
        clock.mockReturnValue(clock() + 999);
        s.draw({}, { panOffset: { x: 40, y: 0 } });
        expect(s.fills()).toBe(built);

        clock.mockReturnValue(clock() + 1);
        s.main.ops.length = 0;
        // It takes nothing yet: all dark, over the quarters drawn before a lost one, and the caller is told.
        expect(s.draw({}, { panOffset: { x: 40, y: 0 } })).toBe(false);
        expect(s.main.ops.filter((c) => c.method === 'fillRect' || c.method === 'drawImage').slice(key === 'greyCanvas' ? -1 : 0).map((c) => [c.method, c.fillStyle, ...c.args]))
          .toEqual([['fillRect', 'rgba(15, 12, 25, 1)', 0, 0, W, H]]);

        emptied.clear();
        const before = s.fills();
        expect(s.draw()).toBe(true);
        expect(s.fills()).toBeGreaterThan(before);
        expect(s.main.ops.some((c) => c.src === s.base.lightingCanvas.current)).toBe(true);
      }
    });

    // A lost GPU context leaves a canvas blank, and a blank darkness would
    // show a player the whole map.
    it('draws the composite again once the browser restores a lost canvas', () => {
      const create = document.createElement.bind(document);
      const made: Array<ReturnType<typeof makeOpRecorder>> = [];
      vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => {
        if (tag !== 'canvas') return create(tag);
        const rec = makeOpRecorder();
        made.push(rec);
        return Object.assign(new EventTarget(), { width: 300, height: 150, getContext: () => rec.ctx });
      }) as unknown as typeof document.createElement);
      const s = scene();
      s.base.lightingCanvas.current = null;
      s.base.coverageCanvas.current = null;
      s.base.lightCanvas.current = null;
      const builds = () => made.flatMap((r) => r.ops).filter((c) => c.method === 'fillRect').length;

      s.draw();
      s.draw();
      const before = builds();
      (s.base.coverageCanvas.current as unknown as EventTarget).dispatchEvent(new Event('contextrestored'));
      s.draw();

      expect(builds()).toBeGreaterThan(before);
      const after = builds();
      s.draw();
      expect(builds()).toBe(after);
    });

    // Chromium says so, unlike Safari.
    it('is dark all over while the browser holds a canvas back', () => {
      for (const key of ['lightingCanvas', 'coverageCanvas', 'lightCanvas', 'greyCanvas'] as const) {
        const s = scene();
        s.draw();
        const ctx = s.base[key].current!.getContext('2d')!;
        ctx.isContextLost = () => true;
        s.main.ops.length = 0;
        expect(s.draw()).toBe(false);
        expect(s.main.ops.filter((c) => c.method === 'fillRect' || c.method === 'drawImage').slice(key === 'greyCanvas' ? -1 : 0).map((c) => [c.method, c.fillStyle, ...c.args]))
          .toEqual([['fillRect', 'rgba(15, 12, 25, 1)', 0, 0, W, H]]);
        ctx.isContextLost = () => false;
        s.main.ops.length = 0;
        s.draw();
        expect(s.main.ops.some((c) => c.src === s.base.lightingCanvas.current)).toBe(true);
      }
    });
  });
});

describe('flickers', () => {
  it('is what the light says, else whether its colour is a fire', () => {
    expect(['#ffcc66', '#ff9933', '#ff6633', '#ffd9a0'].every((color) => flickers({ color }))).toBe(true);
    // Daylight, a spell's warm white, moonlight, red, rose, purple and green stand still.
    expect(['#ffffee', '#fff2cc', '#aabbdd', '#ff4444', '#ff99cc', '#cc66ff', '#66ff99'].some((color) => flickers({ color }))).toBe(false);
    expect(flickers({ color: '#aabbdd', flicker: true })).toBe(true);
    expect(flickers({ color: '#ff9933', flicker: false })).toBe(false);
  });
});

describe('drawPings', () => {
  const NOW = 1_000_000;

  function makePing(overrides: Partial<ActivePing> = {}): ActivePing {
    return {
      id: 'p1',
      x: 100,
      y: 100,
      name: 'Sarah',
      color: '#45a8e0',
      startedAt: NOW,
      ...overrides,
    };
  }

  function pingState(overrides: Partial<PingDrawState> = {}): PingDrawState {
    return { pings: [], now: NOW, reducedMotion: false, ...overrides };
  }

  /** Radii of every arc drawn, in call order. */
  function arcRadii(ctx: MockCtx): number[] {
    return ctx.calls.filter((c) => c.method === 'arc').map((c) => c.args[2] as number);
  }

  it('draws nothing when there are no pings', () => {
    const ctx = makeMockCtx();
    drawPings(ctx, pingState(), viewport3x3);
    expect(ctx.calls).toHaveLength(0);
  });

  it('draws nothing for a ping that has already expired', () => {
    const ctx = makeMockCtx();
    drawPings(ctx, pingState({
      pings: [makePing()],
      now: NOW + PING_DURATION_MS + 1,
    }), viewport3x3);
    expect(ctx.calls).toHaveLength(0);
  });

  it('draws nothing for a ping timestamped in the future', () => {
    const ctx = makeMockCtx();
    drawPings(ctx, pingState({
      pings: [makePing({ startedAt: NOW + 500 })],
    }), viewport3x3);
    expect(ctx.calls).toHaveLength(0);
  });

  it('strokes each ring twice — dark casing then coloured core', () => {
    const ctx = makeMockCtx();
    // Mid-life, so all three rings are in flight
    drawPings(ctx, pingState({
      pings: [makePing()],
      now: NOW + PING_DURATION_MS * 0.5,
    }), viewport3x3);

    // Rings come in casing/core pairs, plus one stroke outlining the centre dot and one edging the name plate
    const strokes = count(ctx, 'stroke');
    expect(strokes % 2).toBe(0);
    expect(strokes).toBeGreaterThanOrEqual(3);
  });

  it('expands the rings outward over the ping lifetime', () => {
    const early = makeMockCtx();
    drawPings(early, pingState({ pings: [makePing()], now: NOW + 100 }), viewport3x3);

    const late = makeMockCtx();
    drawPings(late, pingState({ pings: [makePing()], now: NOW + 900 }), viewport3x3);

    expect(Math.max(...arcRadii(late))).toBeGreaterThan(Math.max(...arcRadii(early)));
  });

  it('holds the rings still under reduced motion', () => {
    const early = makeMockCtx();
    drawPings(early, pingState({
      pings: [makePing()], now: NOW + 100, reducedMotion: true,
    }), viewport3x3);

    const late = makeMockCtx();
    drawPings(late, pingState({
      pings: [makePing()], now: NOW + 900, reducedMotion: true,
    }), viewport3x3);

    // Same radius at both times — only the alpha changes
    expect(Math.max(...arcRadii(late))).toBe(Math.max(...arcRadii(early)));
    // Still drawn, not skipped
    expect(count(late, 'stroke')).toBeGreaterThan(0);
  });

  it('puts the name on a filled pill before writing the text', () => {
    const ctx = makeMockCtx();
    drawPings(ctx, pingState({ pings: [makePing({ name: 'Sarah' })] }), viewport3x3);

    const seq = methods(ctx);
    const pillIdx = seq.lastIndexOf('fill');
    const textIdx = seq.indexOf('fillText');
    expect(textIdx).toBeGreaterThan(pillIdx);
    expect(ctx.calls.find((c) => c.method === 'fillText')?.args[0]).toBe('Sarah');
  });

  it('omits the label when the sender could not be named', () => {
    const ctx = makeMockCtx();
    drawPings(ctx, pingState({ pings: [makePing({ name: '' })] }), viewport3x3);
    expect(count(ctx, 'fillText')).toBe(0);
    // The ping itself still draws
    expect(count(ctx, 'stroke')).toBeGreaterThan(0);
  });

  it('draws every live ping in the list', () => {
    const one = makeMockCtx();
    drawPings(one, pingState({ pings: [makePing({ id: 'a' })] }), viewport3x3);

    const three = makeMockCtx();
    drawPings(three, pingState({
      pings: [makePing({ id: 'a' }), makePing({ id: 'b', x: 200 }), makePing({ id: 'c', x: 300 })],
    }), viewport3x3);

    expect(count(three, 'stroke')).toBe(count(one, 'stroke') * 3);
  });
});

describe('drawFogSelection', () => {
  const fog: FogState = {
    fogCols: 20, fogRows: 15, cellPx: 50, revealed: new Array(300).fill(false),
  };

  function fogState(overrides: Partial<FogSelectionState> = {}): FogSelectionState {
    return { mode: 'fog-reveal', fog, anchor: null, cursor: null, ...overrides };
  }

  /** Args of every strokeRect / fillRect call. */
  function rects(ctx: MockCtx, method: 'strokeRect' | 'fillRect'): unknown[][] {
    return ctx.calls.filter((c) => c.method === method).map((c) => c.args);
  }

  it('draws nothing before the cursor is over the map', () => {
    const ctx = makeMockCtx();
    drawFogSelection(ctx, fogState(), viewport3x3);
    expect(ctx.calls).toHaveLength(0);
  });

  it('outlines just the hovered cell when no drag is in progress', () => {
    const ctx = makeMockCtx();
    drawFogSelection(ctx, fogState({ cursor: { x: 137, y: 88 } }), viewport3x3);

    // Snapped to the containing cell (col 2, row 1), not the raw cursor
    expect(rects(ctx, 'strokeRect')).toEqual([[100, 50, 50, 50]]);
    // No fill and no size readout until a drag starts
    expect(count(ctx, 'fillRect')).toBe(0);
    expect(count(ctx, 'fillText')).toBe(0);
  });

  it('draws nothing when the cursor is off the map', () => {
    const ctx = makeMockCtx();
    drawFogSelection(ctx, fogState({ cursor: { x: -10, y: -10 } }), viewport3x3);
    expect(ctx.calls).toHaveLength(0);
  });

  it('snaps the dragged box to cell boundaries, not the raw cursor', () => {
    const ctx = makeMockCtx();
    drawFogSelection(ctx, fogState({
      anchor: { x: 137, y: 88 },   // inside col 2, row 1
      cursor: { x: 233, y: 191 },  // inside col 4, row 3
    }), viewport3x3);

    expect(rects(ctx, 'fillRect')).toEqual([[100, 50, 150, 150]]);
    expect(rects(ctx, 'strokeRect')).toEqual([[100, 50, 150, 150]]);
  });

  it('reports the size in whole squares', () => {
    const ctx = makeMockCtx();
    drawFogSelection(ctx, fogState({
      anchor: { x: 125, y: 175 },  // col 2, row 3
      cursor: { x: 275, y: 475 },  // col 5, row 9  -> 4 x 7
    }), viewport3x3);

    expect(ctx.calls.find((c) => c.method === 'fillText')?.args[0]).toBe('4 × 7');
  });

  it('puts the readout on a filled pill before writing the text', () => {
    const ctx = makeMockCtx();
    drawFogSelection(ctx, fogState({
      anchor: { x: 125, y: 175 }, cursor: { x: 275, y: 475 },
    }), viewport3x3);

    const seq = methods(ctx);
    expect(seq.indexOf('fill')).toBeGreaterThan(-1);
    expect(seq.indexOf('fillText')).toBeGreaterThan(seq.indexOf('fill'));
  });

  it('draws nothing for a drag entirely off the map', () => {
    const ctx = makeMockCtx();
    drawFogSelection(ctx, fogState({
      anchor: { x: -400, y: -400 }, cursor: { x: -200, y: -200 },
    }), viewport3x3);
    expect(count(ctx, 'fillRect')).toBe(0);
    expect(count(ctx, 'strokeRect')).toBe(0);
  });
});

describe('drawLightIcons', () => {
  const torch: LightSource = { id: 'l1', x: 100, y: 100, brightRadius: 4, dimRadius: 8, color: '#ffcc66', enabled: true };
  const viewport: Viewport = { zoom: 1, panOffset: { x: 0, y: 0 }, gridSize: 50, mapWidth: 10, mapHeight: 10 };

  it('draws a marker for each light in the DM view', () => {
    const ctx = makeMockCtx();
    drawLightIcons(ctx as unknown as CanvasRenderingContext2D, { lights: [torch], selectedLightId: null, lightMode: null, isGM: true }, viewport);
    expect(ctx.calls.filter((c) => c.method === 'arc')).toHaveLength(1);
  });

  it('draws nothing in a player view, where a marker would give away every light on the map', () => {
    // A GM previewing as a token at a projected table is showing the room a player's view.
    const ctx = makeMockCtx();
    drawLightIcons(ctx as unknown as CanvasRenderingContext2D, { lights: [torch], selectedLightId: 'l1', lightMode: 'light-select', isGM: false }, viewport);
    expect(ctx.calls.filter((c) => ['arc', 'fill', 'stroke'].includes(c.method))).toHaveLength(0);
  });
});

describe('token states on the map (approved token mock, 13.12.)', () => {
  const view = (extra: object) => ({
    id: 'e1', remainingRounds: null, pending: false, concentration: false, canEnd: true, canAccept: false,
    effect: { name: "Hunter's Mark", source: { kind: 'spell' as const, name: "Hunter's Mark" }, modifiers: [] }, ...extra,
  });

  it('draws a Tiny token compact: no name plate and no HP numbers until pointed at, then all of it', () => {
    const tiny = makeToken('t', { name: 'Rat', size: { width: 0.5, height: 0.5 }, hp: { current: 3, max: 4, temp: 0 }, conditions: ['Poisoned', 'Prone'] });
    const idle = makeMockCtx();
    drawTokens(idle, baseTokenState({ tokens: [tiny], nameMode: 'always', isGM: true }), viewport3x3);
    const idleTexts = idle.calls.filter((c) => c.method === 'fillText').map((c) => c.args[0]);
    expect(idleTexts).not.toContain('Rat');
    expect(idleTexts).not.toContain('3/4');
    // The dot's count, of both states.
    expect(idleTexts).toContain('2');
    const hovered = makeMockCtx();
    drawTokens(hovered, baseTokenState({ tokens: [tiny], nameMode: 'always', isGM: true, hoverTokenId: 't' }), viewport3x3);
    const texts = hovered.calls.filter((c) => c.method === 'fillText').map((c) => c.args[0]);
    expect(texts).toContain('Rat');
    expect(texts).toContain('3/4');
  });

  it('writes the flying height in the name plate', () => {
    // jsdom has no Path2D; the wings are drawn from one.
    vi.stubGlobal('Path2D', class { constructor(readonly d?: string) {} });
    const ctx = makeMockCtx();
    drawTokens(ctx, baseTokenState({ tokens: [makeToken('i', { name: 'Imp', elevation: 20 })], nameMode: 'always' }), viewport3x3);
    expect(ctx.calls.filter((c) => c.method === 'fillText').map((c) => c.args[0])).toEqual(expect.arrayContaining(['Imp', '20']));
    vi.unstubAllGlobals();
  });

  it('links a selected caster to its target, and nothing while it is not selected', () => {
    const caster = makeToken('c', { position: { x: 0, y: 0 } });
    const target = makeToken('g', { position: { x: 2, y: 2 } });
    const effects = [view({ targetTokenId: 'g', sourceTokenId: 'c' })];
    const curves = (ctx: MockCtx) => ctx.calls.filter((c) => c.method === 'quadraticCurveTo').length;
    const selected = makeMockCtx();
    (selected as unknown as { quadraticCurveTo: (...a: unknown[]) => void }).quadraticCurveTo = (...args: unknown[]) => selected.calls.push({ method: 'quadraticCurveTo', args } as never);
    drawTokens(selected, baseTokenState({ tokens: [caster, target], effects, selectedTokenId: 'c' }), viewport3x3);
    expect(curves(selected)).toBe(1);
    const idle = makeMockCtx();
    (idle as unknown as { quadraticCurveTo: (...a: unknown[]) => void }).quadraticCurveTo = (...args: unknown[]) => idle.calls.push({ method: 'quadraticCurveTo', args } as never);
    drawTokens(idle, baseTokenState({ tokens: [caster, target], effects }), viewport3x3);
    expect(curves(idle)).toBe(0);
  });

  it('runs a link straight where nothing stands between, and bends it round a token in the way', () => {
    const [ax, ay, cx, cy, bx, by] = linkPath({ x: 0, y: 0 }, { x: 100, y: 0 }, 10, 10, []);
    expect([ax, ay, bx, by]).toEqual([10, 0, 90, 0]);
    expect([cx, cy]).toEqual([50, 0]);
    const bent = linkPath({ x: 0, y: 0 }, { x: 100, y: 0 }, 10, 10, [{ x: 50, y: 0, r: 15 }]);
    expect(Math.abs(bent[3])).toBeGreaterThan(15);
    // Both ends stay on their rims.
    expect(Math.hypot(bent[0], bent[1])).toBeCloseTo(10);
    expect(Math.hypot(bent[4] - 100, bent[5])).toBeCloseTo(10);
  });
});

describe('the state badges', () => {
  it('are 40 % of the token, at least 20 and at most 40, each centred on the rim', () => {
    for (const [box, size] of [[50, 20], [56, 22.4], [112, 40]] as const) {
      const layout = badgeLayout(box, box / 2, furnitureScale(box));
      expect(layout.size).toBeCloseTo(size, 5);
      const d = (box / 2) * Math.SQRT1_2;
      expect(layout.at.harmful).toEqual({ x: -d, y: d });
      expect(layout.at.beneficial).toEqual({ x: d, y: d });
      expect(layout.at.neutral).toEqual({ x: d, y: -d });
    }
  });

  it('put a full-art token\'s badges on the corners of its box', () => {
    expect(badgeLayout(100, 50, 1, true).at.neutral).toEqual({ x: 50, y: -50 });
  });

  it('hang past the edge only where they do: neutral above, harmful and beneficial below, none for a token without', () => {
    expect(badgeReach(56, 28, 1, [], false)).toEqual({ above: 0, below: 0 });
    const reach = badgeReach(56, 28, 1, [{ kind: 'neutral', icon: 'neutral', count: 1 }], false);
    // size 22.4: centre 19.8 out from the middle, its edge 11.2 + 3.5 further, the rim at 28.
    expect(reach.above).toBeCloseTo(19.8 + 11.2 + 3.5 - 28, 1);
    expect(reach.below).toBe(0);
  });

  it('keep the name plate clear of them: it stands under the lowest badge ring', () => {
    const plateY = (conditions: string[]) => {
      const ctx = makeMockCtx();
      drawTokens(ctx, baseTokenState({ tokens: [makeToken('a', { name: 'Maren', conditions })], nameMode: 'always' }), viewport3x3);
      // The plate's translate comes before the badges' (drawTokens draws the plates first).
      const moves = ctx.calls.filter((c) => c.method === 'translate').map((c) => c.args as number[]);
      return moves[0][1];
    };
    const reach = badgeReach(50, 25, furnitureScale(50), [{ kind: 'harmful', icon: 'prone', count: 1 }]);
    // The token ends at y 150; the plate starts 2 px under the badge's ring (and 3 px under the token when none hangs below).
    expect(plateY(['Prone'])).toBeCloseTo(150 + reach.below + 2, 5);
    expect(plateY([])).toBeCloseTo(150 + 3 * furnitureScale(50), 5);
  });
});

describe('a travel map from far away', () => {
  // A cell is 8 px wide on screen.
  const far: Viewport = { ...viewport3x3, zoom: 0.16, mapWidth: 60, mapHeight: 60 };
  const px = (n: number) => n * far.zoom;
  const way = Array.from({ length: 30 }, (_, i) => ({ x: 10 + i, y: 30 }));
  const draw = (tokens: Token[], more: Partial<TokenDrawState> = {}) => {
    const ctx = makeMockCtx(), plateBoxes: MapBox[] = [];
    drawTokens(ctx, baseTokenState({ tokens, isGM: true, nameMode: 'always', travelWay: way, plateBoxes, ...more }), far);
    return { ctx, boxes: plateBoxes.map((b) => ({ x: px(b.x), y: px(b.y), w: px(b.w), h: px(b.h) })) };
  };
  const place = (id: string, x: number, y: number) => makeToken(id, { type: TokenType.OBJECT, imageUrl: '', position: { x, y } });
  const ground = { way: way.map((c) => { const p = cellCentre(c, { width: 60, height: 60, gridSize: 50, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0 }); return { x: px(p.x), y: px(p.y) }; }), round: [] };

  it('puts no name on the way, whichever side of it the place stands on', () => {
    for (const y of [26, 28, 29, 30, 31, 32, 34]) {
      const { boxes } = draw([place('a', 25, y)]);
      expect(boxes).toHaveLength(1);
      expect(coveredBy(boxes[0]!, ground, 2)).toBe(0);
    }
  });

  it('puts no name on the marker, a moon or another name', () => {
    const at = { x: 25, y: 40 };
    const [alone] = draw([place('a', at.x, at.y)]).boxes;
    const middle = { x: (alone!.x + alone!.w / 2) / far.zoom, y: (alone!.y + alone!.h / 2) / far.zoom, r: 10 / far.zoom };
    const [clear] = draw([place('a', at.x, at.y)], { travelMarks: [middle] }).boxes;
    expect(coveredBy(clear!, { way: [], round: [{ x: px(middle.x), y: px(middle.y), r: 10 }] }, 0)).toBe(0);
    const [one, two] = draw([place('a', 25, 40), place('b', 28, 40)]).boxes;
    expect(one!.x < two!.x + two!.w && one!.x + one!.w > two!.x && one!.y < two!.y + two!.h && one!.y + one!.h > two!.y).toBe(false);
  });

  it('leaves a name off rather than put it on the party', () => {
    const party = { ...place('p', 25, 40), party: true, name: '' } as Token, mill = place('a', 27, 40);
    const at = cellCentre(party.position, { width: 60, height: 60, gridSize: 50, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0 });
    const view = { x: 0, y: 0, w: 480, h: 480 };
    const on = (box: MapBox) => coveredBy(box, { way: [], round: [{ x: px(at.x), y: px(at.y), r: 8 }] }, 0);
    expect(draw([party, mill], { nameRoom: { view, covered: [] } }).boxes.map(on)).toEqual([0]);
    // No room but across the party.
    const strip = { x: px(at.x) - 20, y: px(at.y) - 8, w: 90, h: 24 };
    expect(draw([party, mill], { nameRoom: { view: strip, covered: [] } }).boxes.filter((box) => on(box) > 0)).toEqual([]);
  });

  it('draws the party at least 16 px wide, and only on a travel map', () => {
    const party = { ...place('p', 5, 5), party: true } as Token;
    const widest = (ctx: MockCtx) => Math.max(...ctx.calls.filter((c) => c.method === 'arc').map((c) => 2 * px(c.args[2] as number)));
    expect(widest(draw([party]).ctx)).toBeGreaterThanOrEqual(15);
    expect(widest(draw([party], { travelWay: undefined }).ctx)).toBeLessThan(12);
  });
});
