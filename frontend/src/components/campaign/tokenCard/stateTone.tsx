// Added for Mistwarden on 2026-12-14.
import type { RingKind } from '@/utils/spellKinds';
import type { StateIcon as StateIconName } from '@/components/campaign/map/stateIconData';
import StateIcon from '@/components/ui/StateIcon';
import ActionIcon from '@/components/ui/ActionIcon';
import { ACTION_ICON_SIZE, type ActionIconName } from '@/components/campaign/map/actionIconData';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import { spellSymbol } from '@/utils/libraryRowContent';
import { cn } from '@/utils/cn';

/**
 * The filled badge of a ring kind (utils/spellKinds: `stateRingKind`,
 * `effectRingKind`), as the map's badge: what harms danger red, what helps
 * success green, concentration lilac, everything else the plain disc in its grey ring.
 */
export const STATE_KIND_TONE: Readonly<Record<RingKind, string>> = {
  harms: 'bg-danger ring-danger-ink/70',
  helps: 'bg-success ring-success-ink/70',
  // `!` over the white of the two filled kinds: on a light theme's fill a white symbol is gone.
  plain: 'bg-fill text-ink! ring-ring-plain',
  concentration: 'bg-brand text-brand-text! ring-brand-ink/70',
};

/**
 * A state's 40 px symbol in an effect row (approved token mock, cards 7 and
 * 8): its 28 px pictogram on a disc of its kind's colour, ringed as the map's
 * badge. Fills EffectRow's ring whole.
 */
export function StateDisc({ icon, kind }: { icon: StateIconName; kind: RingKind }) {
  return <span className={cn('grid size-10 place-items-center rounded-full text-white ring-2', STATE_KIND_TONE[kind])}><StateIcon name={icon} size={28} /></span>;
}

/** The quiet grey ring of a rule's row (the library's no-school spell ring): an action is only offered, colour on a disc means a state in force. */
const ACTION_RING = spellSymbol(null).ring;

/** An action's, movement kind's or situation's 40 px symbol (brief S2): the grey ring of the standard actions, its symbol at the ink-scaled size of its glyph. */
export function ActionDisc({ name }: { name: ActionIconName }) {
  return <SymbolDisc ring={ACTION_RING} className="size-10"><ActionIcon name={name} size={ACTION_ICON_SIZE[name]} /></SymbolDisc>;
}
