// Added for Mistwarden on 2026-12-20.
// ============================================
// Form F of the dice log, the owner's choice (20.12., rules §6 "form F"), and the parts the cards share with it (cardDraft.tsx): under the
// turn's head every deed lies with its targets on one surface, one ruled row per target.
//   head  what was done, its level | under it what it is against; at the far right what was rolled, big, its type in words under it
//   row   ring | name, under it what came over it | the save | the outcome | at the far right what this creature took, what changed it beside it
// The damage column is ONE column for heads and rows (Figure): every number on one x, its symbols in the slot left of it, its marks right of it.
// A head's number and word stand on its two lines. What was rolled stands once: the row of a lone target repeats it only where it took something
// else. A row's number is bold once the hit points are changed and regular before (the live log's amounts); the head's is the roll and always
// bold, but where it stands for a lone target's amount too.
// The head opens to the dice of its rolls, source by source; a row to that creature's own save.
// A row's outcome is one of three looks (outcome.tsx, ?outcome=W|K|S); where the damage column has an entry a vertical hairline stands before it, in every row of that deed.
// ============================================

import { Fragment, type CSSProperties, type ReactNode } from 'react';
import { ChevronDown, Dices, Heart, Sword } from 'lucide-react';
import { abilityOf, d20Parts } from '@/components/campaign/combat/EventLog';
import { Formula, ModeMark, RolledBoxes } from '@/components/campaign/DiceResult';
import AbilityWord, { ICON_ON_CAPS_14 } from '@/components/ui/AbilityWord';
import ConsequenceMark, { CONSEQUENCE_MARKS, type MarkKind } from '@/components/ui/ConsequenceMark';
import DamageTypeIcon from '@/components/ui/DamageTypeIcon';
import DcPart, { ICON_ON_CAPS_16 } from '@/components/ui/DcPart';
import DieBox, { DieRow } from '@/components/ui/DieBox';
import { DieIcon } from '@/components/ui/DieButton';
import ElementIcon from '@/components/ui/ElementIcon';
import { What } from '@/components/ui/FeedLine';
import StateIcon from '@/components/ui/StateIcon';
import Tooltip from '@/components/ui/Tooltip';
import type { DiceRolledEvent } from '@/types';
import { cn } from '@/utils/cn';
import { eventDamageDice, notSetOn, type CombatEventHead, type CombatTargetRow } from '@/utils/combatEventRows';
import { choiceSymbol } from '@/utils/optionIcons';
import { displayExpression, rollMode, type RollKind } from '@/utils/rollKinds';
import type { CombatEventSent, CombatEventStage } from '@/utils/rules/effects/combatEvent';
import type { HitPart } from '@/utils/rules/effects/res';
import { SOURCES, type DiceSource } from './data';
import { OutcomeMark, outcomeLook, widestOutcome } from './outcome';
import type { DiceMode } from './forms';
import { actorBlocks, Token } from './FormN';
import type { Act, Run } from './model';
import { CAP, DeedIcon, DeedName, DiceLine, Name, NAME_FIRST, partsOf, Time, TurnName } from './parts';
import Press from './Press';
import { DeedHead } from './TargetLine';

/** Where the damage's type stands in words: under the head's number alone, or (?word=rows, for comparison) under every row's too. */
export type WordIn = 'head' | 'rows';

/** The list's measures. `digits`: its longest number; the box fits it at the head's 20 px. `rows`: all of its rows, for the marks' room (side by side, the most any row has) and the outcome column (as wide as its longest word of the look chosen). `own`: the player's card, whose rows also say "Your save". */
export const figureVars = (digits: number, rows: readonly CombatTargetRow[] = [], own = false): CSSProperties => ({
  '--row-ring': '2rem', '--row-tb': '2rem', '--row-l2': '.75rem', '--row-lead-gap': '.5rem', '--num': digits > 2 ? '2.375rem' : '1.5rem',
  '--marks': `${Math.max(1, ...rows.map((r) => r.damage?.marks.length ?? 0)) * 1.125}rem`,
  '--outcome-widest': `"${widestOutcome(outcomeLook(), rows, own)}"`,
} as CSSProperties);

const SMALL = cn('text-sm leading-5 whitespace-nowrap', CAP);
/** Symbols left of the number, a second one standing under the first, so neither leaves its slot; the marks stand side by side right of it (--marks, the list's most). */
const SLOT = 'flex h-9 -my-3 flex-col flex-wrap content-center justify-center gap-0.5';

export interface FigureProps {
  /** Null: nothing to say here (a miss, an amount the viewer is not sent); the column stays. */
  value: number | null;
  /** The head's size. */
  big?: boolean;
  parts?: readonly HitPart[];
  heal?: boolean;
  /** A roll without a symbol of its own (a check): the general dice. */
  dice?: boolean;
  marks?: readonly MarkKind[];
  /** Regular and muted until the hit points are changed. */
  applied?: boolean;
  tip?: string;
  /** Under the number, part of the same group: its type ("fire"). */
  word?: string | null;
  /** In the number's place: a card's "Roll the save". */
  children?: ReactNode;
}
/** One number of the damage column. */
export function Figure({ value, big = false, parts = [], heal = false, dice = false, marks = [], applied = true, tip, word, children }: FigureProps) {
  const types = parts.flatMap((p) => (p.type ? [p.type] : []));
  const number = value !== null && <span data-number="" data-applied={applied ? '' : undefined} className={cn(big ? 'text-xl leading-6' : 'text-base leading-5', 'lining-nums', CAP, cn(applied ? (big ? 'font-extrabold' : 'font-bold') : 'font-normal', heal ? 'text-success-ink' : 'text-ink'))}>{value}</span>;
  // The head's symbols stand side by side: a second one takes its room from the line, so it never touches what is left of it.
  return (
    <span data-figure="" style={big && types.length > 1 ? { marginLeft: `${(types.length - 1) * 1.25}rem` } : undefined} className="grid shrink-0 grid-cols-[1.25rem_var(--num)_var(--marks,1.125rem)] items-center gap-y-u12">
      <span className={cn('col-start-1 row-start-1 mr-u4', big ? '-my-1 flex justify-end gap-u4' : SLOT, !big && 'w-4')}>
        {heal && <Heart aria-hidden="true" className="size-4 text-success-ink" strokeWidth={2} />}
        {dice && <Dices aria-hidden="true" className="size-4 text-ink-muted" strokeWidth={1.8} />}
        {value !== null && types.map((t) => <DamageTypeIcon key={t} type={t} size={16} named />)}
      </span>
      <span className="col-start-2 row-start-1 -mx-1 flex justify-center">{children ?? (tip && number ? <Tooltip content={tip} side="bottom" tap>{number}</Tooltip> : number)}</span>
      <span className="col-start-3 row-start-1 ml-0.5 flex items-center gap-0.5">{marks.map((m) => <ConsequenceMark key={m} kind={m} />)}</span>
      {word && <TypeWord className="col-[1/-1] row-start-2 justify-self-end">{word}</TypeWord>}
    </span>
  );
}
/** "fire"; "slashing" over "+ radiant": centred under the symbols and the number as one group, the marks' room beside it left out, whatever the word's width. `extra`: rem the head's second symbol takes on the left. */
function TypeWord({ className, extra = 0, children }: { className?: string; extra?: number; children: string }) {
  return (
    <span data-type-word="" style={{ width: `calc(1.25rem + var(--num) + var(--marks, 1.125rem) + ${extra + 0.75}rem)` }} className={cn(className, 'flex shrink-0')}>
      {/* The word's box reaches 12 px past the group on both sides (padding), so a word wider than its figure still lies inside it. */}
      <span className="flex min-w-0 flex-1 flex-col items-center px-3 gap-y-u8 text-center text-ink-muted">
        {children.split(' + ').map((t, i) => <Fragment key={t}>{i > 0 && ' '}<span className={SMALL}>{i > 0 && '+ '}{t}</span></Fragment>)}
      </span>
      <span aria-hidden="true" className="w-[calc(var(--marks,1.125rem)-0.75rem)] shrink-0" />
    </span>
  );
}
const typeWord = (parts: readonly HitPart[], heal: boolean) => (heal ? 'healing' : parts.flatMap((p) => (p.type ? [p.type] : [])).join(' + ') || null);

// ---- the head of a deed ----

/** The number the head carries: what was rolled, or a check's total. */
export interface Rolled { total: number; parts: readonly HitPart[]; heal?: boolean; dice?: boolean; applied?: boolean }

/** What was done over what it is against; at the right, on the same two lines, the number over its word. `open` undefined: there are no dice to open. */
export function ActionHead({ deed, facts, rolled, open, ring, note }: { /** The parts of the first line. */ deed: ReactNode[]; facts?: ReactNode; rolled?: Rolled | null; open?: boolean; /** A card: who acts, beside the lines. */ ring?: ReactNode; note?: ReactNode }) {
  const word = rolled && typeWord(rolled.parts, rolled.heal === true);
  const parts = deed.filter(Boolean);
  const chevron = open !== undefined && <>{'\u00a0'}<ChevronDown data-opens="" aria-hidden="true" strokeWidth={2} className={cn('ml-0.5 inline-block size-4 text-ink-muted transition-transform', ICON_ON_CAPS_16, open && 'rotate-180')} /></>;
  const lines = (
    <div className="flex min-w-0 flex-1 flex-col gap-y-u12">
      <div data-head-line="" className="flex items-center gap-x-u12">
        <div className={cn('parts-line min-w-0 flex-1 text-sm leading-5', NAME_FIRST)}>{partsOf(parts.map((p, i) => (i === parts.length - 1 ? <span key="last">{p}{chevron}</span> : p)))}</div>
        {rolled && <Figure big value={rolled.total} parts={rolled.parts} heal={rolled.heal} dice={rolled.dice} applied={rolled.applied} />}
      </div>
      {(facts || word) && (
        <div data-facts="" className="flex items-center gap-x-u12">
          <div className={cn('min-w-0 flex-1 text-sm leading-5 text-ink-muted lining-nums', CAP)}>{facts}</div>
          {word && <TypeWord extra={Math.max(0, (rolled?.parts.filter((p) => p.type).length ?? 1) - 1) * 1.25}>{word}</TypeWord>}
        </div>
      )}
      {note && <div className={cn('text-sm leading-5 text-ink-muted', CAP)}>{note}</div>}
    </div>
  );
  return <div data-action-head="" className="flex items-center gap-(--row-lead-gap)">{ring && <span className="flex size-(--row-ring) shrink-0">{ring}</span>}{lines}</div>;
}

/** "[target] [d20] DC 15 [symbol] DEX"; "[symbol] DEX save" where the viewer is not sent the DC; every ability where the creature may choose. */
export function saveFacts({ against }: Pick<CombatEventHead, 'against'>): ReactNode {
  if (against?.kind !== 'dc') return null;
  const [one, ...more] = against.abilities.map(abilityOf);
  if (against.dc !== null && more.length === 0) return <DcPart dc={against.dc} ability={one} d20 />;
  return <>{against.dc !== null && <DcPart dc={against.dc} d20 />}{[one, ...more].map((a) => <AbilityWord key={a} ability={a} className="ml-2 first:ml-0" />)} save</>;
}
/** "[dice] 22 vs AC 15 [up]", "[dice] 20 to hit". */
export const attackFacts = (total: number, ac: number | null, mode: 'advantage' | 'disadvantage' | null | undefined): ReactNode => (
  <span className="whitespace-nowrap"><Dices aria-hidden="true" strokeWidth={1.8} className={cn('mr-1 inline-block size-4', ICON_ON_CAPS_16)} /><b className="font-semibold text-ink">{total}</b> {ac === null ? 'to hit' : `vs AC ${ac}`}{mode && <>{' '}<ModeMark mode={mode} /></>}</span>
);

/** Whether the head's number is through: a roll always is; where it stands for its lone target's amount too, once that one's hit points are changed. */
export const isApplied = (rows: readonly CombatTargetRow[], total: number | undefined) => {
  const took = rows.length === 1 ? rows[0].damage ?? rows[0].heal : null;
  return took === null || took.amount !== total || took.applied;
};

// ---- the dice of a deed ----

const NAME_SYMBOL = cn('mr-1.5 inline-block size-4', ICON_ON_CAPS_16);
/** The symbol of a source, as the head draws a deed's. */
function SourceSymbol({ symbol }: { symbol: DiceSource['symbol'] }) {
  if (symbol === null) return null;
  if (symbol === 'weapon') return <Sword aria-hidden="true" strokeWidth={1.8} className={cn('text-brand-ink', NAME_SYMBOL)} />;
  const mask = { maskImage: `url("${choiceSymbol(symbol.class).src}")`, maskSize: 'contain', maskRepeat: 'no-repeat', maskPosition: 'center' } as const;
  return <span aria-hidden="true" className={cn('bg-brand-ink', NAME_SYMBOL)} style={{ ...mask, WebkitMaskImage: mask.maskImage, WebkitMaskSize: 'contain', WebkitMaskRepeat: 'no-repeat', WebkitMaskPosition: 'center' }} />;
}
/** A roll of one source: its name, its boxes and formula, and on the column what it came to. */
function SourceRow({ symbol, label, boxes, formula, figure }: { symbol?: ReactNode; label: string; boxes: ReactNode; formula: ReactNode; figure: FigureProps }) {
  return (
    <div data-source="" className="flex items-center gap-x-u12 border-t border-ink/12 py-3 first:border-t-0 first:pt-0 last:pb-0">
      <div className="flex min-w-0 flex-1 flex-col gap-y-u12">
        <span className={cn('text-base leading-5 text-ink', CAP)}>{symbol}<What>{label}</What></span>
        <div className="flex flex-wrap items-center gap-x-u12 gap-y-u12">{boxes}<span className={cn(SMALL, 'text-ink-muted lining-nums')}>{formula}</span></div>
      </div>
      <Figure {...figure} />
    </div>
  );
}

export interface DeedDiceProps { roll: DiceRolledEvent | null; rollKind: RollKind; rolled: { total: number; parts: readonly HitPart[]; roll: DiceRolledEvent | null; heal: boolean } | null; event?: { event: CombatEventSent; rolls: readonly DiceRolledEvent[] } }
/** Every die of a deed. One roll of one source: its boxes and formula, the head says the rest. Several: a row each, with its sum. */
export function DeedDice({ roll, rollKind, rolled, event }: DeedDiceProps) {
  const damage = rolled?.roll ?? null;
  const byType = event && eventDamageDice(event.event, event.rolls);
  // The sources by name where they are known, else a source per damage type.
  const named: readonly DiceSource[] | undefined = (damage?.id ? SOURCES[damage.id] : undefined)
    ?? (byType && byType.lines.length > 1 ? byType.lines.map((l) => ({ name: l.type ? l.type[0].toUpperCase() + l.type.slice(1) : 'Damage', symbol: null, type: l.type, expression: l.expression, faces: l.faces, sum: l.sum ?? 0 })) : undefined);
  // The type in words tells two sources apart; one type for all stands in the head.
  const worded = new Set(named?.map((s) => s.type)).size > 1;
  const several = (roll ? 1 : 0) + (damage ? named?.length ?? 1 : 0) > 1;
  if (!several) return <div data-dice="">{roll && <DiceLine roll={roll} kind={rollKind} />}{damage && <DiceLine roll={damage} kind={rolled?.heal ? 'heal' : 'damage'} />}</div>;
  return (
    <div data-dice="" className="border-t border-ink/12 pt-4">
      {roll && <SourceRow symbol={<DieIcon face={20} size={16} className={cn('mr-1.5 inline-block', ICON_ON_CAPS_16)} />} label="To hit" boxes={<RolledBoxes roll={roll} kind={rollKind} />} formula={<Formula text={displayExpression(roll.expression, roll.breakdown)} />} figure={{ value: roll.result, dice: true }} />}
      {damage && named?.map((s) => (
        <SourceRow key={s.name} symbol={<SourceSymbol symbol={s.symbol} />} label={s.name} boxes={<DieRow>{s.faces.map((f, i) => <DieBox key={i} className="border border-ink/20">{f}</DieBox>)}</DieRow>} formula={<Formula text={s.expression.replace(/\s*\+\s*/g, ' + ')} />}
          figure={{ value: s.sum, parts: [{ amount: s.sum, type: s.type }], word: worded ? s.type : null }} />
      ))}
      {damage && !named && rolled && <SourceRow label="Damage" boxes={<RolledBoxes roll={damage} kind="damage" />} formula={<Formula text={displayExpression(damage.expression, damage.breakdown)} />} figure={{ value: rolled.total, parts: rolled.parts }} />}
    </div>
  );
}

// ---- a target's row ----

/** "Paralyzed", "Down": what came over the creature, under its name. */
const statesOf = (row: CombatTargetRow, stage: CombatEventStage) => row.consequences.flatMap((c) => {
  if (c.kind !== 'condition' && c.kind !== 'down' && c.kind !== 'killed') return [];
  const [icon, word, ink] = c.kind === 'condition' ? [c.condition, c.condition[0].toUpperCase() + c.condition.slice(1), 'text-warning-ink'] as const : ['unconscious', c.kind === 'down' ? 'Down' : 'Killed', 'text-danger-ink'] as const;
  return [<span key={word} className="whitespace-nowrap"><b className={cn('font-bold', ink)}><StateIcon name={icon} size={14} className={cn('mr-1 inline-block', ICON_ON_CAPS_14)} />{word}</b>{notSetOn(stage, c) && ' not set'}</span>];
});

/** What a creature took or got; null where the viewer is not sent it, or where the head's number is the very same (`rolled`, a lone target's). */
function tookOf(row: CombatTargetRow, parts: readonly HitPart[], rolled: number | null): FigureProps | null {
  const { damage, heal } = row;
  if (heal?.amount != null) return heal.amount === rolled ? null : { value: heal.amount, heal: true, applied: heal.applied };
  if (damage?.amount == null || (damage.amount === rolled && damage.marks.length === 0)) return null;
  return { value: damage.amount, parts, marks: damage.marks, applied: damage.applied, tip: damage.changed ? `${damage.rolled} rolled.` : undefined };
}

export interface RowsProps {
  rows: readonly CombatTargetRow[];
  stage: CombatEventStage;
  rolled: { total: number; parts: readonly HitPart[] } | null;
  rolls: readonly DiceRolledEvent[];
  /** The number is the attacker's and stands in the head. */
  attack: boolean;
  wordIn?: WordIn;
  always?: boolean;
  ringOf: (row: CombatTargetRow) => ReactNode;
  /** A card's control in the damage column of a row that still waits. */
  actionOf?: (row: CombatTargetRow) => ReactNode;
  /** The player's own card: the outcome's word and the line under the name. */
  own?: { word: ReactNode; line: ReactNode };
}

function TargetRow({ row, stage, rolled, rolls, attack, wordIn = 'head', always = false, ringOf, actionOf, own, alone, column }: Omit<RowsProps, 'rows'> & { row: CombatTargetRow; alone: boolean; /** Some row of the deed has an entry in the damage column: its hairline stands in every row. */ column: boolean }) {
  const roll = attack || !row.roll ? undefined : rolls.find((r) => r.id === row.roll?.rollId);
  const dice = attack || !row.roll ? null : roll ? <DiceLine roll={roll} kind="save" /> : d20Parts(row.roll, rolls, 'save').dice;
  const states = own ? [own.line] : statesOf(row, stage);
  const took = tookOf(row, rolled?.parts ?? [], alone ? rolled?.total ?? null : null);
  const word = wordIn === 'rows' && took ? typeWord(took.parts ?? [], took.heal === true) : null;
  const look = outcomeLook();
  const line = (
    <div data-target={row.key} className="row row-lead row-flush grid-cols-[var(--row-ring)_minmax(0,1fr)_auto_auto_auto]!">
      <span className="row-ring">{ringOf(row)}</span>
      {/* Two lines of text are 1.6 px higher than the ring; the row keeps the ring's height. */}
      <div className="row-text -my-1">
        <div className="row-title text-base"><Name creature={row.creature} /></div>
        {states.length > 0 && <div className="row-line text-sm">{partsOf(states)}</div>}
      </div>
      <span className="row-trail -my-2 gap-0!">
        {/* In a narrow list a word stands under the roll (rules §6, BESIDE); a symbol is narrow enough to stay beside it. The dice hang left of the number, so both stand on their columns' lines. */}
        <span className={BESIDE[look].wrap}>
          {!attack && row.roll && (
            <span data-roll="" className={cn('relative flex w-4.5 justify-center', BESIDE[look].roll)}>
              <Dices aria-hidden="true" strokeWidth={1.8} className="absolute top-1/2 right-full mr-1 size-3.5 -translate-y-1/2 text-ink-muted" />
              <span data-total="" className={cn(SMALL, 'text-ink-secondary lining-nums')}>{row.roll.total}</span>
            </span>
          )}
          {/* As wide as the longest word of the look chosen, laid unseen (--outcome-widest, the list's): one column through the whole log, and as narrow as its longest entry. */}
          <span data-outcome-cell="" className="grid min-w-5 justify-items-center after:invisible after:block after:h-0 after:overflow-hidden after:text-sm after:font-bold after:content-(--outcome-widest)">
            {own?.word ?? <OutcomeMark row={row} look={look} />}
          </span>
        </span>
      </span>
      {/* The damage column's own hairline, as tall as the row (the ring's height, the text block's); in every row of a deed that has an entry in the column, those without one (Waiting, the DM's call, a Miss) too, so it reads as the column's edge and not as a mark of its figures. */}
      <span aria-hidden="true" data-column-line={column ? '' : undefined} className={cn('w-px self-stretch', column && 'bg-ink/12')} />
      <span className="row-trail -my-2 gap-0!"><span className="flex"><Figure {...(took ?? { value: null })} word={word}>{actionOf?.(row) || undefined}</Figure></span></span>
    </div>
  );
  if (!dice) return <div className="py-3">{line}</div>;
  return (
    <Press label={row.creature.realName ?? row.creature.name} always={always} className="py-3">
      {(open) => <>{line}{open && <div className="flex flex-wrap items-center gap-x-u12 gap-y-u12 pt-3 pl-[calc(var(--row-ring)+var(--row-lead-gap))]" data-row-dice="">{dice}{took?.marks?.map((m) => <span key={m} className={cn(SMALL, 'text-ink-muted')}><ElementIcon name={CONSEQUENCE_MARKS[m].icon} size={14} className={cn('mr-1 inline-block', ICON_ON_CAPS_14)} />{CONSEQUENCE_MARKS[m].word}</span>)}</div>}</>}
    </Press>
  );
}

/** Where the outcome stands beside the roll and where under it, by the width of the LIST (its container), not the screen's: a word needs room ("Success" 58 px, "Pass" 30), a symbol never stands under. The log in the Dice tab is 22 rem wide on an iPad, the same as on a phone. */
const BESIDE = {
  W: { wrap: 'flex min-w-14 flex-col items-center gap-y-u12 @min-[24rem]:contents', roll: '@min-[24rem]:mr-1 @min-[24rem]:ml-4' },
  K: { wrap: 'flex min-w-14 flex-col items-center gap-y-u12 @min-[21.5rem]:contents', roll: '@min-[21.5rem]:mr-2 @min-[21.5rem]:ml-4' },
  S: { wrap: 'contents', roll: 'mr-2 ml-4' },
} as const;

/** A deed's creatures: a hairline between two, from the names to the right edge, 12 px of ink to the rings above and below. */
export const TargetRows = ({ rows, ...rest }: RowsProps) => {
  const alone = rows.length === 1;
  const column = rows.some((r) => tookOf(r, rest.rolled?.parts ?? [], alone ? rest.rolled?.total ?? null : null) !== null);
  return (
    <div data-targets="">
      {rows.map((row, i) => (
        <div key={row.key}>
          {i > 0 && <div data-target-line="" className="ml-[calc(var(--row-ring)+var(--row-lead-gap))] border-t border-ink/12" />}
          <TargetRow row={row} alone={alone} column={column} {...rest} />
        </div>
      ))}
    </div>
  );
};

// ---- the log ----

function Surface({ act, dice, wordIn }: { act: Act; dice: DiceMode; wordIn: WordIn }) {
  const always = dice === 'open';
  const { item, rows } = act;
  const event = item.kind === 'event' ? item : undefined;
  const attack = act.kind === 'attack';
  const result = !event && !act.noTarget;
  const rolled: Rolled | null = act.rolled ? { total: act.rolled.total, parts: act.rolled.parts, heal: act.kind === 'heal', applied: isApplied(rows, act.rolled.total) }
    : result && act.total !== null ? { total: act.total, parts: [], dice: true } : null;
  const facts = act.head && act.kind === 'cast' ? saveFacts(act.head)
    : attack && act.total !== null ? partsOf([attackFacts(act.total, rows.length === 1 ? rows[0].ac : null, rollMode(act.roll?.breakdown)), act.noTarget && 'No target']) : null;
  const head = (open?: boolean) => (
    <ActionHead
      deed={[<span key="what" className="text-ink"><DeedIcon act={act} die={16} className={cn('mr-1.5 inline-block size-4', ICON_ON_CAPS_16)} /><DeedName act={act} mode={!attack} /></span>, act.head?.spell?.level]}
      facts={facts && (attack ? <div className="parts-line">{facts}</div> : facts)} rolled={rolled} open={open}
    />
  );
  const opens = act.roll ?? act.rolled?.roll;
  return (
    <div data-act={act.key} className="rounded-xl bg-surface px-4 py-1 max-lg:bg-canvas">
      {opens ? (
        <Press label={`${act.who.realName ?? act.who.name}, ${act.what}`} always={always} /* The hairline under the dice lies outside the hover fill. */ className="py-3 has-[[data-dice-line]]:mb-3">
          {(open) => <>{head(open)}{open && <div {...(rows.length > 0 && { 'data-dice-line': '' })} className={cn('pt-4', rows.length > 0 && 'pb-1 after:absolute after:inset-x-0 after:-bottom-3 after:border-b after:border-ink/12')}><DeedDice roll={act.roll} rollKind={attack ? 'attack' : 'check'} rolled={act.rolled && { ...act.rolled, heal: act.kind === 'heal' }} event={event} /></div>}</>}
        </Press>
      ) : <div className="py-3">{head()}</div>}
      {event && rows.length > 0 && <div className="-mt-2"><TargetRows rows={rows} stage={event.event.stage} rolled={act.rolled} rolls={event.rolls} attack={attack} wordIn={wordIn} always={always} ringOf={(row) => <Token creature={row.creature} />} /></div>}
    </div>
  );
}

/** A turn: whose it is, then its deeds, 8 px apart; 24 px, a hairline, 24 px to the next. */
export function BlocksF({ run, dice, now, first: topOfRound, wordIn }: { run: Run; dice: DiceMode; now: boolean; first: boolean; wordIn: WordIn }) {
  return actorBlocks(run).map((acts, i) => {
    const turn = acts[0].own ? run.turn : null;
    const top = topOfRound && i === 0;
    return (
      <div key={acts[0].key} data-entry={acts.map((a) => a.key).join(' ')} data-row="" className={cn('pb-6', top ? 'pt-4' : 'border-t border-ink/12 pt-6')}>
        <div data-turn="" className="mb-3"><DeedHead ring={<Token creature={acts[0].who} />} title={<>{turn ? <TurnName turn={turn} /> : <Name creature={acts[0].who} />}<Time at={acts[0].time} now={now} /></>} /></div>
        <div className="flex flex-col gap-u8">{acts.map((act) => <Surface key={act.key} act={act} dice={dice} wordIn={wordIn} />)}</div>
      </div>
    );
  });
}
