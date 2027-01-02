// Added for Mistwarden on 2026-12-18 (D2).
/**
 * The pure parts of forced movement and of areas that move or hurt along a
 * path: a push walked square by square (services/forcedMove.ts), an area
 * walked and rammed (services/areaMove.ts), dice taken per 5 feet and the
 * feet travelled inside (services/areaZones.ts), a foot that costs 4
 * (utils/movementCost.ts, utils/areaGeometry.ts), and which concentration
 * holds an area (services/areaConcentration.ts).
 */

import { moveMultiplier, pathCostFt, stepCosts, straightPath } from '../../utils/movementCost';
import { areaDifficultCells, areaMovementCosts, areaPath, placedAreaPath, pointInArea, tokensInPlacedArea, turnEndStand, type AreaFrame } from '../../utils/areaGeometry';
import { tokenCentre } from '../../utils/tokenCentre';
import { feetInside, timesDice, withinAreaReach, zoneEffect } from '../areaZones';
import { pushMessage, pushSent, segmentCrosses, walkPush } from '../forcedMove';
import { walkArea } from '../areaMove';
import { concentrationChange, holdsArea } from '../areaConcentration';
import type { Token } from '../../websocket/shared';

const FRAME: AreaFrame = { width: 20, height: 20, gridSize: 50, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0, feetPerSquare: 5, coneRule: 'width-equals-distance' };
const tok = (id: string, x: number, y: number, extra: Partial<Token> = {}): Token => ({
  id, name: id, imageUrl: '', position: { x, y }, size: { width: 1, height: 1 }, layer: 'token', visible: true,
  rotation: 0, conditions: [], metadata: {}, type: 'npc', ...extra,
});
const centre = (x: number, y: number) => tokenCentre(tok('c', x, y), FRAME);
const area = (over: Record<string, unknown> = {}) => ({ shape: 'sphere', anchorX: centre(10, 10).x, anchorY: centre(10, 10).y, angle: 0, sizeFt: 10, widthFt: null, exact: true, audience: 'ALL', ...over });

describe('a foot that costs 4 (Plant Growth, Wall of Thorns)', () => {
  it('costs 4 feet a foot in place of difficult terrain\'s 2, and climbing adds its foot', () => {
    expect(moveMultiplier(false, false, 4)).toBe(4);
    expect(moveMultiplier(true, false, 4)).toBe(4);
    expect(moveMultiplier(true, true, 4)).toBe(5);
    expect(moveMultiplier(true, false)).toBe(2);
  });

  it('is counted square by square along a path', () => {
    const costly = new Map([['2,0', 4]]);
    const path = straightPath({ x: 0, y: 0 }, { x: 3, y: 0 });
    expect(stepCosts({ x: 0, y: 0 }, path, { feetPerSquare: 5, difficult: new Set(['2,0']), costly })).toEqual([5, 20, 5]);
    expect(pathCostFt({ x: 0, y: 0 }, path, { feetPerSquare: 5, difficult: new Set(), costly })).toBe(30);
  });

  it('is read off the areas every reader is sent, and is difficult terrain as well', () => {
    const plants = area({ sizeFt: 5, movementCost: 4 });
    expect([...areaMovementCosts([plants], FRAME)].sort()).toEqual([['10,10', 4], ['10,11', 4], ['10,9', 4], ['11,10', 4], ['9,10', 4]]);
    expect(areaDifficultCells([plants], FRAME).has('10,10')).toBe(true);
    expect(areaMovementCosts([{ ...plants, audience: 'GM' }, { ...plants, kind: 'trigger' }, { ...plants, movementCost: 2 }], FRAME).size).toBe(0);
  });
});

describe('dice along a path (Spike Growth)', () => {
  it('takes the dice once for each 5 feet', () => {
    expect(timesDice('2d4', 1)).toBe('2d4');
    expect(timesDice('2d4', 5)).toBe('10d4');
    expect(timesDice('1d6+2', 3)).toBe('3d6+6');
    expect(timesDice('1d6-1', 2)).toBe('2d6-2');
    expect(timesDice('2d4', 50)).toBeNull();
    expect(timesDice('2d4', 0)).toBeNull();
  });

  it('counts the feet travelled with the centre inside, the start left out', () => {
    const outline = areaPath(area(), FRAME).outline;
    const t = tok('t', 5, 10);
    expect(feetInside(t, { x: 5, y: 10 }, straightPath({ x: 5, y: 10 }, { x: 15, y: 10 }), outline, FRAME, 'footprint')).toBe(25);
    expect(feetInside(t, { x: 10, y: 10 }, [{ x: 11, y: 10 }], outline, FRAME, 'footprint')).toBe(5);
    expect(feetInside(t, { x: 10, y: 10 }, [{ x: 13, y: 10 }], outline, FRAME, 'footprint')).toBe(0);
  });

  it('keeps no zone row for dice by their own rule', () => {
    const base = { id: 'a', label: 'Spike Growth', effect: 'damage', damage: '2d4' };
    expect(zoneEffect({ ...base, damageWhen: 'moved' }, 0)).toBeNull();
    expect(zoneEffect({ ...base, damageWhen: 'turnEnd' }, 0)).toBeNull();
    expect(zoneEffect({ ...base, damageWhen: 'enter' }, 0)).not.toBeNull();
    expect(zoneEffect({ ...base, effect: 'slowed', damageWhen: 'moved' }, 0)).not.toBeNull();
  });
});

describe('a push', () => {
  const walls: never[] = [];

  it('goes straight away from the origin, or toward it, a diagonal square for 5 feet', () => {
    expect(walkPush(tok('t', 6, 5), centre(5, 5), 10, 'away', FRAME, walls, [])).toMatchObject({ to: { x: 8, y: 5 }, movedFt: 10, stoppedBy: null });
    expect(walkPush(tok('t', 6, 6), centre(5, 5), 10, 'away', FRAME, walls, [])).toMatchObject({ to: { x: 8, y: 8 }, movedFt: 10 });
    expect(walkPush(tok('t', 9, 5), centre(5, 5), 10, 'toward', FRAME, walls, [])).toMatchObject({ to: { x: 7, y: 5 } });
    // Pulled toward a point: it stops where the next square brings it no nearer.
    expect(walkPush(tok('t', 7, 5), centre(5, 5), 30, 'toward', FRAME, walls, [])).toMatchObject({ to: { x: 5, y: 5 }, movedFt: 10, stoppedBy: 'origin' });
  });

  it('moves no further than whole squares, and refuses a push from its own centre', () => {
    expect(walkPush(tok('t', 6, 5), centre(5, 5), 9, 'away', FRAME, walls, [])).toMatchObject({ to: { x: 7, y: 5 }, movedFt: 5 });
    expect(walkPush(tok('t', 5, 5), centre(5, 5), 10, 'away', FRAME, walls, [])).toEqual({ error: 'The token stands on the point it would be pushed from: pick another' });
  });

  it('stops at a wall, a creature and the edge', () => {
    const wall = { x1: 400, y1: 0, x2: 400, y2: 1000 };
    expect(walkPush(tok('t', 6, 5), centre(5, 5), 20, 'away', FRAME, [wall], [])).toMatchObject({ to: { x: 7, y: 5 }, stoppedBy: 'wall' });
    expect(walkPush(tok('t', 6, 5), centre(5, 5), 20, 'away', FRAME, walls, [tok('o', 9, 5)])).toMatchObject({ to: { x: 8, y: 5 }, stoppedBy: 'creature' });
    expect(walkPush(tok('t', 18, 5), centre(17, 5), 20, 'away', FRAME, walls, [])).toMatchObject({ to: { x: 19, y: 5 }, stoppedBy: 'edge' });
    // A large creature in the way: any square of it.
    expect(walkPush(tok('t', 6, 5), centre(5, 5), 20, 'away', FRAME, walls, [tok('o', 8, 4, { size: { width: 2, height: 2 } })])).toMatchObject({ to: { x: 7, y: 5 } });
  });

  it('crosses a wall only where the step meets it', () => {
    expect(segmentCrosses({ x: 0, y: 0 }, { x: 10, y: 0 }, { x1: 5, y1: -5, x2: 5, y2: 5 })).toBe(true);
    expect(segmentCrosses({ x: 0, y: 0 }, { x: 4, y: 0 }, { x1: 5, y1: -5, x2: 5, y2: 5 })).toBe(false);
    expect(segmentCrosses({ x: 0, y: 0 }, { x: 10, y: 0 }, { x1: 5, y1: 1, x2: 5, y2: 5 })).toBe(false);
  });

  it('is told in the chat by its public names, with what stopped it', () => {
    const walked = { to: { x: 7, y: 5 }, path: [{ x: 7, y: 5 }], movedFt: 5, stoppedBy: 'wall' as const };
    expect(pushMessage(tok('t', 6, 5, { name: 'Goblin' }), tok('s', 5, 5, { name: 'Ilse' }), { feet: 10, direction: 'away', source: 'Thunderwave' }, walked))
      .toBe('Goblin is pushed 5 ft away from Ilse (Thunderwave), stopped by a wall.');
    expect(pushMessage(tok('t', 6, 5, { name: 'Goblin' }), tok('s', 5, 5, { name: 'Imp', visible: false }), { feet: 5, direction: 'toward' }, { ...walked, movedFt: 0, path: [], stoppedBy: 'creature' }))
      .toBe('Goblin is not pulled: another creature is in the way.');
  });

  it('says only that it stopped early where a creature the reader is not sent stopped it', () => {
    const walked = { to: { x: 8, y: 5 }, path: [{ x: 7, y: 5 }, { x: 8, y: 5 }], movedFt: 10, stoppedBy: 'creature' as const, blocker: 'hidden' };
    expect(pushSent(walked, true)).toEqual({ to: { x: 8, y: 5 }, path: walked.path, movedFt: 10, stoppedBy: 'creature' });
    const unseen = pushSent(walked, false);
    expect(unseen).toEqual({ to: { x: 8, y: 5 }, path: walked.path, movedFt: 10, stoppedBy: 'early' });
    expect(pushMessage(tok('t', 6, 5, { name: 'Goblin' }), tok('s', 5, 5, { name: 'Ilse' }), { feet: 20, direction: 'away' }, unseen))
      .toBe('Goblin is pushed 10 ft away from Ilse, stopped early.');
    expect(pushMessage(tok('t', 6, 5, { name: 'Goblin' }), tok('s', 5, 5, { name: 'Ilse' }), { feet: 20, direction: 'away' }, { ...unseen, movedFt: 0, path: [] }))
      .toBe('Goblin is not pushed: it is stopped at once.');
    // A wall is no creature: nothing to hide.
    expect(pushSent({ ...walked, stoppedBy: 'wall', blocker: null }, false).stoppedBy).toBe('wall');
  });
});

describe('an area moved by its caster (Flaming Sphere)', () => {
  const frame = { ...FRAME, diagonalRule: 'flat' as const };

  it('goes at most its feet, and stops before a creature it rams', () => {
    expect(walkArea({ x: 2, y: 2 }, { x: 12, y: 2 }, 30, frame, [], [], true)).toEqual({ to: { x: 8, y: 2 }, movedFt: 30, rammed: null, stoppedBy: null, blocker: null });
    expect(walkArea({ x: 2, y: 2 }, { x: 8, y: 2 }, 30, frame, [], [tok('gob', 5, 2)], true)).toEqual({ to: { x: 4, y: 2 }, movedFt: 10, rammed: 'gob', stoppedBy: 'creature', blocker: 'gob' });
    expect(walkArea({ x: 2, y: 2 }, { x: 8, y: 2 }, 30, frame, [{ x1: 200, y1: 0, x2: 200, y2: 1000 }], [], true)).toMatchObject({ to: { x: 3, y: 2 }, stoppedBy: 'wall' });
  });

  it('on a hex map goes hex by hex, and rams a creature of any size on its one hex', () => {
    const hex = { ...frame, gridType: 'hexPointy' };
    expect(walkArea({ x: 2, y: 2 }, { x: 2, y: 14 }, 30, hex, [], [], true)).toMatchObject({ movedFt: 30, stoppedBy: null });
    expect(walkArea({ x: 2, y: 2 }, { x: 8, y: 2 }, 30, hex, [], [tok('ogre', 4, 1, { size: { width: 2, height: 2 } })], true)).toMatchObject({ to: { x: 8, y: 2 }, rammed: null });
    expect(walkArea({ x: 2, y: 2 }, { x: 8, y: 2 }, 30, hex, [], [tok('ogre', 5, 2, { size: { width: 2, height: 2 } })], true)).toMatchObject({ to: { x: 4, y: 2 }, movedFt: 10, rammed: 'ogre' });
    expect(walkArea({ x: 2, y: 2 }, { x: 8, y: 2 }, 30, hex, [{ x1: 200, y1: 0, x2: 200, y2: 1000 }], [], true)).toMatchObject({ to: { x: 3, y: 2 }, stoppedBy: 'wall' });
  });

  it('counts the diagonal by the map\'s rule: 2 across and 6 down is 30 feet flat, 35 alternating (so it stops a square short there)', () => {
    expect(walkArea({ x: 10, y: 6 }, { x: 8, y: 12 }, 30, frame, [], [], true)).toMatchObject({ to: { x: 8, y: 12 }, movedFt: 30, stoppedBy: null });
    // Aimed past it, the walk stops at the 30 feet.
    expect(walkArea({ x: 10, y: 6 }, { x: 8, y: 14 }, 30, frame, [], [], true)).toMatchObject({ movedFt: 30 });
    const alternating = walkArea({ x: 10, y: 6 }, { x: 8, y: 12 }, 30, { ...frame, diagonalRule: 'alternating' }, [], [], true);
    expect(alternating.movedFt).toBeLessThanOrEqual(30);
    expect(alternating.to).not.toEqual({ x: 8, y: 12 });
  });

  it('burns a creature within 5 feet of its square, a diagonal neighbour included', () => {
    const sphere = { anchorX: centre(10, 10).x, anchorY: centre(10, 10).y, sizeFt: 5 };
    expect(withinAreaReach(sphere, tok('t', 11, 11), FRAME)).toBe(true);
    expect(withinAreaReach(sphere, tok('t', 9, 10), FRAME)).toBe(true);
    expect(withinAreaReach(sphere, tok('t', 12, 10), FRAME)).toBe(false);
  });

  it('on 10-foot squares burns who shares its square, and no neighbour', () => {
    const tens = { ...FRAME, feetPerSquare: 10 };
    const sphere = { anchorX: centre(10, 10).x, anchorY: centre(10, 10).y, sizeFt: 5 };
    expect(withinAreaReach(sphere, tok('t', 10, 10), tens)).toBe(true);
    expect(withinAreaReach(sphere, tok('t', 9, 9, { size: { width: 2, height: 2 } }), tens)).toBe(true);
    // A Tiny creature stands on half squares, a token placed freely anywhere.
    for (const at of [[10, 10], [10.5, 10], [10.5, 10.5]]) expect(withinAreaReach(sphere, tok('t', at[0], at[1], { size: { width: 0.5, height: 0.5 } }), tens)).toBe(true);
    for (const x of [10.1, 9.6]) expect(withinAreaReach(sphere, tok('t', x, 10), tens)).toBe(true);
    expect(withinAreaReach(sphere, tok('t', 11, 10), tens)).toBe(false);
    expect(withinAreaReach(sphere, tok('t', 9.5, 10, { size: { width: 0.5, height: 0.5 } }), tens)).toBe(false);
  });
});

describe('a Flaming Sphere stands in a square (turnEnd)', () => {
  const sphere = (over: Record<string, unknown> = {}) => ({ ...area({ sizeFt: 5, exact: false }), damageWhen: 'turnEnd', ...over });
  const hit = (a: ReturnType<typeof sphere>, t: Token) => withinAreaReach(a, t, FRAME);

  it('hits all eight neighbours and its own square, and nobody two squares off', () => {
    const a = sphere();
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) expect(hit(a, tok('t', 10 + dx, 10 + dy))).toBe(true);
    for (const [x, y] of [[12, 10], [8, 10], [10, 12], [10, 8], [12, 12], [8, 12], [12, 9]]) expect(hit(a, tok('t', x, y))).toBe(false);
  });

  it('counts a large creature by its nearest square', () => {
    expect(hit(sphere(), tok('ogre', 11, 11, { size: { width: 2, height: 2 } }))).toBe(true);
    expect(hit(sphere(), tok('ogre', 12, 10, { size: { width: 2, height: 2 } }))).toBe(false);
    expect(hit(sphere(), tok('ogre', 7, 8, { size: { width: 3, height: 2 } }))).toBe(true);
  });

  it('is the square the anchor lies in, wherever in it: a sphere left on a crossing or off its middle hits the same 3 x 3', () => {
    const middle = centre(10, 10);
    for (const [dx, dy] of [[0, 0], [-25, -25], [24, 24], [-25, 20], [24, -25]]) {
      const a = sphere({ anchorX: middle.x + dx, anchorY: middle.y + dy });
      expect(turnEndStand(a, FRAME)?.centre).toEqual(middle);
      expect(hit(a, tok('t', 11, 9))).toBe(true);
      expect(hit(a, tok('t', 12, 10))).toBe(false);
    }
  });

  it('is drawn as it hits: the sphere is its square\'s inscribed circle, the reach lies on the grid lines of its 3 x 3, exact or not', () => {
    for (const exact of [false, true]) {
      const a = sphere({ exact, anchorX: centre(10, 10).x - 25, anchorY: centre(10, 10).y - 25 });
      const placed = placedAreaPath(a, FRAME);
      expect(placed.outline).toEqual({ kind: 'circle', centre: centre(10, 10), radius: 25 });
      const m = centre(10, 10);
      expect(placed.reach).toEqual({ kind: 'polygon', points: [{ x: m.x - 75, y: m.y - 75 }, { x: m.x + 75, y: m.y - 75 }, { x: m.x + 75, y: m.y + 75 }, { x: m.x - 75, y: m.y + 75 }] });
      for (const p of (placed.reach as { points: Array<{ x: number; y: number }> }).points) { expect(p.x % 50).toBe(0); expect(p.y % 50).toBe(0); }
      // What is picked by is the reach; the token centres of the eight neighbours lie in it, those two squares off do not.
      expect(pointInArea(placed.hit, centre(11, 11))).toBe(true);
      expect(pointInArea(placed.hit, centre(12, 10))).toBe(false);
    }
  });

  it('stays 5 feet across on squares of 10 feet', () => {
    const placed = placedAreaPath(sphere(), { ...FRAME, feetPerSquare: 10 });
    expect(placed.outline).toMatchObject({ kind: 'circle', radius: 12.5 });
  });

  it('lists in its Covers the creatures it hits, a large one by its nearest square, and a plain area by token centres as before', () => {
    const near = tok('near', 11, 9);
    const ogre = tok('ogre', 11, 11, { size: { width: 2, height: 2 } });
    const far = tok('far', 12, 10);
    expect(tokensInPlacedArea([near, ogre, far], sphere(), FRAME).map((t) => t.id)).toEqual(['near', 'ogre']);
    const plain = area({ sizeFt: 5, exact: false });
    expect(tokensInPlacedArea([tok('in', 10, 10), tok('beside', 11, 10)], plain, FRAME).map((t) => t.id)).toEqual(['in', 'beside']);
  });

  it('leaves every other area as areaPath has it, and a hex map too', () => {
    const plain = area({ sizeFt: 5, exact: false });
    expect(placedAreaPath(plain, FRAME)).toMatchObject({ outline: areaPath(plain, FRAME).outline, reach: null });
    expect(turnEndStand({ ...plain, damageWhen: 'turnEnd' }, { ...FRAME, gridType: 'hexPointy' })).toBeNull();
    expect(turnEndStand({ ...plain, damageWhen: 'moved' }, FRAME)).toBeNull();
  });
});

describe('the concentration that holds an area', () => {
  it('matches the library spell where both name one, else the spell\'s name', () => {
    expect(holdsArea({ concentration: { spell: 'Wall of Fire', librarySpellId: 'wof' } }, { spellId: 'wof', label: 'Fire!' }, 'Wall of Fire')).toBe(true);
    expect(holdsArea({ concentration: { spell: 'Wall of Fire', librarySpellId: 'other' } }, { spellId: 'wof', label: null }, 'Wall of Fire')).toBe(false);
    expect(holdsArea({ concentration: { spell: 'wall of fire' } }, { spellId: null, label: 'Wall of Fire (burning side)' }, null)).toBe(true);
    expect(holdsArea({ concentration: { spell: 'Bless' } }, { spellId: null, label: 'Wall of Fire' }, null)).toBe(false);
    expect(holdsArea({}, { spellId: null, label: 'Wall of Fire' }, null)).toBe(false);
    expect(holdsArea({ concentration: null }, { spellId: null, label: null }, null)).toBe(false);
    // An area that names no spell is held by no concentration; a sheet that names none holds what the area names.
    expect(holdsArea({ concentration: { spell: 'Bless' } }, { spellId: null, label: null }, null)).toBe(false);
    expect(holdsArea({ concentration: { spell: 'Bless' } }, { spellId: null, label: '  ' }, null)).toBe(false);
    expect(holdsArea({ concentration: {} }, { spellId: null, label: 'Wall of Fire' }, null)).toBe(true);
  });
});

describe('how a sheet\'s concentration moved', () => {
  const held = (spell: string, startedAt?: string, librarySpellId?: string) => ({ concentration: { spell, ...(startedAt ? { startedAt } : {}), ...(librarySpellId ? { librarySpellId } : {}) } });
  it('another spell is switched; the same spell cast again is a recast only when newer', () => {
    expect(concentrationChange(held('Bless'), held('Haste'))).toBe('switched');
    expect(concentrationChange(held('Bless', '2026-12-18T10:00:00Z'), held('bless', '2026-12-18T10:05:00Z'))).toBe('recast');
    expect(concentrationChange(held('Bless', '2026-12-18T10:05:00Z'), held('Bless', '2026-12-18T10:00:00Z'))).toBeNull();
    expect(concentrationChange(held('Bless', '2026-12-18T10:00:00Z'), held('Bless', '2026-12-18T10:00:00Z'))).toBeNull();
    expect(concentrationChange(held('Bless'), held('Bless', '2026-12-18T10:00:00Z'))).toBe('recast');
    expect(concentrationChange(held('Bless', '2026-12-18T10:00:00Z'), held('Bless'))).toBeNull();
  });
  it('two that name no spell and no library spell are the same spell', () => {
    expect(concentrationChange(held('', '2026-12-18T10:00:00Z'), held('', '2026-12-18T10:00:00Z'))).toBeNull();
    expect(concentrationChange(held('', '2026-12-18T10:00:00Z'), held('', '2026-12-18T10:05:00Z'))).toBe('recast');
    expect(concentrationChange(held(''), held('Bless'))).toBe('switched');
  });
  it('the library spell decides where both name one', () => {
    expect(concentrationChange(held('Bless', '2026-12-18T10:00:00Z', 'a'), held('Blessing', '2026-12-18T10:05:00Z', 'a'))).toBe('recast');
    expect(concentrationChange(held('Bless', undefined, 'a'), held('Bless', undefined, 'b'))).toBe('switched');
  });
  it('no concentration before or after is no move', () => {
    expect(concentrationChange({}, held('Bless'))).toBeNull();
    expect(concentrationChange(held('Bless'), { concentration: null })).toBeNull();
  });
});
