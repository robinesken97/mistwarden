/** What a save keeps of a day of travel, and who reads it (utils/travelFields.ts). */
import { sheetHidingTravel, sheetKeepingTravelFields } from '../travelFields';
import { characterForReader } from '../gmNotes';

const stored = { level: 3, daysWithoutFood: 2.5, needsExhaustion: 1, lastTravelDay: 'day-1' };

describe('sheetKeepingTravelFields', () => {
  it('keeps what a save does not name, and takes what it names, 0 and empty too', () => {
    expect(sheetKeepingTravelFields({ level: 4 }, stored)).toEqual({ ...stored, level: 4 });
    expect(sheetKeepingTravelFields({ level: 4, daysWithoutFood: 0, lastTravelDay: '' }, stored)).toEqual({ level: 4, daysWithoutFood: 0, needsExhaustion: 1, lastTravelDay: '' });
  });
  it('adds nothing where nothing is stored', () => {
    const sent = { level: 4 };
    expect(sheetKeepingTravelFields(sent, { level: 3 })).toBe(sent);
    expect(sheetKeepingTravelFields(sent, null)).toBe(sent);
  });
});

describe('who reads the food count', () => {
  const character = { userId: 'owner', gameSystem: 'FIFTH_EDITION' as const, data: stored };
  it('is the owner and the DM', () => {
    expect(characterForReader(character, false, 'owner').data).toEqual(stored);
    expect(characterForReader(character, true, 'dm').data).toEqual(stored);
    expect(characterForReader(character, false, 'other').data).toEqual({ level: 3 });
    const plain = { userId: 'owner', data: { level: 1 } };
    expect(sheetHidingTravel(plain, 'other')).toBe(plain);
  });
});
