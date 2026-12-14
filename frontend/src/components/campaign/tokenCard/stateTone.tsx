// Added for Mistwarden on 2026-12-14.
import type { StateKind } from '@/utils/tokenStates';
import type { StateIcon as StateIconName } from '@/components/campaign/map/stateIconData';
import StateIcon from '@/components/ui/StateIcon';

/**
 * A state's kind in the DOM, in the theme's colours the map's badges are
 * drawn in (map/stateBadges.ts STATE_TONES): harmful danger red, beneficial
 * success green, neutral info blue. `ring` is the readable ink for a symbol's
 * ring (SymbolDisc), `badge` a filled disc's fill and ring.
 */
export const STATE_KIND_TONE: Readonly<Record<StateKind, { ring: string; badge: string }>> = {
  harmful: { ring: 'var(--color-danger-ink)', badge: 'bg-danger ring-danger-ink/70' },
  beneficial: { ring: 'var(--color-success-ink)', badge: 'bg-success ring-success-ink/70' },
  neutral: { ring: 'var(--color-info-ink)', badge: 'bg-info ring-info-ink/70' },
};

/**
 * A state's 40 px symbol in an effect row (approved token mock, cards 7 and
 * 8): its 28 px pictogram in white on a disc of its kind's colour, ringed as
 * the map's badge. Fills EffectRow's ring whole.
 */
export function StateDisc({ icon, kind }: { icon: StateIconName; kind: StateKind }) {
  return (
    <span className={`grid size-10 place-items-center rounded-full text-white ring-2 ${STATE_KIND_TONE[kind].badge}`}>
      <StateIcon name={icon} size={28} />
    </span>
  );
}
