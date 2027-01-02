// Added for Mistwarden on 2026-12-14.
/**
 * The optional rules (rules/optionalRules.ts, rules/targetContext.ts attackSituation): the switches and their
 * defaults, range on a weapon attack, cover from walls and creatures, and flanking, on squares and on hexes.
 */
import { describe, expect, it } from 'vitest';
import { cellCentre, hexNeighbours, type GridFrame } from '../tokenCentre';
import {
  COVER_BONUS, coverFrom, coverLabel, OPTIONAL_RULE_DEFAULTS, oppositeAcross, optionalRulesOf,
  type GridMap, type GridToken, type MapWall, type OptionalRules,
} from '../rules/optionalRules';
import { attackSituation, coverOnAttack, targetReasons, type ContextMap, type ContextToken } from '../rules/targetContext';
import { attackIgnores, attackReach, spellIgnores, type SourcedModifier } from '../rules/effects';
import { applyRollMode } from '../rollModes';

// A 20 by 20 square map, 50 px squares: square (X, Y) counted from the bottom left.
const FRAME: GridFrame & GridMap = { width: 20, height: 20, gridSize: 50, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0 };
/** A wall between two grid points given in squares (y upward), stored in pixels (y down) as the map keeps it. */
const wall = (x1: number, y1: number, x2: number, y2: number, type = 'wall'): MapWall => ({ x1: x1 * 50, y1: (20 - y1) * 50, x2: x2 * 50, y2: (20 - y2) * 50, type });
const at = (id: string, x: number, y: number, size = 1): GridToken => ({ id, position: { x, y }, size: { width: size, height: size } });

const tok = (id: string, x: number, y: number, extra: Partial<ContextToken> = {}): ContextToken => ({
  id, position: { x, y }, size: { width: 1, height: 1 }, conditions: [], visible: true, layer: 'token' as ContextToken['layer'], type: 'npc' as ContextToken['type'], ...extra,
});
const friend = (id: string, x: number, y: number, extra: Partial<ContextToken> = {}) => tok(id, x, y, { disposition: 'friendly' as ContextToken['disposition'], ...extra });
const foe = (id: string, x: number, y: number, extra: Partial<ContextToken> = {}) => tok(id, x, y, { disposition: 'hostile' as ContextToken['disposition'], ...extra });
const board = (tokens: ContextToken[], walls: MapWall[] = []): ContextMap => ({ feetPerSquare: 5, diagonalRule: 'flat', width: 20, height: 20, gridSize: 50, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0, tokens, wallSegments: walls });
const rules = (more: Partial<OptionalRules> = {}): OptionalRules => ({ ...OPTIONAL_RULE_DEFAULTS, ...more });

const LONGBOW = attackReach({ range: 150, properties: ['ammunition', 'heavy', 'two-handed', 'range 150/600'] });
const DAGGER = attackReach({ range: 5, properties: ['finesse', 'light', 'thrown (20/60)'] });
const SWORD = attackReach({ range: 5, properties: ['versatile'] });

describe('the switches', () => {
  it('have cover, feats and multiclassing on and flanking off when nothing is stored', () => {
    expect(optionalRulesOf(undefined)).toEqual({ cover: false, flanking: false, feats: true, multiclassing: true, optionalFeatures: false });
    expect(optionalRulesOf({})).toEqual(OPTIONAL_RULE_DEFAULTS);
  });

  it('read what is stored and ignore what is not a boolean', () => {
    expect(optionalRulesOf({ cover: false, flanking: true, feats: 'no', other: true })).toEqual({ cover: false, flanking: true, feats: true, multiclassing: true, optionalFeatures: false });
    expect(optionalRulesOf([true])).toEqual(OPTIONAL_RULE_DEFAULTS);
  });
});

describe('an attack row\'s reach and range', () => {
  it('reads a ranged weapon\'s normal and long range, and a thrown melee weapon\'s reach with its throw', () => {
    expect(LONGBOW).toEqual({ range: { normal: 150, long: 600 } });
    expect(DAGGER).toEqual({ reach: 5, range: { normal: 20, long: 60 } });
    expect(SWORD).toEqual({ reach: 5 });
  });

  it('reads what an attackIgnore sets aside, on the attacks it fits', () => {
    const mods: SourcedModifier[] = [
      { source: { kind: 'feature', name: 'Test Shot' }, effectName: 'Test Shot', modifier: { kind: 'attackIgnore', on: 'ranged', ignore: 'longRange' } },
      { source: { kind: 'feature', name: 'Test Shot' }, effectName: 'Test Shot', modifier: { kind: 'attackIgnore', on: 'ranged', ignore: 'cover' } },
    ] as SourcedModifier[];
    expect(attackIgnores({ range: 150, properties: ['range 150/600'] }, mods)).toEqual([{ ignore: 'longRange', from: 'Test Shot' }, { ignore: 'cover', from: 'Test Shot' }]);
    expect(attackIgnores({ range: 5, properties: [] }, mods)).toEqual([]);
  });
});

describe('range', () => {
  const archer = friend('archer', 0, 0);
  const shoot = (target: ContextToken, more: ContextToken[] = [], attack = LONGBOW, r = rules({ cover: false })) =>
    attackSituation(archer, target, board([archer, target, ...more]), attack, r);

  it('gives nothing within normal range', () => {
    const s = shoot(foe('orc', 30, 0));
    expect(s.ranged).toBe(true);
    expect(s.reasons).toEqual([]);
    expect(s.outOfRange).toBeNull();
  });

  it('gives disadvantage at long range, and rules the attack out beyond it', () => {
    expect(shoot(foe('orc', 40, 0)).reasons).toEqual([{ label: 'Long range', effect: 'dis' }]);
    const far = shoot(foe('orc', 121, 0));
    expect(far.outOfRange).toBe('Out of range: 605 ft, long range 600 ft');
  });

  it('gives no long-range disadvantage where a feature sets it aside', () => {
    const s = shoot(foe('orc', 40, 0), [], { ...LONGBOW, ignore: ['longRange'] });
    expect(s.reasons).toEqual([]);
    expect(s.ignored).toEqual(['No long-range disadvantage']);
  });

  it('gives disadvantage with a hostile creature that can act within 5 ft of the attacker', () => {
    expect(shoot(foe('orc', 10, 0), [foe('goblin', 1, 1)]).reasons).toEqual([{ label: 'Hostile within 5 ft', effect: 'dis' }]);
    expect(shoot(foe('orc', 10, 0), [foe('goblin', 1, 1, { conditions: ['Stunned'] })]).reasons).toEqual([]);
    expect(shoot(foe('orc', 10, 0), [friend('ally', 1, 1)]).reasons).toEqual([]);
    expect(shoot(foe('orc', 10, 0), [foe('goblin', 2, 0)]).reasons).toEqual([]);
  });

  it('gives none for the hostile creature where a feature sets that aside', () => {
    const s = shoot(foe('orc', 10, 0), [foe('goblin', 1, 1)], { ...LONGBOW, ignore: ['hostileNear'] });
    expect(s.reasons).toEqual([]);
    expect(s.ignored).toEqual(['No disadvantage from the hostile within 5 ft']);
  });

  it('reads what is set aside on a spell attack from its own modifiers alone', () => {
    const mods: SourcedModifier[] = [
      { source: { kind: 'feature', name: 'Test Shot' }, effectName: 'Test Shot', modifier: { kind: 'attackIgnore', on: 'spell', ignore: 'cover' } },
      { source: { kind: 'feature', name: 'Test Shot' }, effectName: 'Test Shot', modifier: { kind: 'attackIgnore', on: 'ranged', ignore: 'longRange' } },
    ];
    expect(spellIgnores(mods)).toEqual(['cover']);
    expect(attackIgnores({ range: 150, properties: ['range 150/600'] }, mods)).toEqual([{ ignore: 'longRange', from: 'Test Shot' }]);
  });

  it('throws a thrown weapon at a target beyond its reach, and strikes in melee within it', () => {
    expect(shoot(foe('orc', 1, 0), [], DAGGER).ranged).toBe(false);
    const thrown = shoot(foe('orc', 3, 0), [], DAGGER);
    expect(thrown.ranged).toBe(true);
    expect(thrown.reasons).toEqual([]);
    expect(shoot(foe('orc', 6, 0), [], DAGGER).reasons).toEqual([{ label: 'Long range', effect: 'dis' }]);
    expect(shoot(foe('orc', 13, 0), [], DAGGER).outOfRange).toBe('Out of range: 65 ft, long range 60 ft');
  });

  it('counts its reasons with the roll, as the Conditions on rolls tile says', () => {
    const reasons = shoot(foe('orc', 40, 0)).reasons;
    const target = { conditions: [], distanceFt: 200, situation: reasons };
    expect(targetReasons(target)).toEqual([{ label: 'Long range', effect: 'dis' }]);
    const auto = applyRollMode('1d20+5', 'Longbow Attack', 'normal', 'FIFTH_EDITION', { kind: 'attack', automation: { conditionsOnRolls: 'auto' }, target });
    expect(auto.expression).toBe('2d20kl1+5');
    expect(auto.purpose).toBe('Longbow Attack (Disadvantage: Long range)');
    const byHand = applyRollMode('1d20+5', 'Longbow Attack', 'normal', 'FIFTH_EDITION', { kind: 'attack', automation: { conditionsOnRolls: 'manual' }, target });
    expect(byHand.expression).toBe('1d20+5');
    expect(byHand.reasons).toEqual([{ label: 'Long range', effect: 'dis' }]);
  });
});

describe('cover', () => {
  const archer = at('archer', 0, 0);
  const target = at('orc', 5, 0);

  it('is none across an open field', () => {
    expect(coverFrom({ token: archer }, target, FRAME, [], [])).toBe('none');
  });

  it('is total behind a wall from end to end, and none where the wall is an open door or a window', () => {
    expect(coverFrom({ token: archer }, target, FRAME, [wall(3, -5, 3, 10)], [])).toBe('total');
    expect(coverFrom({ token: archer }, target, FRAME, [wall(3, -5, 3, 10, 'door-closed')], [])).toBe('total');
    expect(coverFrom({ token: archer }, target, FRAME, [wall(3, -5, 3, 10, 'door-open')], [])).toBe('none');
    expect(coverFrom({ token: archer }, target, FRAME, [wall(3, -5, 3, 10, 'window')], [])).toBe('none');
  });

  it('is half behind a low wall that blocks two lines from the best corner', () => {
    expect(coverFrom({ token: archer }, target, FRAME, [wall(3, -5, 3, 0.7)], [])).toBe('half');
  });

  it('is three-quarters behind an arrow slit that leaves one line open', () => {
    expect(coverFrom({ token: archer }, target, FRAME, [wall(3, -5, 3, 0.45), wall(3, 0.55, 3, 10)], [])).toBe('threeQuarters');
  });

  it('is total for a target pressed against the far side of a wall on the grid line', () => {
    expect(coverFrom({ token: archer }, target, FRAME, [wall(5, -5, 5, 10)], [])).toBe('total');
  });

  it('is half with a creature between, and none with one standing aside', () => {
    expect(coverFrom({ token: archer }, at('orc', 4, 0), FRAME, [], [at('ogre', 2, 0)])).toBe('half');
    expect(coverFrom({ token: archer }, at('orc', 4, 0), FRAME, [], [at('ogre', 2, 3)])).toBe('none');
  });

  it('takes the least cover any square of a Large target gives', () => {
    // The wall hides the ogre's lower squares only: a lower square alone would be half.
    expect(coverFrom({ token: archer }, at('orc', 5, 0), FRAME, [wall(3, -5, 3, 0.8)], [])).toBe('half');
    expect(coverFrom({ token: archer }, at('ogre', 5, 0, 2), FRAME, [wall(3, -5, 3, 0.8)], [])).toBe('none');
  });

  it('traces from an area\'s point of origin', () => {
    const origin = { x: 0.5 * 50, y: (20 - 0.5) * 50 };
    expect(coverFrom({ point: origin }, target, FRAME, [], [])).toBe('none');
    expect(coverFrom({ point: origin }, target, FRAME, [wall(3, -5, 3, 10)], [])).toBe('total');
  });

  it.each(['hexPointy', 'hexFlat'])('is traced to the six corners of the target\'s hex on a hex map (%s)', (gridType) => {
    const hex = { ...FRAME, gridType };
    const from = at('archer', 1, 5);
    const to = at('orc', 7, 5);
    const c = cellCentre(to.position, hex);
    const beside = c.x - 32;
    const px = (y1: number, y2: number): MapWall => ({ x1: beside, y1, x2: beside, y2, type: 'wall' });
    expect(coverFrom({ token: from }, to, hex, [], [])).toBe('none');
    expect(coverFrom({ token: from }, to, hex, [px(0, 1000)], [])).toBe('total');
    // The lower half of the hex behind a low wall, then all but a slit at its corner nearest the archer.
    const slit = c.y + (gridType === 'hexFlat' ? 0 : 50 / Math.sqrt(3) / 2);
    expect(coverFrom({ token: from }, to, hex, [px(c.y + 5, 1000)], [])).toBe('half');
    expect(coverFrom({ token: from }, to, hex, [px(0, slit - 3), px(slit + 3, 1000)], [])).toBe('threeQuarters');
    expect(coverFrom({ point: cellCentre(from.position, hex) }, to, hex, [px(0, 1000)], [])).toBe('total');
  });

  it('is half with a creature between on a hex map, whatever its size, and none with one aside', () => {
    const hex = { ...FRAME, gridType: 'hexPointy' };
    expect(coverFrom({ token: at('archer', 1, 5) }, at('orc', 5, 5), hex, [], [at('ogre', 3, 5, 2)])).toBe('half');
    expect(coverFrom({ token: at('archer', 1, 5) }, at('orc', 5, 5), hex, [], [at('ogre', 3, 3, 2)])).toBe('none');
  });

  it('is said and counted on an attack: +2 and +5 to AC, total stops it, a feature ignores the partial ones', () => {
    expect(coverLabel('half')).toBe('Half cover +2 AC');
    expect(coverLabel('threeQuarters', 'Dex save')).toBe('Three-quarters cover +5 Dex save');
    expect(COVER_BONUS).toEqual({ none: 0, half: 2, threeQuarters: 5, total: 0 });
    expect(coverOnAttack('half', false)).toEqual({ label: 'Half cover +2 AC', acBonus: 2, blocks: false, ignored: false });
    expect(coverOnAttack('threeQuarters', true)).toEqual({ label: '', acBonus: 0, blocks: false, ignored: true });
    expect(coverOnAttack('total', true)).toEqual({ label: 'Total cover', acBonus: 0, blocks: true, ignored: false });
  });

  it('is read on an attack only while the campaign plays with it', () => {
    const a = friend('a', 0, 0);
    const t = foe('t', 5, 0);
    expect(attackSituation(a, t, board([a, t], [wall(3, -5, 3, 10)]), LONGBOW, rules({ cover: true })).cover).toBe('total');
    expect(attackSituation(a, t, board([a, t], [wall(3, -5, 3, 10)]), LONGBOW, rules({ cover: false })).cover).toBeNull();
  });
});

describe('flanking', () => {
  const flank = (attacker: ContextToken, target: ContextToken, others: ContextToken[], r = rules({ flanking: true }), attack = SWORD) =>
    attackSituation(attacker, target, board([attacker, target, ...others]), attack, r).reasons;
  const ADV = [{ label: 'Flanking', effect: 'adv' }];

  it('gives advantage with an ally directly opposite, across the side or across the corners', () => {
    expect(flank(friend('a', 4, 5), foe('t', 5, 5), [friend('b', 6, 5)])).toEqual(ADV);
    expect(flank(friend('a', 4, 6), foe('t', 5, 5), [friend('b', 6, 4)])).toEqual(ADV);
  });

  it('gives nothing with the ally beside or round the corner, or a foe of the attacker opposite', () => {
    expect(flank(friend('a', 4, 5), foe('t', 5, 5), [friend('b', 6, 6)])).toEqual([]);
    expect(flank(friend('a', 4, 5), foe('t', 5, 5), [friend('b', 5, 6)])).toEqual([]);
    expect(flank(friend('a', 4, 5), foe('t', 5, 5), [foe('c', 6, 5)])).toEqual([]);
  });

  it('on a hex map needs the ally on the hex directly opposite', () => {
    const t = foe('t', 5, 5, { size: { width: 2, height: 2 } });
    const hex = (b: ContextToken) => { const a = friend('a', 4, 5); return attackSituation(a, t, { ...board([a, t, b]), gridType: 'hexPointy' }, SWORD, rules({ flanking: true })).reasons; };
    expect(hex(friend('b', 6, 5))).toEqual(ADV);
    const beside = hexNeighbours({ x: 5, y: 5 }, { ...FRAME, gridType: 'hexPointy' }).filter((c) => c.y !== 5);
    expect(beside).toHaveLength(4);
    for (const c of beside) expect(hex(friend('b', c.x, c.y))).toEqual([]);
  });

  it('needs the ally able to act, and a melee attack', () => {
    expect(flank(friend('a', 4, 5), foe('t', 5, 5), [friend('b', 6, 5, { conditions: ['Paralyzed'] })])).toEqual([]);
    expect(flank(friend('a', 4, 5), foe('t', 5, 5), [friend('b', 6, 5, { hp: { current: 0, max: 10 } as ContextToken['hp'] })])).toEqual([]);
    expect(flank(friend('a', 4, 5), foe('t', 5, 5), [friend('b', 6, 5)], rules({ flanking: true }), LONGBOW).filter((r) => r.label === 'Flanking')).toEqual([]);
  });

  it('reads a Large target\'s whole space', () => {
    const ogre = foe('ogre', 5, 5, { size: { width: 2, height: 2 } });
    expect(flank(friend('a', 4, 5), ogre, [friend('b', 7, 6)])).toEqual(ADV);
    expect(flank(friend('a', 4, 5), ogre, [friend('b', 5, 7)])).toEqual([]);
    expect(oppositeAcross(at('a', 4, 5), at('b', 7, 5), at('ogre', 5, 5, 2))).toBe(true);
  });

  it('does nothing while the campaign plays without it', () => {
    expect(flank(friend('a', 4, 5), foe('t', 5, 5), [friend('b', 6, 5)], rules({ flanking: false }))).toEqual([]);
  });

  it('runs along an edge without passing through the space', () => {
    expect(oppositeAcross(at('a', 4, 6), at('b', 6, 6), at('t', 5, 5))).toBe(false);
  });
});
