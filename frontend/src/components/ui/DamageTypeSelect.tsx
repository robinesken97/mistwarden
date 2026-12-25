// Added for Mistwarden on 2026-12-14.
// ============================================
// DamageTypeSelect: the damage type of a hit typed by hand, a trigger's or a
// rider's (mock ride 9 and 10). Closed, the ghost select with the type's
// symbol in its colour and its name; open, the 13 types in two columns of
// 44 px rows, the chosen one filled with the check at its right. The app's
// one Select underneath (keys, type-ahead, a form's value).
// DamageTypeField: the same for a sheet's attacks, where the type is free text.
// ============================================

import { forwardRef, useState } from 'react';
import { DAMAGE_TYPES, type DamageType } from '@/utils/rules/effects/model';
import { Select, type SelectProps } from './Select';
import DamageTypeIcon, { damageTypeName } from './DamageTypeIcon';
import { readDamageType } from '@/utils/rules/effects/res';
import { cn } from '@/utils/cn';

export interface DamageTypeSelectProps extends Omit<SelectProps, 'value' | 'onChange' | 'children' | 'optionIcon' | 'menuColumns'> {
  value: DamageType;
  onChange: (type: DamageType) => void;
}

const icon = (value: string, closed?: boolean) => <DamageTypeIcon type={value as DamageType} size={closed ? 14 : 16} />;

export const DamageTypeSelect = forwardRef<HTMLSelectElement, DamageTypeSelectProps>(function DamageTypeSelect({ value, onChange, ...rest }, ref) {
  return (
    <Select ref={ref} {...rest} value={value} onChange={(e) => onChange(e.target.value as DamageType)} optionIcon={icon} menuColumns={2}>
      {DAMAGE_TYPES.map((type) => <option key={type} value={type}>{damageTypeName(type)}</option>)}
    </Select>
  );
});

const OTHER = '__other__';
/** The box of a filled field (the attack editor's). */
const FIELD = 'min-h-11 w-full min-w-0 rounded-[10px] border border-ink/20 bg-surface-dark px-3 text-base text-ink';
// cn only joins, so the Select's own utilities are overridden with `!`.
const FIELD_SELECT = 'gap-2 py-3! pr-3! max-[389px]:gap-1 max-[389px]:pl-2! max-[389px]:pr-2! bg-surface-dark! hover:bg-surface-dark! aria-expanded:bg-surface-dark! [&>svg:last-child]:ml-0 [&>svg:last-child]:size-4 [&>svg:last-child]:text-ink-secondary';

/**
 * A damage type stored as free text: the 13 types, "No type" for none, a stored other value ("piercing and fire") as one
 * more row shown as it is, and "Other" to type one. The stored value only changes when the user changes it.
 */
export function DamageTypeField({ value, onChange, maxLength, 'aria-label': label, className }: {
  value: string; onChange: (type: string) => void; maxLength: number; 'aria-label': string; className?: string;
}) {
  // 'entered': Enter closed the text box, and the select takes the focus back.
  const [mode, setMode] = useState<'select' | 'typing' | 'entered'>('select');
  const known = readDamageType(value);
  if (mode === 'typing') {
    return (
      <input type="text" autoFocus aria-label={label} value={value} maxLength={maxLength} placeholder="e.g., slashing"
        onFocus={(e) => e.target.select()} onChange={(e) => onChange(e.target.value)} onBlur={() => setMode((now) => (now === 'typing' ? 'select' : now))}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); setMode('entered'); } }}
        className={cn(FIELD, 'focus-visible:outline-2 focus-visible:outline-brand', className)} />
    );
  }
  return (
    <Select aria-label={label} value={value} autoFocus={mode === 'entered'} menuColumns={2} className={cn(FIELD, FIELD_SELECT, !value && 'text-ink-muted!', (known || !value.trim()) && '[&>span]:whitespace-nowrap', className)}
      // The closed box has no symbol: it stands before the field, in the card's symbol column.
      // In the menu a row without a symbol keeps its place, so all words stand in one column.
      optionIcon={(v, closed) => { if (closed) return null; const type = readDamageType(v); return type ? <DamageTypeIcon type={type} /> : <span aria-hidden="true" className="size-4 shrink-0" />; }}
      onChange={(e) => { if (e.target.value === OTHER) setMode('typing'); else onChange(e.target.value); }}
    >
      <option value={value.trim() ? '' : value}>No type</option>
      {DAMAGE_TYPES.map((type) => <option key={type} value={known === type ? value : type}>{damageTypeName(type)}</option>)}
      {value.trim() && !known && <option value={value}>{value}</option>}
      <option value={OTHER}>Other</option>
    </Select>
  );
}

export default DamageTypeSelect;
