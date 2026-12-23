// ============================================
// Campaign documents: rulebooks and handouts a GM shares with one table.
//
// Moved out of routes/campaigns.ts, which had grown to 38 endpoints. Mounted
// under /api/campaigns beside it; the paths are exactly what they were.
// ============================================

import { Router, Response } from 'express';
import type { Prisma } from '@prisma/client';
import { AuthenticatedRequest } from '../middleware/rbac';
import { campaignMember, campaignGM } from '../middleware/compose';
import { prisma } from '../config/database';
import { canReadAsset, documentsKeptAtHome, mayChangeAsset } from '../services/permissions';
import { LinkDocumentSchema, UpdateDocumentLinkSchema } from '../validators/campaignDocuments';
import { documentReaders, maySeeDocument, viewersToStore, type DocumentViewers } from '../utils/documentViewers';
import { inSerializableTransaction } from '../utils/serializable';
import { byShownAt, shownAtAfter, shownAtFor } from '../utils/shownAt';
import { broadcastToUser } from '../websocket/utils';
import logger from '../utils/logger';

const router = Router();

/** Where a document with no folder of its own reads as filed (what was shared before folders existed). */
const DEFAULT_FOLDER = 'Handouts';
/** Where a document taken from the server's Library goes when added without a folder. */
const LIBRARY_FOLDER = 'Rules';

/** What decides who sees a document of the campaign, and where they see it filed. */
type Filed = DocumentViewers & { folder: string | null };
/** How the campaign's own document stands while it has no link row. */
const UNFILED: Filed = { hidden: false, shownTo: [], folder: null };
/** Since when it is shown then: to everyone, from its upload on. */
const unfiledShownAt = (uploadedAt: Date) => ({ '*': uploadedAt.toISOString() });

/** Whether every id is a member of the campaign who is not its GM. Asked in the transaction that stores them, as one of them may be leaving. */
async function allPlayers(tx: Prisma.TransactionClient, campaignId: string, userIds: string[]): Promise<boolean> {
  if (userIds.length === 0) return true;
  return (await tx.campaignMembership.count({ where: { campaignId, userId: { in: userIds }, role: { not: 'GM' } } })) === userIds.length;
}

const notPlayers = (res: Response) =>
  res.status(400).json({ error: 'Validation Error', message: 'A document can only be shown to players of this campaign' });

/**
 * Tell the GM, and each member whose own list a change to one document
 * altered, to read the list again. Nobody else is told, and the event names
 * no document. `null` is not in the campaign. Never throws: the change is
 * already saved.
 */
async function announce(campaignId: string, assetId: string, before: Filed | null, after: Filed | null): Promise<void> {
  try {
    const members = await prisma.campaignMembership.findMany({ where: { campaignId }, select: { userId: true, role: true } });
    const keptAtHome = await documentsKeptAtHome([assetId], campaignId, members.map((member) => member.userId));
    for (const { userId, role } of members) {
      const isGM = role === 'GM';
      const folderSeen = (doc: Filed | null) => (doc && maySeeDocument(doc, userId, isGM) ? doc.folder ?? DEFAULT_FOLDER : null);
      if (isGM || (!keptAtHome(assetId, userId) && folderSeen(before) !== folderSeen(after))) broadcastToUser(userId, 'documents.changed', { campaignId });
    }
  } catch (error) {
    logger.warn('Document change not announced; the change stands', { err: error, campaignId });
  }
}

/**
 * GET /api/campaigns/:campaignId/documents
 * The documents of this campaign, each with `canEdit`: whether the caller may
 * rewrite it, by the rule the edit route applies (mayChangeAsset), so the page
 * offers Edit exactly when a save would be taken. Each also has its `folder`.
 * The GM's also say who sees them, as stored: `hidden` and `shownTo`.
 * Requires: Campaign membership (any role)
 *
 * SECURITY: a document kept from a player is left out of their list
 * altogether, so nothing, not even a count, tells them it exists; the file is
 * refused to them as well (canReadAsset). One shown to them by name reads as
 * any other (`hidden` false, no `shownTo`), so it does not say that others are
 * not shown it: the campaign's own document always carries its uploader, never
 * who made its link row, and a player is told one time alone, since when they
 * see it (`shownAt`, utils/shownAt.ts), which their order is by. A document of
 * another campaign that keeps it from this player is left out too. The GM's
 * list holds everything.
 */
router.get('/:campaignId/documents', campaignMember, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId } = req.params;
    const userId = req.session.userId!;
    const { role, joinedAt } = req.campaignMembership!;
    const isGM = role === 'GM';
    const viewers = ({ hidden, shownTo }: DocumentViewers) => (isGM ? { hidden, shownTo } : { hidden: false });
    const assetFields = {
      id: true,
      name: true,
      description: true,
      // How the document is shown: the server serves it by this name's
      // extension, set from what the file's bytes are.
      filename: true,
      originalName: true,
      mimeType: true,
      fileSize: true,
      createdAt: true,
      uploadedBy: { select: { id: true, displayName: true } },
      // For canEdit below; not sent.
      scope: true,
      campaignId: true,
      uploadedById: true,
    } as const;

    // Two ways a document can belong here, and the list has to show both or
    // it does not match what canReadAsset lets a member read: a document
    // shared into the campaign by link, and one created or uploaded at
    // CAMPAIGN scope for this campaign in the first place.
    const [links, own] = await Promise.all([
      prisma.campaignDocument.findMany({
        where: { campaignId },
        omit: { shownAt: false },
        include: {
          asset: { select: assetFields },
          linkedBy: { select: { id: true, displayName: true } },
        },
      }),
      prisma.asset.findMany({
        where: { type: 'DOCUMENT', scope: 'CAMPAIGN', campaignId },
        select: assetFields,
      }),
    ]);

    // The campaign's own documents have a link row only once the GM has filed
    // or hidden one; it is not a share (there is no link to remove).
    const linked = new Set(links.map((l) => l.assetId));
    const keptAtHome = await documentsKeptAtHome([...linked], campaignId, isGM ? [] : [userId]);
    const listed = [
      ...links.filter((link) => maySeeDocument(link, userId, isGM) && !keptAtHome(link.assetId, userId)),
      ...own.filter((asset) => !linked.has(asset.id)).map((asset) => ({ ...UNFILED, asset, createdAt: asset.createdAt, linkedBy: asset.uploadedBy, shownAt: unfiledShownAt(asset.createdAt) })),
    ]
      .map((link) => {
        // Shared in from elsewhere: the GM can stop sharing it.
        const shared = !(link.asset.scope === 'CAMPAIGN' && link.asset.campaignId === campaignId);
        return {
          id: link.asset.id,
          link,
          shared,
          linkedAt: shared ? link.createdAt : link.asset.createdAt,
          shownAt: shownAtFor(link.shownAt, userId, joinedAt),
        };
      })
      .sort(isGM ? (a, b) => a.linkedAt.getTime() - b.linkedAt.getTime() || (a.id < b.id ? -1 : 1) : byShownAt);
    const isAdmin = req.session.platformRole === 'ADMIN';
    const documents = await Promise.all(
      listed.map(async ({ link, shared, linkedAt, shownAt }) => {
        const { scope, campaignId: assetCampaignId, uploadedById, createdAt, ...asset } = link.asset;
        return {
          ...asset,
          ...(isGM ? { createdAt, linkedAt } : { shownAt }),
          linkedBy: shared ? link.linkedBy : link.asset.uploadedBy,
          folder: link.folder ?? DEFAULT_FOLDER,
          ...viewers(link),
          shared,
          canEdit: await mayChangeAsset({ scope, campaignId: assetCampaignId, uploadedById }, userId, isAdmin),
        };
      })
    );

    return res.status(200).json({ documents });
  } catch (error) {
    logger.error('Error listing campaign documents', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to list documents.' });
  }
});

/**
 * POST /api/campaigns/:campaignId/documents
 * Share a document with this campaign. Requires: Campaign GM role
 *
 * Two checks. The GM must be able to read the asset, or linking would be a way
 * to grant a whole table access to a stranger's private file from nothing but
 * its id. And reading is not enough: the document must be the GM's own, or
 * global. A document shared into a campaign is readable by its members, and a
 * member who runs another campaign could otherwise pass it on to a table the
 * uploader never chose. That holds for an admin too: an admin can read every
 * file, so an admin who runs a table could otherwise hand anyone's private
 * document to it.
 */
router.post('/:campaignId/documents', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const parsed = LinkDocumentSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Validation Error',
        message: parsed.error.issues[0]?.message ?? 'Invalid request',
      });
    }

    const { campaignId } = req.params;
    const userId = req.session.userId!;
    const { assetId, folder } = parsed.data;
    const viewers = viewersToStore(parsed.data);

    const asset = await prisma.asset.findUnique({
      where: { id: assetId },
      select: { id: true, type: true, scope: true, uploadedById: true, campaignId: true, createdAt: true },
    });

    // 404 for both a missing asset and one the caller may not read: the reply
    // must not confirm that a private id exists.
    if (!asset || asset.type !== 'DOCUMENT') {
      return res.status(404).json({ error: 'Not Found', message: 'Document not found' });
    }
    const isAdmin = req.session.platformRole === 'ADMIN';
    if (!(await canReadAsset(asset, userId, isAdmin))) {
      return res.status(404).json({ error: 'Not Found', message: 'Document not found' });
    }
    // 403 here, not 404: the caller can already read this one, so the id is no
    // secret from them, and the refusal should say what would be allowed.
    if (asset.scope !== 'GLOBAL' && asset.uploadedById !== userId) {
      return res.status(403).json({
        error: 'Forbidden',
        message: 'Only the person who uploaded a document can share it with a campaign',
      });
    }

    const own = asset.scope === 'CAMPAIGN' && asset.campaignId === campaignId;
    const readers = documentReaders({ ...UNFILED, ...viewers });
    const shared = await inSerializableTransaction(async (tx) => {
      if (!(await allPlayers(tx, campaignId, viewers.shownTo ?? []))) return null;
      const where = { campaignId_assetId: { campaignId, assetId } };
      const before = await tx.campaignDocument.findUnique({ where });
      const link = await tx.campaignDocument.upsert({
        where,
        create: {
          campaignId, assetId, linkedById: userId,
          // A document of the server's Library is a rulebook until the GM files it elsewhere.
          folder: folder ?? (asset.scope === 'GLOBAL' ? LIBRARY_FOLDER : null),
          ...viewers,
          shownAt: own ? shownAtAfter(unfiledShownAt(asset.createdAt), 'everyone', readers, new Date()) : shownAtAfter(null, [], readers, new Date()),
        },
        // Already shared: nothing to change, and not an error worth surfacing.
        update: {},
      });
      return { before, link };
    });
    if (!shared) return notPlayers(res);

    if (!shared.before) await announce(campaignId, assetId, own ? UNFILED : null, shared.link);
    return res.status(201).json({ link: shared.link });
  } catch (error) {
    logger.error('Error linking document to campaign', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to share document.' });
  }
});

/**
 * PATCH /api/campaigns/:campaignId/documents/:assetId
 * File a document of this campaign in a folder, or change who sees it: every
 * member, the players in `shownTo`, or nobody. Requires: Campaign GM role
 *
 * The document must belong to the campaign: shared with it by link, or its
 * own (created or uploaded at CAMPAIGN scope for it), which gets a link row
 * here to hold the folder and who sees it. Anything else is a 404.
 */
router.patch('/:campaignId/documents/:assetId', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const parsed = UpdateDocumentLinkSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validation Error', message: parsed.error.issues[0]?.message ?? 'Invalid request' });
    }
    const { campaignId, assetId } = req.params;
    const { folder } = parsed.data;
    const change = { ...(folder !== undefined ? { folder } : {}), ...viewersToStore(parsed.data) };

    const changed = await inSerializableTransaction(async (tx) => {
      const where = { campaignId_assetId: { campaignId, assetId } };
      const before = await tx.campaignDocument.findUnique({ where, omit: { shownAt: false } });
      const unfiled = before ? null : await tx.asset.findFirst({ where: { id: assetId, type: 'DOCUMENT', scope: 'CAMPAIGN', campaignId }, select: { createdAt: true } });
      if (!before && !unfiled) return 'not-here';
      if (!(await allPlayers(tx, campaignId, change.shownTo ?? []))) return 'not-players';
      const stood = before ?? UNFILED;
      const shownAt = shownAtAfter(unfiled ? unfiledShownAt(unfiled.createdAt) : before?.shownAt, documentReaders(stood), documentReaders({ ...stood, ...change }), new Date());
      const link = await tx.campaignDocument.upsert({
        where,
        create: { campaignId, assetId, linkedById: req.session.userId!, ...change, shownAt },
        update: { ...change, shownAt },
      });
      return { before, link };
    });
    if (changed === 'not-here') {
      return res.status(404).json({ error: 'Not Found', message: 'That document is not in this campaign' });
    }
    if (changed === 'not-players') return notPlayers(res);

    const { link } = changed;
    await announce(campaignId, assetId, changed.before ?? UNFILED, link);
    return res.status(200).json({ link: { id: link.id, folder: link.folder ?? DEFAULT_FOLDER, hidden: link.hidden, shownTo: link.shownTo } });
  } catch (error) {
    logger.error('Error updating campaign document', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to update document.' });
  }
});

/**
 * DELETE /api/campaigns/:campaignId/documents/:assetId
 * Stop sharing a document with this campaign. Requires: Campaign GM role
 *
 * The document itself is untouched; only the link goes.
 */
router.delete('/:campaignId/documents/:assetId', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, assetId } = req.params;
    // Not a campaign's own document, which has a link row only to hold its folder and who sees it: that goes with the asset.
    const removed = await inSerializableTransaction(async (tx) => {
      const link = await tx.campaignDocument.findFirst({ where: { campaignId, assetId, asset: { NOT: { scope: 'CAMPAIGN', campaignId } } } });
      if (link) await tx.campaignDocument.delete({ where: { id: link.id } });
      return link;
    });

    if (!removed) {
      return res.status(404).json({ error: 'Not Found', message: 'That document is not shared with this campaign' });
    }

    await announce(campaignId, assetId, removed, null);
    return res.status(200).json({ message: 'Document unshared' });
  } catch (error) {
    logger.error('Error unlinking document from campaign', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to unshare document.' });
  }
});

export default router;
