// The dice panel's preset rolls and the roll a paused table makes in the browser; used by the old panel and the log's foot.
import { rollDice as rollExpression } from '@/utils/dice-parser';
import type { DiceRolledEvent } from '@/types';

/**
 * A roll worked out in the browser, for a paused table: no server, no
 * database, no GM visibility. It uses the server's own parser (the same
 * file, byte for byte), so it reads every expression as a running table
 * would. Call it with an expression `diceExpressionProblem` has passed.
 */
export function rollLocally(
  expression: string,
  user: { id: string; displayName: string },
  characterName?: string,
  purpose?: string,
): DiceRolledEvent {
  const breakdown = rollExpression(expression);
  return {
    userId: user.id,
    userName: user.displayName,
    characterName: characterName?.trim() || null,
    expression,
    result: breakdown.total,
    breakdown,
    purpose: purpose?.trim() || null,
    timestamp: new Date().toISOString(),
    secret: false,
  };
}

/** The dice, d20 first: the die rolled most. */
export const QUICK_ROLLS = [
  { label: 'd20', expression: '1d20' },
  { label: 'd4', expression: '1d4' },
  { label: 'd6', expression: '1d6' },
  { label: 'd8', expression: '1d8' },
  { label: 'd10', expression: '1d10' },
  { label: 'd12', expression: '1d12' },
  { label: 'd100', expression: '1d100' },
];

export const SPECIAL_ROLLS = [
  { label: 'Adv', expression: '2d20kh1' },
  { label: 'Dis', expression: '2d20kl1' },
  { label: '4d6kh3', expression: '4d6kh3' },
];
