// Added for Mistwarden on 2027-01-01.
import { Client } from 'pg';

/** Every question to the database, and the size of the answers' values, counted while `on`. */
export const asked = { on: false, queries: 0, bytes: 0, by: new Map<string, [number, number]>() };
/** Count from now on, while `asked.on`. */
export function countQueries(): void {
  const proto = Client.prototype as unknown as { query: (...args: unknown[]) => unknown };
  const real = proto.query;
  proto.query = function query(this: unknown, ...args: unknown[]) {
    if (!asked.on) return real.apply(this, args);
    asked.queries += 1;
    const text = typeof args[0] === 'string' ? args[0] : (args[0] as { text?: string }).text ?? '?';
    const sum = asked.by.get(text) ?? [0, 0];
    asked.by.set(text, sum);
    sum[0] += 1;
    const weigh = (answer: { rows?: unknown[] } | undefined) => {
      for (const row of answer?.rows ?? []) {
        for (const value of Object.values(row as object)) {
          const size = typeof value === 'string' ? value.length : 8;
          asked.bytes += size;
          sum[1] += size;
        }
      }
    };
    // Through the pool an answer comes by callback, in a transaction by promise.
    const back = args.at(-1);
    if (typeof back === 'function') args[args.length - 1] = (err: unknown, answer: { rows?: unknown[] }) => { weigh(answer); (back as (...a: unknown[]) => void)(err, answer); };
    const result = real.apply(this, args);
    if (result instanceof Promise) void result.then(weigh, () => {});
    return result;
  };
}
