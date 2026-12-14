// Added for Mistwarden on 2026-12-14.
// ============================================
// The token card's senses (approved sense mock, card 5): one chip per sense
// the token has, its symbol before "Darkvision 60 ft" (eye), "Blindsight
// 10 ft" (waves), "Truesight 30 ft" (sun). A sense an effect on it gives
// farther than its own (a Darkvision spell) is the accent chip, the token's
// own grey. Only the GM and the token's controller are sent its senses
// (utils/tokenMask.ts), so for anyone else the section is empty.
// ============================================

import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { useEffectsOfToken } from '@/stores/gameStore';
import StatusPill from '@/components/ui/StatusPill';
import StateIcon from '@/components/ui/StateIcon';
import type { StateIcon as StateIconName } from '@/components/campaign/map/stateIconData';
import { strongestSense } from '@/utils/rules/effects/evaluate';
import type { TokenSense } from '@/utils/senses';
import type { TokenCardSlotProps } from './slotProps';

const SENSES: ReadonlyArray<{ sense: TokenSense; label: string; icon: StateIconName; field: 'sightRadius' | 'blindsightRadius' | 'truesightRadius' }> = [
  { sense: 'darkvision', label: 'Darkvision', icon: 'eye', field: 'sightRadius' },
  { sense: 'blindsight', label: 'Blindsight', icon: 'waves', field: 'blindsightRadius' },
  { sense: 'truesight', label: 'Truesight', icon: 'sun', field: 'truesightRadius' },
];

export default function SensesSlot({ token }: TokenCardSlotProps) {
  const feetPerSquare = useOptionalCampaign()?.viewedMap?.feetPerSquare ?? 5;
  const applied = useEffectsOfToken(token).filter((v) => !v.pending).map((v) => v.effect);
  const chips = SENSES.flatMap(({ sense, label, icon, field }) => {
    const squares = token[field];
    const own = typeof squares === 'number' && squares > 0 ? Math.round(squares * feetPerSquare) : 0;
    const fromEffects = strongestSense(applied, sense);
    const feet = Math.max(own, fromEffects);
    return feet > 0 ? [{ label, icon, feet, byEffect: fromEffects > own }] : [];
  });
  if (chips.length === 0) return null;
  return (
    <ul aria-label="Senses" className="flex flex-wrap gap-2">
      {chips.map(({ label, icon, feet, byEffect }) => (
        <li key={label}>
          <StatusPill size="md" tone={byEffect ? 'brand' : 'muted'} icon={<StateIcon name={icon} size={14} />}>
            {label} {feet} ft
          </StatusPill>
        </li>
      ))}
    </ul>
  );
}
