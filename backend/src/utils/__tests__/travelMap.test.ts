// Added for Mistwarden on 2027-01-01.
import { encounterCells, hiddenPlaces, hoursAt, marchEnd, morningAfter, nightsWith, openedCells, reached, routeProblem, todayOn, travelSentTo, walksOn, type MapTravel } from '../travelMap';
import { hoursOpen } from '../travelSteps';
import { cellCentre } from '../tokenCentre';
import { fogHexes } from '../tokenFog';

/** A quarter mile to the cell. */
const map = { width: 40, height: 40, gridSize: 50, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0, feetPerSquare: 1320 };
const line = (n: number, hard = false) => Array.from({ length: n + 1 }, (_, x) => ({ x, y: 10, ...(hard && { hard: true }) }));

describe('nightsWith', () => {
  const trail = [{ x: 1, y: 1 }, { x: 2, y: 1 }, { x: 3, y: 1 }];
  it('takes one night to a cell, each named by the evening it began on', () => {
    const one = nightsWith([], trail[1]!, { day: 9, minute: 1000 }, trail);
    expect(one).toEqual([{ x: 2, y: 1, day: 9 }]);
    expect(nightsWith(one, trail[1]!, { day: 11, minute: 60 }, trail)).toEqual([{ x: 2, y: 1, day: 10 }]);
    expect(nightsWith(one, trail[2]!, null, trail)).toEqual([...one, { x: 3, y: 1 }]);
  });
  it('forgets the nights the trail no longer goes through', () => {
    expect(nightsWith([{ x: 1, y: 1 }, { x: 9, y: 9 }], null, null, trail.slice(1))).toEqual([]);
  });
});

describe('travelSentTo', () => {
  const stored: MapTravel = {
    trail: [{ x: 1, y: 1 }, { x: 2, y: 1 }], nights: [{ x: 1, y: 1, day: 3 }], route: [{ x: 2, y: 1 }, { x: 3, y: 1, hard: true }], stop: { encounter: { name: '2 wolves', table: 'T', roll: 4, creatures: [{ name: 'Wolf', count: 2 }] } },
    today: { hours: 1, miles: 3, began: { day: 4, minute: 480 }, fed: ['c'] }, canTakeBack: true, lastSceneId: 's', setups: [{ sceneId: 's', creatures: true }],
  };
  const at = (x: number) => [{ party: true, position: { x, y: 1 } }];

  it.each(['PLAYER', 'SPECTATOR', undefined])('sends %s the trail and its nights alone', (role) => {
    expect(travelSentTo(role, { ...stored, added: 'later', nights: [{ x: 1, y: 1, day: 3, met: 'wolves' }] }, at(2))).toEqual({ trail: stored.trail, nights: stored.nights });
  });
  it('sends the DM the journey without the server\'s own notes', () => {
    const { setups: _setups, today, ...rest } = stored;
    expect(travelSentTo('GM', { ...stored, added: 'later' }, at(2))).toEqual({ ...rest, today: { hours: 1, miles: 3, began: today!.began } });
  });
  it('forgets route, stop and taking back once the party was put elsewhere', () => {
    expect(travelSentTo('GM', stored, at(9))).toEqual({ trail: stored.trail, nights: stored.nights, stop: null, canTakeBack: false, lastSceneId: 's', today: { hours: 1, miles: 3, began: { day: 4, minute: 480 } } });
  });
  it('is null on a map without a journey', () => {
    for (const none of [null, undefined, [], 'x', {}]) expect(travelSentTo('GM', none, [])).toBeNull();
  });
});

describe('marchEnd', () => {
  it('tells the hours the DM chose, the day\'s eight and a forced march apart', () => {
    // A third of an hour is never whole: the sum is a hair off eight.
    expect([4, 2.333333 + (8 - 2.333333), 10].map((hours) => marchEnd(hours))).toEqual(['chosen', 'day', 'forced']);
  });
  it('knows no forced march on a ship', () => {
    expect([8, 24].map((hours) => marchEnd(hours, 'ship'))).toEqual(['chosen', 'chosen']);
  });
});

describe('the route', () => {
  it('must begin at the party, have no gap and stay on the map', () => {
    expect(routeProblem(line(3), { x: 0, y: 10 }, map)).toBeNull();
    expect(routeProblem(line(3), { x: 1, y: 10 }, map)).toMatch(/where the party stands/);
    expect(routeProblem([{ x: 0, y: 10 }, { x: 2, y: 10 }], { x: 0, y: 10 }, map)).toMatch(/gap/);
    expect(routeProblem([{ x: 0, y: 10 }, { x: 0, y: 10 }], { x: 0, y: 10 }, map)).toMatch(/gap/);
    expect(routeProblem([{ x: 0, y: 0 }, { x: -1, y: 0 }], { x: 0, y: 0 }, map)).toMatch(/leaves the map/);
    expect(routeProblem([], { x: 0, y: 0 }, map)).toMatch(/where the party stands/);
  });
  it('counts difficult ground as often as it is told', () => {
    expect(hoursAt(line(12), 0.25, 3, 2)[12]).toBeCloseTo(1);
    expect(hoursAt(line(12, true), 0.25, 3, 2)[12]).toBeCloseTo(2);
  });
  it('goes as far as the hours', () => {
    const at = hoursAt(line(36), 0.25, 3, 2);
    expect([0, 0.05, 1, 8].map((h) => reached(at, h))).toEqual([0, 0, 12, 36]);
  });
});

describe('hoursOpen', () => {
  it.each([
    [8, 0, false, 8], [8, 3, false, 5], [4, 1, false, 4], [2, 7, false, 1], [10, 1, false, 9], [8, 8, false, 0], [8, 9.5, false, 0], [2, 8, true, 2],
  ])('%s named, %s walked, night %s: %s', (named, walked, night, open) => { expect(hoursOpen(named, walked, night)).toBeCloseTo(open); });
});

describe('encounterCells', () => {
  const at = hoursAt(line(36), 0.25, 1.5, 2); // six hours
  it('has one list for each four hours begun, and never the end of the way', () => {
    const [first, second, ...none] = encounterCells(at, 36, 0);
    expect(none).toEqual([]);
    expect([first![0], first!.at(-1), second![0], second!.at(-1)]).toEqual([1, 24, 25, 35]);
  });
  it('does not roll again for the four hours the day has begun already', () => {
    expect(encounterCells(at, 18, 1)).toEqual([]);
    expect(encounterCells(at, 24, 1).map((c) => c[0])).toEqual([19]);
  });
  it('comes on the way through a cell that takes longer than four hours', () => {
    expect(encounterCells([0, 9], 1, 0)).toEqual([[1], [1], [1]]);
  });
});

it('walks on past a row that says nothing comes', () => {
  for (const text of ['Nothing', 'No encounter', 'none', 'Quiet night', '', ' - ']) expect(walksOn(text, undefined)).toBe(true);
  for (const text of ['Nomads', 'A merchant', 'Noble in a coach', '2 wolves']) expect(walksOn(text, undefined)).toBe(false);
  expect(walksOn('Nothing but wolves', [{ name: 'Wolf' }])).toBe(false);
});

describe('the day', () => {
  it('begins at eight the next morning, or once the rest is over', () => {
    expect(morningAfter({ day: 5, minute: 18 * 60 }, 480)).toEqual({ date: { day: 6, minute: 480 }, minutes: 14 * 60 });
    expect(morningAfter({ day: 5, minute: 60 }, 480)).toEqual({ date: { day: 5, minute: 540 }, minutes: 480 });
    expect(morningAfter({ day: 5, minute: 23 * 60 }, 7 * 1440).date).toEqual({ day: 12, minute: 23 * 60 });
  });
  it('is the calendar\'s: another day or a rest starts it anew', () => {
    const today = { hours: 3, miles: 9, began: { day: 5, minute: 480 }, fed: ['a'] };
    expect(todayOn(today, { day: 5, minute: 900 }, false)).toEqual(today);
    expect(todayOn(today, { day: 6, minute: 10 }, false)).toEqual({ hours: 0, miles: 0, began: { day: 6, minute: 10 }, fed: [] });
    expect(todayOn(today, { day: 5, minute: 900 }, true)).toMatchObject({ hours: 0, fed: [] });
    expect(todayOn({ hours: 3, miles: 9 }, null, false)).toMatchObject({ hours: 3 });
  });
});

describe('openedCells', () => {
  const place = (extra: object = {}) => ({ type: 'object', visible: false, position: { x: 20, y: 24 }, ...extra });
  const far = (cell: number, from: { x: number; y: number }) => { const c = cellCentre(from, map); return Math.hypot((cell % 40 + 0.5) * 50 - c.x, (Math.floor(cell / 40) + 0.5) * 50 - c.y) / 50; };

  it('opens a mile and a half round each cell', () => {
    const open = [...openedCells([{ x: 20, y: 20 }], [], map)];
    expect(Math.max(...open.map((c) => far(c, { x: 20, y: 20 })))).toBeCloseTo(6.5, 0);
    expect(open.length).toBeGreaterThan(120);
  });
  it.each([1, 2, 3])('leaves %s cells round a hidden place covered, from wherever they pass', (ground) => {
    const trail = Array.from({ length: 12 }, (_, i) => ({ x: 14 + i, y: 20 }));
    const open = [...openedCells(trail, hiddenPlaces([place({ hiddenGround: ground })]), map)];
    expect(Math.min(...open.map((c) => far(c, { x: 20, y: 24 })))).toBeGreaterThan(ground);
    expect(open.length).toBeGreaterThan(0);
  });
  it.each([['square', 2], ['square', 4], ['hexFlat', 2], ['hexFlat', 4]])('draws the strip in and out gently past a hidden place, on a %s map %s cells away', (gridType, away) => {
    const wide = { ...map, width: 80, gridType }, y = 20;
    const trail = Array.from({ length: 76 }, (_, i) => ({ x: 2 + i, y }));
    const open = openedCells(trail, [{ x: 40, y: y + away, ground: 1 }], wide);
    // How many squares are open in each column, away from the trail's ends: at most one fewer or more on either side from one to the next.
    const widths = Array.from({ length: 60 }, (_, i) => [...open].filter((c) => c % 80 === 10 + i).length);
    widths.slice(1).forEach((n, i) => expect(Math.abs(n - widths[i]!)).toBeLessThanOrEqual(2));
    const narrow = Math.min(...widths), full = Math.max(...widths);
    expect(narrow).toBeLessThan(full - 4);
    const [first, last] = [widths.indexOf(narrow), widths.lastIndexOf(narrow)];
    expect(widths.slice(first - 6, first).every((n) => n < full)).toBe(true);
    expect(widths.slice(last + 1, last + 7).every((n) => n < full)).toBe(true);
  });
  it('opens only what belongs to the cells asked for', () => {
    const trail = Array.from({ length: 20 }, (_, i) => ({ x: 8 + i, y: 20 }));
    const all = openedCells(trail, [], map), [before, after] = [openedCells(trail, [], map, 0, 10), openedCells(trail, [], map, 10)];
    expect(new Set([...before, ...after])).toEqual(all);
    expect(Math.min(...[...after].map((c) => c % 40))).toBeGreaterThan(Math.min(...[...before].map((c) => c % 40)) + 5);
  });
  it('opens on a hex map only squares whose hexes are all in reach', () => {
    const hex = { ...map, gridType: 'hexPointy' }, at = { x: 20, y: 20 }, c = cellCentre(at, hex);
    const open = [...openedCells([at], [], hex)], hexes = fogHexes(hex);
    expect(open.length).toBeGreaterThan(90);
    for (const h of open.flatMap((i) => hexes[i]!)) expect(Math.hypot(h.x - c.x, h.y - c.y)).toBeLessThanOrEqual(6.5 * 50);
  });
  it('knows no hidden place in a shown one, a creature or the party', () => {
    expect(hiddenPlaces([place({ visible: true }), place({ type: 'npc' }), place({ party: true })])).toEqual([]);
  });
});
