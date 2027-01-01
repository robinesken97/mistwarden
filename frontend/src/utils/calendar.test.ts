// Added for Mistwarden on 2027-01-01.
import { describe, expect, it } from 'vitest';
import { advanceDate, datePartsOf, dateWords, dayOf, gameDateOf, moonPhaseOf, seasonOf } from './calendar';

describe('the in-game calendar', () => {
  it('counts days into years and months, and back', () => {
    expect(datePartsOf(0)).toEqual({ year: 1, month: 1, date: 1 });
    expect(datePartsOf(365)).toEqual({ year: 2, month: 1, date: 1 });
    for (const day of [0, 58, 59, 364, 12345]) {
      const { year, month, date } = datePartsOf(day);
      expect(dayOf(year, month, date)).toBe(day);
    }
    // No 29 February.
    expect(datePartsOf(dayOf(3, 2, 30))).toEqual({ year: 3, month: 2, date: 28 });
  });

  it('moves with the time that passes', () => {
    expect(advanceDate({ day: 10, minute: 1430 }, 20)).toEqual({ day: 11, minute: 10 });
    expect(advanceDate({ day: 10, minute: 0 }, 3 * 1440)).toEqual({ day: 13, minute: 0 });
    expect(dateWords({ day: dayOf(1203, 3, 14), minute: 540 })).toBe('14 March 1203, 09:00');
  });

  it('says the season and the phase of the moon', () => {
    expect([dayOf(1, 1, 1), dayOf(1, 3, 1), dayOf(1, 7, 1), dayOf(1, 10, 1)].map(seasonOf)).toEqual(['Winter', 'Spring', 'Summer', 'Autumn']);
    expect([0, 4, 7, 15, 22, 29].map(moonPhaseOf)).toEqual(['New moon', 'Waxing crescent', 'First quarter', 'Full moon', 'Last quarter', 'New moon']);
  });

  it('reads no date from what is none', () => {
    expect(gameDateOf(null)).toBeNull();
    expect(gameDateOf({ day: -1, minute: 0 })).toBeNull();
    expect(gameDateOf({ day: 1, minute: 1440 })).toBeNull();
  });
});
