// Added for Mistwarden on 2026-12-25.
// ============================================
// Sending a member a state only where their own copy of it changed.
//
// The senders of a whole state (sendEffectsState, sendInitiativeState, broadcastMapData) send it to every member after any
// change, so a member can tell that something happened to a creature they are not sent. A caller to whom that matters
// (services/turnUndead.ts) hands them a ChangedOnly, primed with the copies as they stood before its change. Every other
// caller passes none, and everyone is sent the state as ever. Where the change runs through services that take none, `during` holds
// for every state they send (services/takeBack.ts).
// ============================================

import { AsyncLocalStorage } from 'async_hooks';

const current = new AsyncLocalStorage<ChangedOnly>();

/** What this reads of a socket; a connected and a fetched one both have it. */
type Reader = { id?: string; userId?: string; role?: string };

export class ChangedOnly {
  /** The copy each socket last had of each state, as text. */
  private readonly had = new Map<string, string>();
  /** While true the senders only record the copies: nothing goes out, and nothing else is done. */
  priming = false;

  /** Do work whose sends, however deep, go to a member only where their copy changed. */
  during<T>(work: () => Promise<T>): Promise<T> { return current.run(this, work); }
  /** The one the work under way is done with, if any. */
  static now(): ChangedOnly | undefined { return current.getStore(); }

  /** Record every member's copies as they stand: `send` runs the senders with this. */
  async prime(send: () => Promise<void>): Promise<void> {
    this.priming = true;
    try {
      await send();
    } finally {
      this.priming = false;
    }
  }

  /** Whether this socket is to be sent `payload`: a GM always, anyone else where it differs from the copy they had. When the map was last saved is no difference. */
  passes(reader: unknown, event: string, payload: unknown): boolean {
    const { id, userId, role } = reader as Reader;
    if (role === 'GM') return !this.priming;
    const key = `${event} ${id ?? userId}`;
    const copy = JSON.stringify(payload, (name, value: unknown) => (name === 'updatedAt' ? undefined : value));
    const same = this.had.get(key) === copy;
    this.had.set(key, copy);
    return !this.priming && !same;
  }
}
