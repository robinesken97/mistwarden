// Added for Mistwarden on 2026-12-20.
// ============================================
// The map of /dev/weapon-attack: the app's own layers (drawGrid, drawTokens, a wall) on one canvas. Page-local on top, because the app has
// no pick mode yet: how far the weapon reaches (a square, as the app counts feet on this grid), and the veil over who is out of range.
// ============================================

import { useEffect, useRef } from 'react';
import { drawGrid, GRID_LOOK_DEFAULT } from '@/components/campaign/map/layers/drawGrid';
import { drawTokens } from '@/components/campaign/map/layers/drawTokens';
import { drawWallSegment } from '@/components/campaign/map/layers/drawWalls';
import { applyViewport, clearLayer } from '@/components/campaign/map/layerCanvas';
import { themeRgb } from '@/components/campaign/map/themeRgb';
import type { Viewport } from '@/components/campaign/map/layers/types';
import type { Token } from '@/types';
import { CELL, COLS, ROWS, WALLS } from './data';

const NONE: readonly string[] = [];
const NO_FEET: readonly number[] = [];

export default function AttackMap({ tokens, selected = null, turnId, dim = NONE, reach = NO_FEET, onToken, label }: {
  tokens: readonly Token[]; selected?: string | null; turnId: string;
  /** Who cannot be attacked. */
  dim?: readonly string[];
  /** Feet around the creature whose turn it is: a dashed line each (normal, then long range). */
  reach?: readonly number[];
  onToken?: (id: string) => void; label: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const draw = () => {
      const dpr = window.devicePixelRatio || 1;
      const box = canvas.parentElement!.getBoundingClientRect();
      const zoom = Math.min(box.width / (COLS * CELL), box.height / (ROWS * CELL));
      canvas.style.width = `${COLS * CELL * zoom}px`;
      canvas.style.height = `${ROWS * CELL * zoom}px`;
      canvas.width = Math.round(COLS * CELL * zoom * dpr);
      canvas.height = Math.round(ROWS * CELL * zoom * dpr);
      clearLayer(ctx);
      const viewport: Viewport = { zoom, panOffset: { x: 0, y: 0 }, gridSize: CELL, mapWidth: COLS, mapHeight: ROWS };
      applyViewport(ctx, viewport, dpr);
      ctx.fillStyle = themeRgb('bg-base', '20 20 19');
      ctx.fillRect(0, 0, COLS * CELL, ROWS * CELL);
      drawGrid(ctx, { ...GRID_LOOK_DEFAULT, color: '#ffffff', opacity: 0.1 }, viewport);
      const centre = (t: Token) => ({ x: (t.position.x + 0.5) * CELL, y: (ROWS - 0.5 - t.position.y) * CELL });
      const actor = tokens.find((t) => t.id === turnId)!;
      reach.forEach((feet, i) => {
        const r = (feet / 5 + 0.5) * CELL;
        const c = centre(actor);
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(c.x - r, c.y - r, 2 * r, 2 * r, 6);
        ctx.fillStyle = themeRgb('brand', '186 175 230', 0.06);
        ctx.fill();
        ctx.setLineDash([10 / zoom, 8 / zoom]);
        ctx.lineWidth = 2 / zoom;
        ctx.strokeStyle = themeRgb('brand', '186 175 230', i === 0 ? 0.8 : 0.45);
        ctx.stroke();
        ctx.restore();
      });
      for (const wall of WALLS) drawWallSegment(ctx, wall as never, zoom, '#c2c0b6');
      ctx.setLineDash([]);
      drawTokens(ctx, {
        tokens: [...tokens], tokenImages: new Map(), animatingTokens: new Map(), heldAt: {}, now: 0, draggedToken: null, heldDrawnAt: null,
        hoverTokenId: null, revealedCells: null, isGM: true, gmShowSpiritTokens: true, gmViewBothPlanes: false, spiritAccentColor: '#7c6df2',
        characterHpCache: {}, isOwnToken: () => true, currentTurnTokenId: turnId, pulsePhase: 0.5, peekTokenId: null,
        selectedTokenId: selected, selectedTokenIds: new Set(selected ? [selected] : []), symbolSprites: new Map(), classIcons: {}, nameMode: 'always', hpNumbers: false,
      }, viewport);
      for (const t of tokens.filter((x) => dim.includes(x.id))) {
        const c = centre(t);
        ctx.beginPath(); ctx.arc(c.x, c.y, CELL * 0.4, 0, Math.PI * 2); ctx.fillStyle = themeRgb('bg-base', '20 20 19', 0.6); ctx.fill();
      }
    };
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(canvas.parentElement!);
    return () => observer.disconnect();
  }, [tokens, selected, turnId, dim, reach]);
  const tap = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const x = Math.floor(((e.clientX - box.left) / box.width) * COLS);
    const y = ROWS - 1 - Math.floor(((e.clientY - box.top) / box.height) * ROWS);
    const token = tokens.find((t) => t.position.x === x && t.position.y === y);
    if (token) onToken?.(token.id);
  };
  return <div className="grid size-full place-items-center overflow-hidden"><canvas ref={ref} role="img" aria-label={label} onClick={onToken && tap} className="block rounded-[10px]" /></div>;
}
