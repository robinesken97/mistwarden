// ============================================
// Tooltip — lightweight hover/focus label
//
// CSS-positioned (no floating-ui dependency): shows a small themed bubble
// above the wrapped element on hover or keyboard focus, after a short
// delay, fading in. Honors prefers-reduced-motion (the fade is a CSS
// animation, and framer isn't involved). Intended for icon-only toolbar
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

import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { cn } from '@/utils/cn';

export interface TooltipProps {
  /** Tooltip text. Keep it short — this is a label, not documentation. A line break starts a new line (a list of warnings). */
  content: string;
  /** Delay before showing, ms. */
  delay?: number;
  /** Placement relative to the wrapped element. */
  side?: 'top' | 'bottom';
  /** Opt-in: the bubble's right edge on the element's (a control at a row's right end), not centred on it. */
  align?: 'center' | 'end';
  /** A tap or click toggles it (a symbol that is no control); the wrapper takes the focus. */
  tap?: boolean;
  /** On the wrapper: an inline symbol's vertical-align (the wrapper is the inline box). */
  className?: string;
  children: React.ReactNode;
}

export default function Tooltip({ content, delay = 400, side = 'top', align = 'center', tap = false, className, children }: TooltipProps) {
  const [visible, setVisible] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const id = useId();
  const wrapRef = useRef<HTMLSpanElement>(null);
  const bubbleRef = useRef<HTMLSpanElement>(null);
  // Centred on its element, but pulled back inside the window (16 px from each edge): a symbol at a card's left edge on a phone.
  const [shift, setShift] = useState(0);
  useLayoutEffect(() => {
    const bubble = bubbleRef.current;
    if (!visible || !bubble) return setShift(0);
    const { left, right } = bubble.getBoundingClientRect();
    setShift(left < 16 ? 16 - left : right > window.innerWidth - 16 ? window.innerWidth - 16 - right : 0);
  }, [visible]);

  const show = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setVisible(true), delay);
  };

  const hide = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    setVisible(false);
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
      onClick={tap ? () => { if (timerRef.current) clearTimeout(timerRef.current); timerRef.current = null; setVisible((v) => !v); } : hide}
      tabIndex={tap ? 0 : undefined}
      aria-describedby={visible ? id : undefined}
    >
      {children}
      {visible && (
        <span
          ref={bubbleRef}
          id={id}
          role="tooltip"
          // Replaces -translate-x-1/2's own translate, so it keeps the -50 %.
          style={shift ? { translate: align === 'end' ? `${shift}px 0` : `calc(-50% + ${shift}px) 0` } : undefined}
          className={cn(
            'pointer-events-none absolute z-70',
            align === 'end' ? 'right-0' : 'left-1/2 -translate-x-1/2',
            side === 'top' ? 'bottom-full mb-1.5' : 'top-full mt-1.5',
            'w-max max-w-[16.25rem] whitespace-pre-line rounded-lg tracking-normal border border-ink/20 bg-fill px-3 py-2 text-[13px] leading-4 text-ink',
            'shadow-[0_10px_20px_-6px_rgb(0_0_0/0.5)] animate-fade-in'
          )}
        >
          {content}
        </span>
      )}
    </span>
  );
}
