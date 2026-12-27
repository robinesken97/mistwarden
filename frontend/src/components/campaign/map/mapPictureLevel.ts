// Added for Mistwarden on 2026-12-04.
/**
 * Which copy of a map's picture this device loads.
 *
 * The server keeps a map picture up to MAP_PICTURE_MAX_SIDE and makes smaller
 * copies on request (`?size=4096|8192`, backend utils/mapPicture.ts). A
 * browser holds a picture unpacked, four bytes a pixel: 16,000 by 11,200 is
 * about 700 MB, more than an iPad keeps. So every map loads the 4096 copy
 * first and climbs one level when the view is zoomed in past what the loaded
 * copy resolves: an iPhone or iPad, or a device with 4 GB or less, stops at
 * 8192; any other goes on to the picture itself. The level is only ever put
 * on the address loaded, never on the map's stored address.
 *
 * Every copy is drawn stretched across the map (width x gridSize by height x
 * gridSize, layers/drawBackground.ts), so walls and tokens stay where they are
 * whichever copy is drawn.
 *
 * A climb that takes the page down (iOS closes a tab that holds too much)
 * leaves a marker behind: it is set before the larger copy loads and cleared
 * a few seconds after it is shown, once it has been drawn. A marker left by an earlier page keeps this device
 * below that level for that picture from then on.
 */

import { optionalStorage } from '@/utils/optionalStorage';
import { extractAssetId } from '@/utils/assetUrl';

/** A copy at most this long on its longer side, or the picture itself. */
export type PictureLevel = 4096 | 8192 | 'full';

/** The level every map picture loads at first. */
export const FIRST_LEVEL: PictureLevel = 4096;

interface DeviceHints {
  userAgent: string;
  maxTouchPoints: number;
  /** GB, rounded down; Chromium only. Safari has none: unknown. */
  deviceMemory?: number;
}

/** An iPhone or iPad: an iPad asking for desktop sites names itself a Mac, and a Mac has no touch points. */
export function isAppleTouch(device: DeviceHints = navigator as DeviceHints): boolean {
  return /iPad|iPhone|iPod/.test(device.userAgent) || (/Macintosh/.test(device.userAgent) && device.maxTouchPoints > 1);
}

/** An iPhone or iPad, or a device that says it has 4 GB or less. */
export function holdsLittle(device: DeviceHints = navigator as DeviceHints): boolean {
  return isAppleTouch(device) || (typeof device.deviceMemory === 'number' && device.deviceMemory <= 4);
}

/** The address to load a map picture at `level`: its stored address with `size`, for a map picture only. */
export function pictureAddress(url: string, level: PictureLevel): string {
  if (level === 'full' || !/\/api\/assets\/maps\/[^/?#]+(\?|$)/.test(url)) return url;
  return `${url}${url.includes('?') ? '&' : '?'}size=${level}`;
}

/** Whether the address is one the server makes copies for: anything else has only itself. */
export const hasLevels = (url: string): boolean => pictureAddress(url, FIRST_LEVEL) !== url;

/**
 * The level to climb to, or null to stay. `loaded` is the level the drawn
 * picture was asked at and `natural` its longer side as it came (0 unknown);
 * `frame` the map's longer side in map pixels; `scale` screen pixels per map
 * pixel (zoom times the canvas's pixel ratio). A copy comes exactly `loaded`
 * long, so anything shorter is the picture itself, and nothing larger exists.
 */
export function nextLevel(loaded: PictureLevel, natural: number, frame: number, scale: number, levels: readonly PictureLevel[]): PictureLevel | null {
  if (loaded === 'full' || !(natural >= loaded)) return null;
  if (!(frame * scale > natural)) return null;
  const at = levels.indexOf(loaded);
  return at < 0 ? null : levels[at + 1] ?? null;
}

/** This device's choice (Display on this device): 'light' keeps every map at the first level. */
export const MAP_DETAIL_KEY = 'mistwarden.mapDetail';
export const mapDetailLight = (): boolean => optionalStorage.getItem(MAP_DETAIL_KEY) === 'light';
export const setMapDetailLight = (light: boolean): void => optionalStorage.setItem(MAP_DETAIL_KEY, light ? 'light' : 'full');

/**
 * How long a climb stays marked after its picture is shown: its first draw,
 * where a picture not decoded ahead is decoded and handed to the GPU, comes
 * on a later frame and may take a second or more on a tablet.
 */
export const CLIMB_SETTLED_MS = 5000;

const MARKER = 'mistwarden.mapPictureTry';
/** A crash a week ago no longer holds a picture back: the device or browser may have changed since. */
export const CLIMB_MARKER_EXPIRY_MS = 7 * 24 * 60 * 60 * 1000;
const markerKey = (assetId: string, level: PictureLevel) => `${MARKER}.${assetId}.${level}`;
/** The markers this page set, which are its own climbs under way and not a page that closed. */
const ours = new Set<string>();

/** Set before a picture loads at `level` above the first. */
export function markClimb(assetId: string, level: PictureLevel): void {
  const key = markerKey(assetId, level);
  ours.add(key);
  optionalStorage.setItem(key, String(Date.now()));
}

/** Cleared CLIMB_SETTLED_MS after the picture at `level` is shown, or when its load was given up. */
export function clearClimb(assetId: string, level: PictureLevel): void {
  const key = markerKey(assetId, level);
  ours.delete(key);
  optionalStorage.removeItem(key);
}

/** A page left on purpose (a reload, a link) clears its climbs under way: only a page that died keeps one. */
export function clearOwnClimbs(): void {
  for (const key of ours) optionalStorage.removeItem(key);
  ours.clear();
}

/**
 * The levels this device climbs for the picture at `url`, first first, and
 * whether a marker from an earlier page cut them short.
 */
export function pictureLevels(url: string, little: boolean = holdsLittle()): { levels: PictureLevel[]; cut: boolean } {
  const all: PictureLevel[] = mapDetailLight() ? [FIRST_LEVEL] : little ? [4096, 8192] : [4096, 'full'];
  const assetId = extractAssetId(url);
  if (!assetId) return { levels: all, cut: false };
  const failed = all.findIndex((level) => {
    const key = markerKey(assetId, level);
    const left = ours.has(key) ? null : optionalStorage.getItem(key);
    if (left === null) return false;
    if (Date.now() - Number(left) < CLIMB_MARKER_EXPIRY_MS) return true;
    optionalStorage.removeItem(key);
    return false;
  });
  return failed < 1 ? { levels: all, cut: false } : { levels: all.slice(0, failed), cut: true };
}
