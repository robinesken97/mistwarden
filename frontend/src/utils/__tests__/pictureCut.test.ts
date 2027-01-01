import { describe, expect, it } from 'vitest';
import { BANNER, movedCut, pictureCut, tidyCut, type Pixels, type PictureCut } from '../pictureCut';

type Colour = [number, number, number, number];
const CLEAR: Colour = [0, 0, 0, 0];
const SKIN: Colour = [200, 150, 110, 255];

/** A picture as its small copy: `of` says each pixel's colour. */
function picture(width: number, height: number, of: (x: number, y: number) => Colour): Pixels {
  const data: number[] = [];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.push(...of(x, y));
  return { width, height, data };
}
/** Where a point of the picture (shares of it) comes to lie in the banner, in its pixels. */
function at(cut: PictureCut, aspect: number, x: number, y: number) {
  const h = cut.zoom * BANNER.height;
  const w = h * aspect;
  return { x: cut.focusX * (BANNER.width - w) + x * w, y: cut.focusY * (BANNER.height - h) + y * h };
}
const disc = (x: number, y: number) => Math.hypot(x - 47.5, y - 47.5) < 47;

describe('pictureCut', () => {
  it('takes a disc for a round token, on nothing or on white corners, and pushes its rim over the top', () => {
    for (const corner of [CLEAR, [255, 255, 255, 255] as Colour]) {
      const cut = pictureCut(picture(96, 96, (x, y) => (disc(x, y) ? SKIN : corner)), 512, 512);
      expect(cut.kind).toBe('round');
      expect(cut.disc!.x).toBeCloseTo(0.5, 1);
      expect(at(cut, 1, 0.5, 0).y).toBeLessThan(-10);
      expect(at(cut, 1, 0.5, 0.5)).toEqual({ x: 192, y: expect.closeTo(82, 0) });
    }
  });

  it('puts the head of a standing figure over the name, not the tip of its staff, and its own middle on the banner\'s', () => {
    // 20 wide shoulders from y 30, a head from 20, a staff from the top, all left of the picture's middle.
    const figure = picture(60, 96, (x, y) => ((x === 34 || x === 35) || (y >= 20 && y < 30 && x > 15 && x < 24) || (y >= 30 && x > 9 && x < 30) ? SKIN : CLEAR));
    const cut = pictureCut(figure, 600, 960);
    const head = at(cut, 60 / 96, 20 / 60, 20 / 96);
    expect(cut.kind).toBe('clear');
    expect(head.y).toBeGreaterThan(8);
    expect(at(cut, 60 / 96, 0, 30 / 96).y).toBeLessThan(124);
    expect(Math.abs(head.x - 192)).toBeLessThan(45);
  });

  it('shows a wide beast whole', () => {
    const cut = pictureCut(picture(96, 48, (x, y) => (x > 5 && x < 90 && y > 8 && y < 40 ? SKIN : CLEAR)), 960, 480);
    expect(at(cut, 2, 6 / 96, 0).x).toBeGreaterThan(0);
    expect(at(cut, 2, 90 / 96, 0).x).toBeLessThan(384);
    expect(at(cut, 2, 0, 9 / 48).y).toBeGreaterThan(8);
  });

  it('never draws a picture at more than twice its size', () => {
    expect((pictureCut(null, 64, 64).zoom * BANNER.height) / 64).toBeCloseTo(2);
    expect((pictureCut(picture(64, 64, (x, y) => (x > 20 && x < 40 && y > 4 ? SKIN : CLEAR)), 64, 64).zoom * BANNER.height) / 64).toBeCloseTo(2);
  });

  it('shows the upper third of a picture that tells nothing', () => {
    const noise = picture(64, 96, (x, y) => [(x * 53 + y * 91) % 256, (x * 31) % 256, (y * 17) % 256, 255]);
    for (const cut of [pictureCut(null, 640, 960), pictureCut(noise, 640, 960)]) {
      expect(cut.kind).toBe('plain');
      expect(at(cut, 2 / 3, 0.5, 0.06).y).toBeGreaterThan(0);
      expect(at(cut, 2 / 3, 0.5, 1 / 3).y).toBeLessThan(124);
    }
  });

  it('does not take two bright eyes in the dark for a figure', () => {
    expect(pictureCut(picture(96, 96, (x, y) => ((x === 30 || x === 31 || x === 60 || x === 61) && y > 60 && y < 90 ? [255, 255, 255, 255] : [10, 10, 14, 255])), 512, 512).ground).toBeUndefined();
  });

  it('leaves a painted frame out', () => {
    const cut = pictureCut(picture(96, 96, (x, y) => (Math.min(x, y, 95 - x, 95 - y) < 6 ? [180, 140, 70, 255] : [30, 30, (x * 7 + y * 3) % 200, 255])), 512, 512);
    expect(cut).toMatchObject({ kind: 'plain', rim: 6 / 96 });
    expect(at(cut, 1, 0.5, 6 / 96).y).toBeLessThanOrEqual(0);
  });

  it('gives a dark figure on nothing a lighter ground', () => {
    const shape = (colour: Colour) => pictureCut(picture(96, 96, (x, y) => (x > 30 && x < 60 && y > 10 ? colour : CLEAR)), 512, 512).tone;
    expect([shape([20, 18, 18, 255]), shape(SKIN), shape([250, 250, 250, 255])]).toEqual(['dark', undefined, 'light']);
  });

  it('puts the part the token\'s own framing shows over the name', () => {
    const cut = pictureCut(null, 512, 512, { focusX: 0.52, focusY: 0.5, zoom: 2 });
    expect(at(cut, 1, 0.51, 0.25)).toEqual({ x: expect.closeTo(192, 0), y: expect.closeTo(-4, 0) });
  });
});

describe('movedCut', () => {
  const from = { focusX: 0.3, focusY: 0.2, zoom: 1.5 };
  const place = (cut: typeof from) => at({ ...cut, kind: 'plain' }, 2, 0.4, 0.3);

  it('moves the picture with the pointer, whether it is larger or smaller than the banner', () => {
    for (const start of [from, { ...from, zoom: 0.6 }]) {
      const [a, b] = [place(start), place(movedCut(start, 2, BANNER, { dx: 12, dy: -5 }))];
      expect([b.x - a.x, b.y - a.y]).toEqual([expect.closeTo(12), expect.closeTo(-5)]);
    }
  });

  it('zooms round the face and stops at its limits and the picture\'s edges', () => {
    // The point over the frame's middle stays there.
    const point = (cut: typeof from) => ({ x: (192 - cut.focusX * (384 - cut.zoom * 352)) / (cut.zoom * 352), y: (70.4 - cut.focusY * (176 - cut.zoom * 176)) / (cut.zoom * 176) });
    const closer = movedCut(from, 2, BANNER, { zoom: 2.5 });
    expect(point(closer)).toEqual({ x: expect.closeTo(point(from).x), y: expect.closeTo(point(from).y) });
    expect(movedCut(from, 2, BANNER, { zoom: 9 }).zoom).toBe(4);
    expect(movedCut(from, 2, BANNER, { dx: 9999 }).focusX).toBe(0);
  });
});

describe('tidyCut', () => {
  it('holds a cut to its limits and takes half of one for none', () => {
    expect(tidyCut({ focusX: 2, focusY: -1, zoom: 9 })).toEqual({ focusX: 1, focusY: 0, zoom: 4 });
    expect(tidyCut({ focusX: 0.5, focusY: 0.5 })).toBeNull();
    expect(tidyCut(null)).toBeNull();
  });
});
