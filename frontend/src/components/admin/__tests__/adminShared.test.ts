import { describe, expect, it } from 'vitest';
import { daysAgo, dayTime, expiresIn, formatLockTime, shortDay } from '../adminShared';

const NOW = new Date(2026, 11, 25, 9, 0);
const back = (days: number) => new Date(2026, 11, 25 - days, 23, 0).toISOString();

describe('how an account row writes its days', () => {
  it('counts calendar days, not hours', () => {
    expect([0, 1, 2, 7, 21, 30, 70, 400].map((d) => daysAgo(back(d), NOW))).toEqual(
      ['today', 'yesterday', '2 days ago', 'a week ago', '3 weeks ago', 'a month ago', '2 months ago', 'a year ago'],
    );
  });

  it('names the year only when it is not this one', () => {
    expect(shortDay(back(10), NOW)).not.toContain('2026');
    expect(shortDay(back(400), NOW)).toContain('2025');
  });
});

describe('dayTime and expiresIn', () => {
  const now = new Date(2026, 11, 25, 12, 0);
  it('names today and yesterday and puts the time after', () => {
    const yesterday = new Date(2026, 11, 24, 20, 2).toISOString();
    expect(dayTime(yesterday, now)).toBe(`yesterday ${formatLockTime(yesterday)}`);
  });
  it('counts calendar days past today, and minutes within it', () => {
    expect(expiresIn(new Date(2026, 11, 26, 1, 0).toISOString(), now)).toBe('Expires tomorrow');
    expect(expiresIn(new Date(2027, 0, 23, 12, 0).toISOString(), now)).toBe('Expires in 29 days');
    expect(expiresIn(new Date(2026, 11, 25, 12, 40).toISOString(), now)).toBe('Expires in 40 min');
    expect(expiresIn(new Date(2026, 11, 25, 11, 0).toISOString(), now)).toBe('Expired');
  });
});
