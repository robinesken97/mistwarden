// Added for Mistwarden on 2026-12-19.
// ============================================
// Form B, the hit list: the act is the head (who, with what, and at the right the number THEY rolled), under it one line a creature in
// fixed columns: name | its own save | outcome | what it cost. Every number stands with the one who rolled it. A check is one line.
// A thin line joins the head's symbol to its creatures (the live log's line of one roll, Robin 16.12.).
// ============================================

import { RolledBoxes } from '@/components/campaign/DiceResult';
import { cn } from '@/utils/cn';
import type { CombatTargetRow } from '@/utils/combatEventRows';
import { figureOf, ownFigure, type Act } from './model';
import { AgainstDc, CAP, DeedIcon, DeedName, DiceLine, FigureOnLine, Level, LINE, Name, notes, outcomeOf, Parts, Rolled, SMALL, Time } from './parts';
import Press from './Press';
import type { DiceMode } from './forms';

const HEAD = 'grid grid-cols-[1.25rem_minmax(0,1fr)_auto] items-center gap-x-3';
/** The outcome's column, as wide as "Success", "DM's call" and "Critical" over its word. */
const OUTCOME = 'w-[4.5rem]';

function CreatureLine({ act, row, open, saves }: { act: Act; row: CombatTargetRow; open: boolean; saves: boolean }) {
  const outcome = outcomeOf(act, row);
  const save = act.item.kind === 'event' && row.roll ? act.item.rolls.find((r) => r.id === row.roll?.rollId) : undefined;
  return (
    <div data-target={row.key} className={cn('grid items-center gap-x-u8', saves ? 'grid-cols-[minmax(0,1fr)_1.5rem_4.5rem_auto]' : 'grid-cols-[minmax(0,1fr)_4.5rem_auto]')}>
      <Parts className="min-w-0 [&>.library-row-parts]:items-center" parts={[<span key="name" className={cn('row-title', LINE)}><Name creature={row.creature} /></span>, ...notes({ ...row, ac: null })]} />
      {saves && <span className={cn('text-center text-base leading-5 text-ink-muted lining-nums', CAP)} data-save-total="">{row.roll?.total}</span>}
      <span className={cn('flex justify-center text-center text-base leading-(--row-l2-lh) font-bold', OUTCOME, outcome?.ink)}><span className={CAP} data-outcome="">{outcome?.word}</span></span>
      <FigureOnLine figure={figureOf(act, row)} />
      {open && save && <div className="col-span-full pt-(--row-l2)"><DiceLine roll={save} kind="save" /></div>}
    </div>
  );
}

export function EntryB({ act, dice, time }: { act: Act; dice: DiceMode; time: boolean }) {
  const own = ownFigure(act);
  const saves = act.rows.some((r) => r.roll);
  return (
    <Press label={act.what} always={dice === 'open'} className="py-4" data-entry={act.key} data-log-entry="">
      {(open) => (
        <>
          <div className={HEAD}>
            <DeedIcon act={act} />
            <span className={cn('row-title font-normal', LINE)}>{!act.own && <><Name creature={act.who} />{' '}</>}<DeedName act={act} /><Level act={act} />{time && !act.turn && <Time at={act.time} />}</span>
            {act.kind === 'check' || act.kind === 'save' ? (
              <FigureOnLine figure={own} before={dice === 'd20' && !open && act.roll ? <RolledBoxes roll={act.roll} kind={act.kind} /> : undefined} />
            ) : own && !act.noTarget ? <FigureOnLine figure={own} /> : <Rolled act={act}>{dice === 'd20' && !open && act.roll && <RolledBoxes roll={act.roll} kind="attack" />}</Rolled>}
          </div>
          <div className="relative pl-8">
            {act.rows.length > 0 && <span aria-hidden="true" className="absolute top-2 bottom-1 left-2.5 w-px bg-ink/20" />}
            <div className="[&>*]:pt-(--row-l2)">
              {act.head?.against?.kind === 'dc' && <div className={SMALL}><AgainstDc act={act} /></div>}
              {open && act.roll && <div><DiceLine roll={act.roll} kind={act.kind === 'attack' ? 'attack' : 'check'} /></div>}
              {open && act.rolled?.roll && <div><DiceLine roll={act.rolled.roll} kind="damage" /></div>}
              {act.rows.map((row) => <CreatureLine key={row.key} act={act} row={row} open={open} saves={saves} />)}
              {act.noTarget && (
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-u8"><span className={SMALL}>No target</span><FigureOnLine figure={own} /></div>
              )}
            </div>
          </div>
        </>
      )}
    </Press>
  );
}
