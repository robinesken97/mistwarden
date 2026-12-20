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

import { useLayoutEffect, useRef, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { Blend, ChevronDown, Dices, Heart, Minus, Sword } from 'lucide-react';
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
import { OutcomeMark, outcomeFor, outcomeLook, TAP_AREA, widestOutcome } from './outcome';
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

/** A defense that met one damage type of a row: its sign stands directly left of THAT type's symbol (never beside another's). */
export interface MarkPair { mark: Exclude<MarkKind, 'half'>; type: DamageType }
/** The sign of one type's defense: immune wins, a resistance and a vulnerability that met cancel out. */
const defenseOf = (marks: readonly string[]): MarkPair['mark'] | null => (marks.includes('immunity') ? 'immunity' : marks.includes('resistance') && marks.includes('vulnerability') ? null : marks.includes('resistance') ? 'resistance' : marks.includes('vulnerability') ? 'vulnerability' : null);
/** "Immune to fire." for a sign that stands by the symbol of its type. */
const markTip = (kind: MarkKind, type: DamageType | undefined) => (type && kind !== 'half' ? `${{ resistance: 'Resistant to', immunity: 'Immune to', vulnerability: 'Vulnerable to' }[kind]} ${type}.` : undefined);

/** The damage types of a figure's parts, in order. */
const typesOf = (parts: readonly HitPart[]): DamageType[] => parts.flatMap((p) => (p.type ? [p.type] : []));
/** A number of the column has a symbol left of it: its type (two: one above the other), healing, a plain roll, and for three types or more one symbol for the sum. */
export const leftSymbol = (parts: readonly HitPart[] = [], heal = false, dice = false) => heal || dice || typesOf(parts).length > 0;
/** Two damage types: their symbols stand one above the other (round 12). */
const stackOf = (parts: readonly HitPart[] = [], heal = false) => (!heal && typesOf(parts).length === 2 ? typesOf(parts) : null);
/** A row's signs: those of a type that stands in the stack of two (alone, at its symbol's height) and the others (each with its own symbol beside it). */
const signsOf = (t: Took | null) => {
  const stack = t && t.value !== null ? stackOf(t.parts, t.heal === true) : null;
  const pairs = t?.pairs ?? [];
  return { stack, inStack: pairs.filter((p) => stack?.includes(p.type)), own: pairs.filter((p) => !stack?.includes(p.type)) };
};
const sumLabel = (types: readonly DamageType[]) => `${sentenceOf(`${types.slice(0, -1).join(', ')} and ${types[types.length - 1]}`)} damage.`;
const sentenceOf = (w: string) => w[0].toUpperCase() + w.slice(1);
/** The sum of three types or more as one muted symbol (Lucide Blend, the owner's choice 20.12.); its tooltip and its name list every type. Not a control. */
const SumSymbol = ({ types }: { types: readonly DamageType[] }) => {
  const label = sumLabel(types);
  return <Tooltip content={label} tap><Blend role="img" aria-label={label} strokeWidth={1.6} className="block size-4.5 shrink-0 text-ink-muted" /></Tooltip>;
};

// ---- the common lines of the damage column (round 13) ----
// The log has ONE hairline x for every entry with creatures: 12 px of ink left of the widest "symbol + two-figure number" group (FIG_MIN). It moves further
// left only in an entry that needs the room (a long word, a three-figure number with a symbol). The right cell has ONE axis: the middle of the INK of that
// group (AXIS, counted from the content's right line); a dash, a clock, a hand, a condition's symbol and its word stand on it. A word under a number is
// centred on the ink of ITS symbol and number. Measures in px at 16 px type, written in rem so the 125 % root scale carries them.
/** The empty edge left of a damage symbol's first ink in its 16 px slot (measured at 2x); the others stand at 1.5. */
const EDGE: Record<string, number> = { fire: 2.6, acid: 1.1, slashing: 1.1 };
const HEART_EDGE = 0.6;
const DICE_EDGE = 1.5;
/** The sum symbol (Blend, 18 px right-aligned in the 16 px slot): its ink starts 0.1 px inside the slot (measured at 2x). */
const SUM_EDGE = 0.1;
/** The empty edge of the canonical group: the sum symbol, the widest of the symbols (18 px in a 16 px slot), so no group is closer than 12 px to the common hairline. */
const CANON_EDGE = SUM_EDGE;
/** px: half the width of a bold figure's INK per digit (measured at 2x: two digits 10, one 5; the 9.6 px advance is wider than the ink, "1" narrower still). */
const INK_HALF = 5;
/** The typical symbol the axis is counted on (a stack of two, fire 2.6, the default 1.5): the dash, clock and hand stand under such a group's middle. */
const AXIS_EDGE = 2.5;
/** px: the empty edge left of a word's first letter, taken off its reach so the hairline has 12 px of INK to it. */
const WORD_EDGE = 1.3;
/** px: every group reaches this far left of its first ink, so the hairline (8 px and a 4 px margin, a token) stands 12 px of ink from the widest group, not 12.5. */
const LEAD_PAD = 0.5;
/** px from the right line: the ink of the canonical group, where the common hairline's 12 px start. A word whose ink reaches no further than this plus WORD_SLACK leaves the hairline where it is (8 px of ink to it). */
const COMMON_INK = (1.25 + 1.6) * 16 - CANON_EDGE;
/** px: 3.9 gives at least 7.5 px of ink between a word and the common hairline (the word's ink starts 0.6 beyond its reach). */
const WORD_SLACK = 3.9;
const edgeOfType = (t: DamageType) => EDGE[t] ?? 1.5;
/** px: the empty edge left of the first ink of a figure's symbol; null where it has none (healing, a plain roll, one type, a stack of two: 14 px icons right-aligned, a sum). */
export function symbolEdge(types: readonly DamageType[], heal: boolean, dice: boolean, stackSize = 14): number | null {
  if (heal) return HEART_EDGE;
  if (dice) return DICE_EDGE;
  if (types.length === 0) return null;
  if (types.length === 2) return 16 - stackSize + Math.min(...types.map(edgeOfType)) * stackSize / 16;
  return types.length > 2 ? SUM_EDGE : edgeOfType(types[0]);
}
/** rem: the axis of the right cell, from the right line: the middle of the INK of the canonical group (symbol, two figures), as Figure's `--c` works it out for a figure. */
export const AXIS = (1.25 + 1.6 - AXIS_EDGE / 16 + 0.8 - 2 * INK_HALF / 16) / 2;
/** rem: the narrowest column of the damage figure: the canonical group, less its empty edge. */
export const FIG_MIN = `${1.25 + 1.6 - (CANON_EDGE + LEAD_PAD) / 16}rem`;

/**
 * The measures of ONE entry (an action or a card). The log has ONE number line: the centre of every number, counted from the content's right line, is the
 * centre of a box two digits wide at the head's 20 px (1.6 rem), so a two-digit figure of the head ends on the right line. A wider number keeps its centre and
 * hangs out on both sides, but at most 8 px past the line, else its box (and with it the entry's whole column) moves left (`--num-mr`). A word under a number is centred
 * on symbol and number as ONE group (Figure). A longer one moves left until it ends 8 px past the line.
 * Left of the number: its symbol (`--sym`, if any number of the entry has one; two types one above the other, three or more one symbol for the sum). Left of the hairline, between the outcome and it: the signs' column (`--signs-w`, only where
 * a target of the entry has a sign; none, no room). The word's sizer makes the column (and so the hairline) as wide as the entry's widest content, which stands 12 px from the
 * hairline. Nothing is reserved list-wide.
 */
export const entryVars = (digits: number, marks: number, sym: boolean, pairs = 0, lineMarks = 0): CSSProperties => {
  const num = Math.max(1.6, digits * 0.8);
  const over = Math.min(0.5, (num - 1.6) / 2);
  const centre = num / 2 - over;
  // The signs' column (left of the hairline): marks 16 px with 2 px between, pairs (sign, 4 px, symbol) 36 px with 8 px between; stacked (--signs-w1) in a narrow list.
  const markW = marks > 0 ? marks * 1.125 - 0.125 : 0;
  const gap = marks > 0 && pairs > 0 ? 0.5 : 0;
  return {
    '--num': `${num}rem`, '--num-mr': `${-over}rem`, '--num-c': `${centre}rem`, '--sym': sym ? '1.25rem' : '0rem',
    '--signs-w': `${markW + gap + (pairs > 0 ? pairs * 2.25 + (pairs - 1) * 0.5 : 0)}rem`, '--signs-w1': `${pairs > 0 ? 2.25 : markW}rem`,
    '--marks': `${Math.max(marks, lineMarks) > 0 ? Math.max(marks, lineMarks) * 1.125 + 0.125 : 0}rem`,
    // 12 px of ink from the hairline to the widest group: the grid's 8 px and this; each group carries its own empty edge as a negative margin (Figure).
    '--fig-pl': '0.25rem',
  } as CSSProperties;
};
/** The list's measures. `digits`: the entry's longest number. `rows`: its rows, for the signs' room and the outcome column (as wide as the longest word of the look chosen, list-wide). `own`: the player's card, whose rows also say "Your save". */
export const figureVars = (digits: number, rows: readonly CombatTargetRow[] = [], own = false, sym = true): CSSProperties => ({
  '--row-ring': '2rem', '--row-tb': '2rem', '--row-l2': '.75rem', '--row-lead-gap': '.5rem',
  ...entryVars(digits, Math.max(0, ...rows.map((r) => shownMarks(r).length)), sym),
  '--outcome-widest': `"${widestOutcome(outcomeLook(), rows, own)}"`,
} as CSSProperties);

const SMALL = cn('text-sm leading-5 whitespace-nowrap', CAP);
/** A mark's tap area: 44 px high, as wide as its own pitch (16 and the 2 px gap), so two marks side by side split the room at the middle. */
/** The same for a sign stacked over another one (a narrow list): 16 px, the pitch of the pair, so the two never share a tap; side by side it is 44 again. */
const PAIR_AREA = 'after:absolute after:top-1/2 after:left-1/2 after:h-4 after:w-[calc(100%+2px)] after:-translate-1/2 after:content-[""] @min-[28rem]:after:h-11';
/** The same for a sign beside one of two stacked symbols: 16 px, so the two never share a tap. */
const STACK_AREA = 'after:absolute after:top-1/2 after:left-1/2 after:h-4 after:w-[calc(100%+2px)] after:-translate-1/2 after:content-[""]';
const MARK_AREA = 'after:absolute after:top-1/2 after:left-1/2 after:h-11 after:w-[calc(100%+2px)] after:-translate-1/2 after:content-[""]';

/** What a target's row says of its number: the figure's props, and the signs that stand left of the hairline. */
export type Took = FigureProps & { pairs?: readonly MarkPair[] };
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
  /** The room of the entry's marks (`--marks`) stands left of the symbol, also where this figure has none: the opened row's lines, whose marks share one x. */
  room?: boolean;
  /** In the number's place, centred on the AXIS of the right cell (a muted dash, a condition's symbol, a clock, a hand): nothing happened to a number. */
  inNumber?: ReactNode;
  /** Kept as a state (data-applied); the weight is the same before and after (round 9). */
  applied?: boolean;
  tip?: string;
  /** Under the number, part of the same group: its type ("fire"), one type or healing only. */
  word?: string | null;
  /** In the number's place: a card's "Roll the save". */
  children?: ReactNode;
  /** Two types: the size of the two symbols standing one above the other (px). 14 in a row (two of them and the 4 px between fit the ring's 32), 16 in a head (two lines tall). */
  stackSize?: number;
}
/** What stands under a number: 12 px of ink between the number's line (the 16 px line of symbol and number) and the capitals of the word. A box whose middle is the word's (`--c`, from the right line; it ends on the line, its own width is taken off again by the negative margin): the sizer makes the column as wide as the word needs. Its height is the 10 px of the capitals (a whole number: the trimmed text is 9.86 and a fractional row height shifts everything below by a fraction, which Chromium snaps to a whole pixel on one element and not on the next). */
const UNDER = 'col-start-1 row-start-2 mt-u12 -ml-[calc(2*var(--c))] flex h-2.5 w-[calc(2*var(--c))] items-center justify-center';
/** A word reaching more than 8 px past the right line moves left, with its symbol and number (`--shift`, TargetRows measures it; where nothing did, the word alone: `50%` is half of it). */
const SHIFT = { translate: 'calc(-1 * var(--shift, max(0px, 50% - var(--c) - .5rem)))' } as const;
/**
 * One number of the damage column, ONE group with what stands under it. Left to right: the room for the entry's marks, the symbol, the number. The number stands in the log's one
 * number line (entryVars) in every figure of every entry, so heads, rows, sums, healing and checks all have their numbers on one x. One type: its symbol left of the number and its word
 * under the NUMBER (equal centres). Two: their symbols one above the other, 4 px apart, centred on the number, no word. Three or more: one symbol for the sum, no word. The column is as wide
 * as its widest content; marks (left of the symbol) share one x inside an entry, symbols one x. Only a word under the number makes the group taller than the number.
 */
export function Figure({ value, big = false, parts = [], heal = false, dice = false, marks = [], room = false, applied = true, tip, word, inNumber, children, stackSize = 14 }: FigureProps) {
  const types = typesOf(parts);
  const many = value !== null && !heal && types.length > 1;
  const stack = value !== null ? stackOf(parts, heal) : null;
  const left = heal || dice || (value !== null && types.length > 0);
  const number = value !== null && <span data-number="" data-applied={applied ? '' : undefined} className={cn(big ? 'text-xl leading-6 font-extrabold' : 'text-base leading-5 font-bold', 'lining-nums', CAP, heal ? 'text-success-ink' : 'text-ink')}>{value}</span>;
  // The group's empty left edge is cut off (negative margin), so the column ends at its first INK; the symbol-less ones (a dash, a bare number) count as the canonical group.
  const edge = (left ? symbolEdge(types, heal, dice, stackSize) : null) ?? CANON_EDGE;
  // The middle of symbol and number ink from the right line (the axis' formula, on the entry's own variables), or the right cell's axis.
  const centre = inNumber || value === null ? `${AXIS}rem` : `calc((var(--sym, 1.25rem) + var(--num) + var(--num-mr) - ${edge / 16}rem + var(--num-c) - ${String(value).length * INK_HALF / 16}rem) / 2)`;
  return (
    <span data-figure="" className="relative grid shrink-0 grid-cols-[minmax(var(--fig-min,0px),auto)] grid-rows-[1rem] justify-items-end">
      {/* The unseen sizer: as far left of the right line as the entry's widest word reaches (`--word-reach`, TargetRows measures the words), so every figure of the entry has one column. */}
      <span aria-hidden="true" className="invisible col-start-1 row-start-1 h-0 w-(--word-reach,0px)" />
      <span data-group="" style={{ marginLeft: `calc(${-(edge + LEAD_PAD) / 16}rem - var(--lead, 0px))`, translate: 'var(--shift-t, none)' }} className="col-start-1 row-start-1 flex items-center">
        {(room || marks.length > 0) && <span data-marks="" className="flex w-(--marks,0rem) shrink-0 items-center gap-0.5">{marks.map((m) => <ConsequenceMark key={m} kind={m} tip={markTip(m, !many && !heal && types.length === 1 ? types[0] : undefined)} className={MARK_AREA} pointer />)}</span>}
        <span data-symbols="" className={cn('flex w-(--sym,1.25rem) shrink-0 items-center', !left && 'invisible')}>
          <span className={cn('mr-u4 flex w-4 justify-end', stack && 'flex-col items-end gap-u4')}>
            {heal && <Heart aria-hidden="true" className="size-4 text-success-ink" strokeWidth={2} />}
            {dice && <Dices aria-hidden="true" className="size-4 text-ink-muted" strokeWidth={1.8} />}
            {value !== null && !many && types.map((t) => <DamageTypeIcon key={t} type={t} size={16} named />)}
            {stack?.map((t) => <DamageTypeIcon key={t} type={t} size={stackSize} named />)}
            {many && !stack && <SumSymbol types={types} />}
          </span>
        </span>
        <span data-number-box="" className="mr-(--num-mr) flex w-(--num) shrink-0 justify-center">{tip && number ? <Tooltip content={tip} side="bottom" tap pointer>{number}</Tooltip> : number || (inNumber && <span data-axis="" style={{ translate: `calc(var(--num-c) - ${AXIS}rem)` }} className="flex">{inNumber}</span>)}</span>
        {/* A card's control (Roll the save) stands on the right cell's axis, as a dash does. */}
        {children && <span data-column-control="" style={{ right: `${AXIS}rem` }} className="absolute inset-y-0 flex w-0 items-center justify-center">{children}</span>}
      </span>
      {!many && (value !== null || inNumber) && word && <span style={{ '--c': centre } as CSSProperties} className={UNDER}><span data-type-word="" style={SHIFT} className={cn(SMALL, 'shrink-0 text-ink-muted')}>{word}</span></span>}
    </span>
  );
}
/** "fire" for one type, "healing"; null for several (their symbols stand left of the number) or none. */
export const typeWord = (parts: readonly HitPart[], heal: boolean) => {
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
      <div className="flex min-w-0 flex-1 items-center gap-x-u12">
        <div className="flex min-w-0 flex-1 flex-col gap-y-u12">
          {/* The figure (number and its word, one group) stands on the middle of the head's lines, however many they are. */}
          <div data-head-line="" className={cn('parts-line min-w-0 text-sm leading-5', NAME_FIRST)}>{partsOf(parts.map((p, i) => (i === parts.length - 1 ? <span key="last">{p}{chevron}</span> : p)))}</div>
          {facts && <div data-facts="" className={cn('min-w-0 text-sm leading-5 text-ink-muted lining-nums', CAP)}>{facts}</div>}
          {note && <div className={cn('text-sm leading-5 text-ink-muted', CAP)}>{note}</div>}
        </div>
        {rolled && <div data-head-figure="" className="shrink-0"><Figure big stackSize={16} value={rolled.total} parts={rolled.parts} heal={rolled.heal} dice={rolled.dice} applied={rolled.applied} word={typeWord(rolled.parts, rolled.heal === true)} /></div>}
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
const statesOf = (row: CombatTargetRow, stage: CombatEventStage, hideCondition = false) => row.consequences.flatMap((c) => {
  if ((c.kind !== 'condition' || hideCondition) && c.kind !== 'down' && c.kind !== 'killed') return [];
  const [icon, word, ink] = c.kind === 'condition' ? [c.condition, c.condition[0].toUpperCase() + c.condition.slice(1), 'text-warning-ink'] as const : ['unconscious', c.kind === 'down' ? 'Down' : 'Killed', 'text-danger-ink'] as const;
  return [<span key={word} className="whitespace-nowrap"><b className={cn('font-bold', ink)}><StateIcon name={icon} size={14} className={cn('mr-1 inline-block', ICON_ON_CAPS_14)} />{word}</b>{notSetOn(stage, c) && ' not set'}</span>];
});

/** What a creature took or got; null where the viewer is not sent it, or where the head's number is the very same (`rolled`, a lone target's). `lone`: the number stands in this row (the head has none), so it is always said, a player's muted as the rolled sum. */
function tookOf(row: CombatTargetRow, headParts: readonly HitPart[], rolled: number | null, lone = false, split?: readonly TypeTook[]): Took | null {
  const { damage, heal } = row;
  // Under a row's number only the types that differ from the head's: the types that really hurt it, where its defenses took one away.
  const real = split?.filter((l) => l.amount > 0).map((l): HitPart => ({ amount: l.amount, type: l.type }));
  // Several types: the number has no symbol of its own unless the types that really hurt are several but not all.
  const parts = lone || headParts.filter((p) => p.type).length < 2 ? headParts : real && real.length > 1 && real.length !== headParts.length ? real : [];
  if (heal?.amount != null) return !lone && heal.amount === rolled ? null : { value: heal.amount, heal: true, applied: heal.applied };
  if (damage?.amount == null) return lone && damage && rolled !== null ? { value: rolled, parts, applied: false, tip: `${rolled} rolled.` } : null;
  // A split says which type each defense met: its sign goes with that type's symbol, the row's own signs keep the rest (a half).
  const pairs = headParts.filter((p) => p.type).length > 1 ? (split ?? []).flatMap((l): MarkPair[] => { const mark = defenseOf(l.marks); return mark ? [{ mark, type: l.type }] : []; }) : [];
  const marks = shownMarks(row).filter((m) => pairs.length === 0 || m === 'half');
  if (!lone && damage.amount === rolled && marks.length === 0 && pairs.length === 0) return null;
  return { value: damage.amount, parts, marks, pairs, applied: damage.applied, tip: damage.changed ? `${damage.rolled} rolled.` : undefined };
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
          <Figure value={l.amount} marks={l.marks} room />
        </div>
      ))}
    </div>
  );
}

const isWaiting = (row: CombatTargetRow) => row.state === 'waiting' || row.state === 'gmCall';
/** Does the row's outcome stand LEFT of the hairline? Always, except a waiting row (it says so right of it, a clock or a hand) and the player's own row. The cell right of it says the effect. */
const outcomeLeft = (row: CombatTargetRow, own: boolean) => !own && !isWaiting(row);
const conditionOf = (row: CombatTargetRow) => row.consequences.find((c) => c.kind === 'condition');
/** Nothing happened to a number (a miss, a save made): a muted dash on the number line. */
const NoDamage = () => (
  <Tooltip content="No damage." tap pointer className={TAP_AREA}>
    <span role="img" aria-label="No damage" data-dash="" className="relative inline-grid size-5 place-items-center text-ink-muted"><Minus aria-hidden="true" strokeWidth={2} className="size-4" /></span>
  </Tooltip>
);

/** What stands in a target's number cell where it has no number: its effect (a condition's symbol with its word, else a dash), a waiting row's clock or hand. On the right cell's axis. */
function cellOf(row: CombatTargetRow, look: ReturnType<typeof outcomeLook>, own: RowsProps['own']): { node: ReactNode; word: string | null } {
  if (own) return { node: own.word, word: null };
  if (isWaiting(row)) return { node: <OutcomeMark row={row} look={look} />, word: null };
  const condition = conditionOf(row);
  if (condition?.kind === 'condition') return { node: <StateIcon name={condition.condition} size={20} className="text-warning-ink" />, word: condition.condition[0].toUpperCase() + condition.condition.slice(1) };
  return { node: <NoDamage />, word: null };
}

interface RowPlan { took: Took | null; split: readonly TypeTook[] | undefined; /** Its outcome stands left of the hairline. */ left: boolean }

/** The word under a row's number or in its place: its type (where the log says it in the rows) or its condition. */
function wordOf(row: CombatTargetRow, took: Took | null, acting: boolean, wordIn: WordIn, lone: boolean, own: RowsProps['own']): string | null {
  const empty = took === null && !acting ? cellOf(row, outcomeLook(), own) : null;
  return (took && (wordIn === 'rows' || lone) ? typeWord(took.parts ?? [], took.heal === true) : null) ?? empty?.word ?? null;
}

function TargetRow({ row, plan, stage, rolls, attack, wordIn = 'head', always = false, lone = false, ringOf, actionOf, own, leftCol, signs, symRows, bare, first, last }: Omit<RowsProps, 'rows' | 'rolled' | 'splitOf'> & { row: CombatTargetRow; plan: RowPlan; /** Some number of the column has a symbol left of it (else the slot is not drawn, so the column is no wider than its group). */ symRows: boolean; /** Bare numbers only, no symbol, no word (Meteor Swarm): the hairline stands 12 px of ink from the widest number (px: the empty edge of its box, and the 0.6 of a symbol-less group's margin), not on the common line. */ bare: number | null; /** Some row of the entry has its outcome left of the hairline: the column stands in every row. */ leftCol: boolean; /** Some row of the entry has a sign: the column of signs stands between the outcome and the hairline. */ signs: boolean; /** First / last of its deed: the head's rule or the card's edge already hold 4 px of the 16. */ first: boolean; last: boolean }) {
  const { took, split } = plan;
  const roll = attack || !row.roll ? undefined : rolls.find((r) => r.id === row.roll?.rollId);
  const dice = attack || !row.roll ? null : roll ? <DiceLine roll={roll} kind="save" /> : d20Parts(row.roll, rolls, 'save').dice;
  const look = outcomeLook();
  const acting = actionOf?.(row);
  const empty = took === null && !acting ? cellOf(row, look, own) : null;
  const states = own ? [own.line] : statesOf(row, stage, empty?.word != null);
  const word = wordOf(row, plan.took, !!acting, wordIn, lone, own);
  // A number with its word under it is a group taller than the ring: the row grows with it.
  const under = word !== null;
  const hasRoll = !attack && row.roll !== null;
  const trail = leftCol || hasRoll;
  const marks = took?.marks ?? [];
  // Two types stand one above the other left of the number: a sign of a type then stands alone at the height of its symbol, across the hairline; else it keeps its symbol beside it.
  const { stack, inStack: stackSigns, own: pairs } = signsOf(took);
  const type = (took?.parts ?? []).filter((p) => p.type).length === 1 && !took?.heal ? took?.parts?.find((p) => p.type)?.type ?? undefined : undefined;
  const line = (
    <div data-target={row.key} className={cn('row row-lead row-flush', COLS[2 + Number(trail) + Number(signs)])}>
      <span className="row-ring">{ringOf(row)}</span>
      {/* Two lines of text are 1.6 px higher than the ring; the row keeps the ring's height. */}
      <div className="row-text -my-1">
        <div className="row-title text-base"><Name creature={row.creature} /></div>
        {states.length > 0 && <div className="row-line text-sm">{partsOf(states)}</div>}
      </div>
      {trail && (
        <span className="row-trail -my-2 gap-0!">
          {/* In a narrow list a word stands under the roll (rules §6, BESIDE); a symbol is narrow enough to stay beside it. The dice hang left of the number, so both stand on their columns' lines. */}
          <span className={BESIDE[look].wrap}>
            {hasRoll && row.roll && (
              <span data-roll="" className={cn('relative flex w-4.5 justify-center', BESIDE[look].roll)}>
                <Dices aria-hidden="true" strokeWidth={1.8} className="absolute top-1/2 right-full mr-1 size-3.5 -translate-y-1/2 text-ink-muted" />
                <span data-total="" className={cn(SMALL, 'text-ink-secondary lining-nums')}>{row.roll.total}</span>
              </span>
            )}
            {/* As wide as the longest word of the look chosen, laid unseen (--outcome-widest, the list's): one column through the whole log, and as narrow as its longest entry. Only where some row of the entry has its outcome here. */}
            {leftCol && (
              <span data-outcome-cell="" className="grid min-w-5 justify-items-center after:invisible after:block after:h-0 after:overflow-hidden after:text-sm after:font-bold after:content-(--outcome-widest)">
                {plan.left && <OutcomeMark row={row} look={look} />}
              </span>
            )}
          </span>
        </span>
      )}
      {/* The signs (resistant, immune, vulnerable, half) stand in a column of their own, as wide as the entry's widest, each pair with the symbol of ITS type; stacked in a narrow list. */}
      {signs && (
        <span data-signs="" className="ml-1 flex w-(--signs-w1) items-center justify-end @min-[28rem]:w-(--signs-w)">
          {marks.map((m) => <ConsequenceMark key={m} kind={m} tip={markTip(m, type)} className={MARK_AREA} pointer />)}
          <span data-pairs="" className="flex flex-col justify-center @min-[28rem]:flex-row @min-[28rem]:items-center @min-[28rem]:gap-2">
            {pairs.map((x) => <span key={x.type} className="flex items-center gap-u4"><ConsequenceMark kind={x.mark} tip={markTip(x.mark, x.type)} className={PAIR_AREA} pointer /><DamageTypeIcon type={x.type} size={16} named /></span>)}
          </span>
          {/* One sign beside a stack stands on the row's middle, as a sign beside a single symbol does; two stand each at the height of its type. */}
          {stack && stackSigns.length === 1 && <ConsequenceMark kind={stackSigns[0].mark} tip={markTip(stackSigns[0].mark, stackSigns[0].type)} className={MARK_AREA} pointer />}
          {stack && stackSigns.length > 1 && (
            <span data-stack-signs="" className="flex flex-col gap-u4">
              {stack.map((t) => { const x = stackSigns.find((p) => p.type === t); return <span key={t} className="flex h-3.5 w-4 items-center justify-center">{x && <ConsequenceMark kind={x.mark} tip={markTip(x.mark, x.type)} className={STACK_AREA} pointer />}</span>; })}
            </span>
          )}
        </span>
      )}
      {/* The damage column's own hairline, as tall as the row (the ring's height, the text block's), in every row of every entry with creatures: the cell right of it always says something (a number, a control, a dash, the outcome, the effect). */}
      <span aria-hidden="true" data-column-line="" className={cn('w-px self-stretch bg-ink/12', signs ? 'ml-1' : 'ml-2')} />
      <span style={{ ...(symRows ? {} : { '--sym': '0rem' }), '--fig-min': bare === null ? FIG_MIN : '0px', ...(bare === null ? {} : { '--lead': `${bare}px` }) } as CSSProperties} className={cn('row-trail gap-0! ml-(--fig-pl)', !under && '-my-2')}>
        <span className="flex"><Figure {...(took ?? { value: null })} marks={[]} big={lone && took !== null} word={word} inNumber={empty?.node}>{acting || undefined}</Figure></span>
      </span>
    </div>
  );
  const open = (visible: boolean) => visible && (
    <div className="pl-[calc(var(--row-ring)+var(--row-lead-gap))]" data-row-dice="">
      <div className="flex flex-wrap items-center gap-x-u12 gap-y-u12 pt-3">{dice}{stepsOf(row).map(([m, words]) => <span key={m} className={cn(SMALL, 'text-ink-muted')}><ElementIcon name={CONSEQUENCE_MARKS[m].icon} size={14} className={cn('mr-1 inline-block', ICON_ON_CAPS_14)} />{words}</span>)}</div>
      {split && <SplitLines lines={split} />}
    </div>
  );
  // 12 px of ink from the hairline above to the row's highest ink (the head's rule has 4 px of margin, the card's padding 4 below), between rows and below the last: one value (round 11).
  const air = cn(first ? 'pt-2' : 'pt-3', last ? 'pb-2' : 'pb-3');
  if (!dice && !split) return <div className={air}>{line}</div>;
  return (
    <Press label={row.creature.realName ?? row.creature.name} always={always} className={air}>
      {(isOpen) => <>{line}{open(isOpen)}</>}
    </Press>
  );
}
const COLS = { 2: 'grid-cols-[var(--row-ring)_minmax(0,1fr)_auto_auto]!', 3: 'grid-cols-[var(--row-ring)_minmax(0,1fr)_auto_auto_auto]!', 4: 'grid-cols-[var(--row-ring)_minmax(0,1fr)_auto_auto_auto_auto]!' } as Record<number, string>;

/** Where the outcome stands beside the roll and where under it, by the width of the LIST (its container), not the screen's: a word needs room ("Success" 58 px, "Pass" 30), a symbol never stands under. The log in the Dice tab is 22 rem wide on an iPad, the same as on a phone. */
const BESIDE = {
  W: { wrap: 'flex min-w-14 flex-col items-center gap-y-u12 @min-[24rem]:contents', roll: '@min-[24rem]:mr-1 @min-[24rem]:ml-4' },
  K: { wrap: 'flex min-w-14 flex-col items-center gap-y-u12 @min-[21.5rem]:contents', roll: '@min-[21.5rem]:mr-2 @min-[21.5rem]:ml-4' },
  S: { wrap: 'contents', roll: 'mr-2 ml-4' },
} as const;

/** A deed's creatures: a hairline between two, from the names to the right edge, 12 px of ink to the rings above and below. */
/**
 * How far left of the right line the words of a list reach: a word is centred on its own middle (`--c`), so that middle and half of it. A word that would reach more than
 * 8 px past the line moves left, and symbol and number with it (`--shift` of its figure), so it ends there. The reach of the list is the widest word or moved group; kept in
 * `--word-reach` of the list, but only where a word does not fit at the common hairline (else 0). Measured (the width of a word is the font's) and kept up to date when a word's size changes (the font arrives).
 */
function useWordReach(list: RefObject<HTMLDivElement | null>) {
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return undefined;
    const words = [...el.querySelectorAll<HTMLElement>('[data-type-word]')];
    const measure = () => {
      let reach = 0;
      let wide = false;
      for (const w of words) {
        const figure = w.closest<HTMLElement>('[data-figure]');
        const group = figure?.querySelector<HTMLElement>('[data-group]');
        if (!figure || !group) continue;
        const width = w.getBoundingClientRect().width;
        const middle = (w.parentElement as HTMLElement).getBoundingClientRect().width / 2;
        const shift = Math.max(0, width / 2 - middle - 8);
        figure.style.setProperty('--shift', `${shift}px`);
        // A transform only where a group really moves: a transformed layer sets its text a half pixel off.
        if (shift > 0) figure.style.setProperty('--shift-t', `${-shift}px 0`); else figure.style.removeProperty('--shift-t');
        // The place of the hairline depends on the WORD alone: a one-digit number counts as a two-digit one (its group's middle is INK_HALF / 2 further left).
        const digits = figure.querySelector('[data-number]')?.textContent?.length ?? 0;
        const middle2 = digits === 1 ? middle - INK_HALF / 2 : middle;
        const own = middle2 + Math.max(0, width / 2 - middle2 - 8) + width / 2 - WORD_EDGE;
        // Two places only: the common hairline, or 12 px of ink from the widest word of the entry.
        if (own > COMMON_INK + WORD_SLACK) wide = true;
        reach = Math.max(reach, own, group.offsetWidth + shift);
      }
      el.style.setProperty('--word-reach', `${wide ? reach : 0}px`);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const watch = new ResizeObserver(measure);
    words.forEach((w) => watch.observe(w));
    return () => watch.disconnect();
  });
}

export const TargetRows = ({ rows, ...rest }: RowsProps) => {
  const list = useRef<HTMLDivElement>(null);
  useWordReach(list);
  const { rolled, splitOf, ...more } = rest;
  const alone = rows.length === 1;
  const lone = rest.lone === true;
  const total = alone || lone ? rolled?.total ?? null : null;
  const plans = rows.map((row): RowPlan => {
    const split = splitOf?.(row);
    const took = tookOf(row, rolled?.parts ?? [], total, lone, split);
    return { took, split, left: outcomeLeft(row, !!rest.own) };
  });
  // The outcome's column stands where some row has its outcome left of the hairline; the signs' column where some row has a sign.
  const leftCol = rows.some((r, i) => plans[i].left && outcomeFor(r) !== null);
  const signs = plans.some((p) => (p.took?.marks?.length ?? 0) + (p.took?.pairs?.length ?? 0) > 0);
  const symRows = plans.some((p) => p.took !== null && leftSymbol(p.took.parts, p.took.heal === true, false));
  // Bare numbers only (no symbol, no word): the box of the widest number has an empty edge each side, taken off so its INK stands 12 px from the hairline (round 12).
  const figures = plans.flatMap((p) => (p.took?.value != null ? [String(p.took.value).length] : []));
  const bare = !symRows && figures.length > 0 && !rows.some((r, i) => wordOf(r, plans[i].took, !!rest.actionOf?.(r), rest.wordIn ?? 'head', lone, rest.own) !== null)
    ? (Math.max(1.6, Math.max(...figures) * 0.8) * 16 - Math.max(...figures) * 9.6) / 2 + CANON_EDGE + LEAD_PAD : null;
  return (
    <div ref={list} data-targets="">
      {rows.map((row, i) => (
        <div key={row.key}>
          {i > 0 && <div data-target-line="" className="ml-[calc(var(--row-ring)+var(--row-lead-gap))] border-t border-ink/12" />}
          <TargetRow row={row} plan={plans[i]} leftCol={leftCol} signs={signs} symRows={symRows} bare={bare} first={i === 0} last={i === rows.length - 1} {...more} />
        </div>
      ))}
    </div>
  );
};

// ---- the log ----

/**
 * What an entry's numbers need: the longest number in digits, its marks, whether a symbol stands left of a number, the longest word under a number (and where its middle stands).
 */
function measures(act: Act, lone: boolean, headFigure: boolean, splitOf: (row: CombatTargetRow) => readonly TypeTook[] | undefined): { digits: number; marks: number; pairs: number; sym: boolean; lineMarks: number } {
  const { rows } = act;
  const alone = rows.length === 1;
  const took = rows.map((r) => tookOf(r, act.rolled?.parts ?? [], lone || alone ? act.rolled?.total ?? null : null, lone, splitOf(r)));
  const numbers = [...(headFigure ? [act.rolled?.total ?? act.total ?? 0] : []), ...took.map((t) => t?.value ?? 0)];
  const head = headFigure ? [{ parts: act.rolled?.parts ?? [], heal: act.kind === 'heal', dice: act.rolled == null }] : [];
  // What stands in the damage column (the rows' figures) sizes it; the head's own word and symbols stand outside it, in the head's own figure.
  const figures = took.flatMap((t) => (t ? [{ parts: t.parts ?? [], heal: t.heal === true, dice: false }] : []));
  const symbol = (f: { parts: readonly HitPart[]; heal: boolean; dice: boolean }) => leftSymbol(f.parts, f.heal, f.dice);
  const digits = Math.max(1, ...numbers.map((n) => String(n).length));
  const sym = [...head, ...figures].some(symbol);
  return {
    // A sign of a stacked row stands in a column of one sign (their symbols stand right of the hairline); the others keep their symbol beside them.
    digits, marks: Math.max(0, ...took.map((t) => (t?.marks?.length ?? 0) + (signsOf(t).inStack.length > 0 ? 1 : 0))), lineMarks: Math.max(0, ...rows.flatMap((r) => splitOf(r)?.map((l) => l.marks.length) ?? [])),
    pairs: Math.max(0, ...took.map((t) => signsOf(t).own.length)),
    sym,
  };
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
    <div data-act={act.key} style={entryVars(m.digits, m.marks, m.sym, m.pairs, m.lineMarks)} className="group/entry rounded-xl bg-surface px-4 py-1">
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
