// ============================================
// The GM's corner handle on the selected token (MapCanvas): a dot at the
// token's bottom-right corner, 44 px to a finger, that a drag pulls out or
// in by whole squares (1 × 1 to 4 × 4, map/tokenResize.ts). While it is
// dragged the token's new footprint shows dashed with its size beside the
// handle; letting go sends the size. The token menu's Size does the same
// from the keyboard.
// ============================================

import { useState, type PointerEvent } from 'react';
import { sizeLabel, snappedSize } from './tokenResize';
import { SELECT_RING_CORE } from './layers/drawTokens';

interface TokenResizeHandleProps {
  /** The token's box on the map's screen, in px from the map's top-left corner. */
  box: { left: number; top: number; width: number; height: number };
  /** Its size now, in squares a side. */
  cells: number;
  /** A square on the screen, in px. */
  cellPx: number;
  name: string;
  onResize: (cells: number) => void;
}

export default function TokenResizeHandle({ box, cells, cellPx, name, onResize }: TokenResizeHandleProps) {
  const [drag, setDrag] = useState<{ pointerId: number; x: number; y: number; cells: number } | null>(null);
  const shown = drag?.cells ?? cells;
  const side = shown * cellPx;
  const corner = { left: box.left + (drag ? side : box.width), top: box.top + (drag ? side : box.height) };

  const end = (e: PointerEvent<HTMLButtonElement>, send: boolean) => {
    if (!drag || drag.pointerId !== e.pointerId) return;
    setDrag(null);
    if (send && drag.cells !== cells) onResize(drag.cells);
  };

  return (
    <>
      {drag && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute z-20 border-2 border-dashed"
          style={{ left: box.left, top: box.top, width: side, height: side, borderColor: SELECT_RING_CORE, background: `${SELECT_RING_CORE}24` }}
        />
      )}
      <button
        type="button"
        aria-label={`Resize ${name}`}
        title="Drag to resize"
        // The dot sits on the corner and the hit area reaches out from it, down and right, so a finger on the token still finds the token.
        className="absolute z-20 flex size-6 pointer-coarse:size-11 cursor-nwse-resize touch-none items-start justify-start rounded-lg focus-visible:outline-2 focus-visible:outline-brand"
        style={{ left: corner.left - 8, top: corner.top - 8 }}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.preventDefault();
          e.stopPropagation();
          try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* a pointer already gone: the moves still reach the handle under it */ }
          setDrag({ pointerId: e.pointerId, x: e.clientX, y: e.clientY, cells });
        }}
        onPointerMove={(e) => {
          if (!drag || drag.pointerId !== e.pointerId) return;
          const next = snappedSize(cells, e.clientX - drag.x, e.clientY - drag.y, cellPx);
          if (next !== drag.cells) setDrag({ ...drag, cells: next });
        }}
        onPointerUp={(e) => end(e, true)}
        onPointerCancel={(e) => end(e, false)}
      >
        <i className="block size-4 rounded-full border-2 border-canvas" style={{ background: SELECT_RING_CORE }} />
      </button>
      {drag && (
        <span
          role="status"
          className="pointer-events-none absolute z-20 -translate-y-1/2 rounded-md bg-ink px-2 py-0.5 text-[0.8125rem] font-semibold whitespace-nowrap text-canvas tabular-nums"
          style={{ left: corner.left + 40, top: corner.top }}
        >
          {sizeLabel({ width: shown, height: shown })}
        </span>
      )}
    </>
  );
}
