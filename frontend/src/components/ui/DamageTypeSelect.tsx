// Added for Mistwarden on 2026-12-14.
// ============================================
// DamageTypeSelect: the damage type of a hit typed by hand, a trigger's or a
// rider's (mock ride 9 and 10). Closed, the ghost select with the type's
// symbol in its colour and its name; open, the 13 types in two columns of
// 44 px rows, the chosen one filled with the check at its right. The app's
// one Select underneath (keys, type-ahead, a form's value).
// ============================================

import { forwardRef } from 'react';
import { DAMAGE_TYPES, type DamageType } from '@/utils/rules/effects/model';
import { Select, type SelectProps } from './Select';
import DamageTypeIcon, { damageTypeName } from './DamageTypeIcon';

export interface DamageTypeSelectProps extends Omit<SelectProps, 'value' | 'onChange' | 'children' | 'optionIcon' | 'menuColumns'> {
  value: DamageType;
  onChange: (type: DamageType) => void;
}

const icon = (value: string) => <DamageTypeIcon type={value as DamageType} />;

export const DamageTypeSelect = forwardRef<HTMLSelectElement, DamageTypeSelectProps>(function DamageTypeSelect({ value, onChange, ...rest }, ref) {
  return (
    <Select ref={ref} {...rest} value={value} onChange={(e) => onChange(e.target.value as DamageType)} optionIcon={icon} menuColumns={2}>
      {DAMAGE_TYPES.map((type) => <option key={type} value={type}>{damageTypeName(type)}</option>)}
    </Select>
  );
});

export default DamageTypeSelect;
