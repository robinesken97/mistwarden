// Added for Mistwarden on 2026-12-23.
/**
 * The head's one-line form. A scrolled body collapses it, the top or a press opens it again; under 800 px of sheet
 * height Inventory, Spells and Effects start collapsed (bogen-final README). Each tab keeps its own state and scroll.
 * `hold` keeps it open on every tab: what only the open head has (the form's switch, the hit point panel) must stay in sight.
 */

import { useCallback, useLayoutEffect, useRef, useState, type RefObject, type UIEvent } from 'react';
import type { SheetTabId } from './types';

const SHORT = 800;
/** Under this the full head and the tab bar leave the body next to nothing, or are cut off: the sheet scrolls as a whole. */
const LOW = 520;
/** How far the body is scrolled before the head gives way. */
const SCROLLED = 24;
/** The collapsed head's height, what the body gains less is scrolled away. */
const SHRUNK = 60;

/** `more`: how much taller than a plain head a picture makes it. */
export function useCollapse(tab: SheetTabId, hold: boolean, wide: boolean, head: RefObject<HTMLDivElement | null>, more = 0) {
  const root = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement | null>(null);
  const [short, setShort] = useState(false);
  const [low, setLow] = useState(false);
  const [chosen, setChosen] = useState<Partial<Record<SheetTabId, boolean>>>({});
  const tops = useRef<Partial<Record<SheetTabId, number>>>({});
  const startsShut = short && tab !== 'sheet';
  const collapsed = !hold && (chosen[tab] ?? startsShut);

  useLayoutEffect(() => {
    const el = root.current!;
    const measure = () => {
      setShort(el.clientHeight > 0 && el.clientHeight < SHORT);
      setLow(el.clientHeight > 0 && el.clientHeight < LOW + more);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [more]);

  // The tab's own place again, once it is shown, and after a turn of the screen (before the frame brings the focus into sight).
  useLayoutEffect(() => {
    if (body.current) body.current.scrollTop = tops.current[tab] ?? 0;
  }, [tab, wide]);

  const onScroll = useCallback((e: UIEvent<HTMLDivElement>) => {
    const { scrollTop, scrollHeight, clientHeight } = e.currentTarget;
    tops.current[tab] = scrollTop;
    if (hold) return;
    if (!collapsed) {
      // A number typed into the head (a death save rolled by hand) would go with it.
      if (head.current?.querySelector('input')?.value) return;
      // Only where the body still scrolls once it has grown, else the clamp to the top would open it again at once.
      const gained = (head.current?.offsetHeight ?? SHRUNK) - SHRUNK;
      if (scrollTop > SCROLLED && scrollHeight - clientHeight > gained + SCROLLED) setChosen((c) => ({ ...c, [tab]: true }));
    } else if (scrollTop <= 0 && !startsShut) setChosen((c) => ({ ...c, [tab]: false }));
  }, [tab, hold, collapsed, startsShut, head]);

  // Pressed open, the shrunk head's button is gone: the focus goes on into the head.
  const focusHead = useRef(false);
  const open = useCallback(() => {
    focusHead.current = true;
    setChosen((c) => ({ ...c, [tab]: false }));
  }, [tab]);
  useLayoutEffect(() => {
    if (collapsed || !focusHead.current) return;
    focusHead.current = false;
    head.current?.focus({ preventScroll: true });
  }, [collapsed, head]);

  return { root, body, collapsed, low, onScroll, open };
}
