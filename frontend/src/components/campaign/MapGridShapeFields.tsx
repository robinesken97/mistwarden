// ============================================
// MapGridShapeFields
// The grid's type and where it starts, in Create Map and Edit Map: squares
// or hexes (utils/tokenCentre.ts), and an offset in map pixels that lines
// the drawn grid up with one printed on the picture.
// ============================================

import { useId, useState } from 'react';
import type { GridType } from '@/utils/tokenCentre';
import { MAP_LIMITS } from '@/constants/mapLimits';
import { Hint } from '@/components/ui/Block';
import { SEGMENT_BUTTON, SEGMENT_OFF, SEGMENT_ON, SEGMENT_TRACK } from '@/components/ui/ChoiceSegments';

// Short labels keep the three segments on one line; the title says it in full.
const CHOICES: ReadonlyArray<{ type: GridType; label: string; title: string }> = [
  { type: 'square', label: 'Squares', title: 'Squares' },
  { type: 'hexPointy', label: 'Pointy hex', title: 'Hexes, point up: rows of hexes' },
  { type: 'hexFlat', label: 'Flat hex', title: 'Hexes, flat top: columns of hexes' },
];

/** An offset typed in its box, kept within the limits; anything unreadable is 0. */
export function gridOffsetWithinLimits(raw: string): number {
  const value = Number(raw);
  if (!Number.isFinite(value)) return 0;
  return Math.max(-MAP_LIMITS.maxGridOffset, Math.min(MAP_LIMITS.maxGridOffset, value));
}

/**
 * A box for one offset that keeps what is typed while it is not yet a
 * number ("-", "", "12."), so typing -12.5 over another value is not cut
 * short to 0; each number it reads is passed on, and a new value from
 * outside (Apply) replaces the text.
 */
function OffsetBox({ id, value, onChange }: { id: string; value: number; onChange: (v: number) => void }) {
  const [text, setText] = useState(String(value));
  const [shown, setShown] = useState(value);
  if (value !== shown) {
    setShown(value);
    setText(String(value));
  }
  return (
    <input
      id={id}
      type="text"
      inputMode="decimal"
      value={text}
      onChange={(e) => {
        const raw = e.target.value;
        setText(raw);
        if (raw.trim() === '' || !Number.isFinite(Number(raw))) return;
        const next = gridOffsetWithinLimits(raw);
        setShown(next);
        onChange(next);
      }}
      onBlur={() => setText(String(value))}
      className="input-field w-24"
    />
  );
}

export default function MapGridShapeFields({
  gridType,
  onGridType,
  offsetX,
  offsetY,
  onOffsetX,
  onOffsetY,
}: {
  gridType: GridType;
  onGridType: (type: GridType) => void;
  offsetX: number;
  offsetY: number;
  onOffsetX: (value: number) => void;
  onOffsetY: (value: number) => void;
}) {
  const xId = useId();
  const yId = useId();
  return (
    <>
      <div>
        <span className="block text-sm font-medium text-stone-gray mb-1.5">Grid Type</span>
        <div className={`grid grid-flow-col auto-cols-fr ${SEGMENT_TRACK}`}>
          {CHOICES.map(({ type, label, title }) => (
            <button
              key={type}
              type="button"
              title={title}
              aria-pressed={gridType === type}
              onClick={() => onGridType(type)}
              className={`${SEGMENT_BUTTON} ${gridType === type ? SEGMENT_ON : SEGMENT_OFF}`}
            >
              {label}
            </button>
          ))}
        </div>
        {gridType !== 'square' && (
          <div className="mt-3">
            <Hint>Grid Size is the distance between neighbouring hex centres. Fog stays in squares, and templates are placed freely.</Hint>
          </div>
        )}
      </div>

      <div>
        <span className="block text-sm font-medium text-stone-gray mb-1.5">Grid Offset (px)</span>
        <div className="flex gap-2">
          <label htmlFor={xId} className="flex items-center gap-1.5 text-sm text-stone-gray">
            X
            <OffsetBox id={xId} value={offsetX} onChange={onOffsetX} />
          </label>
          <label htmlFor={yId} className="flex items-center gap-1.5 text-sm text-stone-gray">
            Y
            <OffsetBox id={yId} value={offsetY} onChange={onOffsetY} />
          </label>
        </div>
        <div className="mt-3">
          <Hint>Where the grid starts, from the picture&apos;s top-left corner.</Hint>
        </div>
      </div>
    </>
  );
}
