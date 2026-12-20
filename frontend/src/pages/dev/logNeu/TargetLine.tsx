// Added for Mistwarden on 2026-12-20.
// ============================================
// One creature a deed met, in ONE row, and the head of the deed above it: the two parts form N2 of the log (FormN2.tsx) and the draft of the
// DM's cards (?rows=n2 of /dev/target-pick) share, so a cast reads the same from its first waiting save to its line in the log.
//   row   ring 32 | name | save total | outcome | what it took, in fixed columns; under the name a condition it brought, under the amount what
//         changed it (the log's own marks, DamageOnLine) and "Down". Below 640 px the outcome stands under the total (rules §6).
//   head  ring of who acts | name, deed, facts | the damage rolled, on the line of the rows' amounts.
// Two heights of text in a row: 16 px (name, amount) and 14 px (the rest). The dice come under the row they belong to, by a tap (Press).
// Ladder, ink to ink: 12 inside a text block, 24 row to row (12 above and below each ring), 32 at a group (FormN2, the card).
// ============================================

import type { CSSProperties, ReactNode } from 'react';
import { Heart } from 'lucide-react';
import { d20Parts, DamageOnLine } from '@/components/campaign/combat/EventLog';
import DamageTypeIcon from '@/components/ui/DamageTypeIcon';
import StateIcon from '@/components/ui/StateIcon';
import { CONSEQUENCE_MARKS } from '@/components/ui/ConsequenceMark';
import { ICON_ON_CAPS_14 } from '@/components/ui/AbilityWord';
import type { DiceRolledEvent } from '@/types';
import { cn } from '@/utils/cn';
import { notSetOn, type CombatEventHead, type CombatTargetRow, type RowDamage } from '@/utils/combatEventRows';
import type { CombatEventStage } from '@/utils/rules/effects/combatEvent';
import type { DamageType } from '@/utils/rules/effects/model';
import type { HitPart } from '@/utils/rules/effects/res';
import { CAP, DiceLine, Name, NAME_FIRST, partsOf } from './parts';
import Press from './Press';

/** The list's own measures: the ring (24 px in the named variant ?ring=24), a one-line row as high as it, the amount column (three digits widen it). */
export const lineVars = (digits: number, ring = 32): CSSProperties => ({
  '--row-ring': `${ring / 16}rem`, '--row-tb': `${ring / 16}rem`, '--row-l2': '.75rem', '--row-lead-gap': '.75rem', '--dmg-digits': `${Math.max(2, digits)}ch`, '--amount-col': digits > 2 ? '4.5rem' : '3.875rem',
} as CSSProperties);

const SMALL = cn('text-sm leading-5 whitespace-nowrap', CAP);

/** What it came to, 14 px in its ink; "Critical" over its word, each centred (rules §6). */
function Outcome({ row }: { row: CombatTargetRow }) {
  const good = row.outcome === 'hit' || row.outcome === 'success';
  const words = row.state === 'waiting' ? ['Waiting'] : row.state === 'gmCall' ? ['DM\u2019s call'] : row.heal ? ['Healed']
    : !row.outcome ? [] : row.critical ? ['Critical', row.outcome] : [row.outcome[0].toUpperCase() + row.outcome.slice(1)];
  if (words.length === 0) return null;
  const ink = row.state === 'waiting' || row.state === 'gmCall' ? 'text-ink-muted' : row.heal || good ? 'text-success-ink' : 'text-danger-ink';
  return <span data-outcome="" className={cn('flex flex-col items-center gap-u8 font-bold', ink)}>{words.map((w, i) => <span key={w} className={SMALL}>{i > 0 && <span className="sr-only"> </span>}{w}</span>)}</span>;
}

/** What changed the amount, half left out: the head says what a success changes. */
const marksOf = (damage: RowDamage) => damage.marks.filter((m) => m !== 'half');

/** What it took (or got), its marks under it and the state word after it. */
function Amount({ row, type, proposal }: { row: CombatTargetRow; type: DamageType | null; proposal?: boolean }) {
  const state = row.consequences.find((c) => c.kind === 'down' || c.kind === 'killed');
  return (
    <span className="flex flex-col items-center gap-y-u12">
      {row.heal?.amount != null && <Figure amount={row.heal.amount} symbol={<Heart aria-hidden="true" className="size-4" strokeWidth={2} />} className="text-success-ink" />}
      {row.damage && <DamageOnLine damage={{ ...row.damage, marks: marksOf(row.damage) }} type={type} bold={proposal} />}
      {state && <span className={cn(SMALL, 'font-bold text-danger-ink')}><StateIcon name="unconscious" size={14} className={cn('mr-1 inline-block', ICON_ON_CAPS_14)} />{state.kind === 'down' ? 'Down' : 'Killed'}</span>}
    </span>
  );
}

/** A figure that is no damage (a check's total, healing) in the amounts' own box, its symbol in their slot (DamageOnLine's measures). */
export function Figure({ amount, symbol, className }: { amount: number; symbol?: ReactNode; className?: string }) {
  return (
    <span data-figure="" className={cn('grid w-full grid-cols-[minmax(1.25rem,1fr)_auto_minmax(0,1fr)] items-center text-ink', className)}>
      <span className="mr-u4 flex justify-end">{symbol}</span>
      <span className={cn('min-w-(--dmg-digits) text-center text-base leading-5 font-bold lining-nums', CAP)}>{amount}</span>
    </span>
  );
}

/** The damage rolled, on the rows' amount column; a roll of several types as a sum per type, flush with the column's right edge. Null where it is the very number of the one row under it. */
export function rolledFigure({ parts, total }: { parts: readonly HitPart[]; total: number }, rows: readonly CombatTargetRow[]): ReactNode {
  if (parts.length < 2 && rows.length === 1 && rows[0].damage?.amount === total) return null;
  if (parts.length < 2) return <DamageOnLine damage={{ amount: total, applied: true, marks: [], rolled: total, changed: false }} type={parts[0]?.type ?? null} />;
  return (
    <span data-figure="" className="flex flex-wrap items-center justify-end gap-x-u12 gap-y-u12">
      {parts.map((p, i) => <span key={p.type ?? i} className="flex items-center gap-u4">{p.type && <DamageTypeIcon type={p.type} size={16} named />}<span className={cn('text-base leading-5 font-bold text-ink lining-nums', CAP)}>{p.amount}</span></span>)}
    </span>
  );
}

/** In a row's trailing slot: one column wide, so a head's figure stands over the rows' amounts. */
export const AmountColumn = ({ children }: { children: ReactNode }) => <span className="flex min-w-(--amount-col) justify-end [&>[data-consequence]]:w-(--amount-col)!">{children}</span>;

export interface TargetLineProps {
  row: CombatTargetRow;
  stage: CombatEventStage;
  /** The one type of the roll; null: several, or none. */
  type: DamageType | null;
  ring: ReactNode;
  /** The log's rolls, for the dice under the row; a card has none and shows the die's face and its bonus. */
  rolls: readonly DiceRolledEvent[];
  /** An attack: its number is the attacker's and stands on the deed's line, so the row has no total column. */
  attack: boolean;
  /** Nothing in the list took an amount (Hold Person, the saves still coming in): no empty column at the right. */
  amounts?: boolean;
  /** The amount bold before it is applied: a card's proposal. */
  proposal?: boolean;
  /** A card's last slot (Roll the save); null keeps it empty. */
  action?: ReactNode;
  always?: boolean;
}

export function TargetLine({ row, stage, type, ring, rolls, attack, amounts = true, proposal, action, always = false }: TargetLineProps) {
  const roll = attack || !row.roll ? undefined : rolls.find((r) => r.id === row.roll?.rollId);
  const dice = roll ? <DiceLine roll={roll} kind="save" /> : attack ? null : d20Parts(row.roll, rolls, 'save').dice;
  const conditions = row.consequences.flatMap((c) => (c.kind === 'condition' ? [(
    <span key={c.condition} className="whitespace-nowrap"><b className="font-bold text-warning-ink"><StateIcon name={c.condition} size={14} className={cn('mr-1 inline-block', ICON_ON_CAPS_14)} />{c.condition[0].toUpperCase() + c.condition.slice(1)}</b>{notSetOn(stage, c) && ' not set'}</span>
  )] : []));
  const changed = (row.damage?.amount != null ? marksOf(row.damage) : []).map((m) => CONSEQUENCE_MARKS[m].word);
  const line = (
    <div data-target={row.key} className="row row-lead row-flush">
      <span className="row-ring">{ring}</span>
      <div className="row-text">
        <div className="row-title text-base"><Name creature={row.creature} /></div>
        {conditions.length > 0 && <div className="row-line text-sm">{partsOf(conditions)}</div>}
      </div>
      <span className="row-trail">
        <span className={cn('grid items-center justify-items-center gap-x-(--line-gap,.5rem)', amounts ? 'grid-cols-[3.75rem_var(--amount-col)]' : 'grid-cols-[3.75rem]', !attack && (amounts ? 'sm:grid-cols-[1.25rem_3.75rem_var(--amount-col)]' : 'sm:grid-cols-[1.25rem_3.75rem]'))}>
          <span className={cn('flex flex-col items-center gap-y-u12', !attack && 'sm:contents')}>
            {row.roll && !attack && <span data-total="" className={cn(SMALL, 'text-ink-secondary lining-nums sm:col-start-1')}>{row.roll.total}</span>}
            <span className={cn('flex', !attack && 'sm:col-start-2')}><Outcome row={row} /></span>
          </span>
          {amounts && <span className={cn('flex w-full justify-center', attack ? 'col-start-2' : 'col-start-2 sm:col-start-3')}><Amount row={row} type={type} proposal={proposal} /></span>}
        </span>
        {action !== undefined && <span className="flex size-8 items-center justify-center">{action}</span>}
      </span>
    </div>
  );
  if (!dice) return <div className="py-3">{line}</div>;
  return (
    <Press label={row.creature.realName ?? row.creature.name} always={always} className="py-3">
      {(open) => <>{line}{open && <div className="flex flex-wrap items-center gap-x-u12 gap-y-u12 pt-3 pl-[calc(var(--row-ring)+var(--row-lead-gap))]" data-row-dice="">{dice}{changed.length > 0 && <span className={cn(SMALL, 'text-ink-muted whitespace-normal!')}>{changed.join(', ')}</span>}</div>}</>}
    </Press>
  );
}

/** "half on a success", once, in the head; where the event does not say, half, as the server reads it (services/combatEvents.ts). Null without damage or a save. */
export const onSuccessWord = (damage: 'half' | 'none' | undefined, head: CombatEventHead | null) => (head?.damage && head.against?.kind === 'dc' ? `${damage ?? 'half'} on a success` : null);

/** The facts are the head's last line, under the figure's: they may use the figure's column too. */
export const UNDER_FIGURE = 'mr-[calc(-1*(var(--amount-col)+.75rem))]';

/** The head of a turn or a card: the ring of who acts, their name at 18 px, what they did, its facts, and at the right what it rolled. */
export function DeedHead({ ring, title, deed, facts, figure }: { ring: ReactNode; title: ReactNode; deed?: ReactNode; facts?: ReactNode; figure?: ReactNode }) {
  return (
    <div data-deed-head="" className="row row-lead row-flush">
      <span className="row-ring">{ring}</span>
      <div className="row-text">
        <div className="row-title text-lg font-normal!">{title}</div>
        {deed && <div className={cn('row-line text-sm', NAME_FIRST)}>{deed}</div>}
        {facts && <div className={cn('row-line text-sm', figure ? UNDER_FIGURE : '')}>{facts}</div>}
      </div>
      {figure && <span className="row-trail"><AmountColumn>{figure}</AmountColumn></span>}
    </div>
  );
}
