// Added for Mistwarden on 2026-12-14 (p08 move-tele).
// ============================================
// The measured path from a token (approved move-tele mock cards 1 to 3): the
// Measure tool, started on a token's square, draws the squares its move
// passes as a thick line with a dot on each square naming what that square
// costs (5 ft, 10 ft into difficult terrain), green while the move stays
// inside the token's budget for the turn, red beyond it. A tip where the
// budget runs out ("30 of 30 ft") and one at the end ("45 of 30 ft") count
// from the feet it has already moved this turn. Outside a fight, or with no
// known speed, the path is green and the end tip says what the move costs,
// in the ruler's words ("15 ft  (3 sq)").
//
// The squares and costs are utils/movementCost.ts, the server's own file: in a
// fight whose feet are counted the cheapest way the server takes too, round
// what slows it and what it cannot pass, else the straight line. A hex map
// counts hexes the same way.
// ============================================

import { cellCentre, type GridFrame } from '@/utils/tokenCentre';
import { cheapestWay, onSquares, stepCosts, straightPath, type Cell, type MoveRules } from '@/utils/movementCost';
import { drawMapTip } from '../mapTip';
import { viewportFrame, type Viewport } from './types';
import { mapRgb } from '../themeRgb';

export interface PathStep {
  cell: Cell;
  /** What this square costs. */
  costFt: number;
  /** The feet moved this turn once this square is reached. */
  totalFt: number;
  /** Inside the budget (always, without one). */
  within: boolean;
}

export interface MovePlan {
  steps: PathStep[];
  /** The feet the move itself costs. */
  costFt: number;
  /** The feet moved this turn at the end. */
  endFt: number;
  budgetFt: number | null;
  /** The squares are hexes. */
  hexes: boolean;
  /** Creatures close every way with the feet left, though these would do over open ground: the squares are the straight line's, and the server refuses the move. */
  noWay: boolean;
}

type PlanArgs = [from: Cell, to: Cell, rules: MoveRules, movedFt: number, budgetFt: number | null, map?: { width: number; height: number }];
let last: { args: PlanArgs; plan: MovePlan } | null = null;

/**
 * The squares from `from` to `to`, each with its cost, the running total from `movedFt`, and whether it stays in `budgetFt`:
 * the cheapest way on `map`, the straight line without one. The last plan is kept: a drag asks again on every frame, and its square changes seldom.
 */
export function planMovePath(...args: PlanArgs): MovePlan {
  const { size } = args[2];
  const cell = (at: Cell) => `${Math.round(at.x)},${Math.round(at.y)},${onSquares(at, size)}`;
  if (last && cell(last.args[1]) === cell(args[1]) && args.every((a, i) => i === 1 || a === last!.args[i])) return last.plan;
  last = { args, plan: makePlan(...args) };
  return last.plan;
}

function makePlan(...[from, to, rules, movedFt, budgetFt, map]: PlanArgs): MovePlan {
  const way = map && cheapestWay(from, to, rules, map, budgetFt === null ? Infinity : budgetFt - movedFt);
  const noWay = way === null;
  const path = way?.path ?? straightPath(from, to, rules.hex);
  const costs = stepCosts(from, path, rules);
  let total = movedFt;
  const steps = path.map((cell, i) => {
    total += costs[i];
    return { cell, costFt: costs[i], totalFt: total, within: !noWay && (budgetFt === null || total <= budgetFt) };
  });
  return { steps, costFt: total - movedFt, endFt: total, budgetFt, hexes: !!rules.hex, noWay };
}

/** Whether the server would refuse the move. */
export const pastBudget = ({ noWay, endFt, budgetFt }: MovePlan): boolean => noWay || (budgetFt !== null && endFt > budgetFt);

/** The tips' words: where the budget ends (null where the path never crosses it) and at the end. */
export function planTips(plan: MovePlan): { reach: { index: number; text: string } | null; end: { text: string; tone: 'ok' | 'danger' | 'neutral' } } {
  const { steps, budgetFt } = plan;
  if (plan.noWay) return { reach: null, end: { text: 'No way there', tone: 'danger' } };
  // The ruler's own words, as before ("15 ft  (3 sq)"): squares passed, feet with the terrain counted.
  if (budgetFt === null) return { reach: null, end: { text: `${plan.costFt} ft  (${steps.length} ${plan.hexes ? 'hex' : 'sq'})`, tone: 'neutral' } };
  const over = steps.findIndex((s) => !s.within);
  const reach = over > 0 ? { index: over - 1, text: `${steps[over - 1].totalFt} of ${budgetFt} ft` } : null;
  return { reach, end: { text: `${plan.endFt} of ${budgetFt} ft`, tone: plan.endFt <= budgetFt ? 'ok' : 'danger' } };
}

export interface MovePathState {
  /** The moving token's position (grid cells, y from the bottom) and size. */
  from: Cell;
  to: Cell;
  rules: MoveRules;
  movedFt: number;
  budgetFt: number | null;
  map?: { width: number; height: number };
}

// The theme's success and danger (default theme), as mapTip.ts writes them out: a canvas cannot read a class.
const GREEN = 'rgb(50, 203, 100)';
const RED = 'rgb(224, 152, 148)';
const dotFill = (): string => mapRgb('bg-base', '9 9 8');
const INK = 'rgb(255, 255, 255)';

export function drawMovePath(ctx: CanvasRenderingContext2D, state: MovePathState, viewport: Viewport): void {
  const plan = planMovePath(state.from, state.to, state.rules, state.movedFt, state.budgetFt, state.map);
  if (plan.steps.length === 0) return;
  const { zoom, gridSize } = viewport;
  const frame: GridFrame = viewportFrame(viewport);
  const px = 1 / zoom;
  const centre = (cell: Cell) => cellCentre({ x: Math.round(cell.x), y: Math.round(cell.y) }, frame);
  const points = [centre(state.from), ...plan.steps.map((s) => centre(s.cell))];

  ctx.save();
  ctx.lineCap = 'round';
  // The line, square by square: a dark edge under, the colour over (mock `.ln.pg` / `.ln.pr`).
  const width = Math.max(4 * px, gridSize * 0.14);
  for (const [stroke, w] of [['rgba(0, 0, 0, 0.4)', width + 2 * px], [null, width]] as const) {
    ctx.lineWidth = w;
    plan.steps.forEach((step, i) => {
      ctx.strokeStyle = stroke ?? (step.within ? GREEN : RED);
      ctx.beginPath();
      ctx.moveTo(points[i].x, points[i].y);
      ctx.lineTo(points[i + 1].x, points[i + 1].y);
      ctx.stroke();
    });
  }
  // A dot on each square with its cost (mock `.sn`): at least 16 screen pixels.
  const r = Math.max(8 * px, gridSize * 0.25);
  const font = Math.max(8 * px, Math.min(10 * px * 1.4, r * 0.85));
  ctx.font = `700 ${font}px 'Inter', system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  const cap = ctx.measureText('8').actualBoundingBoxAscent || font * 0.7;
  plan.steps.forEach((step, i) => {
    const { x, y } = points[i + 1];
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = dotFill();
    ctx.fill();
    ctx.lineWidth = 1.5 * px;
    ctx.strokeStyle = step.within ? GREEN : RED;
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.fillText(String(step.costFt), x, y + cap / 2);
  });
  // The tips: where the budget runs out over its dot, the end under its dot.
  const tips = planTips(plan);
  const tipText = Math.max(10, 13 * px);
  if (tips.reach) {
    const { x, y } = points[tips.reach.index + 1];
    drawMapTip(ctx, tips.reach.text, x, y - r - 6 * px - 12 * px, tipText, px, { tone: 'ok' });
  }
  const end = points[points.length - 1];
  drawMapTip(ctx, tips.end.text, end.x, end.y + r + 6 * px + 12 * px, tipText, px, { tone: tips.end.tone });
  ctx.restore();
}
