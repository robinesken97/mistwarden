import { describe, expect, it } from 'vitest';
import { addToRoute, hoursWords, isTravelMap, milesWords, planRoute, routeCells, stepsWords } from '../travelRoute';
import { hexDistance } from '../tokenCentre';

const HEX = { width: 40, height: 30, gridSize: 50, gridType: 'hexPointy', gridOffsetX: 0, gridOffsetY: 0 } as const;
const SQUARE = { ...HEX, gridType: 'square' } as const;
const by = { milesPerCell: 0.25, milesPerHour: 3, hoursToday: 8, hoursADay: 8 };
const way = (n: number, hard = false) => Array.from({ length: n + 1 }, (_, x) => ({ x, y: 0, ...(hard && x > 0 && { hard }) }));

describe('travelRoute', () => {
  it('takes a square wider than a battle map allows for a travel map', () => {
    expect(isTravelMap({ feetPerSquare: 1320 })).toBe(true);
    expect(isTravelMap({ feetPerSquare: 100 })).toBe(false);
    expect(isTravelMap(null)).toBe(false);
  });

  it.each([HEX, SQUARE])('walks from bend to bend without a gap ($gridType)', (frame) => {
    const cells = routeCells([{ x: 2, y: 3 }, { x: 9, y: 6 }, { x: 9, y: 12, hard: true }], frame);
    expect(cells[0]).toEqual({ x: 2, y: 3 });
    expect(cells.slice(-1)[0]).toEqual({ x: 9, y: 12, hard: true });
    for (let i = 1; i < cells.length; i++) {
      const [a, b] = [cells[i - 1]!, cells[i]!];
      expect(frame === HEX ? hexDistance(a, b, HEX) : Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y))).toBe(1);
    }
    expect(cells.filter((c) => c.hard)).toHaveLength(6);
  });

  it('cuts a route drawn back over itself', () => {
    expect(addToRoute(way(3), { x: 1, y: 0 }, SQUARE)).toEqual(way(1));
    expect(addToRoute(way(1), { x: 2, y: 0 }, SQUARE)).toEqual(way(2));
  });

  it('leaves out a cell the finger only brushed', () => {
    expect(addToRoute([{ x: 0, y: 0 }, { x: 1, y: 1 }], { x: 1, y: 0 }, SQUARE)).toEqual([{ x: 0, y: 0 }, { x: 1, y: 0 }]);
    // A tap far off is a bend of its own, whatever lies between.
    expect(addToRoute([{ x: 0, y: 0 }, { x: 5, y: 1 }], { x: 1, y: 0 }, SQUARE)).toHaveLength(3);
  });

  it('counts a difficult mile as two and says where each day ends', () => {
    expect(planRoute(way(12), by)).toMatchObject({ miles: 3, hardMiles: 0, hours: 1, days: [12] });
    expect(planRoute(way(12, true), by)).toMatchObject({ miles: 3, hardMiles: 3, hours: 2 });
    const long = planRoute(way(200), { ...by, hoursToday: 2 });
    expect(long.days).toEqual([24, 120, 200]);
    expect(long.lastHours).toBeCloseTo(20 / 3);
    expect(planRoute(way(0), by).days).toEqual([]);
    // No hours left today, and a cell longer than a day: it still gets there.
    expect(planRoute(way(2), { ...by, milesPerCell: 30, hoursToday: 0 }).days).toEqual([0, 1, 2]);
  });

  it('writes what steps cost in feet or miles', () => {
    expect(stepsWords([5, 10], 5)).toBe('5/10 ft');
    expect(stepsWords([1320, 2640], 1320)).toBe('0.25/0.5 mile');
  });

  it('writes miles and hours', () => {
    expect([milesWords(1), milesWords(10.25), milesWords(0.1 + 0.2)]).toEqual(['1 mile', '10.25 miles', '0.3 miles']);
    expect([hoursWords(4.66), hoursWords(0.5), hoursWords(6), hoursWords(0), hoursWords(5.999)]).toEqual(['4 h 40 min', '30 min', '6 h', '0 min', '6 h']);
  });
});
