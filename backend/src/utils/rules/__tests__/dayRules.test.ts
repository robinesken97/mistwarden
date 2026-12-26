import { readFileSync } from 'fs';
import path from 'path';
import {
  barding, carryingCapacityOfSize, crafting, craftingLifestyleCost, daysWithoutFoodLimit, foodDay, hirelingCost,
  coinWords, lastLongRestOf, longRestAfter, longRestTooSoon, payFrom, purseCp, purseOf,
  lifestyleCost, longRestAllowed, longRestInterrupted, LAND_VEHICLES, MOUNT_ANIMALS, needsExhaustionLocked,
  professionLifestyle, pullingCapacity, recuperating, researchingCost, saddleSuits, SADDLES, spellcastingServiceCost,
  staysMountedWithAdvantage, training, waterDay, waterSpeed, WATER_VEHICLES,
} from '../dayRules';

// Values worked out by hand from SRD 5.1.

describe('dayRules parity with the frontend copy', () => {
  it('is the same file on both sides', () => {
    const read = (p: string) => readFileSync(path.resolve(__dirname, p), 'utf8');
    expect(read('../../../../../frontend/src/utils/rules/dayRules.ts')).toBe(read('../dayRules.ts'));
  });
});

/** Days of `pounds` each, from a full stomach: the day numbers that bring a level. */
const levelDays = (pounds: number, constitutionModifier: number, days: number) => {
  let daysWithoutFood = 0;
  const hit: number[] = [];
  for (let day = 1; day <= days; day++) {
    const result = foodDay({ pounds, daysWithoutFood, constitutionModifier });
    daysWithoutFood = result.daysWithoutFood;
    if (result.exhaustionLevels) hit.push(day);
  }
  return hit;
};

describe('food', () => {
  it.each([[-4, 1], [-2, 1], [-1, 2], [0, 3], [3, 6]])('Constitution modifier %i: %i days without', (mod, limit) => {
    expect(daysWithoutFoodLimit(mod)).toBe(limit);
  });

  it('brings a level for each day beyond the limit', () => {
    expect(levelDays(0, 2, 7)).toEqual([6, 7]);
    expect(levelDays(0, -4, 3)).toEqual([2, 3]);
  });

  it('makes food last twice as long on half a pound', () => {
    expect(levelDays(0.5, 0, 10)).toEqual([8, 10]);
  });

  it('says too long for every day past the limit, with or without a level', () => {
    expect(foodDay({ pounds: 0.5, daysWithoutFood: 4, constitutionModifier: 0 }))
      .toEqual({ daysWithoutFood: 4.5, exhaustionLevels: 0, reason: 'Too long without food' });
    expect(foodDay({ pounds: 0.5, daysWithoutFood: 2.5, constitutionModifier: 0 }).reason).toBe('Within the days without food');
  });

  it('counts less than half a pound as a day and three quarters as half', () => {
    expect(foodDay({ pounds: 0.4, daysWithoutFood: 0, constitutionModifier: 0 }).daysWithoutFood).toBe(1);
    expect(foodDay({ pounds: 0.75, daysWithoutFood: 0, constitutionModifier: 0 }).daysWithoutFood).toBe(0.5);
  });

  it('resets the count on a normal day of eating', () => {
    expect(foodDay({ pounds: 1, daysWithoutFood: 9, constitutionModifier: 0 })).toEqual({ daysWithoutFood: 0, exhaustionLevels: 0, reason: 'Ate enough' });
  });
});

describe('water', () => {
  it('asks a DC 15 save on half, none on less', () => {
    expect(waterDay({ gallons: 0.5 })).toEqual({ save: { ability: 'con', dc: 15 }, exhaustionLevels: 1, reason: 'Half water' });
    expect(waterDay({ gallons: 0.4 })).toEqual({ save: null, exhaustionLevels: 1, reason: 'Less than half water' });
    expect(waterDay({ gallons: 1 }).exhaustionLevels).toBe(0);
  });

  it('needs two gallons in hot weather', () => {
    expect(waterDay({ gallons: 1, hotWeather: true }).reason).toBe('Half water');
    expect(waterDay({ gallons: 0.9, hotWeather: true }).reason).toBe('Less than half water');
    expect(waterDay({ gallons: 2, hotWeather: true }).reason).toBe('Drank enough');
  });

  it('costs two levels with exhaustion already, either way', () => {
    expect(waterDay({ gallons: 0.5, exhaustionLevel: 1 }).exhaustionLevels).toBe(2);
    expect(waterDay({ gallons: 0, exhaustionLevel: 3 }).exhaustionLevels).toBe(2);
    expect(waterDay({ gallons: 1, exhaustionLevel: 3 }).exhaustionLevels).toBe(0);
  });

  it('locks the exhaustion until both are had in full', () => {
    expect(needsExhaustionLocked({ pounds: 1, gallons: 1 })).toBe(false);
    expect(needsExhaustionLocked({ pounds: 0.5, gallons: 1 })).toBe(true);
    expect(needsExhaustionLocked({ pounds: 1, gallons: 1, hotWeather: true })).toBe(true);
  });
});

describe('long rests', () => {
  it('allows one in 24 hours', () => {
    expect(longRestAllowed(null)).toEqual({ allowed: true, reason: null });
    expect(longRestAllowed(24).allowed).toBe(true);
    expect(longRestAllowed(23.5)).toEqual({ allowed: false, reason: 'One long rest in 24 hours' });
    expect(longRestAllowed(0).allowed).toBe(false);
  });

  it('counts from the end of one rest to the end of the next', () => {
    const hour = (day: number, clock: number) => day * 24 + clock;
    const lastEnd = hour(1, 6);
    // Lying down at 22:00 and up at 06:00.
    expect(longRestAllowed(hour(2, 6) - lastEnd).allowed).toBe(true);
    // Another eight hours right after the first.
    expect(longRestAllowed(hour(1, 14) - lastEnd).allowed).toBe(false);
  });

  it('begins again after an hour of strain', () => {
    expect(longRestInterrupted(0.9)).toEqual({ restart: false, reason: null });
    expect(longRestInterrupted(1)).toEqual({ restart: true, reason: 'Strenuous activity' });
  });
});

describe('when the last long rest ended', () => {
  it('reads what the sheet keeps, and nothing else', () => {
    expect(lastLongRestOf({ longRest: { minutes: 30, passed: true } })).toEqual({ minutes: 30, passed: true });
    for (const longRest of [undefined, null, 5, { minutes: -1 }, { minutes: 'x' }]) expect(lastLongRestOf({ longRest })).toBeNull();
  });

  it('is too soon where the new one would end within 24 hours, once time has passed', () => {
    expect(longRestTooSoon({ minutes: 9 * 60, passed: true }, 480)).toBe(9);
    expect(longRestTooSoon({ minutes: 16 * 60, passed: true }, 480)).toBeNull();
    // A table that passes no time is told nothing.
    expect(longRestTooSoon({ minutes: 0 }, 480)).toBeNull();
    expect(longRestTooSoon(null, 480)).toBeNull();
  });

  it('counts passed time on, the rest\'s own hours once, and forgets it after a day', () => {
    expect(longRestAfter({ minutes: 0 }, 480, true)).toEqual({ minutes: 0, passed: true });
    expect(longRestAfter({ minutes: 0 }, 60, false)).toEqual({ minutes: 60, passed: true });
    expect(longRestAfter({ minutes: 0, passed: true }, 480, true)).toEqual({ minutes: 480, passed: true });
    expect(longRestAfter({ minutes: 1000, passed: true }, 440, false)).toBeNull();
  });
});

describe('coins', () => {
  it('pays with the small coins first and breaks one larger coin', () => {
    const purse = purseOf({ cp: 5, sp: 3, gp: 2, pp: 1 });
    expect(purseCp(purse)).toBe(1235);
    expect(payFrom(purse, 35)).toEqual({ cp: 0, sp: 0, ep: 0, gp: 2, pp: 1 });
    expect(payFrom(purse, 100)).toEqual({ cp: 5, sp: 3 + 3 - 3, ep: 0, gp: 1, pp: 1 });
    expect(payFrom(purse, 1235)).toEqual({ cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 });
    expect(payFrom(purse, 1236)).toBeNull();
  });

  it('never makes or loses a copper piece', () => {
    for (let cost = 0; cost <= 2500; cost += 7) {
      const purse = purseOf({ cp: cost % 9, sp: 4, ep: 3, gp: 7, pp: 2 });
      const after = payFrom(purse, cost);
      expect(after && purseCp(after)).toBe(purseCp(purse) >= cost ? purseCp(purse) - cost : null);
      if (after) expect(Object.values(after).every((n) => Number.isInteger(n) && n >= 0)).toBe(true);
    }
  });

  it('says an amount in gold, silver and copper', () => {
    expect([0, 5, 1250, 101].map(coinWords)).toEqual(['0 gp', '5 cp', '12 gp 5 sp', '1 gp 1 cp']);
  });
});

describe('lifestyles and hirelings', () => {
  it('prices the days', () => {
    expect(lifestyleCost('comfortable', 30)).toEqual({ costCp: 6000, isMinimum: false });
    expect(lifestyleCost('wretched', 30).costCp).toBe(0);
    expect(lifestyleCost('aristocratic')).toEqual({ costCp: 1000, isMinimum: true });
    expect(hirelingCost('skilled', 3, 5)).toEqual({ costCp: 3000, isMinimum: true });
    expect(hirelingCost('untrained', 2, 10)).toEqual({ costCp: 400, isMinimum: false });
    expect(hirelingCost('untrained', 0, 10).costCp).toBe(0);
  });
});

describe('spellcasting services', () => {
  it.each([1, 2])('asks 10 to 50 gp for a spell of level %i, materials on top', (level) => {
    expect(spellcastingServiceCost(level)).toEqual({ minCp: 1000, maxCp: 5000, plusExpensiveMaterials: true });
  });

  it.each([0, 1.5, 3, 9])('gives no price for level %s', (level) => {
    expect(spellcastingServiceCost(level)).toBeNull();
  });
});

describe('downtime', () => {
  it('crafts plate armor in 300 days alone and 100 with three', () => {
    expect(crafting(150000)).toEqual({ days: 300, materialCp: 75000, reason: null });
    expect(crafting(150000, 3).days).toBe(100);
    expect(crafting(700).days).toBe(2);
    expect(crafting(150000, 0)).toEqual({ days: null, materialCp: 75000, reason: 'No crafter' });
  });

  it('eases the lifestyle of a crafter', () => {
    expect(craftingLifestyleCost('modest', 10).costCp).toBe(0);
    expect(craftingLifestyleCost('comfortable', 10).costCp).toBe(1000);
    expect(craftingLifestyleCost('wealthy', 10).costCp).toBe(4000);
  });

  it('pays a lifestyle by the work', () => {
    expect(professionLifestyle().lifestyle).toBe('modest');
    expect(professionLifestyle({ organization: true }).lifestyle).toBe('comfortable');
    expect(professionLifestyle({ organization: true, performance: true }).lifestyle).toBe('wealthy');
  });

  it('gives the recuperating save after three days', () => {
    expect(recuperating(2)).toEqual({ save: null, onSuccess: [], reason: 'Fewer than 3 days' });
    expect(recuperating(3).save).toEqual({ ability: 'con', dc: 15 });
    expect(recuperating(3).onSuccess).toHaveLength(2);
  });

  it('adds research to the lifestyle and counts training down', () => {
    expect(researchingCost(10, 'modest').costCp).toBe(2000);
    expect(training()).toEqual({ daysLeft: 250, costLeftCp: 25000, learned: false });
    expect(training(100).costLeftCp).toBe(15000);
    expect(training(300)).toEqual({ daysLeft: 0, costLeftCp: 0, learned: true });
  });
});

describe('mounts and vehicles', () => {
  it('has the table values', () => {
    expect(MOUNT_ANIMALS.ridingHorse).toEqual({ costCp: 7500, speedFt: 60, carryLb: 480 });
    expect(MOUNT_ANIMALS.elephant.carryLb).toBe(1320);
    expect(LAND_VEHICLES.wagon).toEqual({ costCp: 3500, weightLb: 400 });
    expect(SADDLES.military).toEqual({ costCp: 2000, weightLb: 30 });
    expect(WATER_VEHICLES.sailingShip.speedMph).toBe(2);
  });

  it('pulls five times what is carried, the vehicle included', () => {
    expect(pullingCapacity(['draftHorse'])).toEqual({ totalLb: 2700, loadLb: 2700 });
    expect(pullingCapacity(['draftHorse', 'draftHorse'], 'wagon')).toEqual({ totalLb: 5400, loadLb: 5000 });
    expect(pullingCapacity([], 'wagon')).toEqual({ totalLb: 0, loadLb: 0 });
  });

  it('bards at four times the price and twice the weight', () => {
    expect(barding(7500, 55)).toEqual({ costCp: 30000, weightLb: 110 });
  });

  it('knows the saddles', () => {
    expect(staysMountedWithAdvantage('military')).toBe(true);
    expect(staysMountedWithAdvantage('riding')).toBe(false);
    expect(saddleSuits('riding', { flying: true })).toBe(false);
    expect(saddleSuits('exotic', { aquatic: true })).toBe(true);
    expect(saddleSuits('riding', {})).toBe(true);
  });

  it('rows with the current and not against it', () => {
    expect(waterSpeed('rowboat', 3).mph).toBe(4.5);
    expect(waterSpeed('keelboat', 3, 'upstream')).toEqual({ mph: null, reason: 'Cannot be rowed against the current' });
    expect(waterSpeed('rowboat', 0, 'upstream').mph).toBe(1.5);
    expect(waterSpeed('galley', 3, 'upstream').mph).toBe(4);
  });
});

describe('carrying by size', () => {
  it.each([['Tiny', 75], ['Small', 150], ['Medium', 150], ['Large', 300], ['Gargantuan', 1200]] as const)(
    'Strength 10, %s: %i pounds', (size, carry) => {
      expect(carryingCapacityOfSize(10, size)).toEqual({ carry, pushDragLift: carry * 2 });
    });
});
