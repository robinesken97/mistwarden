import { Fragment, type ReactNode } from 'react';
import { BlockHeader } from '@/components/ui/Block';
import type { DiceRolledEvent } from '@/types';
import { isOwnTurn, timelineGroups, turnRuns, type TimelineMode } from '@/utils/rollTimeline';
import { cn } from '@/utils/cn';

/**
 * The dice log as a timeline (draft, two looks to choose from): the rolls of one fight round stand under a "Round 3" sub-header in
 * the rows' text line, a thin line through the rings joins them (index.css LOG TIMELINE), and the rolls after the fight stand under
 * "Fight ends". 'turns' puts a turn line ("Brann's turn") over each run of one creature's turn, whose own entries then show the
 * time alone on line 1. Rolls with no round (every roll stored today) stand as the plain list does. `rolls` are oldest first and
 * already the ones this viewer is shown: the heads come from them, so a round or a turn nobody here sees gives nothing away.
 */
type Rail = 'first' | 'mid' | 'last';

export default function RollTimeline({ rolls, mode, renderRoll }: {
  rolls: readonly DiceRolledEvent[];
  mode: TimelineMode;
  /** One entry; `ownTurn`: its name is the turn line's (turns look), so line 1 holds the time alone; `rail`: its place among the round's rings (none for a round of one entry and for rolls outside a fight). */
  renderRoll: (roll: DiceRolledEvent, ownTurn: boolean, rail?: Rail) => ReactNode;
}) {
  return (
    <>
      {timelineGroups(rolls).map((group) => {
        const railOf = (roll: DiceRolledEvent): Rail | undefined => {
          if (group.round === null || group.rolls.length < 2) return undefined;
          return roll === group.rolls[0] ? 'first' : roll === group.rolls[group.rolls.length - 1] ? 'last' : 'mid';
        };
        return (
        <section
          key={group.key}
          aria-label={group.round !== null ? `Round ${group.round}` : group.afterFight ? 'Fight ends' : undefined}
          className={cn('row-group log-tl-group', group.round !== null && 'log-tl-rail')}
        >
          {group.round !== null && <BlockHeader as="h3" tone="sub" size={16} className="log-tl-head">Round {group.round}</BlockHeader>}
          {group.afterFight && <BlockHeader as="h3" tone="sub" size={16} className="log-tl-head"><span className="text-ink-muted">Fight ends</span></BlockHeader>}
          {mode === 'turns'
            ? turnRuns(group).map((run, i) => (
              <Fragment key={`${run.turn?.id ?? 'free'}-${i}`}>
                {run.turn && (
                  <div className="log-tl-turn text-sm leading-5 [overflow-wrap:anywhere] [text-box:trim-both_cap_alphabetic]">
                    <span>
                      <span className="font-semibold text-brand-ink">{run.turn.realName ?? run.turn.name}</span>
                      <span className="text-ink-muted">{"'s turn"}</span>
                      {run.turn.realName && <span className="text-ink-muted">{'\u00a0'}(hidden)</span>}
                    </span>
                  </div>
                )}
                {run.rolls.map((roll) => renderRoll(roll, isOwnTurn(roll), railOf(roll)))}
              </Fragment>
            ))
            : group.rolls.map((roll) => renderRoll(roll, false, railOf(roll)))}
        </section>
        );
      })}
    </>
  );
}
