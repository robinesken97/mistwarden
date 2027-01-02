/** One character's day of travel (utils/travelDay.ts): the order of march, food and water, and what stays on the sheet. */
import { CheckRequestSchema } from '../../validators/rollRequests';
import { rationOf, TravelApplySchema, TravelConfirmSchema, TravelPreviewSchema } from '../../validators/travel';
import { travelDay, travelNumbers, type Traveller } from '../travelDay';

const who = (more: Partial<Traveller> = {}): Traveller => ({ exhaustionLevel: 0, needsExhaustion: 0, daysWithoutFood: 0, constitutionModifier: 1, immune: null, ...more });
const fed = { hours: 8, pounds: 1, gallons: 1 };
/** Answers each save in turn, and keeps the level it was asked at. */
const answers = (...passed: boolean[]) => {
  const levels: number[] = [];
  return { levels, ask: (_save: unknown, level: number) => { levels.push(level); return { total: 10, passed: passed.shift()! }; } };
};

describe('a day of travel', () => {
  it('asks a save for each hour beyond eight, a failed one counting for the next', async () => {
    const { ask, levels } = answers(false, true, false);
    const day = (await travelDay(who({ exhaustionLevel: 2 }), { ...fed, hours: 11 }, ask))!;
    expect(day.saves.map((s) => [s.hour, s.dc])).toEqual([[9, 11], [10, 12], [11, 13]]);
    expect(levels).toEqual([2, 3, 3]);
    // Full food and water: the levels stay, and none of them is hunger's.
    expect(day.after).toEqual({ exhaustionLevel: 4, needsExhaustion: 0, daysWithoutFood: 0 });
  });

  it('counts half rations as half a day, and a level for each whole day beyond the limit', async () => {
    let state = who({ daysWithoutFood: 3 });
    const seen: number[][] = [];
    for (const pounds of [0.5, 0, 0]) {
      const { after } = (await travelDay(state, { ...fed, pounds }, () => null))!;
      seen.push([after.daysWithoutFood, after.exhaustionLevel, after.needsExhaustion]);
      state = { ...state, ...after };
    }
    expect(seen).toEqual([[3.5, 0, 0], [4.5, 0, 0], [5.5, 1, 1]]);
  });

  it('asks DC 15 or two levels for half the water of a hot day at exhaustion 1', async () => {
    const { ask } = answers(false);
    const day = (await travelDay(who({ exhaustionLevel: 1 }), { ...fed, hotWeather: true }, ask))!;
    expect(day.saves).toEqual([{ for: 'water', ability: 'con', dc: 15, total: 10, passed: false }]);
    expect(day.after).toMatchObject({ exhaustionLevel: 3, needsExhaustion: 2 });
  });

  it('weighs thirst by the level after the march and before the food of the day', async () => {
    const starving = who({ daysWithoutFood: 4 });
    expect((await travelDay(starving, { hours: 8, pounds: 0, gallons: 0 }, () => null))!.after).toMatchObject({ exhaustionLevel: 2, needsExhaustion: 2 });
    expect((await travelDay(starving, { hours: 9, pounds: 0, gallons: 0 }, answers(false).ask))!.after).toMatchObject({ exhaustionLevel: 4, needsExhaustion: 3 });
  });

  it('stops at death, and at a save nobody could roll', async () => {
    const { ask, levels } = answers(false, false, false);
    const day = (await travelDay(who({ exhaustionLevel: 5, daysWithoutFood: 2 }), { ...fed, hours: 12 }, ask))!;
    expect(levels).toEqual([5]);
    expect(day).toMatchObject({ food: null, water: null, after: { exhaustionLevel: 6, daysWithoutFood: 2 } });
    expect(await travelDay(who(), { ...fed, hours: 9 }, () => null)).toBeNull();
  });

  it('frees the levels of hunger on a full day, without taking them off, and keeps them on any other', async () => {
    const worn = who({ exhaustionLevel: 2, needsExhaustion: 1 });
    expect((await travelDay(worn, fed, () => null))!.after).toMatchObject({ exhaustionLevel: 2, needsExhaustion: 0 });
    expect((await travelDay(worn, { ...fed, pounds: 0.5 }, () => null))!.after).toMatchObject({ exhaustionLevel: 2, needsExhaustion: 1 });
  });

  it('exhausts nobody immune, and counts the days all the same', async () => {
    const day = (await travelDay(who({ immune: 'Ward' }), { hours: 24, pounds: 0, gallons: 0 }, () => null))!;
    expect(day).toMatchObject({ saves: [], after: { exhaustionLevel: 0, needsExhaustion: 0, daysWithoutFood: 1 } });
  });

  it('reads the lower number where the level is below what hunger gave', () => {
    expect(travelNumbers({ exhaustionLevel: 1, needsExhaustion: 3 })).toEqual({ exhaustionLevel: 1, needsExhaustion: 1, daysWithoutFood: 0 });
    expect(travelNumbers(null)).toEqual({ exhaustionLevel: 0, needsExhaustion: 0, daysWithoutFood: 0 });
  });
});

describe('the requests', () => {
  const day = { characterIds: ['a', 'b'], pace: 'normal', hours: 8, perCharacter: { pounds: 1, gallons: 1 } };
  it('take the food for everyone or by character, and nobody left out', () => {
    expect(TravelPreviewSchema.safeParse(day).success).toBe(true);
    const by = { a: { pounds: 1, gallons: 1 }, b: { pounds: 0, gallons: 0.5 } };
    expect(TravelPreviewSchema.safeParse({ ...day, perCharacter: by }).success).toBe(true);
    expect(rationOf(by, 'b')).toEqual({ pounds: 0, gallons: 0.5 });
    expect(TravelPreviewSchema.safeParse({ ...day, perCharacter: { a: by.a } }).success).toBe(false);
  });
  it('refuse hours, days and numbers out of bounds', () => {
    for (const hours of [-1, 24.5, null]) expect(TravelPreviewSchema.safeParse({ ...day, hours }).success).toBe(false);
    expect(TravelApplySchema.safeParse(day).success).toBe(false);
    expect(TravelApplySchema.safeParse({ ...day, dayId: 'x'.repeat(65) }).success).toBe(false);
    const one = { characterId: 'a', exhaustionLevel: 1, needsExhaustion: 0, daysWithoutFood: 0.5 };
    const confirm = (more: object, rest: object = {}) => TravelConfirmSchema.safeParse({ dayId: 'd', characters: [{ ...one, ...more }], ...rest }).success;
    expect(confirm({})).toBe(true);
    for (const bad of [{ exhaustionLevel: 7 }, { needsExhaustion: -1 }, { daysWithoutFood: 0.25 }, { daysWithoutFood: 1001 }]) expect(confirm(bad)).toBe(false);
    expect(confirm({}, { passTime: true })).toBe(false);
    expect(confirm({}, { announce: true, hours: 8 })).toBe(false);
    expect(TravelConfirmSchema.safeParse({ dayId: 'd', characters: [one, one] }).success).toBe(false);
  });
  it('need the DM\'s own DC for a check', () => {
    expect(TravelPreviewSchema.safeParse({ ...day, check: { purpose: 'navigate' } }).success).toBe(false);
    expect(CheckRequestSchema.safeParse({ targets: [{ characterId: 'a' }], check: { kind: 'skill', skill: 'survival' }, dc: 17 }).success).toBe(true);
  });
});

describe('how the group travels', () => {
  const never = () => ({ total: null, passed: false });

  it('asks a DC 10 save after each full hour of swimming without a swimming speed', async () => {
    const day = (await travelDay(who(), { hours: 3.5, pounds: 1, gallons: 1, by: 'swim' }, never))!;
    expect(day.saves.map((s) => [s.for, s.hour, s.dc])).toEqual([['swim', 1, 10], ['swim', 2, 10], ['swim', 3, 10]]);
    expect(day.after.exhaustionLevel).toBe(3);
    expect(day.reasons).toContain('Long swimming: 3 of 3 saves failed');
  });

  it('marches a swimmer with a swimming speed, and nobody aboard a ship', async () => {
    const swimmer = (await travelDay(who({ swimSpeed: true }), { hours: 9, pounds: 1, gallons: 1, by: 'swim' }, never))!;
    expect(swimmer.saves.map((s) => [s.for, s.hour])).toEqual([['march', 9]]);
    const aboard = (await travelDay(who(), { hours: 24, pounds: 1, gallons: 1, by: 'ship' }, never))!;
    expect(aboard.saves).toEqual([]);
    expect(aboard.after.exhaustionLevel).toBe(0);
  });
});

describe('a part of a day (a walk on a travel map)', () => {
  const who = { exhaustionLevel: 0, needsExhaustion: 0, daysWithoutFood: 0, constitutionModifier: 0, immune: null };
  const rations = { pounds: 0, gallons: 0 };
  const hours = async (day: Parameters<typeof travelDay>[1], more: object = {}) => (await travelDay({ ...who, ...more }, day, () => ({ total: 20, passed: true })))!.saves.filter((s) => s.for !== 'water').map((s) => s.hour);

  it('asks the saves its own hours bring, fractions counted together', async () => {
    expect(await hours({ ...rations, hours: 3, walkedBefore: 7 })).toEqual([9, 10]);
    expect(await hours({ ...rations, hours: 2, walkedBefore: 10 })).toEqual([11, 12]);
    expect(await hours({ ...rations, hours: 0.3333, walkedBefore: 8.66667 })).toEqual([9]);
    expect(await hours({ ...rations, hours: 1, walkedBefore: 4, highAltitude: true })).toEqual([9, 10]);
    expect(await hours({ ...rations, hours: 1.5, walkedBefore: 1.5, by: 'swim' })).toEqual([2, 3]);
  });
  it('asks nothing for food and water where the day\'s were had', async () => {
    const done = await travelDay({ ...who, daysWithoutFood: 2, needsExhaustion: 0 }, { ...rations, hours: 1, walkedBefore: 1, fed: true }, () => null);
    expect(done).toMatchObject({ food: null, water: null, after: { exhaustionLevel: 0, needsExhaustion: 0, daysWithoutFood: 2 } });
  });
});
