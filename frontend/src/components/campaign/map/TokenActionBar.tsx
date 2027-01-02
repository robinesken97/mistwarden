// Mistwarden, 2026-11-29: a row of icon buttons beside the selected token,
// the token menu's most used commands one press away. What each does, and
// whether it is offered, comes from the token menu (tokenMenuItems.ts).

import { useLayoutEffect, useRef, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import { TABLE_CARD } from '@/constants/layout';
import { menuMotion, useMotionRef } from '@/components/ui/slideAway';

export interface BarAction {
  id: string;
  label: string;
  icon: LucideIcon;
  /** Given the button's centre on the page, where a picker it opens should stand. */
  run: (at: { x: number; y: number }) => void;
  danger?: boolean;
}

/** Room kept between the bar and the token, and between the bar and the map's edges. */
const GAP = 8;

/** The part of the map the bar stands in: its far edges (`width`, `height`) and, where something covers the near ones, `left` and `top`. */
export interface BarBounds { left?: number; top?: number; width: number; height: number }

/**
 * Where the bar stands, in the map's pixels: centred over the token, or
 * under it when there is no room above; kept inside `bounds` on both sides.
 */
export function barPlace(
  anchor: { x: number; top: number; bottom: number },
  bar: { width: number; height: number },
  bounds: BarBounds,
): { left: number; top: number } {
  const left = Math.max((bounds.left ?? 0) + GAP, Math.min(bounds.width - bar.width - GAP, anchor.x - bar.width / 2));
  const above = anchor.top - GAP - bar.height;
  const roof = (bounds.top ?? 0) + GAP;
  const floor = bounds.height - bar.height - GAP;
  // Over a token below the free map (under the prompts at its foot) the bar stands at the free map's foot.
  const top = above >= roof ? Math.max(roof, Math.min(above, floor)) : Math.max(roof, Math.min(anchor.bottom + GAP, floor));
  return { left, top };
}

/** Whether the free map takes the bar at all: a narrower or lower one would lay it over what stands round it. */
export const barFits = (width: number, bounds: BarBounds, height = 0) =>
  width + 2 * GAP <= bounds.width - (bounds.left ?? 0) && height + 2 * GAP <= bounds.height - (bounds.top ?? 0);

/** Whether the bar still stands at its token: over one that lies under its own stat block or card it would point at another. A button's width of slack at each end, for a token half under the rail. */
export const barAtToken = (x: number, left: number, width: number) => x >= left - 44 && x <= left + width + 44;

/** A box on the map, in the map's pixels. */
export interface Box { left: number; top: number; right: number; bottom: number }

/** The part of the map the bar has beside the token card: all of `bounds`, or what is right of the card where the bar would lie on it. */
export function boundsBeside(card: Box | null, anchor: { x: number; top: number; bottom: number }, bar: { width: number; height: number }, bounds: BarBounds): BarBounds {
  if (!card) return bounds;
  const { left, top } = barPlace(anchor, bar, bounds);
  const on = left < card.right + GAP && left + bar.width > card.left - GAP && top < card.bottom + GAP && top + bar.height > card.top - GAP;
  return on ? { ...bounds, left: Math.max(bounds.left ?? 0, card.right) } : bounds;
}

/** The part of the map the bar has under the notices at its top: all of `bounds` where the bar ends left of them. */
export function boundsUnder(notices: { left: number; foot: number } | undefined, anchor: { x: number; top: number; bottom: number }, bar: { width: number; height: number }, bounds: BarBounds): BarBounds {
  return notices && barPlace(anchor, bar, bounds).left + bar.width > notices.left - GAP ? { ...bounds, top: Math.max(bounds.top ?? 0, notices.foot) } : bounds;
}

/** The bar beside the token at `anchor` (the token's centre x and its top and bottom edges on the map). */
export function TokenActionBar({ actions, anchor, bounds, notices, label, caption }: {
  actions: BarAction[];
  anchor: { x: number; top: number; bottom: number };
  bounds: BarBounds;
  /** The notices over the map (ToastContainer): their left edge and how far down they reach, in the map's pixels. */
  notices?: { left: number; foot: number };
  label: string;
  /** Shown before the buttons: how many tokens a selection of several holds. */
  caption?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const moved = useMotionRef(menuMotion, ref);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && (el.offsetWidth !== size.width || el.offsetHeight !== size.height)) setSize({ width: el.offsetWidth, height: el.offsetHeight });
    // Its size follows the number of buttons (and a touch screen's larger ones).
  }, [actions.length, caption, size.width, size.height]);
  // The token card opens in the map's corner with the same press.
  const [card, setCard] = useState<Box | null>(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- after every render, as the card comes and grows without the bar's knowledge; it sets only a changed box
  useLayoutEffect(() => {
    const el = ref.current?.offsetParent?.querySelector('[data-token-card]:not([inert])');
    const origin = ref.current?.offsetParent?.getBoundingClientRect(), r = el?.getBoundingClientRect();
    // Where it comes to rest, also while it still rises: matrix(a, b, c, d, x, y) of its movement (slideAway.ts).
    const rise = el ? parseFloat(getComputedStyle(el).transform.split(',')[5]) || 0 : 0;
    const now = r && origin ? { left: r.left - origin.left, top: r.top - rise - origin.top, right: r.right - origin.left, bottom: r.bottom - rise - origin.top } : null;
    if (JSON.stringify(now) !== JSON.stringify(card)) setCard(now);
  });
  const under = (free: BarBounds) => boundsUnder(notices, anchor, size, free);
  const free = under(boundsBeside(card, anchor, size, under(bounds))); // again where the card has moved it to the right
  const place = barPlace(anchor, size, free);
  return (
    <div
      ref={moved}
      data-side={place.top < anchor.top ? 'top' : undefined}
      role="toolbar"
      aria-label={label}
      data-token-bar=""
      className={`absolute z-30 flex gap-1 p-1 ${TABLE_CARD}`}
      // Faded in once measured, so it never shows first at the wrong place.
      style={{ left: place.left, top: place.top, opacity: size.width ? 1 : 0, visibility: size.width && !(barFits(size.width, free, size.height) && barAtToken(anchor.x, place.left, size.width)) ? 'hidden' : undefined }}
      // The map under it takes no press from the bar.
      onPointerDown={(e) => e.stopPropagation()}
    >
      {caption && <span className="self-center whitespace-nowrap px-2 text-sm font-medium text-ink-secondary">{caption}</span>}
      {actions.map(({ id, label: name, icon: Icon, run, danger }) => (
        <button
          key={id}
          type="button"
          aria-label={name}
          title={name}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            run({ x: r.left + r.width / 2, y: r.bottom });
          }}
          className={`inline-flex size-9 pointer-coarse:size-11 items-center justify-center rounded-[10px] focus-visible:outline-2 focus-visible:outline-brand ${
            danger ? 'text-danger-ink hover:bg-danger-fill/15' : 'text-ink-secondary hover:bg-ink/5 hover:text-ink'
          }`}
        >
          <Icon className="size-5" aria-hidden="true" />
        </button>
      ))}
    </div>
  );
}
