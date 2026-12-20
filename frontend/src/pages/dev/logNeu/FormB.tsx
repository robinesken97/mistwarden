// Added for Mistwarden on 2026-12-19.
// ============================================
// Form B, the hit list: the act is the head (who, with what, and at the right the number THEY rolled), under it one line a creature in
// fixed columns: name | its own save | outcome | what it cost. Every number stands with the one who rolled it. A check is one line.
// A thin line joins the head's symbol to its creatures (the live log's line of one roll, Robin 16.12.).
// ============================================

import { RolledBoxes } from '@/components/campaign/DiceResult';
import { cn } from '@/utils/cn';
import type { CombatTargetRow } from '@/utils/combatEventRows';
import { figureOf, ownFigure, wordRow, type Act } from './model';
import { AgainstDc, CAP, DeedIcon, DeedName, DiceLine, FigureOnLine, FigureWord, Level, LINE, Name, NAME_FIRST, notes, outcomeOf, Parts, Rolled, SMALL, Time, typesNote } from './parts';
import Press from './Press';
import type { DiceMode } from './forms';

const HEAD = 'grid grid-cols-[1.25rem_minmax(0,1fr)_auto] items-center gap-x-3';
/** The outcome's column, as wide as "Critical hit" on one line (bold 16 px). */
const OUTCOME = 'w-[5.75rem]';

function CreatureLine({ act, row, open, saves, word }: { act: Act; row: CombatTargetRow; open: boolean; saves: boolean; /** The row that carries the damage words (the act's first with damage). */ word: boolean }) {
  const outcome = outcomeOf(act, row);
  const figure = figureOf(act, row);
  const save = act.item.kind === 'event' && row.roll ? act.item.rolls.find((r) => r.id === row.roll?.rollId) : undefined;
  // Who is hit: an attack or a heal names its target after "to", so the name beside the actor's is not read as the actor.
  const aimed = act.kind === 'attack' || act.kind === 'heal';
  const name = aimed ? <span key="name"><span className="font-normal text-ink-muted">to </span><Name creature={row.creature} /></span> : <Name key="name" creature={row.creature} />;
  return (
    <div data-target={row.key} className={cn('grid items-center gap-x-u8', saves ? 'grid-cols-[minmax(0,1fr)_1.5rem_5.75rem_auto]' : 'grid-cols-[minmax(0,1fr)_5.75rem_auto]')}>
      <Parts className={cn('min-w-0', NAME_FIRST)} parts={[name, ...notes({ ...row, ac: null }, { down: false }), word && typesNote(figure)]} />
      {saves && <span className={cn('text-center text-base leading-5 text-ink-muted lining-nums', CAP)} data-save-total="">{row.roll?.total}</span>}
      <span className={cn('flex justify-center text-center text-base leading-(--row-l2-lh) font-bold whitespace-nowrap', OUTCOME, outcome?.ink)}><span className={CAP} data-outcome="">{outcome?.word}</span></span>
      <FigureOnLine figure={figure} />
      <FigureWord figure={figure} row={row} word={word} className="col-[-2/-1] justify-self-end pt-(--row-l2)" />
      {open && save && <div className="col-span-full pt-(--row-l2)"><DiceLine roll={save} kind="save" /></div>}
    </div>
  );
}

export function EntryB({ act, dice, time }: { act: Act; dice: DiceMode; time: boolean }) {
  const own = ownFigure(act);
  const saves = act.rows.some((r) => r.roll);
  const first = wordRow(act);
  return (
    <Press label={act.what} always={dice === 'open'} className="py-4" data-entry={act.key} data-log-entry="" data-row="">
      {(open) => (
        <>
          <div className={HEAD}>
            <DeedIcon act={act} className="-my-1 size-5" />
            <span className={cn('row-title font-normal', LINE)}><span className="whitespace-nowrap">{!act.own && <><Name creature={act.who} />{' '}</>}<DeedName act={act} /></span><Level act={act} />{time && !act.turn && <span className="[word-spacing:.25rem]">{' '}<Time at={act.time} className="ml-0 [word-spacing:normal]" /></span>}</span>
            {act.kind === 'check' || act.kind === 'save' ? (
              <FigureOnLine figure={own} before={dice === 'd20' && !open && act.roll ? <RolledBoxes roll={act.roll} kind={act.kind} /> : undefined} />
            ) : own && !act.noTarget ? <FigureOnLine figure={own} /> : <Rolled act={act}>{dice === 'd20' && !open && act.roll && <RolledBoxes roll={act.roll} kind="attack" />}</Rolled>}
          </div>
          <div className="relative ml-5 pl-3">
            {act.rows.length > 0 && <span aria-hidden="true" className="absolute top-2 bottom-1 -left-2.5 w-px bg-ink/20" />}
            <div className="[&>*]:pt-(--row-l2)">
              {act.head?.against?.kind === 'dc' && <div className={SMALL}><AgainstDc act={act} /></div>}
              {open && act.roll && <div><DiceLine roll={act.roll} kind={act.kind === 'attack' ? 'attack' : 'check'} /></div>}
              {open && act.rolled?.roll && <div><DiceLine roll={act.rolled.roll} kind="damage" /></div>}
              {act.rows.map((row) => <CreatureLine key={row.key} act={act} row={row} open={open} saves={saves} word={row === first} />)}
              {act.noTarget && (
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-u8"><span className={SMALL}>No target</span><FigureOnLine figure={own} /><FigureWord figure={own} row={null} word={true} className="col-[-2/-1] justify-self-end pt-(--row-l2)" /></div>
              )}
            </div>
          </div>
        </>
      )}
    </Press>
  );
}
