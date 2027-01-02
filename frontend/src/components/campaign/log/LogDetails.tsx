// Added for Mistwarden on 2026-12-22.
// ============================================
// What an opened log row shows (rules §6, sketch nacht/skizzen/log-a6): an attack as a small ledger of two lines, "To hit" and
// "Damage", any other roll as its equation with the dice in full width, and the sentences that say why something happened.
// The rolled dice are the equation: their symbol stands directly behind them, the total in the result column.
// ============================================

import { Fragment, type ReactNode } from 'react';
import { Crosshair, Heart, ShieldHalf, Skull, Swords } from 'lucide-react';
import AbilityIcon from '@/components/ui/AbilityIcon';
import { CONSEQUENCE_MARKS } from '@/components/ui/ConsequenceMark';
import DamageTypeIcon, { damageTypeName } from '@/components/ui/DamageTypeIcon';
import DiceTerm from '@/components/ui/DiceTerm';
import ElementIcon from '@/components/ui/ElementIcon';
import RolledDie from '@/components/ui/RolledDie';
import StateIcon from '@/components/ui/StateIcon';
import RuleText from '@/components/ui/RuleText';
import { symbolOf, symbolSpec } from '@/components/ui/TermParts';
import { cn } from '@/utils/cn';
import { abilityCode } from '@/utils/libraryRowMeta';
import { knownStateIcon } from '@/utils/tokenStates';
import type { LogDetails as LogDetailsData, LogDie, LogNote, LogRollLine } from './model';
import { CAP, Cut, Hidden, ModeArrow, fullAbility } from './parts';

const signed = (n: number) => `${n < 0 ? '-' : '+'} ${Math.abs(n)}`;
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** A game element named in a sentence: its symbol, cut to its ink, before the word. */
function Named({ icon, title, className, children }: { icon: ReactNode; title?: string; className?: string; children: ReactNode }) {
  return (
    <span title={title} className="whitespace-nowrap">
      <Cut size={16} mode="name" className="mr-[0.3125rem] inline-flex [vertical-align:calc(.5cap-0.5rem)]">{icon}</Cut>
      <span className={className}>{children}</span>
    </span>
  );
}

function Ability({ ability }: { ability: ReturnType<typeof fullAbility> }) {
  return <Named icon={<AbilityIcon ability={ability} size={16} />} title={capital(ability)} className="uppercase">{abilityCode(ability)}</Named>;
}

/** A condition's symbol and name inside a sentence; a word the app has no symbol for stands alone. */
function Condition({ name }: { name: string }) {
  const icon = knownStateIcon(name);
  return icon ? <Named icon={<StateIcon name={icon} size={16} />}>{name}</Named> : <>{name}</>;
}

/** What a target took where the figure alone does not say it: what changed it, and whether it fell (the sketch's sentences). */
function Took({ note }: { note: Extract<LogNote, { kind: 'took' }> }) {
  const { amount, rolled, marks, type, down } = note;
  const fell = down && (
    <>{down === 'killed' ? '' : 'goes '}<Named icon={<Skull size={16} strokeWidth={1.6} />}>{down === 'killed' ? 'dies' : 'down'}</Named></>
  );
  // The rows' symbols: the sketch draws resistance as a halved shield, not as the app's barrier.
  const defense = (mark: 'resistance' | 'immunity' | 'vulnerability', word: string) => (
    <Named icon={mark === 'resistance' ? <ShieldHalf size={16} strokeWidth={1.6} /> : <ElementIcon name={CONSEQUENCE_MARKS[mark].icon} size={16} />}>{word}</Named>
  );
  // The half of a save, a resistance, a vulnerability: in the order they came.
  const changes = (marks: typeof note.marks, opens: boolean) => marks.map((mark, i) => {
    const first = opens && i === 0;
    return (
      <Fragment key={mark}>
        {i > 0 && ', '}
        {mark === 'half' ? `${first ? 'Halved' : 'halved'} by the save`
          : <>{mark === 'resistance' ? (first ? 'Halved' : 'halved') : (first ? 'Doubled' : 'doubled')} by {defense(mark as 'resistance' | 'vulnerability', mark)}</>}
      </Fragment>
    );
  });
  if (marks.includes('immunity')) {
    // Immune to one of several types: the rest may still be changed, and may still fell.
    const rest = marks.filter((mark) => mark !== 'immunity');
    return (
      <>
        {defense('immunity', 'Immune')}{type && <> to <Named icon={<DamageTypeIcon type={type} size={16} />}>{type}</Named></>},
        {rest.length > 0 && <> {changes(rest, false)},</>} takes {amount}{fell && <> and {fell}</>}.
      </>
    );
  }
  if (marks.length === 0) {
    return <>{rolled === amount ? `Takes all ${amount}` : rolled === null ? `Takes ${amount}` : `${rolled} rolled, takes ${amount}`}{fell && <> and {fell}</>}.</>;
  }
  return <>{rolled !== null && `${rolled}, `}{changes(marks, rolled === null)}{fell && <>, and {fell}</>}.</>;
}

function noteText(note: LogNote): ReactNode {
  switch (note.kind) {
    case 'onSuccess':
      return (
        <>
          {note.abilities.map((a, i) => <Fragment key={a}>{i > 0 && ' or '}<Ability ability={fullAbility(a)} /></Fragment>)} save,{' '}
          {note.damage === 'half' ? <Named icon={<ElementIcon name="half" size={16} />}>half</Named> : note.damage === 'full' ? 'all of it' : 'nothing'} on a success.
        </>
      );
    case 'automatic': {
      // Only the conditions that decide a save or a hit by rule have a sentence of their own.
      if (!knownStateIcon(note.reason)) return <>{capital(note.reason)}: {note.result === 'fail' ? 'the save fails' : 'the hit is critical'} automatically.</>;
      const article = /^[aeiou]/i.test(note.reason) ? 'An' : 'A';
      return note.result === 'fail'
        ? <>{article} <Condition name={note.reason} /> creature automatically fails <Ability ability="strength" /> and <Ability ability="dexterity" /> saves.</>
        : <>A hit from within 5 feet of {article.toLowerCase()} <Condition name={note.reason} /> creature is automatically a critical hit.</>;
    }
    case 'took':
      return <Took note={note} />;
    case 'notConfirmed':
      return 'No critical hit: the rules found no reason for one.';
    case 'passedBy':
      return <RuleText text={`Passed by ${note.text}.`} />;
    case 'disadvantage':
      return <RuleText text={`Disadvantage from ${note.text}.`} />;
    default:
      return <RuleText text={`${note.text.replace(/\.$/, '')}.`} />;
  }
}

/** The dice of one term, in the order they were rolled. */
function Dice({ dice, size, trim }: { dice: readonly LogDie[]; size: number; trim?: 'all' }) {
  return <>{dice.map((die, i) => <RolledDie key={i} faces={die.faces} value={die.value} state={die.state} size={size} trim={trim} />)}</>;
}

/** What was rolled beside the dice: why in that mode, what the rules added, a die that was rolled again. */
function extras(roll: LogRollLine | null): string[] {
  if (!roll) return [];
  const again = roll.terms.flatMap((t) => t.dice).flatMap((d) => (d.rerolled ? [`Rerolled a ${d.rerolled.from} (${d.rerolled.reason}).`] : []));
  const added = roll.added.map((a) => `${a.text}.`);
  // No mode where the two cancel: the reason alone says why it was rolled straight.
  const why = roll.reason ? [`${roll.mode ? `${capital(roll.mode)}: ${roll.reason}` : capital(roll.reason)}.`] : [];
  return [...why, ...added, ...again];
}

function Sentences({ notes, lines, className }: { notes: readonly LogNote[]; lines: readonly string[]; className?: string }) {
  if (notes.length + lines.length === 0) return null;
  return (
    <div data-log-notes="" className={cn('text-sm leading-5 text-ink-muted', className)}>
      {notes.map((note, i) => <p key={`n${i}`}>{noteText(note)}</p>)}
      {lines.map((line, i) => <p key={`l${i}`}>{line}</p>)}
    </div>
  );
}

/** Where a roll's bonus comes from, a row each: symbol and name, its amount on the line of the total column (the last column of LINE). */
function PartList({ of }: { of: NonNullable<LogRollLine['parts']> }) {
  return (
    <div data-log-parts="" className="-mr-2 grid grid-cols-[minmax(0,1fr)_5.1875rem] gap-y-0.5 text-sm leading-[1.375rem] @max-[23.125rem]/log:grid-cols-[minmax(0,1fr)_5.0625rem]">
      {of.map((part, i) => {
        const spec = symbolSpec(part);
        const ability = spec && 'ability' in spec ? (spec.ability as ReturnType<typeof fullAbility>) : null;
        // What the dice showed, else the dice themselves ("+1d4").
        const amount = part.dice ? part.rolled ?? null : part.amount;
        const minus = amount === null ? part.dice!.startsWith('-') : amount < 0;
        return (
          <Fragment key={i}>
            <span className="flex min-w-0 items-start text-ink-secondary">
              <span className="mr-1.5 flex h-[1.375rem] w-[1.125rem] shrink-0 items-center justify-center [&>*]:static [&>*]:mx-0! [&>*]:size-4">
                {ability ? <AbilityIcon ability={ability} size={16} /> : symbolOf(part)}
              </span>
              <span className="min-w-0 [overflow-wrap:anywhere]">
                {ability ? <><abbr title={capital(ability)} className="font-semibold uppercase no-underline">{abilityCode(ability)}</abbr>{part.label.toLowerCase().startsWith(ability) && part.label.slice(ability.length)}</> : part.label}
              </span>
            </span>
            <b className="relative text-center font-semibold text-ink lining-nums">
              {minus ? '\u2212' : '+'}{amount === null ? part.dice!.replace('-', '') : Math.abs(amount)}
              {part.type && <><span className="absolute top-[0.1875rem] left-[calc(50%+0.875rem)]"><DamageTypeIcon type={part.type} size={16} /></span><Hidden> {damageTypeName(part.type)}</Hidden></>}
            </b>
          </Fragment>
        );
      })}
    </div>
  );
}

const LINE = 'relative grid grid-cols-[3.5rem_3.5rem_minmax(0,1fr)_5.1875rem] items-center py-3 before:absolute before:top-0 before:right-2 before:left-14 before:h-px before:bg-hairline @max-[23.125rem]/log:grid-cols-[3rem_3.5rem_minmax(0,1fr)_5.0625rem] @max-[23.125rem]/log:before:left-12';

function LedgerLine({ kind, roll, more }: { kind: 'hit' | 'damage'; roll: LogRollLine; more?: ReactNode }) {
  const Icon = kind === 'hit' ? Crosshair : Swords;
  return (
    <div data-ledger={kind} className={LINE}>
      <span aria-hidden="true" className="ml-2 flex w-10 justify-center text-ink-secondary @max-[23.125rem]/log:w-8"><Cut size={kind === 'hit' ? 19 : 21}><Icon size={kind === 'hit' ? 19 : 21} strokeWidth={1.6} /></Cut></span>
      <span className="flex items-center justify-between gap-1.5 text-sm font-semibold whitespace-nowrap text-ink">
        <span className={CAP}>{kind === 'hit' ? 'To hit' : 'Damage'}</span>
        {kind === 'hit' && roll.mode && <ModeArrow mode={roll.mode} />}
      </span>
      <span className="mr-2 ml-3 flex min-w-0 items-center">
      <span className="flex min-h-[1.375rem] min-w-0 flex-auto flex-wrap items-center gap-x-3 gap-y-2">
        {roll.terms.length === 0 && roll.expression && <DiceTerm groups={[{ expression: roll.expression }]} tap={false} fontSpace className="text-sm" />}
        {roll.terms.map((term, i) => (
          <span key={i} className="flex flex-wrap items-center gap-2">
            {term.negative && <span className={cn('text-sm font-bold text-ink', CAP)}>-</span>}
            {term.dice.length > 1 && <Dice dice={term.dice.slice(0, -1)} size={24} trim="all" />}
            {(term.dice.length > 0 || term.bonus !== null || term.type) && (
              // The last die stays with what is added and with its damage symbol when the line wraps.
              <span data-log-tail="" className="flex min-h-5 items-center gap-1.5 whitespace-nowrap">
                <Dice dice={term.dice.slice(-1)} size={24} trim="all" />
                {term.bonus !== null && <b className={cn('text-sm font-bold text-ink lining-nums', CAP)}>{signed(term.bonus)}</b>}
                {term.type && <><Cut size={16}><DamageTypeIcon type={term.type} size={16} /></Cut><Hidden>{damageTypeName(term.type)}</Hidden></>}
              </span>
            )}
          </span>
        ))}
      </span>
      {more && <span className={MORE_SPOT}>{more}</span>}
      </span>
      <span className="flex justify-center"><Hidden>, total </Hidden><b className={cn('text-base font-semibold text-ink-secondary lining-nums', CAP)}>{roll.total}</b></span>
      {roll.parts && <div className="col-span-3 col-start-2 mt-3 mr-2 -mb-1.5 border-t border-hairline pt-1.5"><PartList of={roll.parts} /></div>}
    </div>
  );
}

/** The entry's "..." at the end of a line that is there anyway: it makes no line taller, and its fill keeps 8 px to the hairline and the row's edge. */
const MORE_SPOT = '-my-3 -mr-2 ml-auto flex shrink-0 *:rounded-2xl *:bg-clip-content *:p-2 *:focus-visible:-outline-offset-10';

const WORDS = { damage: 'Damage', heal: 'Healing', save: 'Save', roll: 'Roll' } as const;
const DETAIL = 'flex flex-col gap-4 pt-1 pr-2 pb-3 pl-14 @max-[23.125rem]/log:pl-12';

function RollDetails({ of, roll, notes, label, shown, more }: { of: keyof typeof WORDS; roll: LogRollLine | null; notes: LogNote[]; label?: string; more?: ReactNode; /** The row already shows every die. */ shown?: boolean }) {
  const dice = roll?.terms.flatMap((t) => t.dice) ?? [];
  // A single d20, and dice the row already shows, are read as their faces and what is added ("12 + 5", "4 + 6 + 3"); anything else as its formula, with the dice beside it or under it.
  // A dropped die stands nowhere in the row, so the formula and every die are shown after all.
  const faces = (shown && dice.every((d) => d.state !== 'dropped')) || (dice.length === 1 && dice[0].faces === 20) ? dice.map((d) => d.value) : [];
  const bonus = roll?.terms.reduce((sum, t) => sum + (t.bonus ?? 0), 0) ?? 0;
  const type = roll?.terms.length && roll.terms.every((t) => t.type === roll.terms[0].type) ? roll.terms[0].type : null;
  const abilities = notes.flatMap((n) => (n.kind === 'onSuccess' ? n.abilities : []));
  const total = roll && (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <span className={CAP}>=</span>
      <b className={cn('font-bold', CAP)}>{roll.total}</b>
      {of === 'heal' && <Cut size={18} flat className="text-success-ink"><Heart aria-hidden="true" size={18} strokeWidth={1.6} fill="currentColor" /></Cut>}
      {of !== 'heal' && type && <><Cut size={18} flat><DamageTypeIcon type={type} size={18} /></Cut><Hidden>{damageTypeName(type)}</Hidden></>}
    </span>
  );
  // With its parts known, a roll is its dice and the list of what was added; the row says the total.
  if (roll?.parts && roll.terms.length > 0) {
    return (
      <div className="pr-2 pl-14 @max-[23.125rem]/log:pl-12">
        {(dice.length > 1 || more) && <div data-log-dice="" className="border-t border-hairline py-[0.6875rem]"><div className="flex items-center"><div className="-mx-[0.1875rem] flex flex-wrap items-center gap-1.5 @max-[23.125rem]/log:gap-1"><Dice dice={dice} size={32} /></div>{more && <span className={MORE_SPOT}>{more}</span>}</div></div>}
        <div className="border-t border-hairline py-1.5"><PartList of={roll.parts} /></div>
        <Sentences notes={notes} lines={extras(roll)} className="pb-3 [text-box:trim-end_cap_alphabetic]" />
      </div>
    );
  }
  return (
    <div className={cn(DETAIL, !roll && !!more && 'flex-row items-start gap-0')}>
      <div className="flex min-w-0 flex-auto flex-wrap items-center gap-x-3 gap-y-2">
        {roll && (
          <div data-log-formula="" className="flex min-w-0 flex-auto flex-wrap items-center gap-x-1 gap-y-2 text-sm text-ink lining-nums">
            <b className={cn('mr-1 font-bold', CAP)}>{of === 'save' && abilities.length ? `${abilities.map((a) => a.toUpperCase()).join(' or ')} save` : label ?? WORDS[of]}</b>
            {faces.length > 0
              ? <span className={CAP}>{faces.join(' + ')}{bonus !== 0 && ` ${signed(bonus)}`}</span>
              : roll.expression && <DiceTerm groups={[{ expression: roll.expression }]} tap={false} fontSpace className={CAP} />}
            {total}
            {more && <span className={MORE_SPOT}>{more}</span>}
          </div>
        )}
        {faces.length === 0 && dice.length > 0 && (
          <div data-log-dice="" className={cn(dice.every((d) => d.faces === 6) ? '-mb-1' : '-mb-px', !!more && 'basis-full', '-mx-[0.1875rem] flex max-w-[calc(100%+0.375rem)] flex-wrap items-center gap-1.5 @max-[23.125rem]/log:gap-1')}><Dice dice={dice} size={32} /></div>
        )}
        <Sentences notes={notes} lines={extras(roll)} className={cn('basis-full [text-box:trim-end_cap_alphabetic]', !!roll && !!more && 'pr-10')} />
      </div>
      {!roll && more && <span className={MORE_SPOT}>{more}</span>}
    </div>
  );
}

/** `label`: what a single roll was, where its formula should say so (a skill's name). `more`: the entry's "...". */
export default function LogDetails({ details, label, shown, more }: { details: LogDetailsData; label?: string; shown?: boolean; more?: ReactNode }) {
  if (details.kind === 'roll') return <RollDetails of={details.of} roll={details.roll} notes={details.notes} label={label} shown={shown} more={more} />;
  const { toHit, damage, slot, notes } = details;
  return (
    <>
      <div data-log-ledger="">
        {toHit && <LedgerLine kind="hit" roll={toHit} more={!damage && more} />}
        {damage && <LedgerLine kind="damage" roll={damage} more={more} />}
      </div>
      <Sentences notes={notes} lines={[...(slot ? [`Cast at ${slot}.`] : []), ...extras(toHit), ...extras(damage)]} className="pr-2 pb-3 pl-14 [text-box:trim-end_cap_alphabetic] @max-[23.125rem]/log:pl-12" />
    </>
  );
}
