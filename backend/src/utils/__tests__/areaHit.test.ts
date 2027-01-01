/**
 * Who is in an area (utils/areaGeometry.ts): a square is hit when the area covers any part of it, an edge or a corner
 * shared alone not counting; a creature when any square it stands on is hit, whatever its size. A line counts each
 * square's centre (AREA_HIT_BY_SHAPE). The campaign setting `centre` keeps the rule before: the centre of the whole
 * footprint, as auras always do. The readers on the server (zones, triggers, a path's feet) read it the same way.
 */
import type { MapArea } from '@prisma/client';
import {
  AREA_HIT_BY_SHAPE, areaCellSetting, areaPlace, areaDifficultCells, areaHitFor, areaHitsToken, areaMovementCosts, areaPath, cellTouched, goesRoundCorners, hitCells,
  tokensInPlacedArea, type AreaFrame, type AreaOutline, type AreaSpec,
} from '../areaGeometry';
import { cellAt, cellCentre } from '../tokenCentre';
import { feetInside, zoneTargets } from '../../services/areaZones';
import { movedInto, targetsOf } from '../../services/areaTriggers';
import type { Token } from '../../websocket/shared';

const G = 50;
const H = 20;
const touch: AreaFrame = { width: 20, height: H, gridSize: G, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0, feetPerSquare: 5, coneRule: 'width-equals-distance', areaHit: 'touch' };
const centre: AreaFrame = { ...touch, areaHit: 'centre' };
const hexTouch: AreaFrame = { ...touch, gridType: 'hexPointy' };

const spec = (over: Partial<AreaSpec>): AreaSpec => ({ shape: 'sphere', anchorX: 500, anchorY: 500, angle: 0, sizeFt: 20, widthFt: null, exact: true, ...over });
const outlineOf = (over: Partial<AreaSpec>, frame: AreaFrame = touch): AreaOutline => areaPath(spec(over), frame).outline;
/** A token whose top-left corner stands at map pixel (px, py), `size` squares across. */
const tok = (id: string, px: number, py: number, size = 1, extra: Partial<Token> = {}): Token => ({
  id, name: id, imageUrl: '', position: { x: px / G, y: H - py / G - size }, size: { width: size, height: size }, layer: 'token', visible: true,
  rotation: 0, conditions: [], metadata: {}, type: 'npc', ...extra,
});
const area = (over: Partial<MapArea>): MapArea => ({
  id: 'a', mapId: 'm', authorId: null, audience: 'ALL', shape: 'sphere', anchorX: 500, anchorY: 500, angle: 0, sizeFt: 10, widthFt: null,
  exact: true, element: 'none', animated: true, label: null, spellId: null, followTokenId: null, remainingRounds: null, effect: 'slowed',
  damage: null, damageType: null, saveAbility: null, saveDc: null, condition: null, conditionLasts: null, conditionRounds: null, conditionSave: null, blocksSight: false, blocksMovement: false, difficultTerrain: false, kind: 'area',
  triggerFiresOn: null, triggerCreatureType: null, onceOnly: true, hiddenFromPlayers: false, createdAt: new Date(0),
  triggerOn: 'enter', triggerDoorId: null, burstFt: null, storedSpellId: null, storedSpellName: null, storedSpellLevel: null, glyphSlotLevel: null,
  detectDc: null, disableDc: null, magical: null, dispelDc: null, disabled: false,
  turnOrder: null, attack: null, extraDamage: null, extraDamageType: null, damageOnSave: null, extraDamageOnSave: null, conditionAlways: null, escapeDc: null, escapeAbility: null, fallFt: null,
  movementCost: null, damageWhen: 'enter', concentrationOf: null, casterCharacterId: null, ...over,
});
const count = (outline: AreaOutline, shape: string, hit: 'touch' | 'centre', frame: AreaFrame = touch) => hitCells(outline, frame, shape, hit).length;
/** How many of a token's squares an outline touches. */
const squaresTouched = (outline: AreaOutline, t: Token) => {
  let n = 0;
  for (let dx = 0; dx < t.size!.width; dx++) for (let dy = 0; dy < t.size!.height; dy++) if (cellTouched(outline, touch, { x: t.position.x + dx, y: t.position.y + dy }, 'touch')) n++;
  return n;
};

describe('the squares an area hits', () => {
  it('a circle of 20 ft on a grid crossing: 60 touched, 52 by their centres', () => {
    const o = outlineOf({ sizeFt: 20 });
    expect(count(o, 'sphere', 'touch')).toBe(60);
    expect(count(o, 'sphere', 'centre')).toBe(52);
  });

  it('a circle of 10 ft: 16 touched, 12 by their centres', () => {
    const o = outlineOf({ sizeFt: 10 });
    expect(count(o, 'sphere', 'touch')).toBe(16);
    expect(count(o, 'sphere', 'centre')).toBe(12);
  });

  it('a straight 15 ft cone: 7 touched, 5 by their centres', () => {
    const o = outlineOf({ shape: 'cone', sizeFt: 15, anchorX: 525, anchorY: 525, exact: false });
    expect(count(o, 'cone', 'touch')).toBe(7);
    expect(count(o, 'cone', 'centre')).toBe(5);
  });

  it('a straight 5 by 40 ft line: 8 either way, and a line reads by centres', () => {
    const o = outlineOf({ shape: 'line', sizeFt: 40, widthFt: 5, anchorX: 525, anchorY: 525, exact: false });
    expect(count(o, 'line', 'touch')).toBe(8);
    expect(count(o, 'line', 'centre')).toBe(8);
    const all = hitCells(o, touch, 'cube', 'touch');
    expect(all).toHaveLength(8);
    expect(AREA_HIT_BY_SHAPE).toEqual({ sphere: 'touch', cylinder: 'touch', cube: 'touch', cone: 'touch', line: 'centre' });
  });

  it('a square that shares only an edge or a corner with the area is not hit', () => {
    const cube: AreaOutline = { kind: 'polygon', points: [{ x: 500, y: 500 }, { x: 600, y: 500 }, { x: 600, y: 600 }, { x: 500, y: 600 }] };
    expect(cellTouched(cube, touch, cellAt({ x: 525, y: 525 }, touch), 'touch')).toBe(true);
    expect(cellTouched(cube, touch, cellAt({ x: 625, y: 525 }, touch), 'touch')).toBe(false);
    expect(cellTouched(cube, touch, cellAt({ x: 525, y: 475 }, touch), 'touch')).toBe(false);
    expect(cellTouched(cube, touch, cellAt({ x: 625, y: 625 }, touch), 'touch')).toBe(false);
    expect(cellTouched(cube, touch, cellAt({ x: 475, y: 475 }, touch), 'touch')).toBe(false);
    expect(count(cube, 'cube', 'touch')).toBe(4);
    // A circle that meets a square's corner, or runs along its edge, does not hit it either.
    const circle = outlineOf({ sizeFt: 10 });
    expect(cellTouched(circle, touch, cellAt({ x: 625, y: 475 }, touch), 'touch')).toBe(false);
    expect(areaHitsToken(circle, touch, tok('beside', 600, 450), 'touch')).toBe(false);
    expect(cellTouched({ kind: 'circle', centre: { x: 525, y: 500 }, radius: 50 }, touch, cellAt({ x: 625, y: 525 }, touch), 'touch')).toBe(false);
  });

  it('on a hex map: the hexes the circle covers part of', () => {
    const c = cellCentre({ x: 4, y: 4 }, hexTouch);
    // Three quarters of a hex across: past the edge the six neighbours share, short of their centres.
    const o = outlineOf({ anchorX: c.x, anchorY: c.y, sizeFt: 3.75 }, hexTouch);
    expect(count(o, 'sphere', 'touch', hexTouch)).toBe(7);
    expect(count(o, 'sphere', 'centre', hexTouch)).toBe(1);
    const beside = { position: { x: 5, y: 4 }, size: { width: 2, height: 2 } };
    expect(areaHitsToken(o, hexTouch, beside, 'touch')).toBe(true);
    expect(areaHitsToken(o, hexTouch, beside, 'footprint')).toBe(false);
    expect(areaHitsToken(o, hexTouch, { position: { x: 7, y: 4 } }, 'touch')).toBe(false);
  });
});

describe('a line by the share of each square it covers', () => {
  /** A snapped 5 x 40 ft line from the square at 525,525, as the app places it (it leaves the square where the aim does). */
  const line = (deg: number) => outlineOf({ shape: 'line', sizeFt: 40, widthFt: 5, anchorX: 525, anchorY: 525, exact: false, angle: (deg * Math.PI) / 180 });
  const cells = (o: AreaOutline, hit: Parameters<typeof cellTouched>[3]) => {
    let n = 0;
    for (let x = 0; x < touch.width; x++) for (let y = 0; y < touch.height; y++) if (cellTouched(o, touch, { x, y }, hit)) n++;
    return n;
  };

  it.each([[0, 8, 8, 8], [12, 8, 11, 13], [27, 10, 11, 11], [35, 9, 9, 12], [45, 6, 6, 16]])(
    'at %i degrees: %i by centres, %i by a third, %i by a quarter',
    (deg, byCentre, byThird, byQuarter) => {
      const o = line(deg);
      expect(cells(o, 'centre')).toBe(byCentre);
      expect(cells(o, { share: 1 / 3 })).toBe(byThird);
      expect(cells(o, { share: 0.25 })).toBe(byQuarter);
    },
  );

  it('follows the campaign\'s lineHit, square by square for a creature', () => {
    const at45 = spec({ shape: 'line', sizeFt: 40, widthFt: 5, anchorX: 525, anchorY: 525, exact: false, angle: Math.PI / 4 });
    const o = areaPath(at45, touch).outline;
    expect(hitCells(o, touch, 'line', 'touch')).toHaveLength(6);
    expect(hitCells(o, { ...touch, lineHit: 'third' }, 'line', 'touch')).toHaveLength(6);
    expect(hitCells(o, { ...touch, lineHit: 'quarter' }, 'line', 'touch')).toHaveLength(16);
    expect(hitCells(o, { ...touch, lineHit: 'quarter' }, 'line', 'centre')).toHaveLength(6);
    expect(areaHitFor(at45, { ...touch, lineHit: 'third' })).toEqual({ share: 1 / 3 });
    expect(areaHitFor(at45, { ...centre, lineHit: 'quarter' })).toBe('footprint');
    // A square the line covers by exactly a quarter, beside its run: a creature there is in by a quarter, on the edge by a third.
    const side = hitCells(o, { ...touch, lineHit: 'quarter' }, 'line', 'touch').find((c) => !cellTouched(o, touch, c, { share: 1 / 3 }))!;
    const large = { position: { x: side.x - 1, y: side.y - 1 }, size: { width: 2, height: 2 } };
    expect(cellTouched(o, touch, { x: side.x - 1, y: side.y - 1 }, 'touch')).toBe(false);
    expect(tokensInPlacedArea([large], at45, { ...touch, lineHit: 'quarter' })).toEqual([large]);
    expect(tokensInPlacedArea([large], at45, { ...touch, lineHit: 'third' })).toEqual([]);
  });

  it('places a creature in, on the edge or out of an area by the rule in force', () => {
    const o = line(45);
    const side = hitCells(o, { ...touch, lineHit: 'quarter' }, 'line', 'touch').find((c) => !cellTouched(o, touch, c, { share: 1 / 3 }))!;
    const beside = { position: side };
    expect(areaPlace(o, touch, beside, { share: 0.25 })).toBe('in');
    expect(areaPlace(o, touch, beside, { share: 1 / 3 })).toBe('edge');
    expect(areaPlace(o, touch, beside, 'centre')).toBe('edge');
    expect(areaPlace(o, touch, { position: { x: 0, y: 0 } }, 'centre')).toBe('out');
    const circle = outlineOf({ sizeFt: 10 });
    const large = tok('large', 550, 500, 2);
    expect(areaPlace(circle, touch, large, 'touch')).toBe('in');
    expect(areaPlace(circle, touch, large, 'footprint')).toBe('edge');
  });

  it('takes a share of a hex the same way', () => {
    const c = cellCentre({ x: 4, y: 4 }, hexTouch);
    const o = outlineOf({ anchorX: c.x, anchorY: c.y, sizeFt: 3.75 }, hexTouch);
    expect(cellTouched(o, hexTouch, { x: 4, y: 4 }, { share: 1 })).toBe(true);
    expect(cellTouched(o, hexTouch, { x: 5, y: 4 }, { share: 0.05 })).toBe(true);
    expect(cellTouched(o, hexTouch, { x: 5, y: 4 }, { share: 0.5 })).toBe(false);
  });

  it('by touch, an edge on a grid line does not take the next row: from a square\'s edge, and from a corner', () => {
    expect(cells(line(0), 'touch')).toBe(8);
    // Placed freely on a grid corner, 10 ft wide: its edges lie on the grid lines a square above and below.
    const fromCorner = outlineOf({ shape: 'line', sizeFt: 40, widthFt: 10, anchorX: 500, anchorY: 500, exact: true });
    expect(cells(fromCorner, 'touch')).toBe(16);
  });
});

describe('the creatures an area hits', () => {
  const circle = outlineOf({ sizeFt: 10 });

  it('a Large creature with two of its four squares in', () => {
    const large = tok('large', 550, 500, 2);
    expect(squaresTouched(circle, large)).toBe(2);
    expect(areaHitsToken(circle, touch, large, 'touch')).toBe(true);
    expect(areaHitsToken(circle, touch, large, 'footprint')).toBe(false);
  });

  it('a Huge creature with one of its nine squares in', () => {
    const huge = tok('huge', 550, 550, 3);
    expect(squaresTouched(circle, huge)).toBe(1);
    expect(areaHitsToken(circle, touch, huge, 'touch')).toBe(true);
    expect(areaHitsToken(circle, touch, huge, 'footprint')).toBe(false);
  });

  it('a line by the centre of any square the creature stands on', () => {
    const line = spec({ shape: 'line', sizeFt: 40, widthFt: 5, anchorX: 525, anchorY: 525, exact: false });
    // Huge, its lowest row on the line: the centre of its space is off it, the centres of three squares on it.
    const huge = tok('huge', 600, 400, 3);
    expect(areaHitFor(line, touch)).toBe('centre');
    expect(tokensInPlacedArea([huge], line, touch)).toEqual([huge]);
    expect(tokensInPlacedArea([huge], line, centre)).toEqual([]);
  });

  it('the setting `centre` (or none) reads the centre of the whole footprint, as before', () => {
    const large = tok('large', 550, 500, 2);
    const sphere = spec({ sizeFt: 10 });
    expect(tokensInPlacedArea([large], sphere, touch)).toEqual([large]);
    expect(tokensInPlacedArea([large], sphere, centre)).toEqual([]);
    expect(areaHitFor(sphere, { ...touch, areaHit: undefined })).toBe('footprint');
    expect(areaHitFor(sphere, centre)).toBe('footprint');
    expect(areaHitFor(sphere, touch)).toBe('touch');
  });

  it('an aura, an area that follows a creature, keeps the centre of the footprint', () => {
    expect(areaHitFor({ shape: 'sphere', followTokenId: 't' }, touch)).toBe('footprint');
    expect(areaCellSetting({ shape: 'sphere', followTokenId: 't' }, touch)).toBe('centre');
    const holder = tok('holder', 450, 450);
    const large = tok('large', 550, 500, 2);
    const guardians = area({ id: 'g', followTokenId: 'holder', anchorX: 500, anchorY: 500 });
    const fog = area({ id: 'f' });
    expect(zoneTargets([guardians, fog], [holder, large], touch, new Set(), new Map([['holder', 'party'], ['large', 'hostile']])).map((z) => `${z.areaId}:${z.tokenId}`).sort()).toEqual(['f:holder', 'f:large']);
  });

  it('a token placed between squares stands on its own squares where it is, the fraction kept', () => {
    // Large at 11.6 / 9.5: its squares run from x 580 to 680; the 10 ft circle reaches x 600 on its row. The centre of its space is 132 px off.
    const large = { position: { x: 11.6, y: 9.5 }, size: { width: 2, height: 2 } };
    expect(areaHitsToken(circle, touch, large, 'touch')).toBe(true);
    expect(areaHitsToken(circle, touch, large, 'footprint')).toBe(false);
    // Its own square from x 605: 108 px from the circle's centre at its nearest, so out.
    expect(areaHitsToken(circle, touch, { position: { x: 12.1, y: 9.5 } }, 'touch')).toBe(false);
  });

  it('a glyph\'s burst meets each creature it touches', () => {
    const large = tok('large', 550, 500, 2);
    const glyph = { burstFt: 10, anchorX: 500, anchorY: 500, exact: true };
    expect(targetsOf(glyph, null, [large], touch)).toEqual([large]);
    expect(targetsOf(glyph, null, [large], centre)).toEqual([]);
  });
});

describe('difficult terrain from an area', () => {
  const web = (over: Partial<MapArea> = {}) => area({ difficultTerrain: true, ...over });

  it('counts the squares the area touches, or their centres under the setting `centre`', () => {
    expect(areaDifficultCells([web()], touch).size).toBe(16);
    expect(areaDifficultCells([web()], centre).size).toBe(12);
    expect(areaMovementCosts([web({ movementCost: 4 })], touch).size).toBe(16);
    expect(areaMovementCosts([web({ movementCost: 4 })], centre).size).toBe(12);
  });

  it('counts the hexes of a hex map', () => {
    const c = cellCentre({ x: 4, y: 4 }, hexTouch);
    const keys = areaDifficultCells([web({ anchorX: c.x, anchorY: c.y, sizeFt: 3.75 })], hexTouch);
    expect(keys.size).toBe(7);
    expect(keys.has('4,4')).toBe(true);
    expect(areaMovementCosts([web({ anchorX: c.x, anchorY: c.y, sizeFt: 3.75, movementCost: 4 })], hexTouch).get('4,4')).toBe(4);
  });
});

describe('entering and leaving along a path', () => {
  // The 10 ft circle's corner square (400..450, 400..450) is touched, its centre is not; the squares left of it neither.
  const circle = outlineOf({ sizeFt: 10 });
  const walker = tok('w', 300, 400);
  const A = { x: 6, y: 11 };
  const mid = { x: 7, y: 11 };
  const B = { x: 8, y: 11 };

  it('enters where a square it steps on is touched', () => {
    expect(movedInto(circle, touch, walker, A, B, false, [mid], 'touch')).toBe(true);
    expect(movedInto(circle, touch, walker, A, B, false, undefined, 'touch')).toBe(true);
    expect(movedInto(circle, touch, walker, A, B, true, undefined, 'touch')).toBe(true);
    expect(movedInto(circle, touch, walker, A, B, false, [mid], 'footprint')).toBe(false);
  });

  it('a move that leaves enters nothing; one that leaves and comes back enters', () => {
    expect(movedInto(circle, touch, walker, B, A, false, [mid], 'touch')).toBe(false);
    expect(movedInto(circle, touch, walker, B, B, false, [mid, A, mid], 'touch')).toBe(true);
  });

  it('a diagonal step enters neither square beside it, with a path or on the straight line', () => {
    const square = (x: number, y: number): AreaOutline => ({ kind: 'polygon', points: [
      { x: x * G, y: (H - y - 1) * G }, { x: (x + 1) * G, y: (H - y - 1) * G }, { x: (x + 1) * G, y: (H - y) * G }, { x: x * G, y: (H - y) * G },
    ] });
    const one = tok('one', 50, 950);
    for (const beside of [square(1, 1), square(0, 0)]) {
      expect(movedInto(beside, touch, one, { x: 1, y: 0 }, { x: 0, y: 1 }, false, [{ x: 0, y: 1 }], 'touch')).toBe(false);
      expect(movedInto(beside, touch, one, { x: 1, y: 0 }, { x: 0, y: 1 }, false, undefined, 'touch')).toBe(false);
      expect(movedInto(beside, touch, one, { x: 1, y: 0 }, { x: 0, y: 1 }, false, [{ x: 0, y: 1 }], 'centre')).toBe(false);
    }
    expect(movedInto(square(0, 1), touch, one, { x: 1, y: 0 }, { x: 0, y: 1 }, false, [{ x: 0, y: 1 }], 'touch')).toBe(true);
    expect(movedInto(square(0, 1), touch, one, { x: 1, y: 0 }, { x: 0, y: 1 }, false, undefined, 'touch')).toBe(true);
  });

  it('a token between squares walks on its own squares where it is', () => {
    // From 4.4 to 8.4 on the circle's corner row: its square reaches x 470 at 8.4, past the circle's corner square's edge.
    expect(movedInto(circle, touch, walker, { x: 4.4, y: 11 }, { x: 8.4, y: 11 }, false, undefined, 'touch')).toBe(true);
    expect(movedInto(circle, touch, walker, { x: 4.4, y: 11 }, { x: 6.4, y: 11 }, false, undefined, 'touch')).toBe(false);
  });

  it('counts the feet walked on touched squares', () => {
    expect(feetInside(walker, A, [mid, B], circle, touch, 'touch')).toBe(5);
    expect(feetInside(walker, A, [mid, B], circle, touch, 'footprint')).toBe(0);
  });
});

describe('a side under a square (Tiny; Medium on a 10-ft map)', () => {
  // An area from the grid line x = 3 (pixel 150) to the right.
  const beside: AreaOutline = { kind: 'polygon', points: [{ x: 150, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 1000 }, { x: 150, y: 1000 }] };
  const at = (x: number) => tok('t', x * G, 500, 0.5);

  it('is not hit by an area it only borders, between squares too', () => {
    expect([2, 2.5].map((x) => areaHitsToken(beside, touch, at(x), 'touch'))).toEqual([false, false]);
  });

  it('is hit once it stands in a square of the area', () => {
    expect([2.75, 3, 3.5].map((x) => areaHitsToken(beside, touch, at(x), 'touch'))).toEqual([true, true, true]);
  });
});

describe('walls that stop a spell\'s area', () => {
  // Down the grid line x = 550, from the map's top to its bottom; the areas start at (500, 500) or left of it.
  const wall = { x1: 550, y1: 0, x2: 550, y2: 1000 };
  const behind = (walls: Array<typeof wall>, frame: AreaFrame = touch): AreaFrame => ({ ...frame, cover: { walls, round: ({ label }) => goesRoundCorners(label) } });
  const spell = { spellId: 's' };
  const cellsRight = (outline: AreaOutline, frame: AreaFrame = touch) => hitCells(outline, frame, 'sphere', 'touch').filter((c) => c.x >= 11).length;

  it('leave the squares behind them out, each with total cover; one with a corner in the open stays in', () => {
    const frame = behind([wall]);
    expect(cellsRight(outlineOf({ ...spell, sizeFt: 20 }))).toBeGreaterThan(0);
    expect(cellsRight(outlineOf({ ...spell, sizeFt: 20 }, frame))).toBe(0);
    // A wall that ends beside the origin hides what lies behind it, not what is seen past its end.
    const short = outlineOf({ ...spell, sizeFt: 20 }, behind([{ ...wall, y1: 490 }]));
    expect(areaHitsToken(short, touch, tok('below', 600, 550), 'touch')).toBe(false);
    expect(areaHitsToken(short, touch, tok('above', 600, 400), 'touch')).toBe(true);
  });

  it('do not stop an area no spell made, nor one that goes round corners', () => {
    const frame = behind([wall]);
    expect(outlineOf({ sizeFt: 20 }, frame)).toEqual(outlineOf({ sizeFt: 20 }));
    for (const label of ['Fireball', ' fireball ', 'Wall of Fire']) expect(outlineOf({ ...spell, label, sizeFt: 20 }, frame).cover).toBeUndefined();
    expect(goesRoundCorners('Ember Tide', 'A 20-foot sphere that spreads around corners.')).toBe(true);
    expect(goesRoundCorners('Lightning Bolt', 'The lightning ignites flammable objects.')).toBe(false);
  });

  it('count for a cone and a line from the middle of the square they start in, with the wall on that square\'s edge', () => {
    const frame = behind([{ ...wall, x1: 550, x2: 550 }]);
    for (const shape of ['cone', 'line']) {
      const aimed = { ...spell, shape, anchorX: 525, anchorY: 525, exact: false, sizeFt: 30, widthFt: 5 };
      expect(areaHitsToken(outlineOf(aimed), touch, tok('t', 600, 500), 'touch')).toBe(true);
      expect(areaHitsToken(outlineOf(aimed, frame), frame, tok('t', 600, 500), 'touch')).toBe(false);
    }
  });

  it('count for a cube from where its caster stands, and not at all without one', () => {
    const frame = behind([wall]);
    // 15 feet on a side over x 500 to 650: its middle lies past the wall at 550, its caster before it.
    const cube = { ...spell, shape: 'cube', anchorX: 575, anchorY: 525, sizeFt: 15 };
    const [near, far] = [tok('near', 500, 500), tok('far', 600, 500)];
    const cast = outlineOf({ ...cube, from: { x: 475, y: 525 } }, frame);
    expect([near, far].map((t) => areaHitsToken(cast, touch, t, 'touch'))).toEqual([true, false]);
    const placed = outlineOf(cube, frame);
    expect([near, far].map((t) => areaHitsToken(placed, touch, t, 'touch'))).toEqual([true, true]);
  });

  it('let a Large creature in by one square in the open, by either rule, and count on a hex map', () => {
    const half = { ...wall, y1: 510 };
    for (const rule of ['touch', 'footprint'] as const) {
      const outline = outlineOf({ ...spell, sizeFt: 30 }, behind([half]));
      expect(areaHitsToken(outline, touch, tok('ogre', 600, 450, 2), rule)).toBe(true);
      expect(areaHitsToken(outline, touch, tok('orc', 600, 550), rule)).toBe(false);
    }
    const hex = behind([wall], hexTouch);
    const at = (x: number) => ({ ...tok('h', 0, 0), position: cellAt({ x, y: 500 }, hexTouch) });
    for (const rule of ['touch', 'footprint'] as const) {
      expect(areaHitsToken(outlineOf({ ...spell, sizeFt: 30 }, hex), hex, at(650), rule)).toBe(false);
      expect(areaHitsToken(outlineOf({ ...spell, sizeFt: 30 }, hex), hex, at(450), rule)).toBe(true);
    }
  });

  it('are entered past, not through: a walk behind one never enters the area', () => {
    for (const rule of ['touch', 'footprint'] as const) {
      const outline = outlineOf({ ...spell, sizeFt: 20 }, behind([wall]));
      const walk = (walls: AreaOutline) => movedInto(walls, touch, tok('t', 600, 100), { x: 12, y: 18 }, { x: 12, y: 2 }, false, undefined, rule);
      expect(walk(outlineOf({ ...spell, sizeFt: 20 }))).toBe(true);
      expect(walk(outline)).toBe(false);
    }
  });
});
