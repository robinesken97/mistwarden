// Added for Mistwarden on 2026-12-23.
/**
 * The state of the parts tooltip (RollPartsTip): an element with `data-roll-parts` under a resting mouse or a keyboard focus, after a
 * short delay. Spread `tipProps` on the root; `show` opens it at once, for a long press.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type React from 'react';
import { useLongPress } from '@/hooks/useLongPress';
import { readWorkings, type RollWorkings } from './RollWorkings';

/** The parts an element shows; none over a field that is being typed in. */
const partsOf = (el: HTMLElement | null) => (el && !el.querySelector('input') ? readWorkings(el.dataset.rollParts) : undefined);

export function useRollPartsTip() {
  const [tip, setTip] = useState<{ el: HTMLElement; workings: RollWorkings } | null>(null);
  const tipEl = useRef<HTMLElement | null>(null);
  const tipTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const hideTip = useCallback(() => { clearTimeout(tipTimer.current); tipEl.current = null; setTip(null); }, []);
  const aim = (from: EventTarget | null) => {
    const el = from instanceof Element ? from.closest<HTMLElement>('[data-roll-parts]') : null;
    if (el === tipEl.current) return;
    hideTip();
    const workings = partsOf(el);
    if (!el || !workings) return;
    tipEl.current = el;
    tipTimer.current = setTimeout(() => setTip({ el, workings }), 400);
  };
  const show = useCallback((el: HTMLElement) => {
    const workings = partsOf(el);
    if (!workings) return;
    clearTimeout(tipTimer.current);
    tipEl.current = el;
    setTip({ el, workings });
  }, []);
  useEffect(() => () => clearTimeout(tipTimer.current), []);

  const tipProps = {
    onPointerOver: (event: React.PointerEvent) => { if (event.pointerType === 'mouse') aim(event.target); },
    onPointerOut: (event: React.PointerEvent) => { if (event.relatedTarget instanceof Element ? event.relatedTarget.closest('[data-roll-parts]') !== tipEl.current : true) hideTip(); },
    onFocus: (event: React.FocusEvent) => { if (event.target instanceof Element && event.target.matches(':focus-visible')) aim(event.target); },
    onBlur: hideTip,
  };
  return { tip, hideTip, show, tipProps };
}

/**
 * The same tooltip where no roll menu has the parts for a finger: a press and hold opens it, and the next tap or a scroll closes it,
 * since no pointer leaves it. Spread `props` on each element with parts, or on what holds them.
 */
export function usePartsTipByHand() {
  const { tip, hideTip, show, tipProps } = useRollPartsTip();
  const [touched, setTouched] = useState(false);
  const press = useLongPress((_, on) => { show(on as HTMLElement); setTouched(true); }, { within: '[data-roll-parts]' });
  useEffect(() => {
    if (!touched) return;
    const close = () => { setTouched(false); hideTip(); };
    document.addEventListener('pointerdown', close, true);
    window.addEventListener('scroll', close, true);
    return () => {
      document.removeEventListener('pointerdown', close, true);
      window.removeEventListener('scroll', close, true);
    };
  }, [touched, hideTip]);

  const props = {
    onPointerDown: (e: React.PointerEvent) => { hideTip(); press.onPointerDown(e); },
    onPointerMove: press.onPointerMove,
    onPointerUp: press.onPointerUp,
    onPointerCancel: press.onPointerCancel,
    onPointerOver: tipProps.onPointerOver,
    // A lifting finger "leaves" too.
    onPointerOut: (e: React.PointerEvent) => { if (e.pointerType === 'mouse') tipProps.onPointerOut(e); },
    onFocus: tipProps.onFocus,
    onBlur: tipProps.onBlur,
    // Android's own long-press is the finger's, not a right-click for what holds this.
    onContextMenu: (e: React.MouseEvent) => { if (press.takeContextMenu(e)) e.stopPropagation(); },
  };
  return { tip, hideTip, props };
}
