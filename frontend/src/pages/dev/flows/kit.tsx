// Shared pieces of the flow drawings (/dev/flows): sample people and the two-button footer.
import type { ReactNode } from 'react';
import Button from '@/components/ui/Button';
import { TokenSymbolAvatar } from '@/components/campaign/TokenSymbol';
import { NUMBER_BOX } from '@/components/campaign/npcEditor/shared';
import NumberField from '@/components/ui/NumberField';

export const nothing = () => {};

export const ring = (name: string, disposition = 'friendly', type = 'player') => <TokenSymbolAvatar name={name} type={type} disposition={disposition} className="size-10" />;

export function Footer({ primary, onPrimary, off, cancel = 'Cancel', onCancel = nothing }: { primary: string; onPrimary?: () => void; off?: boolean; cancel?: string; onCancel?: () => void }) {
  return (
    <>
      <Button type="button" variant="soft" onClick={onCancel}>{cancel}</Button>
      <Button type="button" variant="soft-accent" onClick={onPrimary ?? nothing} disabled={off}>{primary}</Button>
    </>
  );
}

/** A number box with its unit or sign beside it, so that every figure says what it is. */
export function Num({ label, value, onChange, unit, before, min = 0, max }: { label: string; value: number; onChange: (n: number) => void; unit?: ReactNode; before?: ReactNode; min?: number; max?: number }) {
  return (
    <span className="flex items-center gap-1.5">
      {before && <span className="text-sm text-ink-muted">{before}</span>}
      <NumberField value={value} onChange={onChange} min={min} max={max} aria-label={label} className={`${NUMBER_BOX} w-14`} />
      {unit && <span className="text-sm text-ink-muted">{unit}</span>}
    </span>
  );
}
