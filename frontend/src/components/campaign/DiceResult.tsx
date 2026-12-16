import { Fragment, type CSSProperties, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { Dices, EyeOff, PartyPopper, Skull, Target, User } from 'lucide-react';
import { StatusPill } from '@/components/ui';
import { DieIcon } from '@/components/ui/DieButton';
import { What } from '@/components/ui/FeedLine';
import { dieForExpression } from '@/utils/rollFormula';
import DamageTypeIcon, { damageTypeName } from '@/components/ui/DamageTypeIcon';
import { CampaignRole, type DiceRollDetail, type DiceRolledEvent } from '@/types';
import { CAMPAIGN_ROLE_SHORT } from '@/utils/campaignRoles';
import type { DamageType } from '@/utils/rules/effects/model';
import type { HitPart } from '@/utils/rules/effects';
import { damageByType } from '@/utils/rules/effects/damageParts';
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

/** Words centred on their cap height (text-box; Safari 17 centres the line box). */
const CAP = '[text-box:trim-both_cap_alphabetic]';
// Smaller words in a 16 px line, placed by eye (Robin 15.12., variant C): the small words on the middle of the label's capitals,
// then the label and the pill 1 px (--row-lift) up, and the lowercase time .25 px over the name's middle.
const MID_12 = '[vertical-align:.119em]';
/** The lowercase time beside a name, .25 px over its middle; the sheet's roll log sets its cards' time the same way. */
export const TIME_LINE = '[vertical-align:.069em]';
// The small word is centred on the label's capitals (its 12 px capitals hang .119 em under the label's 16 px ones) and stands --row-lift under that
// centre: the label and the pill are 1 px over it. The label itself sits where its capitals are --row-l2 under the name.
const SMALL_DROP = '[vertical-align:calc(.119em-var(--row-lift))]';
// One word of the kind or damage column of an entry's label line.
const SMALL_WORD = 'text-xs leading-4 font-bold uppercase tracking-[.05em] whitespace-nowrap';
// Every gap between two lines of an entry, and between a wrapped part and the part before it: --row-l2 of ink.
const LINE_GAP = 'mt-(--row-l2)';
/** The total, in capitals only, as wide as its digits: the column's width and the centring are RIGHT_COLUMN's and TotalLine's. */
export const TOTAL = cn('text-2xl leading-8 font-extrabold lining-nums text-ink', CAP);

/**
 * The right column of an entry, the same width for every entry of a list so every total is centred on one line: the area the total
 * and the groups of a typed sum (symbol and sum) are centred in (--roll-total, or the widest group, --roll-group), and, where an entry
 * has one type, the slot (--roll-slot, 0 or 1) left of it that holds the symbol beside the total. 24 px type, so ch is the total's.
 */
export const RIGHT_COLUMN = 'flex min-w-[calc(max(var(--roll-total,2ch),1.5rem+var(--roll-group,0)*1ch)+var(--roll-slot,1)*1.5rem)] flex-col items-stretch gap-y-(--row-l2) pl-[calc(var(--roll-slot,1)*1.5rem)] text-2xl';

/**
 * The style a list of rolls sets: one total column as wide as the longest total (`extra`: totals of other cards in the list, as
 * text), as wide as the widest group of symbol and sum of a roll with several types (in the total's own ch: a 16 px sum is 2/3 of
 * it), and with the slot for the symbol of a roll with one type.
 */
export function rollColumns(rolls: readonly DiceRolledEvent[], extra: readonly string[] = []): CSSProperties {
  const digits = Math.max(2, ...rolls.map((r) => String(r.result).length), ...extra.map((t) => t.length));
  const typed = rolls.map((r) => (damageByType(r) ?? []).filter((sum) => sum.type));
  const group = Math.max(0, ...typed.filter((sums) => sums.length > 1).map((sums) => (2 / 3) * Math.max(...sums.map((sum) => String(sum.amount).length))));
  return { '--roll-total': `${digits}ch`, '--roll-group': group, '--roll-slot': 1 } as CSSProperties;
}

/** The symbol of a number of the right column, in the 24 px slot left of it: the damage type's, else the plain dice (a roll without a solid, as the ring's). Decorative. */
export function SlotSymbol({ type }: { type?: DamageType | null }) {
  return (
    <span aria-hidden="true" className="absolute inset-y-0 right-full mr-u8 flex items-center">
      {type ? <DamageTypeIcon type={type} size={16} /> : <Dices className="size-4 text-ink-secondary" />}
    </span>
  );
}

/**
 * A number of the right column, centred in the number column. Its symbol, and the word before it (`before`), follow the number's own
 * box, 12 px of ink apart whatever its digits (Robin 16.12.); the 16 px symbols carry 1/12 of air on each side. `pinned`: the symbol
 * stays in the slot, on one line with the symbols of the sums above (a roll with several types).
 */
export function TotalLine({ type, before, pinned, children }: { type?: DamageType | null; before?: ReactNode; pinned?: boolean; children: ReactNode }) {
  if (pinned) return <span className="relative flex justify-center"><SlotSymbol type={type} />{children}</span>;
  return (
    <span className="flex justify-center">
      <span className="relative flex">
        <span className="absolute inset-y-0 right-full mr-[calc(.75rem-1rem/12)] flex items-center gap-[calc(.75rem-1rem/12)]">
          {before}
          <span aria-hidden="true" className="flex shrink-0 items-center">{type ? <DamageTypeIcon type={type} size={16} /> : <Dices className="size-4 text-ink-secondary" />}</span>
        </span>
        {children}
      </span>
    </span>
  );
}

/** How long ago, as the dice log words it: "just now", "30s ago", "5m ago", then the time of day from an hour. */
export function stamp(timestamp: string): string {
  const diffSecs = Math.floor((Date.now() - new Date(timestamp).getTime()) / 1000);
  if (diffSecs < 10) return 'just now';
  if (diffSecs < 60) return `${diffSecs}s ago`;
  if (diffSecs < 3600) return `${Math.floor(diffSecs / 60)}m ago`;
  return new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/** The roller's name after the time: a muted part behind the short hairline the rows' second lines use (index.css .library-row-parts), whole on a wrapped line. */
const ROLLER = "relative inline-block whitespace-nowrap pl-4 text-sm font-normal text-ink-muted [text-box:trim-both_cap_alphabetic] before:absolute before:left-[.46875rem] before:top-[calc((1cap-.875rem)/2)] before:h-3.5 before:w-px before:bg-ink/18 before:content-['']";

/** A rider's term in a damage roll's line: its name and its dice alone ("Hunter's Mark +1d6"). */
const RIDER_TERM = /^(.+?) (\+\d*d\d+)$/;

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
  /** Names who pressed the button, muted after the time ("28m ago | Tomas", the DM short label), where it is not the viewer; the dice panel leaves it for screen readers only. */
  showRoller?: boolean;
  /** The timeline's turn look: this entry's creature is the one whose turn it is, and the turn header names it with the time, so the entry starts with its kind and label (name and time stay for screen readers; the Secret pill and the roller follow the label). */
  nameInTurnLine?: boolean;
  /** The timeline's rail: where this entry stands among the rings of its round (the line runs from the first ring to the last). */
  rail?: 'first' | 'mid' | 'last';
}

/**
 * Display a single dice roll result with breakdown and animations
 */
export default function DiceResult({ roll, isCurrentUser, rollerIsGM, dense = false, damageByType: sumsByType, showRoller = false, nameInTurnLine = false, rail }: DiceResultProps) {
  const { userName, characterName, expression, result, breakdown, purpose, timestamp, secret } = roll;

  /**
   * A roll is about a character or a creature; the person who pressed the
   * button is context for it. Heading every entry with the roller meant a GM
   * covering for an absent player, or working through a room of NPCs, produced
   * a list that read as though the GM had rolled for themselves throughout.
   *
   * Whoever rolled is still named — the point is to show both, in the order
   * that answers "who is this roll for?" first.
   */
  // A deleted account's rolls stay in the history with no one attached.
  const roller = userName ?? 'a deleted account';
  // A GM's copy of a roll for a token kept from the table carries its own
  // name (`realName`, never in a player's copy): shown in place of the
  // placeholder, marked "(hidden)". Keyed on the field alone, so a secret
  // initiative roll that keeps the real name in `characterName` is unchanged.
  const realName = roll.realName || null;
  const subject = realName ?? (characterName || userName || 'A deleted account');
  const hiddenMark = realName && <span className="font-normal text-ink-muted">{'\u00a0'}(hidden)</span>;
  const attribution = characterName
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

  // A secret roll's mark. The wording differs because the cases mean
  // different things: yours is hidden from the other players (from the
  // players, when you are the GM, who has no GM to see it), and the one you
  // are reading as GM is somebody else's.
  const secretTitle = isCurrentUser
    ? rollerIsGM ? 'Hidden from the players' : 'Hidden from the other players — your DM can still see it'
    : 'A player rolled this secretly; you see it as DM';
  const secretWhose = isCurrentUser ? '' : ' (DM view)';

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
    // 5E 2014: only an attack has a critical, so a save and a check end in success or fail alone.
    const crit = roll.aim && kind !== 'attack' ? null : critText(kind, breakdown);
    const outcome = roll.aim?.outcome;
    const outcomeInk = outcome?.good ? 'text-success-ink' : 'text-danger-ink';
    // How it ended, beside the total from a tablet up, under it on a phone (Robin 16.12.).
    const beside = outcome && (
      <span data-dice-outcome="beside" className={cn('hidden flex-col items-center gap-y-(--row-l2) whitespace-nowrap text-sm leading-5 font-semibold min-[46rem]:flex', outcomeInk)}>
        {crit && <span className={CAP}>Critical</span>}
        <span className={CAP}>{outcome.text}</span>
      </span>
    );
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
    const total = (
      <span className={TOTAL}>
        <span className="sr-only">= </span>
        {result}
      </span>
    );
    return (
      <motion.div
        initial={{ opacity: 0, y: -10, scale: 0.95 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.3, ease: 'easeOut' }}
        data-dice-card
        data-rail={rail}
        // The app's one row (index.css ROWS): a ring, the text block and the total; the hairline over a row that follows a row is the rows' own.
        className="row row-lead"
      >
        <span aria-hidden="true" className="row-ring">
          <span className="grid size-full place-items-center rounded-full bg-surface-light text-ink ring-2 ring-inset ring-ink-muted">
            {face !== null ? <DieIcon face={face} size={24} /> : <Dices className="size-5 text-accent-ink" />}
          </span>
        </span>
        <div className="row-text">
          {/* Line 1: who in the accent, semibold; the time muted after it. The Secret pill overhangs the capitals by 4 px above and
              below (its box is the line's 1cap), so the line keeps its height and the pill's centre is the capitals'. */}
          {nameInTurnLine ? (
            // The turn look: the turn line over the entries names the creature and the time, so this entry starts with its kind and label; screen readers still hear both.
            <span data-dice-line="name" className="sr-only">{subject}{realName && ' (hidden)'} {stamp(timestamp)}{attribution && ` ${attribution}`}</span>
          ) : (
          <div data-dice-line="name" className="row-title flex items-start gap-2 text-base">
            <span className={cn('min-w-0 [overflow-wrap:anywhere]', CAP)}>
              <span className="font-semibold text-brand-ink">{subject}</span>{hiddenMark}
              <span className={cn('ml-2 whitespace-nowrap text-sm font-normal text-ink-muted', TIME_LINE)}>{stamp(timestamp)}</span>
              {/* Who pressed the button (another user than the viewer): only the name, muted after the time behind the rows' short hairline; the sentence stays for screen readers. */}
              {showRoller && shownRoller
                ? <><span className="sr-only"> {attribution}</span><span aria-hidden="true" className={cn(ROLLER, TIME_LINE)}>{shownRoller}</span></>
                : attribution && <span className="sr-only"> {attribution}</span>}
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
          )}
          {/* Line 2: the kind word or the damage types, the label and the mode, in parts. A part that does not fit goes whole under the
              one before it, --row-l2 of ink below (a label that wraps as one text keeps its 20 px lines). The small words stand on the
              middle of the label's capitals, 1 px (--row-lift) under it (the label and the pill stand that much over them); the label's
              capitals are --row-l2 under the name. */}
          <div
            data-dice-line="what"
            className={cn(!nameInTurnLine && LINE_GAP, 'text-base leading-5 text-ink-muted [overflow-wrap:anywhere]', CAP)}
          >
            {/* A typed damage roll names its type with its symbol ("PIERCING"), on the cap band of the 12 px word; a hit with riders names each type, 8 px apart. */}
            {typesInLine
              ? typesInLine.map((type, i) => (
                // The space between two types (4 px of the line's own font) and 4 px of margin make the 8 px of the rules.
                <Fragment key={type}>
                  {i > 0 && ' '}
                <span className={cn(SMALL_WORD, SMALL_DROP, i > 0 && 'ml-1', kindInk)}>
                  <DamageTypeIcon type={type} size={14} className="mr-1 inline-block [vertical-align:calc(.35em-.4375rem)] supports-[vertical-align:1cap]:[vertical-align:calc(.5cap-.4375rem)]" />
                  {damageTypeName(type)}
                </span>
                </Fragment>
              ))
              : <span className={cn(SMALL_WORD, SMALL_DROP, kindInk)}>{kindWord}</span>}
            {' '}
            {/* Who in the accent, what in bold ink, the rules' reason muted (log lines, ui-design-rules). */}
            {label && (
              <span>
                <What>{parts.what}</What>{parts.at && <span>{` ${parts.at}`}</span>}{what.reason && <span>{` · ${what.reason}`}</span>}
                {mode && (
                  <>
                    {' '}
                    <span data-dice-mode className={cn('-my-1 inline-flex text-xs', MID_12)}>
                      <StatusPill tone={mode === 'advantage' ? 'ok' : 'danger'}>{mode === 'advantage' ? 'Advantage' : 'Disadvantage'}</StatusPill>
                    </span>
                  </>
                )}
              </span>
            )}
            {/* The turn look: what line 1 held after the name moves behind the label, whole (a pill never wraps in two) or not at all. */}
            {nameInTurnLine && secret && (
              <>
                {' '}
                <span title={secretTitle} className={cn('-my-1 inline-flex text-xs', MID_12)}>
                  <StatusPill tone="brand">Secret{secretWhose && <span className="sr-only">{secretWhose}</span>}</StatusPill>
                </span>
              </>
            )}
            {nameInTurnLine && showRoller && shownRoller && <span aria-hidden="true" className={cn(ROLLER, TIME_LINE)}>{shownRoller}</span>}
          </div>
          {/* Whom or what the roll is against, the number it is compared with and how it ended: the rows' second line, its parts behind short hairlines. */}
          {(roll.aim?.what || roll.aim?.versus) && (
            <div data-dice-line="aim" className="row-line text-sm">
              <span className="library-row-parts">
                {roll.aim.what && <span>{roll.aim.what.word} <span className={cn('font-semibold', roll.aim.what.word === 'on' ? 'text-brand-ink' : 'text-ink')}>{roll.aim.what.name}</span></span>}
                {roll.aim.versus && <span>{roll.aim.versus}</span>}
              </span>
            </div>
          )}
          {/* The dice, as the numbers they rolled, and the formula after them (14/20 muted), wrapping whole under them. */}
          {(hasChips || formulaLine) && (
          <div className={cn(LINE_GAP, 'flex flex-wrap items-center gap-x-u12 gap-y-(--row-l2)')}>
            <div className="flex flex-wrap items-center gap-u4 empty:hidden">
              {detail.flatMap((group, g) => {
                if (group.type !== 'dice') return [];
                const kept = keptMarks(group);
                return (group.results ?? []).map((face, i) => {
                  const isCrit = crit !== null && kept[i] && face === crit.face;
                  // cn does not merge classes, so the plain border colour is left
                  // off a marked die: the stylesheet order would decide otherwise.
                  const marked = isCrit || (mode !== null && kept[i]);
                  return (
                    <span
                      key={`${g}-${i}`}
                      className={cn(
                        'inline-flex h-6 min-w-6 items-center justify-center rounded-md bg-fill px-u4 font-mono text-sm lining-nums text-ink',
                        !marked && 'border border-ink/20',
                        mode && kept[i] && !isCrit && cn('border-2 font-extrabold', mode === 'advantage' ? 'border-success' : 'border-danger'),
                        !kept[i] && 'text-ink-muted line-through',
                        isCrit && crit.face === 20 && 'border-2 border-warning-ink font-extrabold text-warning-ink',
                        isCrit && crit.face === 1 && 'border-2 border-ink-muted font-extrabold'
                      )}
                    >
                      {face}
                      {!kept[i] && <span className="sr-only"> dropped</span>}
                    </span>
                  );
                });
              })}
            </div>
            {formulaLine && <span data-dice-line="expr" className={cn('min-w-0 text-sm leading-5 text-ink-muted lining-nums [overflow-wrap:anywhere]', CAP)}>{formulaLine}</span>}
          </div>
          )}
          {/* The chips: a critical's word, the terms the rules added (a feature's bonus in the brand outline, dice counted at their highest in green), a rider's die beside its name. */}
          {((crit && !outcome) || autoFailed(roll.purpose) || parts.terms.length > 0) && (
            <div data-dice-terms className={cn(LINE_GAP, 'flex flex-wrap gap-u8')}>
              {crit && !outcome && <StatusPill key="crit" size="md" tone={crit.tone === 'success' ? 'ok' : 'danger'}>{crit.text.replace('\n', ' ')}</StatusPill>}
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
        {/* The right column: the total, one column wide for every row of the log (the list sets --roll-total to its longest), so the
            numbers line up. A damage roll with its types: a line per type (symbol, sum) over the total, or the one type's symbol beside it. */}
        <span data-dice-right className="row-trail">
          {/* The room of the word beside the total (from a tablet up), as wide as the word: the word itself follows the number. */}
          {outcome && <span aria-hidden="true" data-word={crit ? 'Critical' : outcome.text} className="invisible hidden shrink-0 pr-1 text-sm leading-5 font-semibold before:content-[attr(data-word)] min-[46rem]:block" />}
          <span className={RIGHT_COLUMN}>
            {sums.length > 1 ? (
              <>
                {sums.map(({ type, amount }, i) => (
                  // Every symbol stands in the slot at the column's left (one x in every line and entry), every number is centred in the
                  // number column like the total. The line is as tall as the sum's capitals, so the ink of every number stands 12 px from the next; the symbol hangs over it.
                  <span key={i} data-dice-type={type ?? undefined} className="relative flex h-[1cap] items-center justify-center text-base">
                    {type && <span className="sr-only">{damageTypeName(type)}</span>}
                    <SlotSymbol type={type} />
                    <span className={cn('text-base leading-5 font-semibold lining-nums text-ink-secondary', CAP)}>{amount}</span>
                  </span>
                ))}
                <TotalLine pinned>{total}</TotalLine>
              </>
            ) : sums.length === 1 && sums[0].type ? (
              <span data-dice-type={sums[0].type} className="contents">
                <span className="sr-only">{damageTypeName(sums[0].type)}</span>
                <TotalLine type={sums[0].type} before={beside}>{total}</TotalLine>
              </span>
            ) : <TotalLine before={beside}>{total}</TotalLine>}
            {/* How it ended, under the total: the same place for an attack, a save and a check. Flush right and out of the column's width, so the totals keep one line. */}
            {outcome && (
              <span data-dice-outcome="under" className={cn('flex w-0 min-w-full justify-end whitespace-nowrap text-sm leading-5 font-semibold min-[46rem]:hidden', outcomeInk)}>
                <span className="flex flex-col items-center gap-y-(--row-l2)">
                  {crit && <span className={CAP}>Critical</span>}
                  <span className={CAP}>{outcome.text}</span>
                </span>
              </span>
            )}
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
