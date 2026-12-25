import { describe, it, expect } from 'vitest';
import { splitWall } from '../tools/useWallTool';
import type { WallSegment } from '@/types/walls';

describe('a wall split in two', () => {
  it('keeps what a door holds on both halves, each with an id of its own', () => {
    const door: WallSegment = {
      id: 'd', x1: 0, y1: 0, x2: 100, y2: 0, type: 'door-locked', secret: true, findDc: 17, breakDc: 20, stuck: true, lockDc: 15, arcaneLock: true, lockPasses: ['c'],
    };
    const [a, b] = splitWall(door, { x: 40, y: 0 });
    expect(a).toEqual({ ...door, id: a.id, x2: 40, y2: 0 });
    expect(b).toEqual({ ...door, id: b.id, x1: 40, y1: 0 });
    expect(new Set(['d', a.id, b.id]).size).toBe(3);
  });

  it('gives a plain wall two plain walls', () => {
    const wall: WallSegment = { id: 'w', x1: 0, y1: 0, x2: 100, y2: 0, type: 'wall' };
    expect(splitWall(wall, { x: 40, y: 0 }).map(({ id: _id, ...rest }) => rest)).toEqual([
      { x1: 0, y1: 0, x2: 40, y2: 0, type: 'wall' }, { x1: 40, y1: 0, x2: 100, y2: 0, type: 'wall' },
    ]);
  });
});
