// Added for Mistwarden on 2026-12-20.
// ============================================
// One creature a deed met, in ONE row, and the head of the deed above it: the parts the forms L and F of the log (FormN2.tsx) and the draft
// of the DM's cards (?rows=l | f of /dev/target-pick) share, so a cast reads the same from its first waiting save to its line in the log.
//   row   ring 32 | name | what it took | save total | outcome; under the name what came over it (Paralyzed, Down).
//   head  ring of who acts | name, deed, facts; the damage rolled stands on the facts' line.
// Every number of rows AND heads goes through one set of columns (Columns), counted from the right edge, so each stands on one line down the
// whole list. A cell with nothing in it at the columns' left end is not drawn: the name takes its room. Below 640 px the outcome stands
// under the total (rules §6). Every row is as high as its ring: symbols and second lines never push it.
// ============================================

import { createContext, useContext, type CSSProperties, type ReactNode } from 'react';
import { Heart } from 'lucide-react';
import { abilityOf, d20Parts } from '@/components/campaign/combat/EventLog';
import AbilityWord, { ICON_ON_CAPS_14 } from '@/components/ui/AbilityWord';
import ConsequenceMark, { CONSEQUENCE_MARKS, type MarkKind } from '@/components/ui/ConsequenceMark';
import DamageTypeIcon from '@/components/ui/DamageTypeIcon';
import DcPart from '@/components/ui/DcPart';
import StateIcon from '@/components/ui/StateIcon';
import Tooltip from '@/components/ui/Tooltip';
import type { DiceRolledEvent } from '@/types';
import { cn } from '@/utils/cn';
import { notSetOn, type CombatEventHead, type CombatTargetRow } from '@/utils/combatEventRows';
import type { CombatEventStage } from '@/utils/rules/effects/combatEvent';
import type { HitPart } from '@/utils/rules/effects/res';
import { CAP, DiceLine, Name, NAME_FIRST, outcomeOf, partsOf } from './parts';
import Press from './Press';

/** The owner's two open choices, on the dev pages alone: ?damage=left|right of the outcome, ?marks=beside|under the amount. */
export interface Look { damage: 'left' | 'right'; marks: 'beside' | 'under' }
export const LookContext = createContext<Look>({ damage: 'left', marks: 'beside' });

const wordOf = (row: CombatTargetRow) => outcomeOf({ kind: row.heal ? 'heal' : 'cast' }, row);

/** The list's own measures: the ring, the digits of its widest amount, its longest outcome word (laid unseen in every outcome cell; never narrower than "Critical hit", so the columns stay where they are when the first one falls), a second file of marks where a creature has more than two. */
export const lineVars = (rows: readonly CombatTargetRow[], digits: number, ring = 32): CSSProperties => ({
  '--row-ring': `${ring / 16}rem`, '--row-tb': `${ring / 16}rem`, '--row-l2': '.75rem', '--row-lead-gap': '.5rem', '--dmg-digits': `${Math.max(2, digits)}ch`,
  '--outcomes': `"${[...new Set(['Critical hit', ...rows.flatMap((r) => wordOf(r)?.word ?? [])])].join('\\A ')}"`, '--mark-slot': rows.some((r) => (r.damage?.marks.length ?? 0) > 2) ? '2.375rem' : '1.25rem',
} as CSSProperties);

const SMALL = cn('text-sm leading-5 whitespace-nowrap', CAP);

/** A number of the damage column: its symbols in the slot left of it (a second type's hangs further left), what changed it beside or under it. Damage, healing and the sum rolled all look like this. */
export interface Amount { amount: number; parts?: readonly HitPart[]; heal?: boolean; marks?: readonly MarkKind[]; tip?: string }
export function AmountFigure({ amount, parts = [], heal = false, marks = [], tip }: Amount) {
  const under = useContext(LookContext).marks === 'under';
  const types = parts.flatMap((p) => (p.type ? [p.type] : []));
  const figure = <span className={cn('min-w-(--dmg-digits) text-center text-base leading-5 font-bold lining-nums', heal ? 'text-success-ink' : 'text-ink', CAP)}>{amount}</span>;
  const symbols = marks.map((m) => <ConsequenceMark key={m} kind={m} />);
  return (
    <span data-amount="" className="flex flex-col items-center gap-2 whitespace-nowrap" style={{ marginLeft: `${Math.max(0, types.length - 1) * 1.125}rem` }}>
      <span className="grid grid-cols-[1.25rem_auto_var(--mark-slot)] items-center">
        <span className="mr-u4 flex justify-end gap-0.5">
          {heal && <Heart aria-hidden="true" className="size-4 text-success-ink" strokeWidth={2} />}
          {types.map((t) => <DamageTypeIcon key={t} type={t} size={16} named />)}
        </span>
        {tip ? <Tooltip content={tip} side="bottom" tap>{figure}</Tooltip> : figure}
        {!under && <span className="ml-u4 flex h-9 flex-col flex-wrap content-start items-start justify-center gap-0.5 -my-2">{symbols}</span>}
      </span>
      {under && marks.length > 0 && <span className="flex items-center gap-u4">{symbols}</span>}
    </span>
  );
}

const sums = (parts: readonly HitPart[]) => parts.map((p) => `${p.amount}${p.type ? ` ${p.type}` : ''}`).join(', ');
/** What a creature took or got, as the column draws it; null where the viewer is not sent it. */
function amountOf(row: CombatTargetRow, parts: readonly HitPart[]): Amount | null {
  if (row.heal?.amount != null) return { amount: row.heal.amount, heal: true };
  if (row.damage?.amount == null) return null;
  return { amount: row.damage.amount, parts, marks: row.damage.marks, tip: parts.length > 1 ? `${sums(parts)} rolled.` : row.damage.changed ? `${row.damage.rolled} rolled.` : undefined };
}
/** The sum rolled, for the head; null where it is the very number of the one row under it. */
export const rolledAmount = ({ parts, total }: { parts: readonly HitPart[]; total: number }, rows: readonly CombatTargetRow[]): Amount | null => (
  rows.length === 1 && rows[0].damage?.amount === total ? null : { amount: total, parts, tip: parts.length > 1 ? `${sums(parts)} rolled.` : undefined }
);

/** The outcome's cell, as wide as the list's longest word. `children`: the word, or a check's number on the same line. */
const OutcomeCell = ({ children }: { children?: ReactNode }) => (
  <span className={cn('grid justify-items-center', 'after:invisible after:block after:h-0 after:overflow-hidden after:text-sm after:font-bold after:whitespace-pre after:content-(--outcomes)')}>{children}</span>
);
/** The numbers of one line, from the right edge: outcome, save total, amount (or, ?damage=right, amount, outcome, save total); then a card's button. */
export function Columns({ amount, total, outcome, action }: { amount?: Amount | null; total?: number; outcome?: ReactNode; /** null keeps the slot empty. */ action?: ReactNode }) {
  const right = useContext(LookContext).damage === 'right';
  const figure = amount && <AmountFigure {...amount} />;
  return (
    <span data-columns="" className="flex shrink-0 items-center">
      {!right && figure}
      <span className={cn('flex flex-col items-center gap-y-u12 sm:contents', !right && 'ml-3')}>
        {total !== undefined ? <span data-total="" className={cn(SMALL, 'text-center text-ink-secondary lining-nums sm:w-4.5', !right && 'sm:ml-3')}>{total}</span> : !right && figure && <span className="w-4.5 ml-3 max-sm:hidden" />}
        <span className="flex sm:ml-1"><OutcomeCell>{outcome}</OutcomeCell></span>
      </span>
      {/* As wide as one amount whether it holds one or not, so the outcomes stand on one line; a second type's symbol hangs out to the left. */}
      {right && <span className="ml-4 flex w-[calc(1.25rem+var(--dmg-digits)+var(--mark-slot))] justify-end text-base font-bold [&>*]:shrink-0">{figure}</span>}
      {action !== undefined && <span className="ml-3 flex size-8 items-center justify-center">{action}</span>}
    </span>
  );
}
/** A check's total, where an attack's outcome stands. */
export const ResultNumber = ({ children }: { children: number }) => <Columns outcome={<span data-result="" className={cn('text-base leading-5 font-bold text-ink lining-nums', CAP)}>{children}</span>} />;

export interface TargetLineProps {
  row: CombatTargetRow;
  stage: CombatEventStage;
  /** The damage rolled, by type. */
  parts: readonly HitPart[];
  ring: ReactNode;
  /** The log's rolls, for the dice under the row; a card has none and shows the die's face and its bonus. */
  rolls: readonly DiceRolledEvent[];
  /** An attack: its number is the attacker's and stands on the deed's line. */
  attack: boolean;
  /** A card's last slot (Roll the save); null keeps it empty. */
  action?: ReactNode;
  always?: boolean;
}

function TargetLine({ row, stage, parts, ring, rolls, attack, action, always = false }: TargetLineProps) {
  const roll = attack || !row.roll ? undefined : rolls.find((r) => r.id === row.roll?.rollId);
  const dice = roll ? <DiceLine roll={roll} kind="save" /> : attack ? null : d20Parts(row.roll, rolls, 'save').dice;
  const states = row.consequences.flatMap((c) => {
    if (c.kind !== 'condition' && c.kind !== 'down' && c.kind !== 'killed') return [];
    const [icon, word, ink] = c.kind === 'condition' ? [c.condition, c.condition[0].toUpperCase() + c.condition.slice(1), 'text-warning-ink'] as const : ['unconscious', c.kind === 'down' ? 'Down' : 'Killed', 'text-danger-ink'] as const;
    return [<span key={word} className="whitespace-nowrap"><b className={cn('font-bold', ink)}><StateIcon name={icon} size={14} className={cn('mr-1 inline-block', ICON_ON_CAPS_14)} />{word}</b>{notSetOn(stage, c) && ' not set'}</span>];
  });
  const changed = (row.damage?.amount != null ? row.damage.marks : []).map((m) => CONSEQUENCE_MARKS[m].word);
  const outcome = wordOf(row);
  const line = (
    <div data-target={row.key} className="row row-lead row-flush">
      <span className="row-ring">{ring}</span>
      {/* Two lines of text are 1.6 px higher than the ring; the row keeps the ring's height. */}
      <div className="row-text -my-1">
        <div className="row-title text-base"><Name creature={row.creature} /></div>
        {states.length > 0 && <div className="row-line text-sm">{partsOf(states)}</div>}
      </div>
      <span className="row-trail -my-2"><Columns amount={amountOf(row, parts)} total={attack ? undefined : row.roll?.total} outcome={outcome && <span data-outcome="" className={cn(SMALL, 'font-bold', outcome.ink)}>{outcome.word}</span>} action={action} /></span>
    </div>
  );
  if (!dice) return <div className="py-(--target-air)">{line}</div>;
  return (
    <Press label={row.creature.realName ?? row.creature.name} always={always} className="py-(--target-air)">
      {(open) => <>{line}{open && <div className="flex flex-wrap items-center gap-x-u12 gap-y-u12 pt-3 pl-[calc(var(--row-ring)+var(--row-lead-gap))]" data-row-dice="">{dice}{changed.length > 0 && <span className={cn(SMALL, 'text-ink-muted whitespace-normal!')}>{changed.join(', ')}</span>}</div>}</>}
    </Press>
  );
}

/** A deed's creatures. `ruled`: a hairline between two of them, from the names to the right edge, 12 px of ink to the rings above and below; else 16 px from ring to ring on their common surface. */
export function Targets({ rows, ruled, ringOf, actionOf, ...rest }: { rows: readonly CombatTargetRow[]; ruled: boolean; ringOf: (row: CombatTargetRow) => ReactNode; actionOf?: (row: CombatTargetRow) => ReactNode } & Omit<TargetLineProps, 'row' | 'ring' | 'action'>) {
  return (
    <div data-targets="" className={ruled ? '[--target-air:.75rem]' : '[--target-air:.5rem]'}>
      {rows.map((row, i) => (
        <div key={row.key}>
          {ruled && i > 0 && <div data-target-line="" className="ml-[calc(var(--row-ring)+var(--row-lead-gap))] border-t border-ink/12" />}
          <TargetLine row={row} ring={ringOf(row)} action={actionOf && (actionOf(row) || null)} {...rest} />
        </div>
      ))}
    </div>
  );
}

/** What the saves are against: "DC 15 DEX"; "DEX save" where the viewer is not sent the DC; every ability where the creature may choose. */
export function againstDc({ against }: CombatEventHead): ReactNode {
  if (against?.kind !== 'dc') return null;
  const one = against.abilities.length === 1;
  if (against.dc !== null && one) return <DcPart dc={against.dc} ability={abilityOf(against.ability)} />;
  return <>{against.dc !== null && <DcPart dc={against.dc} />}{against.abilities.map((a) => <AbilityWord key={a} ability={abilityOf(a)} className="ml-2 first:ml-0" />)} save</>;
}

/** What was done, over what it is against; the sum rolled stands on that second line, on the rows' amount line. `waiting`: a card whose rows have no amounts yet, so the sum stands beside the facts, over no column. */
export function DeedLines({ deed, facts, rolled, waiting = false }: { deed?: ReactNode; facts?: ReactNode; rolled?: Amount | null; waiting?: boolean }) {
  const line = <span className={cn(!waiting && 'flex-auto', CAP)}>{facts || 'Damage rolled'}</span>;
  return (
    <>
      {deed && <div className={cn('row-line text-sm', NAME_FIRST)}>{deed}</div>}
      {(facts || rolled) && (
        <div data-facts="" className={cn('row-line flex flex-wrap items-center gap-y-u12 text-sm', waiting ? 'gap-x-u8' : 'gap-x-u12')}>
          {line}
          {rolled && (waiting ? (
            <span className="-my-1 flex h-[calc(1cap+.5rem)] items-center gap-u4">
              <span aria-hidden="true" className="mr-u4 h-3.5 w-px bg-ink/18" />
              {rolled.parts?.map((p, i) => p.type && <DamageTypeIcon key={i} type={p.type} size={16} named />)}
              <span className={cn('text-base leading-5 font-bold text-ink lining-nums', CAP)}>{rolled.amount}</span>
            </span>
          ) : <span className="-my-1 ml-auto flex h-[calc(1cap+.5rem)] items-center"><Columns amount={rolled} /></span>)}
        </div>
      )}
    </>
  );
}

/** The head of a turn or a card: the ring of who acts, their name at 18 px, what they did (DeedLines), and at the right a check's number. */
export function DeedHead({ ring, title, children, trail }: { ring: ReactNode; title: ReactNode; children?: ReactNode; trail?: ReactNode }) {
  return (
    <div data-deed-head="" className="row row-lead row-flush">
      <span className="row-ring">{ring}</span>
      {/* Without a trailing slot the text runs to the right edge, over the grid's empty last column: the facts' number stands on the rows' line. */}
      <div className={cn('row-text', !trail && 'col-[2/-1]')}><div className="row-title text-lg font-normal!">{title}</div>{children}</div>
      {trail && <span className="row-trail">{trail}</span>}
    </div>
  );
}
