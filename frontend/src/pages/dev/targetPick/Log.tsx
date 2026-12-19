// Added for Mistwarden on 2026-12-18.
// ============================================
// Step 6 of /dev/target-pick: the cast and the saves it asked for as log
// entries, in the two forms Robin approved on 16.12.:
//   narrow = the Dice tab, "Fassung 3" (name + SAVE + symbol and ability in one line, the consequence beside the dice
//            where it fits, else on a line of its own),
//   wide   = the sheet's protocol (picture 57): ring and text 264 px | dice | consequence | outcome | symbol and sum,
//            a short hairline between the columns that hold something, the same x in every entry.
// Neither form is built in the app yet (DiceResult has no consequence column): this is an ARRANGEMENT of the app's
// own parts (the row classes, RIGHT_COLUMN, TotalLine, TOTAL, the damage and state symbols, the dice boxes of
// DiceResult) after the spec, fed by a CombatEvent. The consequence symbols are placeholders (parts.tsx).
// Round 3 (Robin 18.12.): the saves of a cast are one group, indented under it on a line from the cast's ring (Z1);
// an amount shows only once the result is applied (Z3); the consequence marks stand before the number (Z4); value
// columns are centred on their own line; "Save WIS DC 15" is one line, no "vs."; the narrow form breaks every entry
// the same way (name | kind, ability, DC | dice | consequence); lines 16 px of ink apart (rules R2).
// Round 4 (Robin 18.12.): the DC once, with its target symbol, in the cast's head, never in a row (05, 06c); rows "SAVE [symbol] DEX";
// the result column one fixed width with the outcome on its middle line, with or without a number (DiceResult RESULT_COLUMN); the head's
// dice and formula on one line, a line per damage type (06, 06-gross); before Apply the GM sees the amounts muted (06f, 06g).
// ============================================

import { useState, type CSSProperties, type ReactNode } from 'react';
import { ChevronDown, Dices, WandSparkles } from 'lucide-react';
import DamageTypeIcon, { damageTypeName } from '@/components/ui/DamageTypeIcon';
import StateIcon from '@/components/ui/StateIcon';
import { DieIcon } from '@/components/ui/DieButton';
import { What } from '@/components/ui/FeedLine';
import IconButton from '@/components/ui/IconButton';
import { TOTAL, TotalLine, RIGHT_COLUMN, KIND_INK, RESULT_COLUMN, OutcomeWord, SlotSymbol, SYMBOL_GAP } from '@/components/campaign/DiceResult';
import type { CombatConsequence, CombatCreature, CombatEvent, CombatEventSent, CombatTargetSent } from '@/utils/rules/effects/combatEvent';
import type { DamageType } from '@/utils/rules/effects/model';
import { cn } from '@/utils/cn';
import { AbilityWord, CAP, ConsequenceMark, DcPart, ICON_ON_CAPS_14, ICON_ON_CAPS_16, Parts, WaitingWord } from './parts';
import { damageLines, FACTS, SPELLS, sentTo, tokenById, type SpellKey, type TableFlags, type Viewer } from './data';

export type LogForm = 'narrow' | 'wide';
/** The list switches by its own width, never by the viewport (spec 15.12.): the wide form from 56 rem of list, the Dice tab's form under it. */
export function AutoLog({ event, spell, viewer = 'gm', flags }: { event: CombatEvent; spell: SpellKey; viewer?: Viewer; flags?: TableFlags }) {
  return (
    <div className="@container">
      <div className="@min-[56rem]:hidden"><LogList event={event} spell={spell} form="narrow" viewer={viewer} flags={flags} /></div>
      <div className="hidden @min-[56rem]:block"><LogList event={event} spell={spell} form="wide" viewer={viewer} flags={flags} /></div>
    </div>
  );
}

const LEVEL_WORD = ['', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th'];

/** The dice boxes of DiceResult after its class string (its 4 px inset too), at the log rule's size (R2): 20 px high, the digits 16 px like the formula. */
function DieBox({ children }: { children: ReactNode }) {
  return <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-md border border-ink/20 bg-fill px-u4 font-mono text-base lining-nums text-ink">{children}</span>;
}
/** A line of boxes or symbols: 16 px of visible air to the line above and below, the boxes counted (rules R2, Robin 18.12.). */
const NEXT_LINE = 'mt-(--row-l2)';

// 14 px beside the 16 px name (rules 3: the middle of the capitals is shared; the fonts differ by 0.7 px in the checker's two passes, not nudged).
const KIND_WORD = cn('text-sm leading-5 font-bold uppercase tracking-[.05em] whitespace-nowrap', CAP);

/** A damage symbol and its amount: one ink gap to the digits, the result column's (SYMBOL_GAP, Robin 18.12., 06b: "same gap as on the right"). */
function SymbolAmount({ type, children }: { type: DamageType; children: ReactNode }) {
  return <span className={cn('inline-flex items-center', SYMBOL_GAP.typed.gap)}><DamageTypeIcon type={type} size={16} />{children}</span>;
}

const isStruck = (t: CombatTargetSent, rolled?: number) => t.damage?.amount !== undefined && rolled !== undefined && rolled !== t.damage.amount;
/** Variant B of the wide amount column (?amounts=lead, Robin 18.12.): the same order as the narrow list, flush left in the column. A is the group centred. */
const AMOUNTS_LEAD = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('amounts') === 'lead';
/** Question picture 03b (Robin 18.12., 05c "centre on the text without the icon"): ?centre=text centres the narrow list's amount and total on their figures, the symbol hanging left. Default: symbol and figure centred as one group. */
const CENTRE_TEXT = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('centre') === 'text';
/** Variant of a giant spell's head (Robin 18.12., 06i): ?dice=sums shows a sum per type in the right column and folds the boxes behind a chevron. */
const DICE_SUMS = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('dice') === 'sums';

/** A figure centred on its own, its symbol hanging left of it at SYMBOL_GAP (the slot form of TotalLine for a figure without a fixed width). */
function Hanging({ symbol, gap, children }: { symbol: ReactNode; gap: string; children: ReactNode }) {
  return <span className="relative flex"><span aria-hidden="true" className={cn('absolute inset-y-0 right-full flex items-center', gap)}>{symbol}</span>{children}</span>;
}

/**
 * What followed for a target. A damage line reads [symbol] amount first, then the struck rolled sum (grey), then the marks of half and
 * a defense (Robin 18.12., "damage always left, then the rest"): flush left, no slots, so every row starts at one edge. `centred`: the
 * wide form's variant A keeps the old order (marks, struck sum, symbol, amount) as one group. The amount is bold once applied; before
 * Apply the GM sees it muted (06f/06g). A target whose amount the viewer is not sent shows nothing of the damage, no lone symbol or mark.
 */
function Consequences({ target, rolled, type, centred = false }: { target: CombatTargetSent; /** The cast's rolled sum, struck where the save or a defense changed the amount (Z4). */ rolled?: number; type: DamageType; centred?: boolean }) {
  const items: ReactNode[] = [];
  const hit = target.damage;
  const amount = hit?.amount;
  if (hit && amount !== undefined) {
    const amountInk = hit.applied ? 'font-bold text-ink' : 'text-ink-muted';
    const struck = isStruck(target, rolled) && <span className={cn('text-base leading-5 lining-nums tabular-nums text-ink-muted line-through', CAP)}>{rolled}</span>;
    const marks = (hit.half ? 1 : 0) + (hit.defenses ?? []).filter((level) => level !== 'both').length > 0 && (
      <span className="inline-flex items-center gap-u4">
        {hit.half && <ConsequenceMark kind="half" />}
        {(hit.defenses ?? []).map((level) => level !== 'both' && <ConsequenceMark key={level} kind={level} />)}
      </span>
    );
    const symbolAmount = <SymbolAmount type={type}><span className={cn('text-base leading-5 lining-nums tabular-nums', amountInk, CAP)} data-applied={hit.applied ? '' : undefined}>{amount}</span></SymbolAmount>;
    items.push(
      <span key="damage" className="inline-flex items-center gap-u8 whitespace-nowrap" data-consequence="damage">
        {centred ? <>{marks}{struck}{symbolAmount}</> : <>{symbolAmount}{struck}{marks}</>}
      </span>,
    );
  }
  for (const c of target.consequences ?? []) items.push(<ConsequenceItem key={c.kind} c={c} hang />);
  return <>{items}</>;
}

/** `hang`: in a value column, the word centred on the column's line and its symbol hanging left of it (Robin 18.12., 05c/06c). */
function ConsequenceItem({ c, hang = false }: { c: CombatConsequence; hang?: boolean }) {
  if (c.kind !== 'condition') return null;
  if (hang) {
    return (
      <span className="whitespace-nowrap" data-consequence="condition">
        <Hanging symbol={<StateIcon name={c.condition} size={16} trim className="text-warning-ink" />} gap="mr-2">
          <span className={cn('text-base leading-5 font-bold capitalize text-ink', CAP)}>{c.condition}</span>
        </Hanging>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-u8 whitespace-nowrap" data-consequence="condition">
      <StateIcon name={c.condition} size={16} trim className="text-warning-ink" />
      <span className={cn('text-base leading-5 font-bold capitalize text-ink', CAP)}>{c.condition}</span>
    </span>
  );
}

/**
 * The narrow list's damage column (Robin 18.12., "looks great, centre the column fully again"): one fixed width per list (--dmg-col),
 * every line centred on the column's own vertical line, in every row alike (rules 2): the amount with its symbol, and under it, 8 px of air,
 * what changed it (the struck rolled sum, the marks of half and a defense); the whole content is centred vertically on the row (Robin 18.12., 06b,
 * "centre all of it vertically"), so a row with the second line has no amount above the middle of its neighbours.
 * A target the viewer is sent no amount for leaves the cell empty (no lone symbol).
 */
function DamageCell({ target, rolled, type }: { target: CombatTargetSent; rolled?: number; type: DamageType }) {
  const hit = target.damage;
  if (!hit || hit.amount === undefined) return <div aria-hidden="true" />;
  const marks = [...(hit.half ? ['half' as const] : []), ...(hit.defenses ?? []).filter((level) => level !== 'both')];
  return (
    <div className="flex w-(--dmg-col) flex-col items-center justify-center gap-2 self-stretch whitespace-nowrap" data-damage-column="">
      {(() => {
        const figure = <span className={cn('text-base leading-5 lining-nums tabular-nums', hit.applied ? 'font-bold text-ink' : 'text-ink-muted', CAP)} data-applied={hit.applied ? '' : undefined}>{hit.amount}</span>;
        return CENTRE_TEXT ? <Hanging symbol={<DamageTypeIcon type={type} size={16} />} gap={SYMBOL_GAP.typed.mr}>{figure}</Hanging> : <SymbolAmount type={type}>{figure}</SymbolAmount>;
      })()}
      {(isStruck(target, rolled) || marks.length > 0) && (
        <span className="inline-flex items-center gap-u4">
          {isStruck(target, rolled) && <span className={cn('text-base leading-5 lining-nums tabular-nums text-ink-muted line-through', CAP)}>{rolled}</span>}
          {marks.length > 0 && <span className="inline-flex items-center gap-u4">{marks.map((m) => <ConsequenceMark key={m} kind={m} />)}</span>}
        </span>
      )}
    </div>
  );
}

/** The damage-column list's grid: ring | text | damage | result, 6 px between the columns after the text's own 6 px (the ring keeps its 12), so a 350 px list still holds the name and "SAVE [symbol] DEX" on one line. */
const COLUMN_GRID: CSSProperties = { gridTemplateColumns: 'var(--row-ring) minmax(0,1fr) auto auto', columnGap: '.375rem' };

const hasConsequence = (t: CombatTargetSent) => t.damage?.amount !== undefined || !!t.consequences?.length;

/**
 * The ring of an entry. A thin line joins the rings of one roll (dice log rule, 16.12.): the cast's ring reaches down to its group,
 * clipped by its own entry; its saves hang off the same line (GroupSpine).
 */
const RING = (children: ReactNode, down = false) => (
  <span aria-hidden="true" className={cn('row-ring relative', down && 'after:absolute after:left-1/2 after:top-full after:h-80 after:w-px after:-translate-x-1/2 after:bg-ink/20')}>
    <span className="grid size-full place-items-center rounded-full bg-surface-light text-ink ring-2 ring-inset ring-ink-muted">{children}</span>
  </span>
);
const ENTRY = 'group/entry overflow-clip';
/** How far a save is indented under its cast in the wide form (Z1): to the cast's text column, as opened row details (rules 2), from the row tokens. The narrow list keeps its saves on the cast's line. */
const INDENT = 'pl-[calc(var(--row-ring)+var(--row-lead-gap))]';
/** The cast's line through its group: down the whole entry (to the ring's middle in the last one), an arm to the save's ring. */
const GroupSpine = ({ flush = false }: { flush?: boolean }) => (
  <>
    <span aria-hidden="true" className="absolute left-[calc(var(--row-ring)/2)] top-0 h-full w-px bg-ink/20 group-last/entry:h-1/2" />
    {!flush && <span aria-hidden="true" className="absolute left-[calc(var(--row-ring)/2)] top-1/2 h-px w-[calc(var(--row-ring)/2+var(--row-lead-gap))] bg-ink/20" />}
  </>
);

/** One width for each column of the wide form, the same x in every entry: ring + text, dice (the rest), consequence, outcome, symbol + sum. A save's text column is 2 rem narrower: its indent. */
// The total column is 1 rem wider than the figure-and-symbol group needed (Robin 18.12., 06c: the figure on the line, its symbol hanging left), so a
// three-digit total's symbol keeps about 16 px of air to the column's hairline; the outcome column gives that rem back ("Success" needs 5 rem).
const WIDE_REST = 'minmax(9rem,1fr) 9rem 7.5rem 6.5rem';
const wideGrid = (indented: boolean) => `var(--row-ring) minmax(0,${indented ? 'calc(16.5rem - var(--row-ring) - var(--row-lead-gap))' : '16.5rem'}) ${WIDE_REST}`;
/** A column's hairline at its left, as tall as the entry's text block (rules 2, R19), 16 px of air to its content. */
const SEP = 'relative self-stretch pl-4 before:absolute before:left-0 before:inset-y-0 before:w-px before:bg-ink/12';
/** A value column: its content centred on the column's own line (rules 2, Robin 18.12.). */
const VALUE = cn(SEP, 'flex items-center justify-center');

interface CastProps { spell: SpellKey; event: CombatEvent; sent: CombatEventSent; form: LogForm }

/**
 * The head's rolled dice: a line per damage type, its boxes (06 / 06-gross). The formula and the type's symbol are a part of the cast's second
 * line (CastTerms, Robin 18.12., 06b), so the boxes carry the type's symbol only where several types need telling apart (a giant spell).
 */
function DiceLines({ spell }: { spell: SpellKey }) {
  const lines = damageLines(SPELLS[spell]);
  if (!lines.length) return null;
  // Groups of two types stand 8 px further apart than the rows inside one group (rules 2: a group gap is at least the row gap + 8), so a symbol only ever heads the rows under it.
  return (
    <div className="flex flex-col gap-y-[calc(var(--row-l2)+.5rem)]" data-cast-dice="">
      {lines.map((line) => (
        // A giant spell's types: the type's symbol (18 px, a damage symbol in a second line) stands BEFORE its group and beside its first row of boxes, the boxes wrap beside it, never under it.
        <div key={line.type} className="flex items-start gap-u8">
          {lines.length > 1 && <span className="flex h-5 shrink-0 items-center"><DamageTypeIcon type={line.type} size={18} /></span>}
          <span className="flex min-w-0 flex-wrap items-center gap-u4 gap-y-(--row-l2)">{line.dice.map((d, i) => <DieBox key={i}>{d}</DieBox>)}</span>
        </div>
      ))}
    </div>
  );
}

/** The damage terms of the cast's second line, a part each: "[die] 8d6 [fire]" (the d6 symbol, the formula, the type's symbol), 14 px like the line. */
function damageTerms(spell: SpellKey): ReactNode[] {
  return damageLines(SPELLS[spell]).map((line) => (
    <span key={line.type} className="whitespace-nowrap" data-cast-term="">
      <DieIcon face={6} size={14} className={cn('mr-1 inline-block', ICON_ON_CAPS_14)} />{line.expression}<DamageTypeIcon type={line.type} size={14} className={cn('ml-1 inline-block', ICON_ON_CAPS_14)} />
    </span>
  ));
}

/** A cast that rolls no damage: what a fail does, as the spell says it (06c), in both forms. */
function NoDamage({ spell }: { spell: SpellKey }) {
  if (spell !== 'hold') return <span className="text-base text-ink-muted">No damage rolled</span>;
  return <span className="inline-flex items-center gap-u8 text-base leading-5 text-ink-muted"><StateIcon name="paralyzed" size={16} className="text-warning-ink" /><span className={CAP}>Paralyzed on a fail</span></span>;
}

export function CastEntry({ spell, event, sent, form }: CastProps) {
  const s = SPELLS[spell];
  // The DC as the viewer is sent it (services/combatEventView.ts): their own save or cast, or every player with the table's switch.
  const dc = sent.against?.kind === 'dc' ? sent.against.dc : undefined;
  const total = event.damage?.total;
  // The caster's damage roll is public. Z3: until the DM applies the result, the log says so once, on the cast.
  const pending = event.stage === 'resolved';
  const wide = form === 'wide';
  const types = damageLines(s);
  const lines = (
    <>
      <div className="row-title text-base"><span className={CAP}><span className="font-semibold text-brand-ink">{s.caster}</span></span></div>
      {/* Robin 18.12. (03): the spell and its level on one line, what the save asks and the roll's dice on the line below. */}
      <div className="row-line text-base"><Parts parts={[
        <span key="c">casts <WandSparkles aria-hidden="true" strokeWidth={1.6} className={cn('mr-1 inline-block size-4 text-ink', ICON_ON_CAPS_16)} /><What>{s.name}</What></span>,
        `${LEVEL_WORD[s.slot]} level`,
      ]} /></div>
      <div className="row-line text-sm"><Parts parts={[
        dc !== undefined ? <DcPart key="dc" dc={dc} ability={s.ability as 'dex' | 'wis'} /> : <AbilityWord key="a" ability={s.ability as 'dex' | 'wis'} />,
        ...damageTerms(spell),
      ]} /></div>
      {pending && <div className="row-line text-sm text-ink-muted">Not applied yet</div>}
    </>
  );
  // Variant ?dice=sums (06i): a giant spell's boxes fold behind a chevron, the right column carries a sum per type over the total.
  const folded = DICE_SUMS && types.length > 1;
  const sums = folded ? (event.damage?.parts ?? []) : [];
  const [diceOpen, setDiceOpen] = useState(false);
  const dice = folded ? (
    <>
      <div className="flex items-center gap-u4">
        <span className={cn('text-sm leading-5 text-ink-muted', CAP)}>{types.reduce((n, line) => n + line.dice.length, 0)} dice</span>
        <IconButton icon={ChevronDown} label={diceOpen ? 'Hide the dice' : 'Show the dice'} aria-expanded={diceOpen} ghost size="hit"
          className={cn('-my-1.5 [&_svg]:transition-transform', diceOpen && '[&_svg]:rotate-180')} onClick={() => setDiceOpen((o) => !o)} />
      </div>
      {diceOpen && <div className={NEXT_LINE}><DiceLines spell={spell} /></div>}
    </>
  ) : types.length > 0 ? <DiceLines spell={spell} /> : <NoDamage spell={spell} />;
  const totalType = types.length === 1 ? s.damage?.type : undefined;
  const totalNode = total === undefined ? null : folded ? (
    <>
      {/* DiceResult's typed sums: the symbol in the slot at the column's left, the sum centred in the number column, the total under them. */}
      {sums.map(({ type, amount }) => (
        <span key={type ?? 'none'} data-dice-type={type ?? undefined} className="relative flex h-[1cap] items-center justify-center text-base">
          {type && <span className="sr-only">{damageTypeName(type)}</span>}
          <SlotSymbol type={type} />
          <span className={cn('text-base leading-5 font-semibold lining-nums text-ink-secondary', CAP)}>{amount}</span>
        </span>
      ))}
      <TotalLine><span className={TOTAL}>{total}</span></TotalLine>
    </>
  ) : <TotalLine type={totalType}><span className={TOTAL}>{total}</span></TotalLine>;
  // The wide form's column: the figure centred on the column's line, its symbol hanging left in the slot (Robin 18.12., 06c "centre on the text without the icon").
  const wideTotal = total !== undefined ? <TotalLine type={totalType}><span className={TOTAL}>{total}</span></TotalLine> : null;
  if (wide) {
    return (
      <li data-log-entry="cast" className={cn('row row-lead', ENTRY)} style={{ gridTemplateColumns: wideGrid(false), columnGap: '1rem' }}>
        {RING(<WandSparkles className="size-5 text-brand-ink" aria-hidden="true" />, sent.targets.length > 0)}
        <div className="row-text">{lines}</div>
        {/* The head in the rows' grid (06): its dice where the saves' dice stand, across the consequence and outcome columns too (20 dice need it). */}
        <div className={cn(SEP, 'col-span-3 flex items-center')}>{types.length ? <DiceLines spell={spell} /> : <NoDamage spell={spell} />}</div>
        {wideTotal ? <div className={cn(VALUE, 'text-2xl')}>{wideTotal}</div> : <div aria-hidden="true" />}
      </li>
    );
  }
  return (
    <li data-log-entry="cast" className={cn('row row-lead', ENTRY)}>
      {RING(<WandSparkles className="size-5 text-brand-ink" aria-hidden="true" />, sent.targets.length > 0)}
      {/* The boxes under the head's lines, inside the text block: the ring and the total centre on all of it, however many lines the head wraps to (03, 06i). */}
      <div className="row-text">{lines}<div className={NEXT_LINE}>{dice}</div></div>
      {totalNode && <span className="row-trail"><span className={RIGHT_COLUMN}>{totalNode}</span></span>}
    </li>
  );
}

/** "1d20 +3" after the rolled face: the d20 symbol, the die's face, the modifier. */
function D20Term({ bonus }: { bonus: number }) {
  return <span className={cn('inline-flex items-center gap-u4 text-base leading-5 text-ink-muted lining-nums', CAP)}><DieIcon face={20} size={14} className="shrink-0" />1d20 {bonus < 0 ? `-${-bonus}` : `+${bonus}`}</span>;
}

/** "SAVE [symbol] DEX": the kind word in the save's blue and the ability, inline on one baseline. No DC: it stands once, in the cast's head. */
function SaveKind({ ability }: { ability: 'dex' | 'wis' }) {
  return (
    <div className="row-line text-base text-ink-secondary">
      <span className={cn(KIND_WORD, KIND_INK.save?.text)}>Save</span>{' '}<AbilityWord ability={ability} />
    </div>
  );
}

/** The narrow form's right side: the total over the outcome word, both on the result column's own line (the damage column leaves no room beside it). */
function Result({ outcome, total, pending = false }: { outcome?: 'success' | 'fail' | null; total?: number; pending?: boolean }) {
  const word = pending ? <WaitingWord /> : <OutcomeWord outcome={outcome} />;
  return (
    <span className={RESULT_COLUMN}>
      {total !== undefined && <span className="text-2xl">{CENTRE_TEXT
        ? <Hanging symbol={<Dices className="size-4 text-ink-secondary" />} gap={SYMBOL_GAP.plain.mr}><span className={cn(TOTAL, 'min-w-0!')}>{total}</span></Hanging>
        : <TotalLine flow><span className={cn(TOTAL, 'min-w-0!')}>{total}</span></TotalLine>}</span>}
      {word}
    </span>
  );
}

/** One target's save, from the stored event as the viewer is sent it: indented under its cast, on the cast's line (Z1). */
export function SaveEntry({ spell, target, form, rolled, settled = false }: { spell: SpellKey; target: CombatTargetSent; form: LogForm; rolled?: number; /** The GM's log of a resolved cast: a target nothing happened to says so (06c). A player is not sent hidden consequences, so never there. */ settled?: boolean }) {
  const s = SPELLS[spell];
  const id = (target.creature as CombatCreature).tokenId;
  const bonus = s.ability === 'dex' ? FACTS[id].dexBonus : FACTS[id].wisBonus;
  const roll = target.roll;
  const wide = form === 'wide';
  const ability = s.ability as 'dex' | 'wis';
  const type = s.damage?.type ?? 'fire';
  const name = <div className="row-title text-base"><span className={CAP}><span className="font-semibold text-brand-ink">{target.creature.name}</span></span></div>;
  // A player is sent an NPC target's outcome only: no die, no bonus, no total.
  const dice = roll && (
    <div className="flex flex-wrap items-center gap-x-u12 gap-y-(--row-l2)">
      {/* One slot wide for the widest face (two digits), the box centred in it: the d20 term after it stands on one line whatever was rolled. */}
      <span className="inline-flex w-8 shrink-0 items-center justify-center"><DieBox>{roll.face}</DieBox></span>
      <D20Term bonus={bonus} />
    </div>
  );
  const ring = RING(<Dices className="size-5 text-accent-ink" aria-hidden="true" />);
  const entry = cn('row row-lead relative', ENTRY, wide && INDENT);
  if (wide) {
    return (
      <li data-log-entry="save" data-target={id} className={entry} style={{ gridTemplateColumns: wideGrid(true), columnGap: '1rem' }}>
        <GroupSpine />
        {ring}
        <div className="row-text">{name}<SaveKind ability={ability} /></div>
        {dice ? <div className={cn(SEP, 'flex items-center')}>{dice}</div> : <div aria-hidden="true" />}
        {hasConsequence(target) ? <div className={cn(VALUE, 'flex-col gap-(--row-l2)', AMOUNTS_LEAD && target.damage?.amount !== undefined && 'items-start')}><Consequences target={target} rolled={rolled} type={type} centred={!AMOUNTS_LEAD} /></div>
          : settled ? <div className={VALUE}><span className={cn('text-base leading-5 text-ink-muted', CAP)}>No effect</span></div> : <div aria-hidden="true" />}
        <div className={VALUE}><OutcomeWord outcome={target.outcome as 'success' | 'fail'} /></div>
        {roll ? <div className={cn(VALUE, 'text-2xl')}><TotalLine><span className={TOTAL}>{roll.total}</span></TotalLine></div> : <div aria-hidden="true" />}
      </li>
    );
  }
  return (
    <li data-log-entry="save" data-target={id} className={entry} style={COLUMN_GRID}>
      <GroupSpine flush />
      {ring}
      <div className="row-text ml-1.5">
        {name}
        <SaveKind ability={ability} />
        {dice && <div className={NEXT_LINE}>{dice}</div>}
        {/* A condition on a line of its own, so every entry breaks the same way (Robin 18.12., 06e); the damage has its column. */}
        {!!target.consequences?.length && <div className={cn(NEXT_LINE, 'flex items-center gap-u12')}>{target.consequences.map((c) => <ConsequenceItem key={c.kind} c={c} />)}</div>}
      </div>
      <DamageCell target={target} rolled={rolled} type={type} />
      <span className="row-trail"><Result outcome={target.outcome as 'success' | 'fail'} total={roll?.total} /></span>
    </li>
  );
}

/** A save that has not been rolled: the roll is its owner's to make. */
export function PendingSaveEntry({ spell, tokenId }: { spell: SpellKey; tokenId: string }) {
  const s = SPELLS[spell];
  return (
    <li data-log-entry="pending" data-target={tokenId} className={cn('row row-lead relative', ENTRY)} style={COLUMN_GRID}>
      <GroupSpine flush />
      {RING(<Dices className="size-5 text-accent-ink" aria-hidden="true" />)}
      <div className="row-text ml-1.5">
        <div className="row-title text-base"><span className={CAP}><span className="font-semibold text-brand-ink">{tokenById(tokenId).name}</span></span></div>
        <SaveKind ability={s.ability as 'dex' | 'wis'} />
      </div>
      <div aria-hidden="true" />
      <span className="row-trail"><Result pending /></span>
    </li>
  );
}

/** The entries of a cast in order: the cast, then a save per target, as `viewer` is sent it (with the campaign's switches). */
export function LogList({ event, spell, form, viewer = 'gm', flags }: { event: CombatEvent; spell: SpellKey; form: LogForm; viewer?: Viewer; flags?: TableFlags }) {
  const sent = sentTo(event, viewer, flags);
  // One total width for the whole list (DiceResult rollColumns): the longest total, two digits at least.
  const digits = Math.max(2, String(event.damage?.total ?? '').length, ...event.targets.map((t) => String(t.roll?.total ?? '').length));
  // The damage column is as wide as its widest cell: a struck sum with marks hangs under the amount (28 + H + R), else the amount alone.
  const changed = sent.targets.some((t) => t.damage?.amount !== undefined && (t.damage.half || (t.damage.defenses ?? []).some((l) => l !== 'both') || (event.damage?.total !== undefined && event.damage.total !== t.damage.amount)));
  return (
    // Rules R2: 16 px of ink between an entry's lines and to its hairlines.
    <ul className={cn('row-list [--row-air:1rem] [--row-l2:1rem]', form === 'narrow' && '@container')} style={{ '--roll-total': `${digits}ch`, '--roll-slot': 1, ...(DICE_SUMS && (event.damage?.parts.length ?? 0) > 1 ? { '--roll-group': (2 / 3) * Math.max(...event.damage!.parts.map((p) => String(p.amount).length)) } : {}), ...(form === 'narrow' ? { '--dmg-col': changed ? '3.75rem' : '3rem', '--roll-result': '4.75rem' } : {}) } as CSSProperties} aria-label={`Rolls of ${event.spell?.name}`}>
      <CastEntry spell={spell} event={event} sent={sent} form={form} />
      {sent.targets.map((t) => t.outcome === null
        ? <PendingSaveEntry key={(t.creature as CombatCreature).tokenId} spell={spell} tokenId={(t.creature as CombatCreature).tokenId} />
        : <SaveEntry key={(t.creature as CombatCreature).tokenId} spell={spell} target={t} form={form} rolled={event.damage?.total} settled={viewer === 'gm' && event.stage !== 'rolled'} />)}
    </ul>
  );
}
