// Added for Mistwarden on 2026-12-20.
// ============================================
// Form N2: N's turn block with one row per creature. The ring of who acts, "Brann's turn", under it the deed; then each creature it met in a
// row of its own (TargetLine), then the next deed. What the attacker rolled stands on the attacker's line ("22 vs AC 15"), never in the
// target's row. Groups by space: 12 px inside a text block, 24 from row to row, 32 from a deed to its creatures and, with a short hairline in
// the middle, to the next deed; a turn ends 24 px before a hairline across the list and the next starts 24 after it.
// ============================================

import type { ReactNode } from 'react';
import { ICON_ON_CAPS_16 } from '@/components/ui/DcPart';
import { cn } from '@/utils/cn';
import { rollMode } from '@/utils/rollKinds';
import type { Act, Run } from './model';
import { AgainstDc, DeedIcon, DeedName, DiceLine, NAME_FIRST, Name, partsOf, RollVs, Time, TurnName } from './parts';
import { AmountColumn, DeedHead, Figure, onSuccessWord, rolledFigure, TargetLine, UNDER_FIGURE } from './TargetLine';
import { actorBlocks, Token } from './FormN';
import Press from './Press';
import type { DiceMode } from './forms';

/** "[flame] Fireball | 3rd level", "[sword] Longsword | 22 vs AC 15 [up]", "[bow] Longbow | 20 to hit | No target". */
function deedOf(act: Act): ReactNode {
  const attack = act.kind === 'attack' && act.total !== null;
  return partsOf([
    <span key="what" className="text-ink"><DeedIcon act={act} die={16} className={cn('mr-1.5 inline-block size-4', ICON_ON_CAPS_16)} /><DeedName act={act} mode={!attack} /></span>,
    act.head?.spell?.level,
    attack && <RollVs key="roll" total={act.total as number} against={{ label: 'AC', value: act.rows.length === 1 ? act.rows[0].ac : null }} word="to hit" mode={rollMode(act.roll?.breakdown)} />,
    act.noTarget && 'No target',
  ]);
}

/** "DC 15 DEX save | half on a success": once, never in a row. */
const factsOf = (act: Act): ReactNode => {
  const event = act.item.kind === 'event' ? act.item.event : null;
  return act.kind === 'cast' ? partsOf([act.head?.against?.kind === 'dc' && <AgainstDc key="dc" act={act} />, onSuccessWord(event?.onSuccess?.damage, act.head)]) : null;
};

/** At the deed's right: a check's total, or the damage rolled. */
function figureOf(act: Act): ReactNode {
  if (act.rolled && act.kind !== 'heal') return rolledFigure(act.rolled, act.rows);
  return act.head || act.noTarget || act.total === null ? null : <Figure amount={act.total} />;
}

const hasDice = (act: Act) => !!(act.roll || act.rolled?.roll);
/** The actor's dice, under the deed they belong to. */
const DeedDice = ({ act }: { act: Act }) => (
  <div className="flex flex-col gap-y-u12 pt-3 pl-[calc(var(--row-ring)+var(--row-lead-gap))]">
    {act.roll && <DiceLine roll={act.roll} kind={act.kind === 'attack' ? 'attack' : 'check'} />}
    {act.rolled?.roll && <DiceLine roll={act.rolled.roll} kind={act.kind === 'heal' ? 'heal' : 'damage'} />}
  </div>
);

function Deed({ act, head, dice }: { act: Act; /** The turn's first deed stands in the head beside the ring. */ head: ReactNode | null; dice: DiceMode }) {
  const always = dice === 'open';
  const event = act.item.kind === 'event' ? act.item.event : null;
  const type = act.rolled?.parts.length === 1 ? act.rolled.parts[0].type ?? null : null;
  const facts = factsOf(act);
  const figure = figureOf(act);
  const line = head ? <DeedHead ring={<Token creature={act.who} />} title={head} deed={deedOf(act)} facts={facts} figure={figure} /> : (
    <div data-deed-head="" className="row row-flush pl-[calc(var(--row-ring)+var(--row-lead-gap))] gap-x-u12!">
      <div className="row-text text-sm"><div className={cn('row-line mt-0!', NAME_FIRST)}>{deedOf(act)}</div>{facts && <div className={cn('row-line', figure ? UNDER_FIGURE : '')}>{facts}</div>}</div>
      {figure && <span className="row-trail"><AmountColumn>{figure}</AmountColumn></span>}
    </div>
  );
  const name = `${act.who.realName ?? act.who.name}, ${act.what}`;
  return (
    <div data-act={act.key} className={cn(!head && 'relative mt-1 pt-[calc(.25rem+1px)] before:absolute before:top-0 before:right-0 before:left-[calc(var(--row-ring)+var(--row-lead-gap))] before:h-px before:bg-ink/12')}>
      {hasDice(act) ? <Press label={name} always={always} className="py-3">{(open) => <>{line}{open && <DeedDice act={act} />}</>}</Press> : <div className="py-3">{line}</div>}
      {act.rows.length > 0 && event && (
        <div className="pl-[calc(var(--row-ring)+var(--row-lead-gap))]" data-targets=""><div className="mt-2 [--row-lead-gap:.5rem]">
          {act.rows.map((row) => <TargetLine key={row.key} row={row} stage={event.stage} type={type} ring={<Token creature={row.creature} />} rolls={act.item.kind === 'event' ? act.item.rolls : []} attack={act.kind !== 'cast'} always={always} />)}
        </div></div>
      )}
    </div>
  );
}

export function BlocksN2({ run, dice, now, first: topOfRound }: { run: Run; dice: DiceMode; now: boolean; first: boolean }) {
  return actorBlocks(run).map((acts, i) => {
    const turn = acts[0].own ? run.turn : null;
    return (
      <div key={acts[0].key} data-entry={acts.map((a) => a.key).join(' ')} data-row="" className={cn('pb-3', topOfRound && i === 0 ? 'pt-1' : 'border-t border-ink/12 pt-3')}>
        {acts.map((act, j) => <Deed key={act.key} act={act} dice={dice} head={j === 0 ? <>{turn ? <TurnName turn={turn} /> : <Name creature={act.who} />}<Time at={act.time} now={now} /></> : null} />)}
      </div>
    );
  });
}
