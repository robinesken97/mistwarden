// Added for Mistwarden on 2026-12-14.
// ============================================
// The token card's senses: facts in one line, one part per sense the token
// has, its symbol before "Darkvision 60 ft" (eye), "Blindsight
// 10 ft" (waves), "Truesight 30 ft" (sun). A sense an effect on it gives
// as far as its own or farther (a Darkvision spell) is in the accent colour, the
// token's own muted; under them, when such an effect runs on the round clock, the
// Automation tile that ends it (mock item 7). Only the GM and the token's
// controller are sent its senses (utils/tokenMask.ts): for anyone else the
// section is empty, even where an effect on the token is shown.
// ============================================

import { useOptionalCampaign } from '@/contexts/CampaignContext';
import { useEffectsOfToken } from '@/stores/gameStore';
import { ICON_ON_CAPS_18 } from '@/components/ui/AbilityWord';
import AutomationHint from '@/components/ui/AutomationHint';
import { Block, BlockHeader } from '@/components/ui/Block';
import StateIcon from '@/components/ui/StateIcon';
import type { StateIcon as StateIconName } from '@/components/campaign/map/stateIconData';
import { strongestSense } from '@/utils/rules/effects/evaluate';
import type { TokenSense } from '@/utils/senses';
import { formSensed } from '@/utils/visibilityRule';
import { cn } from '@/utils/cn';
import type { TokenCardSlotProps } from './slotProps';

const SENSES: ReadonlyArray<{ sense: TokenSense; label: string; icon: StateIconName; field: 'sightRadius' | 'blindsightRadius' | 'truesightRadius' }> = [
  { sense: 'darkvision', label: 'Darkvision', icon: 'eye', field: 'sightRadius' },
  { sense: 'blindsight', label: 'Blindsight', icon: 'waves', field: 'blindsightRadius' },
  { sense: 'truesight', label: 'Truesight', icon: 'sun', field: 'truesightRadius' },
];

export default function SensesSlot({ token, gmView }: TokenCardSlotProps) {
  const feetPerSquare = useOptionalCampaign()?.viewedMap?.feetPerSquare ?? 5;
  const views = useEffectsOfToken(token).filter((v) => !v.pending && (gmView || !v.hidden));
  // A viewer the token's senses are not sent to learns none of them from its effects either.
  const sensed = formSensed(token);
  if (!gmView && SENSES.every(({ field }) => sensed[field] === undefined)) return null;
  const applied = views.map((v) => v.effect);
  const chips = SENSES.flatMap(({ sense, label, icon, field }) => {
    const squares = sensed[field];
    const own = typeof squares === 'number' && squares > 0 ? Math.round(squares * feetPerSquare) : 0;
    const fromEffects = strongestSense(applied, sense);
    const feet = Math.max(own, fromEffects);
    // A tie counts as the effect's: the controller is sent the effect's sight folded into its own (tokenMask).
    return feet > 0 ? [{ sense, label, icon, feet, byEffect: fromEffects > 0 && fromEffects >= own }] : [];
  });
  if (chips.length === 0) return null;
  // The round clock ends a timed effect that gives a sense; one with no clock (until ended, a rest) it does not.
  const clocked = chips.some((c) => c.byEffect && views.some((v) => v.remainingRounds !== null && strongestSense([v.effect], c.sense) === c.feet));
  const list = (
    <div className="parts-line text-sm text-ink-muted">
      <ul aria-label="Senses" className="library-row-parts">
        {chips.map(({ label, icon, feet, byEffect }) => (
          <li key={label}>
            <span className={byEffect ? 'text-brand-ink' : undefined}>
              <StateIcon name={icon} size={18} className={cn('mr-1 inline-block', ICON_ON_CAPS_18)} />{`${label} ${feet} ft`}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
  return (
    <Block>
      <BlockHeader tone="sub" as="div">Senses</BlockHeader>
      {list}
      {clocked && <AutomationHint ruleKey="effectClock">Ended by the app.</AutomationHint>}
    </Block>
  );
}
