// Added for Mistwarden on 2026-12-20.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { isLightPicture } from '../mapLuma';

/** A canvas whose 8 x 8 copy reads as one grey. */
function withPixels(grey: number | 'throws', alpha: (i: number) => number = () => 255) {
  const data = new Uint8ClampedArray(8 * 8 * 4).fill(grey === 'throws' ? 0 : grey);
  for (let i = 0; i < 64; i++) data[i * 4 + 3] = alpha(i);
  const getContext = vi.fn(() => ({
    drawImage: grey === 'throws' ? () => { throw new Error('tainted'); } : vi.fn(),
    getImageData: () => ({ data }),
  }));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(getContext as never);
  return getContext;
}

describe('isLightPicture', () => {
  afterEach(() => vi.restoreAllMocks());

  it('reads a parchment as light and a stone floor as dark', () => {
    withPixels(210);
    expect(isLightPicture({} as CanvasImageSource)).toBe(true);
    withPixels(80);
    expect(isLightPicture({} as CanvasImageSource)).toBe(false);
  });

  it('weighs pixels by alpha: transparent ones do not count as black, nothing opaque is dark', () => {
    withPixels(230, (i) => (i < 8 ? 255 : 0));
    expect(isLightPicture({} as CanvasImageSource)).toBe(true);
    withPixels(230, () => 0);
    expect(isLightPicture({} as CanvasImageSource)).toBe(false);
  });

  it('counts a picture the page may not read, or none, as dark, and reads a picture once', () => {
    withPixels('throws');
    expect(isLightPicture({} as CanvasImageSource)).toBe(false);
    expect(isLightPicture(null)).toBe(false);
    const get = withPixels(230);
    const picture = {} as CanvasImageSource;
    expect(isLightPicture(picture)).toBe(true);
    expect(isLightPicture(picture)).toBe(true);
    expect(get).toHaveBeenCalledTimes(1);
  });
});
