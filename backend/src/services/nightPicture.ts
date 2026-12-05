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
  if (!asset) return null;
  try {
    // Only the header is read, so the pixel limit is off: a map picture may be larger than sharp's default.
    const { autoOrient } = await (await openPicture(storedFilePath(asset.filePath), { limitInputPixels: false })).metadata();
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
