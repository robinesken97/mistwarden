// Added for Mistwarden on 2026-11-27.
// ============================================
// A campaign's gallery: pictures the GM files in named folders and shows to
// every player or to chosen ones; a picture opens for a player when it is
// shown to them.
//
// A gallery picture is a MAP asset of the campaign. The map-picture rule
// (services/permissions.ts) keeps it from players until a row here shows it
// to them, so the file and its thumbnail open exactly for the players the
// list below names. Mounted under /api/campaigns.
// ============================================

import { Router, Response } from 'express';
import type { GalleryPicture } from '@prisma/client';
import { AuthenticatedRequest } from '../middleware/rbac';
import { campaignMember, campaignGM } from '../middleware/compose';
import { prisma } from '../config/database';
import { AddGalleryPictureSchema, UpdateGalleryPictureSchema, GalleryFolderOrderSchema, RenameGalleryFolderSchema } from '../validators/gallery';
import { inPlaceOrder } from '../utils/folders';
import { inSerializableTransaction } from '../utils/serializable';
import { byShownAt, shownAtAfter, shownAtFor, type Viewers } from '../utils/shownAt';
import { broadcastToUser } from '../websocket/utils';
import logger from '../utils/logger';

const router = Router();

const viewersOf = (p: Pick<GalleryPicture, 'shownToAll' | 'shownTo'>): Viewers => (p.shownToAll ? 'everyone' : p.shownTo);

/** A picture as the GM sees it. */
function forGm(p: GalleryPicture) {
  return {
    id: p.id,
    assetId: p.assetId,
    name: p.name,
    folder: p.folder,
    shownToAll: p.shownToAll,
    shownTo: p.shownTo,
    url: `/api/assets/maps/${p.assetId}`,
    thumbnailUrl: `/api/assets/maps/${p.assetId}/thumbnail`,
    updatedAt: p.updatedAt,
  };
}

/** A picture, read with its dates, as a player it is shown to sees it: since when they do, no folder, no other players. */
function forPlayer(p: GalleryPicture, userId: string, joinedAt: Date) {
  return {
    id: p.id,
    assetId: p.assetId,
    name: p.name,
    url: `/api/assets/maps/${p.assetId}`,
    thumbnailUrl: `/api/assets/maps/${p.assetId}/thumbnail`,
    shownAt: shownAtFor(p.shownAt, userId, joinedAt),
  };
}

/**
 * Tell the GM that the gallery changed, and each player whose own list a
 * change to one picture altered (nobody of the folders, so a move or a rename
 * of one is the GM's alone to hear of); and each player who can now see the
 * picture and could not before that it was shown to them, so their page opens
 * it. `null` is not in the gallery. Never throws: the change is already saved.
 */
async function announce(campaignId: string, before: GalleryPicture | null, after: GalleryPicture | null): Promise<void> {
  try {
    const members = await prisma.campaignMembership.findMany({
      where: { campaignId },
      select: { userId: true, role: true, joinedAt: true },
    });
    for (const { userId, role, joinedAt } of members) {
      const isGM = role === 'GM';
      const nameSeen = (p: GalleryPicture | null) => (p && (p.shownToAll || p.shownTo.includes(userId)) ? p.name : null);
      if (isGM || nameSeen(before) !== nameSeen(after)) broadcastToUser(userId, 'gallery.changed', { campaignId });
      if (!isGM && after && nameSeen(after) !== null && nameSeen(before) === null) {
        broadcastToUser(userId, 'gallery.shown', { campaignId, picture: forPlayer(after, userId, joinedAt) });
      }
    }
  } catch (error) {
    logger.warn('Gallery change not announced; the change stands', { err: error, campaignId });
  }
}

/**
 * The gallery's folders in the GM's order: those in the stored order first,
 * by it, and each one never ordered where its name falls among them, as the
 * Scenes panel orders its folders. A gallery folder is one name, not a path:
 * a "/" in it nests nothing. The top level ("") is not a folder.
 */
function orderedGalleryFolders(used: Iterable<string>, stored: unknown): string[] {
  const order = Array.isArray(stored) ? stored.filter((f): f is string => typeof f === 'string') : [];
  const names = [...new Set([...used].filter(Boolean))].map((name) => {
    const at = order.indexOf(name);
    return { name, sortIndex: at === -1 ? null : at };
  });
  return inPlaceOrder(names, (f) => f.name).map((f) => f.name);
}

/** The campaign's stored gallery folder order; every read leaves it out (config/prismaClient.ts). */
async function storedFolderOrder(campaignId: string): Promise<unknown> {
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { galleryFolderOrder: true } });
  return campaign?.galleryFolderOrder ?? [];
}

const invalid = (res: Response, message: string | undefined) =>
  res.status(400).json({ error: 'Validation Error', message: message ?? 'Invalid request' });

/**
 * GET /api/campaigns/:campaignId/gallery
 * The GM gets every picture and the folders in order (`folders`); a player
 * only the pictures shown to them, never a folder or the order, by when they
 * came to see each (utils/shownAt.ts).
 * Requires: Campaign membership (any role)
 */
router.get('/:campaignId/gallery', campaignMember, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId } = req.params;
    const userId = req.session.userId!;
    if (req.campaignMembership?.role === 'GM') {
      const pictures = await prisma.galleryPicture.findMany({ where: { campaignId }, orderBy: [{ folder: 'asc' }, { name: 'asc' }] });
      const folders = orderedGalleryFolders(pictures.map((p) => p.folder), await storedFolderOrder(campaignId));
      return res.json({ pictures: pictures.map(forGm), folders });
    }
    const pictures = await prisma.galleryPicture.findMany({
      where: { campaignId, OR: [{ shownToAll: true }, { shownTo: { has: userId } }] },
      omit: { shownAt: false },
    });
    const { joinedAt } = req.campaignMembership!;
    return res.json({ pictures: pictures.map((p) => forPlayer(p, userId, joinedAt)).sort(byShownAt) });
  } catch (error) {
    logger.error('Error listing the gallery', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to load the gallery.' });
  }
});

/**
 * POST /api/campaigns/:campaignId/gallery
 * File a map picture of this campaign in its gallery, shown to nobody yet.
 * Requires: Campaign GM role
 */
router.post('/:campaignId/gallery', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const parsed = AddGalleryPictureSchema.safeParse(req.body);
    if (!parsed.success) return invalid(res, parsed.error.issues[0]?.message);
    const { campaignId } = req.params;
    const { assetId, name, folder } = parsed.data;

    const asset = await prisma.asset.findUnique({ where: { id: assetId }, select: { type: true, scope: true, campaignId: true } });
    if (!asset || asset.type !== 'MAP' || asset.scope !== 'CAMPAIGN' || asset.campaignId !== campaignId) {
      return res.status(404).json({ error: 'Not Found', message: "Picture not found among this campaign's pictures" });
    }
    const existing = await prisma.galleryPicture.findUnique({ where: { campaignId_assetId: { campaignId, assetId } } });
    if (existing) {
      return res.status(409).json({ error: 'Conflict', message: 'This picture is already in the gallery' });
    }
    const picture = await prisma.galleryPicture.create({ data: { campaignId, assetId, name, folder: folder ?? '' } });
    await announce(campaignId, null, picture);
    return res.status(201).json({ picture: forGm(picture) });
  } catch (error) {
    logger.error('Error adding a picture to the gallery', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to add the picture.' });
  }
});

/**
 * PUT /api/campaigns/:campaignId/gallery/folders
 * The order of the gallery's folders: every folder name, in the order wanted.
 * Answers the folders as GET /gallery orders them: a folder no picture is in
 * is kept in the order but not listed, and one left out goes where its name
 * falls.
 * Requires: Campaign GM role
 */
router.put('/:campaignId/gallery/folders', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const parsed = GalleryFolderOrderSchema.safeParse(req.body ?? {});
    if (!parsed.success) return invalid(res, parsed.error.issues[0]?.message);
    const { campaignId } = req.params;
    const folders = [...new Set(parsed.data.folders)];
    await prisma.campaign.update({ where: { id: campaignId }, data: { galleryFolderOrder: folders }, select: { id: true } });
    const pictures = await prisma.galleryPicture.findMany({ where: { campaignId }, select: { folder: true } });
    await announce(campaignId, null, null);
    return res.json({ folders: orderedGalleryFolders(pictures.map((p) => p.folder), folders) });
  } catch (error) {
    logger.error('Error ordering gallery folders', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to order the folders.' });
  }
});

/**
 * PATCH /api/campaigns/:campaignId/gallery/folders/rename
 * Rename a folder: every picture in `from` moves to `to` in one transaction,
 * joining `to` if it already holds pictures. The folder keeps its place in
 * the order. Who sees each picture does not change.
 * Requires: Campaign GM role
 */
router.patch('/:campaignId/gallery/folders/rename', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const parsed = RenameGalleryFolderSchema.safeParse(req.body ?? {});
    if (!parsed.success) return invalid(res, parsed.error.issues[0]?.message);
    const { campaignId } = req.params;
    const { from, to } = parsed.data;
    const result = await prisma.$transaction(async (tx) => {
      const { count } = await tx.galleryPicture.updateMany({ where: { campaignId, folder: from }, data: { folder: to } });
      if (count === 0) return null;
      const campaign = await tx.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { galleryFolderOrder: true } });
      const stored = Array.isArray(campaign.galleryFolderOrder)
        ? campaign.galleryFolderOrder.filter((f): f is string => typeof f === 'string')
        : [];
      // `to` takes `from`'s place; where `to` was already ordered, it keeps its own.
      const order = stored.includes(to) ? stored.filter((f) => f !== from) : stored.map((f) => (f === from ? to : f));
      await tx.campaign.update({ where: { id: campaignId }, data: { galleryFolderOrder: order }, select: { id: true } });
      const pictures = await tx.galleryPicture.findMany({ where: { campaignId }, select: { folder: true } });
      return { moved: count, folders: orderedGalleryFolders(pictures.map((p) => p.folder), order) };
    });
    if (!result) return res.status(404).json({ error: 'Not Found', message: 'No picture is in that folder' });
    await announce(campaignId, null, null);
    return res.json(result);
  } catch (error) {
    logger.error('Error renaming a gallery folder', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to rename the folder.' });
  }
});

/**
 * PATCH /api/campaigns/:campaignId/gallery/:pictureId
 * Rename a picture, move it to another folder, or change who sees it.
 * `shownTo` names players of this campaign; anyone else is refused.
 * Requires: Campaign GM role
 */
router.patch('/:campaignId/gallery/:pictureId', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const parsed = UpdateGalleryPictureSchema.safeParse(req.body);
    if (!parsed.success) return invalid(res, parsed.error.issues[0]?.message);
    const { campaignId, pictureId } = req.params;
    const data = { ...parsed.data };
    if (data.shownTo) data.shownTo = [...new Set(data.shownTo)];

    // Who saw it, and since when, read and written as one step: two changes at once would otherwise lose a date.
    const changed = await inSerializableTransaction(async (tx) => {
      const before = await tx.galleryPicture.findFirst({ where: { id: pictureId, campaignId }, omit: { shownAt: false } });
      if (!before) return 'not-here';
      if (data.shownTo) {
        const players = await tx.campaignMembership.count({
          where: { campaignId, userId: { in: data.shownTo }, role: { not: 'GM' } },
        });
        if (players !== data.shownTo.length) return 'not-players';
      }
      const shownAt = shownAtAfter(before.shownAt, viewersOf(before), viewersOf({ ...before, ...data }), new Date());
      const after = await tx.galleryPicture.update({ where: { id: before.id }, data: { ...data, shownAt }, omit: { shownAt: false } });
      return { before, after };
    });
    if (changed === 'not-here') return res.status(404).json({ error: 'Not Found', message: 'Picture not found in this gallery' });
    if (changed === 'not-players') return invalid(res, 'A picture can only be shown to players of this campaign');
    await announce(campaignId, changed.before, changed.after);
    return res.json({ picture: forGm(changed.after) });
  } catch (error) {
    logger.error('Error changing a gallery picture', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to change the picture.' });
  }
});

/**
 * DELETE /api/campaigns/:campaignId/gallery/:pictureId
 * Take a picture out of the gallery. The picture itself stays in the
 * campaign's assets, hidden from players again.
 * Requires: Campaign GM role
 */
router.delete('/:campaignId/gallery/:pictureId', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, pictureId } = req.params;
    const removed = await inSerializableTransaction(async (tx) => {
      const picture = await tx.galleryPicture.findFirst({ where: { id: pictureId, campaignId } });
      if (picture) await tx.galleryPicture.delete({ where: { id: picture.id } });
      return picture;
    });
    if (!removed) return res.status(404).json({ error: 'Not Found', message: 'Picture not found in this gallery' });
    await announce(campaignId, removed, null);
    return res.json({ message: 'Picture removed from the gallery' });
  } catch (error) {
    logger.error('Error removing a gallery picture', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to remove the picture.' });
  }
});

export default router;
