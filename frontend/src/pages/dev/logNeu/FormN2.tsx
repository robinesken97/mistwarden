// Added for Mistwarden on 2026-12-20.
// ============================================
// Form N2 in two dresses, L and F: N's turn block with one row per creature. The ring of who acts, "Brann's turn", under it the deed, then
// each creature it met in a row of its own (TargetLine). What the attacker rolled stands on the attacker's line ("22 vs AC 15").
// Three steps, the same in both: a turn ends 24 px before a hairline across the list and the next starts 24 after it; inside it
//   L (lines)     deeds part at a hairline from the deeds' text column, 16 above and below; creatures at one from their names, 12 and 12
//   F (surfaces)  the turn's name stands alone and each deed lies with its creatures on one surface, 8 px apart, no line inside
// and the deed stands 16 px over its first creature, so the two read as one.
// ============================================

import type { ReactNode } from 'react';
import { ICON_ON_CAPS_16 } from '@/components/ui/DcPart';
import DamageTypeIcon from '@/components/ui/DamageTypeIcon';
import { cn } from '@/utils/cn';
import { rollMode } from '@/utils/rollKinds';
import type { Act, Run } from './model';
import { CAP, DeedIcon, DeedName, DiceLine, Name, partsOf, RollVs, Time, TurnName } from './parts';
import { againstDc, DeedHead, DeedLines, ResultNumber, rolledAmount, Targets } from './TargetLine';
import { actorBlocks, Token } from './FormN';
import Press from './Press';
import type { DiceMode } from './forms';

/** "[flame] Fireball | 3rd level", "[sword] Longsword | 22 vs AC 15 [up]", "[bow] Longbow | 20 to hit". */
function deedOf(act: Act): ReactNode {
  const attack = act.kind === 'attack' && act.total !== null;
  return partsOf([
    <span key="what" className="text-ink"><DeedIcon act={act} die={16} className={cn('mr-1.5 inline-block size-4', ICON_ON_CAPS_16)} /><DeedName act={act} mode={!attack} /></span>,
    act.head?.spell?.level,
    attack && <RollVs key="roll" total={act.total as number} against={{ label: 'AC', value: act.rows.length === 1 ? act.rows[0].ac : null }} word="to hit" mode={rollMode(act.roll?.breakdown)} />,
  ]);
}

/** The text column under a ring. */
const INDENT = 'pl-[calc(var(--row-ring)+var(--row-lead-gap))]';

/** The actor's dice, under the deed they belong to; the sums of a roll of several types. */
const DeedDice = ({ act }: { act: Act }) => (
  <div className="flex flex-col gap-y-u12 pt-3">
    {act.roll && <DiceLine roll={act.roll} kind={act.kind === 'attack' ? 'attack' : 'check'} />}
    {act.rolled?.roll && <DiceLine roll={act.rolled.roll} kind={act.kind === 'heal' ? 'heal' : 'damage'} />}
    {act.rolled && act.rolled.parts.length > 1 && (
      <span data-sums="" className="flex flex-wrap items-center gap-x-u12 gap-y-u12 text-sm leading-5 text-ink-muted lining-nums">
        {act.rolled.parts.map((p, i) => <span key={p.type ?? i} className="flex items-center gap-u4">{p.type && <DamageTypeIcon type={p.type} size={14} />}<span className={CAP}>{p.amount} {p.type}</span></span>)}
      </span>
    )}
  </div>
);

function Deed({ act, title, dice, surface }: { act: Act; /** L: the turn's first deed stands in the head beside the ring. */ title: ReactNode | null; dice: DiceMode; surface: boolean }) {
  const always = dice === 'open';
  const { item } = act;
  const lines = <DeedLines deed={deedOf(act)} facts={act.noTarget ? 'No target' : act.head && againstDc(act.head)} rolled={act.rolled && act.kind !== 'heal' ? rolledAmount(act.rolled, act.rows) : null} />;
  const result = !act.head && !act.noTarget && act.total !== null ? <ResultNumber>{act.total}</ResultNumber> : null;
  const head = title ? <DeedHead ring={<Token creature={act.who} />} title={title} trail={result}>{lines}</DeedHead> : (
    <div data-deed-head="" className={cn('row row-flush gap-x-u12!', !surface && INDENT)}>
      <div className={cn('row-text text-sm [&>.row-line:first-child]:mt-0!', !result && 'col-[1/-1]')}>{lines}</div>
      {result && <span className="row-trail">{result}</span>}
    </div>
  );
  return (
    <div data-act={act.key} className={cn(surface && 'rounded-xl bg-surface px-4 pt-1 max-[819px]:bg-canvas', surface && (act.rows.length > 0 ? 'pb-2' : 'pb-1'))}>
      {!surface && !title && <div data-short-line="" className="my-1 ml-[calc(var(--row-ring)+var(--row-lead-gap))] border-t border-ink/12" />}
      {act.roll || act.rolled?.roll ? <Press label={`${act.who.realName ?? act.who.name}, ${act.what}`} always={always} className="py-3">{(open) => <>{head}{open && <div className={surface ? undefined : INDENT}><DeedDice act={act} /></div>}</>}</Press> : <div className="py-3">{head}</div>}
      {act.rows.length > 0 && item.kind === 'event' && (
        <div className={surface ? '-mt-1' : cn('-mt-2', INDENT)}>
          <Targets rows={act.rows} ruled={!surface} stage={item.event.stage} parts={act.rolled?.parts ?? []} ringOf={(row) => <Token creature={row.creature} />} rolls={item.rolls} attack={act.kind !== 'cast'} always={always} />
        </div>
      )}
    </div>
  );
}

export function BlocksN2({ run, dice, now, first: topOfRound, surface }: { run: Run; dice: DiceMode; now: boolean; first: boolean; /** Form F. */ surface: boolean }) {
  return actorBlocks(run).map((acts, i) => {
    const turn = acts[0].own ? run.turn : null;
    const title = <>{turn ? <TurnName turn={turn} /> : <Name creature={acts[0].who} />}<Time at={acts[0].time} now={now} /></>;
    const top = topOfRound && i === 0;
    return (
      <div key={acts[0].key} data-entry={acts.map((a) => a.key).join(' ')} data-row="" className={cn(!top && 'border-t border-ink/12', surface ? cn('pb-6', top ? 'pt-4' : 'pt-6') : cn('pb-3', top ? 'pt-1' : 'pt-3'))}>
        {surface && <div className="mb-3"><DeedHead ring={<Token creature={acts[0].who} />} title={title} /></div>}
        <div className={cn(surface && 'flex flex-col gap-u8')}>{acts.map((act, j) => <Deed key={act.key} act={act} dice={dice} surface={surface} title={!surface && j === 0 ? title : null} />)}</div>
      </div>
    );
  });
}
