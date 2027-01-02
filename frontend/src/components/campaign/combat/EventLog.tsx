// Added for Mistwarden on 2026-12-19.
// ============================================
// EventLog: what the GM's cards (CombatCards.tsx) list of a combat event, a row per target (EventTargets: name | kind and ability | die |
// condition, the damage column, the outcome under the total), and the event in a few words for a closed log (EventLine).
// Fed by utils/combatEventRows from the event AS SENT to this viewer: a value the server withheld is absent there and so here. Nothing is
// looked up, and nothing is hidden here either.
// The rules it keeps (ui-design-rules §6): 16 px of ink between all lines; amounts muted until applied; value columns centred on their own
// line, one box width per list.
// ============================================

import { type CSSProperties, Fragment, type ReactNode } from 'react';
import { Dices } from 'lucide-react';
import AbilityWord from '@/components/ui/AbilityWord';
import ConsequenceMark, { type MarkKind } from '@/components/ui/ConsequenceMark';
import DamageTypeIcon from '@/components/ui/DamageTypeIcon';
import DieBox from '@/components/ui/DieBox';
import { What, Who } from '@/components/ui/FeedLine';
import OnLine from '@/components/ui/OnLine';
import StateIcon from '@/components/ui/StateIcon';
import Tooltip from '@/components/ui/Tooltip';
import {
  KIND_INK, LOG_AIR, ModeMark, OutcomeWord, RESULT_COLUMN, SYMBOL_GAP, TotalOnLine, widestTotal,
} from '@/components/campaign/DiceResult';
import { cn } from '@/utils/cn';
import { combatColumns, combatEventRows, dartsText, eventWord, notSetOn, type CombatColumns, type CombatEventHead, type CombatTargetRow, type RowCreature, type RowDamage } from '@/utils/combatEventRows';
import type { Ability } from '@/utils/levelUp';
import { ABILITY_KEYS, FIFTH_EDITION_ABILITY_NAMES } from '@/utils/rules/fifthEdition';
import DamageShares, { summed, type DamageShare } from '@/components/campaign/log/DamageShares';
import { takenTypes } from '@/components/campaign/log/eventEntry';
import type { CombatEventSent } from '@/utils/rules/effects/combatEvent';
import type { AbilityKey, DamageType, EffectCondition } from '@/utils/rules/effects/model';

/** Words centred on their cap height (text-box; Safari 17 centres the line box). */
const CAP = '[text-box:trim-both_cap_alphabetic]';
/** A line of boxes or symbols: 16 px of visible air to the line above and below, the boxes counted (rules R2, Robin 18.12.). */
const NEXT_LINE = 'mt-(--row-l2)';
// 14 px beside the 16 px name (rules 3: the middle of the capitals is shared; the fonts differ by 0.7 px in the checker's two passes, not nudged).
const KIND_WORD = cn('text-sm leading-5 font-bold uppercase tracking-[.05em] whitespace-nowrap', CAP);

export const abilityOf = (key: AbilityKey) => FIFTH_EDITION_ABILITY_NAMES[ABILITY_KEYS.indexOf(key)].toLowerCase() as Ability;

// The slot of the amount's symbol (OnLine): the damage column holds one type only, so its symbol keeps SYMBOL_GAP's 4 px (about 7 px of ink to
// the digits, as the dice symbol's 6 px: Robin 18.12., 06b "the same gap on both sides"), which keeps the phone's narrow column at 3.875 rem.
const SLOT_AMOUNT = '1.25rem';
const CONDITION_WORD = cn('text-base leading-5 font-bold capitalize text-ink whitespace-nowrap', CAP);

/** On an applied event (the GM's copy): what the server did not put on (refused, concentration gone). */
const NOT_SET = <span data-not-set="" className={cn('text-base leading-5 whitespace-nowrap text-ink-muted', CAP)}>not set</span>;

/** A condition: its symbol and word inline. */
function Condition({ condition }: { condition: EffectCondition }) {
  return (
    <span className="inline-flex items-center gap-u8 whitespace-nowrap" data-consequence="condition">
      <StateIcon name={condition} size={16} trim className="text-warning-ink" /><span className={CONDITION_WORD}>{condition}</span>
    </span>
  );
}

// The marks line is the symbols' own height: the amount and its marks are centred as one group (Robin 19.12.).
const Marks = ({ marks }: { marks: readonly MarkKind[] }) => <span className="flex items-center gap-u4">{marks.map((m) => <ConsequenceMark key={m} kind={m} />)}</span>;

/**
 * A target's damage in the damage column (Robin 18.12., 05ck "centre on the text", brief 13b; 19.12., A14 decided "C"): the amount on the
 * column's own line (a box of --dmg-digits), its symbol in the slot left of the list's one amount box, the marks of what changed it (half, a
 * defense) centred under it. No struck sum: the rolled sum is the amount's tooltip (a tap on touch). A target the viewer is sent no amount for
 * gets nothing.
 */
function DamageOnLine({ damage, type, types, bold }: { damage: RowDamage; /** The types it took, two under the amount, more only as "total" (their row names them). */ types: readonly DamageShare[]; /** Null: a roll of several types, or of none read: no symbol. */ type: DamageType | null; /** The result card's amount is bold before Apply too (it is the proposal). */ bold?: boolean }) {
  if (damage.amount === null) return null;
  const figure = <span className={cn('min-w-(--dmg-digits) text-center text-base leading-5 lining-nums', bold ?? damage.applied ? 'font-bold text-ink' : 'text-ink-muted', CAP)} data-applied={bold ?? damage.applied ? '' : undefined}>{damage.amount}</span>;
  return (
    <span className="flex w-full flex-col items-center gap-2 whitespace-nowrap" data-consequence="damage">
      <OnLine slot={SLOT_AMOUNT} symbol={type && <span className={cn('flex', SYMBOL_GAP.typed.mr)}><DamageTypeIcon type={type} size={16} /></span>}>
        {damage.changed ? <Tooltip content={`${damage.rolled} rolled.`} side="bottom" tap>{figure}</Tooltip> : figure}
      </OnLine>
      {types.length > 1 && <DamageShares types={types} />}
      {damage.marks.length > 0 && <Marks marks={damage.marks} />}
    </span>
  );
}

/** The narrow rows' grid: ring | text | damage | result, 6 px between the columns after the text's own 6 px (the ring keeps its 12), so a 350 px list still holds the name and "SAVE [symbol] DEX" on one line. */
const COLUMN_GRID: CSSProperties = { gridTemplateColumns: 'var(--row-ring) minmax(0,1fr) auto auto', columnGap: '.375rem' };

const Ring = ({ children }: { children: ReactNode }) => (
  <span aria-hidden="true" className="row-ring relative">
    <span className="grid size-full place-items-center rounded-full bg-surface-light text-ink ring-2 ring-inset ring-ink-muted">{children}</span>
  </span>
);
/** The result column (--roll-result): as wide as its longest outcome word and its widest total. The list sets it for every row. */
const resultWidth = (columns: CombatColumns) => (columns.digits > 2 ? '6rem' : '4.75rem');
const EMPTY = <div aria-hidden="true" />;

/** A creature by the name the viewer is sent; the GM's own name of one kept from the table in its place, marked as the log marks it. */
const Name = ({ creature }: { creature: RowCreature }) => <><Who>{creature.realName ?? creature.name}</Who>{creature.realName && <>{' '}<span className="whitespace-nowrap font-normal text-ink-muted">(hidden)</span></>}</>;


/** An event in a few words and its number, for a log closed to one line (the sheet's bar). */
export function EventLine({ head }: { head: CombatEventHead }) {
  return head.spell ? <span className="text-ink-muted">casts <What>{head.spell.name}</What></span> : <What>{eventWord(head)}</What>;
}

/** The second line of a row as parts with the short hairlines between them (the library rows' own line 2). */
const Parts = ({ parts }: { parts: ReactNode[] }) => <span className="library-row-parts">{parts.map((part, i) => <span key={i}>{part}</span>)}</span>;




/** A roll not made yet, worded like OutcomeWord (16 px bold on its capitals) in the muted ink: no pill, no fill, no border (Robin 18.12., step 4). */
function WaitingWord() {
  return <span data-outcome="waiting" className={cn('text-base leading-5 font-bold whitespace-nowrap text-ink-muted', CAP)}>Waiting</span>;
}

/** The outcome, or why there is none: the target has not rolled, or the server left it to the DM. */
function Outcome({ row }: { row: CombatTargetRow }) {
  if (row.state === 'waiting') return <WaitingWord />;
  if (row.state === 'gmCall') return <span data-outcome="gmCall" className={cn('text-base leading-5 font-bold whitespace-nowrap text-ink-muted', CAP)}>DM&apos;s call</span>;
  if (row.darts && row.outcome === 'miss') return <span data-outcome="stopped" className={cn('text-base leading-5 font-bold whitespace-nowrap text-ink-muted', CAP)}>Stopped</span>;
  return <OutcomeWord outcome={row.outcome} critical={row.critical} />;
}

type D20 = { total: number; face: number | null; /** A card has no dice log to read: the event carries the roll's mode. */ mode?: 'advantage' | 'disadvantage' };

interface TargetProps { /** The amount bold before Apply (it is the proposal). */ proposal?: boolean; /** The damage types it took. */ types: readonly DamageShare[]; /** The last slot, a 44 px control; an empty one keeps its column. */ action?: ReactNode; row: CombatTargetRow; head: CombatEventHead }

/** One target: its save, or the attack's d20 against it. The card's own head says who does what. */
function TargetRow({ row, head, proposal, types, action }: TargetProps) {
  const attack = head.against?.kind === 'ac';
  // An attack's d20 is the event's; a save's is its target's.
  const d20: D20 | null = attack ? head.roll : row.roll;
  const kind = attack ? 'attack' : 'save';
  const mode = d20?.mode ?? null;
  const type = (head.damage?.parts.length === 1 && head.damage.parts[0].type) || null;
  const conditions = row.consequences.flatMap((c) => (c.kind === 'condition' ? [{ name: c.condition, notSet: notSetOn(head, c) }] : []));
  const amount = row.damage?.amount != null ? row.damage : null;
  // "SAVE [symbol] DEX": the kind word in its ink and the ability, inline on one baseline; left out where the card's head says it for every
  // row. No DC or Armor Class. An attack's mode arrow has no other place in a card: the kind word's line stays for it.
  const said = !mode && (head.against?.kind !== 'dc' || head.against.abilities.length === 1);
  return (
    <div data-log-entry="target" data-target={row.key} className="row row-lead relative group/entry" style={action === undefined ? COLUMN_GRID : { ...COLUMN_GRID, gridTemplateColumns: `${COLUMN_GRID.gridTemplateColumns} 2rem` }}>
      <Ring><Dices className="size-5 text-accent-ink" aria-hidden="true" /></Ring>
      <div className="row-text ml-1.5">
        <div className="row-title text-base"><span className={CAP}><Name creature={row.creature} /></span></div>
        {(row.heal?.withheld || row.heal?.failed) && <div className="row-line text-sm text-ink-muted">Not healed{row.heal.withheld && `: ${row.heal.withheld}`}.</div>}
        {row.darts && <div className="row-line text-sm text-ink-muted" data-darts="">{dartsText(row.darts)}</div>}
        {row.passedBy && <div className="row-line text-sm text-ink-muted" data-passed-by="">{row.passedBy}</div>}
        {row.takenBack && <div className="row-line text-sm text-ink-muted" data-taken-back="">Taken back</div>}
        {head.against && !said && (
          <div className="row-line text-base text-ink-secondary">
            <span className={cn(KIND_WORD, KIND_INK[kind]?.text)}>{kind}</span>
            {row.ability && <>{' '}<AbilityWord ability={abilityOf(row.ability)} /></>}
            {mode && <>{' '}<ModeMark mode={mode} /></>}
          </div>
        )}
        {/* Three types or more: the damage column holds their sum, so they stand here. */}
        {amount && summed(types) && (
          <div className="row-line text-sm text-ink-secondary" data-damage-types="">
            <Parts parts={types.map((t) => <span className="inline-flex items-center gap-1 whitespace-nowrap">{t.amount}<DamageTypeIcon type={t.type} size={14} named /></span>)} />
          </div>
        )}
        {/* The die and what is added to it, "[9] + 3"; a face that is the total adds nothing. */}
        {d20 && d20.face !== null && (
          <div className={NEXT_LINE}>
            <div className="flex flex-wrap items-center gap-x-u12 gap-y-(--row-l2)">
              <DieBox className="border border-ink/20 shrink-0">{d20.face}</DieBox>
              {d20.total !== d20.face && <span data-bonus="" className={cn('text-base leading-(--row-l2-lh) text-ink-muted lining-nums', CAP)}>{d20.total > d20.face ? '+' : '-'} {Math.abs(d20.total - d20.face)}</span>}
            </div>
          </div>
        )}
        {/* A condition on a line of its own, so every row breaks the same way (Robin 18.12., 06e); the damage has its column. */}
        {conditions.length > 0 && <div className={cn(NEXT_LINE, 'flex flex-wrap items-center gap-x-u12 gap-y-(--row-l2)')}>{conditions.map((c) => <Fragment key={c.name}><Condition condition={c.name} />{c.notSet && NOT_SET}</Fragment>)}</div>}
      </div>
      {/* The damage column: one fixed width per list (--dmg-col), its whole content centred on the row (Robin 18.12., 06b). */}
      {amount ? <div className="flex w-(--dmg-col) flex-col items-center justify-center self-stretch" data-damage-column=""><DamageOnLine damage={amount} type={type} types={types} bold={proposal} /></div> : EMPTY}
      {/* The total over the outcome word, both on the result column's own line (the damage column leaves no room beside it). */}
      <span className="row-trail"><span className={RESULT_COLUMN}>{d20 && <TotalOnLine centre bare>{d20.total}</TotalOnLine>}<Outcome row={row} /></span></span>
      {/* The 44 px hit area overhangs the column on both sides. */}
      {action !== undefined && <span className="-mx-1.5 flex justify-center">{action}</span>}
    </div>
  );
}

/** The rows' column widths. */
const columnWidths = (columns: CombatColumns): Record<string, string> => ({
  '--dmg-digits': `${columns.amountDigits}ch`, '--dmg-col': columns.maxMarks > 3 ? '4.75rem' : columns.amountDigits > 2 ? '4.5rem' : '3.875rem', '--roll-result': resultWidth(columns),
});

/**
 * An event's targets without its head: the rows of the GM's cards (CombatCards.tsx), whose own head says who does what. `actionOf`: a last
 * slot per row (Roll the save); a row with none keeps it empty. A card has no dice log to read, so a row shows its die, not its formula.
 */
export function EventTargets({ event, actionOf, className }: { event: CombatEventSent; actionOf?: (row: CombatTargetRow) => ReactNode; className?: string }) {
  const { head, rows } = combatEventRows(event, { viewerIsGm: true });
  const columns = combatColumns([event]);
  const types = rows.map((row, i) => (row.damage?.amount != null ? takenTypes(event, event.targets[i], row) : []));
  // Two figures with their symbols side by side need the damage column's wider form.
  const two = types.some((t) => t.length === 2);
  return (
    <div className={cn('row-list @container', LOG_AIR, className)} style={{ ...columnWidths(columns), ...(two && { '--dmg-col': '4.75rem' }), ...widestTotal(columns.totals) } as CSSProperties}>
      {rows.map((row, i) => (
        <TargetRow key={row.key} row={row} types={types[i]} head={head} proposal={head.stage === 'resolved' || undefined} action={actionOf && (actionOf(row) ?? null)} />
      ))}
    </div>
  );
}
