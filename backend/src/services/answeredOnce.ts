// Added for Mistwarden on 2026-12-25.
/**
 * A request that carries an id of its own is acted on once: sent again with it (a lost acknowledgement, a second press) it
 * is answered as the first was, with `repeated`. One refused is asked anew, and so is one that failed before it did anything.
 * One that failed after that (`acted`) keeps its id: sent again it fails the same way and does nothing twice. Used by combat.request,
 * feature.heal, feature.chance, item.use and others, each with answers of its own.
 */

import { AsyncLocalStorage } from 'async_hooks';

/** The request being answered, and the one it is part of. */
interface Running { acted: boolean; within?: Running }
const running = new AsyncLocalStorage<Running>();

/** Said by whatever a request runs, once something it did stands (written, rolled, spent): from here on its id is kept. Nothing outside of one. */
export function acted(): void {
  for (let r = running.getStore(); r; r = r.within) r.acted = true;
}

/** How long an answer is kept, at most how many of an event. The client stops using an id a minute earlier (frontend components/sheet/target/keptIds.ts). shortcut: kept in memory, so one sent again after a restart counts twice. */
export const ANSWER_TTL_MS = 10 * 60 * 1000;
const ANSWERS_MAX = 5000;

/** In an answer from memory: nothing was done now, the first request of that id counted. */
export type Repeated = { repeated?: true };

/** `keepMs`: how long an answer is kept; null until newer ones push it out. */
export function answeredOnce<A extends { ok: boolean }>(keepMs: number | null = ANSWER_TTL_MS) {
  const answers = new Map<string, Promise<A>>();
  return (by: { campaignId: string; userId: string }, requestId: string | undefined, run: () => Promise<A>): Promise<A & Repeated> => {
    if (!requestId) return run();
    const key = JSON.stringify([by.campaignId, by.userId, requestId]);
    const before = answers.get(key);
    if (before) return before.then((a) => (a.ok ? { ...a, repeated: true as const } : a));
    const own: Running = { acted: false, within: running.getStore() };
    const answer = running.run(own, run);
    if (answers.size >= ANSWERS_MAX) answers.delete(answers.keys().next().value!);
    answers.set(key, answer);
    const forget = () => { if (answers.get(key) === answer) answers.delete(key); };
    const keep = () => { if (keepMs !== null) setTimeout(forget, keepMs).unref(); };
    void answer.then((a) => (a.ok ? keep() : forget()), () => (own.acted ? keep() : forget()));
    return answer;
  };
}
