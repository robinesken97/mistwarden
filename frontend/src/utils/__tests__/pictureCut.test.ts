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
  it('takes a disc for a round token, on nothing or on white corners, and shows all of it to the top', () => {
    for (const corner of [CLEAR, [255, 255, 255, 255] as Colour]) {
      const cut = pictureCut(picture(96, 96, (x, y) => (disc(x, y) ? SKIN : corner)), 512, 512);
      expect(cut.kind).toBe('round');
      expect(cut.disc!.x).toBeCloseTo(0.5, 1);
      expect(at(cut, 1, 0.5, 0).y).toBeCloseTo(0, -1);
      expect(Math.abs(at(cut, 1, 0.5, 0.5).y - 88)).toBeLessThan(5);
    }
  });

  it('leaves an even rim out of the art, and takes plain corners round anything else for nothing', () => {
    const art = (x: number, y: number): Colour => [(x * 53 + y * 91) % 256, (x * 31) % 256, (y * 17) % 256, 255];
    const white: Colour = [255, 255, 255, 255];
    const from = (x: number, y: number) => Math.hypot(x - 47.5, y - 47.5);
    const rimmed = pictureCut(picture(96, 96, (x, y) => (from(x, y) < 42 ? art(x, y) : from(x, y) < 48 ? [60, 50, 40, 255] : white)), 512, 512);
    expect(rimmed.kind).toBe('round');
    expect(rimmed.disc!.ry).toBeGreaterThan(0.4);
    expect(rimmed.disc!.ry).toBeLessThan(0.46);
    const cross = pictureCut(picture(96, 96, (x, y) => (x < 20 || x > 75) && (y < 20 || y > 75) ? white : art(x, y)), 512, 512);
    expect(cross).toMatchObject({ kind: 'plain' });
    expect(cross.ground).toBeUndefined();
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

  it('keeps air over what sticks out, where the picture has it, and the head over the name all the same', () => {
    // A spear 60 rows long beside a head that begins at row 40.
    const guard = (from: number) => picture(60, 96, (x, y) => ((x === 44 && y >= from) || (y >= 40 && y < 52 && x > 15 && x < 26) || (y >= 52 && x > 9 && x < 32) ? SKIN : CLEAR));
    const spear = pictureCut(guard(10), 600, 960);
    expect(at(spear, 60 / 96, 0, 10 / 96).y).toBeCloseTo(14, 0);
    expect(at(spear, 60 / 96, 0, 50 / 96).y).toBeLessThan(117);
    // Cut by its own source there is no air to keep.
    expect(at(pictureCut(guard(0), 600, 960), 60 / 96, 0, 0).y).toBeCloseTo(0, 0);
    // Under a sheet's handle both begin below it.
    for (const from of [10, 0]) {
      const cut = pictureCut(guard(from), 600, 960, null, { top: 124, right: -100, under: 30 });
      expect(at(cut, 60 / 96, 0, from / 96).y + (cut.drop ?? 0) * BANNER.height).toBeCloseTo(30, 0);
    }
  });

  it('begins a painting and a disc under a sheet\'s handle, and keeps them over the name as before', () => {
    const scene = picture(96, 96, (x, y) => [(x * 53 + y * 91) % 256, (x * 31) % 256, (y * 17) % 256, 255]);
    for (const art of [scene, picture(96, 96, (x, y) => (disc(x, y) ? SKIN : CLEAR))]) {
      const begins = (under?: number) => { const cut = pictureCut(art, 512, 512, null, { top: 124, right: -100, under }); return at(cut, 1, 0, cut.disc ? cut.disc.y - cut.disc.ry : 0).y + (cut.drop ?? 0) * BANNER.height; };
      expect(Math.abs(begins())).toBeLessThan(4);
      expect(Math.abs(begins(37) - 30)).toBeLessThan(4);
    }
  });

  it('moves a wide beast aside from the X, or draws it smaller', () => {
    const wolf = pictureCut(picture(96, 48, (x, y) => (x > 1 && x < 95 && y > 8 && y < 44 && (y < 30 || x < 20 || x > 76) ? SKIN : CLEAR)), 960, 480);
    expect(at(wolf, 2, 95 / 96, 0).x).toBeLessThanOrEqual(328.5);
    expect(at(wolf, 2, 2 / 96, 0).x).toBeGreaterThanOrEqual(11.5);
  });

  it('draws a wide close-up small enough that its eyes stand over the name', () => {
    const eye = (x: number, y: number) => y >= 30 && y < 42 && (Math.abs(x - 30) < 7 || Math.abs(x - 66) < 7);
    const art = picture(96, 54, (x, y) => (eye(x, y) ? [(x % 2) * 255, (y % 2) * 255, 0, 255] : [x * 2, 200 - x, y * 4, 255]));
    expect(at(pictureCut(art, 1280, 720), 96 / 54, 0, 42 / 54).y).toBeLessThan(117);
  });

  it('shows a wide beast whole', () => {
    const cut = pictureCut(picture(96, 48, (x, y) => (x > 5 && x < 90 && y > 8 && y < 40 && (y < 28 || x < 20 || x > 76) ? SKIN : CLEAR)), 960, 480);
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
    expect(cut).toMatchObject({ kind: 'plain', rim: 7 / 96 });
    expect(at(cut, 1, 0.5, 6 / 96).y).toBeLessThanOrEqual(0);
  });

  it('gives a dark figure on nothing a lighter ground', () => {
    const shape = (colour: Colour) => pictureCut(picture(96, 96, (x, y) => (x > 30 && x < 60 && y > 10 ? colour : CLEAR)), 512, 512).tone;
    expect([shape([20, 18, 18, 255]), shape(SKIN), shape([250, 250, 250, 255])]).toEqual(['dark', undefined, 'light']);
  });

  it('puts the part the token\'s own framing shows over the name', () => {
    const cut = pictureCut(null, 512, 512, { focusX: 0.52, focusY: 0.5, zoom: 2 });
    expect(at(cut, 1, 0.51, 0.25)).toEqual({ x: expect.closeTo(192, 0), y: expect.closeTo(0, 0) });
  });

  it('draws no more of a framed picture than its framing shows, a small one\'s part in the middle of what is free', () => {
    const large = pictureCut(null, 512, 512, { focusX: 0.5, focusY: 0.2, zoom: 2 });
    expect(large.window).toEqual({ x: 0.25, y: expect.closeTo(0.1), size: 0.5, top: 0 });

    // 32 of its 128 pixels, at twice their size: 64 px of the 124 over the name.
    const small = pictureCut(null, 128, 128, { focusX: 0.5, focusY: 0.2, zoom: 4 });
    expect(small.window).toEqual({ x: 0.375, y: expect.closeTo(0.15), size: 0.25, top: expect.closeTo(30 / BANNER.height) });
    expect(small.zoom * BANNER.height * small.window!.size).toBeCloseTo(64);

    expect(pictureCut(null, 512, 512, { focusX: 0.5, focusY: 0.5, zoom: 1 }).window).toBeUndefined();
  });

  it('draws a face smaller for a name that would run over it, and leaves it for one that does not', () => {
    // A painting with all its detail from 20 to 70 % of its height, in its middle.
    const art = picture(96, 96, (x, y) => (x > 33 && x < 63 && y > 19 && y < 67 ? [(x * 97 + y * 57) % 200, 90, 60, 255] : [x * 2, 60 + y, 40, 255]));
    const bottom = (right?: number) => at(pictureCut(art, 512, 512, null, right === undefined ? undefined : { top: 124, right }), 1, 0.5, 0.67).y;
    expect(bottom()).toBeGreaterThan(125);
    expect(bottom(-100)).toBe(bottom());
    expect(bottom(120)).toBeLessThanOrEqual(120);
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

describe('movedCut of a part framed at the picture\'s side', () => {
  const window = { x: 0.75, y: 0, size: 0.25, top: 0 };
  const automatic = { focusX: 1, focusY: 0, zoom: 4, window };
  /** Where the square picture begins, in the banner's pixels. */
  const start = (cut: { focusX: number; zoom: number; shift?: number }) => cut.focusX * (384 - cut.zoom * 176) + (cut.shift ?? 0) * 176;

  it('begins where the card draws it, and again where the last drag left it', () => {
    // 192 - 7/8 of 704.
    const once = movedCut(automatic, 1, BANNER, { dx: 6 });
    expect(start(once)).toBeCloseTo(-424 + 6);
    expect(start(movedCut(once, 1, BANNER, { dx: 6 }))).toBeCloseTo(-424 + 12);
  });

  it('goes no further out than that, and has no shift within the picture', () => {
    expect(start(movedCut(automatic, 1, BANNER, { dx: -50 }))).toBeCloseTo(-424);
    expect(movedCut(automatic, 1, BANNER, { dx: 150 })).toEqual({ focusX: expect.closeTo(274 / 320), focusY: 0, zoom: 4 });
  });

  it('zooms round the framed part', () => {
    expect(start(movedCut(automatic, 1, BANNER, { zoom: 2 }))).toBeCloseTo(192 - (7 / 8) * 352);
  });
});

describe('tidyCut', () => {
  it('keeps how far a cut stands past the picture\'s side, within two banners', () => {
    expect(tidyCut({ focusX: 0, focusY: 0, zoom: 4, shift: 0.5 })).toEqual({ focusX: 0, focusY: 0, zoom: 4, shift: 0.5 });
    expect(tidyCut({ focusX: 0, focusY: 0, zoom: 4, shift: 9 })?.shift).toBe(2);
    expect(tidyCut({ focusX: 0, focusY: 0, zoom: 4, shift: NaN })).toEqual({ focusX: 0, focusY: 0, zoom: 4 });
  });

  it('holds a cut to its limits and takes half of one for none', () => {
    expect(tidyCut({ focusX: 2, focusY: -1, zoom: 9 })).toEqual({ focusX: 1, focusY: 0, zoom: 4 });
    expect(tidyCut({ focusX: 0.5, focusY: 0.5 })).toBeNull();
    expect(tidyCut(null)).toBeNull();
  });
});
