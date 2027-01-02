// Added for Mistwarden on 2027-01-01.
/**
 * Lets one piece of work see every statement it writes to the database with, whatever service sends it, and nobody else's.
 *
 * `watchWrites` runs the work with a watcher; what the work calls, and what that calls, keeps it (AsyncLocalStorage), down to the driver
 * (`WatchedPg`, which config/prismaClient.ts makes every client with). The watcher is asked before and after each writing statement, on that
 * statement's own transaction: one sent alone gets a transaction for it, which changes nothing else about it. Work that is not watched, which is
 * all but a walk on a travel map (services/travelUndo.ts), goes straight to the driver.
 */

import { AsyncLocalStorage } from 'async_hooks';
import { PrismaPg } from '@prisma/adapter-pg';

type Adapter = Awaited<ReturnType<PrismaPg['connect']>>;
type Transaction = Awaited<ReturnType<Adapter['startTransaction']>>;
export type Sql = Parameters<Adapter['queryRaw']>[0];
/** Where a watcher may ask the database more, within the statement's own transaction. */
export type Queryable = Pick<Adapter, 'queryRaw'>;

export interface WriteWatcher {
  before(db: Queryable, write: Sql): Promise<void>;
  after(db: Queryable, write: Sql): Promise<void>;
  /** The transaction those statements ran in is over: what they wrote stands (`held`), or was rolled back. */
  settled?(db: Queryable, held: boolean): void;
}

const watching = new AsyncLocalStorage<WriteWatcher>();
export const watchWrites = <T>(watcher: WriteWatcher, work: () => Promise<T>): Promise<T> => watching.run(watcher, work);

/** Work that runs on from watched work and is none of it: nobody sees its statements. */
export const unwatched = <T>(work: () => Promise<T>): Promise<T> => watching.run(undefined as unknown as WriteWatcher, work);

const WRITES = /^\s*(?:INSERT|UPDATE|DELETE|WITH)\b/i;
const plain = (sql: string): Sql => ({ sql, args: [], argTypes: [] });

/** `target`'s statements, each writing one shown to the watcher. */
function watched<T extends Adapter | Transaction>(target: T, around: <R>(write: Sql, run: (on: Adapter | Transaction) => Promise<R>, watcher: WriteWatcher) => Promise<R>): T {
  const [queryRaw, executeRaw] = [target.queryRaw.bind(target), target.executeRaw.bind(target)];
  target.queryRaw = (sql) => {
    const watcher = watching.getStore();
    return watcher && WRITES.test(sql.sql) ? around(sql, (on) => (on === target ? queryRaw(sql) : on.queryRaw(sql)), watcher) : queryRaw(sql);
  };
  target.executeRaw = (sql) => {
    const watcher = watching.getStore();
    return watcher && WRITES.test(sql.sql) ? around(sql, (on) => (on === target ? executeRaw(sql) : on.executeRaw(sql)), watcher) : executeRaw(sql);
  };
  return target;
}

export class WatchedPg extends PrismaPg {
  override async connect(): Promise<Adapter> {
    const adapter = await super.connect();
    const startTransaction = adapter.startTransaction.bind(adapter);
    adapter.startTransaction = async (isolationLevel) => {
      const tx = await startTransaction(isolationLevel);
      const own = { queryRaw: tx.queryRaw.bind(tx) };
      const watchers = new Set<WriteWatcher>();
      const settling = (end: () => Promise<void>, held: boolean) => async () => { await end(); for (const w of watchers) w.settled?.(own, held); };
      [tx.commit, tx.rollback] = [settling(tx.commit.bind(tx), true), settling(tx.rollback.bind(tx), false)];
      return watched(tx, async (write, run, watcher) => {
        watchers.add(watcher);
        await watcher.before(own, write);
        const done = await run(tx);
        await watcher.after(own, write);
        return done;
      });
    };
    return watched(adapter, async (write, run, watcher) => {
      const tx = await startTransaction();
      try {
        await watcher.before(tx, write);
        const done = await run(tx);
        await watcher.after(tx, write);
        await tx.executeRaw(plain('COMMIT'));
        await tx.commit();
        watcher.settled?.(tx, true);
        return done;
      } catch (error) {
        await tx.executeRaw(plain('ROLLBACK')).catch(() => undefined);
        await tx.rollback();
        throw error;
      }
    });
  }
}
