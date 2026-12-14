import { motion } from 'framer-motion';
import { Dices, User, Target } from 'lucide-react';
import { StatusPill } from '@/components/ui';
import { DieIcon } from '@/components/ui/DieButton';
import { dieForExpression } from '@/utils/rollFormula';
import DamageTypeIcon, { damageTypeName } from '@/components/ui/DamageTypeIcon';
import { useCompactLayout } from '@/contexts/LayoutContext';
import type { DiceRollDetail, DiceRolledEvent } from '@/types';
import { cn } from '@/utils/cn';
import { rollKindLabel, rollMode, displayExpression, critText, splitReason, autoFailed, rollParts, KIND_WORD, type RollKind } from '@/utils/rollKinds';

// Whole class names, so Tailwind finds them. Initiative, hit die and custom keep the neutral edge.
export const KIND_INK: Partial<Record<RollKind, { edge: string; text: string }>> = {
  attack: { edge: 'border-l-warning-ink', text: 'text-warning-ink' },
  save: { edge: 'border-l-info-ink', text: 'text-info-ink' },
  damage: { edge: 'border-l-damage-ink', text: 'text-damage-ink' },
  check: { edge: 'border-l-check-ink', text: 'text-check-ink' },
  heal: { edge: 'border-l-success-ink', text: 'text-success-ink' },
};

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
}

/**
 * Display a single dice roll result with breakdown and animations
 */
export default function DiceResult({ roll, isCurrentUser, rollerIsGM, dense = false }: DiceResultProps) {
  const { userName, characterName, expression, result, breakdown, purpose, timestamp, secret } = roll;
  // The phone's and the narrow tablet's log: tighter rows, so the sheet shows more of them.
  const compact = useCompactLayout();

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

  const getBorderColor = () => {
    if (isCriticalSuccess) return 'border-success/30';
    if (isCriticalFail) return 'border-danger/30';
    return 'border-ink-muted/20';
  };

  const getBgColor = () => {
    if (isCriticalSuccess) return 'bg-success/10';
    if (isCriticalFail) return 'bg-danger/10';
    return isCurrentUser
      ? 'bg-moss-green/10'
      : 'bg-surface/30';
  };

  // A secret roll's mark. The wording differs because the cases mean
  // different things: yours is hidden from the other players (from the
  // players, when you are the GM, who has no GM to see it), and the one you
  // are reading as GM is somebody else's.
  const secretTitle = isCurrentUser
    ? rollerIsGM ? 'Hidden from the players' : 'Hidden from the other players — your DM can still see it'
    : 'A player rolled this secretly; you see it as DM';
  const secretWhose = isCurrentUser ? '' : ' (DM view)';

  // Format timestamp
  const formatTimestamp = (ts: string) => {
    const date = new Date(ts);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffSecs = Math.floor(diffMs / 1000);
    const diffMins = Math.floor(diffSecs / 60);

    if (diffSecs < 10) return 'just now';
    if (diffSecs < 60) return `${diffSecs}s ago`;
    if (diffMins < 60) return `${diffMins}m ago`;
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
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
    const ink = kind ? KIND_INK[kind] : null;
    const operatorList = operators;
    const mods = detail
      .map((group, i) => (group.type === 'modifier' && group.value !== undefined ? modifierText(group.value, operatorList[i]).replace(/^([-+×÷])/, '$1 ') : null))
      .filter(Boolean)
      .join(' ');
    return (
      <motion.div
        initial={{ opacity: 0, y: -10, scale: 0.95 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.3, ease: 'easeOut' }}
        data-dice-card
        className={cn(
          'flex items-start gap-u12 rounded-md border border-l-4 border-ink/15 bg-surface-light',
          ink ? ink.edge : 'border-l-ink-muted/40',
          compact ? 'p-u8' : 'p-u12'
        )}
      >
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Line 1: who; the Secret pill in the 20-px line box (align-top). */}
          <div data-dice-line="name" className="text-base leading-5 font-semibold text-brand-ink [overflow-wrap:anywhere]">
            {subject}
            {hiddenMark}
            {secret && (
              <>
                {' '}
                <span title={secretTitle} className="inline-block whitespace-nowrap align-top">
                  <StatusPill tone="brand">
                    Secret
                    {secretWhose && <span className="sr-only">{secretWhose}</span>}
                  </StatusPill>
                </span>
              </>
            )}
            {attribution && <span className="sr-only"> {attribution}</span>}
          </div>
          {/* Line 2: kind word, label and mode, one run of text. */}
          <div data-dice-line="what" className="mt-u4 text-sm leading-5 text-ink [overflow-wrap:anywhere]">
            {/* A typed damage roll names its type with its symbol ("PIERCING"), on the cap band of the 12 px word (one baseline for the line, mock .itx). */}
            {/* A hit with riders names each type ("PIERCING RADIANT"), 8 px apart. */}
            {parts.damageTypes
              ? parts.damageTypes.map((type, i) => (
                <span key={type} className={cn('text-xs leading-4 font-bold uppercase tracking-[.05em] whitespace-nowrap', i > 0 && 'ml-2', ink ? ink.text : 'text-ink-muted')}>
                  <DamageTypeIcon type={type} size={14} className="mr-1 inline-block [vertical-align:calc(.35em-7px)] supports-[vertical-align:1cap]:[vertical-align:calc(.5cap-7px)]" />
                  {damageTypeName(type)}
                </span>
              ))
              : <span className={cn('text-xs leading-4 font-bold uppercase tracking-[.05em] whitespace-nowrap', ink ? ink.text : 'text-ink-muted')}>{kind ? KIND_WORD[kind] : 'Roll'}</span>}
            {/* Who in the accent, what in bold ink, the rules' reason muted (log lines, ui-design-rules). */}
            {label && <> <span className="font-bold">{parts.what}</span>{parts.at && <span className="text-ink-muted">{` ${parts.at}`}</span>}{what.reason && <span className="text-ink-muted">{` · ${what.reason}`}</span>}</>}
            {mode && (
              <>
                {' '}
                <span
                  data-dice-mode
                  className={cn(
                    'inline-flex h-5 items-center whitespace-nowrap rounded-full px-u8 align-top text-xs font-semibold ring-1 ring-inset',
                    mode === 'advantage' ? 'text-success-ink ring-success' : 'text-danger-ink ring-danger'
                  )}
                >
                  {mode === 'advantage' ? 'Advantage' : 'Disadvantage'}
                </span>
              </>
            )}
          </div>
          {/* Line 3 (not on a phone): the expression as written, in one place on every card. */}
          {!compact && <div data-dice-line="expr" className="mt-u4 font-mono text-xs leading-4 text-ink-muted [overflow-wrap:anywhere]">{displayExpression(expression, breakdown)}</div>}
          {/* Line 4: the dice (and, on a phone, the modifier). */}
          <div className={cn('flex flex-wrap items-center gap-u4 empty:hidden', compact ? 'mt-u4' : 'mt-u8')}>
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
                      'inline-flex items-center justify-center rounded-[.375rem] bg-surface-dark px-u4 font-mono text-sm text-ink',
                      !marked && 'border border-ink-muted/30',
                      compact ? 'h-6 min-w-6' : 'h-7 min-w-7',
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
            {/* The expression line already shows the modifier; a phone card has none. */}
            {mods && compact && <span className="ml-u4 font-mono text-sm text-ink-secondary">{mods}</span>}
          </div>
          {/* The terms the rules added, as chips: a feature's bonus in the brand outline, dice counted at their highest in green. */}
          {parts.terms.length > 0 && (
            <div data-dice-terms className="mt-u8 flex flex-wrap gap-1.5">
              {parts.terms.map((term) => {
                // A rider's die ("Hunter's Mark +1d6") as its die beside the name, not as text (ui rules: rolled extras).
                const rider = term.text.match(RIDER_TERM);
                const face = rider ? dieForExpression(rider[2]) : null;
                return rider && face !== null
                  ? <StatusPill key={term.text} size="md" tone={term.tone} icon={<DieIcon face={face} size={14} label={rider[2]} className="shrink-0" />}>{rider[1]}</StatusPill>
                  : <StatusPill key={term.text} size="md" tone={term.tone}>{term.text}</StatusPill>;
              })}
            </div>
          )}
        </div>
        {/* As wide as its widest line, so that line keeps the card's padding from the right edge. */}
        <div data-dice-right className="flex shrink-0 flex-col items-center gap-u4 text-center">
          <span className="whitespace-nowrap text-xs leading-4 text-ink-muted">{formatTimestamp(timestamp)}</span>
          <span className="text-[30px] leading-8 font-extrabold tabular-nums text-ink">
            <span className="sr-only">= </span>
            {result}
          </span>
          {crit && (
            <span className={cn('whitespace-pre-line text-xs leading-4 font-bold', crit.tone === 'success' ? 'text-success-ink' : 'text-danger-ink')}>{crit.text}</span>
          )}
          {autoFailed(roll.purpose) && <span data-dice-autofail className="whitespace-pre-line text-xs leading-4 font-bold text-danger-ink">{'Automatic\nfailure'}</span>}
        </div>
      </motion.div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: -10, scale: 0.95 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.3, ease: 'easeOut' }}
      className={`rounded-lg border ${getBorderColor()} ${getBgColor()} p-3 mb-2`}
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
                  <span
                    className="ml-1 whitespace-nowrap text-xs bg-ink/10 text-ink-muted px-2 py-0.5 rounded-sm"
                    title={secretTitle}
                  >
                    🔒 Secret{secretWhose}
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
          {formatTimestamp(timestamp)}
        </span>
      </div>

      {/* Expression and Result */}
      <div className="flex items-center gap-3 mb-2">
        <div className="flex items-center gap-2">
          <Dices className="w-5 h-5 text-brand-ink" />
          <span className="text-sm font-mono text-ink">
            {expression}
          </span>
        </div>
        <div className="flex items-center gap-1">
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
      <div className="mt-2 pt-2 border-t">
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
                  <div className="inline-flex items-center gap-1 bg-ink/5 px-2 py-1 rounded-sm">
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
                  <div data-modifier className="inline-flex items-center gap-1 bg-warm-amber/10 px-2 py-1 rounded-sm">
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
            mt-2 pt-2 border-t text-center text-sm font-bold
            ${isCriticalSuccess ? 'text-success-ink border-success/20' : ''}
            ${isCriticalFail ? 'text-danger-ink border-danger/20' : ''}
          `}
        >
          {isCriticalSuccess && '🎉 CRITICAL SUCCESS!'}
          {isCriticalFail && '💥 CRITICAL FAIL!'}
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
