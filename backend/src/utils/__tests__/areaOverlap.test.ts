// Added for Mistwarden on 2026-12-18.
/** Whether two areas' outlines meet (utils/areaOverlap.ts): circles, polygons and a cone's sector, touching counts. */
import { outlinesOverlap } from '../areaOverlap';
import type { AreaOutline } from '../areaGeometry';

const circle = (x: number, y: number, radius: number): AreaOutline => ({ kind: 'circle', centre: { x, y }, radius });
const square = (x: number, y: number, side: number): AreaOutline => ({
  kind: 'polygon', points: [{ x, y }, { x: x + side, y }, { x: x + side, y: y + side }, { x, y: y + side }],
});
const sector = (x: number, y: number, radius: number, from: number, to: number): AreaOutline => ({ kind: 'sector', centre: { x, y }, radius, from, to });

describe('outlinesOverlap', () => {
  it('meets two circles whose centres are within their radii, touching included', () => {
    expect(outlinesOverlap(circle(0, 0, 10), circle(15, 0, 6))).toBe(true);
    expect(outlinesOverlap(circle(0, 0, 10), circle(20, 0, 10))).toBe(true);
    expect(outlinesOverlap(circle(0, 0, 10), circle(21, 0, 10))).toBe(false);
  });

  it('meets a circle and a square by an edge, by containment either way, and not across a gap', () => {
    expect(outlinesOverlap(circle(0, 0, 10), square(5, -2, 4))).toBe(true);
    expect(outlinesOverlap(circle(0, 0, 100), square(-5, -5, 10))).toBe(true);
    expect(outlinesOverlap(square(-50, -50, 100), circle(0, 0, 5))).toBe(true);
    // The square's corner at (8,8) is 11.3 from the centre.
    expect(outlinesOverlap(circle(0, 0, 10), square(8, 8, 4))).toBe(false);
  });

  it('meets two squares unless an edge separates them', () => {
    expect(outlinesOverlap(square(0, 0, 10), square(5, 5, 10))).toBe(true);
    expect(outlinesOverlap(square(0, 0, 10), square(10, 0, 10))).toBe(true);
    expect(outlinesOverlap(square(0, 0, 10), square(11, 0, 10))).toBe(false);
  });

  it('meets a cone\'s sector only where its quarter-circle points', () => {
    const right = sector(0, 0, 50, -Math.PI / 4, Math.PI / 4);
    expect(outlinesOverlap(right, circle(40, 0, 5))).toBe(true);
    expect(outlinesOverlap(right, circle(-40, 0, 5))).toBe(false);
    expect(outlinesOverlap(right, square(30, -5, 10))).toBe(true);
    expect(outlinesOverlap(right, square(-40, -5, 10))).toBe(false);
  });
});
