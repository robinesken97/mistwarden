// Dev only (/dev/turn-ring): the token rings and badges on the real token layer (drawTokens), for pictures.
// ?bg=dark|light picks the map picture,
// ?cell=<px> the cell's size on screen (64 by default, a normal zoom), ?sel=acting also selects the acting token.
// The tokens are pictures (generated placeholder portraits, no book art), as on a real map.
// One map scene, drawn by one drawTokens call as the GM sees it: one token acting, one selected, one with
// 2 buffs, 2 debuffs and 1 other state, one hidden from the players, one pointed at from the tracker, one plain.
import { useEffect, useRef } from 'react';
import { drawTokens, type TokenDrawState } from '@/components/campaign/map/layers/drawTokens';
import { tokenIcon, useTokenSymbolSprites } from '@/components/campaign/map/tokenSymbols';
import type { Viewport } from '@/components/campaign/map/layers/types';
import { TokenDisposition, TokenLayer, TokenType, type Token } from '@/types';

const GRID = 50;
const query = new URLSearchParams(window.location.search);
const BG = query.get('bg') === 'light' ? 'light' : 'dark';
const CELL_PX = Number(query.get('cell')) || 64;
// ?pair=1 adds two tokens in vertically adjacent cells (a plate meets a bar).
const PAIR = query.get('pair') === '1';
// ?long=1 adds three hostile tokens with the figures 135/135, 100/100 and 9/9 (do they fit the bar?).
const LONG = query.get('long') === '1';
// ?contrast=1 adds four hostile tokens whose bars are full, olive, low and critical, the fill's edge inside the figures.
const CONTRAST = query.get('contrast') === '1';
// The scene fills the page at the cell's size, the tokens placed by their share of it.
const COLS = Math.max(8, Math.floor((window.innerWidth - 32) / CELL_PX));
const ROWS = Math.max(6, Math.floor((window.innerHeight - 90) / CELL_PX));
const ACTING_SELECTED = query.get('sel') === 'acting';
// ?select=<id> selects that token instead of Tamsin (one with an HP bar: odo, goblin, vex), to see the bar clear the lilac ring.
const SELECT_ID = query.get('select');
// ?scene=gesinnung: the disposition cue (2 players, 2 allies, 2 indifferent NPCs, 3 enemies, all pictures, art in the rim's own colour on purpose);
// &edge=1 adds the hard cases (an acting enemy, a hidden name, a hidden and a flying token); &cue=0 draws it without the cue, &names=hover|never hides the names.
const DISPOSITION_SCENE = query.get('scene') === 'gesinnung';
const EDGE = query.get('edge') === '1';
const CUE = query.get('cue') !== '0';
const NAME_MODE = query.get('names') === 'hover' ? 'hover' : query.get('names') === 'never' ? 'never' : 'always';
// ?act=ghoul lets the hostile NPC act, ?peek=<id|none> and ?hover=<id> pick the token the tracker and the mouse point at.
const ACTING_ID = query.get('act') === 'ghoul' || (DISPOSITION_SCENE && EDGE) ? 'ghoul' : 'maren';
const PEEK_ID = query.get('peek') === 'none' ? null : (query.get('peek') ?? 'goblin');
// ?hover=unselected-only|lighter: what the mouse does over a SELECTED token (default: the blue outline over the lilac ring), on Tamsin unless &on=<id>.
// ?bars=level: every HP bar at one height above its token (as if each carried the tallest top badge); default: each clears only what it carries.
const BARS_LEVEL = query.get('bars') === 'level';
const HOVER_QUERY = query.get('hover');
const HOVER_ON_SELECTED = HOVER_QUERY === 'unselected-only' || HOVER_QUERY === 'lighter' ? HOVER_QUERY : undefined;
const HOVER_ID = HOVER_ON_SELECTED ? (query.get('on') ?? 'tamsin') : HOVER_QUERY;

/** A token on a cell (column, row counted from the top). */
const token = (id: string, name: string, disposition: TokenDisposition, type: TokenType, col: number, row: number, extra: Partial<Token> = {}): Token => ({
  id, name, imageUrl: `dev:${id}`, position: { x: col, y: ROWS - 1 - row }, size: { width: 1, height: 1 }, layer: TokenLayer.TOKEN, visible: true,
  type, disposition, conditions: [], rotation: 0, controlledBy: null, characterId: null, metadata: {}, hp: null, showHpBar: false, ...extra,
  ...(extra.showHpBar && KEPT_FROM_PLAYERS.has(id) ? { showHpBar: false } : {}),
}) as unknown as Token;

// The bars the players are sent carry the GM's open eye; the usual hostile creature's does not (the ids below are kept from the players).
const KEPT_FROM_PLAYERS = new Set(['contr1', 'contr2', 'contr3', 'contr4', 'goblin', 'cultist', 'hob', 'ambusher', 'wraith']);
const hp = (current: number, max: number) => ({ hp: { current, max, temp: 0 }, showHpBar: true });

const col = (f: number) => Math.round(f * (COLS - 1));
const row = (f: number) => Math.round(f * (ROWS - 1));
const ACTING_AT = { col: col(0.1), row: row(0.2) };
const SCENE_DISPOSITION: Token[] = [
  token('maren', 'Maren', TokenDisposition.FRIENDLY, TokenType.PLAYER, col(0.1), row(0.2), hp(21, 28)),
  token('tamsin', 'Tamsin', TokenDisposition.FRIENDLY, TokenType.PLAYER, col(0.3), row(0.2), hp(17, 17)),
  // Allies: one with red art, one plain.
  token('odo', 'Odo', TokenDisposition.FRIENDLY, TokenType.NPC, col(0.55), row(0.2), hp(9, 9)),
  token('brindle', 'Brindle', TokenDisposition.FRIENDLY, TokenType.NPC, col(0.8), row(0.2), hp(12, 12)),
  // Indifferent NPCs: one with yellow art (the rim's colour), one with green art.
  token('mira', 'Mira', TokenDisposition.NEUTRAL, TokenType.NPC, col(0.1), row(0.7), hp(6, 6)),
  token('hob', 'Hob', TokenDisposition.NEUTRAL, TokenType.NPC, col(0.3), row(0.7), hp(8, 8)),
  // Enemies: red art, green art, a plain one.
  token('goblin', 'Goblin', TokenDisposition.HOSTILE, TokenType.NPC, col(0.55), row(0.7), hp(5, 7)),
  token('ghoul', 'Ghoul', TokenDisposition.HOSTILE, TokenType.NPC, col(0.7), row(0.7), hp(14, 22)),
  token('cultist', 'Cultist', TokenDisposition.HOSTILE, TokenType.NPC, col(0.85), row(0.7), hp(8, 8)),
  ...(CONTRAST ? [
    token('contr1', 'Full', TokenDisposition.HOSTILE, TokenType.NPC, col(0.2), row(0.9), hp(16, 20)),
    token('contr2', 'Olive', TokenDisposition.HOSTILE, TokenType.NPC, col(0.4), row(0.9), hp(12, 20)),
    token('contr3', 'Low', TokenDisposition.HOSTILE, TokenType.NPC, col(0.6), row(0.9), hp(8, 20)),
    token('contr4', 'Critical', TokenDisposition.HOSTILE, TokenType.NPC, col(0.8), row(0.9), hp(4, 20)),
  ] : []),
  ...(LONG ? [
    token('long1', 'Ogre', TokenDisposition.HOSTILE, TokenType.NPC, col(0.3), row(0.9), hp(135, 135)),
    token('long2', 'Troll', TokenDisposition.HOSTILE, TokenType.NPC, col(0.5), row(0.9), hp(100, 100)),
    token('long3', 'Imp', TokenDisposition.HOSTILE, TokenType.NPC, col(0.7), row(0.9), hp(9, 9)),
  ] : []),
  ...(PAIR ? [
    token('pairup', 'Varn', TokenDisposition.HOSTILE, TokenType.NPC, col(0.45), row(0.45), hp(9, 12)),
    token('pairdown', 'Sera', TokenDisposition.FRIENDLY, TokenType.NPC, col(0.45), row(0.45) + 1, hp(15, 20)),
  ] : []),
  ...(EDGE ? [
    token('ambusher', 'Ambusher', TokenDisposition.HOSTILE, TokenType.NPC, col(0.1), row(0.45), { visible: false, ...hp(11, 11) }),
    token('wisp', 'Wisp', TokenDisposition.NEUTRAL, TokenType.NPC, col(0.3), row(0.45), { elevation: 20, ...hp(3, 3) }),
    token('envoy', 'Envoy', TokenDisposition.FRIENDLY, TokenType.NPC, col(0.55), row(0.45), { nameHidden: true, ...hp(10, 10) }),
  ] : []),
];
// ?scene=sketch: letter and symbol tokens with no picture, as the approved frame sketch draws them, plus every other ring colour.
const SKETCH_SCENE = query.get('scene') === 'sketch';
const bare = (id: string, name: string, disposition: TokenDisposition, type: TokenType, c: number, r: number, extra: Partial<Token> = {}) =>
  token(id, name, disposition, type, c, r, { imageUrl: undefined, ...extra });
const SCENE_SKETCH: Token[] = [
  bare('aldric', 'Aldric', TokenDisposition.FRIENDLY, TokenType.PLAYER, 1, 2),
  bare('maren', 'Maren', TokenDisposition.FRIENDLY, TokenType.PLAYER, 3, 0),
  bare('captain', 'Captain', TokenDisposition.HOSTILE, TokenType.NPC, 5, 0),
  bare('bandit', 'Bandit', TokenDisposition.HOSTILE, TokenType.NPC, 3, 2, { icon: 'rogue' }),
  bare('odo', 'Odo', TokenDisposition.FRIENDLY, TokenType.NPC, 1, 4),
  bare('hob', 'Hob', TokenDisposition.NEUTRAL, TokenType.NPC, 3, 4),
  bare('door', 'Door', TokenDisposition.NEUTRAL, TokenType.OBJECT, 5, 4, { disposition: undefined }),
];
const TOKENS: Token[] = SKETCH_SCENE ? SCENE_SKETCH : DISPOSITION_SCENE ? SCENE_DISPOSITION : [
  token(ACTING_ID, 'Maren', TokenDisposition.FRIENDLY, TokenType.PLAYER, ACTING_AT.col, ACTING_AT.row),
  token('tamsin', 'Tamsin', TokenDisposition.FRIENDLY, TokenType.PLAYER, col(0.3), row(0.2)),
  // A plain hostile NPC: no turn, no selection, no badge (the plate under its disposition rim, and a bar with nothing hanging over it).
  token('vex', 'Vex', TokenDisposition.HOSTILE, TokenType.NPC, col(0.425), row(0.2), hp(8, 8)),
  token('ghoul', 'Ghoul', TokenDisposition.HOSTILE, TokenType.NPC, col(0.55), row(0.2), { conditions: ['Prone', 'Poisoned', 'Blessed', 'Hasted', 'Concentrating'], ...hp(14, 22) }),
  token('ambusher', 'Ambusher', TokenDisposition.HOSTILE, TokenType.NPC, col(0.8), row(0.2), { visible: false, ...hp(11, 11) }),
  token('odo', 'Odo', TokenDisposition.FRIENDLY, TokenType.NPC, col(0.35), row(0.7), { conditions: ['Concentrating'], ...hp(9, 9) }),
  // Hidden, on the spirit layer and masked for the table at once, beside a neighbour on its left.
  token('cultist', 'Cultist', TokenDisposition.HOSTILE, TokenType.NPC, col(0.8) - 1, row(0.7), hp(8, 8)),
  token('wraith', 'Wraith', TokenDisposition.HOSTILE, TokenType.NPC, col(0.8), row(0.7), { visible: false, layer: TokenLayer.SPIRIT, obscured: true, ...hp(20, 20) }),
  token('goblin', 'Goblin', TokenDisposition.HOSTILE, TokenType.NPC, col(0.35) + 1, row(0.7), hp(5, 7)),
  // Two cells right of Odo: a bar with nothing hanging over its token (the HP-bar height pictures).
  token('brix', 'Brix', TokenDisposition.HOSTILE, TokenType.NPC, col(0.35) + 3, row(0.7), hp(6, 6)),
];

/** [background top, background bottom, face, accent]: a bright gold one and a red one on purpose, so the rings are judged against art that looks like them. */
const PORTRAITS: Record<string, [string, string, string, string]> = {
  maren: ['#4b3a8c', '#241a4f', '#f0d9c0', '#3b6fd6'],
  tamsin: ['#f2d36b', '#c9962a', '#e6c3a2', '#2a2230'],
  ghoul: ['#6c8a4a', '#2c3a20', '#aab2a0', '#161a14'],
  ambusher: ['#3a3d44', '#15161a', '#8d8f98', '#0e0f12'],
  odo: ['#efe6d2', '#c8bb9c', '#e9c9a8', '#3f7d4f'],
  cultist: ['#7d5ba6', '#34214d', '#d9bfa5', '#1b1124'],
  wraith: ['#9fb4c9', '#4c5d73', '#dfe8f0', '#26303d'],
  goblin: ['#d8553a', '#7a2517', '#7fa84a', '#2b1a10'],
  vex: ['#7d5ba6', '#34214d', '#d9bfa5', '#1b1124'],
  brix: ['#5c9a52', '#2a5a2c', '#d8b898', '#14281a'],
  // The disposition scene: art in the colour of the wrong rim on purpose (a red ally, a green and a yellow enemy or NPC).
  brindle: ['#d65a4a', '#8a2a22', '#e8c4a4', '#4a1a14'],
  mira: ['#f4d65a', '#c9a02a', '#e8c9a8', '#5a3a14'],
  hob: ['#5c9a52', '#2a5a2c', '#d8b898', '#14281a'],
  contr1: ['#5c9a52', '#2a5a2c', '#d8b898', '#14281a'],
  contr2: ['#5c9a52', '#2a5a2c', '#d8b898', '#14281a'],
  contr3: ['#5c9a52', '#2a5a2c', '#d8b898', '#14281a'],
  contr4: ['#5c9a52', '#2a5a2c', '#d8b898', '#14281a'],
  long1: ['#7d5ba6', '#34214d', '#d9bfa5', '#1b1124'],
  long2: ['#5c9a52', '#2a5a2c', '#d8b898', '#14281a'],
  long3: ['#d8553a', '#7a2517', '#e8c4a4', '#2b1a10'],
  pairup: ['#7d5ba6', '#34214d', '#d9bfa5', '#1b1124'],
  pairdown: ['#5c9a52', '#2a5a2c', '#d8b898', '#14281a'],
  envoy: ['#5a7fb8', '#2a3f66', '#e6c8a8', '#15203a'],
  wisp: ['#c8dcf0', '#7a98b8', '#f4f8fc', '#33445a'],
};
/** A 256 px portrait drawn on a canvas, which drawImage takes like a picture. */
function portrait(id: string): HTMLImageElement {
  const [top, bottom, face, accent] = PORTRAITS[id];
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  const bg = g.createLinearGradient(0, 0, 0, 256);
  bg.addColorStop(0, top); bg.addColorStop(1, bottom);
  g.fillStyle = bg; g.fillRect(0, 0, 256, 256);
  g.fillStyle = accent;
  g.beginPath(); g.ellipse(128, 262, 98, 86, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = face;
  g.beginPath(); g.arc(128, 112, 54, 0, Math.PI * 2); g.fill();
  g.fillStyle = accent;
  g.beginPath(); g.moveTo(64, 92); g.lineTo(128, 14); g.lineTo(192, 92); g.closePath(); g.fill();
  g.fillStyle = 'rgba(0, 0, 0, 0.7)';
  g.beginPath(); g.arc(108, 118, 6, 0, Math.PI * 2); g.arc(148, 118, 6, 0, Math.PI * 2); g.fill();
  return c as unknown as HTMLImageElement;
}
const IMAGES = new Map(TOKENS.filter((t) => t.imageUrl).map((t) => [t.id, portrait(t.id)]));

function paintGround(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const light = BG === 'light';
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, light ? 'rgb(226, 214, 184)' : 'rgb(40, 38, 46)');
  g.addColorStop(1, light ? 'rgb(240, 232, 208)' : 'rgb(22, 22, 28)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // Flagstones, so the rings are judged over texture and not a flat colour.
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 700; i++) {
    const a = rnd() * 0.16;
    ctx.fillStyle = light ? `rgba(120, 96, 60, ${a})` : `rgba(255, 255, 255, ${a * 0.5})`;
    ctx.fillRect(rnd() * w, rnd() * h, 8 + rnd() * 30, 4 + rnd() * 14);
  }
  ctx.strokeStyle = light ? 'rgba(60, 40, 20, 0.35)' : 'rgba(0, 0, 0, 0.5)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i <= COLS; i++) { ctx.beginPath(); ctx.moveTo(i * GRID, 0); ctx.lineTo(i * GRID, ROWS * GRID); ctx.stroke(); }
  for (let i = 0; i <= ROWS; i++) { ctx.beginPath(); ctx.moveTo(0, i * GRID); ctx.lineTo(COLS * GRID, i * GRID); ctx.stroke(); }
}

export default function TurnRing() {
  const ref = useRef<HTMLCanvasElement>(null);
  const sprites = useTokenSymbolSprites(TOKENS.map((t) => (t.imageUrl ? null : tokenIcon(t, {}))));
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const paint = () => {
      const dpr = window.devicePixelRatio || 1;
      const zoom = CELL_PX / GRID;
      canvas.width = Math.round(COLS * CELL_PX * dpr);
      canvas.height = Math.round(ROWS * CELL_PX * dpr);
      ctx.setTransform(dpr * zoom, 0, 0, dpr * zoom, 0, 0);
      paintGround(ctx, COLS * GRID, ROWS * GRID);
      const viewport: Viewport = { zoom, panOffset: { x: 0, y: 0 }, gridSize: GRID, mapWidth: COLS, mapHeight: ROWS };
      const state: TokenDrawState = {
        tokens: TOKENS, tokenImages: IMAGES, animatingTokens: new Map(), heldAt: {}, now: Date.now(), draggedToken: null,
        heldDrawnAt: null, revealedCells: null, isGM: true, gmShowSpiritTokens: true, gmViewBothPlanes: true,
        spiritAccentColor: '#9370DB', characterHpCache: {}, isOwnToken: () => true, currentTurnTokenId: (DISPOSITION_SCENE && !EDGE) || SKETCH_SCENE ? null : ACTING_ID, pulsePhase: 0,
        peekTokenId: DISPOSITION_SCENE || SKETCH_SCENE ? null : PEEK_ID, hoverTokenId: HOVER_ID, hoverOnSelected: HOVER_ON_SELECTED, barsLevel: BARS_LEVEL, selectedTokenId: DISPOSITION_SCENE || SKETCH_SCENE ? null : SELECT_ID ?? (ACTING_ID === 'maren' ? 'tamsin' : null), selectedTokenIds: ACTING_SELECTED ? new Set(ACTING_ID === 'maren' ? ['tamsin', ACTING_ID] : [ACTING_ID]) : null,
        symbolSprites: sprites, classIcons: {}, nameMode: NAME_MODE, hpNumbers: true, dispositionCue: DISPOSITION_SCENE && CUE,
      };
      drawTokens(ctx, state, viewport);
    };
    paint();
    document.fonts?.ready.then(paint);
  }, [sprites]);
  return (
    <main className="min-h-page bg-canvas p-4 text-ink">
      <h1 className="mb-4 text-xl font-semibold">Token rings ({BG} map, cell {CELL_PX} px)</h1>
      <canvas ref={ref} aria-label="Map scene" data-cell={CELL_PX} data-acting-col={ACTING_AT.col} data-acting-row={ACTING_AT.row} data-ghoul-col={col(0.55)} data-wraith-col={col(0.8)} data-pair-col={col(0.35)} data-pair-row={row(0.7)} className="block rounded-[10px]" style={{ width: COLS * CELL_PX, height: ROWS * CELL_PX }} />
    </main>
  );
}
