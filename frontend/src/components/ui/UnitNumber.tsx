// Added for Mistwarden on 2026-12-25.
/** A window's number box with its unit or sign beside it, so that every figure says what it is. */
import type { ComponentProps, ReactNode } from 'react';
import { NUMBER_BOX } from '@/components/campaign/npcEditor/shared';
import NumberField from './NumberField';

export default function UnitNumber({ label, symbol, unit, before, min = 0, ...field }: Pick<ComponentProps<typeof NumberField>, 'value' | 'onChange' | 'min' | 'max' | 'step' | 'integer'> & { label: string; /** The symbol of the game element the figure counts. */ symbol?: ReactNode; unit?: string; before?: string }) {
  return (
    <span className="flex items-center gap-1.5">
      {symbol && <span className="text-ink-secondary">{symbol}</span>}
      {before && <span className="text-sm text-ink-muted">{before}</span>}
      <NumberField min={min} {...field} aria-label={label} className={`${NUMBER_BOX} w-14`} />
      {unit && <span className="text-sm text-ink-muted">{unit}</span>}
    </span>
  );
}
