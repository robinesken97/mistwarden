// ============================================
// MapDimensionField
// Number input paired with a range slider for easier adjustment,
// in Create Map and Edit Map. The label names the number box; the
// slider is named "<label> slider".
// ============================================

import { useId } from 'react';
import { Block } from '@/components/ui/Block';
import { FieldLabel } from '@/components/ui/SettingsBlocks';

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
        className="input-field"
      />
      <input
        type="range"
        min={min}
        max={max}
        value={value}
        step={decimals ? 'any' : undefined}
        onChange={(e) => onChange(decimals ? Math.round(parseFloat(e.target.value) * 100) / 100 : parseInt(e.target.value))}
        className="w-full pointer-coarse:h-11 accent-moss-green cursor-pointer"
        aria-label={`${label} slider`}
      />
    </Block>
  );
}
