// Added for Mistwarden on 2026-12-06.
/**
 * A map's night picture is drawn in its day picture's place, stretched across
 * the same frame, so walls, lights and tokens drawn on the day picture land on
 * the night one only when both have the same pixel width and height. Asset
 * rows carry no size, so each file's header is read.
 */

import { prisma } from '../config/database';
import { extractAssetId } from '../utils/asset-urls';
import { storedFilePath } from '../utils/storedPath';
import { openPicture } from '../utils/sharpInput';

/** The pixel size of the picture an address names, as a browser shows it (EXIF turns applied); null when it names no readable picture. */
async function storedPictureSize(address: string): Promise<{ width: number; height: number } | null> {
  const assetId = extractAssetId(address);
  const asset = assetId ? await prisma.asset.findUnique({ where: { id: assetId }, select: { filePath: true } }) : null;
  return asset ? pictureFileSize(storedFilePath(asset.filePath)) : null;
}

/** The pixel size of the picture file at `filePath`, as a browser shows it; null when it is no readable picture. */
async function pictureFileSize(filePath: string): Promise<{ width: number; height: number } | null> {
  try {
    // Only the header is read, so the pixel limit is off: a map picture may be larger than sharp's default.
    const { autoOrient } = await (await openPicture(filePath, { limitInputPixels: false })).metadata();
    return autoOrient.width && autoOrient.height ? autoOrient : null;
  } catch {
    return null;
  }
}

/** Why this night picture cannot go with this day picture, or null when both are the same size. */
export async function nightPictureSizeProblem(dayAddress: string, nightAddress: string): Promise<string | null> {
  const [day, night] = await Promise.all([storedPictureSize(dayAddress), storedPictureSize(nightAddress)]);
  if (!day || !night) {
    return 'The night picture and the map picture could not both be read, so their sizes cannot be compared.';
  }
  if (day.width === night.width && day.height === night.height) return null;
  return `The night picture must be the same size as the map picture: the map picture is ${day.width} × ${day.height} pixels, the night picture ${night.width} × ${night.height}.`;
}

/**
 * Why a drawn picture cannot be saved over with the file at `uploadPath`
 * (Paint's Save), or null: a picture that is either half of a map's day and
 * night pair keeps its pixel size, so the pair stays the same size.
 */
export async function pairedPictureResizeProblem(assetId: string, storedPath: string, uploadPath: string): Promise<string | null> {
  const paired = await prisma.map.findMany({
    where: { nightImageUrl: { not: null }, OR: [{ imageUrl: { contains: assetId } }, { nightImageUrl: { contains: assetId } }] },
    select: { imageUrl: true, nightImageUrl: true },
  });
  if (!paired.some((m) => extractAssetId(m.imageUrl) === assetId || extractAssetId(m.nightImageUrl) === assetId)) return null;
  const [before, after] = await Promise.all([pictureFileSize(storedPath), pictureFileSize(uploadPath)]);
  if (before && after && before.width === after.width && before.height === after.height) return null;
  return before && after
    ? `This picture is one of a map's day and night pictures, so it must stay ${before.width} × ${before.height} pixels; the new one is ${after.width} × ${after.height}. `
      + 'To save it, set the scene\'s grid size back to the one the picture was painted at, or remove the night picture in Edit scene (and add it again once both pictures are the same size).'
    : 'The new picture and the one it replaces could not both be read, so their sizes cannot be compared.';
}
