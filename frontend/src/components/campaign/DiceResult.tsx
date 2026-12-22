import { Fragment, type CSSProperties, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { ArrowBigDown, ArrowBigUp, Dices, EyeOff, PartyPopper, Skull, Target, User } from 'lucide-react';
import Tooltip from '@/components/ui/Tooltip';
import { StatusPill } from '@/components/ui';
import { DieIcon } from '@/components/ui/DieButton';
import { What } from '@/components/ui/FeedLine';
import { dieForExpression } from '@/utils/rollFormula';
import DamageTypeIcon, { damageTypeName } from '@/components/ui/DamageTypeIcon';
import DieBox, { DieRow } from '@/components/ui/DieBox';
import DiceFold, { FOLD_AT } from '@/components/ui/DiceFold';
import OnLine from '@/components/ui/OnLine';
import { CampaignRole, type DiceRollDetail, type DiceRolledEvent } from '@/types';
import { CAMPAIGN_ROLE_SHORT } from '@/utils/campaignRoles';
import type { DamageType } from '@/utils/rules/effects/model';
import type { HitPart } from '@/utils/rules/effects';
import { rerollLogText } from '@/utils/rules/fifthEdition';
import { cn } from '@/utils/cn';
import { rollKindLabel, rollMode, displayExpression, critText, splitReason, autoFailed, rollParts, damageTermTypes, KIND_WORD, type RollKind } from '@/utils/rollKinds';

// Whole class names, so Tailwind finds them. Initiative, hit die and custom keep the neutral edge.
export const KIND_INK: Partial<Record<RollKind, { edge: string; text: string }>> = {
  attack: { edge: 'border-l-warning-ink', text: 'text-warning-ink' },
  save: { edge: 'border-l-info-ink', text: 'text-info-ink' },
  damage: { edge: 'border-l-damage-ink', text: 'text-damage-ink' },
  check: { edge: 'border-l-check-ink', text: 'text-check-ink' },
  heal: { edge: 'border-l-success-ink', text: 'text-success-ink' },
};

/** Who a roll is about, and who pressed the button, as every place that shows a roll says it. */
export function rollWords(roll: DiceRolledEvent, isCurrentUser: boolean, rollerIsGM: boolean | undefined) {
  // A deleted account's rolls stay in the history with no one attached.
  const roller = roll.userName ?? 'a deleted account';
  // A GM's copy of a roll for a token kept from the table carries its own
  // name (`realName`, never in a player's copy): shown in place of the
  // placeholder, marked "(hidden)". Keyed on the field alone, so a secret
  // initiative roll that keeps the real name in `characterName` is unchanged.
  const realName = roll.realName || null;
  const subject = realName ?? (roll.characterName || roll.userName || 'A deleted account');
  const attribution = roll.characterName
    // Once the heading is a character, "(You)" would read as *being* them, so
    // the tag names the action instead: who pressed the button, not who it is.
    ? isCurrentUser
      ? '(you rolled)'
      : rollerIsGM
        ? '(DM rolled)'
        : `(rolled by ${roller})`
    // A plain dice-panel roll still heads with the person, where "(You)" is
    // about identity and reads correctly.
    : isCurrentUser
      ? '(You)'
      : null;
  // The short form of who rolled, for the log: a GM shows the role short label; a roll by the character's own name needs no repeat.
  const shownRoller = isCurrentUser ? null : rollerIsGM ? CAMPAIGN_ROLE_SHORT[CampaignRole.GM] : roller !== subject ? roller : null;
  // A secret roll's mark. The wording differs because the cases mean
  // different things: yours is hidden from the other players (from the
  // players, when you are the GM, who has no GM to see it), and the one you
  // are reading as GM is somebody else's.
  const secretTitle = isCurrentUser
    ? rollerIsGM ? 'Hidden from the players' : 'Hidden from the other players — your DM can still see it.'
    : 'A player rolled this secretly; you see it as DM';
  return { realName, subject, attribution, shownRoller, secretTitle, secretWhose: isCurrentUser ? '' : ' (DM view)' };
}

/** Words centred on their cap height (text-box; Safari 17 centres the line box). */
const CAP = '[text-box:trim-both_cap_alphabetic]';
// The lowercase time beside a name, placed by eye (Robin 15.12., variant C): .25 px over the name's middle.
/** The lowercase time beside a name, .25 px over its middle; the sheet's roll log sets its cards' time the same way. */
export const TIME_LINE = '[vertical-align:.069em]';
// One word of the kind or damage column of an entry's label line: 14 px capitals on the label's baseline (rules §6, Robin 16.12. "D", 18.12. R4).
const SMALL_WORD = 'text-sm leading-5 font-bold uppercase tracking-[.05em] whitespace-nowrap';
// Every gap between two lines of an entry, and between a wrapped part and the part before it: --row-l2 of ink.
const LINE_GAP = 'mt-(--row-l2)';
/**
 * The list of a dice log (rules §6, the dice panel and the sheet's roll log alike): 16 px of ink from the hairline to an entry's first words,
 * between all its lines and from its last words to the next hairline. A text that wraps keeps the same 16 px between its own lines (Robin
 * 19.12., "Meteor / Swarm" stood 8.5 apart): every line of an entry is one pitch, its capitals and --row-l2 (--row-l2-lh, which the rows'
 * second lines use; the titles take it here). Only where text-box trims the capitals: without it a line box keeps its 20 px.
 */
export const LOG_AIR = '[--row-air:1rem] [--row-l2:1rem] supports-[text-box:trim-both_cap_alphabetic]:[--row-l2-lh:calc(1cap+var(--row-l2))] [&_.row-title]:leading-(--row-l2-lh)';
/** A total: 24 px extrabold, on its capitals. Its box is as wide as the list's widest total (WIDEST, laid in it unseen by OnLine). */
export const TOTAL = cn('text-center text-2xl leading-8 font-extrabold lining-nums text-ink', CAP);
/** The list's totals (--roll-widest, set by widestTotal), a line each in an empty TOTAL span's ::after: OnLine lays it unseen in every figure box of the list, so every box is as wide as the widest of them by its own advance. */
const WIDEST = <span className={cn(TOTAL, 'after:whitespace-pre after:content-(--roll-widest)')} />;

/**
 * The right column of an entry (rules §2, Robin 19.12., A4 "flush on the right edge"): the list's one figure box, as wide as its widest total
 * (WIDEST), flush on the row's right line, the symbol's slot (SLOT_FIGURE) left of it, so every figure of the list is centred on one line and
 * every symbol stands on one x, and the widest figure ends on the card's content line. A typed sum sits in the total's box (SumOnLine).
 */
export const RIGHT_COLUMN = 'flex flex-col items-stretch gap-y-(--row-l2) text-2xl font-extrabold';

/** The style a list of rolls sets: --roll-widest, its totals (`extra`: totals of other cards in the list, as text), for the one figure box (WIDEST). */
export function rollColumns(rolls: readonly DiceRolledEvent[], extra: readonly string[] = []): CSSProperties {
  return widestTotal([...rolls.map((r) => String(r.result)), ...extra]);
}

/** --roll-widest for a list's totals as text (rollColumns, the target-pick dev log): every distinct one, a line each (CSS "\A"), as one CSS string. */
export function widestTotal(totals: readonly string[]): CSSProperties {
  const lines = [...new Set(totals.filter(Boolean))];
  return (lines.length ? { '--roll-widest': `"${lines.join('\\A ')}"` } : {}) as CSSProperties;
}

/**
 * The box gap between a symbol and its number, one token for the result column and the damage column (Robin 18.12., 06b: the same gap
 * on both sides). Measured in ink, not in boxes: a damage symbol's drawing carries 2.5 px of air in its 16 px box and the plain dice
 * symbol's 1 px, so 4 px beside the damage symbol and 6 px beside the dice are both about 7.3 px between the drawn symbol and the digits.
 */
export const SYMBOL_GAP = { typed: { gap: 'gap-1', mr: 'mr-1' }, plain: { gap: 'gap-1.5', mr: 'mr-1.5' } } as const;

/**
 * The slot of a figure's symbol in a value column (OnLine): the 16 px symbol and ONE box gap for every symbol (6 px, the plain dice's
 * SYMBOL_GAP), so the symbols of a column share one middle whatever their type (round 13b; SYMBOL_GAP's 4 px beside a damage symbol moved it
 * 2 px off the dice).
 */
export const SLOT_FIGURE = '1.375rem';

/** A figure's symbol in the slot: the damage type's, else the plain dice (a roll without a solid, as the ring's). Decorative (OnLine hides its slot). */
export function FigureSymbol({ type }: { type?: DamageType | null }) {
  return <span className="mr-1.5 flex">{type ? <DamageTypeIcon type={type} size={16} /> : <Dices className="size-4 text-ink-secondary" />}</span>;
}

/**
 * A total of the right column on the column's own line (Robin 18.12., 05ck, round 13b): the figure centred in the list's one box
 * (WIDEST: proportional figures keep their ink on the middle, tabular ones shift a "1" 1.5 px), the symbol in the slot left of it.
 */
export function TotalOnLine({ type, centre = false, bare = false, className, children }: { type?: DamageType | null; /** Centred on a column shared with words (the target-pick log's result column): the slot mirrored on the right. */ centre?: boolean; /** No symbol: the row's ring already says it is a roll (the GM's cards). The slot stays, so the figure keeps its place. */ bare?: boolean; className?: string; children: ReactNode }) {
  return <OnLine slot={SLOT_FIGURE} end={!centre} symbol={bare ? undefined : <FigureSymbol type={type} />} className={className} widest={[WIDEST]}><span className={TOTAL}>{children}</span></OnLine>;
}

/**
 * A typed sum over the total (a roll of several damage types): the 16 px sum in the total's box (WIDEST, laid in it unseen, no height), so
 * its figure stands on the total's line and its symbol in the total's slot. The line is as tall as the sum's capitals.
 */
export function SumOnLine({ type, amount, centre = false, className }: { type?: DamageType | null; amount: number; centre?: boolean; className?: string }) {
  // The first line gives its symbol's overhang back above it ((16 px - the 16 px capitals) / 2), so the column's box starts at the symbol's top
  // and the row's air is measured to it (rules §6: 16 px from the hairline to the first ink, r14a2, Meteor Swarm).
  return (
    <span data-dice-type={type ?? undefined} data-dice-sum="" className="flex h-[1cap] w-full items-center text-base first:mt-[calc((1rem-1cap)/2)]">
      {type && <span className="sr-only">{damageTypeName(type)}</span>}
      <OnLine slot={SLOT_FIGURE} end={!centre} symbol={<FigureSymbol type={type} />} className={className} widest={[WIDEST]}>
        <span className={cn('text-base leading-5 font-semibold lining-nums text-ink-secondary', CAP)}>{amount}</span>
      </OnLine>
    </span>
  );
}

/**
 * The total under typed sums (rules §6: stacked symbols one even step apart, the total's included): its line pulled up by half the
 * difference of the two cap heights (the total's 24 px capitals against the sums' 16 px ones: 1cap / 6 at 24 px), so its symbol is one
 * sum step under the last sum's. The ink between the last sum and the total is that much under --row-l2.
 */
export const AFTER_SUMS = 'text-2xl -mt-[calc(1cap/6)]';

/**
 * A variant for the dev pages (?grid=shared, r14a2; not a rule yet): a row whose right column is several lines (typed sums over the total,
 * Robin 19.12.: "nicht schwebend") on one line grid with the text.
 * Text block and column stand at the row's top, not centred, so the n-th sum stands on the n-th line of the text (both 16 px words, one
 * pitch: their capitals and --row-l2). The text starts as far down as the first sum's symbol overhangs its capitals, so that symbol is the
 * row's first ink, --row-air under the hairline, and the name's capitals and the first sum's share one top. Lines of another height (a row of
 * dice boxes, the fold) keep their own 16 px; from there the sums keep their even step instead (rules §6).
 */
export const ON_TEXT_LINES = '[&>.row-text]:self-start [&>.row-text]:text-base [&>.row-text]:pt-[calc((1rem-1cap)/2)] [&>.row-trail]:self-start';

/**
 * The outcome column of a roll against a number (Robin 18.12., 03/03b/06b/06g): one fixed width for every entry of a list
 * (--roll-result), the outcome word, the total above it or a status pill centred on its one middle line, with or without a number.
 */
export const RESULT_COLUMN = 'flex w-[var(--roll-result,6rem)] shrink-0 flex-col items-center justify-center gap-y-(--row-l2)';

/**
 * An ordinary entry in a list that holds combat events (rules §2: every figure of a value column on ONE line, Robin's repeated rule): its
 * column is the events' result column (--roll-result, set by the list) and its total stands on that column's middle with the symbol's slot
 * mirrored, the line the outcome words of the events' rows are centred on. From 56 rem of list the events' wide form takes over, whose totals
 * stand flush on the card's content line: so do these (the list is the container, @container).
 */
export const ON_RESULT_COLUMN = { column: 'w-(--roll-result,4.75rem) @min-[56rem]:w-auto', line: '@min-[56rem]:grid-cols-[minmax(1.375rem,1fr)_auto_0]' };

/**
 * The outcome of a roll against a number, as the log words it (rules: Hit / Miss, Critical written out, Success / Fail): 16 px bold in its
 * colour, on its capitals. `critical`: "Critical" over its word, in the word's colour, the two centred on each other.
 */
export function OutcomeWord({ outcome, critical = false }: { outcome: 'success' | 'fail' | 'hit' | 'miss' | 'critical' | null | undefined; critical?: boolean }) {
  if (!outcome) return null;
  const good = outcome === 'success' || outcome === 'hit' || outcome === 'critical';
  const word = cn('text-base leading-5 font-bold whitespace-nowrap capitalize', good ? 'text-success-ink' : 'text-danger-ink', CAP);
  if (!critical) return <span data-outcome={outcome} className={word}>{outcome}</span>;
  return <span data-outcome={outcome} data-critical="" className="flex flex-col items-center gap-y-(--row-l2)"><span className={word}>Critical</span><span className={word}>{outcome}</span></span>;
}

/** How long ago, as the dice log words it: "just now", "30s ago", "5m ago", then the time of day from an hour. */
export function stamp(timestamp: string): string {
  const diffSecs = Math.floor((Date.now() - new Date(timestamp).getTime()) / 1000);
  if (diffSecs < 10) return 'just now';
  if (diffSecs < 60) return `${diffSecs}s ago`;
  if (diffSecs < 3600) return `${Math.floor(diffSecs / 60)}m ago`;
  return new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/**
 * The roller's name after the time: a muted part behind the short hairline the rows' second lines use (index.css .library-row-parts). The hairline sits in
 * the gap before the part; the line is a clipped wrapping flex row, so a part that wraps under the name starts its line without one.
 */
export const ROLLER = "relative whitespace-nowrap text-sm font-normal text-ink-muted [text-box:trim-both_cap_alphabetic] before:absolute before:-left-[.53125rem] before:top-[calc((1cap-.875rem)/2)] before:h-3.5 before:w-px before:bg-ink/18 before:content-['']";

/** A rider's term in a damage roll's line: its name and its dice alone ("Hunter's Mark +1d6"). */
export const RIDER_TERM = /^(.+?) (\+\d*d\d+)$/;

interface DiceResultProps {
  roll: DiceRolledEvent;
  isCurrentUser: boolean;
  /**
   * Whether the person who rolled is a GM of this campaign. Read from the
   * campaign's own membership list rather than sent with the roll, so it
   * cannot be claimed by whoever is rolling.
   */
  rollerIsGM?: boolean;
  /** Two lines, as the compact layout's log draws a roll; the full card otherwise. */
  dense?: boolean;
  /**
   * A damage roll's sums by type (damageByType of the roll), ready added up, in the order rolled. More than one: a line per type
   * over the total; one: its symbol beside the total; null, or a roll that is not damage: the total alone. A sum of no type shows no symbol.
   */
  damageByType?: readonly HitPart[] | null;
  /** The dev pages' ?grid=shared (ON_TEXT_LINES): typed sums on the text's lines. Off: the column centred on the text block, as approved. */
  lineGrid?: boolean;
  /** The list holds combat events: the total stands on the events' result column (ON_RESULT_COLUMN). Off: flush right, as before. */
  onResultColumn?: boolean;
  /** Names who pressed the button, muted after the time ("28m ago | Tomas", the DM short label), where it is not the viewer; the dice panel leaves it for screen readers only. */
  showRoller?: boolean;
}

/**
 * Advantage and disadvantage in an entry's label line (Robin 19.12., B21 decided "B": the arrow alone, no word, at every width; rules 5: the
 * big arrows, rules 6: a state in its colour, never a pill): the arrow in the state's colour, its name in a tooltip (a tap on touch) and
 * for a screen reader. Placed straight in the label's 16 px line, so its middle is the label's capitals' middle: the wrapper (an inline
 * flex box, whose baseline is its bottom edge) is raised by half the label's cap height less half the 14 px arrow.
 */
const ON_LABEL_CAPS = '[vertical-align:calc(.35em-.4375rem)] supports-[vertical-align:1cap]:[vertical-align:calc(.5cap-.4375rem)]';
export function ModeMark({ mode }: { mode: 'advantage' | 'disadvantage' }) {
  const adv = mode === 'advantage';
  const Arrow = adv ? ArrowBigUp : ArrowBigDown;
  const word = adv ? 'Advantage' : 'Disadvantage';
  return (
    <span data-dice-mode={mode} className={cn('inline-flex', ON_LABEL_CAPS, adv ? 'text-success-ink' : 'text-danger-ink')}>
      <Tooltip content={`${word}.`} tap><Arrow aria-label={word} role="img" strokeWidth={2} className="block size-3.5" /></Tooltip>
    </span>
  );
}

/**
 * Display a single dice roll result with breakdown and animations
 */
export default function DiceResult({ roll, isCurrentUser, rollerIsGM, dense = false, damageByType: sumsByType, showRoller = false, lineGrid = false, onResultColumn = false }: DiceResultProps) {
  const { expression, result, breakdown, purpose, timestamp, secret } = roll;

  /**
   * A roll is about a character or a creature; the person who pressed the
   * button is context for it. Heading every entry with the roller meant a GM
   * covering for an absent player, or working through a room of NPCs, produced
   * a list that read as though the GM had rolled for themselves throughout.
   *
   * Whoever rolled is still named — the point is to show both, in the order
   * that answers "who is this roll for?" first.
   */
  const { realName, subject, attribution, shownRoller, secretTitle, secretWhose } = rollWords(roll, isCurrentUser, rollerIsGM);
  const hiddenMark = realName && <span className="font-normal text-ink-muted">{'\u00a0'}(hidden)</span>;

  /**
   * `breakdown` is a JSON column, so its type is a promise rather than a
   * guarantee — it is erased before the value is ever read. A row written by an
   * older version, restored from another instance, or imported can arrive
   * without `rolls`, and this component used to throw on it. Because the error
   * boundary sits at the page level, one such row took down the whole campaign:
   * no map, no roster, no chat.
   *
   * A roll that cannot be drawn in full still shows its expression and total,
   * which is the part anyone actually reads.
   */
  const detail = Array.isArray(breakdown?.rolls) ? breakdown.rolls : [];
  const operators = operatorsOf(breakdown?.formula, detail);

  // A critical is a single d20 kept, however it was written: `1d20`, `d20`,
  // advantage (`2d20kh1`) or disadvantage (`2d20kl1`). Looking only for a
  // group written `1d20` missed the commonest of them.
  const keptD20 = detail
    .filter((r) => r.type === 'dice' && r.sides === 20)
    .map((r) => r.kept ?? r.results ?? [])
    .filter((kept) => kept.length === 1)
    .map((kept) => kept[0]);
  const isCriticalSuccess = keptD20.includes(20);
  const isCriticalFail = keptD20.includes(1);

  // Color scheme based on result type
  const getResultColor = () => {
    if (isCriticalSuccess) return 'text-success-ink';
    if (isCriticalFail) return 'text-danger-ink';
    return 'text-ink';
  };

  /**
   * The Dice panel's log: one grid a roll. Line 1 says whose it is and what
   * for; line 2 the expression and its working, the dice as plain text with
   * a dropped die struck through. The right column holds the time, level
   * with line 1, and under it the total (a crit's mark under that), all
   * flush with the row's right edge; the total is centred in the room the
   * time leaves, so beside line 2 on a short row. Nothing is cut short: a
   * long name, purpose or row of dice wraps, and a line never starts with
   * the "·" or with a lone "(hidden)" or Secret mark.
   */
  if (dense) {
    const { kind, label } = rollKindLabel(roll);
    const what = splitReason(label, roll.purpose);
    // A damage or heal roll's slot level, term chips and damage type, from the line its purpose carries (rollParts).
    const parts = rollParts(kind, what.what);
    const mode = rollMode(breakdown);
    const crit = critText(kind, breakdown);
    const kindInk = (kind ? KIND_INK[kind]?.text : undefined) ?? 'text-ink-muted';
    const sums = sumsByType ?? [];
    // Where the right column shows the types (damageByType), the label line names the kind instead of repeating them; where it does not know them, the label line keeps them.
    const typesInLine = parts.damageTypes && !sums.some((sum) => sum.type) ? parts.damageTypes : null;
    // The symbol behind each dice term of the formula it belongs to; none where the roll does not say.
    const termTypes = damageTermTypes(roll);
    const kindWord = parts.damageTypes && !typesInLine ? KIND_WORD.damage : kind ? KIND_WORD[kind] : 'Roll';
    // The formula once: dice with their number, then the flat bonus. A flat number alone (the total says it), or a roll that rolled nothing, has none.
    const formula = autoFailed(roll.purpose) ? '' : displayExpression(expression, breakdown);
    const formulaLine = formula && !/^-?\d+$/.test(formula) ? <Formula text={formula} types={termTypes} /> : null;
    const hasChips = detail.some((group) => group.type === 'dice' && (group.results?.length ?? 0) > 0);
    // The die the roll is made of, in the leading ring: its first group of dice (a flat amount, or a d100, has no solid, so the plain dice).
    const firstDice = detail.find((r) => r.type === 'dice' && r.sides !== undefined);
    const face = firstDice?.sides !== undefined ? dieForExpression(`1d${firstDice.sides}`) : null;
    const total = <><span className="sr-only">= </span>{result}</>;
    // A giant roll (more than FOLD_AT dice) folds to "[die] 40 dice" and a chevron (Robin 19.12., B4); its sums per type are the right column's.
    const diceCount = detail.reduce((n, group) => n + (group.type === 'dice' ? group.results?.length ?? 0 : 0), 0);
    const sides = new Set(detail.flatMap((group) => (group.type === 'dice' && group.sides !== undefined ? [group.sides] : [])));
    const foldDice = (boxes: ReactNode) => (diceCount > FOLD_AT ? <DiceFold count={diceCount} face={sides.size === 1 ? face : null}>{boxes}</DiceFold> : boxes);
    return (
      <motion.div
        initial={{ opacity: 0, y: -10, scale: 0.95 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.3, ease: 'easeOut' }}
        data-dice-card
        // The app's one row (index.css ROWS): a ring, the text block and the total; the hairline over a row that follows a row is the rows' own.
        className={cn('row row-lead', lineGrid && sums.length > 1 && ON_TEXT_LINES)}
      >
        <span aria-hidden="true" className="row-ring">
          <span className="grid size-full place-items-center rounded-full bg-surface-light text-ink ring-2 ring-inset ring-ink-muted">
            {face !== null ? <DieIcon face={face} size={24} /> : <Dices className="size-5 text-accent-ink" />}
          </span>
        </span>
        <div className="row-text">
          {/* Line 1: who in the accent, semibold; the time muted after it. The Secret pill overhangs the capitals by 4 px above and
              below (its box is the line's 1cap), so the line keeps its height and the pill's centre is the capitals'. */}
          <div data-dice-line="name" className="row-title flex items-start gap-2 text-base">
            <span className={cn('min-w-0 [overflow-wrap:anywhere]', showRoller && shownRoller ? 'flex flex-wrap content-start items-center gap-y-(--row-l2) overflow-x-clip' : CAP)}>
              <span className={cn('min-w-0', CAP, showRoller && shownRoller && 'mr-4')}>
                <span className="font-semibold text-brand-ink">{subject}</span>
                {hiddenMark}
                <span className={cn('ml-2 whitespace-nowrap text-sm font-normal text-ink-muted', TIME_LINE)}>{stamp(timestamp)}</span>
                {/* Who pressed the button (another user than the viewer): only the name, muted after the time behind the rows' short hairline; the sentence stays for screen readers. */}
                {attribution && <span className="sr-only"> {attribution}</span>}
              </span>
              {showRoller && shownRoller && <span aria-hidden="true" className={ROLLER}>{shownRoller}</span>}
            </span>
            {secret && (
              <span title={secretTitle} className="flex h-[1cap] shrink-0 items-center">
                <StatusPill tone="brand">
                  Secret
                  {secretWhose && <span className="sr-only">{secretWhose}</span>}
                </StatusPill>
              </span>
            )}
          </div>
          {/* Line 2: the kind word or the damage types, the label and the mode, in parts. A part that does not fit goes whole under the
              one before it, --row-l2 of ink below (a label that wraps as one text keeps its 20 px lines). The 14 px words stand on the
              label's baseline (rules §6); the label's capitals are --row-l2 under the name. */}
          <div
            data-dice-line="what"
            className={cn(LINE_GAP, 'text-base leading-(--row-l2-lh) text-ink-muted [overflow-wrap:anywhere]', CAP)}
          >
            {/* A typed damage roll names its type with its symbol ("PIERCING"), on the cap band of the 12 px word; a hit with riders names each type, 8 px apart. */}
            {typesInLine
              ? typesInLine.map((type, i) => (
                // The space between two types (4 px of the line's own font) and 4 px of margin make the 8 px of the rules.
                <Fragment key={type}>
                  {i > 0 && ' '}
                <span className={cn(SMALL_WORD, i > 0 && 'ml-1', kindInk)}>
                  <DamageTypeIcon type={type} size={14} className="mr-1 inline-block [vertical-align:calc(.35em-.4375rem)] supports-[vertical-align:1cap]:[vertical-align:calc(.5cap-.4375rem)]" />
                  {damageTypeName(type)}
                </span>
                </Fragment>
              ))
              : <span className={cn(SMALL_WORD, kindInk)}>{kindWord}</span>}
            {' '}
            {/* Who in the accent, what in bold ink, the rules' reason muted (log lines, ui-design-rules). "2nd level" never breaks, so "level" never stands alone (r14a2). */}
            {label && (
              <span>
                <What>{parts.what}</What>{parts.at && <span>{` ${parts.at.replace(/ level$/, '\u00a0level')}`}</span>}{what.reason && <span>{` · ${what.reason}`}</span>}
                {mode && (
                  <>
                    {' '}
                    <ModeMark mode={mode} />
                  </>
                )}
              </span>
            )}
          </div>
          {/* The dice, as the numbers they rolled, and the formula after them (16/20 muted like the title, rules §6), wrapping whole under them. */}
          {(hasChips || formulaLine) && (
          <div className={cn(LINE_GAP, 'flex flex-wrap items-center gap-x-u12 gap-y-(--row-l2)')}>
            {foldDice(<RolledBoxes roll={roll} kind={kind} />)}
            {formulaLine && <span data-dice-line="expr" className={cn('min-w-0 text-base leading-(--row-l2-lh) text-ink-muted lining-nums [overflow-wrap:anywhere]', CAP)}>{formulaLine}</span>}
            <RerollNote roll={roll} label={label} />
          </div>
          )}
          {/* The chips: a critical's word, the terms the rules added (a feature's bonus in the brand outline, dice counted at their highest in green), a rider's die beside its name. */}
          {(crit || autoFailed(roll.purpose) || parts.terms.length > 0) && (
            <div data-dice-terms className={cn(LINE_GAP, 'flex flex-wrap gap-u8')}>
              {crit && <StatusPill key="crit" size="md" tone={crit.tone === 'success' ? 'ok' : 'danger'}>{crit.text.replace('\n', ' ')}</StatusPill>}
              {autoFailed(roll.purpose) && <span data-dice-autofail className="inline-flex"><StatusPill size="md" tone="danger">Automatic failure</StatusPill></span>}
              {parts.terms.map((term) => {
                // A rider's die ("Hunter's Mark +1d6") as its die beside the name, not as text (ui rules: rolled extras).
                const rider = term.text.match(RIDER_TERM);
                const riderFace = rider ? dieForExpression(rider[2]) : null;
                return rider && riderFace !== null
                  ? <StatusPill key={term.text} size="md" tone={term.tone} icon={<DieIcon face={riderFace} size={14} label={rider[2]} className="shrink-0" />}>{rider[1]}</StatusPill>
                  : <StatusPill key={term.text} size="md" tone={term.tone}>{term.text}</StatusPill>;
              })}
            </div>
          )}
        </div>
        {/* The right column: the total, one column wide for every row of the log (the list sets --roll-widest to its widest), flush on
            the row's right line, so the numbers line up. A damage roll with its types: a line per type (symbol, sum) over the total, or the one type's symbol beside it. */}
        <span data-dice-right className="row-trail">
          <span className={cn(RIGHT_COLUMN, onResultColumn && ON_RESULT_COLUMN.column)}>
            {sums.length > 1 ? (
              <>
                {/* Every symbol in the slot left of the figure box (one x in every line and entry), every sum on the total's line, in its box.
                    The line is as tall as the sum's capitals, so the ink of every number stands 12 px from the next; the symbol hangs over it. */}
                {sums.map(({ type, amount }, i) => <SumOnLine key={i} type={type} amount={amount} centre={onResultColumn} className={onResultColumn ? ON_RESULT_COLUMN.line : undefined} />)}
                <TotalOnLine centre={onResultColumn} className={cn(AFTER_SUMS, onResultColumn && ON_RESULT_COLUMN.line)}>{total}</TotalOnLine>
              </>
            ) : sums.length === 1 && sums[0].type ? (
              <span data-dice-type={sums[0].type} className="contents">
                <span className="sr-only">{damageTypeName(sums[0].type)}</span>
                <TotalOnLine type={sums[0].type} centre={onResultColumn} className={onResultColumn ? ON_RESULT_COLUMN.line : undefined}>{total}</TotalOnLine>
              </span>
            ) : <TotalOnLine centre={onResultColumn} className={onResultColumn ? ON_RESULT_COLUMN.line : undefined}>{total}</TotalOnLine>}
          </span>
        </span>
      </motion.div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: -10, scale: 0.95 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.3, ease: 'easeOut' }}
      // No box of its own: the dialog or the list holding it is the surface.
      className="py-u12"
    >
      {/* Header: User, Character, Purpose */}
      <div className="flex items-start justify-between mb-2">
        <div className="flex-1 min-w-0">
          {/* One run of text beside the icon, so a long name wraps under itself. */}
          <div className="flex items-start gap-2 mb-1">
            <User className="w-4 h-4 mt-0.5 shrink-0 text-ink-secondary" />
            <span className="min-w-0 text-sm [overflow-wrap:anywhere]">
              <span className="font-medium text-ink">{subject}</span>
              {hiddenMark}
              {/* Every secret roll in the list is labelled, whoever is looking.
                  It used to be marked only on someone *else's* roll — the DM's
                  audit view — which left your own secret rolls indistinguishable
                  from open ones now that they appear in the list at all. */}
              {secret && (
                <>
                  {'\u00a0'}
                  <span title={secretTitle} className="ml-1 inline-block whitespace-nowrap">
                    <StatusPill tone="brand" icon={EyeOff}>Secret{secretWhose}</StatusPill>
                  </span>
                </>
              )}
              {attribution && (
                <span className="text-xs text-ink-secondary">
                  {' '}{attribution}
                </span>
              )}
            </span>
          </div>

          {purpose && (
            <div className="flex items-center gap-1 text-xs text-ink-secondary">
              <Target className="w-3 h-3 shrink-0" />
              <span className="min-w-0 [overflow-wrap:anywhere]">{purpose}</span>
            </div>
          )}
        </div>

        <span className="text-xs text-ink-muted ml-2 shrink-0">
          {stamp(timestamp)}
        </span>
      </div>

      {/* Expression and Result */}
      {/* The words on one baseline (the die symbol alone centres on the line). */}
      <div className="flex items-baseline gap-3 mb-2">
        <div className="flex items-baseline gap-2">
          <Dices className="size-5 shrink-0 self-center text-brand-ink" aria-hidden="true" />
          <span className="text-sm font-mono text-ink">
            {expression}
          </span>
        </div>
        <div className="flex items-baseline gap-1">
          <span className="text-xs text-ink-muted">=</span>
          <motion.span
            initial={{ scale: 1.5, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ duration: 0.4, delay: 0.1 }}
            className={`text-2xl font-bold ${getResultColor()}`}
          >
            {result}
          </motion.span>
        </div>
      </div>

      {/* Breakdown */}
      <div className="mt-u12 pt-u12 border-t border-ink/12">
        <div className="text-xs text-ink-secondary space-y-1">
          {/* Formula */}
          {breakdown?.formula && (
            <div className="font-mono">
              <span>Formula: </span>
              {breakdown.formula}
            </div>
          )}

          {/* Individual dice rolls */}
          <div className="flex flex-wrap gap-2">
            {detail.map((roll, idx) => (
              <div key={idx} className="flex items-center gap-1">
                {roll.type === 'dice' && roll.notation && (
                  <div className="inline-flex items-center gap-1 bg-fill px-2 py-1 rounded-md">
                    <span className="font-mono text-xs">{roll.notation}:</span>
                    <div className="flex gap-1">
                      {roll.results?.map((r, rIdx) => {
                        const isKept = keptMarks(roll)[rIdx];
                        const isCrit20 = r === 20 && roll.sides === 20;
                        const isCrit1 = r === 1 && roll.sides === 20;

                        return (
                          <span
                            key={rIdx}
                            className={`
                              font-mono text-xs px-1 rounded
                              ${!isKept ? 'line-through' : ''}
                              ${!isKept && !isCrit20 && !isCrit1 ? 'text-ink-muted' : ''}
                              ${isCrit20 ? 'bg-success/15 text-success-ink font-bold' : ''}
                              ${isCrit1 ? 'bg-danger/15 text-danger-ink font-bold' : ''}
                            `}
                          >
                            {r}
                          </span>
                        );
                      })}
                    </div>
                    {roll.total !== undefined && (
                      <span className="font-mono text-xs">
                        = {roll.total}
                      </span>
                    )}
                  </div>
                )}

                {roll.type === 'modifier' && roll.value !== undefined && (
                  <div data-modifier className="inline-flex items-center gap-1 bg-fill px-2 py-1 rounded-md">
                    <span className="font-mono text-xs">
                      {modifierText(roll.value, operators[idx])}
                    </span>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Critical indicator */}
      {(isCriticalSuccess || isCriticalFail) && (
        <motion.div
          initial={{ opacity: 0, scale: 0.8 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.3, delay: 0.2 }}
          className={`
            mt-u12 pt-u12 border-t border-ink/12 text-center text-sm font-bold
            ${isCriticalSuccess ? 'text-success-ink' : ''}
            ${isCriticalFail ? 'text-danger-ink' : ''}
          `}
        >
          <span className="inline-flex items-center justify-center gap-2">
            {isCriticalSuccess ? <PartyPopper className="size-4 shrink-0" aria-hidden="true" /> : <Skull className="size-4 shrink-0" aria-hidden="true" />}
            {isCriticalSuccess ? 'CRITICAL SUCCESS!' : 'CRITICAL FAIL!'}
          </span>
        </motion.div>
      )}
    </motion.div>
  );
}

/**
 * The dice a feature rolled again, each with its reason: "Lucky: 1 → 14". From the roll's own dice, since the server writes
 * them into the purpose alone and the log draws the label; left out where the label holds them (a roll without a kind).
 */
export function RerollNote({ roll, label = '' }: { roll: Pick<DiceRolledEvent, 'breakdown'>; label?: string }) {
  const notes = (Array.isArray(roll.breakdown?.rolls) ? roll.breakdown.rolls : []).flatMap((group) => (group.rerolls ?? []).map((r) => rerollLogText([r]))).filter((text) => !label.includes(text));
  if (notes.length === 0) return null;
  return (
    <div data-dice-rerolls className="flex flex-wrap gap-x-u12 gap-y-(--row-l2) text-base leading-(--row-l2-lh) text-ink-muted lining-nums">
      {notes.map((text, i) => <span key={i} className={cn('min-w-0 [overflow-wrap:anywhere]', CAP)}>{text}</span>)}
    </div>
  );
}

/** A roll's dice as boxes, as the log draws them: the kept die of advantage and disadvantage in the state's colour, a dropped one struck through, a critical's marked. `kind`: the roll's, as rollKindLabel reads it. */
export function RolledBoxes({ roll: { breakdown }, kind }: { roll: Pick<DiceRolledEvent, 'breakdown'>; kind: RollKind | null }) {
  const detail = Array.isArray(breakdown?.rolls) ? breakdown.rolls : [];
  const mode = rollMode(breakdown);
  const crit = critText(kind, breakdown);
  return (
    <DieRow className="empty:hidden">
      {detail.flatMap((group, g) => {
        if (group.type !== 'dice') return [];
        const kept = keptMarks(group);
        return (group.results ?? []).map((face, i) => {
          const isCrit = crit !== null && kept[i] && face === crit.face;
          // cn does not merge classes, so the plain border colour is left
          // off a marked die: the stylesheet order would decide otherwise.
          const marked = isCrit || (mode !== null && group.sides === 20 && kept[i]);
          return (
            <DieBox
              key={`${g}-${i}`}
              className={cn(
                !marked && 'border border-ink/20',
                mode && group.sides === 20 && kept[i] && !isCrit && cn('border-2 font-extrabold', mode === 'advantage' ? 'border-success' : 'border-danger'),
                !kept[i] && 'text-ink-muted line-through',
                isCrit && crit.face === 20 && 'border-2 border-warning-ink font-extrabold text-warning-ink',
                isCrit && crit.face === 1 && 'border-2 border-ink-muted font-extrabold'
              )}
            >
              {face}
              {!kept[i] && <span className="sr-only"> dropped</span>}
            </DieBox>
          );
        });
      })}
    </DieRow>
  );
}

/** A number in a roll's formula: a group of dice's total or a modifier. */
const FORMULA_NUMBER = /^\d+$/;

/**
 * The operator the formula writes before each group of a roll, in the
 * groups' order ('' for the first, or after a bracket), or an empty list
 * where the formula does not name the groups one for one. The server stores
 * a modifier as the number written, and what was done with it only here:
 * `1d20-1` is the groups 1d20 and 1, with the formula "13 - 1".
 */
function operatorsOf(formula: string | undefined, detail: DiceRollDetail[]): string[] {
  const tokens = typeof formula === 'string' ? formula.split(' ').filter(Boolean) : [];
  const numbers = tokens.flatMap((token, at) => (FORMULA_NUMBER.test(token) ? [at] : []));
  if (numbers.length !== detail.length) return [];
  return numbers.map((at) => (at > 0 && /^[-+*/]$/.test(tokens[at - 1]) ? tokens[at - 1] : ''));
}

/** A modifier's chip: the number with what the roll did with it, "+2", "-1", "×2" or "÷2". */
function modifierText(value: number, operator: string | undefined): string {
  if (operator === '-') return `-${value}`;
  if (operator === '*') return `×${value}`;
  if (operator === '/') return `÷${value}`;
  return `${value >= 0 ? '+' : ''}${value}`;
}

/**
 * Which of a group's dice it kept, by position. Counted, not looked up by
 * value: with equal values, as [14, 14] keeping one, looking each up marked
 * every one kept and struck none through.
 */
function keptMarks(roll: { results?: number[]; kept?: number[] }): boolean[] {
  const results = roll.results ?? [];
  if (!roll.kept) return results.map(() => true);
  const left = new Map<number, number>();
  for (const value of roll.kept) left.set(value, (left.get(value) ?? 0) + 1);
  return results.map((value) => {
    const remaining = left.get(value) ?? 0;
    if (remaining === 0) return false;
    left.set(value, remaining - 1);
    return true;
  });
}

/**
 * A roll's formula in readable form ("2d8 + 1d6 + 4"): every dice term as its die with its number, on the cap band of the 14 px
 * words (the live DieIcon at the damage symbol's size), the damage type's symbol directly behind it where the roll says which
 * type that term is of (`types`, one per dice term in order; a flat part has none); the rest as written.
 */
export function Formula({ text, types }: { text: string; types?: ReadonlyArray<DamageType | null> | null }) {
  const pieces = text.split(/(\d*d\d+(?:k[hl]\d+|dl\d+)?)/gi);
  // The terms and the types must be the same count: a formula shown as written (a product, a bracket) cannot say which term is which.
  const typed = types && types.length === Math.floor(pieces.length / 2) ? types : null;
  return (
    <>
      {pieces.map((piece, i) => {
        const face = i % 2 === 1 ? dieForExpression(piece) : null;
        if (face === null) return piece;
        const type = typed?.[(i - 1) / 2];
        return (
          <span key={i} className="whitespace-nowrap">
            <DieIcon face={face} size={14} className="mr-1 inline-block [vertical-align:calc(.35em-.4375rem)] supports-[vertical-align:1cap]:[vertical-align:calc(.5cap-.4375rem)]" />
            {piece}
            {type && (
              <>
                <DamageTypeIcon type={type} size={14} className="ml-1 inline-block [vertical-align:calc(.35em-.4375rem)] supports-[vertical-align:1cap]:[vertical-align:calc(.5cap-.4375rem)]" />
                <span className="sr-only">{damageTypeName(type)}</span>
              </>
            )}
          </span>
        );
      })}
    </>
  );
}
