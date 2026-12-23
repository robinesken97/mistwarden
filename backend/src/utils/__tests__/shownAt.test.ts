// Added for Mistwarden on 2026-12-23.
import { byShownAt, seenSince, shownAtAfter, shownAtFor } from '../shownAt';

const T1 = new Date('2026-12-01T10:00:00.000Z');
const T2 = new Date('2026-12-02T10:00:00.000Z');
const T3 = new Date('2026-12-03T10:00:00.000Z');
const [t1, t2, t3] = [T1, T2, T3].map((t) => t.toISOString());
const LONG_AGO = new Date('2026-01-01T00:00:00.000Z');

describe('shownAtAfter', () => {
  it('dates a new reader and leaves the others as they were', () => {
    const one = shownAtAfter(null, [], ['jonas'], T1);
    expect(one).toEqual({ jonas: t1 });
    expect(shownAtAfter(one, ['jonas'], ['jonas', 'mira'], T2)).toEqual({ jonas: t1, mira: t2 });
  });

  it('shown to one, then to everyone: he keeps his date', () => {
    const all = shownAtAfter({ jonas: t1 }, ['jonas'], 'everyone', T2);
    expect(all).toEqual({ jonas: t1, '*': t2 });
    expect(shownAtFor(all, 'jonas', LONG_AGO)).toBe(t1);
    expect(shownAtFor(all, 'mira', LONG_AGO)).toBe(t2);
    // Asked for again, it changes nothing.
    expect(shownAtAfter(all, 'everyone', 'everyone', T3)).toEqual(all);
  });

  it('narrowed from everyone, each reader left keeps the date they had', () => {
    expect(shownAtAfter({ jonas: t1, '*': t2 }, 'everyone', ['jonas', 'mira'], T3)).toEqual({ jonas: t1, mira: t2 });
  });

  it('hidden, then shown again: a new date', () => {
    const hidden = shownAtAfter({ jonas: t1 }, ['jonas'], [], T2);
    expect(hidden).toEqual({});
    expect(shownAtAfter(hidden, [], ['jonas'], T3)).toEqual({ jonas: t3 });
    expect(shownAtAfter(shownAtAfter({ '*': t1 }, 'everyone', [], T2), [], 'everyone', T3)).toEqual({ '*': t3 });
  });

  it('a row from before the dates: whoever saw it has none, also beside a dated "everyone"', () => {
    const all = shownAtAfter(null, ['jonas'], 'everyone', T1);
    expect(all).toEqual({ jonas: null, '*': t1 });
    expect(shownAtFor(all, 'jonas', LONG_AGO)).toBeNull();
    expect(shownAtFor(all, 'mira', LONG_AGO)).toBe(t1);
    expect(shownAtAfter(null, 'everyone', ['jonas'], T1)).toEqual({ jonas: null });
    expect(shownAtAfter(null, 'everyone', 'everyone', T1)).toEqual({ '*': null });
  });
});

it('tells a member no date from before they joined, and an unknown one stays unknown', () => {
  expect(shownAtFor({ '*': t1 }, 'jonas', T2)).toBe(t2);
  expect(shownAtFor({ '*': t3 }, 'jonas', T2)).toBe(t3);
  expect(shownAtFor(null, 'jonas', T2)).toBeNull();
  expect(seenSince(T1, T2)).toBe(t2);
});

it('orders by date, newest first, what has none last, then by id', () => {
  const rows = [{ id: 'b', shownAt: null }, { id: 'd', shownAt: t1 }, { id: 'a', shownAt: null }, { id: 'c', shownAt: t1 }, { id: 'e', shownAt: t2 }];
  expect(rows.sort(byShownAt).map((r) => r.id)).toEqual(['e', 'c', 'd', 'a', 'b']);
});
