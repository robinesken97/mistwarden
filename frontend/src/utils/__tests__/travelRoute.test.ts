import { describe, expect, it } from 'vitest';
import { addToRoute, cutLastStretch, hiddenOnWay, hoursWords, isTravelMap, milesWords, openedAlong, partyAside, planRoute, routeCells, stepsWords, stoppedHours, wayPoints, waySide } from '../travelRoute';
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

  it('fills the way between two cells, and not a leg moved by hand', () => {
    expect(wayPoints([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 9, y: 0 }], SQUARE).map((p) => p.x)).toEqual([25, 50, 75, 475]);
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

  it('cuts the last stretch of one ground', () => {
    const mixed = [...way(3), { x: 4, y: 0, hard: true }, { x: 5, y: 0, hard: true }];
    expect(cutLastStretch(mixed)).toEqual(way(3));
    expect(cutLastStretch(way(3))).toEqual(way(0));
    expect(cutLastStretch(way(0))).toEqual(way(0));
  });

  it('says on which side of a place the way runs', () => {
    const side = waySide({ x: 5, y: 5 }, [{ x: 5, y: 5 }, { x: 6, y: 5 }, { x: 7, y: 5 }], SQUARE)!;
    expect([side.x, side.y]).toEqual([1, 0]);
    expect(waySide({ x: 5, y: 5 }, [{ x: 30, y: 5 }], SQUARE)).toBeNull();
  });

  it('sets the marker beside a place it stands on, on the trail that led there, else where the route begins', () => {
    const party = { party: true, position: { x: 4, y: 0 }, size: { width: 1 } };
    const keep = { position: { x: 4, y: 0 }, size: { width: 2 } };
    expect(partyAside([party], way(4), [], SQUARE)).toBeNull();
    // Cell 4's centre is at 225 across: 35 back along the trail, in cell 3.
    expect(partyAside([party, keep], way(4), [], SQUARE)).toMatchObject({ at: { x: 190 }, on: 'trail', from: 1 });
    expect(partyAside([party, keep], [], way(8).slice(4), SQUARE)).toMatchObject({ at: { x: 260 }, on: 'route', from: 1 });
    expect(partyAside([party, keep], [], [], SQUARE)).toMatchObject({ on: null });
  });

  it('opens the fog only up to the ground of a hidden place', () => {
    const opened = (...hidden: Array<{ x: number; y: number; ground: number }>) => openedAlong([{ x: 10, y: 5 }], hidden, 4, SQUARE)[0];
    expect(opened()).toBe(4);
    expect(opened({ x: 30, y: 5, ground: 1 })).toBe(4);
    expect(opened({ x: 13, y: 5, ground: 1 })).toBe(1.5);
    expect(opened({ x: 10, y: 5, ground: 3 })).toBe(0);
  });

  it('draws the fog in before a hidden place and lets it out again after it', () => {
    const open = openedAlong(way(30), [{ x: 15, y: 0, ground: 1 }], 4, SQUARE);
    expect(open[15]).toBe(0);
    expect([open[0], open[30]]).toEqual([4, 4]);
    for (let i = 1; i < open.length; i++) expect(Math.abs(open[i]! - open[i - 1]!)).toBeLessThan(0.34);
  });

  it('counts the hours that were not walked, over midnight too', () => {
    const date = (day: number, minute: number) => ({ day, minute }) as Parameters<typeof stoppedHours>[0];
    expect(stoppedHours(date(1, 600), date(1, 960), 29 / 6)).toBeCloseTo(7 / 6);
    expect(stoppedHours(date(1, 1380), date(2, 60), 1)).toBe(1);
    expect(stoppedHours(date(1, 600), date(1, 600), 1)).toBe(0);
  });

  it('writes what steps cost in feet or miles', () => {
    expect(stepsWords([5, 10], 5)).toBe('5/10 ft');
    expect(stepsWords([1320, 2640], 1320)).toBe('0.25/0.5 mile');
  });

  it('writes miles and hours', () => {
    expect([milesWords(1), milesWords(10.25), milesWords(0.1 + 0.2)]).toEqual(['1 mile', '10.25 miles', '0.3 miles']);
    expect([hoursWords(4.66), hoursWords(0.5), hoursWords(6), hoursWords(0), hoursWords(5.999)]).toEqual(['4 h 40 min', '30 min', '6 h', '0 min', '6 h']);
  });

  it('names the hidden places whose ground narrows the strip, as they come, and not the one they go to', () => {
    const place = (id: string, x: number, y: number, over = {}) => ({ id, type: 'object', visible: false, position: { x, y }, ...over });
    // Quarter miles: the fog opens six and a half cells round the trail, less a cell and a half at a place.
    const tokens = [place('far', 20, 9), place('late', 25, 3), place('early', 5, 7), place('wide', 15, 9, { hiddenGround: 3 }), place('shown', 8, 0, { visible: true }), place('goal', 30, 0), place('wolf', 9, 0, { type: 'npc' }), place('party', 0, 0, { party: true })];
    expect(hiddenOnWay(way(30), tokens, 1320, SQUARE).map((t) => t.id)).toEqual(['early', 'wide', 'late']);
    expect(hiddenOnWay(way(0), tokens, 1320, SQUARE)).toEqual([]);
  });
});
