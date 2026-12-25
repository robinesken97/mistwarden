// ============================================
// MapDimensionField
// A labelled number box, in Create scene and Edit scene.
// ============================================

import { useId } from 'react';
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
  const clamp = (v: number) => Math.max(min, Math.min(max, v));
  const read = (raw: string) => (decimals ? Math.round(parseFloat(raw) * 100) / 100 : parseInt(raw));
  return (
    <Block>
      <FieldLabel htmlFor={boxId}>{label}</FieldLabel>
      <input
        id={boxId}
        type="number"
        value={value}
        onChange={(e) => onChange(clamp(read(e.target.value) || min))}
        min={min}
        max={max}
        step={decimals ? 'any' : undefined}
        className={cn(NUMBER_BOX, 'w-18!')}
      />
    </Block>
  );
}
