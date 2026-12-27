// Added for Mistwarden on 2026-12-27.
/** Other creatures' spaces on a move (SRD 5.1, Moving Around Other Creatures; utils/moveSpaces.ts). */
import { creatureSpaces, standsInTheWay, type SpaceToken } from '../moveSpaces';
import type { CreatureSize } from '../rules/targetContext';

const tok = (id: string, x: number, more: Partial<SpaceToken> = {}): SpaceToken => ({ id, type: 'npc', layer: 'token', position: { x, y: 0 }, size: { width: 1, height: 1 }, ...more } as SpaceToken);
const mover = tok('mover', 0);
const spaces = (t: SpaceToken, sizes: [CreatureSize | null, CreatureSize | null], more: Partial<{ foe: boolean; nimble: boolean; enters: boolean; mover: SpaceToken }> = {}) => {
  const got = creatureSpaces(more.mover ?? mover, [t], { isFoe: () => more.foe !== false, sizeOf: (of) => (of.id === t.id ? sizes[1] : sizes[0]), nimble: more.nimble === true, enters: more.enters === true, feetPerSquare: 5 });
  return got.blocked.size > 0 ? 'blocked' : got.slow.size > 0 ? 'slow' : 'open';
};

describe('creatureSpaces', () => {
  const foe = tok('foe', 3);
  it("blocks a foe's space but for a creature two sizes larger or smaller", () => {
    expect(spaces(foe, ['Medium', 'Medium'])).toBe('blocked');
    expect(spaces(foe, ['Medium', 'Large'])).toBe('blocked');
    expect(spaces(foe, ['Medium', 'Huge'])).toBe('slow');
    expect(spaces(foe, ['Medium', 'Tiny'])).toBe('slow');
    expect(spaces(foe, ['Medium', null])).toBe('blocked');
    expect(spaces(foe, ['Medium', 'Medium'], { foe: false })).toBe('slow');
  });

  it('lets a nimble one through what is larger, and no other', () => {
    expect(spaces(foe, ['Small', 'Medium'], { nimble: true })).toBe('slow');
    expect(spaces(foe, ['Small', 'Small'], { nimble: true })).toBe('blocked');
  });

  it('never blocks a creature that enters spaces, a space that is shared, one it stands in already or its own Tiny one', () => {
    expect(spaces(foe, ['Medium', 'Medium'], { enters: true })).toBe('slow');
    expect(spaces(tok('swarm', 3, { statBlock: { traits: [{ name: 'Swarm', desc: "The swarm can occupy another creature's space and vice versa." }] } }), ['Medium', 'Medium'])).toBe('slow');
    expect(spaces(tok('foe', 0), ['Medium', 'Medium'])).toBe('slow');
    expect(spaces(tok('foe', 3, { controlledBy: 'u', size: { width: 0.5, height: 0.5 } } as Partial<SpaceToken>), ['Medium', 'Medium'], { mover: tok('mover', 0, { controlledBy: 'u' }) })).toBe('slow');
  });

  it('takes one it only touches a square with for one it does not stand in', () => {
    expect(spaces(tok('foe', 1.3), ['Medium', 'Medium'], { mover: tok('mover', 0.3) })).toBe('blocked');
    expect(spaces(tok('foe', 1.2), ['Medium', 'Medium'], { mover: tok('mover', 0.3) })).toBe('slow');
  });

  it('has nothing to do with a mount, an object, a dead one, another plane or another height', () => {
    const others = [tok('mount', 1), tok('rider', 1, { mountedOn: 'mover' }), tok('crate', 1, { type: 'object' }), tok('dead', 1), tok('ghost', 1, { layer: 'spirit' }), tok('flyer', 1, { elevation: 5 }), tok('foe', 1)];
    expect(standsInTheWay(tok('mover', 0, { mountedOn: 'mount' }), others, (t) => t.id === 'dead', 5).map((t) => t.id)).toEqual(['foe']);
    expect(standsInTheWay(mover, others, (t) => t.id === 'dead', 5).map((t) => t.id)).toEqual(['mount', 'foe']);
  });
});
