// Added for Mistwarden on 2027-01-01.
/** The ring of the tour's map steps runs beside the cards on the map, not through them (mapCover.ts clearOf). */
import { describe, expect, it } from 'vitest';
import { clearOf } from '../mapCover';

const open = { x: 100, y: 60, width: 800, height: 600 };
const card = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom });

describe('the free part of the map', () => {
  it('ends beside a rail at its edge, and beside a card that stands against that', () => {
    expect(clearOf(open, [card(848, 100, 892, 560)])).toEqual({ ...open, width: 740 });
    expect(clearOf(open, [card(848, 100, 892, 560), card(500, 300, 836, 500)])).toEqual({ x: 100, y: 60, width: 392, height: 600 });
  });

  it('cuts the side that leaves the most: a low card at the foot takes the foot', () => {
    expect(clearOf(open, [card(110, 600, 500, 650)])).toEqual({ ...open, height: 532 });
  });

  it('goes round a card well inside it, and past one that is elsewhere or empty', () => {
    expect(clearOf(open, [card(400, 300, 500, 400), card(0, 0, 90, 700), card(0, 0, 0, 0)])).toEqual(open);
  });

  it('stays as it is under a card that covers it', () => {
    expect(clearOf(open, [card(90, 50, 910, 670)])).toEqual(open);
  });
});
