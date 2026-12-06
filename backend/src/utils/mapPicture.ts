// Added for Mistwarden on 2026-11-27. Modified 2026-12-04: the longest side is a setting, and smaller copies are made on request.
/**
 * Map pictures: how large one is kept, and the smaller copies a device asks for.
 *
 * A browser holds a picture unpacked, four bytes a pixel: a 16,000 by 11,200
 * pixel map takes about 700 MB in every tab that shows it, more than a
 * tablet with 2 GB can keep. The picture is drawn whole onto a canvas the size
 * of the screen, so its own size is limited only by what the device can hold.
 * A picture is kept up to MAP_PICTURE_MAX_SIDE on its longer side (shrunk when
 * it arrives larger), and a device that cannot hold that asks for a copy at
 * one of MAP_PICTURE_LEVELS, made on the first request and kept in
 * uploads/cache/maps. Walls, lights and tokens are stored in map pixels, not
 * picture pixels, and the picture is stretched across the map, so nothing
 * else has to change with its size.
 *
 * Animated pictures are left as they are: shrinking every frame is a job
 * of its own, and their pixels are capped by pictureLimits.ts.
 */

import path from 'path';
import fs from 'fs/promises';
import { openPicture, NotAPictureError } from './sharpInput';
import { positiveIntegerFromEnv } from '../config/env';
import { PICTURE_SIZE_LIMITS } from '../validators/pictureSizeLimits';
import { deleteFile, ensureDirectory, getUploadsDirectory, writeFileAtomically } from './fileUtils';
import logger from './logger';

/** The bounds MAP_PICTURE_MAX_SIDE is held to: no smaller than a tablet's screen, no larger than a picture may be. */
export const MAP_PICTURE_SIDE_RANGE = { min: 1024, max: PICTURE_SIZE_LIMITS.maxSide, fallback: 4096 } as const;

/** The longest side a stored map picture may have, from MAP_PICTURE_MAX_SIDE, held to MAP_PICTURE_SIDE_RANGE. */
export function resolveMapPictureMaxSide(env: NodeJS.ProcessEnv = process.env): number {
  const { min, max, fallback } = MAP_PICTURE_SIDE_RANGE;
  const asked = positiveIntegerFromEnv('MAP_PICTURE_MAX_SIDE', fallback, env);
  const side = Math.min(max, Math.max(min, asked));
  if (side !== asked) logger.warn(`MAP_PICTURE_MAX_SIDE=${asked} is outside ${min} to ${max}. Using ${side}.`);
  return side;
}

/**
 * The longest side a stored map picture may have, in pixels. Read once at
 * start, after config/loadEnvFile.ts (src/server.ts imports it first).
 */
export const MAP_PICTURE_MAX_SIDE = resolveMapPictureMaxSide();

/** The longer sides a smaller copy can be asked for at (`?size=` on the picture's address). */
export const MAP_PICTURE_LEVELS = [4096, 8192] as const;
export type MapPictureLevel = (typeof MAP_PICTURE_LEVELS)[number];

/** The level a `size` query names, or null for anything else. */
export function mapPictureLevel(raw: unknown): MapPictureLevel | null {
  return MAP_PICTURE_LEVELS.find((level) => raw === String(level)) ?? null;
}

/**
 * The picture shrunk to `side` on its longer side, in its own format, or
 * null when it fits already or is animated. `input` is bytes or the path of
 * a file nothing rewrites, already checked by pictureLimits.ts.
 */
async function shrinkPicture(input: Buffer | string, side: number): Promise<Buffer | null> {
  const image = await openPicture(input, { limitInputPixels: false });
  const { width = 0, height = 0, pages = 1, format } = await image.metadata();
  if (pages > 1 || Math.max(width, height) <= side) return null;
  return image
    // The output carries no EXIF, so a turned photo is turned now, as a browser would show it.
    .rotate()
    .resize(side, side, { fit: 'inside', withoutEnlargement: true })
    .toFormat(format as 'png' | 'jpeg' | 'webp' | 'gif', format === 'jpeg' || format === 'webp' ? { quality: 90 } : {})
    .toBuffer();
}

/** The picture shrunk to MAP_PICTURE_MAX_SIDE, or null when it fits already or is animated. */
export function shrinkMapPicture(input: Buffer | string): Promise<Buffer | null> {
  return shrinkPicture(input, MAP_PICTURE_MAX_SIDE);
}

/** The folder the smaller copies are kept in. Outside the asset folders, so backups and the leftover-file report treat it apart. */
export function mapPictureCacheDirectory(): string {
  return path.join(getUploadsDirectory(), 'cache', 'maps');
}

/** The file names of a map picture's smaller copies, one a level, in the picture's own format. */
export function mapPictureVariantNames(assetId: string, filePath: string): string[] {
  const ext = path.extname(filePath.replace(/\\/g, '/')).toLowerCase();
  return MAP_PICTURE_LEVELS.map((level) => `${assetId}-${level}${ext}`);
}

/** The copies being made now, by file, so parallel requests for one wait on the same work. */
const making = new Map<string, Promise<string | null>>();

/**
 * The end of the line of copies to make. One is made at a time: shrinking a
 * 16,000 pixel WebP took about 1 GB of memory in a test, a JPEG up to 450 MB,
 * and two at once add up.
 */
let line: Promise<unknown> = Promise.resolve();

/**
 * The path of the picture's copy at `level`, made now if there is none yet,
 * or null when the picture fits that level already, is animated or is not a
 * picture, so the file itself is sent. `picture` is the stored file, which must be one
 * nothing rewrites (not a drawn picture).
 */
export async function mapPictureVariant(assetId: string, picture: string, level: MapPictureLevel): Promise<string | null> {
  const name = mapPictureVariantNames(assetId, picture)[MAP_PICTURE_LEVELS.indexOf(level)];
  const target = path.join(mapPictureCacheDirectory(), name);
  if (await fs.access(target).then(() => true, () => false)) return target;
  const pending = making.get(target);
  if (pending) return pending;
  const work = line.then(async () => {
    // A map stored as a PDF before PDFs were refused as maps is sent as it is.
    const shrunk = await shrinkPicture(picture, level).catch((error: unknown) => {
      if (error instanceof NotAPictureError) return null;
      throw error;
    });
    if (!shrunk) return null;
    await ensureDirectory(path.dirname(target));
    await writeFileAtomically(target, shrunk);
    return target;
  });
  line = work.catch(() => undefined);
  making.set(target, work);
  try {
    return await work;
  } finally {
    making.delete(target);
  }
}

/** Removes a map picture's smaller copies, if any were made. */
export async function removeMapPictureVariants(assetId: string, filePath: string): Promise<void> {
  for (const name of mapPictureVariantNames(assetId, filePath)) {
    await deleteFile(path.join(mapPictureCacheDirectory(), name));
  }
}
