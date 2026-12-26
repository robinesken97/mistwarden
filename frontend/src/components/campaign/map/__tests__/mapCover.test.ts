import { describe, it, expect } from 'vitest';
import { openRect } from '../mapCover';

const canvas = { width: 1000, height: 600 };

describe('openRect', () => {
  it('is the whole canvas while nothing lies over it', () => {
    expect(openRect(canvas, { top: 0, right: 0, bottom: 0, left: 0 })).toEqual({ x: 0, y: 0, width: 1000, height: 600 });
  });

  it('leaves out each side by its own amount', () => {
    expect(openRect(canvas, { top: 50, right: 300, bottom: 80, left: 100 })).toEqual({ x: 100, y: 50, width: 600, height: 470 });
  });

  it('keeps the whole canvas in a direction the cover leaves next to nothing of', () => {
    // A phone's full-height dock panel: the height stays, the sides still count.
    expect(openRect(canvas, { top: 40, right: 0, bottom: 590, left: 100 })).toEqual({ x: 100, y: 0, width: 900, height: 600 });
  });
});
