// Added for Mistwarden on 2027-01-02.
import { describe, expect, it } from 'vitest';
import { freePlace, leastPlace } from '../cardPlace';

const room = { x: 8, y: 8, width: 374, height: 700 };
const size = { width: 300, height: 200 };
const box = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

describe('where the tour’s card stands', () => {
  it('takes its wish while nothing is there, pulled into the room', () => {
    expect(freePlace({ x: 20, y: 30 }, size, room, [[]])).toEqual({ x: 20, y: 30 });
    expect(freePlace({ x: 300, y: 900 }, size, room, [[]])).toEqual({ x: 82, y: 508 });
  });

  it('goes to the nearest free side, with 8 px of air', () => {
    expect(freePlace({ x: 20, y: 30 }, size, room, [[box(8, 100, 374, 100)]])).toEqual({ x: 20, y: 208 });
    expect(freePlace({ x: 20, y: 460 }, size, room, [[box(8, 500, 374, 100)]])).toEqual({ x: 20, y: 292 });
  });

  it('lets go of the other cards before it lets go of what the step is about', () => {
    const target = box(8, 400, 374, 100), card = box(8, 8, 374, 300);
    expect(freePlace({ x: 20, y: 400 }, size, room, [[target, card], [target]])).toEqual({ x: 20, y: 508 });
    expect(freePlace({ x: 20, y: 400 }, { width: 300, height: 220 }, room, [[target, card], [target]])).toEqual({ x: 20, y: 172 });
  });

  it('has no place where the target leaves none', () => {
    expect(freePlace({ x: 20, y: 30 }, size, room, [[box(8, 150, 374, 400)]])).toBeNull();
    expect(leastPlace({ x: 20, y: 8 }, size, room, [box(8, 150, 374, 400)]).at).toEqual({ x: 20, y: 508 });
  });

  it('stays where it stands while that is free, and moves once something comes there', () => {
    const stay = { x: 60, y: 400 };
    expect(freePlace({ x: 20, y: 30 }, size, room, [[]], stay)).toEqual(stay);
    expect(freePlace({ x: 20, y: 30 }, size, room, [[box(8, 500, 374, 50)]], stay)).toEqual({ x: 20, y: 30 });
  });
});
