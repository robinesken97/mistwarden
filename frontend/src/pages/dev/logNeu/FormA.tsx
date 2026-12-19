// Added for Mistwarden on 2026-12-19.
// ============================================
// Form A, the sentence: line 1 tells it ("Hits Skarn"), the verb carries the outcome and its colour; line 2 proves it, small and muted;
// at the right always what it came to. A miss is muted and has no figure.
// ============================================

import { What } from '@/components/ui/FeedLine';
import { RolledBoxes } from '@/components/campaign/DiceResult';
import { cn } from '@/utils/cn';
import type { CombatTargetRow } from '@/utils/combatEventRows';
import { figureOf, ownFigure, type Act } from './model';
import { AgainstDc, DeedName, DiceLine, FigureOnLine, Level, LINE, Name, notes, Parts, Rolled, Time } from './parts';
import Press from './Press';
import type { DiceMode } from './forms';

const LINE_GRID = 'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3';
const cap = (verb: string, first: boolean) => (first ? verb[0].toUpperCase() + verb.slice(1) : verb);

/** A creature's own sentence under a cast: "Bandit fails, 10". */
function saveWords(row: CombatTargetRow): { verb: string; ink: string } {
  if (row.state === 'waiting') return { verb: 'has not rolled yet', ink: 'text-ink-muted' };
  if (row.state === 'gmCall') return { verb: 'waits for the DM', ink: 'text-ink-muted' };
  return row.outcome === 'success' ? { verb: 'saves', ink: 'text-success-ink' } : { verb: 'fails', ink: 'text-danger-ink' };
}

/** The main sentence; the actor is left out under the head of their own turn. */
function Sentence({ act }: { act: Act }) {
  const who = act.own ? null : <><Name creature={act.who} />{' '}</>;
  const row = act.rows[0];
  if (act.kind === 'attack' && row) {
    const hit = row.outcome === 'hit';
    const verb = row.critical ? (hit ? 'critically hits' : 'misses badly') : hit ? 'hits' : 'misses';
    return <>{who}<b className={cn('font-bold', hit ? 'text-success-ink' : 'text-danger-ink')}>{cap(verb, act.own)}</b>{' '}<Name creature={row.creature} /></>;
  }
  if (act.kind === 'heal' && row) return <>{who}<b className="font-bold text-success-ink">{cap('heals', act.own)}</b>{' '}<Name creature={row.creature} /></>;
  if (act.kind === 'cast') return <>{who}<span className="text-ink-muted">{cap('casts', act.own)}</span>{' '}<What>{act.what}</What><Level act={act} /></>;
  if (act.noTarget) return <>{who}<span className="text-ink-muted">{cap('attacks', act.own)}</span></>;
  return <>{who}<DeedName act={act} /></>;
}

export function EntryA({ act, dice, time }: { act: Act; dice: DiceMode; time: boolean }) {
  const [row] = act.rows;
  const single = act.kind === 'attack' || act.kind === 'heal';
  const figure = single && row ? figureOf(act, row) : ownFigure(act);
  const missed = row?.outcome === 'miss';
  const hitWords = act.total !== null && act.kind === 'attack' && `${act.total}${row?.ac != null ? ` against AC ${row.ac}` : ' to hit'}`;
  const facts = [
    act.kind !== 'cast' && (single || act.noTarget) && act.what,
    act.kind === 'heal' && act.head?.spell?.level,
    dice === 'd20' && act.kind === 'attack' && act.roll ? <span className="inline-flex items-center gap-u8">{hitWords}<RolledBoxes roll={act.roll} kind="attack" /></span> : hitWords,
    act.noTarget && 'No target',
    act.kind === 'cast' && act.head?.against?.kind === 'dc' && <AgainstDc act={act} />,
    ...(single && row ? notes({ ...row, ac: null }) : []),
  ];
  return (
    <Press label={act.what} always={dice === 'open'} className="py-4" data-entry={act.key} data-log-entry="">
      {(open) => (
        <div className="[&>*+*]:mt-(--row-l2)">
          <div className={LINE_GRID}>
            <span className={cn('row-title font-normal', LINE, missed && 'opacity-80')}><Sentence act={act} />{time && !act.turn && <Time at={act.time} />}</span>
            {act.kind === 'cast' ? <Rolled act={act} /> : <FigureOnLine figure={figure} />}
          </div>
          {facts.some(Boolean) && <Parts parts={facts} />}
          {open && act.roll && <DiceLine roll={act.roll} kind={act.kind === 'attack' ? 'attack' : 'check'} />}
          {open && act.rolled?.roll && <DiceLine roll={act.rolled.roll} kind="damage" />}
          {!single && act.rows.map((r) => {
            const words = saveWords(r);
            const save = act.item.kind === 'event' && r.roll ? act.item.rolls.find((x) => x.id === r.roll?.rollId) : undefined;
            return (
              <div key={r.key} data-target={r.key} className="pl-4">
                <div className={LINE_GRID}>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-(--row-l2)">
                    <span className={LINE}><Name creature={r.creature} />{' '}<span className={cn('font-bold', words.ink)}>{words.verb}</span>{r.roll && <span className="text-ink-muted">, {r.roll.total}</span>}</span>
                    <Parts parts={notes(r)} />
                  </div>
                  <FigureOnLine figure={figureOf(act, r)} />
                </div>
                {open && save && <div className="mt-(--row-l2)"><DiceLine roll={save} kind="save" /></div>}
              </div>
            );
          })}
        </div>
      )}
    </Press>
  );
}
