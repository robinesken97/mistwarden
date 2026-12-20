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

import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { ChevronDown, Dices, Heart, Sword } from 'lucide-react';
import { abilityOf, d20Parts } from '@/components/campaign/combat/EventLog';
import { Formula, ModeMark, RolledBoxes } from '@/components/campaign/DiceResult';
import AbilityWord, { ICON_ON_CAPS_14 } from '@/components/ui/AbilityWord';
import ConsequenceMark, { CONSEQUENCE_MARKS, type MarkKind } from '@/components/ui/ConsequenceMark';
import DamageTypeIcon from '@/components/ui/DamageTypeIcon';
import DcPart, { ICON_ON_CAPS_16 } from '@/components/ui/DcPart';
import DieBox, { DieRow } from '@/components/ui/DieBox';
import DiceFold, { FOLD_AT } from '@/components/ui/DiceFold';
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
import type { DamageType } from '@/utils/rules/effects/model';
import type { HitPart } from '@/utils/rules/effects/res';
import { SOURCES, SPLITS, type DiceSource, type TypeTook } from './data';
import { OutcomeMark, outcomeLook, widestOutcome } from './outcome';
import type { DiceMode } from './forms';
import { actorBlocks, Token } from './FormN';
import type { Act, Run } from './model';
import { CAP, DeedIcon, DeedName, DiceLine, Name, NAME_FIRST, partsOf, Time, TurnName } from './parts';
import Press from './Press';
import { DeedHead } from './TargetLine';

/** Where the damage's type stands in words: under the head's number alone, or (?word=rows, for comparison) under every row's too. */
export type WordIn = 'head' | 'rows';

/** ?target=head: an attack on one creature keeps its damage in the head (today's look); else it stands in the creature's row, behind the column's hairline. */
export const loneInRow = () => (typeof window === 'undefined' ? true : new URLSearchParams(window.location.search).get('target') !== 'head');

/**
 * The marks a row shows beside its number. Immune stands alone (0 and its sign); a resistance and a vulnerability that met cancel out; half goes where the
 * outcome column already says why (a made save), so only a half the row does not explain otherwise stays (Evasion on a failed save, a half on a miss).
 * The draft's own filter: combatEventRows damageMarks feeds the live log and is not touched.
 */
export function shownMarks(row: CombatTargetRow): MarkKind[] {
  const marks = row.damage?.marks ?? [];
  if (marks.includes('immunity')) return ['immunity'];
  const cancelled = marks.includes('resistance') && marks.includes('vulnerability');
  return marks.filter((m) => !(m === 'half' && row.outcome === 'success') && !(cancelled && (m === 'resistance' || m === 'vulnerability')));
}

/** A number of the column has its symbol left of it: one type, healing, a plain roll. Several types stand under the number instead. */
export const leftSymbol = (parts: readonly HitPart[] = [], heal = false, dice = false) => heal || dice || parts.filter((p) => p.type).length === 1;

/**
 * The measures of ONE entry (an action or a card): its longest number (the box fits it at the head's 20 px, so the figure ends on the card's right line), the room
 * for its own marks (0, 1 or 2) and whether any number has a symbol left of it. Nothing is reserved list-wide.
 */
export const entryVars = (digits: number, marks: number, sym: boolean): CSSProperties => ({ '--num': `${Math.max(1, digits) * 0.8}rem`, '--marks': `${marks * 1.125}rem`, '--sym': sym ? '1.25rem' : '0rem' } as CSSProperties);
/** The list's measures. `digits`: the entry's longest number. `rows`: its rows, for the marks' room and the outcome column (as wide as the longest word of the look chosen, list-wide). `own`: the player's card, whose rows also say "Your save". */
export const figureVars = (digits: number, rows: readonly CombatTargetRow[] = [], own = false, sym = true): CSSProperties => ({
  '--row-ring': '2rem', '--row-tb': '2rem', '--row-l2': '.75rem', '--row-lead-gap': '.5rem',
  ...entryVars(digits, Math.max(0, ...rows.map((r) => shownMarks(r).length)), sym),
  '--outcome-widest': `"${widestOutcome(outcomeLook(), rows, own)}"`,
} as CSSProperties);

const SMALL = cn('text-sm leading-5 whitespace-nowrap', CAP);
/** A mark's tap area: 44 px high, as wide as its own pitch (16 and the 2 px gap), so two marks side by side split the room at the middle. */
const MARK_AREA = 'after:absolute after:top-1/2 after:left-1/2 after:h-11 after:w-[calc(100%+2px)] after:-translate-1/2 after:content-[""]';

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
  /** Under the number, part of the same group: its type ("fire"), one type or healing only. */
  word?: string | null;
  /** In the number's place: a card's "Roll the save". */
  children?: ReactNode;
}
/**
 * One number of the damage column. One type: its symbol left of the number and its word under both. Several: the sum alone and the types' symbols under it, no words.
 * Every number of an entry stands on one line (its centre), the head's big one too; with no marks it ends on the right line.
 */
export function Figure({ value, big = false, parts = [], heal = false, dice = false, marks = [], applied = true, tip, word, children }: FigureProps) {
  const types = parts.flatMap((p) => (p.type ? [p.type] : []));
  const many = value !== null && types.length > 1;
  const left = !many && (heal || dice || (value !== null && types.length > 0));
  const number = value !== null && <span data-number="" data-applied={applied ? '' : undefined} className={cn(big ? 'text-xl leading-6' : 'text-base leading-5', 'lining-nums', CAP, cn(applied ? (big ? 'font-extrabold' : 'font-bold') : 'font-normal', heal ? 'text-success-ink' : 'text-ink'))}>{value}</span>;
  return (
    <span data-figure="" className="grid shrink-0 grid-cols-[var(--sym,1.25rem)_var(--num)_var(--marks,0rem)] grid-rows-[1rem] items-center gap-y-u12">
      <span data-symbols="" className={cn('col-start-1 row-start-1 mr-u4 flex w-4 justify-end', !left && 'hidden')}>
        {heal && <Heart aria-hidden="true" className="size-4 text-success-ink" strokeWidth={2} />}
        {dice && <Dices aria-hidden="true" className="size-4 text-ink-muted" strokeWidth={1.8} />}
        {value !== null && !many && types.map((t) => <DamageTypeIcon key={t} type={t} size={16} named />)}
      </span>
      <span className="col-start-2 row-start-1 -mx-1 flex justify-center">{children ?? (tip && number ? <Tooltip content={tip} side="bottom" tap>{number}</Tooltip> : number)}</span>
      <span className={cn('col-start-3 row-start-1 flex items-center gap-0.5', marks.length > 0 && 'ml-0.5')}>{marks.map((m) => <ConsequenceMark key={m} kind={m} className={MARK_AREA} />)}</span>
      {many && <Under centred sign={types.join()}><span className="flex items-center gap-u4">{types.map((t) => <DamageTypeIcon key={t} type={t} size={16} named />)}</span></Under>}
      {!many && value !== null && word && <Under sign={word}><span className={cn(SMALL, 'text-ink-muted')}>{word}</span></Under>}
    </span>
  );
}
/**
 * The line under a figure, laid by what stands there: its word on the middle of the symbol and the number as one group (the number's box is wider than its
 * digits, so no fixed offset is right for one digit and for two), the types' symbols on the number's own middle; either kept off the card's edge.
 */
function Under({ centred = false, sign, children }: { /** On the number's middle, not on symbol and number. */ centred?: boolean; /** What is drawn, so a change lays it again. */ sign: string; children: ReactNode }) {
  const box = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = box.current;
    const fig = el?.closest<HTMLElement>('[data-figure]');
    if (!fig || !el) return undefined;
    const lay = () => {
      const number = fig.querySelector('[data-number]')?.getBoundingClientRect();
      if (!number) return;
      const f = fig.getBoundingClientRect();
      const symbol = fig.querySelector('[data-symbols] > *')?.getBoundingClientRect();
      const middle = centred || !symbol ? number.left + number.width / 2 : (symbol.left + number.right) / 2;
      const width = el.getBoundingClientRect().width;
      // A long word may reach 7 px past the figure's line (the card keeps 16 px of padding); further it is held back.
      el.style.left = `${Math.min(middle - width / 2, f.right + 7 - width) - f.left}px`;
    };
    lay();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const seen = new ResizeObserver(lay);
    seen.observe(fig);
    seen.observe(el);
    void document.fonts?.ready.then(lay);
    return () => seen.disconnect();
  }, [centred, sign]);
  return <span data-under="" data-type-word={centred ? undefined : ''} data-type-symbols={centred ? '' : undefined} className={cn('relative col-[1/-1] row-start-2 block', centred ? 'h-4' : 'h-5')}><span ref={box} className="absolute top-0 left-0 block w-max">{children}</span></span>;
}
/** "fire" for one type, "healing"; null for several (their symbols stand under the number) or none. */
const typeWord = (parts: readonly HitPart[], heal: boolean) => {
  if (heal) return 'healing';
  const types = parts.flatMap((p) => (p.type ? [p.type] : []));
  return types.length === 1 ? types[0] : null;
};

// ---- the head of a deed ----

/** The number the head carries: what was rolled, or a check's total. */
export interface Rolled { total: number; parts: readonly HitPart[]; heal?: boolean; dice?: boolean; applied?: boolean }

/** The head's chevron: it opens the dice. */
export const HeadChevron = ({ open }: { open: boolean }) => <>{'\u00a0'}<ChevronDown data-opens="" aria-hidden="true" strokeWidth={2} className={cn('ml-0.5 inline-block size-4 text-ink-muted transition-transform', ICON_ON_CAPS_16, open && 'rotate-180')} /></>;

/**
 * What was done over what it is against; at the right the figure, its word (or its types' symbols) under it, ONE group however many lines the left side has.
 * `open` undefined: there are no dice to open. `glued`: the caller has put the chevron behind the last word itself (DeedName's `tail`), so it never stands alone on a line.
 */
export function ActionHead({ deed, facts, rolled, open, glued = false, ring, note }: { /** The parts of the first line. */ deed: ReactNode[]; facts?: ReactNode; rolled?: Rolled | null; open?: boolean; glued?: boolean; /** A card: who acts, beside the lines. */ ring?: ReactNode; note?: ReactNode }) {
  const parts = deed.filter(Boolean);
  const chevron = open !== undefined && !glued && <HeadChevron open={open} />;
  return (
    <div data-action-head="" className="flex items-center gap-(--row-lead-gap)">
      {ring && <span className="flex size-(--row-ring) shrink-0">{ring}</span>}
      <div className="flex min-w-0 flex-1 items-start gap-x-u12">
        <div className="flex min-w-0 flex-1 flex-col gap-y-u12">
          {/* 24 px with a figure beside it: its number stands on the middle of the first line, however many lines the parts take. */}
          <div data-head-line="" className={cn('parts-line min-w-0 text-sm leading-5', NAME_FIRST, rolled && 'py-0.5')}>{partsOf(parts.map((p, i) => (i === parts.length - 1 ? <span key="last">{p}{chevron}</span> : p)))}</div>
          {facts && <div data-facts="" className={cn('min-w-0 text-sm leading-5 text-ink-muted lining-nums', CAP)}>{facts}</div>}
          {note && <div className={cn('text-sm leading-5 text-ink-muted', CAP)}>{note}</div>}
        </div>
        {rolled && <div data-head-figure="" className="shrink-0"><Figure big value={rolled.total} parts={rolled.parts} heal={rolled.heal} dice={rolled.dice} applied={rolled.applied} word={typeWord(rolled.parts, rolled.heal === true)} /></div>}
      </div>
    </div>
  );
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
function SourceRow({ symbol, label, boxes, formula, figure }: { symbol?: ReactNode; label: string; boxes?: ReactNode; formula?: ReactNode; figure: FigureProps }) {
  return (
    <div data-source="" className="flex items-center gap-x-u12 border-t border-ink/12 py-3 first:border-t-0 first:pt-0 last:pb-0">
      <div className="flex min-w-0 flex-1 flex-col gap-y-u12">
        <span className={cn('text-base leading-5 text-ink', CAP)}>{symbol}<What>{label}</What></span>
        {boxes && <div className="flex flex-wrap items-center gap-x-u12 gap-y-u12">{boxes}<span className={cn(SMALL, 'text-ink-muted lining-nums')}>{formula}</span></div>}
      </div>
      <Figure {...figure} />
    </div>
  );
}

export interface DeedDiceProps { roll: DiceRolledEvent | null; rollKind: RollKind; rolled: { total: number; parts: readonly HitPart[]; roll: DiceRolledEvent | null; heal: boolean } | null; event?: { event: CombatEventSent; rolls: readonly DiceRolledEvent[] } }
const sentence = (word: string) => word[0].toUpperCase() + word.slice(1);
/** One damage type's line when the roll has several: its sources' dice together, and what they came to. */
interface TypeLine { type: DamageType; expression: string; faces: number[]; sum: number }
/** The dice boxes of a line, folded where there are many (a Meteor Swarm's twenty). */
const BoxesOf = ({ faces }: { faces: readonly number[] }) => {
  const boxes = <DieRow>{faces.map((f, i) => <DieBox key={i} className="border border-ink/20">{f}</DieBox>)}</DieRow>;
  return faces.length > FOLD_AT ? <DiceFold count={faces.length} face={null}>{boxes}</DiceFold> : boxes;
};
/**
 * Every die of a deed. One roll of one source: its boxes and formula, the head says the rest. Several sources of ONE type: a row each, with its sum.
 * Several TYPES: one line per type (symbol, word, its dice with the formula, its amount on the damage column), a thin line, then the sum.
 */
export function DeedDice({ roll, rollKind, rolled, event }: DeedDiceProps) {
  const damage = rolled?.roll ?? null;
  const byType = event && eventDamageDice(event.event, event.rolls);
  // The sources by name where they are known, else a source per damage type.
  const named: readonly DiceSource[] | undefined = (damage?.id ? SOURCES[damage.id] : undefined)
    ?? (byType && byType.lines.length > 1 ? byType.lines.map((l) => ({ name: l.type ? l.type[0].toUpperCase() + l.type.slice(1) : 'Damage', symbol: null, type: l.type, expression: l.expression, faces: l.faces, sum: l.sum ?? 0 })) : undefined);
  const types = [...new Set(rolled?.parts.flatMap((p) => (p.type ? [p.type] : [])))];
  if (damage && !rolled?.heal && types.length > 1 && named) {
    const lines = types.flatMap((type): TypeLine[] => {
      const own = named.filter((s) => s.type === type);
      return own.length === 0 ? [] : [{ type, expression: own.map((s) => s.expression).join(' + '), faces: own.flatMap((s) => s.faces), sum: own.reduce((n, s) => n + s.sum, 0) }];
    });
    return (
      <div data-dice="" data-types="" className="border-t border-ink/12 pt-4">
        {roll && <SourceRow symbol={<DieIcon face={20} size={16} className={cn('mr-1.5 inline-block', ICON_ON_CAPS_16)} />} label="To hit" boxes={<RolledBoxes roll={roll} kind={rollKind} />} formula={<Formula text={displayExpression(roll.expression, roll.breakdown)} />} figure={{ value: roll.result }} />}
        {lines.map((l) => (
          <SourceRow key={l.type} symbol={<DamageTypeIcon type={l.type} size={16} named className={cn('mr-1.5 inline-block align-baseline', ICON_ON_CAPS_16)} />} label={sentence(l.type)} boxes={<BoxesOf faces={l.faces} />} formula={<Formula text={l.expression.replace(/\s*\+\s*/g, ' + ')} />} figure={{ value: l.sum }} />
        ))}
        <SourceRow label="Total" figure={{ value: lines.reduce((n, l) => n + l.sum, 0) }} />
      </div>
    );
  }
  // The type in words tells two sources apart; one type for all stands in the head.
  const worded = new Set(named?.map((s) => s.type)).size > 1;
  const several = (roll ? 1 : 0) + (damage ? named?.length ?? 1 : 0) > 1;
  if (!several) return <div data-dice="">{roll && <DiceLine roll={roll} kind={rollKind} />}{damage && <DiceLine roll={damage} kind={rolled?.heal ? 'heal' : 'damage'} />}</div>;
  return (
    <div data-dice="" className="border-t border-ink/12 pt-4">
      {roll && <SourceRow symbol={<DieIcon face={20} size={16} className={cn('mr-1.5 inline-block', ICON_ON_CAPS_16)} />} label="To hit" boxes={<RolledBoxes roll={roll} kind={rollKind} />} formula={<Formula text={displayExpression(roll.expression, roll.breakdown)} />} figure={{ value: roll.result }} />}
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

/** What a creature took or got; null where the viewer is not sent it, or where the head's number is the very same (`rolled`, a lone target's). `lone`: the number stands in this row (the head has none), so it is always said, a player's muted as the rolled sum. */
function tookOf(row: CombatTargetRow, headParts: readonly HitPart[], rolled: number | null, lone = false, split?: readonly TypeTook[]): FigureProps | null {
  const { damage, heal } = row;
  // Under a row's number only the types that differ from the head's: the types that really hurt it, where its defenses took one away.
  const real = split?.filter((l) => l.amount > 0).map((l): HitPart => ({ amount: l.amount, type: l.type }));
  const parts = lone || headParts.filter((p) => p.type).length < 2 ? headParts : real && real.length !== headParts.length ? real : [];
  if (heal?.amount != null) return !lone && heal.amount === rolled ? null : { value: heal.amount, heal: true, applied: heal.applied };
  if (damage?.amount == null) return lone && damage && rolled !== null ? { value: rolled, parts, applied: false, tip: `${rolled} rolled.` } : null;
  const marks = shownMarks(row);
  if (!lone && damage.amount === rolled && marks.length === 0) return null;
  return { value: damage.amount, parts, marks, applied: damage.applied, tip: damage.changed ? `${damage.rolled} rolled.` : undefined };
}
/** The steps in words, for the opened row: what each defense did. */
const stepsOf = (row: CombatTargetRow) => (row.damage?.marks ?? []).map((m): [MarkKind, string] => [m, m === 'half' ? (row.outcome === 'success' ? 'Save made, half' : 'Half') : m === 'resistance' ? 'Resistant, half' : CONSEQUENCE_MARKS[m].word]);

export interface RowsProps {
  rows: readonly CombatTargetRow[];
  stage: CombatEventStage;
  rolled: { total: number; parts: readonly HitPart[] } | null;
  rolls: readonly DiceRolledEvent[];
  /** The number is the attacker's and stands in the head. */
  attack: boolean;
  wordIn?: WordIn;
  always?: boolean;
  /** One creature: its number stands here, big, behind the hairline, and the head has none. */
  lone?: boolean;
  /** What a creature took per type where its types were treated differently (NOT sent today): the opened row says it. */
  splitOf?: (row: CombatTargetRow) => readonly TypeTook[] | undefined;
  ringOf: (row: CombatTargetRow) => ReactNode;
  /** A card's control in the damage column of a row that still waits. */
  actionOf?: (row: CombatTargetRow) => ReactNode;
  /** The player's own card: the outcome's word and the line under the name. */
  own?: { word: ReactNode; line: ReactNode };
}

/** What a split says, one line per type: symbol and word, its amount on the damage column with its mark beside it. */
function SplitLines({ lines }: { lines: readonly TypeTook[] }) {
  return (
    <div data-split="" className="flex flex-col gap-y-u12 pt-3">
      {lines.map((l) => (
        <div key={l.type} className="flex items-center gap-x-u12">
          <span className={cn('min-w-0 flex-1 text-sm leading-5 text-ink-muted', CAP)}><DamageTypeIcon type={l.type} size={16} named className={cn('mr-1.5 inline-block', ICON_ON_CAPS_16)} />{sentence(l.type)}</span>
          <Figure value={l.amount} marks={l.marks} />
        </div>
      ))}
    </div>
  );
}

function TargetRow({ row, stage, rolled, rolls, attack, wordIn = 'head', always = false, lone = false, splitOf, ringOf, actionOf, own, alone, column, slot }: Omit<RowsProps, 'rows'> & { row: CombatTargetRow; alone: boolean; /** The damage column has an entry in some row of the deed, or may have (a hit, a miss): its hairline stands in every row. */ column: boolean; /** The cell of the column is drawn at all. */ slot: boolean }) {
  const roll = attack || !row.roll ? undefined : rolls.find((r) => r.id === row.roll?.rollId);
  const dice = attack || !row.roll ? null : roll ? <DiceLine roll={roll} kind="save" /> : d20Parts(row.roll, rolls, 'save').dice;
  const states = own ? [own.line] : statesOf(row, stage);
  const split = row.damage?.amount != null ? splitOf?.(row) : undefined;
  const took = tookOf(row, rolled?.parts ?? [], lone || alone ? rolled?.total ?? null : null, lone, split);
  const word = took && (wordIn === 'rows' || lone) ? typeWord(took.parts ?? [], took.heal === true) : null;
  const look = outcomeLook();
  // A big number with its word under it hangs below the ring's line: the row keeps that room.
  const under = lone && took ? (word ? 'pb-6' : took.parts && took.parts.filter((p) => p.type).length > 1 ? 'pb-6 mb-2' : '') : '';
  const line = (
    <div data-target={row.key} className={cn('row row-lead row-flush', slot ? 'grid-cols-[var(--row-ring)_minmax(0,1fr)_auto_auto_auto]!' : 'grid-cols-[var(--row-ring)_minmax(0,1fr)_auto]!')}>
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
      {slot && (
        <>
          {/* The damage column's own hairline, as tall as the row (the ring's height, the text block's); in every row of a deed that has an entry in the column, those without one (Waiting, the DM's call, a Miss) too, so it reads as the column's edge and not as a mark of its figures. */}
          <span aria-hidden="true" data-column-line={column ? '' : undefined} className={cn('w-px self-stretch', column && 'bg-ink/12')} />
          <span className="row-trail -my-2 gap-0!">
            {lone && took ? <span className="flex h-8 items-start"><span className="mt-2"><Figure big {...took} word={word} /></span></span>
              : <span className="flex"><Figure {...(took ?? { value: null })} word={word}>{actionOf?.(row) || undefined}</Figure></span>}
          </span>
        </>
      )}
    </div>
  );
  const open = (visible: boolean) => visible && (
    <div className="pl-[calc(var(--row-ring)+var(--row-lead-gap))]" data-row-dice="">
      <div className="flex flex-wrap items-center gap-x-u12 gap-y-u12 pt-3">{dice}{stepsOf(row).map(([m, words]) => <span key={m} className={cn(SMALL, 'text-ink-muted')}><ElementIcon name={CONSEQUENCE_MARKS[m].icon} size={14} className={cn('mr-1 inline-block', ICON_ON_CAPS_14)} />{words}</span>)}</div>
      {split && <SplitLines lines={split} />}
    </div>
  );
  if (!dice && !split) return <div className={cn('py-3', under)}>{line}</div>;
  return (
    <Press label={row.creature.realName ?? row.creature.name} always={always} className={cn('py-3', under)}>
      {(isOpen) => <>{line}{open(isOpen)}</>}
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
  const lone = rest.lone === true;
  const total = alone || lone ? rest.rolled?.total ?? null : null;
  const column = lone || rows.some((r) => tookOf(r, rest.rolled?.parts ?? [], total, lone, rest.splitOf?.(r)) !== null);
  const slot = column || rows.some((r) => rest.actionOf?.(r));
  return (
    <div data-targets="">
      {rows.map((row, i) => (
        <div key={row.key}>
          {i > 0 && <div data-target-line="" className="ml-[calc(var(--row-ring)+var(--row-lead-gap))] border-t border-ink/12" />}
          <TargetRow row={row} alone={alone} column={column} slot={slot} {...rest} />
        </div>
      ))}
    </div>
  );
};

// ---- the log ----

/** The longest number an entry has, in digits, and whether any of its numbers has a symbol left of it. */
function measures(act: Act, lone: boolean, headFigure: boolean, splitOf: (row: CombatTargetRow) => readonly TypeTook[] | undefined): { digits: number; marks: number; sym: boolean } {
  const { rows } = act;
  const alone = rows.length === 1;
  const took = rows.map((r) => tookOf(r, act.rolled?.parts ?? [], lone || alone ? act.rolled?.total ?? null : null, lone, splitOf(r)));
  const numbers = [...(headFigure ? [act.rolled?.total ?? act.total ?? 0] : []), ...took.map((t) => t?.value ?? 0)];
  const figures = [...(headFigure ? [{ parts: act.rolled?.parts ?? [], heal: act.kind === 'heal', dice: act.rolled == null }] : []), ...took.flatMap((t) => (t ? [{ parts: t.parts ?? [], heal: t.heal === true, dice: false }] : []))];
  return { digits: Math.max(1, ...numbers.map((n) => String(n).length)), marks: Math.max(0, ...rows.map((r) => shownMarks(r).length)), sym: figures.some((f) => leftSymbol(f.parts, f.heal, f.dice)) };
}

function Surface({ act, dice, wordIn }: { act: Act; dice: DiceMode; wordIn: WordIn }) {
  const always = dice === 'open';
  const { item, rows } = act;
  const event = item.kind === 'event' ? item : undefined;
  const attack = act.kind === 'attack';
  const result = !event && !act.noTarget;
  // One creature met it: the number stands in that creature's row, the head says who, what and against what.
  const lone = loneInRow() && event !== undefined && rows.length === 1 && (act.rolled !== null || attack);
  const rolled: Rolled | null = lone ? null : act.rolled ? { total: act.rolled.total, parts: act.rolled.parts, heal: act.kind === 'heal', applied: isApplied(rows, act.rolled.total) }
    : result && act.total !== null ? { total: act.total, parts: [], dice: true } : null;
  const facts = act.head && act.kind === 'cast' ? saveFacts(act.head)
    : attack && act.total !== null ? partsOf([attackFacts(act.total, rows.length === 1 ? rows[0].ac : null, rollMode(act.roll?.breakdown)), act.noTarget && 'No target']) : null;
  const level = act.head?.spell?.level;
  const head = (open?: boolean) => (
    <ActionHead
      deed={[<span key="what" className="text-ink"><DeedIcon act={act} die={16} className={cn('mr-1.5 inline-block size-4', ICON_ON_CAPS_16)} /><DeedName act={act} mode={!attack} tail={!level && open !== undefined ? <HeadChevron open={open} /> : undefined} /></span>, level]}
      facts={facts && (attack ? <div className="parts-line">{facts}</div> : facts)} rolled={rolled} open={open} glued={!level}
    />
  );
  const opens = act.roll ?? act.rolled?.roll;
  const splitOf = (row: CombatTargetRow) => (event ? SPLITS[event.event.id]?.[row.creature.tokenId ?? ''] : undefined);
  const m = measures(act, lone, rolled !== null, splitOf);
  return (
    <div data-act={act.key} style={entryVars(m.digits, m.marks, m.sym)} className="group/entry rounded-xl bg-surface px-4 py-1 max-lg:bg-canvas">
      {opens ? (
        <Press label={`${act.who.realName ?? act.who.name}, ${act.what}`} always={always} /* The hairline under the dice lies outside the hover fill. */ className="py-3 has-[[data-dice-line]]:mb-3">
          {(open) => <>{head(open)}{open && <div {...(rows.length > 0 && { 'data-dice-line': '' })} className={cn('pt-4', rows.length > 0 && 'pb-1 after:absolute after:inset-x-0 after:-bottom-3 after:border-b after:border-ink/12')}><DeedDice roll={act.roll} rollKind={attack ? 'attack' : 'check'} rolled={act.rolled && { ...act.rolled, heal: act.kind === 'heal' }} event={event} /></div>}</>}
        </Press>
      ) : <div className="py-3">{head()}</div>}
      {/* Between the head and the first creature: 16 px of ink above and below. Opened, the line under the dice stands in its place. */}
      {event && rows.length > 0 && <div data-head-rule="" className="my-1 border-t border-ink/12 group-has-[[data-dice-line]]/entry:hidden" />}
      {event && rows.length > 0 && <TargetRows rows={rows} stage={event.event.stage} rolled={act.rolled} rolls={event.rolls} attack={attack} wordIn={wordIn} always={always} lone={lone} splitOf={splitOf} ringOf={(row) => <Token creature={row.creature} />} />}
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
