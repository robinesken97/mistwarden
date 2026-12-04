// ============================================
// Rolling at the table from outside the Dice panel
// ============================================

import { useCallback } from 'react';
import { useToast } from '@/contexts/ToastContext';
import { diceExpressionProblem } from '@/utils/diceExpression';
import { rollKindLabel } from '@/utils/rollKinds';
import type { DiceRollEvent } from '@/types';
import type socketClient from '@/services/socket';

/**
 * Roll from a sheet, a roll picker or the map's menus: sends the roll and,
 * when the server refuses it or there is no table to roll on, says why in a
 * message where it was made. These places used to send it and forget it.
 * Resolves true when the roll was made, so whatever it pays for (a hit die)
 * is spent only then; `onMade` is given the stored roll's id. `socket` is the page's, or none where there is no
 * table (the Characters page).
 *
 * A roll the dice parser refuses is not sent: the server rolls by the same
 * parser and would refuse it for the same reason, which is said here. A
 * sheet hands it one when its damage is clicked and is not dice.
 */
export function useTableRoll(
  socket: typeof socketClient | null | undefined
): (roll: DiceRollEvent, onMade?: (id: string) => void) => Promise<boolean> {
  const { showToast } = useToast();
  return useCallback(async (given: DiceRollEvent, onMade?: (id: string) => void) => {
    // shortcut: kind and label are read off the purpose the sheets and pickers
    // build ("Longsword Attack (Advantage)"); pass them from the RollOption
    // builders if a roll's purpose ever stops naming its kind.
    const roll = given.kind || !given.purpose ? given : withKind(given, given.purpose);
    const problem = diceExpressionProblem(roll.expression);
    const answer = problem !== null
      ? { ok: false as const, error: problem }
      : socket ? await socket.rollDice(roll) : { ok: false as const, error: 'Not connected to server' };
    if (!answer.ok) showToast(`Roll not made: ${answer.error}`, 'error');
    else onMade?.(answer.id);
    return answer.ok;
  }, [socket, showToast]);
}

function withKind(roll: DiceRollEvent, purpose: string): DiceRollEvent {
  const { kind, label } = rollKindLabel({ purpose });
  return { ...roll, kind: kind ?? 'custom', label: label || undefined };
}

/**
 * The fields that name the token a roll is made for: both or neither, since
 * the server takes a token only with its map (and refuses a null in either).
 */
export function tokenRollFields(tokenId: string | null | undefined, mapId: string | null | undefined): Pick<DiceRollEvent, 'tokenId' | 'mapId'> {
  return tokenId && mapId ? { tokenId, mapId } : {};
}
