// Added for Mistwarden on 2026-12-25.
// ============================================
// What the map shows while targets are chosen (stores/targetStore.ts): who can be taken, who is marked, who is out of
// reach, and the shade over the map under them. Worked out once a change, from the tokens drawn for this viewer alone:
// nothing here may tell of another one, so the shade follows the action and never who stands in reach.
// ============================================

import type { TargetChoice } from '@/stores/targetStore';
import type { Token } from '@/types';
import { allied, opposed, sideKnown } from '@/utils/rules/effects/aura';
import { tokenDistanceFt, type ContextMap } from '@/utils/rules/targetContext';
import { mapRgb } from '../themeRgb';
import { mapSizePx, type Viewport } from './types';

/** Can be taken, is marked, or is out of reach or not one it is for. */
export type TargetMark = 'can' | 'picked' | 'dim';

export interface TargetLook {
  /** One target within a reach: the map under the tokens is darker. */
  shade: boolean;
  /** By token id, nearest first and those in reach before the rest: the order the keys step in. A token with no mark is drawn as always. */
  marks: ReadonlyMap<string, TargetMark>;
  /** How many rays each token takes; null where the marks are checks. */
  rays: ReadonlyMap<string, number> | null;
  /** Why a token is dimmed, where it is not the reach ("Not an ally"): spoken to a screen reader, the bar tells the rest whom it is for. */
  barred: ReadonlyMap<string, string>;
}

const NOT_FOR = { ally: 'Not an ally', foe: 'Not an enemy' } as const;

/** A target out of reach is drawn this faded (sketch bogen-final, "ablauf"). */
export const TARGET_DIM_ALPHA = 0.35;

/** Whether a token is not one the choice is for, as far as this page knows its side: one it does not know stays as it is, and the server judges. */
const notFor = (side: TargetChoice['side'], t: Token, actor: Token | undefined, sides: ContextMap['sides']): boolean => {
  if (!side || !actor || t.id === actor.id) return false;
  if (t.type === 'object') return true;
  return (side === 'ally' ? opposed : allied)(sideKnown(actor, sides), sideKnown(t, sides));
};

/** What is marked for a choice; null for an area, whose squares say it, and with no choice. */
export function targetLook(choice: TargetChoice | null, picked: readonly string[], drawn: readonly Token[], actor: Token | undefined, map: Omit<ContextMap, 'tokens'>): TargetLook | null {
  if (!choice || choice.need.kind === 'area') return null;
  const reach = choice.reachFt && (choice.reachFt.far ?? choice.reachFt.near);
  const from = choice.reachFrom ?? (actor ? [actor] : []);
  const only = choice.need.kind === 'several' ? choice.need.of : undefined;
  const judged = drawn
    .filter((t) => (choice.self || t.id !== choice.actorTokenId) && (only?.includes(t.id) ?? true))
    .map((t) => {
      const feet = from.length ? Math.min(...from.map((f) => tokenDistanceFt(f, t, { ...map, tokens: drawn }))) : 0;
      const barred = notFor(choice.side, t, actor, map.sides);
      return { id: t.id, feet, barred, out: barred || (reach !== null && feet > reach) };
    })
    .sort((a, b) => Number(a.out) - Number(b.out) || a.feet - b.feet);
  const rays = choice.need.kind === 'rays' ? new Map<string, number>() : null;
  if (rays) for (const id of picked) rays.set(id, (rays.get(id) ?? 0) + 1);
  return {
    shade: choice.need.kind === 'one' && reach !== null,
    marks: new Map(judged.map(({ id, out }) => [id, picked.includes(id) ? 'picked' : out ? 'dim' : 'can'])),
    rays,
    barred: new Map(judged.flatMap(({ id, barred }) => (barred ? [[id, NOT_FOR[choice.side!]]] : []))),
  };
}

/** The shade over the map, under the tokens. */
export function drawTargetShade(ctx: CanvasRenderingContext2D, viewport: Viewport): void {
  const { w, h } = mapSizePx(viewport);
  ctx.save();
  ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

const BADGE = 22;
const BADGE_RING = 2;
/** Lucide's check, in its 24 box. */
const CHECK = [[20, 6], [9, 17], [4, 12]] as const;

/** The badge at a marked token's upper right, a check or the number of its rays; the units are screen pixels from the token's centre, `r` its half width. */
export function drawTargetBadge(ctx: CanvasRenderingContext2D, r: number, scale: number, rays: number | null): void {
  ctx.save();
  // Its box reaches 2 px past the token's upper right corner.
  ctx.translate(r + (2 - BADGE / 2) * scale, -r - (2 - BADGE / 2) * scale);
  ctx.scale(scale, scale);
  for (const [radius, colour] of [[BADGE / 2 + BADGE_RING, mapRgb('bg-base', '9 9 8')], [BADGE / 2, mapRgb('brand', '186 175 230')]] as const) {
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.fillStyle = colour;
    ctx.fill();
  }
  const ink = mapRgb('on-brand', '22 18 40');
  if (rays !== null) {
    ctx.font = "700 14px 'Inter', system-ui, -apple-system, sans-serif";
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = ink;
    ctx.fillText(String(rays), 0, (ctx.measureText('8').actualBoundingBoxAscent || 10) / 2);
  } else {
    const k = 14 / 24;
    ctx.strokeStyle = ink;
    ctx.lineWidth = 3 * k;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    // By its ink's middle (12, 11.5).
    CHECK.forEach(([x, y], i) => (i === 0 ? ctx.moveTo((x - 12) * k, (y - 11.5) * k) : ctx.lineTo((x - 12) * k, (y - 11.5) * k)));
    ctx.stroke();
  }
  ctx.restore();
}
