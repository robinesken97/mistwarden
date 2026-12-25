/**
 * GmToolPanelContainer
 * The place of Mapmaker's card on the map: left of the rail until the GM
 * drags it elsewhere by its head (useCardDrag). The card is as wide as a
 * rail card and scrolls inside the room the map leaves it.
 *
 * It stays mounted while hidden, so it keeps where it was dropped, and a drag
 * keeps it under the map's band (topLimit).
 */

import { createContext, useContext, useState, useRef, useCallback, useLayoutEffect, type ReactNode, type RefObject } from 'react';
import { stackCornerTop, type TopBand } from './map/toolbarLayout';
import { NO_COVER, type MapCover } from '@/stores/tableChromeStore';

interface GmToolPanelContainerProps {
  children: ReactNode;
  /** Ref to the map container element — the stack is placed and kept within it. */
  containerRef: RefObject<HTMLDivElement | null>;
  /**
   * The band across the top of the map, measured: the stack's corner moves
   * under it when the toolbar wraps or its buttons reach the corner.
   */
  band?: TopBand | null;
  /** Hidden, still mounted. */
  hidden?: boolean;
  /** The least top a drag leaves the stack at, in pixels from the map's: under the compact layout's band. */
  topLimit?: number;
  /**
   * The room to keep below the stack, in pixels, in place of ROOM_BELOW:
   * the compact layout's dock at the map's foot, as tall as it is.
   */
  roomBelow?: number;
  /** Its place before it is dragged, in px from the map's top and right edges: on the wide layout, left of the rail. */
  corner?: { top: number; right: number };
  /** What lies over the map's sides: a drag leaves the stack in the rest. */
  cover?: MapCover;
}

/**
 * Where the stack starts: the map's top right corner, beside its toolbar,
 * or under it where the toolbar reaches the corner.
 */
// The card's top level with the toolbar's (top-4), as far in from the right
// edge as the toolbar is from the left (left-4).
const CORNER_TOP = '1rem';
/**
 * The stack's gap from the map's right edge, and its one width, in rem (16
 * and 336 px at the usual text size): set here and read for the toolbar's
 * reach. In rem so the stack grows with the page on a very wide screen
 * (index.css scales the root font from 2200 px).
 */
const CORNER_RIGHT_REM = 1;
const STACK_WIDTH_REM = 21;
/**
 * Room kept below the stack for the Preview Player View button, which sits
 * 5rem above the map's bottom edge: that, its height and a gap. A taller
 * stack scrolls inside itself; it ran over the button and hid the Lights
 * panel's Place button behind it. On the compact layout the button is in
 * the dock at the map's foot, over the details card, and the map gives the
 * dock's height (`roomBelow`).
 */
const ROOM_BELOW = '8rem';
/** The stack is never cut shorter than this, wherever it is dropped. */
const SHORTEST = '6rem';

const HANDLE_TITLE = 'Drag to move the panels; double-click to put them back in the corner.';

/** What the card in the stack is dragged by: the events for its head, and the way back to the corner once moved. */
interface CardDrag {
  head: React.HTMLAttributes<HTMLDivElement>;
  reset: (() => void) | null;
}
const CardDragContext = createContext<CardDrag | null>(null);

/** The stack's drag for the card in it (Mapmaker's head and "..."); null outside a stack. */
export const useCardDrag = () => useContext(CardDragContext);

export default function GmToolPanelContainer({ children, containerRef, band = null, hidden = false, topLimit = 0, roomBelow, corner: cornerAt, cover = NO_COVER }: GmToolPanelContainerProps) {
  // Where the stack was dropped, in pixels from the map container's top left
  // corner, and how tall it was there; null for its place in the top right
  // corner. It was fixed to the window, so it stayed put when the map moved or
  // shrank and could be left off the map.
  const [position, setPosition] = useState<{ x: number; y: number; height?: number } | null>(null);
  // Where it is drawn while the map or its cover leaves no room there. The
  // dropped place is kept, and the stack returns to it with the room.
  const [shown, setShown] = useState<{ x: number; y: number } | null>(null);
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  /**
   * The nearest position that keeps the whole stack on the map, counted as
   * tall as its content, which maxHeight may have squeezed, and no taller
   * than `tallest`: moved up it may grow, which must not move it.
   */
  const onTheMap = useCallback((x: number, y: number, tallest = Infinity) => {
    const container = containerRef.current;
    const panel = panelRef.current;
    if (!container || !panel) return { x, y };
    const map = container.getBoundingClientRect();
    // A map with no size is between two arrangements of the page, waiting
    // a frame in a box of none (tableHosts.tsx): the stack keeps its place
    // for the map's next size.
    if (map.width === 0 || map.height === 0) return { x, y };
    const stack = panel.getBoundingClientRect();
    // scrollHeight leaves out the panel's borders, and what the card's body scrolls.
    const body = panel.querySelector('[data-card-body]');
    const full = panel.scrollHeight + panel.offsetHeight - panel.clientHeight + (body ? body.scrollHeight - body.clientHeight : 0);
    return {
      x: Math.max(cover.left, Math.min(x, map.width - cover.right - stack.width)),
      // The room kept below is the one maxHeight keeps, so a stack pushed up stays whole.
      y: Math.max(topLimit, cover.top, Math.min(y, map.height - (roomBelow ?? cover.bottom) - Math.min(full, tallest))),
    };
  }, [containerRef, topLimit, cover, roomBelow]);

  const handlePointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    // A press on a button in the head is the button's, not the start of a move.
    if ((e.target as Element).closest('button')) return;
    e.preventDefault();
    e.stopPropagation();
    const container = containerRef.current;
    const panel = panelRef.current;
    if (!container || !panel) return;
    const map = container.getBoundingClientRect();
    const stack = panel.getBoundingClientRect();
    dragRef.current = { startX: e.clientX, startY: e.clientY, origX: stack.left - map.left, origY: stack.top - map.top };
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  }, [containerRef]);

  const handlePointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    // A drag counts the stack as drawn: one that scrolls still moves down.
    const height = panelRef.current?.getBoundingClientRect().height;
    setPosition({ ...onTheMap(drag.origX + e.clientX - drag.startX, drag.origY + e.clientY - drag.startY, height), height });
  }, [onTheMap]);

  const handlePointerUp = useCallback(() => {
    dragRef.current = null;
  }, []);

  // The map changes size with the window and the side panels; a stack
  // dropped near its far edge is drawn back on it. A hidden stack has no
  // size and is left alone until it shows.
  useLayoutEffect(() => {
    if (!position || hidden) return undefined;
    const keepOnTheMap = () => {
      const next = onTheMap(position.x, position.y, position.height);
      setShown((at) => (at?.x === next.x && at.y === next.y ? at : next));
    };
    keepOnTheMap();
    window.addEventListener('resize', keepOnTheMap);
    const container = containerRef.current;
    const observer = container && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(keepOnTheMap) : null;
    if (container) observer?.observe(container);
    return () => {
      window.removeEventListener('resize', keepOnTheMap);
      observer?.disconnect();
    };
  }, [position, hidden, onTheMap, containerRef]);

  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const underBand = stackCornerTop(band, STACK_WIDTH_REM * rem, CORNER_RIGHT_REM * rem);
  const corner = cornerAt ? `${cornerAt.top}px` : underBand !== null ? `${underBand}px` : CORNER_TOP;
  const at = position && (shown ?? position);
  const top = at ? `${at.y}px` : corner;
  const style: React.CSSProperties = {
    position: 'absolute',
    ...(at ? { left: at.x, top: at.y } : { top: corner, right: cornerAt ? cornerAt.right : CORNER_RIGHT_REM * rem }),
    width: STACK_WIDTH_REM * rem,
    zIndex: 30,
    maxHeight: `max(${SHORTEST}, calc(100% - ${top} - ${roomBelow !== undefined ? `${roomBelow}px` : ROOM_BELOW}))`,
  };

  const drag: CardDrag = {
    head: {
      title: HANDLE_TITLE,
      // It takes the touch itself: left to the browser, a finger's drag scrolls and cancels the move.
      className: 'touch-none cursor-grab select-none active:cursor-grabbing',
      onPointerDown: handlePointerDown,
      onPointerMove: handlePointerMove,
      onPointerUp: handlePointerUp,
      onPointerCancel: handlePointerUp,
      onDoubleClick: (e) => { if (!(e.target as Element).closest('button')) setPosition(null); },
    },
    reset: position ? () => setPosition(null) : null,
  };

  return (
    <div ref={panelRef} style={style} hidden={hidden || undefined} className="flex flex-col">
      <CardDragContext.Provider value={drag}>{children}</CardDragContext.Provider>
    </div>
  );
}
