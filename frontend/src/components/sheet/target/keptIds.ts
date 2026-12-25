// Added for Mistwarden on 2026-12-25.
/**
 * The ids of requests that got no answer (combat.request, feature.heal, item.use). The same again goes with its id, so the
 * server gives its first answer and nothing counts twice. Kept here and not in a component, so closing a row or changing the
 * tab loses none. An id ends a minute before the server forgets it (backend services/answeredOnce.ts), and with the turn: the same
 * press on a later turn is a new one.
 */

import { useGameStore } from '@/stores/gameStore';
import { randomId } from '@/utils/uuid';

/** From when the request was first sent: a minute less than the server keeps an answer, so that none sent at the last moment counts anew. */
const KEPT_MS = 9 * 60 * 1000;

/** Said where the server answered from memory (`repeated`): nothing was done now. The next press is a new use. */
export const EARLIER_COUNTED = 'Your earlier use counted';

interface Kept { id: string; /** Who does what, as `by` names it. */ by: string; at: number }
const kept = new Map<string, Kept>();

/** One sending of `what`: its id, and what its answer does to it. */
export interface Sending {
  id: string;
  /** It was sent before and got no answer. */
  again: boolean;
  /** Call once it is answered: `lost` where no answer came, `taken` where the server did it. */
  answered: (how: { lost?: boolean; taken?: boolean }) => void;
}

/** `what` is everything the request says. `by`: whoever does the same thing next is past every lost one of it. */
export function sending(by: string, what: unknown): Sending {
  const { active, round, currentTokenId } = useGameStore.getState().combat;
  const key = JSON.stringify([by, what, active && [round, currentTokenId]]);
  const now = Date.now();
  for (const [other, k] of kept) if (now - k.at >= KEPT_MS) kept.delete(other);
  const known = kept.get(key);
  const { id, at } = known ?? { id: randomId(), at: now };
  return {
    id, again: !!known,
    answered: ({ lost, taken }) => {
      if (lost) { kept.set(key, { id, by, at }); return; }
      kept.delete(key);
      if (taken) for (const [other, k] of kept) if (k.by === by) kept.delete(other);
    },
  };
}
