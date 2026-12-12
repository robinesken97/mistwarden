import { describe, it, expect } from 'vitest';
import { gridChangeNotice, type GridValues } from '../gridChangeNotice';

const opened: GridValues = { gridSize: 50, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0, pictureWidth: null, pictureHeight: null };

describe('the warning before a grid change is saved', () => {
  it('says nothing for a grid as it was, or before the form is open', () => {
    expect(gridChangeNotice(opened, { ...opened }, 4)).toBeNull();
    expect(gridChangeNotice(null, opened, 4)).toBeNull();
  });

  it('counts the tokens that will be re-snapped, and says the rest stays on the picture', () => {
    for (const change of [{ gridSize: 117.35 }, { gridType: 'hexFlat' }, { gridOffsetX: 3 }, { gridOffsetY: -2 }, { pictureWidth: 100, pictureHeight: 80 }]) {
      const text = gridChangeNotice(opened, { ...opened, ...change }, 4);
      expect(text).toBe('4 tokens will be re-snapped to the nearest cell of the new grid. Walls, lights, drawings, fog and explored areas stay where they are on the picture.');
    }
    expect(gridChangeNotice(opened, { ...opened, gridSize: 60 }, 1)).toContain('1 token will be');
  });

  it('leaves the tokens out of a scene with none, and says "Tokens" where the page does not know', () => {
    expect(gridChangeNotice(opened, { ...opened, gridSize: 60 }, 0)).toBe('Walls, lights, drawings, fog and explored areas stay where they are on the picture.');
    expect(gridChangeNotice(opened, { ...opened, gridSize: 60 }, undefined)).toMatch(/^Tokens will be re-snapped/);
  });
});
