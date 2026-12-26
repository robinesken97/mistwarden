// Added for Mistwarden on 2026-12-25.
/**
 * Fog (an area with effect `heavilyObscured`: Fog Cloud, Cloudkill) blocks every line of sight through it. The shared
 * scenarios (__fixtures__/vision-scenarios.json) hold the rule on both sides of the wire; here are the geometry behind it
 * (areaGeometry.ts lineCrossesArea), fog that follows a token, one creature's sight of a place, and what the map read adds.
 */
import { NO_COVER, filterTokensByLighting, filterTokensByRole, tokenSightOnLitMap, tokensSentTo, type SightFrame } from '../spirit-layer';
import { areaPath, areaSightTest, darknessOutlines, fogAreas, lineCrossesArea, pointInArea, type AreaFrame, type Pt } from '../areaGeometry';
import { attackSituation, type ContextArea, type ContextToken } from '../rules/targetContext';
import { withMagicalDarkness } from '../../services/areaZones';
import { prisma } from '../../config/database';

jest.mock('../../config/database', () => ({ prisma: { mapArea: { findMany: jest.fn() }, map: { findUnique: jest.fn() } } }));

const FRAME: AreaFrame = {
  width: 20, height: 20, gridSize: 100, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0, feetPerSquare: 5, coneRule: 'width-equals-distance',
};
// A 15 ft sphere (radius 3 squares) about the centre of square (10, 9): (1050, 1050) px.
const cloud = (over: Record<string, unknown> = {}) => ({
  shape: 'sphere', anchorX: 1050, anchorY: 1050, angle: 0, sizeFt: 15, widthFt: null, exact: true, effect: 'heavilyObscured', audience: 'ALL', kind: 'area', ...over,
});
const token = (id: string, x: number, y = 9, more: Record<string, unknown> = {}) => ({
  id, name: id, imageUrl: '', position: { x, y }, size: { width: 1, height: 1 }, layer: 'token', visible: true,
  controlledBy: null, rotation: 0, conditions: [], metadata: {}, ...more,
});
const mine = (x: number, more: Record<string, unknown> = {}) => token('mine', x, 9, { controlledBy: 'p1', ...more });

describe('lineCrossesArea', () => {
  const shapes: Array<[string, Record<string, unknown>, Partial<AreaFrame>]> = [
    ['sphere', {}, {}],
    ['cube', { shape: 'cube', sizeFt: 25 }, {}],
    ['line', { shape: 'line', sizeFt: 40, widthFt: 10, angle: 0.7, anchorX: 700, anchorY: 700 }, {}],
    ['cone', { shape: 'cone', sizeFt: 30, angle: 2.3 }, {}],
    ['quarter-circle cone', { shape: 'cone', sizeFt: 30, angle: -2.9 }, { coneRule: 'quarter-circle' }],
  ];
  it.each(shapes)('answers for a %s as testing the line point by point does', (_name, over, frame) => {
    const { outline } = areaPath(cloud(over) as never, { ...FRAME, ...frame });
    // A fixed sequence, so a failure is the same one every time.
    let seed = 7;
    const next = () => { seed = (seed * 16807) % 2147483647; return (seed % 200000) / 100; };
    let crossed = 0;
    for (let i = 0; i < 600; i++) {
      const a: Pt = { x: next(), y: next() };
      const b: Pt = { x: next(), y: next() };
      const steps = 400;
      let inside = 0;
      for (let k = 0; k <= steps; k++) if (pointInArea(outline, { x: a.x + ((b.x - a.x) * k) / steps, y: a.y + ((b.y - a.y) * k) / steps })) inside++;
      const got = lineCrossesArea(outline, a, b);
      if (inside > 0) expect({ a, b, got }).toEqual({ a, b, got: true });
      // Sampling may miss a stretch shorter than its step, never more.
      else if (got) {
        const near = Array.from({ length: 60001 }, (_, k) => k / 60000).some((t) => pointInArea(outline, { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }));
        expect({ a, b, near }).toEqual({ a, b, near: true });
      }
      if (got) crossed++;
    }
    expect(crossed).toBeGreaterThan(20);
    expect(crossed).toBeLessThan(580);
  });

  it('a line along an edge or through a corner only touches it', () => {
    const { outline } = areaPath(cloud({ shape: 'cube', sizeFt: 10 }) as never, FRAME); // 950..1150
    expect(lineCrossesArea(outline, { x: 100, y: 950 }, { x: 1900, y: 950 })).toBe(false);
    expect(lineCrossesArea(outline, { x: 850, y: 1050 }, { x: 1050, y: 850 })).toBe(false);
    expect(lineCrossesArea(outline, { x: 100, y: 951 }, { x: 1900, y: 951 })).toBe(true);
    expect(lineCrossesArea(outline, { x: 100, y: 100 }, { x: 100, y: 100 })).toBe(false);
  });
});

describe('fogAreas', () => {
  it('names only fog every reader is sent, with the token it follows', () => {
    const list = [cloud(), cloud({ audience: 'GM' }), cloud({ kind: 'trigger' }), cloud({ effect: 'magicalDarkness' }), cloud({ followTokenId: 't' })];
    expect(fogAreas(list as never, FRAME).map((f) => f.follows)).toEqual([undefined, 't']);
    expect(areaSightTest([cloud({ effect: 'none' })] as never, FRAME)).toBeUndefined();
    expect(areaSightTest([cloud({ effect: 'magicalDarkness' })] as never, FRAME)?.fogBetween).toBeUndefined();
    // Fog darkens nothing: no point in it is magical darkness.
    expect(areaSightTest([cloud()] as never, FRAME)?.({ x: 1050, y: 1050 })).toBe(false);
  });
});

describe('fog that follows a token', () => {
  const sent = (carrier: Record<string, unknown>, spirit = false) => {
    const map: SightFrame = { ...FRAME, heavilyObscured: fogAreas([cloud({ followTokenId: 'carrier' })] as never, FRAME) };
    const tokens = [mine(2, spirit ? { layer: 'spirit' } : {}), token('past', 15, 9, spirit ? { layer: 'spirit' } : {}), token('carrier', 10, 9, carrier)];
    return filterTokensByLighting(filterTokensByRole(NO_COVER, tokens, 'PLAYER', spirit, 'p1'), 'p1', [], map, true, [], true).map((t) => t.id);
  };
  it('hides its carrier and what is past it', () => {
    expect(sent({})).toEqual(['mine']);
  });
  it('hides nothing from who may not have the carrier: the DM hides it, or it is on the other plane', () => {
    expect(sent({ visible: false })).toEqual(['mine', 'past']);
    expect(sent({ layer: 'spirit' })).toEqual(['mine', 'past']);
    expect(sent({}, true)).toEqual(['mine', 'past']);
  });
});

describe('one creature looking at a place (tokenSightOnLitMap)', () => {
  const look = (viewer: Record<string, unknown>, x: number, normalInDark = 0) => {
    const eyes = mine(2, viewer);
    return tokenSightOnLitMap(eyes as never, [eyes] as never, [], { ...FRAME, heavilyObscured: fogAreas([cloud()] as never, FRAME) }, [], true, normalInDark)({ x, y: 1050 });
  };
  it('finds a place in fog or past it heavily obscured, truesight and sight in darkness or not', () => {
    expect([look({}, 650), look({}, 1050), look({}, 1550)]).toEqual(['clear', 'dark', 'dark']);
    expect(look({ truesightRadius: 20 }, 1050)).toBe('dark');
    expect(look({ sightRadius: 20 }, 1050, 20)).toBe('dark');
    expect(look({ blindsightRadius: 10 }, 1050)).toBe('clear');
  });
});

describe('an attack into and out of fog', () => {
  const area = { element: 'none', ...cloud() } as unknown as ContextArea;
  const map = (tokens: unknown[]) => ({ ...FRAME, gridType: 'square' as const, tokens: tokens as ContextToken[] });
  const reasons = (from: number, to: number, own: Record<string, unknown> = {}, theirs: Record<string, unknown> = {}, over: Partial<ContextArea> = {}) => {
    const [a, b] = [mine(from, own), token('orc', to, 9, theirs)] as unknown as ContextToken[];
    return attackSituation(a, b, map([a, b]), { range: { normal: 150, long: 600 } } as never, {} as never, { areas: [{ ...area, ...over }], weapon: null }).reasons.map((r) => r.label);
  };
  it('neither sees the other, whichever stands in it, or with it between them', () => {
    for (const [from, to] of [[2, 10], [10, 15], [2, 15]]) expect(reasons(from, to)).toEqual(['Target unseen', 'Unseen by the target']);
    expect(reasons(2, 6)).toEqual([]);
  });
  it('blindsight reaches its target, truesight does not', () => {
    expect(reasons(2, 10, { blindsightRadius: 10 })).toEqual(['Unseen by the target']);
    expect(reasons(2, 10, { truesightRadius: 20 })).toEqual(['Target unseen', 'Unseen by the target']);
  });
  it('fog the table is not sent gives no reason', () => {
    expect(reasons(2, 10, {}, {}, { audience: 'GM' })).toEqual([]);
  });
});

describe('an attacker inside magical darkness', () => {
  const area = { element: 'none', ...cloud({ effect: 'magicalDarkness' }) } as unknown as ContextArea;
  const map = (tokens: unknown[]) => ({ ...FRAME, gridType: 'square' as const, tokens: tokens as ContextToken[] });
  const reasons = (from: number, to: number, own: Record<string, unknown> = {}) => {
    const [a, b] = [mine(from, own), token('orc', to, 9)] as unknown as ContextToken[];
    return attackSituation(a, b, map([a, b]), { range: { normal: 150, long: 600 } } as never, {} as never, { areas: [area], weapon: null, attackerSheet: {} }).reasons.map((r) => r.label);
  };
  // SRD 5.1: it sees nothing from in there, so the target is unseen too and the two cancel each other.
  it('does not see a target outside it either', () => {
    expect(reasons(10, 2)).toEqual(['Target unseen', 'Unseen by the target']);
    expect(reasons(10, 2, { sightRadius: 20 })).toEqual(['Target unseen', 'Unseen by the target']);
  });
  it('sees out with what sees through it', () => {
    for (const own of [{ truesightRadius: 20 }, { blindsightRadius: 20 }, { sightRadius: 20, ignoresMagicalDarkness: true }]) expect(reasons(10, 2, own)).toEqual(['Unseen by the target']);
  });
  it('is judged the same by one creature looking', () => {
    const look = (viewer: Record<string, unknown>, normalInDark = 0) => {
      const eyes = mine(10, viewer);
      return tokenSightOnLitMap(eyes as never, [eyes] as never, [], { ...FRAME, magicalDarkness: darknessOutlines([area] as never, FRAME) }, [], true, normalInDark)({ x: 250, y: 1050 });
    };
    expect([look({}), look({ truesightRadius: 20 }), look({ ignoresMagicalDarkness: true }, 20)]).toEqual(['dark', 'clear', 'clear']);
    // Left out for the DM's creature in a public roll (services/stealth.ts): judged as without it.
    const eyes = mine(10);
    expect(tokenSightOnLitMap(eyes as never, [eyes] as never, [], { ...FRAME, magicalDarkness: darknessOutlines([area] as never, FRAME) }, [], true, 0, false)({ x: 250, y: 1050 })).toBe('clear');
  });
});

describe('the map as it is read (withMagicalDarkness, tokensSentTo)', () => {
  const find = prisma.mapArea.findMany as jest.Mock;
  const stored = { id: 'm', ...FRAME, tokens: [mine(2), token('goblin', 10)], lightingEnabled: true, wallSegments: [], lights: [], globalIllumination: true };
  it('carries the fog, and a player is not sent who stands in it; the DM is', async () => {
    find.mockResolvedValue([cloud()]);
    const map = await withMagicalDarkness(stored as never) as unknown as Parameters<typeof tokensSentTo>[1];
    expect(map.magicalDarkness).toEqual([]);
    expect(tokensSentTo(NO_COVER, map, 'PLAYER', false, 'p1').map((t) => t.id)).toEqual(['mine']);
    expect(tokensSentTo(NO_COVER, map, 'GM', true, 'gm').map((t) => t.id)).toEqual(['mine', 'goblin']);
  });
});
