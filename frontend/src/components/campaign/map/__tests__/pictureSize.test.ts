import { describe, it, expect, vi } from 'vitest';
import { drawMapImage, drawSpiritLayer } from '../layers/drawBackground';
import { pictureSizePx, viewportGrid, type Viewport } from '../layers/types';

const viewport: Viewport = { zoom: 1, panOffset: { x: 0, y: 0 }, gridSize: 100, mapWidth: 10, mapHeight: 8 };
const drawn = () => {
  const drawImage = vi.fn();
  return { ctx: { drawImage, save: vi.fn(), restore: vi.fn(), globalAlpha: 1 } as unknown as CanvasRenderingContext2D, drawImage };
};
const image = {} as CanvasImageSource;

describe("the picture's size in the frame", () => {
  it('is the whole frame for a map that does not hold one', () => {
    expect(pictureSizePx(viewport)).toEqual({ w: 1000, h: 800 });
    expect(pictureSizePx({ ...viewport, pictureWidth: null, pictureHeight: null })).toEqual({ w: 1000, h: 800 });
  });

  it('is the size the map holds, from the frame corner, for the picture and the spirit layer', () => {
    const own = { ...viewport, pictureWidth: 940.5, pictureHeight: 700 };
    const { ctx, drawImage } = drawn();
    drawMapImage(ctx, { mapImage: image, spiritActive: false, isGM: true, gmViewBothPlanes: true }, own);
    expect(drawImage).toHaveBeenCalledWith(image, 0, 0, 940.5, 700);
    const spirit = drawn();
    drawSpiritLayer(spirit.ctx, { spiritLayerImage: image, spiritLayerOpacity: 1, spiritActive: true, isInSpiritRealm: true, isGM: true, gmViewBothPlanes: true }, own);
    expect(spirit.drawImage).toHaveBeenCalledWith(image, 0, 0, 940.5, 700);
  });

  it('stretches across the frame as before without it', () => {
    const { ctx, drawImage } = drawn();
    drawMapImage(ctx, { mapImage: image, spiritActive: false, isGM: true, gmViewBothPlanes: true }, viewport);
    expect(drawImage).toHaveBeenCalledWith(image, 0, 0, 1000, 800);
  });

  it('travels with the grid fields of a map into a viewport', () => {
    expect(viewportGrid({ width: 1, height: 1, pictureWidth: 5, pictureHeight: 6 })).toMatchObject({ pictureWidth: 5, pictureHeight: 6 });
    expect(viewportGrid({ width: 1, height: 1 })).toMatchObject({ pictureWidth: null, pictureHeight: null });
  });
});
