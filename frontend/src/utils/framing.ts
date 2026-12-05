// ============================================
// Token picture framing (Mistwarden, 2026-12-05)
//
// How a token picture sits in its circle: the point of the picture kept in
// place (focusX, focusY, each 0 to 1 of its width and height) and how far it
// is zoomed in (1, the whole picture, to ASSET_LIMITS.maxFramingZoom). The
// point works as CSS object-position does: at 0 the picture's left edge stays
// on the frame's left edge, at 0.5 the picture is centred. The map's canvas
// and every <img> take the shown part from framingWindow, so all of them crop
// a picture alike. The same image is drawn every time, only cut differently,
// so no texture or picture is made for a framing.
// ============================================

import type { CSSProperties } from 'react';
import { ASSET_LIMITS } from '@/constants/assetLimits';

export interface Framing {
  focusX: number;
  focusY: number;
  zoom: number;
}

/** The framing of a picture none was set for: the whole picture. */
export const DEFAULT_FRAMING: Framing = { focusX: 0.5, focusY: 0.5, zoom: 1 };

const clamp = (value: number, min: number, max: number) =>
  Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min;

/** A framing held to its limits; a missing or broken value is the default's. */
export function tidyFraming(f: Partial<Framing> | null | undefined): Framing {
  return {
    focusX: clamp(f?.focusX ?? 0.5, 0, 1),
    focusY: clamp(f?.focusY ?? 0.5, 0, 1),
    zoom: clamp(f?.zoom ?? 1, 1, ASSET_LIMITS.maxFramingZoom),
  };
}

/** Whether a framing shows the whole picture, so it is drawn as before. */
export function isDefaultFraming(f: Partial<Framing> | null | undefined): boolean {
  return tidyFraming(f).zoom === 1;
}

/**
 * The part of the picture a framing shows, as shares of its width and height:
 * its left and top edges and its side (1 / zoom). Always inside the picture.
 */
export function framingWindow(f: Partial<Framing> | null | undefined): { x: number; y: number; size: number } {
  const { focusX, focusY, zoom } = tidyFraming(f);
  const size = 1 / zoom;
  return { x: focusX * (1 - size), y: focusY * (1 - size), size };
}

/** The source rectangle for the 9-argument drawImage, for a picture `width` by `height` pixels. */
export function framingSourceRect(
  f: Partial<Framing> | null | undefined,
  width: number,
  height: number
): { sx: number; sy: number; sw: number; sh: number } {
  const w = framingWindow(f);
  return { sx: w.x * width, sy: w.y * height, sw: w.size * width, sh: w.size * height };
}

/**
 * The style that shows framingWindow of a picture filling its frame: the
 * picture `zoom` times the frame's size, moved so the window lies over the
 * frame. The frame must clip (overflow hidden) and be positioned.
 */
export function framingStyle(f: Partial<Framing> | null | undefined): CSSProperties {
  const { zoom } = tidyFraming(f);
  const w = framingWindow(f);
  const pct = (n: number) => `${+(n * 100).toFixed(4)}%`;
  return {
    position: 'absolute',
    width: pct(zoom),
    height: pct(zoom),
    left: pct(-w.x * zoom),
    top: pct(-w.y * zoom),
    maxWidth: 'none',
  };
}
