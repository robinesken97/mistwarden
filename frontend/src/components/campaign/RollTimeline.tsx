import { Fragment, type ReactNode } from 'react';
import { BlockHeader } from '@/components/ui/Block';
import type { DiceRolledEvent } from '@/types';
import { isOwnTurn, timelineGroups, turnRuns, type TimelineMode } from '@/utils/rollTimeline';
import { cn } from '@/utils/cn';
import { stamp } from './DiceResult';

/**
 * The dice log as a timeline (draft, two looks to choose from): the rolls of one fight round stand under a "Round 3" sub-header in
 * the rows' text line, a thin line through the rings joins them (index.css LOG TIMELINE), and the rolls after the fight stand under
 * "Fight ends", both heads the rules' block header without an icon, flush left with the rings. 'turns' puts a turn line ("Brann's turn",
 * 18/700 in the accent between two hairlines, the time of the turn's first roll after it) over each run of one creature's turn, whose own entries then
 * start with their kind and label. Rolls with no round (every roll stored today) stand as the plain list does. `rolls` are oldest first and
 * already the ones this viewer is shown: the heads come from them, so a round or a turn nobody here sees gives nothing away.
 */
type Rail = 'first' | 'mid' | 'last';

export default function RollTimeline({ rolls, mode, renderRoll }: {
  rolls: readonly DiceRolledEvent[];
  mode: TimelineMode;
  /** One entry; `ownTurn`: its name and time are the turn header's (turns look), so it starts with its kind and label; `rail`: its place among the round's rings (none for a round of one entry and for rolls outside a fight). */
  renderRoll: (roll: DiceRolledEvent, ownTurn: boolean, rail?: Rail) => ReactNode;
}) {
  return (
    <>
      {timelineGroups(rolls).map((group) => {
        // The line joins the rings of `among`: a round's rolls, or one turn's.
        const railOf = (roll: DiceRolledEvent, among: readonly DiceRolledEvent[]): Rail | undefined => {
          if (group.round === null || among.length < 2) return undefined;
          return roll === among[0] ? 'first' : roll === among[among.length - 1] ? 'last' : 'mid';
        };
        const title = group.round !== null ? `Round ${group.round}` : group.afterFight ? 'Fight ends' : undefined;
        return (
        <section
          key={group.key}
          aria-label={title}
          className={cn('row-group log-tl-group', group.round !== null && 'log-tl-rail')}
        >
          {title && (mode === 'rounds'
            ? <BlockHeader as="h3" tone="sub" size={16} bold className="log-tl-head text-ink!">{title}</BlockHeader>
            : (
              <h3 className="log-tl-head log-tl-band flex h-9 items-center justify-center rounded-[10px] bg-fill font-body text-base leading-5 font-bold text-ink">
                <span className="[text-box:trim-both_cap_alphabetic]">{title}</span>
              </h3>
            ))}
          {mode !== 'rounds'
            ? turnRuns(group).map((run, i) => (
              <Fragment key={run.key}>
                {run.turn && (
                  <div className={cn('log-tl-turn', mode === 'turns2' && 'log-tl-turn2')}>
                    <div className="log-tl-turn-name text-lg leading-6 [overflow-wrap:anywhere] [text-box:trim-both_cap_alphabetic]">
                      <span className="font-bold text-brand-ink">{run.turn.realName ?? run.turn.name}</span>
                      <span className="font-normal text-ink-muted">{"'s\u00a0turn"}</span>
                      {run.turn.realName && <span className="font-normal text-ink-muted">{'\u00a0'}(hidden)</span>}
                      <span className="ml-2 whitespace-nowrap text-sm font-normal text-ink-muted [vertical-align:.1em]">{stamp(run.rolls[0].timestamp)}</span>
                    </div>
                  </div>
                )}
                {/* A turn the viewer is not told of has no header, but the turn before it ends all the same. */}
                {!run.turn && i > 0 && <div aria-hidden="true" className="log-tl-turn-end" />}
                {run.rolls.map((roll) => renderRoll(roll, isOwnTurn(roll), railOf(roll, run.rolls)))}
              </Fragment>
            ))
            : group.rolls.map((roll) => renderRoll(roll, false, railOf(roll, group.rolls)))}
        </section>
        );
      })}
    </>
  );
}
