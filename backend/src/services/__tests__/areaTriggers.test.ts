// Added for Mistwarden on 2026-12-14 (C-p10).
/** Who sets a trigger off, and what a trigger may be (services/areaTriggers.ts, validators/areas.ts). */

import { creatureTypeOf, firesFor, knownTypeOf, movedInto } from '../areaTriggers';
import { areaSentTo } from '../mapAreas';
import { areaPath, type AreaFrame } from '../../utils/areaGeometry';
import { cellCentre, tokenCentre } from '../../utils/tokenCentre';
import { NewAreaSchema } from '../../validators/areas';

const frame: AreaFrame = { width: 20, height: 20, gridSize: 50, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0, feetPerSquare: 5, coneRule: 'width-equals-distance' };
const one = { size: { width: 1, height: 1 }, position: { x: 0, y: 0 } };
const centre = (x: number, y: number) => tokenCentre({ position: { x, y }, size: { width: 1, height: 1 } }, frame);
/** A 5 ft square on cell (10, 10). */
const square = areaPath({ shape: 'cube', anchorX: centre(10, 10).x, anchorY: centre(10, 10).y, angle: 0, sizeFt: 5, widthFt: null, exact: false }, frame).outline;

describe('movedInto', () => {
  it('fires for a walk that stops on it or crosses it', () => {
    expect(movedInto(square, frame, one, { x: 8, y: 10 }, { x: 10, y: 10 }, false)).toBe(true);
    expect(movedInto(square, frame, one, { x: 8, y: 10 }, { x: 12, y: 10 }, false)).toBe(true);
    expect(movedInto(square, frame, one, { x: 8, y: 8 }, { x: 12, y: 12 }, false)).toBe(true);
  });

  it('not for a walk beside it, nor one that starts in it', () => {
    expect(movedInto(square, frame, one, { x: 8, y: 11 }, { x: 12, y: 11 }, false)).toBe(false);
    expect(movedInto(square, frame, one, { x: 10, y: 10 }, { x: 12, y: 10 }, false)).toBe(false);
  });

  it('on a hex map too', () => {
    const hex: AreaFrame = { ...frame, gridType: 'hexPointy' };
    const at = cellCentre({ x: 10, y: 10 }, hex);
    const cell = areaPath({ shape: 'sphere', anchorX: at.x, anchorY: at.y, angle: 0, sizeFt: 5, widthFt: null, exact: true }, hex).outline;
    expect(movedInto(cell, hex, one, { x: 7, y: 10 }, { x: 13, y: 10 }, false)).toBe(true);
    expect(movedInto(cell, hex, one, { x: 7, y: 14 }, { x: 13, y: 14 }, false)).toBe(false);
  });

  it('for a teleport, only where it lands', () => {
    expect(movedInto(square, frame, one, { x: 8, y: 10 }, { x: 12, y: 10 }, true)).toBe(false);
    expect(movedInto(square, frame, one, { x: 2, y: 2 }, { x: 10, y: 10 }, true)).toBe(true);
  });
  it('follows the path the move took where it names one, not the straight line', () => {
    // Beside it in a straight line, but the path steps onto it.
    expect(movedInto(square, frame, one, { x: 8, y: 11 }, { x: 12, y: 11 }, false, [{ x: 9, y: 11 }, { x: 10, y: 10 }, { x: 11, y: 11 }, { x: 12, y: 11 }])).toBe(true);
    // Across it in a straight line, but the path walks round it.
    expect(movedInto(square, frame, one, { x: 8, y: 10 }, { x: 12, y: 10 }, false, [{ x: 9, y: 11 }, { x: 10, y: 11 }, { x: 11, y: 11 }, { x: 12, y: 10 }])).toBe(false);
  });

  it('for a move that starts in it, leaves and comes back in on the way', () => {
    expect(movedInto(square, frame, one, { x: 10, y: 10 }, { x: 10, y: 10 }, false, [{ x: 11, y: 10 }, { x: 12, y: 10 }, { x: 11, y: 10 }, { x: 10, y: 10 }])).toBe(true);
    expect(movedInto(square, frame, one, { x: 10, y: 10 }, { x: 12, y: 10 }, false, [{ x: 11, y: 10 }, { x: 12, y: 10 }])).toBe(false);
  });
});

describe('who sets it off', () => {
  const undead = { type: 'npc' as const, characterId: null, statBlock: { creatureType: 'Medium undead' } };
  const bandit = { type: 'npc' as const, characterId: null, statBlock: { creatureType: 'Medium humanoid (any race)' } };
  const pc = { type: 'player' as const, characterId: 'c1', statBlock: null };

  it('reads the creature type off the stat block; a character is humanoid', () => {
    expect(creatureTypeOf(undead)).toBe('undead');
    expect(creatureTypeOf(bandit)).toBe('humanoid');
    expect(creatureTypeOf({ type: 'npc', characterId: null, statBlock: { creatureType: 'Swarm of Tiny beasts' } })).toBe('beast');
    expect(creatureTypeOf(pc)).toBe('humanoid');
    expect(creatureTypeOf({ type: 'npc', characterId: null, statBlock: null })).toBeNull();
  });

  const fey = { featuresAndTraits: [{ name: 'Test Blood', description: '', effects: [{ name: 'Test Blood', source: { kind: 'feature', name: 'Test Blood' }, modifiers: [{ kind: 'creatureType', type: 'fey' }] }] }] };

  it('a character is of the type a feature of its sheet names, an NPC sheet\'s too, and a creature without a sheet never', () => {
    expect([creatureTypeOf(pc, fey), knownTypeOf(pc, true, fey), knownTypeOf(pc, false, fey)]).toEqual(['fey', 'fey', 'fey']);
    expect([creatureTypeOf(pc, {}), knownTypeOf(pc, true, {}), knownTypeOf(pc, false, {})]).toEqual(['humanoid', 'humanoid', null]);
    expect(creatureTypeOf(undead, fey)).toBe('undead');
    expect(firesFor({ triggerFiresOn: 'kind', triggerCreatureType: 'humanoid' }, pc, fey)).toBe(false);
    expect(firesFor({ triggerFiresOn: 'kind', triggerCreatureType: 'fey' }, pc, fey)).toBe(true);
  });

  it('any creature, or one kind; never an object', () => {
    const any = { triggerFiresOn: null, triggerCreatureType: null };
    const kind = { triggerFiresOn: 'kind', triggerCreatureType: 'undead' };
    expect(firesFor(any, bandit)).toBe(true);
    expect(firesFor({ ...any, triggerFiresOn: 'any' }, pc)).toBe(true);
    expect(firesFor(kind, undead)).toBe(true);
    expect(firesFor(kind, bandit)).toBe(false);
    expect(firesFor(any, { type: 'object', characterId: null, statBlock: null })).toBe(false);
  });
});

describe('a trigger as area:add takes it', () => {
  const base = { shape: 'cube', anchorX: 100, anchorY: 100, sizeFt: 5 };
  const error = (area: object) => NewAreaSchema.safeParse(area).error?.issues[0]?.message;

  it('defaults to an area that is not hidden, and a trigger once only', () => {
    expect(NewAreaSchema.parse(base)).toMatchObject({ kind: 'area', triggerFiresOn: null, onceOnly: true, hiddenFromPlayers: false });
    expect(NewAreaSchema.parse({ ...base, kind: 'trigger', hiddenFromPlayers: true })).toMatchObject({ kind: 'trigger', onceOnly: true, hiddenFromPlayers: true });
  });

  it('refuses trigger fields on an area, one kind without its type, and a trigger that acts as a zone or wall', () => {
    expect(error({ ...base, hiddenFromPlayers: true })).toBe('Only a trigger has trigger fields');
    expect(error({ ...base, kind: 'trigger', triggerFiresOn: 'kind' })).toBe('A trigger for one kind of creature needs its creature type');
    expect(error({ ...base, kind: 'trigger', triggerFiresOn: 'kind', triggerCreatureType: 'vampire' })).toMatch(/creature type is one of/);
    expect(error({ ...base, kind: 'trigger', effect: 'slowed' })).toMatch(/A trigger neither/);
    expect(error({ ...base, kind: 'trigger', followTokenId: 't1' })).toMatch(/A trigger neither/);
  });
});

describe('areaSentTo', () => {
  it('sends a hidden trigger to the GM alone, as a DM-only area is', () => {
    expect(areaSentTo('GM', { audience: 'ALL', hiddenFromPlayers: true })).toBe(true);
    expect(areaSentTo('PLAYER', { audience: 'ALL', hiddenFromPlayers: true })).toBe(false);
    expect(areaSentTo('SPECTATOR', { audience: 'ALL', hiddenFromPlayers: true })).toBe(false);
    expect(areaSentTo('PLAYER', { audience: 'ALL', hiddenFromPlayers: false })).toBe(true);
    expect(areaSentTo('PLAYER', { audience: 'GM', hiddenFromPlayers: false })).toBe(false);
  });
});
