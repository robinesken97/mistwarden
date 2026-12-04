import { Fragment, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { Dices, User, Target, Lock } from 'lucide-react';
import { StatusPill } from '@/components/ui';
import { useCompactLayout } from '@/contexts/LayoutContext';
import type { DiceRollDetail, DiceRolledEvent } from '@/types';
import { cn } from '@/utils/cn';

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
        ? '(GM rolled)'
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
    ? rollerIsGM ? 'Hidden from the players' : 'Hidden from the other players — your GM can still see it'
    : 'A player rolled this secretly; you see it as GM';
  const secretWhose = isCurrentUser ? '' : ' (GM view)';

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
    const crits = [
      ...(isCriticalSuccess ? [{ shown: 'Crit!', said: 'Critical success!', ink: 'text-success-ink' }] : []),
      ...(isCriticalFail ? [{ shown: 'Fumble!', said: 'Critical fail!', ink: 'text-danger-ink' }] : []),
    ];
    // Your own roll's tag is read out and not shown: the line says whose it is already.
    const shownAttribution = attribution && !isCurrentUser;
    const dot = purpose && <span aria-hidden="true">{'\u00a0·'}</span>;
    return (
      <motion.div
        initial={{ opacity: 0, y: -10, scale: 0.95 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.3, ease: 'easeOut' }}
        className={cn(
          'grid grid-cols-[minmax(0,1fr)_auto] gap-x-u12 gap-y-u4 rounded-md border',
          getBorderColor(), getBgColor(),
          compact ? 'px-u8 py-u4' : 'px-u12 py-u8'
        )}
      >
        {/* No-break spaces keep the name's last word, "(hidden)" and the "·"
            on one line, where a long word can still break; the Secret mark,
            a box the browser would break before, goes in a span that does
            not wrap, with the "·" when nothing else follows it. */}
        <div className="col-start-1 row-start-1 min-w-0 text-sm leading-5 text-ink-secondary [overflow-wrap:anywhere]">
          <span className="font-medium text-ink">{subject}</span>
          {hiddenMark}
          {secret && (
            <span className="whitespace-nowrap">
              {'\u00a0'}
              <span title={secretTitle} className="inline-block align-top">
                <StatusPill tone="muted" icon={Lock}>
                  Secret
                  {secretWhose && <span className="sr-only">{secretWhose}</span>}
                </StatusPill>
              </span>
              {!shownAttribution && dot}
            </span>
          )}
          {attribution && <span className={isCurrentUser ? 'sr-only' : undefined}> {attribution}</span>}
          {(!secret || shownAttribution) && dot}
          {purpose && <> {purpose}</>}
        </div>
        <div className="col-start-1 row-start-2 min-w-0 font-mono text-sm leading-5 [overflow-wrap:anywhere]">
          <span className="text-ink">{expression}</span>
          {' '}
          <span className="text-ink-secondary">{workingOf(breakdown?.formula, detail)}</span>
        </div>
        <div className="col-start-2 row-span-2 row-start-1 grid grid-rows-[auto_1fr] justify-items-end">
          <span className="whitespace-nowrap text-xs leading-5 text-ink-muted">{formatTimestamp(timestamp)}</span>
          {/* The total with a crit's mark under it, small, so the column stays as narrow as the time. */}
          <span className="flex flex-col items-end self-center">
            <span className={cn('min-w-[3ch] text-right leading-6 font-bold tabular-nums', compact ? 'text-[22px]' : 'text-2xl', getResultColor())}>
              <span className="sr-only">= </span>
              {result}
            </span>
            {crits.map((crit) => (
              <span key={crit.said} className={`whitespace-nowrap text-xs leading-4 font-bold ${crit.ink}`}>
                <span aria-hidden="true">{crit.shown}</span>
                <span className="sr-only">{crit.said}</span>
              </span>
            ))}
          </span>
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
                  It used to be marked only on someone *else's* roll — the GM's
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
 * A roll's working as its formula reads, each group of dice written as its
 * faces in brackets: "[9 20]" for 2d20kh1, "[13] + 5" for 1d20+5. A roll
 * whose formula does not name its groups one for one, as an imported or old
 * one may not, lists the groups in order.
 */
function workingOf(formula: string | undefined, detail: DiceRollDetail[]): ReactNode {
  const tokens = typeof formula === 'string' ? formula.split(' ').filter(Boolean) : [];
  const byFormula = tokens.filter((token) => FORMULA_NUMBER.test(token)).length === detail.length;
  let next = 0;
  const parts: ReactNode[] = byFormula
    ? tokens.map((token) => (FORMULA_NUMBER.test(token) ? groupText(detail[next++], false) : token))
    : detail.map((group) => groupText(group, true));
  return parts.map((part, i) => (
    <Fragment key={i}>
      {i > 0 && ' '}
      {part}
    </Fragment>
  ));
}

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

/** A group of a roll as text: its dice's faces, or a modifier, signed where no formula gives the sign. */
function groupText(group: DiceRollDetail, signed: boolean): ReactNode {
  if (group.type === 'modifier') {
    if (group.value === undefined) return null;
    return `${signed && group.value >= 0 ? '+' : ''}${group.value}`;
  }
  const faces = group.results ?? [];
  if (faces.length === 0) return group.total === undefined ? null : `[${group.total}]`;
  const kept = keptMarks(group);
  return (
    <>
      [
      {faces.map((face, i) => (
        <Fragment key={i}>
          {i > 0 && ' '}
          <span
            className={cn(
              !kept[i] && 'line-through',
              group.sides === 20 && face === 20 && 'font-bold text-success-ink',
              group.sides === 20 && face === 1 && 'font-bold text-danger-ink',
              // A dropped die is muted, unless a crit's colour marks it already.
              !kept[i] && !(group.sides === 20 && (face === 20 || face === 1)) && 'text-ink-muted'
            )}
          >
            {face}
          </span>
          {!kept[i] && <span className="sr-only"> dropped</span>}
        </Fragment>
      ))}
      ]
    </>
  );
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
