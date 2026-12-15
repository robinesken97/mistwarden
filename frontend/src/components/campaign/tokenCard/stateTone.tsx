// Added for Mistwarden on 2026-12-14.
import type { StateKind } from '@/utils/tokenStates';
import type { StateIcon as StateIconName } from '@/components/campaign/map/stateIconData';
import StateIcon from '@/components/ui/StateIcon';
import ActionIcon from '@/components/ui/ActionIcon';
import { ACTION_ICON_SIZE, type ActionIconName } from '@/components/campaign/map/actionIconData';
import { SymbolDisc } from '@/components/campaign/TokenSymbol';
import { spellSymbol } from '@/utils/libraryRowContent';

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

/** The 40 px disc of a kind, ringed as the map's badge: the symbol in white. */
function KindDisc({ kind, children }: { kind: StateKind; children: React.ReactNode }) {
  return <span className={`grid size-10 place-items-center rounded-full text-white ring-2 ${STATE_KIND_TONE[kind].badge}`}>{children}</span>;
}

/**
 * A state's 40 px symbol in an effect row (approved token mock, cards 7 and
 * 8): its 28 px pictogram in white on a disc of its kind's colour, ringed as
 * the map's badge. Fills EffectRow's ring whole.
 */
export function StateDisc({ icon, kind }: { icon: StateIconName; kind: StateKind }) {
  return <KindDisc kind={kind}><StateIcon name={icon} size={28} /></KindDisc>;
}

/** The quiet grey ring of a rule's row (the library's no-school spell ring): an action is only offered, colour on a disc means a state in force. */
const ACTION_RING = spellSymbol(null).ring;

/** An action's, movement kind's or situation's 40 px symbol (brief S2): the grey ring of the standard actions, its symbol at the ink-scaled size of its glyph. */
export function ActionDisc({ name }: { name: ActionIconName }) {
  return <SymbolDisc ring={ACTION_RING} className="size-10"><ActionIcon name={name} size={ACTION_ICON_SIZE[name]} /></SymbolDisc>;
}
