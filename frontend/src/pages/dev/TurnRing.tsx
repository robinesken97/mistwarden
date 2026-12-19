// Dev only (/dev/turn-ring): the active-turn ring on the real token layer (drawTokens), for pictures.
// ?bg=dark|light picks the map picture. The scenes: active, active and selected, active and selected with
// state badges (2 harmful, 2 beneficial, 1 neutral), and every ring at once on a hostile token.
import { useEffect, useRef } from 'react';
import { drawTokens, type TokenDrawState } from '@/components/campaign/map/layers/drawTokens';
import type { Viewport } from '@/components/campaign/map/layers/types';
import { TokenDisposition, TokenLayer, TokenType, type Token } from '@/types';

const CELL = 50;
const BG = new URLSearchParams(window.location.search).get('bg') === 'light' ? 'light' : 'dark';

const token = (name: string, disposition: TokenDisposition, type: TokenType, conditions: string[] = []): Token => ({
  id: 't', name, imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: TokenLayer.TOKEN, visible: true,
  type, disposition, conditions, rotation: 0, controlledBy: null, characterId: null, metadata: {}, hp: null, showHpBar: false,
}) as unknown as Token;

const ALL_STATES = ['Prone', 'Poisoned', 'Blessed', 'Hasted', 'Concentrating'];

const SCENES: Array<{ label: string; token: Token; selected: boolean; peek?: boolean; actual?: boolean }> = [
  { label: 'Active', token: token('Maren', TokenDisposition.FRIENDLY, TokenType.PLAYER), selected: false },
  { label: 'Active and selected', token: token('Maren', TokenDisposition.FRIENDLY, TokenType.PLAYER), selected: true },
  { label: 'Active and selected, 2 buffs, 2 debuffs, 1 other', token: token('Maren', TokenDisposition.FRIENDLY, TokenType.PLAYER, ALL_STATES), selected: true },
  { label: 'Hostile: active, selected, pointed at from the tracker, badges', token: token('Ghoul', TokenDisposition.HOSTILE, TokenType.NPC, ALL_STATES), selected: true, peek: true },
  // The same two at zoom 1 (a 50 px cell, 150 px wide below 1920 px; 9.375rem so it grows with the wide-screen scale), where a badge reaches furthest past the token's edge.
  { label: 'Zoom 1: active and selected, 5 states', token: token('Maren', TokenDisposition.FRIENDLY, TokenType.PLAYER, ALL_STATES), selected: true, actual: true },
  { label: 'Zoom 1: hostile, all rings, 5 states', token: token('Ghoul', TokenDisposition.HOSTILE, TokenType.NPC, ALL_STATES), selected: true, peek: true, actual: true },
  { label: 'Zoom 1: active, 1 buff', token: token('Maren', TokenDisposition.FRIENDLY, TokenType.PLAYER, ['Blessed']), selected: false, actual: true },
  { label: 'Zoom 1: active, no states', token: token('Maren', TokenDisposition.FRIENDLY, TokenType.PLAYER), selected: false, actual: true },
];

function paintGround(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const light = BG === 'light';
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, light ? 'rgb(226, 214, 184)' : 'rgb(40, 38, 46)');
  g.addColorStop(1, light ? 'rgb(240, 232, 208)' : 'rgb(22, 22, 28)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // Flagstones, so the ring is judged over texture and not a flat colour.
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 260; i++) {
    const a = rnd() * 0.16;
    ctx.fillStyle = light ? `rgba(120, 96, 60, ${a})` : `rgba(255, 255, 255, ${a * 0.5})`;
    ctx.fillRect(rnd() * w, rnd() * h, 8 + rnd() * 30, 4 + rnd() * 14);
  }
  ctx.strokeStyle = light ? 'rgba(60, 40, 20, 0.35)' : 'rgba(0, 0, 0, 0.5)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= 3; i++) {
    ctx.beginPath(); ctx.moveTo(i * CELL, 0); ctx.lineTo(i * CELL, 3 * CELL); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i * CELL); ctx.lineTo(3 * CELL, i * CELL); ctx.stroke();
  }
}

function Scene({ scene }: { scene: (typeof SCENES)[number] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const paint = () => {
      const dpr = window.devicePixelRatio || 1;
      const { width } = canvas.getBoundingClientRect();
      const zoom = width / (3 * CELL);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(width * dpr);
      ctx.setTransform(dpr * zoom, 0, 0, dpr * zoom, 0, 0);
      paintGround(ctx, 3 * CELL, 3 * CELL);
      const viewport: Viewport = { zoom, panOffset: { x: 0, y: 0 }, gridSize: CELL, mapWidth: 3, mapHeight: 3 };
      const state: TokenDrawState = {
        tokens: [scene.token], tokenImages: new Map(), animatingTokens: new Map(), heldAt: {}, now: Date.now(), draggedToken: null,
        heldDrawnAt: null, hoverTokenId: null, revealedCells: null, isGM: true, gmShowSpiritTokens: true, gmViewBothPlanes: true,
        spiritAccentColor: '#9370DB', characterHpCache: {}, isOwnToken: () => true, currentTurnTokenId: 't', pulsePhase: 0.5,
        peekTokenId: scene.peek ? 't' : null, selectedTokenId: scene.selected ? 't' : null, symbolSprites: new Map(), classIcons: {},
        nameMode: 'always', hpNumbers: true,
      };
      drawTokens(ctx, state, viewport);
    };
    paint();
    document.fonts?.ready.then(paint);
  }, [scene]);
  return (
    <figure className="flex min-w-0 flex-col gap-2">
      <canvas ref={ref} aria-label={scene.label} className={`block aspect-square rounded-[10px] ${scene.actual ? 'w-[9.375rem]' : 'w-full'}`} />
      <figcaption className="text-sm text-ink-muted">{scene.label}</figcaption>
    </figure>
  );
}

export default function TurnRing() {
  return (
    <main className="min-h-page bg-canvas p-4 text-ink">
      <h1 className="mb-4 text-xl font-semibold">Turn ring ({BG} map)</h1>
      <div className="grid max-w-[90rem] grid-cols-4 gap-4">
        {SCENES.map((scene) => <Scene key={scene.label} scene={scene} />)}
      </div>
    </main>
  );
}
