// Added for Mistwarden on 2026-12-23.
import { describe, expect, it } from 'vitest';
import { logTime } from '../logTime';

// Local times: the day is the reader's own.
const now = new Date(2026, 11, 22, 20, 30);
const label = (...at: [number, number, number, number, number]) => logTime(new Date(...at).toISOString(), now);

describe('the time of an entry', () => {
  it('is how long ago within the hour, else the clock', () => {
    expect(logTime(now.toISOString(), now)).toBe('just now');
    expect(label(2026, 11, 22, 19, 59)).toBe('31 min ago');
    expect(label(2026, 11, 22, 0, 5)).toBe('00:05');
  });

  it('names the day of an entry not from today', () => {
    expect(label(2026, 11, 21, 20, 14)).toBe('Yesterday 20:14');
    expect(label(2026, 11, 20, 23, 59)).toBe('20 Dec 23:59');
    expect(label(2026, 11, 14, 20, 14)).toBe('14 Dec 20:14');
  });

  it('names the year of an entry from another one', () => {
    expect(label(2025, 11, 14, 20, 14)).toBe('14 Dec 2025 20:14');
  });

  it('counts minutes over midnight', () => {
    expect(logTime(new Date(2026, 11, 21, 23, 50).toISOString(), new Date(2026, 11, 22, 0, 10))).toBe('20 min ago');
  });
});
