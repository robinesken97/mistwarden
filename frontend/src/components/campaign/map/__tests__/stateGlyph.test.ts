// Added for Mistwarden on 2026-12-26.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { drawStateGlyph } from '../stateBadges';

describe('a solid state glyph on the canvas', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is filled even-odd, so that the eye of Truesight stays a hole, and not stroked', () => {
    vi.stubGlobal('Path2D', class {});
    const ctx = { save: vi.fn(), restore: vi.fn(), translate: vi.fn(), scale: vi.fn(), setLineDash: vi.fn(), fill: vi.fn(), stroke: vi.fn() };
    drawStateGlyph(ctx as unknown as CanvasRenderingContext2D, 'truesight', 0, 0, 16, '#fff');
    expect(ctx.fill.mock.calls.map((call) => call[1])).toEqual(['evenodd', 'evenodd']);
    expect(ctx.stroke).not.toHaveBeenCalled();
  });
});
