// Added for Mistwarden on 2026-12-14.
/**
 * Magical darkness (the Darkness spell, an area with effect `magicalDarkness`):
 * darkvision cannot see through it and nonmagical light cannot illuminate it
 * (utils/visibilityRule.ts). What a player is sent follows
 * (spirit-layer.ts playerSightOnLitMap), with the area read by
 * services/areaZones.ts withMagicalDarkness.
 */
import { NO_COVER, filterTokensByLighting, tokensSentTo } from '../spirit-layer';
import { areaLights, darknessOutlines, type AreaFrame } from '../areaGeometry';
import { withMagicalDarkness } from '../../services/areaZones';
import { prisma } from '../../config/database';

jest.mock('../../config/database', () => ({ prisma: { mapArea: { findMany: jest.fn() }, map: { findUnique: jest.fn() } } }));

const FRAME: AreaFrame = {
  width: 20, height: 20, gridSize: 100, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0, feetPerSquare: 5, coneRule: 'width-equals-distance',
};
// A 20 ft sphere (radius 20 ft = 4 squares) around the centre of square (10, 10): (1050, 1050) px.
const sphere = (over: Record<string, unknown> = {}) => ({
  shape: 'sphere', anchorX: 1050, anchorY: 1050, angle: 0, sizeFt: 20, widthFt: null, exact: true, effect: 'magicalDarkness', audience: 'ALL', ...over,
});
const DARK = darknessOutlines([sphere()], FRAME);

type T = {
  id: string; name: string; imageUrl: string; position: { x: number; y: number }; size: { width: number; height: number }; layer: 'token'; visible: boolean;
  controlledBy: string | null; rotation: number; conditions: string[]; metadata: Record<string, unknown>; sightRadius?: number;
  light?: { enabled: boolean; brightRadius: number; dimRadius: number; color: string };
};
const token = (id: string, x: number, y: number, more: Partial<T> = {}): T => ({
  id, name: id, imageUrl: '', position: { x, y }, size: { width: 1, height: 1 }, layer: 'token', visible: true,
  controlledBy: null, rotation: 0, conditions: [], metadata: {}, ...more,
});
// Token coordinates are squares from the bottom-left; the map is 20 squares high.
const seen = (tokens: T[], over: { dark?: boolean; gi?: boolean; lights?: unknown[] } = {}) =>
  filterTokensByLighting(
    tokens as never, 'p1', [], over.dark === false ? FRAME : { ...FRAME, magicalDarkness: DARK }, true, over.lights ?? [], over.gi ?? false
  ).map((t) => t.id);

// The darkness covers squares 6..14 across. Row y=9 is the row of the centre square (grid y 9 = 10th row from the bottom).
describe('darknessOutlines', () => {
  it('names only magical darkness every reader is sent', () => {
    expect(darknessOutlines([sphere({ effect: 'heavilyObscured' }), sphere({ audience: 'GM' }), sphere({ effect: 'none' })], FRAME)).toEqual([]);
    expect(darknessOutlines([sphere()], FRAME)).toHaveLength(1);
  });
});

describe('a viewer with darkvision', () => {
  const mine = (x: number, more: Partial<T> = {}) => token('mine', x, 9, { controlledBy: 'p1', sightRadius: 14, ...more });

  it('sees a creature in the dark within its radius, with no darkness', () => {
    expect(seen([mine(2), token('goblin', 8, 9)], { dark: false })).toContain('goblin');
  });

  it('cannot see a creature standing inside magical darkness', () => {
    expect(seen([mine(2), token('goblin', 8, 9)])).not.toContain('goblin');
  });

  it('cannot see through it to a creature beyond, though it is in range', () => {
    expect(seen([mine(2), token('goblin', 15, 9)])).not.toContain('goblin');
    expect(seen([mine(2), token('goblin', 15, 9)], { dark: false })).toContain('goblin');
  });

  it('sees a creature before it, short of the darkness', () => {
    expect(seen([mine(2), token('goblin', 4, 9)])).toContain('goblin');
  });

  it('sees past it where the line misses it', () => {
    expect(seen([mine(2, { sightRadius: 20 }), token('goblin', 15, 1)])).toContain('goblin');
  });

  it('standing inside it, sees nothing by darkvision, only itself', () => {
    expect(seen([mine(9), token('goblin', 10, 9)])).not.toContain('goblin');
    expect(seen([mine(9), token('goblin', 17, 9)])).not.toContain('goblin');
  });
});

describe('light', () => {
  const lamp = { id: 'l', x: 250, y: 950, brightRadius: 20, dimRadius: 40, color: '#fff', enabled: true };
  const mine = token('mine', 2, 9, { controlledBy: 'p1' });
  // A map light at (250, 950) lights a long way; coordinates in px (top-left origin).

  it('lights a creature in the dark', () => {
    expect(seen([mine, token('goblin', 4, 9)], { dark: false, lights: [lamp] })).toContain('goblin');
  });

  it('does not light a creature inside magical darkness', () => {
    const farLamp = { ...lamp, brightRadius: 20, dimRadius: 40, x: 750, y: 1050 };
    expect(seen([mine, token('goblin', 8, 9)], { dark: false, lights: [farLamp] })).toContain('goblin');
    expect(seen([mine, token('goblin', 8, 9)], { lights: [farLamp] })).not.toContain('goblin');
  });

  it('a light inside it is smothered, and shows nothing around it either', () => {
    const inside = { ...lamp, x: 1050, y: 1050, brightRadius: 30, dimRadius: 60 };
    expect(seen([mine, token('goblin', 3, 9)], { dark: false, lights: [inside] })).toContain('goblin');
    expect(seen([mine, token('goblin', 3, 9)], { lights: [inside] })).not.toContain('goblin');
  });

  it('Global Illumination does not light it, and still lights the rest', () => {
    expect(seen([mine, token('goblin', 8, 9)], { gi: true })).not.toContain('goblin');
    expect(seen([mine, token('goblin', 4, 9)], { gi: true })).toContain('goblin');
    expect(seen([mine, token('goblin', 15, 9)], { gi: true })).toContain('goblin');
  });

  it('a torch carried into it does not give its bearer away', () => {
    const torchBearer = token('bearer', 8, 9, { light: { enabled: true, brightRadius: 4, dimRadius: 8, color: '#fff' } });
    expect(seen([mine, torchBearer], { dark: false })).toContain('bearer');
    expect(seen([mine, torchBearer])).not.toContain('bearer');
  });

  it('a viewer\'s own token is always sent', () => {
    expect(seen([token('mine', 9, 9, { controlledBy: 'p1' })])).toContain('mine');
  });
});

describe('what a member is sent of the map (tokensSentTo, which the map, the initiative order and seenBy ask)', () => {
  const tokens = [token('mine', 2, 9, { controlledBy: 'p1', sightRadius: 14 }), token('goblin', 8, 9)];
  const map = (magicalDarkness?: typeof DARK) => ({
    ...FRAME, tokens, lightingEnabled: true, wallSegments: [], lights: [], globalIllumination: false, magicalDarkness,
  }) as unknown as Parameters<typeof tokensSentTo>[1];
  const ids = (m: Parameters<typeof tokensSentTo>[1], role = 'PLAYER') => tokensSentTo(NO_COVER, m, role, false, 'p1').map((t) => t.id);

  it('a player is not sent a creature in the darkness the map carries', () => {
    expect(ids(map())).toContain('goblin');
    expect(ids(map(DARK))).not.toContain('goblin');
  });

  it('the GM is sent everything', () => {
    expect(ids(map(DARK), 'GM')).toContain('goblin');
  });
});

describe('withMagicalDarkness', () => {
  const find = prisma.mapArea.findMany as jest.Mock;
  const map = { id: 'm', ...FRAME };

  it('hands back the map as it was where it has none', async () => {
    find.mockResolvedValueOnce([]);
    expect(await withMagicalDarkness(map)).toBe(map);
  });

  it('adds the outlines of the areas it finds, asking only for what every reader is sent', async () => {
    find.mockResolvedValueOnce([sphere()]);
    const out = await withMagicalDarkness(map);
    expect(out.magicalDarkness).toEqual(DARK);
    expect(find).toHaveBeenLastCalledWith({ where: { mapId: 'm', kind: 'area', audience: 'ALL', effect: { in: ['magicalDarkness', 'heavilyObscured', 'light', 'dimLight'] } } });
  });

  it('adds the lights a Light or Dancing Lights area sheds, at its centre, in squares', async () => {
    find.mockResolvedValueOnce([sphere({ id: 'a1', effect: 'light' }), sphere({ id: 'a2', effect: 'dimLight', sizeFt: 10 })]);
    const out = await withMagicalDarkness(map);
    expect(out.magicalDarkness).toEqual([]);
    expect(out.areaLights).toEqual([
      expect.objectContaining({ id: 'area:a1', x: 1050, y: 1050, brightRadius: 4, dimRadius: 8, enabled: true }),
      expect.objectContaining({ id: 'area:a2', brightRadius: 0, dimRadius: 2 }),
    ]);
  });
});

describe('a Light spell\'s area (effect light)', () => {
  const mine = token('mine', 2, 9, { controlledBy: 'p1' });
  const lit = (areas: ReturnType<typeof sphere>[]) => ({ ...FRAME, areaLights: areaLights(areas.map((a, i) => ({ id: `a${i}`, kind: 'area', ...a })), FRAME), magicalDarkness: darknessOutlines(areas, FRAME) });
  const sees = (tokens: T[], frame: ReturnType<typeof lit>) => filterTokensByLighting(tokens as never, 'p1', [], frame, true, [], false).map((t) => t.id);

  it('lights a creature in the dark near it, as a map light would', () => {
    expect(sees([mine, token('goblin', 10, 9)], lit([]))).not.toContain('goblin');
    expect(sees([mine, token('goblin', 10, 9)], lit([sphere({ effect: 'light' })]))).toContain('goblin');
  });

  it('is smothered inside magical darkness', () => {
    expect(sees([mine, token('goblin', 10, 9)], lit([sphere(), sphere({ effect: 'light' })]))).not.toContain('goblin');
  });

  it('a GM-only area sheds no light a player counts', () => {
    expect(sees([mine, token('goblin', 10, 9)], lit([sphere({ effect: 'light', audience: 'GM' })]))).not.toContain('goblin');
  });
});
