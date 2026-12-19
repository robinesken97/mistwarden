// Added for Mistwarden on 2026-12-18.
import { describe, expect, it } from 'vitest';
import { areaPlateY } from '../drawOverlays';

describe('areaPlateY', () => {
  const plate = { x: 80, y: 0, w: 40, h: 20 };
  it('stands on the top edge where nothing is in the way', () => {
    expect(areaPlateY(100, 300, plate, [], 500)).toBe(100);
  });
  it('jumps to the bottom edge over a token or past the map top', () => {
    expect(areaPlateY(100, 300, plate, [{ x: 90, y: 80, w: 50, h: 50 }], 500)).toBe(300);
    expect(areaPlateY(5, 300, plate, [], 500)).toBe(300);
  });
  it('keeps the top edge when the bottom is taken too', () => {
    expect(areaPlateY(5, 495, plate, [], 500)).toBe(5);
  });
});
