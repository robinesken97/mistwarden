// Added for Mistwarden on 2026-12-19.
// ============================================
// EventLog: a combat event as the entry of a dice log (the Dice tab, the sheet's roll log, /dev/target-pick), in the two forms Robin
// approved (16.12. to 19.12., moved here from pages/dev/targetPick/Log.tsx):
//   narrow = the Dice tab: the head (who, what, DC, dice, sum), then a row per target under it on the head's line (name | kind and ability |
//            dice | condition, the damage column, the outcome under the total),
//   wide   = the sheet's log from 56 rem of list: ring and text 264 px | dice | consequence | outcome | symbol and sum, a short hairline between
//            the columns, the same x in every entry.
// An attack is drawn in the same two rows: its damage in the head, its d20 and the outcome in the target's row.
// The GM's cards (CombatCards.tsx) list the same target rows without the head (EventTargets), so a change of the rows is made once, here.
// Fed by utils/combatEventRows from the event AS SENT to this viewer and the event's own rolls of the same log: a value the server
// withheld is absent there and so here. Nothing is looked up, and nothing is hidden here either.
// The rules it keeps (ui-design-rules §6): the DC once, in the head; 16 px of ink between all lines; amounts muted until applied; value
// columns centred on their own line, one box width per list; more than FOLD_AT dice fold, their sums per type over the total.
// ============================================

import { type CSSProperties, Fragment, type ReactNode, type RefObject, useLayoutEffect, useRef, useState } from 'react';
import { Dices, Shield, Sword, WandSparkles } from 'lucide-react';
import { StatusPill } from '@/components/ui';
import AbilityWord from '@/components/ui/AbilityWord';
import ConsequenceMark, { type MarkKind } from '@/components/ui/ConsequenceMark';
import DamageTypeIcon from '@/components/ui/DamageTypeIcon';
import DcPart, { ICON_ON_CAPS_16 } from '@/components/ui/DcPart';
import DiceFold from '@/components/ui/DiceFold';
import DieBox, { DieRow } from '@/components/ui/DieBox';
import { What, Who } from '@/components/ui/FeedLine';
import OnLine from '@/components/ui/OnLine';
import SpellAndLevel from '@/components/ui/SpellAndLevel';
import StateIcon from '@/components/ui/StateIcon';
import Tooltip from '@/components/ui/Tooltip';
import {
  AFTER_SUMS, Formula, KIND_INK, LOG_AIR, ModeMark, ON_TEXT_LINES, OutcomeWord, RerollNote, RESULT_COLUMN, RolledBoxes, stamp, SumOnLine, SYMBOL_GAP, TIME_LINE, TotalOnLine, widestTotal,
} from '@/components/campaign/DiceResult';
import type { DiceRolledEvent } from '@/types';
import { cn } from '@/utils/cn';
import { combatColumns, combatEventRows, eventDamageDice, notSetOn, type CombatColumns, type CombatEventHead, type CombatTargetRow, type DamageDice, type RowCreature, type RowDamage } from '@/utils/combatEventRows';
import type { Ability } from '@/utils/levelUp';
import { displayExpression, rollMode } from '@/utils/rollKinds';
import { ABILITY_KEYS, FIFTH_EDITION_ABILITY_NAMES } from '@/utils/rules/fifthEdition';
import type { CombatEventSent } from '@/utils/rules/effects/combatEvent';
import type { AbilityKey, DamageType, EffectCondition } from '@/utils/rules/effects/model';

type LogForm = 'narrow' | 'wide';

export interface EventEntryProps {
  /** The event as this viewer was sent it. */
  event: CombatEventSent;
  /** The event's own rolls in this log (mergeEventRolls `rolls`): their faces and formulas. One not there leaves its faces out. */
  rolls: readonly DiceRolledEvent[];
  /** The widths of the whole list's columns (combatColumns of its events), so every entry's columns stand on one x. The list itself sets --roll-widest (widestTotal of `columns.totals`). */
  columns: CombatColumns;
  viewerIsGm?: boolean;
  /** `auto`: by the entry's own width, wide from 56 rem, never by the viewport. */
  form?: LogForm | 'auto';
  /** The time after the name, as every entry of the live logs has it. */
  time?: boolean;
  /** Where a list leaves that line out (its head over the entry says who): the time as a tooltip on what was done. */
  timeTip?: boolean;
  /** What stands in the dice' place where no damage was rolled (a dev page's "Paralyzed on a fail": no event says it). */
  noDamage?: ReactNode;
  /** A variant, not decided (?amount=middle): in the wide form the amount on the row's middle, its marks' line mirrored above it. Off: on the column's top line, as approved. */
  amountMiddle?: boolean;
  /** A variant, not decided (?attack=head, point 10): an attack with one target reads as that target's roll ("Goblin Boss ATTACK 22 Hit"). On: the attacker's d20, its total and the outcome stand in the head, the target's row keeps the damage. Off: the target's row carries the d20 and the outcome, as approved. */
  attackInHead?: boolean;
  /** A variant, not decided (?grid=shared, DiceResult ON_TEXT_LINES): a giant roll's typed sums on the text's lines. */
  lineGrid?: boolean;
}

/** Words centred on their cap height (text-box; Safari 17 centres the line box). */
const CAP = '[text-box:trim-both_cap_alphabetic]';
/** A line of boxes or symbols: 16 px of visible air to the line above and below, the boxes counted (rules R2, Robin 18.12.). */
const NEXT_LINE = 'mt-(--row-l2)';
// 14 px beside the 16 px name (rules 3: the middle of the capitals is shared; the fonts differ by 0.7 px in the checker's two passes, not nudged).
const KIND_WORD = cn('text-sm leading-5 font-bold uppercase tracking-[.05em] whitespace-nowrap', CAP);

export const abilityOf = (key: AbilityKey) => FIFTH_EDITION_ABILITY_NAMES[ABILITY_KEYS.indexOf(key)].toLowerCase() as Ability;

// The slots of OnLine: a 16 px symbol and its gap. Beside a figure the dice log's own (DiceResult SLOT_FIGURE, TotalOnLine, SumOnLine).
// Beside a word 8 px (a condition). The damage column holds one type only, so its symbol keeps SYMBOL_GAP's 4 px (about 7 px of ink to the
// digits, as the dice symbol's 6 px: Robin 18.12., 06b "the same gap on both sides"), which keeps the phone's narrow column at 3.875 rem.
const SLOT_AMOUNT = '1.25rem';
const SLOT_WORD = '1.5rem';
const CONDITION_WORD = cn('text-base leading-5 font-bold capitalize text-ink whitespace-nowrap', CAP);

/** On an applied event (the GM's copy): what the server did not put on (refused, concentration gone). */
const NOT_SET = <span data-not-set="" className={cn('text-base leading-5 whitespace-nowrap text-ink-muted', CAP)}>not set</span>;

/** A condition. `words` (the column's conditions in this list): in a value column, the word on the column's line in a box as wide as the longest, the symbol in its slot (OnLine). Without: symbol and word inline. */
function Condition({ condition, words }: { condition: EffectCondition; words?: readonly string[] }) {
  const symbol = <StateIcon name={condition} size={16} trim className="text-warning-ink" />;
  if (words) {
    return (
      <span className="flex" data-consequence="condition">
        <OnLine slot={SLOT_WORD} symbol={<span className="mr-2 flex">{symbol}</span>} widest={words.filter((w) => w !== condition).map((w) => <span key={w} className={CONDITION_WORD}>{w}</span>)}>
          <span className={CONDITION_WORD}>{condition}</span>
        </OnLine>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-u8 whitespace-nowrap" data-consequence="condition">
      {symbol}<span className={CONDITION_WORD}>{condition}</span>
    </span>
  );
}

// The marks line is the symbols' own height: the amount and its marks are centred as one group (Robin 19.12.).
const Marks = ({ marks }: { marks: readonly MarkKind[] }) => <span className="flex items-center gap-u4">{marks.map((m) => <ConsequenceMark key={m} kind={m} />)}</span>;

/**
 * A target's damage in a value column, the narrow list's damage column and the wide form's consequence column alike (Robin 18.12.,
 * 05ck "centre on the text", brief 13b; 19.12., A14 decided "C"): the amount on the column's own line (a box of --dmg-digits), its symbol in
 * the slot left of the list's one amount box, the marks of what changed it (half, a defense) centred under it. No struck sum: the total in the
 * head stands for it, and the rolled sum is the amount's tooltip (a tap on touch). A target the viewer is sent no amount for gets nothing.
 */
export function DamageOnLine({ damage, type, bold, middle = false }: { damage: RowDamage; /** Null: a roll of several types, or of none read: no symbol. */ type: DamageType | null; /** The result card's amount is bold before Apply too (it is the proposal). */ bold?: boolean; /** EventEntryProps.amountMiddle. */ middle?: boolean;  }) {
  if (damage.amount === null) return null;
  const figure = <span className={cn('min-w-(--dmg-digits) text-center text-base leading-5 lining-nums', bold ?? damage.applied ? 'font-bold text-ink' : 'text-ink-muted', CAP)} data-applied={bold ?? damage.applied ? '' : undefined}>{damage.amount}</span>;
  return (
    <span className="flex w-full flex-col items-center gap-2 whitespace-nowrap" data-consequence="damage">
      {middle && <span aria-hidden="true" className="h-4" />}
      <OnLine slot={SLOT_AMOUNT} symbol={type && <span className={cn('flex', SYMBOL_GAP.typed.mr)}><DamageTypeIcon type={type} size={16} /></span>}>
        {/* Below the amount: above it the bubble left the entry, which clips the group's line (ENTRY), at the wide form's top row. */}
        {damage.changed ? <Tooltip content={`${damage.rolled} rolled.`} side="bottom" tap>{figure}</Tooltip> : figure}
      </OnLine>
      {/* Robin 19.12.: the amount stands on the row's middle by what is there: alone where it has no marks, with them as one group. */}
      {damage.marks.length > 0 ? <Marks marks={damage.marks} /> : middle && <span aria-hidden="true" className="h-4" />}
    </span>
  );
}

/** The narrow rows' grid: ring | text | damage | result, 6 px between the columns after the text's own 6 px (the ring keeps its 12), so a 350 px list still holds the name and "SAVE [symbol] DEX" on one line. */
const COLUMN_GRID: CSSProperties = { gridTemplateColumns: 'var(--row-ring) minmax(0,1fr) auto auto', columnGap: '.375rem' };

/**
 * The ring of an entry. A thin line joins the rings of one roll (dice log rule, 16.12.): the head's ring reaches down to its group,
 * clipped by its own entry; the targets' rows hang off the same line (GroupSpine).
 */
const Ring = ({ children, down = false }: { children: ReactNode; down?: boolean }) => (
  <span aria-hidden="true" className={cn('row-ring relative', down && 'after:absolute after:left-1/2 after:top-full after:h-80 after:w-px after:-translate-x-1/2 after:bg-ink/20')}>
    <span className="grid size-full place-items-center rounded-full bg-surface-light text-ink ring-2 ring-inset ring-ink-muted">{children}</span>
  </span>
);
const ENTRY = 'group/entry overflow-clip';
/** The narrow list's result column (--roll-result): as wide as its longest outcome word and its widest total. The list sets it for every entry, ordinary rolls' totals included (DiceResult ON_RESULT_COLUMN). */
export const resultWidth = (columns: CombatColumns) => (columns.digits > 2 ? '6rem' : '4.75rem');
/** How far a target's row is indented under its head in the wide form (Z1): to the head's text column, as opened row details (rules 2), from the row tokens. The narrow list keeps its rows on the head's line. */
const INDENT = 'pl-[calc(var(--row-ring)+var(--row-lead-gap))]';
/** The head's line through its group: down the whole entry (to the ring's middle in the last one), an arm to the row's ring. */
const GroupSpine = ({ flush = false }: { flush?: boolean }) => (
  <>
    <span aria-hidden="true" className="absolute left-[calc(var(--row-ring)/2)] top-0 h-full w-px bg-ink/20 group-last/entry:h-1/2" />
    {!flush && <span aria-hidden="true" className="absolute left-[calc(var(--row-ring)/2)] top-1/2 h-px w-[calc(var(--row-ring)/2+var(--row-lead-gap))] bg-ink/20" />}
  </>
);

/** One width for each column of the wide form, the same x in every entry: ring + text, dice (the rest), consequence, outcome, symbol + sum. A target's text column is 2 rem narrower: its indent. */
// The total column is as wide as its content, the same in every entry: 16 px of air after its hairline, the symbol's slot and the list's one
// figure box (its widest total), flush on the card's content line (Robin 19.12., A4: no mirrored slot on its right). "Success" needs 5 rem of the outcome's 7.
const WIDE_REST = 'minmax(9rem,1fr) 9rem 7rem auto';
const wideGrid = (indented: boolean): CSSProperties => ({ gridTemplateColumns: `var(--row-ring) minmax(0,calc(${indented ? '16.5rem - var(--row-ring) - var(--row-lead-gap)' : '16.5rem'} + var(--text-pull))) ${WIDE_REST}`, columnGap: '1rem', '--text-pull': '.25rem' } as CSSProperties);
/** The text column starts 12 px after the ring, as an ordinary roll's (--row-lead-gap), not after the grid's 16 px column gap (Robin: the names of one list on one x). */
const TEXT_PULL = '-ml-(--text-pull)';
/** A column's hairline at its left, as tall as the entry's text block (rules 2, R19), 16 px of air to its content. */
const SEP = 'relative self-stretch pl-4 before:absolute before:left-0 before:inset-y-0 before:w-px before:bg-ink/12';
/** A value column: its content centred on the column's own line (rules 2, Robin 18.12.), from its hairline to the next one (the 16 px column gap mirrors the air after the hairline). */
const VALUE = cn(SEP, 'flex items-center justify-center');
/** A value column of values on their line (OnLine): its lines stretched across it. */
const VALUE_LINES = cn(SEP, 'flex flex-col items-stretch justify-center gap-(--row-l2)');
/** The last column ends on the card's content line, its figures flush there (TotalOnLine, Robin 19.12., A4: "rechtsbündig"). */
const LAST = cn(VALUE_LINES, 'text-2xl');
/** An entry with no total keeps the column as wide as the others' (its track is auto): an unseen total of the list's width, no hairline. */
const NO_TOTAL = <div aria-hidden="true" className={cn(LAST, 'invisible')}><TotalOnLine>{''}</TotalOnLine></div>;
const EMPTY = <div aria-hidden="true" />;

/** A creature by the name the viewer is sent; the GM's own name of one kept from the table in its place, marked as the dice log marks it (DiceResult). */
const Name = ({ creature }: { creature: RowCreature }) => <><Who>{creature.realName ?? creature.name}</Who>{creature.realName && <>{' '}<span className="whitespace-nowrap font-normal text-ink-muted">(hidden)</span></>}</>;

/** What the head says was done: "casts [wand] Fireball | 3rd level", "makes an [sword] attack", "asks for a saving throw". */
function Deed({ head, mode, levelBelow = false }: { head: CombatEventHead; levelBelow?: boolean; /** The attack's advantage or disadvantage where its d20 stands in the head (attackInHead). */ mode?: 'advantage' | 'disadvantage' | null }) {
  if (head.spell) return <SpellAndLevel name={head.spell.name} level={head.spell.level} glueVerb levelBelow={levelBelow} />;
  if (head.against?.kind !== 'ac') return head.actor ? <>asks for a <What>saving throw</What></> : <What>Saving throw</What>;
  return <>makes an <span className="whitespace-nowrap"><Sword aria-hidden="true" strokeWidth={1.6} className={cn('mr-1 inline-block size-4 text-ink', ICON_ON_CAPS_16)} /><What>attack</What>{mode && <>{' '}<ModeMark mode={mode} /></>}</span></>;
}

/** An event in a few words and its number, for a log closed to one line (the sheet's bar). */
export function EventLine({ head }: { head: CombatEventHead }) {
  return head.spell ? <span className="text-ink-muted">casts <What>{head.spell.name}</What></span> : <What>{head.against?.kind === 'ac' ? 'Attack' : 'Saving throw'}</What>;
}

/**
 * The head's rolled dice: a line per damage type, its boxes (06 / 06-gross). The formula and the type's symbol are a part of the head's
 * line (damageTerms, Robin 18.12., 06b), so the boxes carry the type's symbol only where several types need telling apart (a giant spell).
 */
function DiceLines({ dice, lineGrid }: { dice: DamageDice; lineGrid: boolean }) {
  // Groups of two types stand 8 px further apart than the rows inside one group (rules 2: a group gap is at least the row gap + 8), so a symbol only ever heads the rows under it.
  return (
    <div className="flex flex-col gap-y-[calc(var(--row-l2)+.5rem)]" data-cast-dice="">
      {dice.lines.map((line, i) => (
        // A giant spell's types: the type's symbol (18 px, a damage symbol in a second line) stands BEFORE its group and beside its first row of boxes, the boxes wrap beside it, never under it.
        <div key={line.type ?? i} className="flex items-start gap-u8">
          {/* lineGrid: the sum beside the group carries its symbol (useSumsBesideGroups), so the boxes stand on the text column's line. */}
          {dice.lines.length > 1 && !lineGrid && line.type && <span className="flex h-5 shrink-0 items-center"><DamageTypeIcon type={line.type} size={18} /></span>}
          <DieRow className="min-w-0">{line.faces.map((d, j) => <DieBox key={j} className="border border-ink/20">{d}</DieBox>)}</DieRow>
        </div>
      ))}
    </div>
  );
}

/** The damage in the head's line, 14 px like it: a part per type, "[die] 8d6 [fire]"; with a flat bonus, which is no one type's in the formula, the whole formula as the live log writes it. */
function damageTerms(dice: DamageDice | null): ReactNode[] {
  if (!dice) return [];
  if (dice.flat || dice.lines.length < 2) return [<span key="formula" data-cast-term=""><Formula text={dice.formula} types={dice.types} /></span>];
  return dice.lines.map((line, i) => <span key={line.type ?? i} className="whitespace-nowrap" data-cast-term=""><Formula text={line.expression} types={line.expression.split('+').map(() => line.type)} /></span>);
}

/**
 * lineGrid, open (r14a2, W3): each typed sum beside the first row of its own dice group, the total one sum step under the last. Measured,
 * because the groups wrap with the width; folded, the sums keep their text lines (ON_TEXT_LINES).
 */
function useSumsBesideGroups(ref: RefObject<HTMLDivElement | null>, on: boolean) {
  useLayoutEffect(() => {
    const row = ref.current;
    if (!on || !row) return;
    const place = () => {
      const sums = [...row.querySelectorAll<HTMLElement>('[data-dice-sum]')];
      sums.forEach((sum) => { sum.style.marginTop = ''; });
      const groups = [...row.querySelectorAll<HTMLElement>('[data-cast-dice] > div')];
      if (groups.length !== sums.length) return;
      sums.forEach((sum, i) => {
        const box = sum.getBoundingClientRect();
        const want = groups[i].getBoundingClientRect().top + 10 - box.height / 2; // the first row's box is 20 px: its middle
        sum.style.marginTop = `${parseFloat(getComputedStyle(sum).marginTop) + want - box.top}px`;
      });
    };
    place();
    // Opening the fold adds the groups (a mutation; the wide row's size does not always change with it), a new width re-wraps them.
    const resized = new ResizeObserver(place);
    const opened = new MutationObserver(place);
    resized.observe(row);
    opened.observe(row, { childList: true, subtree: true });
    return () => { resized.disconnect(); opened.disconnect(); };
  }, [ref, on]);
}

/**
 * A cast's head is two lines: where its level does not fit beside "casts [wand] Name", it opens the second one, before what the save asks.
 * Measured: the line's words are the spell's and the column's width is the list's.
 */
function useLevelBelow(ref: RefObject<HTMLDivElement | null>) {
  const [below, setBelow] = useState(false);
  useLayoutEffect(() => {
    const line = ref.current;
    if (!line) return;
    const measure = () => {
      const level = line.querySelector<HTMLElement>('[data-level]');
      const deed = level?.parentElement;
      if (!level || !deed || !line.offsetWidth) return;
      const was = level.hidden;
      level.hidden = false;
      deed.style.whiteSpace = 'nowrap';
      const fits = deed.offsetWidth <= line.clientWidth;
      deed.style.whiteSpace = '';
      level.hidden = was;
      setBelow(!fits);
    };
    measure();
    void document.fonts?.ready.then(measure);
    if (typeof ResizeObserver === 'undefined') return;
    const resized = new ResizeObserver(measure);
    resized.observe(line);
    return () => resized.disconnect();
  }, [ref]);
  return below;
}

/** The second line of a row as parts with the short hairlines between them (the library rows' own line 2). */
const Parts = ({ parts }: { parts: ReactNode[] }) => <span className="library-row-parts">{parts.map((part, i) => <span key={i}>{part}</span>)}</span>;

/**
 * What the rolls are made against, once, in the head: "[target] DC 15 [symbol] DEX", without the DC where the viewer is not sent it (a save with a
 * choice names each ability); "[shield] AC 15" of an attack's one target where they are sent it.
 */
function againstParts(against: CombatEventHead['against'], rows: readonly CombatTargetRow[]): ReactNode[] {
  if (against?.kind === 'ac') {
    const ac = rows.length === 1 ? rows[0].ac : null;
    return ac === null ? [] : [<span key="ac" data-ac="" className="whitespace-nowrap"><Shield aria-hidden="true" strokeWidth={1.6} className={cn('mr-1 inline-block size-4', ICON_ON_CAPS_16)} />AC {ac}</span>];
  }
  if (!against) return [];
  const abilities = against.abilities.map(abilityOf);
  if (against.dc !== null && abilities.length === 1) return [<DcPart key="dc" dc={against.dc} ability={abilities[0]} />];
  return [...(against.dc !== null ? [<DcPart key="dc" dc={against.dc} />] : []), ...abilities.map((a) => <AbilityWord key={a} ability={a} />)];
}

interface PartProps { form: LogForm; lineGrid: boolean }

function HeadRow({ head, rows, dice, time, timeTip, noDamage, form, lineGrid, inHead, rolls }: PartProps & { head: CombatEventHead; rows: readonly CombatTargetRow[]; dice: DamageDice | null; time: boolean; timeTip: boolean; noDamage?: ReactNode; inHead: boolean; rolls: readonly DiceRolledEvent[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const damage = head.damage;
  // attackInHead: the attacker's d20 line, its total and the outcome of its one target are the head's.
  const d20 = inHead ? d20Parts(head.roll, rolls, 'attack') : null;
  const deedLine = useRef<HTMLDivElement>(null);
  const levelBelow = useLevelBelow(deedLine);
  const facts = [...(levelBelow && head.spell ? [<span key="level">{head.spell.level}</span>] : []), ...againstParts(head.against, rows), ...damageTerms(dice)];
  const lines = (
    <>
      <div className="row-title flex items-start gap-2 text-base">
        <span className={cn('min-w-0 [overflow-wrap:anywhere]', CAP)}>
          {head.actor && <Name creature={head.actor} />}
          {time && <span className={cn('whitespace-nowrap text-sm font-normal text-ink-muted', head.actor && 'ml-2', TIME_LINE)}>{stamp(head.createdAt)}</span>}
        </span>
        {head.secret && <span title="Hidden from the other players" className="flex h-[1cap] shrink-0 items-center"><StatusPill tone="brand">Secret</StatusPill></span>}
      </div>
      {/* Robin 18.12. (03): the spell and its level on one line, what the save asks and the roll's dice on the line below. The level never
          stands alone on a line (brief 13b, Meteor Swarm on the iPad rail): it is glued to the name's last word (SpellAndLevel). */}
      {/* The tooltip stands inside the part: around the parts it would take the line's own layout from them. It hangs below (above, the
          row's clip cuts it), and the line lies over the next one, as the parts' clip-path keeps the bubble's z-index to itself. */}
      <div ref={deedLine} className="row-line relative z-10 text-base"><Parts parts={[timeTip
        ? <Tooltip key="deed" content={stamp(head.createdAt)} side="bottom" tap className="block!"><Deed head={head} mode={d20?.mode} levelBelow={levelBelow} /></Tooltip>
        : <Deed key="deed" head={head} mode={d20?.mode} levelBelow={levelBelow} />]} /></div>
      {facts.length > 0 && <div className="row-line text-sm"><Parts parts={facts} /></div>}
      {/* Z3: until the DM applies the result, the log says so once, on the head. */}
      {head.notApplied && <div className="row-line text-sm text-ink-muted">Not applied yet</div>}
    </>
  );
  // A giant spell (more than FOLD_AT dice, Robin 19.12., B4 decided): the boxes fold to "[d6] 40 dice" (DiceFold, the live log's), the right
  // column carries a sum per type over the total. Dice that are not in this log (older than its history) leave the sums to say the types.
  const sums = damage && damage.parts.length > 1 && (!dice || dice.folded) ? damage.parts : [];
  const onLines = lineGrid && sums.length > 0;
  useSumsBesideGroups(ref, onLines);
  // Where damage could have been rolled and was not: an attack every target of which was missed. A spell with no damage says nothing.
  const missed = head.against?.kind === 'ac' && rows.length > 0 && rows.every((row) => row.outcome === 'miss');
  const boxes = dice?.folded ? (
    <div className="flex w-full flex-wrap items-center gap-y-(--row-l2)">
      <DiceFold count={dice.count} face={dice.foldFace}><DiceLines dice={dice} lineGrid={lineGrid} /></DiceFold>
    </div>
  ) : dice ? dice.count > 0 && <DiceLines dice={dice} lineGrid={lineGrid} /> : damage ? null : noDamage ?? (missed ? <div className={cn('text-base leading-5 text-ink-muted', CAP)}>No damage rolled.</div> : null);
  const totalType = damage?.parts.length === 1 ? damage.parts[0].type : undefined;
  const ring = <Ring down={rows.length > 0}>{head.spell ? <WandSparkles className="size-5 text-brand-ink" aria-hidden="true" /> : head.against?.kind === 'ac' ? <Sword className="size-5 text-brand-ink" aria-hidden="true" /> : <Dices className="size-5 text-brand-ink" aria-hidden="true" />}</Ring>;
  // No row follows, no group line to clip: unclipped, the time tooltip under the deed is whole.
  const className = cn('row row-lead', rows.length > 0 ? ENTRY : 'group/entry', onLines && ON_TEXT_LINES);
  if (form === 'wide') {
    return (
      <div ref={ref} data-log-entry="head" className={className} style={wideGrid(false)}>
        {ring}
        <div className={cn('row-text', TEXT_PULL)}>{lines}</div>
        {/* The head in the rows' grid (06): its dice where the rows' dice stand, across the consequence and outcome columns too (20 dice need it).
            A giant spell folds here too (r14a2: the same DiceFold as the Dice tab), its sums per type over the total in the last column. */}
        {inHead && head.roll ? (
          <>
            <div className={cn(SEP, 'col-span-2 flex flex-col justify-center gap-y-(--row-l2)')}>{d20?.dice}{boxes}</div>
            <div className={VALUE}><Outcome row={rows[0]} /></div>
            <div className={LAST}><TotalOnLine>{head.roll.total}</TotalOnLine></div>
          </>
        ) : (
          <>
        {/* No hairline beside a cell with nothing in it (a spell with no damage). */}
        {boxes ? <div className={cn(SEP, 'col-span-3 flex items-center', onLines && 'items-start')}>{boxes}</div> : <div className="col-span-3" aria-hidden="true" />}
        {damage ? (
          <div className={cn(LAST, onLines && 'justify-start')}>
            {sums.map(({ type, amount }, i) => <SumOnLine key={type ?? i} type={type} amount={amount} />)}
            <TotalOnLine type={totalType} className={sums.length ? AFTER_SUMS : undefined}>{damage.total}</TotalOnLine>
          </div>
        ) : NO_TOTAL}
          </>
        )}
      </div>
    );
  }
  return (
    <div ref={ref} data-log-entry="head" className={className}>
      {ring}
      {/* The boxes under the head's lines, inside the text block: the ring and the total centre on all of it, however many lines the head wraps to (03, 06i). */}
      <div className="row-text">{lines}{d20?.dice && <div className={NEXT_LINE}>{d20.dice}</div>}{boxes && <div className={NEXT_LINE}>{boxes}</div>}</div>
      {/* The result column of the rows below (--roll-result), at every width: the head's total on the same line as theirs and as an ordinary
          roll's (Robin's rule: one line for every total of the list). Every figure stands on the column's line, the typed sums too (brief 13b). */}
      {inHead && head.roll ? (
        <span className="row-trail"><span className={RESULT_COLUMN}><TotalOnLine centre>{head.roll.total}</TotalOnLine><Outcome row={rows[0]} /></span></span>
      ) : damage && (
        <span className="row-trail">
          <span className={RESULT_COLUMN}>
            {sums.map(({ type, amount }, i) => <SumOnLine key={type ?? i} type={type} amount={amount} centre />)}
            <TotalOnLine type={totalType} centre className={sums.length > 0 ? AFTER_SUMS : undefined}>{damage.total}</TotalOnLine>
          </span>
        </span>
      )}
    </div>
  );
}

/** A roll not made yet, worded like OutcomeWord (16 px bold on its capitals) in the muted ink: no pill, no fill, no border (Robin 18.12., step 4). */
export function WaitingWord() {
  return <span data-outcome="waiting" className={cn('text-base leading-5 font-bold whitespace-nowrap text-ink-muted', CAP)}>Waiting</span>;
}

/** The outcome, or why there is none: the target has not rolled, or the server left it to the DM. */
function Outcome({ row }: { row: CombatTargetRow }) {
  if (row.state === 'waiting') return <WaitingWord />;
  if (row.state === 'gmCall') return <span data-outcome="gmCall" className={cn('text-base leading-5 font-bold whitespace-nowrap text-ink-muted', CAP)}>DM&apos;s call</span>;
  return <OutcomeWord outcome={row.outcome} critical={row.critical} />;
}

type D20 = { rollId: string | null; total: number; face: number | null; /** The roll's mode where no `dice.rolled` entry is at hand (a card): the event carries it. */ mode?: 'advantage' | 'disadvantage' };

/** A roll against a number as the log draws it: its mode (advantage, disadvantage) and its line, "[boxes] [d20] 1d20 + 3". The box's frame on the text column's left line, the formula a fixed gap after it (Robin 19.12.: "linksbündig"). */
function d20Parts(d20: D20 | null, rolls: readonly DiceRolledEvent[], kind: 'attack' | 'save') {
  const roll = d20?.rollId ? rolls.find((r) => r.id === d20.rollId) : undefined;
  const dice = d20 && (roll || d20.face !== null) ? (
    <div className="flex flex-wrap items-center gap-x-u12 gap-y-(--row-l2)">
      {roll ? <RolledBoxes roll={roll} kind={kind} /> : <DieBox className="border border-ink/20 shrink-0">{d20.face}</DieBox>}
      {/* No roll to read the formula from (a card): the box and what is added to it, "[9] + 3"; a face that is the total adds nothing. */}
      {!roll && d20.face !== null && d20.total !== d20.face && <span data-bonus="" className={cn('text-base leading-(--row-l2-lh) text-ink-muted lining-nums', CAP)}>{d20.total > d20.face ? '+' : '-'} {Math.abs(d20.total - d20.face)}</span>}
      {/* The formula as the ordinary rows write it (DiceResult): "[d20] 1d20 + 3". */}
      {roll && <span className={cn('min-w-0 text-base leading-(--row-l2-lh) text-ink-muted lining-nums [overflow-wrap:anywhere]', CAP)}><Formula text={displayExpression(roll.expression, roll.breakdown)} /></span>}
      {roll && <RerollNote roll={roll} />}
    </div>
  ) : null;
  return { mode: rollMode(roll?.breakdown) ?? d20?.mode ?? null, dice };
}

interface TargetProps { /** The attack's d20 stands in the head (EventEntryProps.attackInHead): this row keeps the damage. */ inHead: boolean; /** In a card: the amount bold before Apply (it is the proposal). */ proposal?: boolean; /** In a card, whose own head says who saves with what: no line to a head's ring, and no second line that repeats the card's one ability. */ loose?: boolean; /** In a card: the last slot, a 44 px control; an empty one keeps its column. */ action?: ReactNode; row: CombatTargetRow; head: CombatEventHead; rolls: readonly DiceRolledEvent[]; columns: CombatColumns; form: LogForm; amountMiddle: boolean }

/** One target, indented under the head, on its line (Z1): its save, or the attack's d20 against it. */
function TargetRow({ row, head, rolls, columns, form, amountMiddle, inHead, proposal, loose = false, action }: TargetProps) {
  const attack = head.against?.kind === 'ac';
  // An attack's d20 is the event's; a save's is its target's. With the attack in the head the row has none.
  const d20 = inHead ? null : attack ? head.roll : row.roll;
  const kind = attack ? 'attack' : 'save';
  const { mode, dice } = d20Parts(d20, rolls, kind);
  const type = (head.damage?.parts.length === 1 && head.damage.parts[0].type) || null;
  const conditions = row.consequences.flatMap((c) => (c.kind === 'condition' ? [{ name: c.condition, notSet: notSetOn(head.stage, c) }] : []));
  const amount = row.damage?.amount != null ? row.damage : null;
  const name = <div className="row-title text-base"><span className={CAP}><Name creature={row.creature} /></span></div>;
  // "SAVE [symbol] DEX": the kind word in its ink and the ability, inline on one baseline. No DC or Armor Class: it stands once, in the head.
  // An attack's mode arrow has no other place in a card: the kind word's line stays for it.
  const said = loose && !mode && (head.against?.kind !== 'dc' || head.against.abilities.length === 1);
  const what = head.against && !inHead && !said && (
    <div className="row-line text-base text-ink-secondary">
      <span className={cn(KIND_WORD, KIND_INK[kind]?.text)}>{kind}</span>
      {row.ability && <>{' '}<AbilityWord ability={abilityOf(row.ability)} /></>}
      {mode && <>{' '}<ModeMark mode={mode} /></>}
    </div>
  );
  const ring = <Ring><Dices className="size-5 text-accent-ink" aria-hidden="true" /></Ring>;
  // A card's row has no line to clip, and its control's hit area overhangs it.
  const className = cn('row row-lead relative', loose ? 'group/entry' : ENTRY, form === 'wide' && INDENT);
  if (form === 'wide') {
    return (
      <div data-log-entry="target" data-target={row.key} className={className} style={wideGrid(true)}>
        <GroupSpine />
        {ring}
        <div className={cn('row-text', TEXT_PULL)}>{name}{what}</div>
        {dice ? <div className={cn(SEP, 'flex items-center')}>{dice}</div> : EMPTY}
        {amount || conditions.length > 0
          ? <div className={VALUE_LINES}>{amount && <DamageOnLine damage={amount} type={type} middle={amountMiddle} />}{conditions.map((c) => <Fragment key={c.name}><Condition condition={c.name} words={columns.conditions} />{c.notSet && <span className="flex justify-center">{NOT_SET}</span>}</Fragment>)}</div>
          : row.noEffect && !(attack && row.outcome === 'miss') ? <div className={VALUE}><span className={cn('text-base leading-5 text-ink-muted', CAP)}>No effect</span></div> : EMPTY}
        {inHead ? EMPTY : <div className={VALUE}><Outcome row={row} /></div>}
        {d20 ? <div className={LAST}><TotalOnLine>{d20.total}</TotalOnLine></div> : NO_TOTAL}
      </div>
    );
  }
  return (
    <div data-log-entry="target" data-target={row.key} className={className} style={action === undefined ? COLUMN_GRID : { ...COLUMN_GRID, gridTemplateColumns: `${COLUMN_GRID.gridTemplateColumns} 2rem` }}>
      {!loose && <GroupSpine flush />}
      {ring}
      <div className="row-text ml-1.5">
        {name}
        {what}
        {dice && <div className={NEXT_LINE}>{dice}</div>}
        {/* A condition on a line of its own, so every entry breaks the same way (Robin 18.12., 06e); the damage has its column. */}
        {conditions.length > 0 && <div className={cn(NEXT_LINE, 'flex flex-wrap items-center gap-x-u12 gap-y-(--row-l2)')}>{conditions.map((c) => <Fragment key={c.name}><Condition condition={c.name} />{c.notSet && NOT_SET}</Fragment>)}</div>}
      </div>
      {/* The damage column: one fixed width per list (--dmg-col), its whole content centred on the row (Robin 18.12., 06b). */}
      {amount ? <div className="flex w-(--dmg-col) flex-col items-center justify-center self-stretch" data-damage-column=""><DamageOnLine damage={amount} type={type} bold={proposal} /></div> : EMPTY}
      {/* The total over the outcome word, both on the result column's own line (the damage column leaves no room beside it). */}
      {!inHead && <span className="row-trail"><span className={RESULT_COLUMN}>{d20 && <TotalOnLine centre bare={loose}>{d20.total}</TotalOnLine>}<Outcome row={row} /></span></span>}
      {/* The 44 px hit area overhangs the column on both sides. */}
      {action !== undefined && <span className="-mx-1.5 flex justify-center">{action}</span>}
    </div>
  );
}

/** The narrow rows' column widths. */
const narrowWidths = (columns: CombatColumns): Record<string, string> => ({
  '--dmg-digits': `${columns.amountDigits}ch`, '--dmg-col': columns.maxMarks > 3 ? '4.75rem' : columns.amountDigits > 2 ? '4.5rem' : '3.875rem', '--roll-result': resultWidth(columns),
});

const NO_ROLLS: readonly DiceRolledEvent[] = [];

/**
 * An event's targets without its head, in the narrow form: the rows of the GM's cards (CombatCards.tsx), whose own head says who does what. `actionOf`: a last
 * slot per row (Roll the save); a row with none keeps it empty. A card has no dice log to read, so a row shows its die, not its formula.
 */
export function EventTargets({ event, actionOf, className }: { event: CombatEventSent; actionOf?: (row: CombatTargetRow) => ReactNode; className?: string }) {
  const { head, rows } = combatEventRows(event, { viewerIsGm: true });
  const columns = combatColumns([event]);
  return (
    <div className={cn('row-list @container', LOG_AIR, className)} style={{ ...narrowWidths(columns), ...widestTotal(columns.totals) } as CSSProperties}>
      {rows.map((row) => (
        <TargetRow key={row.key} row={row} head={head} rolls={NO_ROLLS} columns={columns} form="narrow" amountMiddle={false} inHead={false}
          proposal={head.stage === 'resolved' || undefined} loose action={actionOf && (actionOf(row) ?? null)} />
      ))}
    </div>
  );
}

/** An event as one entry of a log's list (.row-list, LOG_AIR): a wrapper that counts as one row to the rows around it (data-row), its head, then its targets. */
export default function EventEntry({ form = 'narrow', ...props }: EventEntryProps) {
  if (form !== 'auto') return <Entry {...props} form={form} />;
  return (
    <div className="@container" data-row="">
      <div className="@min-[56rem]:hidden"><Entry {...props} form="narrow" /></div>
      <div className="hidden @min-[56rem]:block"><Entry {...props} form="wide" /></div>
    </div>
  );
}

function Entry({ event, rolls, columns, viewerIsGm = false, form, time = false, timeTip = false, noDamage, amountMiddle = false, attackInHead = false, lineGrid = false }: Omit<EventEntryProps, 'form'> & { form: LogForm }) {
  const { head, rows } = combatEventRows(event, { viewerIsGm });
  const inHead = attackInHead && head.against?.kind === 'ac' && rows.length === 1 && head.roll !== null;
  // Narrow: each value column is its figure box with the symbol's slot on both sides (brief 13b: the figure on the column's line), the damage
  // column also as wide as the marks under the amount (three fit 3.875 rem, four need 4.75); a three-digit list widens both. Two digits need
  // 60.9 and 76.4 px: 3.875 and 4.75 rem keep the phone's lines whole; the result column's 0.4 px short moves its figures 0.2 px (OnLine's clamp).
  const widths = form === 'narrow' ? narrowWidths(columns) : { '--dmg-digits': `${columns.amountDigits}ch` };
  return (
    <div data-row="" data-combat-event={event.id} className={cn(form === 'narrow' && '@container')} style={widths as CSSProperties}>
      <HeadRow head={head} dice={eventDamageDice(event, rolls)} rows={rows} time={time} timeTip={timeTip} noDamage={noDamage} form={form} lineGrid={lineGrid} inHead={inHead} rolls={rolls} />
      {/* With the attack in the head, a row with neither damage nor condition (a miss) would be a bare name: it is left out. */}
      {rows.filter((row) => !inHead || row.damage?.amount != null || row.consequences.some((c) => c.kind === 'condition')).map((row) => <TargetRow key={row.key} row={row} head={head} rolls={rolls} columns={columns} form={form} amountMiddle={amountMiddle} inHead={inHead} />)}
    </div>
  );
}
