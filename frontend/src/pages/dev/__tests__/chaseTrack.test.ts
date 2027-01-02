import { describe, expect, it } from 'vitest';
import { linePlaces, nearest, spread } from '../chaseTrack';

const D = [
  { flees: 'captain', follows: 'maren', feet: 45 }, { flees: 'bandit', follows: 'maren', feet: 20 },
  { flees: 'captain', follows: 'cedric', feet: 85 }, { flees: 'bandit', follows: 'cedric', feet: 60 },
];

describe('the chase track', () => {
  it('places everyone by the pairs, the rearmost at 0', () => {
    expect(Object.fromEntries(linePlaces(D))).toEqual({ cedric: 0, maren: 40, bandit: 60, captain: 85 });
    expect(linePlaces([]).size).toBe(0);
  });
  it('keeps rings apart without changing their order or leaving the lane', () => {
    const near = (got: number[], want: number[]) => got.forEach((x, i) => expect(x).toBeCloseTo(want[i]!));
    near(spread([1, 1, 0], 0.2), [0.8, 1, 0]);
    near(spread([0, 0, 0], 0.2), [0, 0.2, 0.4]);
    near(spread([0, 0, 0], 0.9), [0, 0.5, 1]);
  });
  it('finds the nearest of the other side', () => {
    expect(nearest(D, 'maren')?.flees).toBe('bandit');
    expect(nearest(D, 'captain')?.follows).toBe('maren');
  });
});
