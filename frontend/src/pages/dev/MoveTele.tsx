// Added for Mistwarden on 2026-12-14 (p08 move-tele).
// ============================================
// The move-tele page of the approved mock with sample data, for ui-check at
// the five widths: a dev-only route (/dev/move-tele, App.tsx, never in a
// production build). The map measuring Ilse's move through difficult
// terrain (cards 1 to 3), her token card with the movement block (4 to 7),
// the map with the Teleport marks (8 to 10), the Teleport card for Misty Step
// (11 to 15) and for Dimension Door with Odo taken along (16). The real draw
// functions and cards, fed by hand; the sockets are not asked. Sample names
// are SRD 5.1 or invented.
// ============================================

import { useEffect, useRef, useState } from 'react';
import { TokenDisposition, TokenLayer, TokenType, type Token } from '@/types';
import type { TeleportCheck } from '@/types/movement';
import { useGameStore } from '@/stores/gameStore';
import { Binary, CardButton, ColourGrid, Help, RailCard } from '@/components/campaign/map/cardParts';
import { RULER_COLOURS } from '@/components/campaign/map/mapControlItems';
import TokenDetailsCard from '@/components/campaign/TokenDetailsCard';
import TeleportCard from '@/components/campaign/map/TeleportCard';
import type { Teleport } from '@/components/campaign/map/useTeleport';
import { DEFAULT_TELEPORT_SPELL } from '@/components/campaign/map/useTeleport';
import { drawMovePath } from '@/components/campaign/map/layers/drawMovePath';
import { drawDifficult } from '@/components/campaign/map/layers/drawDifficult';
import { drawTeleport } from '@/components/campaign/map/layers/drawTeleport';
import { drawMapTip } from '@/components/campaign/map/mapTip';
import type { Viewport } from '@/components/campaign/map/layers/types';
import { difficultCellSet } from '@/utils/movementCost';
import { cellCentre } from '@/utils/tokenCentre';

const CELL = 50;
const W = 12;
const H = 9;
const token = (id: string, name: string, x: number, y: number, type = TokenType.PLAYER, disposition = TokenDisposition.FRIENDLY, extra: Partial<Token> = {}): Token => ({
  id, name, imageUrl: '', position: { x, y }, size: { width: 1, height: 1 }, layer: TokenLayer.TOKEN, visible: true,
  type, disposition, conditions: [], rotation: 0, controlledBy: null, characterId: null, ...extra,
}) as unknown as Token;

// Grid cells, y from the bottom of the 12 by 9 stage (the mock's rows from the top, turned over).
const ILSE = token('ilse', 'Ilse', 1, 4, TokenType.PLAYER, TokenDisposition.FRIENDLY, { statBlock: { speed: '30 ft.' } as Token['statBlock'] });
const SKELETON = token('skeleton', 'Skeleton', 7, 6, TokenType.NPC, TokenDisposition.HOSTILE);
const DIFFICULT = [{ x: 4, y: 5 }, { x: 5, y: 5 }, { x: 4, y: 4 }, { x: 5, y: 4 }, { x: 5, y: 3 }];
const ILSE_T = { ...ILSE, position: { x: 2, y: 4 } } as Token;
const ODO = token('odo', 'Odo', 1, 3);

const viewportFor = (width: number): Viewport => ({ zoom: width / (W * CELL), panOffset: { x: 0, y: 0 }, gridSize: CELL, mapWidth: W, mapHeight: H });

/** A stage: the ground, the grid, then `draw`, and plain discs for the tokens. */
function Stage({ label, tokens, draw }: { label: string; tokens: Token[]; draw: (ctx: CanvasRenderingContext2D, viewport: Viewport) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const paint = () => {
      const dpr = window.devicePixelRatio || 1;
      const { width } = canvas.getBoundingClientRect();
      const viewport = viewportFor(width);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(width * 0.75 * dpr);
      ctx.setTransform(dpr * viewport.zoom, 0, 0, dpr * viewport.zoom, 0, 0);
      ctx.fillStyle = 'rgb(38, 42, 34)';
      ctx.fillRect(0, 0, W * CELL, H * CELL);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.07)';
      ctx.lineWidth = 1 / viewport.zoom;
      for (let i = 0; i <= W; i++) { ctx.beginPath(); ctx.moveTo(i * CELL, 0); ctx.lineTo(i * CELL, H * CELL); ctx.stroke(); }
      for (let i = 0; i <= H; i++) { ctx.beginPath(); ctx.moveTo(0, i * CELL); ctx.lineTo(W * CELL, i * CELL); ctx.stroke(); }
      for (const t of tokens) {
        const c = cellCentre(t.position, { width: W, height: H, gridSize: CELL, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0 });
        ctx.beginPath();
        ctx.arc(c.x, c.y, CELL * 0.4, 0, Math.PI * 2);
        ctx.fillStyle = 'rgb(48, 48, 46)';
        ctx.fill();
        ctx.lineWidth = 3 / viewport.zoom;
        ctx.strokeStyle = t.disposition === TokenDisposition.HOSTILE ? 'rgb(239, 68, 68)' : 'rgb(59, 130, 246)';
        ctx.stroke();
        drawMapTip(ctx, t.name, c.x, c.y + CELL * 0.5 + 14 / viewport.zoom, Math.max(10, 13 / viewport.zoom), 1 / viewport.zoom);
      }
      draw(ctx, viewport);
    };
    paint();
    window.addEventListener('resize', paint);
    return () => window.removeEventListener('resize', paint);
  }, [draw, tokens]);
  return <canvas ref={ref} aria-label={label} className="block aspect-[4/3] w-full rounded-[10px]" />;
}

const measure = (ctx: CanvasRenderingContext2D, viewport: Viewport) => {
  drawDifficult(ctx, DIFFICULT, viewport);
  drawMovePath(ctx, { from: ILSE.position, to: { x: 4, y: 4 }, rules: { feetPerSquare: 5, difficult: difficultCellSet(DIFFICULT) }, movedFt: 20, budgetFt: 30 }, viewport);
};

const SEEN: TeleportCheck = { rangeFt: 30, distanceFt: 15, inRange: true, lineOfSight: true, takeAlongMax: 0 };
const teleportMarks = (ctx: CanvasRenderingContext2D, viewport: Viewport) => {
  // The wall, as a plain stroke (the map's own wall layer needs a whole scene).
  const px = 1 / viewport.zoom;
  ctx.strokeStyle = '#8a7f70';
  ctx.lineCap = 'round';
  ctx.lineWidth = CELL * 0.24;
  ctx.beginPath();
  ctx.moveTo(5 * CELL, 3.2 * CELL);
  ctx.lineTo(5 * CELL, 6.7 * CELL);
  ctx.stroke();
  drawMapTip(ctx, 'Wall', 5 * CELL, 7.4 * CELL, Math.max(10, 13 * px), px);
  drawTeleport(ctx, { token: ILSE_T, rangeFt: 30, dest: { x: 4, y: 6 }, check: SEEN, feetPerSquare: 5 }, viewport);
};

const noop = () => {};

// ?paint: the DM's Measure card with Paint difficult terrain on, beside the map with painted squares.
const PAINTED = [...DIFFICULT, { x: 6, y: 5 }, { x: 6, y: 4 }, { x: 3, y: 2 }];
const paintMarks = (ctx: CanvasRenderingContext2D, viewport: Viewport) => drawDifficult(ctx, PAINTED, viewport);
function PaintVariant() {
  return (
    <div className="grid max-w-[76rem] gap-6 min-[1100px]:grid-cols-2">
      <section className="flex flex-col gap-2">
        <h2 className="text-sm text-ink-muted">Scene map, painted difficult squares</h2>
        <Stage label="Painted difficult terrain" tokens={[ILSE, SKELETON]} draw={paintMarks} />
      </section>
      <section className="flex flex-col gap-2">
        <h2 className="text-sm text-ink-muted">Measure card, DM</h2>
        <RailCard title="Measure" onClose={noop}>
          <ColourGrid label="Colour" swatches={RULER_COLOURS.map((c) => ({ name: c.name, value: c.swatch }))} value={RULER_COLOURS[0].swatch} valueName={RULER_COLOURS[0].name} onChange={noop} hex={false} custom={false} />
          <Help>Click the start, then move the pointer to measure.</Help>
          <Binary label="Paint difficult terrain" value onChange={noop} />
          <Help>Tap a square to mark it, tap it again to clear it. Moving into one costs double.</Help>
          <CardButton onClick={noop}>Clear difficult terrain</CardButton>
        </RailCard>
      </section>
    </div>
  );
}
/** The card's state as useTeleport would hold it after the server's preview. */
const sample = (over: Partial<Teleport>): Teleport => ({
  tokenId: 'ilse', open: noop, close: noop, tool: {}, spell: DEFAULT_TELEPORT_SPELL, setSpell: noop,
  dest: null, reach: { rangeFt: 30, takeAlongMax: 0 }, check: null, problem: null, blocked: null,
  takeAlong: [], toggleTakeAlong: noop, vanish: false, setVanish: noop, busy: false, go: async () => {}, ...over,
});

export default function MoveTele() {
  // Seeded once, before the first render: the fight the movement block and Vanishes read.
  useState(() => {
    useGameStore.setState({
      tokens: Object.fromEntries([ILSE, SKELETON, ODO].map((t) => [t.id, t])),
      combat: { active: true, round: 2, currentTokenId: 'ilse', combatants: [{ tokenId: 'ilse', mapId: 'dev', initiative: 18, economy: { action: false, bonus: false, reaction: false, movementFt: 20 } }] },
    } as never);
    return null;
  });
  if (new URLSearchParams(window.location.search).has('paint')) {
    return <main className="min-h-page bg-canvas p-4 text-ink"><h1 className="mb-4 text-xl font-semibold">Difficult terrain paint (dev)</h1><PaintVariant /></main>;
  }
  const misty = sample({ dest: { x: 4, y: 6 }, check: SEEN });
  const door = sample({ spell: { name: 'Dimension Door', level: 4, school: 'Conjuration', castingTime: '1 action' }, reach: { rangeFt: 500, takeAlongMax: 1 }, takeAlong: ['odo'], blocked: 'Tap a square on the map to arrive there' });
  return (
    <main className="min-h-page bg-canvas p-4 text-ink">
      <h1 className="mb-4 text-xl font-semibold">Movement and teleport (dev)</h1>
      <div className="grid max-w-[76rem] gap-6 min-[1100px]:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-6">
          <section className="flex flex-col gap-2">
            <h2 className="text-sm text-ink-muted">Scene map, Measure from Ilse</h2>
            <Stage label="Ilse's move through difficult terrain" tokens={[ILSE, SKELETON]} draw={measure} />
          </section>
          <section className="flex flex-col gap-2">
            <h2 className="text-sm text-ink-muted">Token card</h2>
            <div className="relative h-[24rem] rounded-xl bg-[#14161b]">
              <TokenDetailsCard token={ILSE} square={ILSE.position} hp={{ current: 27, max: 27, temp: 0 }} mayMove gmView onClose={noop} />
            </div>
          </section>
        </div>
        <div className="flex min-w-0 flex-col gap-6">
          <section className="flex flex-col gap-2">
            <h2 className="text-sm text-ink-muted">Scene map, Teleport</h2>
            <Stage label="Misty Step's range and the destination" tokens={[ILSE_T, ODO]} draw={teleportMarks} />
          </section>
          <section className="flex flex-col gap-2">
            <h2 className="text-sm text-ink-muted">Teleport card, Misty Step</h2>
            <RailCard title="Teleport" onClose={noop}>
              <TeleportCard campaignId="dev" isGM={false} token={ILSE_T} tokens={[ILSE_T, ODO]} inFight teleport={misty} />
            </RailCard>
          </section>
          <section className="flex flex-col gap-2">
            <h2 className="text-sm text-ink-muted">Teleport card, Dimension Door</h2>
            <RailCard title="Teleport" onClose={noop}>
              <TeleportCard campaignId="dev" isGM={false} token={ILSE_T} tokens={[ILSE_T, ODO]} inFight teleport={door} />
            </RailCard>
          </section>
        </div>
      </div>
    </main>
  );
}
