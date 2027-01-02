// ============================================
// Tooltip — lightweight hover/focus label
//
// CSS-positioned (no floating-ui dependency): shows a small themed bubble
// above the wrapped element on hover or keyboard focus, after a short
// delay, fading in and out (hintMotion, which honors
// prefers-reduced-motion). Intended for icon-only toolbar
// buttons — pair with <Button iconOnly aria-label>.
//
// The bubble is on the page only while it shows: laid out and transparent,
// one beside the window's right edge made the whole page scroll sideways.
//
// Mistwarden (2026-12-14), the approved look (mock .tip): the fill surface, a
// 1 px line, radius 8, 8/12 padding, 13 px ink, up to 260 px wide. `tap`: for
// a symbol that is not a control (a damage type, a coin), a tap or a click
// shows the name at once and the next one, or a press elsewhere, hides it.
// ============================================

import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import FloatingLayer from '@/components/ui/FloatingLayer';
import { hintMotion, useMotionRef } from '@/components/ui/slideAway';
import { cn } from '@/utils/cn';

/** The bubble's look, shared by the tooltip and the sheet's hover parts (RollPartsTip). */
export const TOOLTIP_BUBBLE = 'rounded-lg border border-float-edge bg-fill px-3 py-2 text-[13px] font-normal leading-4 text-ink shadow-[0_10px_20px_-6px_rgb(0_0_0/0.5)]';

export interface TooltipProps {
  /** Tooltip text. Keep it short — this is a label, not documentation. A line break starts a new line (a list of warnings). A short list with symbols where words alone would not do. */
  content: React.ReactNode;
  /** Delay before showing, ms. */
  delay?: number;
  /** Placement relative to the wrapped element. */
  side?: 'top' | 'bottom';
  /** A tap or click toggles it (a symbol that is no control); the wrapper takes the focus. */
  tap?: boolean;
  /** ms: on a touch screen a tap on a control inside shows the label at once and keeps it this long (a gem's count), instead of hiding it. A click only, so a scroll never opens it. */
  flash?: number;
  /** With `flash`: a mouse press shows it too (why a button that rests does nothing). */
  press?: boolean;
  /** The bubble is drawn on <body> (as the menus are), for a wrapper inside a box that cuts what reaches past it (a sheet's head). */
  float?: boolean;
  /** On the wrapper: an inline symbol's vertical-align (the wrapper is the inline box). */
  className?: string;
  children: React.ReactNode;
}

export default function Tooltip({ content, delay = 400, side = 'top', tap = false, flash, press = false, float = false, className, children }: TooltipProps) {
  const [visible, setVisible] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const id = useId();
  const wrapRef = useRef<HTMLSpanElement>(null);
  const bubbleRef = useRef<HTMLSpanElement>(null);
  const moved = useMotionRef(hintMotion, bubbleRef);
  // Centred on its element, but pulled back inside the window (16 px from each edge): a symbol at a card's left edge on a phone.
  const [shift, setShift] = useState(0);
  // `float`: the bubble's place on the window, the same rules, and the other side where the asked one has no room.
  const [at, setAt] = useState<CSSProperties>();
  useLayoutEffect(() => {
    const bubble = bubbleRef.current;
    if (!visible || !bubble) return setShift(0);
    const { left, right, width, height } = bubble.getBoundingClientRect();
    if (!float) return setShift(left < 16 ? 16 - left : right > window.innerWidth - 16 ? window.innerWidth - 16 - right : 0);
    const a = wrapRef.current!.getBoundingClientRect();
    const under = side === 'bottom' ? a.bottom + 6 + height <= window.innerHeight - 8 : a.top - 6 - height < 8;
    setAt({ left: Math.max(16, Math.min(a.left + a.width / 2 - width / 2, window.innerWidth - 16 - width)), top: under ? a.bottom + 6 : a.top - 6 - height });
  }, [visible, float, side]);

  const show = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setVisible(true), delay);
  };

  const hide = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    setVisible(false);
  };

  useEffect(() => () => { if (timerRef.current) clearTimeout(timerRef.current); }, []);

  // flash: after a tap (a coarse pointer), the label stays for `flash` ms, then goes by itself.
  const flashNow = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    setVisible(true);
    timerRef.current = setTimeout(() => setVisible(false), flash);
  };

  // Shown by a tap: a press anywhere else hides it, as a touch screen sends no leave.
  useEffect(() => {
    if (!tap || !visible) return undefined;
    const away = (e: PointerEvent) => {
      if (!(e.target instanceof Node && wrapRef.current?.contains(e.target))) setVisible(false);
    };
    document.addEventListener('pointerdown', away, true);
    return () => document.removeEventListener('pointerdown', away, true);
  }, [tap, visible]);

  const bubble = (
    <span
      ref={float ? bubbleRef : moved}
      id={id}
      role="tooltip"
      // Replaces -translate-x-1/2's own translate, so it keeps the -50 %.
      style={float ? at ?? { left: 0, top: 0, visibility: 'hidden' } : shift ? { translate: `calc(-50% + ${shift}px) 0` } : undefined}
      className={cn(
        'pointer-events-none z-70',
        float ? 'fixed' : cn('absolute left-1/2 -translate-x-1/2', side === 'top' ? 'bottom-full mb-1.5' : 'top-full mt-1.5'),
        'w-max max-w-[16.25rem] whitespace-pre-line',
        TOOLTIP_BUBBLE
      )}
    >
      {content}
    </span>
  );

  return (
    <span
      ref={wrapRef}
      className={cn('relative inline-flex', className)}
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
      // A tap sends a hover with no leave after it, so the label went only
      // when something else was pressed: a press has read it, and it goes.
      // A symbol (tap) is read by the tap itself: it shows at once, the next one hides it.
      onClick={tap ? () => { if (timerRef.current) clearTimeout(timerRef.current); timerRef.current = null; setVisible((v) => !v); } : flash && (press || window.matchMedia?.('(pointer: coarse)').matches) ? flashNow : hide}
      tabIndex={tap ? 0 : undefined}
      aria-describedby={visible && content ? id : undefined}
    >
      {children}
      {visible && content && (float ? <FloatingLayer motion={hintMotion}>{bubble}</FloatingLayer> : bubble)}
    </span>
  );
}
