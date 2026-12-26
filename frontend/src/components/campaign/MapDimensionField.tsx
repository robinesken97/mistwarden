// ============================================
// MapDimensionField
// A labelled number box, in Create scene and Edit scene.
// ============================================

import { useId, useState } from 'react';
import { Block } from '@/components/ui/Block';
import { FieldLabel } from '@/components/ui/SettingsBlocks';
import { NUMBER_BOX } from './npcEditor/shared';
import { cn } from '@/utils/cn';

export default function MapDimensionField({
  label,
  value,
  onChange,
  min,
  max,
  decimals = false,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  /** Takes hundredths of a unit typed in the box, as a grid size between whole pixels. */
  decimals?: boolean;
}) {
  const boxId = useId();
  // What is typed stays as typed: "7" on the way to "70" must not jump to the smallest size.
  const [text, setText] = useState(String(value));
  const [shown, setShown] = useState(value);
  if (value !== shown) {
    setShown(value);
    setText(String(value));
  }
  const clamp = (v: number) => Math.max(min, Math.min(max, v));
  const read = (raw: string) => (decimals ? Math.round(parseFloat(raw) * 100) / 100 : parseInt(raw));
  return (
    <Block>
      <FieldLabel htmlFor={boxId}>{label}</FieldLabel>
      <input
        id={boxId}
        type="number"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          const typed = read(e.target.value);
          if (!Number.isFinite(typed) || clamp(typed) !== typed) return;
          setShown(typed);
          onChange(typed);
        }}
        onBlur={() => {
          const typed = read(text);
          const next = Number.isFinite(typed) ? clamp(typed) : value;
          setShown(next);
          setText(String(next));
          if (next !== value) onChange(next);
        }}
        min={min}
        max={max}
        step={decimals ? 'any' : undefined}
        className={cn(NUMBER_BOX, 'w-full')}
      />
    </Block>
  );
}
