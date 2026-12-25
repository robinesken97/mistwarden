// ============================================
// MapGridShapeFields
// The grid's type and where it starts, in Create Map and Edit Map: squares
// or hexes (utils/tokenCentre.ts), and an offset in map pixels that lines
// the drawn grid up with one printed on the picture.
// ============================================

import { useState } from 'react';
import type { GridType } from '@/utils/tokenCentre';
import { MAP_LIMITS } from '@/constants/mapLimits';
import { Block, BlockStack, Hint } from '@/components/ui/Block';
import { FieldLabel, SCENE_SEG } from '@/components/ui/SettingsBlocks';
import { NUMBER_BOX } from './npcEditor/shared';
import { cn } from '@/utils/cn';
import ChoiceSegments from '@/components/ui/ChoiceSegments';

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
function OffsetBox({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  const [text, setText] = useState(String(value));
  const [shown, setShown] = useState(value);
  if (value !== shown) {
    setShown(value);
    setText(String(value));
  }
  return (
    <input
      aria-label={label}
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
      className={cn(NUMBER_BOX, 'w-full')}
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
  return (
    <BlockStack>
      <Block>
        <ChoiceSegments
          label="Grid type"
          value={gridType}
          options={CHOICES.map(({ type, label }) => [type, label])}
          onChange={onGridType}
          className={SCENE_SEG}
        />
        {gridType !== 'square' && (
          <Hint>Grid Size is the distance between neighbouring hex centres. Fog stays in squares, and templates are placed freely.</Hint>
        )}
      </Block>

      <Block>
        <FieldLabel as="div">Grid offset (px)</FieldLabel>
        <div className="field-row grid grid-cols-2 gap-x-2">
          <OffsetBox label="Grid offset X" value={offsetX} onChange={onOffsetX} />
          <OffsetBox label="Grid offset Y" value={offsetY} onChange={onOffsetY} />
        </div>
        <Hint>Where the grid starts, from the picture&apos;s top-left corner.</Hint>
      </Block>
    </BlockStack>
  );
}
