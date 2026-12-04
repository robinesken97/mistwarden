import { describe, it, expect, afterEach } from 'vitest';
import {
  CLIMB_MARKER_EXPIRY_MS,
  clearClimb, clearOwnClimbs, hasLevels, holdsLittle, markClimb, nextLevel, pictureAddress, pictureLevels,
  setMapDetailLight, type PictureLevel,
} from '../mapPictureLevel';
import { wholeMapFit } from '@/hooks/useMapControls';

afterEach(() => {
  clearOwnClimbs();
  localStorage.clear();
});

describe('holdsLittle', () => {
  const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15';
  it.each([
    ['an iPhone', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)', maxTouchPoints: 5 }, true],
    ['an iPad asking for mobile sites', { userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)', maxTouchPoints: 5 }, true],
    ['an iPad asking for desktop sites', { userAgent: mac, maxTouchPoints: 5 }, true],
    ['a Mac', { userAgent: mac, maxTouchPoints: 0 }, false],
    ['a desktop with 4 GB', { userAgent: 'Mozilla/5.0 (Windows NT 10.0)', maxTouchPoints: 0, deviceMemory: 4 }, true],
    ['a desktop with 8 GB', { userAgent: 'Mozilla/5.0 (Windows NT 10.0)', maxTouchPoints: 0, deviceMemory: 8 }, false],
    ['a desktop that does not say (Safari, Firefox)', { userAgent: 'Mozilla/5.0 (X11; Linux x86_64)', maxTouchPoints: 0 }, false],
  ])('%s: %s', (_name, device, little) => {
    expect(holdsLittle(device)).toBe(little);
  });
});

describe('pictureAddress', () => {
  it('puts the level on a map picture address, after a version if there is one', () => {
    expect(pictureAddress('/api/assets/maps/abc', 4096)).toBe('/api/assets/maps/abc?size=4096');
    expect(pictureAddress('/api/assets/maps/abc?v=3', 8192)).toBe('/api/assets/maps/abc?v=3&size=8192');
    expect(pictureAddress('https://table.example/api/assets/maps/abc', 4096)).toBe('https://table.example/api/assets/maps/abc?size=4096');
  });

  it('leaves the picture itself, thumbnails, other assets and other addresses as they are', () => {
    expect(pictureAddress('/api/assets/maps/abc', 'full')).toBe('/api/assets/maps/abc');
    expect(pictureAddress('/api/assets/maps/abc/thumbnail', 4096)).toBe('/api/assets/maps/abc/thumbnail');
    expect(pictureAddress('/api/assets/tokens/abc', 4096)).toBe('/api/assets/tokens/abc');
    expect(pictureAddress('blob:http://localhost/123', 4096)).toBe('blob:http://localhost/123');
    expect(hasLevels('/api/assets/maps/abc')).toBe(true);
    expect(hasLevels('data:image/png;base64,AAAA')).toBe(false);
  });
});

describe('nextLevel', () => {
  const desktop: PictureLevel[] = [4096, 'full'];
  const tablet: PictureLevel[] = [4096, 8192];
  const frame = 16000;

  it.each([
    // device, loaded, natural, scale, next
    ['desktop at the fit', desktop, 4096, 4096, 0.09, null],
    ['desktop zoomed past the copy', desktop, 4096, 4096, 0.3, 'full'],
    ['desktop on the picture itself', desktop, 'full', 16000, 3, null],
    ['tablet at the fit', tablet, 4096, 4096, 0.12, null],
    ['tablet zoomed past the copy', tablet, 4096, 4096, 0.3, 8192],
    ['tablet zoomed past 8192', tablet, 8192, 8192, 2, null],
    ['a copy asked for that came smaller: the picture itself', desktop, 4096, 3000, 3, null],
    ['a picture not measured', desktop, 4096, 0, 3, null],
    ['a level cut away by a marker', [4096] as PictureLevel[], 4096, 4096, 3, null],
  ] as const)('%s', (_name, levels, loaded, natural, scale, next) => {
    expect(nextLevel(loaded, natural, frame, scale, levels)).toBe(next);
  });

  it('counts the screen pixel ratio and a map smaller than its picture', () => {
    // A 3,500 pixel map on a 12,800 pixel picture: the 4096 copy is enough until about 117%.
    expect(nextLevel(4096, 4096, 3500, 1.1, desktop)).toBeNull();
    expect(nextLevel(4096, 4096, 3500, 0.6 * 2, desktop)).toBe('full');
  });
});

describe('pictureLevels and the climb marker', () => {
  const url = '/api/assets/maps/abc?v=2';

  it('climbs to the picture on a desktop, to 8192 on a device that holds little', () => {
    expect(pictureLevels(url, false)).toEqual({ levels: [4096, 'full'], cut: false });
    expect(pictureLevels(url, true)).toEqual({ levels: [4096, 8192], cut: false });
  });

  it("does not read this page's own climb under way as a page that closed", () => {
    markClimb('abc', 8192);
    expect(Number(localStorage.getItem('mistwarden.mapPictureTry.abc.8192'))).toBeGreaterThan(0);
    expect(pictureLevels(url, true).cut).toBe(false);
    clearClimb('abc', 8192);
    expect(localStorage.getItem('mistwarden.mapPictureTry.abc.8192')).toBeNull();
  });

  it('stops below a level a page closed while climbing to, for that picture only', () => {
    localStorage.setItem('mistwarden.mapPictureTry.abc.8192', String(Date.now() - 60_000));
    expect(pictureLevels(url, true)).toEqual({ levels: [4096], cut: true });
    expect(pictureLevels('/api/assets/maps/other', true)).toEqual({ levels: [4096, 8192], cut: false });
  });

  it('forgets a marker older than a week and climbs again', () => {
    localStorage.setItem('mistwarden.mapPictureTry.abc.8192', String(Date.now() - CLIMB_MARKER_EXPIRY_MS - 1));
    expect(pictureLevels(url, true)).toEqual({ levels: [4096, 8192], cut: false });
    expect(localStorage.getItem('mistwarden.mapPictureTry.abc.8192')).toBeNull();
  });

  it('clears its own climbs when the page is left on purpose', () => {
    markClimb('abc', 'full');
    clearOwnClimbs();
    expect(localStorage.getItem('mistwarden.mapPictureTry.abc.full')).toBeNull();
  });

  it('keeps every map at the first level when this device chose Light', () => {
    setMapDetailLight(true);
    expect(pictureLevels(url, false)).toEqual({ levels: [4096], cut: false });
    setMapDetailLight(false);
    expect(pictureLevels(url, false).levels).toEqual([4096, 'full']);
  });
});

describe('wholeMapFit', () => {
  it('fits a 16,000 pixel map with a 5% margin, below the old floor of a tenth', () => {
    expect(wholeMapFit({ width: 1440, height: 900 }, { width: 320, height: 224, gridSize: 50 })).toBeCloseTo((900 * 0.9) / 11200, 6);
  });

  it('sets no floor before the canvas or the map has a size', () => {
    expect(wholeMapFit({ width: 0, height: 0 }, { width: 20, height: 20, gridSize: 50 })).toBe(Infinity);
    expect(wholeMapFit({ width: 800, height: 600 }, null)).toBe(Infinity);
  });
});
