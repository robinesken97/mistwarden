// Added for Mistwarden on 2026-12-19.
// ============================================
// The fight in one of the forms, as a list for the log's scroller: 0 today's entries as the live logs draw them, K, B, A and N.
// K, B and A stand in the same frame (the round's bar, the turn's head); N's turn is its own block under the same bar, a hairline between two blocks (on the block, which is a row to the checker).
// ============================================

import { Fragment, useMemo, type CSSProperties } from 'react';
import EventEntry, { resultWidth } from '@/components/campaign/combat/EventLog';
import DiceResult, { LOG_AIR, rollColumns } from '@/components/campaign/DiceResult';
import type { DiceRolledEvent } from '@/types';
import { cn } from '@/utils/cn';
import { combatColumns, loggedEvents, mergeEventRolls } from '@/utils/combatEventRows';
import type { CombatEventSent } from '@/utils/rules/effects/combatEvent';
import { damageByType } from '@/utils/rules/effects/damageParts';
import type { Viewer } from './data';
import { EntryA } from './FormA';
import { EntryB } from './FormB';
import { EntryK } from './FormK';
import { BlocksF, figureVars, type WordIn } from './FormF';
import { BlocksN } from './FormN';
import { BlocksN2 } from './FormN2';
import { lineVars, LookContext, type Look } from './TargetLine';
import { figuresOf, logItems, mostTypes, rounds, toActs } from './model';
import { figureColumn, RoundBar, TurnHead } from './parts';

export const FORMS = ['0', 'K', 'B', 'A', 'N', 'N1', 'L', 'F'] as const;
export type Form = (typeof FORMS)[number];
/** closed: the dice by a tap. d20: the die that decided stands beside its number. open: every die, always. */
export type DiceMode = 'closed' | 'd20' | 'open';

const LOOK: Look = { damage: 'left', marks: 'beside' };
export interface FightProps { events: Readonly<Record<string, CombatEventSent>>; rolls: readonly DiceRolledEvent[]; viewer: Viewer; form: Form; dice: DiceMode; /** L's rings in px: 32, or the named variant 24. */ ring?: number; /** L's two open choices. */ look?: Look; /** F: where the damage's type stands in words. */ word?: WordIn }

export default function Fight({ events, rolls, viewer, form, dice, ring, look = LOOK, word = 'head' }: FightProps) {
  const acts = useMemo(() => toActs(logItems(events, rolls), viewer), [events, rolls, viewer]);
  const columns = useMemo(() => combatColumns(Object.values(events), rolls.filter((r) => !r.combatEventId || r.kind === 'heal').map((r) => String(r.result))), [events, rolls]);
  const today = { ...rollColumns([], columns.totals), '--roll-result': resultWidth(columns), '--dmg-digits': `${columns.amountDigits}ch`, '--dmg-col': columns.maxMarks > 3 ? '4.75rem' : columns.amountDigits > 2 ? '4.5rem' : '3.875rem' } as CSSProperties;
  if (form === '0') return <div className={cn('row-list @container', LOG_AIR)} style={today}><Today events={events} rolls={rolls} viewer={viewer} /></div>;
  const rowForm = form === 'L' || form === 'F';
  const groups = rounds(acts);
  const lastRun = groups[groups.length - 1]?.runs.slice(-1)[0];
  const style = { ...today, ...figureColumn(figuresOf(acts), mostTypes(acts)), ...(form === 'L' && lineVars(acts.flatMap((a) => a.rows), columns.amountDigits, ring)), ...(form === 'F' && figureVars(Math.max(2, ...acts.flatMap((a) => [a.rolled?.total ?? a.total ?? 0, ...a.rows.map((r) => r.damage?.amount ?? r.heal?.amount ?? 0)]).map((n) => String(n).length)), acts.flatMap((a) => a.rows))) };
  return (
    <div className={cn('@container flex flex-col', LOG_AIR, groups[0]?.round == null ? '-mt-4' : '', rowForm || form === 'N1' ? '-mb-6' : '-mb-4')} style={style} data-fight={form}>
      {groups.map((group, g) => (
        <section key={group.key} aria-label={group.round === null ? undefined : `Round ${group.round}`}>
          {group.round !== null && <RoundBar round={group.round} first={g === 0 || rowForm || form === 'N1'} />}
          {group.runs.map((run, r) => (
            <Fragment key={run.key}>
              {form === 'F' ? <BlocksF run={run} dice={dice} now={run === lastRun && run.turn !== null} first={r === 0} wordIn={word} /> : form === 'L' ? <LookContext.Provider value={look}><BlocksN2 run={run} dice={dice} now={run === lastRun && run.turn !== null} first={r === 0} /></LookContext.Provider> : form === 'N' || form === 'N1' ? <BlocksN run={run} dice={dice} now={run === lastRun && run.turn !== null} first={r === 0} grouped={form === 'N1'} /> : (
                <>
                  {run.turn && <TurnHead turn={run.turn} at={run.acts[0].time} now={run === lastRun} underBar={r === 0} />}
                  {/* The hairline between two entries of one turn; the first stands under the head's own. */}
                  <div className="[&>*+*]:border-t [&>*+*]:border-ink/12">
                    {run.acts.map((act) => (
                      <Fragment key={act.key}>
                        {form === 'K' ? <EntryK act={act} columns={columns} widths={{}} viewerIsGm={viewer === 'gm'} /> : form === 'A' ? <EntryA act={act} dice={dice} time /> : <EntryB act={act} dice={dice} time />}
                      </Fragment>
                    ))}
                  </div>
                </>
              )}
            </Fragment>
          ))}
        </section>
      ))}
    </div>
  );
}

/** Today's list as DiceRoller draws it (its `shown` loop): for the pictures of the whole fight beside the others. In the panel itself (form 0 there) the live component draws it. */
function Today({ events, rolls, viewer }: Pick<FightProps, 'events' | 'rolls' | 'viewer'>) {
  const items = mergeEventRolls({ rolls, order: 'oldestFirst', events, rendered: loggedEvents(events, rolls) });
  const columns = combatColumns(items.flatMap((i) => (i.kind === 'event' ? [i.event] : [])), items.flatMap((i) => (i.kind === 'roll' ? [String(i.roll.result)] : [])));
  return items.map((item) => (item.kind === 'event'
    ? <EventEntry key={item.key} event={item.event} rolls={item.rolls} columns={columns} viewerIsGm={viewer === 'gm'} time />
    : <DiceResult key={item.key} roll={item.roll} isCurrentUser={false} rollerIsGM={false} dense damageByType={damageByType(item.roll)} onResultColumn />));
}
