// Added for Mistwarden on 2026-12-18.
// ============================================
// The map of /dev/target-pick: the app's own layers (drawGrid, drawTokens with
// the selected ring, drawAoEOverlay) on one canvas. Page-local on top of them,
// because the app has no target mode yet: the range ring, the numbers of the
// chosen targets (pick order) and the result marks of the saves.
// ============================================

import { useEffect, useRef } from 'react';
import { drawGrid, GRID_LOOK_DEFAULT } from '@/components/campaign/map/layers/drawGrid';
import { drawTokens, type TokenDrawState } from '@/components/campaign/map/layers/drawTokens';
import { drawAoEOverlay } from '@/components/campaign/map/layers/drawOverlays';
import { applyViewport, clearLayer } from '@/components/campaign/map/layerCanvas';
import { themeRgb } from '@/components/campaign/map/themeRgb';
import type { Viewport } from '@/components/campaign/map/layers/types';
import { CELL, COLS, ROWS, TOKENS, CASTER_CENTRE, SPELLS, ORIGIN_FT, CASTER, type SpellKey } from './data';

export type Mark = 'success' | 'fail' | 'wait';

export interface TargetMapProps {
  spell: SpellKey;
  /** Creature ids in the order they were chosen: ringed and numbered. */
  chosen?: readonly string[];
  /** The spell's area pinned at its point, or the range ring around the caster. */
  showArea?: boolean;
  showRange?: boolean;
  /** Result marks beside a token (steps 4 and 5). */
  marks?: Readonly<Record<string, Mark>>;
  /** The creature whose turn it is to answer (a player's own token, the turn ring). */
  turnId?: string | null;
  /** The caster's token ringed as selected (step 1). */
  casterSelected?: boolean;
  /** The pick order drawn in a disc on each chosen token (a spell with a count). */
  numbered?: boolean;
  /** Creatures dimmed as not choosable. */
  dim?: readonly string[];
  /** Where the sphere's point is (map pixels): the fixture's by default. */
  origin?: { x: number; y: number };
  /** The sphere still follows the pointer (the tool's unpinned preview, as the Spell area tool shows it); else it is pinned. */
  dragging?: boolean;
  /** Creatures exactly on the sphere's edge and not chosen: an amber dashed ring (page-local, the caster decides). */
  edge?: readonly string[];
  /** Review variants of the choice mark (?sel=a|b|c); none = the app's own dashed cyan selection ring. */
  sel?: 'a' | 'b' | 'c';
  label: string;
}

/** Grey for a creature that cannot be chosen: drawn over its disc by the canvas, in the ink channel. */
function tokenCentre(id: string) {
  const t = TOKENS.find((x) => x.id === id)!;
  return { x: (t.position.x + 0.5) * CELL, y: (t.position.y + 0.5) * CELL };
}

export default function TargetMap({ spell, chosen = [], showArea = false, showRange = false, marks = {}, turnId = null, casterSelected = false, numbered = false, dim = [], origin, dragging = false, edge = [], sel, label }: TargetMapProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const draw = () => {
      const dpr = window.devicePixelRatio || 1;
      const box = canvas.parentElement!.getBoundingClientRect();
      const zoom = Math.min(box.width / (COLS * CELL), box.height / (ROWS * CELL));
      const w = COLS * CELL * zoom;
      const h = ROWS * CELL * zoom;
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      clearLayer(ctx);
      const viewport: Viewport = { zoom, panOffset: { x: 0, y: 0 }, gridSize: CELL, mapWidth: COLS, mapHeight: ROWS };
      applyViewport(ctx, viewport, dpr);
      ctx.fillStyle = themeRgb('bg-base', '20 20 19');
      ctx.fillRect(0, 0, COLS * CELL, ROWS * CELL);
      drawGrid(ctx, { ...GRID_LOOK_DEFAULT, color: '#ffffff', opacity: 0.1 }, viewport);

      const s = SPELLS[spell];
      // The range ring: where a creature may be chosen from (Hold Person, 60 ft).
      if (showRange) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(CASTER_CENTRE.x, CASTER_CENTRE.y, (s.range / 5) * CELL, 0, Math.PI * 2);
        ctx.fillStyle = themeRgb('brand', '186 175 230', 0.07);
        ctx.fill();
        ctx.setLineDash([10 / zoom, 8 / zoom]);
        ctx.lineWidth = 2 / zoom;
        ctx.strokeStyle = themeRgb('brand', '186 175 230', 0.7);
        ctx.stroke();
        ctx.restore();
      }
      // The area, as the Spell area tool draws it, pinned at its point.
      const point = origin ?? s.origin;
      if (showArea && s.area && point) {
        // Pinned: the tool's anchor. Dragging: the tool's preview, which follows the pointer until a click pins it.
        drawAoEOverlay(ctx, {
          config: { shape: s.area.shape, sizeFt: s.area.sizeFt }, anchor: dragging ? null : { point, exact: true }, hoverMapPx: dragging ? point : null, aimMapPx: null,
          hoverExact: true, feetPerSquare: 5, coneRule: 'width-equals-distance',
        }, viewport);
        // Page-local: the way from the caster to the point, its length on a plate beside the line (the point, not the radius).
        const px = 1 / zoom;
        ctx.save();
        ctx.setLineDash([6 * px, 6 * px]);
        ctx.lineWidth = 1.5 * px;
        ctx.strokeStyle = themeRgb('ink', '236 235 232', 0.45);
        ctx.beginPath(); ctx.moveTo(CASTER_CENTRE.x + 22, CASTER_CENTRE.y); ctx.lineTo(point.x, point.y); ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath(); ctx.arc(point.x, point.y, (dragging ? 7 : 4.5) * px, 0, Math.PI * 2);
        ctx.fillStyle = dragging ? themeRgb('bg-base', '20 20 19') : themeRgb('ink', '236 235 232');
        ctx.fill();
        if (dragging) { ctx.lineWidth = 2.5 * px; ctx.strokeStyle = themeRgb('ink', '236 235 232'); ctx.stroke(); }
        const text = `Point, ${ORIGIN_FT(point)} ft`;
        ctx.font = `600 ${13 * px}px 'Inter', system-ui, sans-serif`;
        const w = ctx.measureText(text).width + 16 * px;
        const h = 22 * px;
        const mx = CASTER_CENTRE.x + 22 + (point.x - CASTER_CENTRE.x - 22) * 0.4;
        const my = CASTER_CENTRE.y + (point.y - CASTER_CENTRE.y) * 0.4 - 26 * px;
        ctx.beginPath(); ctx.roundRect(mx - w / 2, my - h / 2, w, h, 6 * px);
        ctx.fillStyle = themeRgb('bg-base', '20 20 19', 0.92); ctx.fill();
        ctx.lineWidth = 1 * px; ctx.strokeStyle = themeRgb('ink', '236 235 232', 0.3); ctx.stroke();
        ctx.fillStyle = themeRgb('ink', '236 235 232'); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(text, mx, my + px);
        ctx.restore();
      }

      // The outer ink radius of a token's disc: the cell's half, plus the 3 px disposition ring of an NPC.
      const outerR = (id: string) => CELL / 2 + (TOKENS.find((x) => x.id === id)?.type === 'npc' ? 3 : 0);
      const solidRing = (id: string, gap: number, width: number, colour: string) => {
        const c = tokenCentre(id);
        const r = outerR(id) + gap / zoom;
        ctx.save();
        ctx.beginPath(); ctx.arc(c.x, c.y, r + width / 2 / zoom, 0, Math.PI * 2);
        ctx.lineWidth = width / zoom; ctx.strokeStyle = colour; ctx.stroke();
        ctx.restore();
      };
      // Variant A: a solid lilac ring, 2 px of background colour between it and the token. Drawn UNDER the tokens, so a name plate stays whole.
      if (sel === 'a') for (const id of chosen) {
        solidRing(id, 0, 2, themeRgb('bg-base', '20 20 19'));
        solidRing(id, 2, 2.5, themeRgb('brand', '186 175 230'));
      }
      const mapY = (t: (typeof TOKENS)[number]) => ({ ...t, position: { x: t.position.x, y: ROWS - 1 - t.position.y } });
      const baseState: TokenDrawState = {
        // The app's token y counts from the bottom (MCP: bottom-left origin); the fixture counts from the top, as the picture reads.
        tokens: TOKENS.map(mapY), tokenImages: new Map(), animatingTokens: new Map(), heldAt: {}, now: 0, draggedToken: null, heldDrawnAt: null,
        hoverTokenId: null, revealedCells: null, isGM: true, gmShowSpiritTokens: true, gmViewBothPlanes: false, spiritAccentColor: '#7c6df2',
        characterHpCache: {}, isOwnToken: () => true, currentTurnTokenId: turnId, pulsePhase: 0.5, peekTokenId: null,
        selectedTokenId: casterSelected ? 'maren' : null, selectedTokenIds: new Set(casterSelected ? ['maren'] : sel ? [] : chosen),
        symbolSprites: new Map(), classIcons: {}, nameMode: 'always', hpNumbers: false,
      };
      if (sel === 'c') {
        // Variant C: what is not chosen fades (the whole token, ring and name plate); the caster and the edge creature stay in full.
        const kept = new Set([...chosen, ...edge, CASTER.id]);
        ctx.save(); ctx.globalAlpha = 0.4;
        drawTokens(ctx, { ...baseState, tokens: TOKENS.filter((t) => !kept.has(t.id)).map(mapY) }, viewport);
        ctx.restore();
        drawTokens(ctx, { ...baseState, tokens: TOKENS.filter((t) => kept.has(t.id)).map(mapY) }, viewport);
      } else drawTokens(ctx, baseState, viewport);
      // Variant B: a lilac check badge at the lower right, ringed in the background colour (as the save marks are at the upper right).
      if (sel === 'b') for (const id of chosen) {
        const c = tokenCentre(id);
        // 35 degrees below the horizontal: low enough to read as the lower right, high enough to leave the name plate its air.
        const x = c.x + outerR(id) * Math.cos(0.61);
        const y = c.y + outerR(id) * Math.sin(0.61);
        ctx.beginPath(); ctx.arc(x, y, 11, 0, Math.PI * 2); ctx.fillStyle = themeRgb('bg-base', '20 20 19'); ctx.fill();
        ctx.beginPath(); ctx.arc(x, y, 9, 0, Math.PI * 2); ctx.fillStyle = themeRgb('brand', '186 175 230'); ctx.fill();
        ctx.strokeStyle = themeRgb('bg-base', '20 20 19'); ctx.lineWidth = 2; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.beginPath(); ctx.moveTo(x - 4, y); ctx.lineTo(x - 1, y + 3); ctx.lineTo(x + 4, y - 3); ctx.stroke();
      }

      // On the edge, not chosen: an amber dashed ring (the variants: a thin solid one, 2 px off the token).
      if (sel) for (const id of edge) { solidRing(id, 2, 1.5, themeRgb('warning', '232 156 24')); }
      else for (const id of edge) {
        const c = tokenCentre(id);
        ctx.save();
        ctx.setLineDash([6 / zoom, 5 / zoom]); ctx.lineWidth = 2 / zoom; ctx.strokeStyle = themeRgb('warning', '232 156 24');
        ctx.beginPath(); ctx.arc(c.x, c.y, CELL * 0.62, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }
      // Not choosable: a grey veil over the disc (variant C fades the whole token instead).
      if (sel !== 'c') for (const id of dim) {
        const c = tokenCentre(id);
        ctx.beginPath();
        ctx.arc(c.x, c.y, CELL * 0.4, 0, Math.PI * 2);
        ctx.fillStyle = themeRgb('bg-base', '20 20 19', 0.55);
        ctx.fill();
      }
      // The pick order, in a disc at the token's top left.
      if (numbered) chosen.forEach((id, i) => {
        const c = tokenCentre(id);
        const x = c.x - CELL * 0.38;
        const y = c.y - CELL * 0.38;
        ctx.beginPath(); ctx.arc(x, y, 10, 0, Math.PI * 2); ctx.fillStyle = themeRgb('bg-base', '20 20 19'); ctx.fill();
        ctx.beginPath(); ctx.arc(x, y, 8.5, 0, Math.PI * 2); ctx.fillStyle = themeRgb('brand', '186 175 230'); ctx.fill();
        ctx.font = "800 12px 'Inter', system-ui, sans-serif";
        ctx.textAlign = 'center';
        ctx.fillStyle = themeRgb('bg-base', '20 20 19');
        const cap = ctx.measureText('8').actualBoundingBoxAscent || 8.6;
        ctx.fillText(String(i + 1), x, y + cap / 2);
      });
      // The save marks at the token's top right: a check, a cross, a pause.
      for (const [id, mark] of Object.entries(marks)) {
        const c = tokenCentre(id);
        const x = c.x + CELL * 0.38;
        const y = c.y - CELL * 0.38;
        const colour = mark === 'success' ? themeRgb('success', '46 187 92') : mark === 'fail' ? themeRgb('danger', '218 134 128') : themeRgb('warning', '232 156 24');
        ctx.beginPath(); ctx.arc(x, y, 11, 0, Math.PI * 2); ctx.fillStyle = themeRgb('bg-base', '20 20 19'); ctx.fill();
        ctx.beginPath(); ctx.arc(x, y, 9, 0, Math.PI * 2); ctx.fillStyle = colour; ctx.fill();
        ctx.strokeStyle = themeRgb('bg-base', '20 20 19');
        ctx.lineWidth = 2; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.beginPath();
        if (mark === 'success') { ctx.moveTo(x - 4, y); ctx.lineTo(x - 1, y + 3); ctx.lineTo(x + 4, y - 3); }
        else if (mark === 'fail') { ctx.moveTo(x - 3.5, y - 3.5); ctx.lineTo(x + 3.5, y + 3.5); ctx.moveTo(x + 3.5, y - 3.5); ctx.lineTo(x - 3.5, y + 3.5); }
        else { ctx.moveTo(x - 2.5, y - 3.5); ctx.lineTo(x - 2.5, y + 3.5); ctx.moveTo(x + 2.5, y - 3.5); ctx.lineTo(x + 2.5, y + 3.5); }
        ctx.stroke();
      }
    };
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(canvas.parentElement!);
    return () => observer.disconnect();
  }, [spell, chosen, showArea, showRange, marks, turnId, casterSelected, numbered, dim, origin, dragging, edge, sel]);
  return <div className="grid size-full place-items-center overflow-hidden"><canvas ref={ref} role="img" aria-label={label} className="block rounded-[10px]" /></div>;
}
