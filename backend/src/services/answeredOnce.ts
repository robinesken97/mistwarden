// Added for Mistwarden on 2026-12-25.
/**
 * A request that carries an id of its own is acted on once: sent again with it (a lost acknowledgement, a second press) it
 * is answered as the first was, with `repeated`. One refused is asked anew, and so is one that failed before anything it did
 * stands. What a request did is said with `once.acted(answer)`: should something fail after that, this is its answer, with a
 * warning, so the page counts the use as done and nobody presses it a second time. Used by combat.request, feature.heal,
 * feature.chance, item.use and others, each with answers of its own.
 */

import { AsyncLocalStorage } from 'async_hooks';
import logger from '../utils/logger';

/** Added to the answer of a request that failed after what it did stood. */
export const COUNTED_ALL_THE_SAME = 'It counted, but something after it failed. Look at the sheet and the map before you do it again';

/** How long an answer is kept, at most how many of an event. The client stops using an id a minute earlier (frontend components/sheet/target/keptIds.ts). shortcut: kept in memory, so one sent again after a restart counts twice. */
export const ANSWER_TTL_MS = 10 * 60 * 1000;
const ANSWERS_MAX = 5000;

/** In an answer from memory: nothing was done now, the first request of that id counted. */
export type Repeated = { repeated?: true };

/** `keepMs`: how long an answer is kept; null until newer ones push it out. */
export function answeredOnce<A extends { ok: boolean }>(keepMs: number | null = ANSWER_TTL_MS) {
  type Done = Extract<A, { ok: true }>;
  const answers = new Map<string, Promise<A>>();
  /** Of the request being answered, whichever of them this code runs for. */
  const running = new AsyncLocalStorage<{ acted?: Done }>();
  const answered = (run: () => Promise<A>): Promise<A> => {
    const own: { acted?: Done } = {};
    return running.run(own, run).catch((error: unknown) => {
      if (!own.acted) throw error;
      logger.error('A request failed after what it did stood; it is answered as done', { err: error });
      const { warning } = own.acted as { warning?: string };
      return { ...own.acted, warning: [warning?.replace(/\.$/, ''), COUNTED_ALL_THE_SAME].filter(Boolean).join('. ') };
    });
  };
  const once = (by: { campaignId: string; userId: string }, requestId: string | undefined, run: () => Promise<A>): Promise<A & Repeated> => {
    if (!requestId) return answered(run);
    const key = JSON.stringify([by.campaignId, by.userId, requestId]);
    const before = answers.get(key);
    if (before) return before.then((a) => (a.ok ? { ...a, repeated: true as const } : a));
    const answer = answered(run);
    if (answers.size >= ANSWERS_MAX) answers.delete(answers.keys().next().value!);
    answers.set(key, answer);
    const forget = () => { if (answers.get(key) === answer) answers.delete(key); };
    void answer.then((a) => (!a.ok ? forget() : keepMs !== null && void setTimeout(forget, keepMs).unref()), forget);
    return answer;
  };
  /** What the request did stands now, nothing takes it back: its answer, should what follows fail. Called again, the later one counts. */
  once.acted = (answer: Done): void => { const own = running.getStore(); if (own) own.acted = answer; };
  return once;
}
