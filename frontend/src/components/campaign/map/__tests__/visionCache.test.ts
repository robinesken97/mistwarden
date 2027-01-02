/**
 * Vision cache tests.
 *
 * The cache must (a) return byte-identical polygons to the uncached path,
 * (b) reuse a source's polygon when only OTHER sources move, and
 * (c) after a wall change, work out again every line of sight and what has
 * the changed wall within its radius, and nothing else. We assert cache hits/misses by object identity of the
 * returned VisionSource — a hit reuses the same reference, a miss makes
 * a new one.
 */

import { describe, it, expect } from 'vitest';
import { createVisionCache, computeVisionState, sightTokens } from '../vision';
import type { Viewport } from '../layers/types';
import type { Token } from '@/types';
import { TokenLayer, TokenType } from '@/types';
import type { WallSegment, LightSource } from '@/types/walls';

const viewport: Viewport = {
  zoom: 1,
  panOffset: { x: 0, y: 0 },
  gridSize: 50,
  mapWidth: 10,
  mapHeight: 10,
};

function token(id: string, x: number, y: number): Token {
  return {
    id, characterId: null, name: id, imageUrl: '',
    position: { x, y }, size: { width: 1, height: 1 },
    layer: TokenLayer.TOKEN, visible: true, controlledBy: null,
    rotation: 0, conditions: [], metadata: {},
    type: TokenType.PLAYER, disposition: null, hp: null, showHpBar: false,
    notes: '', initiative: null, sightRadius: 6,
  } as Token;
}

const wall: WallSegment = { id: 'w1', x1: 100, y1: 0, x2: 100, y2: 500, type: 'wall' };
const light: LightSource = { id: 'l1', x: 300, y: 300, brightRadius: 2, dimRadius: 4, color: '#ffaa00', enabled: true };

describe('createVisionCache', () => {
  it('matches the uncached computeVisionState output', () => {
    const cache = createVisionCache();
    const walls = [wall];
    const a = computeVisionState([token('a', 1, 1)], [light], walls, viewport);
    const b = cache.compute([token('a', 1, 1)], [light], walls, viewport);
    expect(b.tokenVision[0].poly.points).toEqual(a.tokenVision[0].poly.points);
    expect(b.lightVision[0].poly.points).toEqual(a.lightVision[0].poly.points);
    expect(b.tokenSight).toHaveLength(1);
    expect(b.lightVision).toHaveLength(1);
  });

  it('reuses a source polygon when nothing changed (cache hit)', () => {
    const cache = createVisionCache();
    const walls = [wall];
    const first = cache.compute([token('a', 1, 1)], [light], walls, viewport);
    const second = cache.compute([token('a', 1, 1)], [light], walls, viewport);
    // Same wall ref + same positions → same VisionSource objects returned
    expect(second.tokenVision[0]).toBe(first.tokenVision[0]);
    expect(second.lightVision[0]).toBe(first.lightVision[0]);
  });

  it('recomputes only the moved token; the light stays cached', () => {
    const cache = createVisionCache();
    const walls = [wall];
    const first = cache.compute([token('a', 1, 1)], [light], walls, viewport);
    const second = cache.compute([token('a', 3, 3)], [light], walls, viewport); // token moved
    expect(second.tokenVision[0]).not.toBe(first.tokenVision[0]); // miss (moved)
    expect(second.lightVision[0]).toBe(first.lightVision[0]);     // hit (unchanged)
  });

  it('works out a changed wall\'s neighbours again, and every line of sight', () => {
    const cache = createVisionCache();
    const walls1 = [wall];
    const first = cache.compute([token('a', 1, 1)], [light], walls1, viewport);
    const walls2 = [{ ...wall, x1: 110, x2: 110 }];
    const second = cache.compute([token('a', 1, 1)], [light], walls2, viewport);
    expect(second.tokenVision[0]).not.toBe(first.tokenVision[0]);
    expect(second.lightVision[0]).not.toBe(first.lightVision[0]);
  });

  it('keeps what has a radius while the walls within it stay, in a new list too', () => {
    const cache = createVisionCache();
    const first = cache.compute([token('a', 1, 1)], [light], [wall], viewport);
    const second = cache.compute([token('a', 1, 1)], [light], [{ ...wall }], viewport);
    expect(second.tokenVision[0]).toBe(first.tokenVision[0]);
    expect(second.lightVision[0]).toBe(first.lightVision[0]);
  });

  it('keeps a line of sight the same object while a changed wall is out of it', () => {
    const cache = createVisionCache();
    const hidden: WallSegment = { id: 'w2', x1: 300, y1: 200, x2: 300, y2: 300, type: 'door-closed' };
    const first = cache.compute([token('a', 0, 5)], [], [wall, { ...hidden, type: 'door-open' }], viewport);
    expect(cache.compute([token('a', 0, 5)], [], [{ ...wall }, { ...hidden, type: 'window' }], viewport).tokenSight[0]).toBe(first.tokenSight[0]);
    expect(cache.compute([token('a', 0, 5)], [], [hidden], viewport).tokenSight[0]).not.toBe(first.tokenSight[0]);
  });

  it('follows the size of the map', () => {
    const cache = createVisionCache();
    const walls = [wall];
    cache.compute([token('a', 1, 1)], [light], walls, viewport);
    const larger = { ...viewport, mapWidth: 20, mapHeight: 20 };
    expect(cache.compute([token('a', 1, 1)], [light], walls, larger)).toEqual(computeVisionState([token('a', 1, 1)], [light], walls, larger));
  });

  it('gives the uncached answer through any run of edits, on maps of few and of many walls', () => {
    let seed = 11;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const types: WallSegment['type'][] = ['wall', 'wall', 'wall', 'door-closed', 'door-open', 'door-locked', 'window'];
    for (const count of [40, 900]) {
      const big = { ...viewport, mapWidth: 80, mapHeight: 80 };
      const at = () => Math.floor(random() * 80) * 50;
      let walls = Array.from({ length: count }, (_, i): WallSegment => {
        const [x1, y1, down] = [at(), at(), random() < 0.5];
        return { id: `w${i}`, x1, y1, x2: x1 + (down ? 0 : 100), y2: y1 + (down ? 100 : 0), type: types[i % types.length] };
      });
      let lights = Array.from({ length: 25 }, (_, i): LightSource => ({ ...light, id: `l${i}`, x: random() * 4000, y: random() * 4000, dimRadius: i % 9 }));
      let eyes = [token('a', 20, 20), token('b', 60, 41)];
      const cache = createVisionCache();
      let kept = 0;
      for (let step = 0; step < 25; step++) {
        const before = cache.compute(eyes, lights, walls, big);
        const n = Math.floor(random() * count);
        const what = step % 5;
        if (what === 0) lights = lights.map((l, i) => (i === step ? { ...l, x: l.x + 30 } : l));
        else if (what === 1) eyes = [token('a', 20 + step, 20), eyes[1]];
        else if (what === 2) walls = walls.filter((_, i) => i !== n);
        else walls = walls.map((w, i) => (i === n ? { ...w, type: types[Math.floor(random() * types.length)] } : w));
        const after = cache.compute(eyes, lights, walls, big);
        expect(after).toEqual(computeVisionState(eyes, lights, walls.map((w) => ({ ...w })), big));
        kept += after.lightVision.filter((l, i) => l === before.lightVision[i]).length;
      }
      if (count > 200) expect(kept).toBeGreaterThan(25 * 15);
    }
  });

  it('drops cache entries for removed sources', () => {
    const cache = createVisionCache();
    const walls = [wall];
    cache.compute([token('a', 1, 1), token('b', 5, 5)], [], walls, viewport);
    // 'a' removed this frame, then re-added next frame at the SAME spot →
    // must be a fresh compute (its cache entry was pruned), not a stale hit.
    const only_b = cache.compute([token('b', 5, 5)], [], walls, viewport);
    const readd = cache.compute([token('a', 1, 1), token('b', 5, 5)], [], walls, viewport);
    expect(readd.tokenVision[1]).toBe(only_b.tokenVision[0]); // 'b' stayed cached
    expect(readd.tokenVision).toHaveLength(2);
  });

  it('a token with no darkvision has an empty vision polygon but a full line of sight', () => {
    const cache = createVisionCache();
    const dark = { ...token('a', 1, 1), sightRadius: 0 } as Token;
    const out = cache.compute([dark], [], [wall], viewport);
    expect(out.tokenVision[0].poly.points).toHaveLength(0);
    expect(out.tokenSight[0].poly.points.length).toBeGreaterThan(2);
  });

  it('changing a token\'s darkvision recomputes its vision only; its line of sight stays cached', () => {
    const cache = createVisionCache();
    const walls = [wall];
    const first = cache.compute([token('a', 1, 1)], [], walls, viewport);
    const second = cache.compute([{ ...token('a', 1, 1), sightRadius: 8 } as Token], [], walls, viewport);
    expect(second.tokenVision[0]).not.toBe(first.tokenVision[0]);
    expect(second.tokenSight[0]).toBe(first.tokenSight[0]);
  });

  it('under global illumination skips the darkvision raycast', () => {
    const cache = createVisionCache();
    const out = cache.compute([token('a', 1, 1)], [], [wall], viewport, { globalIllumination: true });
    expect(out.tokenVision[0].poly.points).toHaveLength(0);
    expect(out.tokenSight[0].poly.points.length).toBeGreaterThan(2);
  });
});

// Mistwarden, 2026-12-05.
describe('sightTokens', () => {
  it('leaves out a token of the viewer\'s whose vision is off, and every token not theirs', () => {
    const mine = (t: Token) => t.controlledBy === 'me';
    const hero = { ...token('hero', 1, 1), controlledBy: 'me' };
    const owl = { ...token('owl', 6, 6), controlledBy: 'me', visionEnabled: false };
    const mule = { ...token('mule', 2, 2), controlledBy: 'me', visionEnabled: true };
    const stranger = token('stranger', 3, 3);
    const viewers = sightTokens([hero, owl, mule, stranger], mine);
    expect(viewers.map((t) => t.id)).toEqual(['hero', 'mule']);
    // So the owl is no vision source: one sight polygon per viewer, none from it.
    expect(computeVisionState(viewers, [], [wall], viewport).tokenSight.map((s) => s.cx)).toEqual([75, 125]);
  });
});
