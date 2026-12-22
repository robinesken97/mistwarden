// Added for Mistwarden on 2026-12-22.
// ============================================
// What an opened log row shows (rules §6, sketch nacht/skizzen/log-a6): an attack as a small ledger of two lines, "To hit" and
// "Damage", any other roll as its equation with the dice in full width, and the sentences that say why something happened.
// The rolled dice are the equation: their symbol stands directly behind them, the total in the result column.
// ============================================

import { Fragment, type ReactNode } from 'react';
import { Crosshair, Swords } from 'lucide-react';
import AbilityWord from '@/components/ui/AbilityWord';
import DamageTypeIcon, { damageTypeName } from '@/components/ui/DamageTypeIcon';
import DiceTerm from '@/components/ui/DiceTerm';
import ElementIcon from '@/components/ui/ElementIcon';
import RolledDie from '@/components/ui/RolledDie';
import StateIcon from '@/components/ui/StateIcon';
import { cn } from '@/utils/cn';
import { knownStateIcon } from '@/utils/tokenStates';
import type { LogDetails as LogDetailsData, LogDie, LogNote, LogRollLine } from './model';
import { CAP, Hidden, ModeArrow, QUIET_ABILITY, fullAbility } from './parts';

const signed = (n: number) => `${n < 0 ? '-' : '+'} ${Math.abs(n)}`;
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** A condition's symbol and name inside a sentence; a word the app has no symbol for stands alone. */
function Condition({ name }: { name: string }) {
  const icon = knownStateIcon(name);
  return (
    <span className="whitespace-nowrap">
      {icon && <StateIcon name={icon} size={16} trim className="mr-[0.3125rem] inline-block [vertical-align:calc(.35em-0.5rem)]" />}
      {name.toLowerCase()}
    </span>
  );
}

/** An ability inside a sentence, in the sentence's own weight as the approved log has it. */
function Ability({ ability }: { ability: ReturnType<typeof fullAbility> }) {
  return <span className={QUIET_ABILITY}><AbilityWord ability={ability} inherit /></span>;
}

function noteText(note: LogNote): ReactNode {
  switch (note.kind) {
    case 'onSuccess':
      return (
        <>
          {note.abilities.map((a, i) => <Fragment key={a}>{i > 0 && ' or '}<Ability ability={fullAbility(a)} /></Fragment>)} save,{' '}
          {note.damage === 'half'
            ? <span className="whitespace-nowrap"><ElementIcon name="half" size={16} className="mr-[0.3125rem] inline-block [vertical-align:calc(.35em-0.5rem)]" />half</span>
            : 'nothing'} on a success.
        </>
      );
    case 'automatic': {
      // Only the conditions that decide a save or a hit by rule have a sentence of their own.
      const icon = knownStateIcon(note.reason);
      if (!icon) return <>{capital(note.reason)}: {note.result === 'fail' ? 'the save fails' : 'the hit is critical'} automatically.</>;
      return note.result === 'fail'
        ? <>A <Condition name={note.reason} /> creature automatically fails <Ability ability="strength" /> and <Ability ability="dexterity" /> saves.</>
        : <>A hit from within 5 feet of a <Condition name={note.reason} /> creature is automatically a critical hit.</>;
    }
    case 'notConfirmed':
      return 'No critical hit: the rules found no reason for one.';
    case 'passedBy':
      return `Passed by ${note.text}.`;
    case 'disadvantage':
      return `Disadvantage from ${note.text}.`;
    default:
      return `${note.text.replace(/\.$/, '')}.`;
  }
}

/** The dice of one term, in the order they were rolled. */
function Dice({ dice, size }: { dice: readonly LogDie[]; size: number }) {
  return <>{dice.map((die, i) => <RolledDie key={i} faces={die.faces} value={die.value} state={die.state} size={size} />)}</>;
}

/** What was rolled beside the dice: why in that mode, what the rules added, a die that was rolled again. */
function extras(roll: LogRollLine | null): string[] {
  if (!roll) return [];
  const again = roll.terms.flatMap((t) => t.dice).flatMap((d) => (d.rerolled ? [`Rerolled a ${d.rerolled.from} (${d.rerolled.reason}).`] : []));
  const added = roll.added.map((a) => `${a.text}.`);
  return [...(roll.mode && roll.reason ? [`${capital(roll.mode)}: ${roll.reason}.`] : []), ...added, ...again];
}

function Sentences({ notes, lines, className }: { notes: readonly LogNote[]; lines: readonly string[]; className?: string }) {
  if (notes.length + lines.length === 0) return null;
  return (
    <div data-log-notes="" className={cn('text-sm leading-5 text-ink-muted', className)}>
      {notes.map((note, i) => <p key={`n${i}`}>{noteText(note)}</p>)}
      {lines.map((line) => <p key={line}>{line}</p>)}
    </div>
  );
}

const LINE = 'relative grid grid-cols-[3.5rem_3.5rem_minmax(0,1fr)_5.1875rem] items-center py-3 before:absolute before:top-0 before:right-2 before:left-14 before:h-px before:bg-hairline @max-[23.125rem]/log:grid-cols-[3rem_3.5rem_minmax(0,1fr)_5.0625rem] @max-[23.125rem]/log:before:left-12';

function LedgerLine({ kind, roll }: { kind: 'hit' | 'damage'; roll: LogRollLine }) {
  const Icon = kind === 'hit' ? Crosshair : Swords;
  return (
    <div data-ledger={kind} className={LINE}>
      <span aria-hidden="true" className="ml-2 flex w-10 justify-center text-ink-secondary @max-[23.125rem]/log:w-8"><Icon className="size-5" /></span>
      <span className="flex items-center justify-between gap-1.5 text-sm font-semibold whitespace-nowrap text-ink">
        <span className={CAP}>{kind === 'hit' ? 'To hit' : 'Damage'}</span>
        {kind === 'hit' && roll.mode && <ModeArrow mode={roll.mode} />}
      </span>
      <span className="mr-2 ml-3 flex min-h-[1.375rem] min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
        {roll.terms.length === 0 && roll.expression && <DiceTerm groups={[{ expression: roll.expression }]} tap={false} className="text-sm" />}
        {roll.terms.map((term, i) => (
          <span key={i} className="flex flex-wrap items-center gap-2">
            {term.negative && <span className={cn('text-sm font-bold text-ink', CAP)}>-</span>}
            {term.dice.length > 1 && <Dice dice={term.dice.slice(0, -1)} size={24} />}
            {(term.dice.length > 0 || term.bonus !== null || term.type) && (
              // The last die stays with what is added and with its damage symbol when the line wraps.
              <span data-log-tail="" className="flex items-center gap-1.5 whitespace-nowrap">
                <Dice dice={term.dice.slice(-1)} size={24} />
                {term.bonus !== null && <b className={cn('text-sm font-bold text-ink lining-nums', CAP)}>{signed(term.bonus)}</b>}
                {term.type && <><DamageTypeIcon type={term.type} size={16} /><Hidden>{damageTypeName(term.type)}</Hidden></>}
              </span>
            )}
          </span>
        ))}
      </span>
      <span className="flex justify-center"><Hidden>, total </Hidden><b className={cn('text-base font-semibold text-ink-secondary lining-nums', CAP)}>{roll.total}</b></span>
    </div>
  );
}

const WORDS = { damage: 'Damage', heal: 'Healing', save: 'Save', roll: 'Roll' } as const;
const DETAIL = 'flex flex-col gap-4 pt-1 pr-2 pb-3 pl-14 @max-[23.125rem]/log:pl-12';

function RollDetails({ of, roll, notes, label }: { of: keyof typeof WORDS; roll: LogRollLine | null; notes: LogNote[]; label?: string }) {
  const dice = roll?.terms.flatMap((t) => t.dice) ?? [];
  // A single d20 is read as its face and what is added ("12 + 5"); anything else as its formula, with the dice under it.
  const d20 = dice.length === 1 && dice[0].faces === 20 ? dice[0] : null;
  const bonus = roll?.terms.reduce((sum, t) => sum + (t.bonus ?? 0), 0) ?? 0;
  const type = roll?.terms.length && roll.terms.every((t) => t.type === roll.terms[0].type) ? roll.terms[0].type : null;
  const abilities = notes.flatMap((n) => (n.kind === 'onSuccess' ? n.abilities : []));
  return (
    <div className={DETAIL}>
      {roll && (
        <div className="flex flex-col gap-2">
          <div data-log-formula="" className="flex flex-wrap items-center gap-x-1 text-sm font-bold text-ink lining-nums">
            <span className={cn('mr-1', CAP)}>{of === 'save' && abilities.length ? `${abilities.map((a) => a.toUpperCase()).join(' or ')} save` : label ?? WORDS[of]}</span>
            {d20
              ? <span className={CAP}>{d20.value}{bonus !== 0 && ` ${signed(bonus)}`}</span>
              : roll.expression && <DiceTerm groups={[{ expression: roll.expression }]} tap={false} className="-my-[0.3125rem]" />}
            <span className={CAP}>= {roll.total}</span>
            {type && <><DamageTypeIcon type={type} size={14} className="-my-0.5" /><Hidden>{damageTypeName(type)}</Hidden></>}
          </div>
          {!d20 && dice.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 @max-[23.125rem]/log:gap-1"><Dice dice={dice} size={32} /></div>
          )}
        </div>
      )}
      <Sentences notes={notes} lines={extras(roll)} />
    </div>
  );
}

/** `label`: what a single roll was, where its formula should say so (a skill's name). */
export default function LogDetails({ details, label }: { details: LogDetailsData; label?: string }) {
  if (details.kind === 'roll') return <RollDetails of={details.of} roll={details.roll} notes={details.notes} label={label} />;
  const { toHit, damage, slot, notes } = details;
  return (
    <>
      {/* The line runs through the ledger only, never through a sentence under it. */}
      <div data-log-ledger="" className="relative after:absolute after:top-0 after:right-[5.125rem] after:bottom-3 after:w-px after:bg-hairline @max-[23.125rem]/log:after:right-20">
        {toHit && <LedgerLine kind="hit" roll={toHit} />}
        {damage && <LedgerLine kind="damage" roll={damage} />}
      </div>
      <Sentences notes={notes} lines={[...(slot ? [`Cast at ${slot}.`] : []), ...extras(toHit), ...extras(damage)]} className="pr-2 pb-3 pl-14 @max-[23.125rem]/log:pl-12" />
    </>
  );
}
