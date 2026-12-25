// Added for Mistwarden on 2026-12-14.
/**
 * Small 5E core rules (SRD 5.1): climbing and swimming, standing up from prone,
 * falling, a speed of 0 (grappled, stunned and the like), death by exhaustion, Bloodied.
 */
import {
  difficultCellSet, fallingDamage, FALL_MAX_DICE, moveIsSlowed, moveMultiplier, pathCostFt, standUpCostFt, standUpRefusal, stepCosts, straightPath,
} from '../movementCost';
import { conditionSpeed, fifthEditionSpeed, fifthEditionSpeedBreakdown, speedZeroCondition } from '../rules/fifthEdition';
import { bloodiedShown, deathSaveStatus, diedOfExhaustion, isBloodied, makesDeathSave } from '../rules/hitPoints';
import { collectModifiers, npcSpeedOf, sheetHasSpeed } from '../rules/effects';
import { EconomySetSchema, EconomyUseSchema } from '../../validators/economy';

const none = new Set<string>();
const line = straightPath({ x: 0, y: 0 }, { x: 4, y: 0 });

describe('climbing and swimming', () => {
  it('cost double without the speed, the same path as difficult terrain', () => {
    expect(pathCostFt({ x: 0, y: 0 }, line, { feetPerSquare: 5, difficult: none, slowed: true })).toBe(40);
    expect(pathCostFt({ x: 0, y: 0 }, line, { feetPerSquare: 5, difficult: none })).toBe(20);
  });

  it('add to difficult terrain: three times the cost through both', () => {
    const difficult = difficultCellSet([{ x: 2, y: 0 }]);
    expect(stepCosts({ x: 0, y: 0 }, line, { feetPerSquare: 5, difficult, slowed: true })).toEqual([10, 15, 10, 10]);
    expect(moveMultiplier(true, true)).toBe(3);
    expect(moveMultiplier(false, false)).toBe(1);
  });

  it('cost nothing extra with a climbing or swimming speed', () => {
    expect(moveIsSlowed('climb', { climb: 30 })).toBe(false);
    expect(moveIsSlowed('climb', { swim: 30 })).toBe(true);
    expect(moveIsSlowed('swim', { swim: 0 })).toBe(true);
    expect(moveIsSlowed(null, {})).toBe(false);
  });

  it('read the speeds from a stat block and a sheet\'s effects', () => {
    expect(npcSpeedOf('30 ft., climb 30 ft., swim 40 ft.', 'climb')).toBe(30);
    expect(npcSpeedOf('30 ft., climb 30 ft., swim 40 ft.', 'swim')).toBe(40);
    expect(npcSpeedOf('30 ft.', 'swim')).toBeNull();
    const sheet = { activeEffects: [{ name: 'Climbing boots', source: { kind: 'item', name: 'Boots' }, modifiers: [{ kind: 'set', target: 'speed.climb', value: 30 }] }] };
    expect(sheetHasSpeed(collectModifiers({ sheet }), 'climb')).toBe(true);
    expect(sheetHasSpeed(collectModifiers({ sheet }), 'swim')).toBe(false);
  });

  it('the economy takes a move mode and a surprise mark by hand', () => {
    expect(EconomySetSchema.safeParse({ tokenId: 't', patch: { moving: 'climb' } }).success).toBe(true);
    expect(EconomySetSchema.safeParse({ tokenId: 't', patch: { moving: null, surprised: true } }).success).toBe(true);
    expect(EconomySetSchema.safeParse({ tokenId: 't', patch: { moving: 'fly' } }).success).toBe(false);
    expect(EconomyUseSchema.safeParse({ tokenId: 't', action: 'standUp' }).success).toBe(true);
  });
});

describe('standing up from prone', () => {
  it('costs half the speed, rounded down', () => {
    expect(standUpCostFt(30)).toBe(15);
    expect(standUpCostFt(25)).toBe(12);
  });

  it('needs that much movement left, and a speed above 0', () => {
    expect(standUpRefusal(30, { movementFt: 0 })).toBeNull();
    expect(standUpRefusal(30, { movementFt: 15 })).toBeNull();
    expect(standUpRefusal(30, { movementFt: 20 })).toMatch(/15 ft/);
    expect(standUpRefusal(30, { movementFt: 20, dashed: true })).toBeNull();
    expect(standUpRefusal(0, { movementFt: 0 })).toMatch(/Speed 0/);
  });
});

describe('falling', () => {
  it.each([[0, 0], [9, 0], [10, 1], [25, 2], [60, 6], [200, 20], [1000, FALL_MAX_DICE]])('%i ft: %i d6', (feet, dice) => {
    const fall = fallingDamage(feet);
    expect(fall.dice).toBe(dice);
    expect(fall.expression).toBe(dice ? `${dice}d6` : null);
    expect(fall.prone).toBe(dice > 0);
  });
});

describe('a speed of 0', () => {
  const sheet = (conditions: string[]) => ({ baseSpeed: 30, speedMode: 'computed', conditions });

  it('under a condition that stops all movement, at the table', () => {
    expect(speedZeroCondition(['Grappled'])).toBe('Grappled');
    expect(speedZeroCondition(['poisoned', 'restrained'])).toBe('Restrained');
    // SRD 5.1, Conditions: these "can't move"; an incapacitated creature may.
    for (const c of ['Paralyzed', 'Petrified', 'Stunned', 'Unconscious']) expect(speedZeroCondition([c])).toBe(c);
    expect(speedZeroCondition(['Prone', 'Incapacitated'])).toBeNull();
    expect(conditionSpeed(30, ['grappled'])).toBe(0);
    expect(conditionSpeed(30, [])).toBe(30);
    expect(fifthEditionSpeed(sheet(['Grappled']), '2014-levels').value).toBe(0);
    expect(fifthEditionSpeedBreakdown(sheet(['Restrained']), '2014-levels')?.terms.at(-1)).toEqual({ label: 'Restrained', amount: -30 });
  });

  it('a bonus to the speed does not help ("can\'t benefit from any bonus")', () => {
    const fast = { ...sheet(['Grappled']), classes: [{ name: 'Barbarian', level: 5 }] };
    expect(fifthEditionSpeed(fast, '2014-levels').value).toBe(0);
  });

  it('the sheet\'s own speed, printed without a rule, keeps it', () => {
    expect(fifthEditionSpeed(sheet(['Grappled'])).value).toBe(30);
  });
});

describe('exhaustion level 6', () => {
  it('is death', () => {
    expect(diedOfExhaustion(6)).toBe(true);
    expect(diedOfExhaustion(5)).toBe(false);
    expect(deathSaveStatus({ successes: 0, failures: 0 }, 6)).toEqual({ dead: true, stable: false });
    expect(deathSaveStatus({ successes: 3, failures: 0 }, 6).stable).toBe(false);
    expect(deathSaveStatus({ successes: 0, failures: 0 }, 5).dead).toBe(false);
  });

  it('no death save is made', () => {
    expect(makesDeathSave({ current: 0, maximum: 20 }, { successes: 0, failures: 0 })).toBe(true);
    expect(makesDeathSave({ current: 0, maximum: 20 }, { successes: 0, failures: 0 }, 6)).toBe(false);
  });

  it('no death save while a form stands over own hit points at 0: its hit points are the ones in play (SRD 5.1 Polymorph)', () => {
    expect(makesDeathSave({ current: 0, maximum: 20, form: { current: 9, maximum: 11 } }, { successes: 0, failures: 0 })).toBe(false);
  });
});

describe('Bloodied', () => {
  it('at half the hit points or fewer, above 0', () => {
    expect(isBloodied({ current: 10, max: 20 })).toBe(true);
    expect(isBloodied({ current: 11, max: 20 })).toBe(false);
    expect(isBloodied({ current: 5, max: 11 })).toBe(true);
    expect(isBloodied({ current: 0, max: 20 })).toBe(false);
    expect(isBloodied({ current: 3, maximum: 10 })).toBe(true);
    expect(isBloodied(null)).toBe(false);
  });

  it('shown only where the campaign turns the marker on', () => {
    expect(bloodiedShown({ bloodied: true }, { current: 4, max: 10 })).toBe(true);
    expect(bloodiedShown({ bloodied: false }, { current: 4, max: 10 })).toBe(false);
    expect(bloodiedShown(undefined, { current: 4, max: 10 })).toBe(false);
  });
});
