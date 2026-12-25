// Added for Mistwarden on 2026-12-14.
// ============================================
// QuantitySelect: an item's quantity at the end of an inventory row (mock
// itemvar 18): its own small ghost select, the number and a chevron at the
// standard size, 64 px wide, never stretched (Robin 14.12., round 7). The number is right-aligned, so its last figure always
// stands at the same place beside the chevron and more figures grow to the left; 8 px before the first one, so from three on the box grows too (Robin 15.12.). The slot is 64. The menu lists 1 to `max` (and the quantity held, if more) and
// "More", which turns the slot into a number box for any amount; leaving the
// box turns it back.
// ============================================

import { useEffect, useRef, useState } from 'react';
import { Select } from './Select';
import NumberField from './NumberField';

export interface QuantitySelectProps {
  value: number;
  onChange: (quantity: number) => void;
  /** The last number the menu lists before "More". */
  max?: number;
  /** "Quantity of Arrows": what a screen reader hears. */
  'aria-label'?: string;
  disabled?: boolean;
  /** The menu opens, before a number is picked or typed. */
  onOpen?: () => void;
}

const MORE = 'more';

export default function QuantitySelect({ value, onChange, max = 10, 'aria-label': label = 'Quantity', disabled, onOpen }: QuantitySelectProps) {
  const [typing, setTyping] = useState(false);
  const boxRef = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (typing) boxRef.current?.querySelector('input')?.select();
  }, [typing]);

  if (typing) {
    return (
      <span ref={boxRef} className="contents" onBlur={() => setTyping(false)}>
        <NumberField value={value} onChange={onChange} min={1} aria-label={label} className="h-11 w-16 rounded-[10px] bg-fill text-center text-base text-ink [font-variant-numeric:lining-nums_tabular-nums] focus-visible:outline-2 focus-visible:outline-brand" />
      </span>
    );
  }
  // A row can stand at none (spent ammunition): 0 is listed only while it is the value.
  const numbers = [...(value < 1 ? [value] : []), ...Array.from({ length: Math.max(max, value) }, (_, i) => i + 1).filter((n) => n <= max || n === value)];
  return (
    <Select
      value={String(value)}
      onChange={(e) => (e.target.value === MORE ? setTyping(true) : onChange(Number(e.target.value)))}
      aria-label={label}
      disabled={disabled}
      onOpen={onOpen}
      className="min-h-11! w-auto min-w-16 gap-x-1! pl-2! text-right! whitespace-nowrap text-base [font-variant-numeric:lining-nums_tabular-nums]"
    >
      {numbers.map((n) => <option key={n} value={n}>{n}</option>)}
      <option value={MORE}>More</option>
    </Select>
  );
}
