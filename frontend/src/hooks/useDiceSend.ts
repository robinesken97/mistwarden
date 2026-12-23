// Sending a typed or preset roll: who may, the paused table's local roll, the wait for the answer and the flood cooldown. Used by the old dice panel and the log's foot.
import { useCallback, useEffect, useRef, useState } from 'react';
import type socketClient from '@/services/socket';
import { diceExpressionProblem } from '@/utils/diceExpression';
import { rollLocally } from '@/utils/quickRolls';
import type { DiceRolledEvent } from '@/types';

interface Options {
  socket: Pick<typeof socketClient, 'isConnected' | 'rollDice'> | null;
  connected: boolean;
  spectator: boolean;
  paused: boolean;
  user: { id: string; displayName: string } | null;
  addLocalRoll: (roll: DiceRolledEvent) => void;
}

export interface RollFields {
  characterName?: string;
  purpose?: string;
  secret?: boolean;
}

export function useDiceSend({ socket, connected, spectator, paused, user, addLocalRoll }: Options) {
  const [error, setError] = useState<string | null>(null);
  const [isRolling, setIsRolling] = useState(false);
  // Rate limit state
  const [rateLimitCooldown, setRateLimitCooldown] = useState(0);
  const isInCooldown = useRef(false);

  /**
   * End the "Rolling…" state. The roll coming back as `dice.rolled` ends it,
   * and so does the server's answer to the roll, which also comes when the
   * roll was refused or never answered (see `rollDice` in the socket client),
   * so the button cannot stay disabled.
   */
  const clearPendingRoll = useCallback(() => {
    setIsRolling(false);
  }, []);

  // A pending roll cannot be answered while the socket is down.
  useEffect(() => {
    if (!connected) clearPendingRoll();
  }, [connected, clearPendingRoll]);

  // Countdown timer for rate limit cooldown
  useEffect(() => {
    if (rateLimitCooldown <= 0) {
      isInCooldown.current = false;
      return;
    }

    const timer = setInterval(() => {
      setRateLimitCooldown((prev) => {
        if (prev <= 1) {
          setError(null);
          isInCooldown.current = false;
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [rateLimitCooldown]);

  /** True once the server has accepted the roll, which is when a secret switch is spent: a refused roll leaves it on. */
  const send = async (expr: string, { characterName, purpose, secret }: RollFields): Promise<boolean> => {
    if (spectator) {
      setError('Spectators watch the dice; they cannot roll.');
      return false;
    }
    // When session is paused, roll entirely client-side — no server, no DB, no GM visibility
    if (paused) {
      if (!user) return false;
      const validationError = diceExpressionProblem(expr);
      if (validationError) { setError(validationError); return false; }
      setError(null);
      setIsRolling(true);
      addLocalRoll(rollLocally(expr, user, characterName, purpose));
      clearPendingRoll();
      return false;
    }

    // Normal online roll via WebSocket
    if (rateLimitCooldown > 0) {
      return false;
    }

    if (!socket?.isConnected()) {
      setError('Not connected to server');
      return false;
    }

    const validationError = diceExpressionProblem(expr);
    if (validationError) {
      setError(validationError);
      return false;
    }

    setError(null);
    setIsRolling(true);

    // Only the answer to this roll is this panel's to show: it used to take
    // every `error` on the socket as a refused roll, chat and token refusals
    // included.
    return socket
      .rollDice({
        expression: expr.trim(),
        characterName: characterName || undefined,
        purpose: purpose || undefined,
        secret,
      })
      .then((answer) => {
        clearPendingRoll();
        if (answer.ok) return true;
        setError(answer.error);
        // The server's flood ceiling: wait it out before rolling again.
        if (answer.error.startsWith('Rate limit exceeded') && !isInCooldown.current) {
          isInCooldown.current = true;
          setRateLimitCooldown(20);
        }
        return false;
      });
  };

  return { error, setError, isRolling, setIsRolling, clearPendingRoll, rateLimitCooldown, send };
}
