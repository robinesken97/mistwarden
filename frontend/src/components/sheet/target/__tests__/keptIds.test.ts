// Added for Mistwarden on 2026-12-25.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sending } from '../keptIds';

afterEach(() => { vi.useRealTimers(); });

describe('the id of a request that got no answer', () => {
  it('goes with the same again, until the server has forgotten it', () => {
    vi.useFakeTimers();
    const first = sending('ttl', ['orc']);
    first.answered({ lost: true });
    vi.advanceTimersByTime(8 * 60_000);
    const again = sending('ttl', ['orc']);
    expect(again).toMatchObject({ id: first.id, again: true });
    // Lost once more: the time runs from the first sending, as the server's does, and ends a minute before it.
    again.answered({ lost: true });
    vi.advanceTimersByTime(60_000);
    expect(sending('ttl', ['orc'])).toMatchObject({ again: false });
    expect(sending('ttl', ['orc']).id).not.toBe(first.id);
  });

  it('is not used for anything else, nor after an answer', () => {
    const first = sending('use', ['orc']);
    first.answered({ lost: true });
    expect(sending('use', ['wolf']).id).not.toBe(first.id);
    expect(sending('other', ['orc']).id).not.toBe(first.id);
    sending('use', ['wolf']).answered({ taken: true });
    expect(sending('use', ['orc']).id).not.toBe(first.id);
  });
});
