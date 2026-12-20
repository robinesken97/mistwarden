// Added for Mistwarden on 2026-12-18.
// ============================================
// Step 6 of /dev/target-pick: the cast and the saves it asked for as the log's own entry (components/campaign/combat/EventLog.tsx, where the
// two forms Robin approved live since 19.12.), fed as the live logs feed it: the event as the viewer is sent it and the event's rolls.
// ============================================

import { cn } from '@/utils/cn';
import StateIcon from '@/components/ui/StateIcon';
import { LOG_AIR, widestTotal } from '@/components/campaign/DiceResult';
import EventEntry from '@/components/campaign/combat/EventLog';
import { combatColumns } from '@/utils/combatEventRows';
import type { CombatEvent } from '@/utils/rules/effects/combatEvent';
import { CAP } from './parts';
import { rollsOf, sentTo, type SpellKey, type TableFlags, type Viewer } from './data';

const query = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
/** ?grid=shared (r14a2, a variant, not a rule yet): a giant cast's typed sums on the text's lines (DiceResult ON_TEXT_LINES). */
const GRID_SHARED = query.get('grid') === 'shared';
/** ?amount=middle (r14a2, a variant for Robin): in the wide log and the result card the amount on the row's middle, the line of the outcome and the
 *  total, its marks' line mirrored above it (the rows grow by that line and its gap). Off: the amount on the column's top line in every row. */
export const AMOUNT_MIDDLE = query.get('amount') === 'middle';

/** A cast that rolls no damage: what a fail does, as the spell says it (06c). No event carries it, so the page does. */
const ON_A_FAIL = <span className="inline-flex items-center gap-u8 text-base leading-5 text-ink-muted"><StateIcon name="paralyzed" size={16} className="text-warning-ink" /><span className={CAP}>Paralyzed on a fail</span></span>;

/** The cast and its saves, as `viewer` is sent it (with the campaign's switches). `form`: the Dice tab's, or the sheet's log, which switches by its own width. */
export function LogList({ event, spell, form, viewer = 'gm', flags }: { event: CombatEvent; spell: SpellKey; form: 'narrow' | 'auto'; viewer?: Viewer; flags?: TableFlags }) {
  const sent = sentTo(event, viewer, flags);
  const columns = combatColumns([sent]);
  return (
    <div className={cn('row-list', LOG_AIR)} style={widestTotal(columns.totals)}>
      <EventEntry event={sent} rolls={rollsOf(spell, event)} columns={columns} viewerIsGm={viewer === 'gm'} form={form} noDamage={spell === 'hold' ? ON_A_FAIL : undefined} amountMiddle={AMOUNT_MIDDLE} lineGrid={GRID_SHARED} />
    </div>
  );
}
