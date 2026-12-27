// Added for Mistwarden on 2026-12-14.
/**
 * Small 5E core rules (SRD 5.1): climbing and swimming, standing up from prone,
 * falling, a speed of 0 (grappled, stunned and the like), death by exhaustion, Bloodied.
 */
import {
  cheapestWay, difficultCellSet, fallingDamage, FALL_MAX_DICE, MOVE_MODES, moveIsSlowed, moveMultiplier, pathCostFt, standUpCostFt, standUpRefusal, standUpSpeedFt, stepCosts, straightPath,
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
    expect(MOVE_MODES.every((moving) => EconomySetSchema.safeParse({ tokenId: 't', patch: { moving } }).success)).toBe(true);
    expect(EconomySetSchema.safeParse({ tokenId: 't', patch: { moving: 'jump' } }).success).toBe(false);
    expect(EconomyUseSchema.safeParse({ tokenId: 't', action: 'standUp' }).success).toBe(true);
  });
});

describe('cheapestWay', () => {
  const map = { width: 20, height: 20 };
  type Rules = Parameters<typeof cheapestWay>[2];
  const rules = (cells: string[], more: Partial<Rules> = {}): Rules => ({ feetPerSquare: 5, difficult: new Set(cells), ...more });
  const costFt = (...way: Parameters<typeof cheapestWay>) => cheapestWay(...way)?.costFt ?? null;
  const from = { x: 1, y: 5 };
  const wall = Array.from({ length: 20 }, (_, y) => `4,${y}`);

  it('is the straight line over open ground, whatever the ceiling', () => {
    for (const to of [{ x: 7, y: 5 }, { x: 5, y: 12 }, { x: 0, y: 0 }]) expect(cheapestWay(from, to, rules([]), map, 5)).toEqual({ path: straightPath(from, to), costFt: Math.max(Math.abs(to.x - 1), Math.abs(to.y - 5)) * 5 });
    expect(cheapestWay(from, from, rules(['1,5']), map, 30)).toEqual({ path: [], costFt: 0 });
  });

  it('goes round a painted patch where that is cheaper, and through it at its cost where it is not', () => {
    const round = cheapestWay(from, { x: 7, y: 5 }, rules(['4,5']), map, 35)!;
    expect(round.costFt).toBe(30);
    expect(round.path).toHaveLength(6);
    expect(round.path).not.toContainEqual({ x: 4, y: 5 });
    // Off the line for no longer than it must be.
    expect(round.path.filter((c) => c.y !== 5)).toHaveLength(1);
    expect(cheapestWay(from, { x: 7, y: 5 }, rules(wall), map, 35)).toEqual({ path: straightPath(from, { x: 7, y: 5 }), costFt: 35 });
    // Dearer than the ceiling, its cost is told all the same.
    expect(costFt(from, { x: 7, y: 5 }, rules(wall), map, 30)).toBe(35);
  });

  it('does not hold a token between squares to all it touches where it starts and stops', () => {
    const past = (to: { x: number; y: number }, start = from, more: Partial<Rules> = {}) => costFt(start, to, rules([], { blocked: new Set(wall), ...more }), map, 60);
    expect(past({ x: 3.5, y: 5 })).toBe(15);
    expect(past({ x: 4, y: 5 })).toBeNull();
    expect(past({ x: 4, y: 5 }, from, { size: { width: 0.5, height: 0.5 } })).toBe(15);
    expect(past({ x: 5.4, y: 5 })).toBeNull(); // past it is past it
    expect(past({ x: 2, y: 5 }, { x: 3.6, y: 5 })).toBe(10);
    // Straight up out of the squares it started on, a foe touching the last of them.
    expect(cheapestWay({ x: 2.6, y: 5 }, { x: 3, y: 8 }, rules([], { blocked: new Set(['4,6', '5,6']), size: { width: 2, height: 2 } }), map, 60)!.path[0]).toEqual({ x: 3, y: 6 });
  });

  it('says what the move costs where it is too far whatever stands there', () => {
    const blocked = { blocked: new Set(wall) };
    expect(costFt(from, { x: 13, y: 5 }, rules([], blocked), map, 30)).toBe(60);
    expect(costFt(from, { x: 7, y: 5 }, rules([], blocked), map, 0)).toBe(30);
    expect(costFt(from, { x: 7, y: 5 }, rules([], blocked), map, 30)).toBeNull();
  });

  it('never enters a blocked square: round it, or no way at all', () => {
    const round = cheapestWay(from, { x: 7, y: 5 }, rules([], { blocked: new Set(['4,4', '4,5', '4,6']) }), map, 60)!;
    expect(round.costFt).toBe(30);
    expect(round.path.some((c) => c.x === 4 && c.y >= 4 && c.y <= 6)).toBe(false);
    expect(costFt(from, { x: 3, y: 5 }, rules([], { blocked: new Set(['2,4', '2,5', '2,6']) }), map, 30)).toBe(20);
    expect(costFt(from, { x: 3, y: 5 }, rules([], { blocked: new Set(['2,4', '2,5', '2,6']) }), map, 15)).toBeNull();
    for (const feet of [30, Infinity]) expect(cheapestWay(from, { x: 7, y: 5 }, rules([], { blocked: new Set(wall) }), map, feet)).toBeNull();
    // A Large token needs two squares of room.
    expect(costFt({ x: 1, y: 0 }, { x: 6, y: 0 }, rules([], { size: { width: 2, height: 2 }, blocked: new Set(['4,2']) }), map, 60)).toBe(25);
    expect(costFt({ x: 1, y: 0 }, { x: 6, y: 0 }, rules([], { size: { width: 2, height: 2 }, blocked: new Set(['4,1', '4,3']) }), map, 60)).toBe(45);
  });

  it('needs room for the whole footprint, and stays on the map', () => {
    expect(costFt({ x: 1, y: 0 }, { x: 5, y: 0 }, rules(['3,0', '3,1', '3,2']), map, 25)).toBe(25);
    expect(costFt({ x: 1, y: 0 }, { x: 5, y: 0 }, rules(['3,0', '3,1']), map, 25)).toBe(20);
    expect(costFt({ x: 1, y: 0 }, { x: 5, y: 0 }, rules(['3,0', '3,1'], { size: { width: 2, height: 2 } }), map, 30)).toBe(25);
    expect(costFt({ x: 1, y: 0 }, { x: 5, y: 0 }, rules(['3,0', '3,1', '3,2'], { size: { width: 2, height: 2 } }), map, 30)).toBe(30);
  });

  it('counts every second diagonal twice on the alternating rule', () => {
    expect(costFt({ x: 1, y: 5 }, { x: 5, y: 5 }, rules(['3,5'], { diagonalRule: 'alternating' }), map, 25)).toBe(25);
    expect(costFt({ x: 1, y: 5 }, { x: 5, y: 9 }, rules([], { diagonalRule: 'alternating' }), map, 99)).toBe(30);
  });

  it('is quick on a large map', () => {
    const large = { width: 100, height: 100 };
    const start = Date.now();
    expect(costFt({ x: 0, y: 0 }, { x: 45, y: 45 }, rules(Array.from({ length: 100 }, (_, y) => `20,${y}`)), large, 400)).toBe(230);
    expect(Date.now() - start).toBeLessThan(1000);
    expect(costFt({ x: 0, y: 0 }, { x: 90, y: 90 }, rules(['20,20']), large, 455)).toBe(455);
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
    // Walk 10, fly 60, 40 feet flown: 5 for standing up, of the 20 its flight leaves.
    expect([standUpRefusal(10, { movementFt: 40 }, 60), standUpRefusal(10, { movementFt: 56 }, 60)]).toEqual([null, 'Standing up takes 5 ft of movement: not enough left this turn.']);
    // The walking speed, or the best one where the creature walks not at all.
    expect([standUpSpeedFt(30, 60), standUpSpeedFt(0, 50), standUpSpeedFt(null, 50), standUpSpeedFt(undefined, null)]).toEqual([30, 50, 50, null]);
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
    expect(fifthEditionSpeedBreakdown(sheet(['Restrained']), '2014-levels')?.terms.at(-1)).toEqual({ label: 'Restrained', amount: -30, kind: 'condition' });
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
