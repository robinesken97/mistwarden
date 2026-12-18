// ============================================
// Campaign documents: rulebooks and handouts a GM shares with one table.
//
// Moved out of routes/campaigns.ts, which had grown to 38 endpoints. Mounted
// under /api/campaigns beside it; the paths are exactly what they were.
// ============================================

import { Router, Response } from 'express';
import { AuthenticatedRequest } from '../middleware/rbac';
import { campaignMember, campaignGM } from '../middleware/compose';
import { prisma } from '../config/database';
import { canReadAsset, mayChangeAsset } from '../services/permissions';
import { LinkDocumentSchema, UpdateDocumentLinkSchema } from '../validators/campaignDocuments';
import logger from '../utils/logger';

const router = Router();

/** Where a document with no folder of its own reads as filed (what was shared before folders existed). */
const DEFAULT_FOLDER = 'Handouts';
/** Where a document taken from the server's Library goes when added without a folder. */
const LIBRARY_FOLDER = 'Rules';

/**
 * GET /api/campaigns/:campaignId/documents
 * The documents of this campaign, each with `canEdit`: whether the caller may
 * rewrite it, by the rule the edit route applies (mayChangeAsset), so the page
 * offers Edit exactly when a save would be taken. Each also has its `folder`
 * and whether the GM keeps it `hidden` from the players.
 * Requires: Campaign membership (any role)
 *
 * SECURITY: a hidden document is left out of a player's list altogether, so
 * nothing, not even a count, tells a player it exists; the file is refused
 * to them as well (canReadAsset). The GM's list holds everything.
 */
router.get('/:campaignId/documents', campaignMember, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId } = req.params;
    const isGM = req.campaignMembership?.role === 'GM';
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
        orderBy: { createdAt: 'asc' },
        include: {
          asset: { select: assetFields },
          linkedBy: { select: { id: true, displayName: true } },
        },
      }),
      prisma.asset.findMany({
        where: { type: 'DOCUMENT', scope: 'CAMPAIGN', campaignId },
        orderBy: { createdAt: 'asc' },
        select: assetFields,
      }),
    ]);

    // The campaign's own documents have a link row only once the GM has filed
    // or hidden one; it is not a share (there is no link to remove).
    const linkOf = new Map(links.map((l) => [l.assetId, l]));
    const listed = [
      ...links.map((link) => ({
        ...link.asset,
        linkedAt: link.createdAt,
        linkedBy: link.linkedBy,
        folder: link.folder ?? DEFAULT_FOLDER,
        hidden: link.hidden,
        // Shared in from elsewhere: the GM can stop sharing it.
        shared: !(link.asset.scope === 'CAMPAIGN' && link.asset.campaignId === campaignId),
      })),
      ...own
        .filter((a) => !linkOf.has(a.id))
        .map((a) => ({
          ...a,
          linkedAt: a.createdAt,
          linkedBy: a.uploadedBy,
          folder: DEFAULT_FOLDER,
          hidden: false,
          // The campaign's own document: there is no link to remove.
          shared: false,
        })),
    ].filter((doc) => isGM || !doc.hidden);
    const userId = req.session.userId!;
    const isAdmin = req.session.platformRole === 'ADMIN';
    const documents = await Promise.all(
      listed.map(async ({ scope, campaignId: assetCampaignId, uploadedById, ...doc }) => ({
        ...doc,
        canEdit: await mayChangeAsset({ scope, campaignId: assetCampaignId, uploadedById }, userId, isAdmin),
      }))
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
    const { assetId, folder, hidden } = parsed.data;

    const asset = await prisma.asset.findUnique({
      where: { id: assetId },
      select: { id: true, type: true, scope: true, uploadedById: true, campaignId: true },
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

    const link = await prisma.campaignDocument.upsert({
      where: { campaignId_assetId: { campaignId, assetId } },
      create: {
        campaignId, assetId, linkedById: userId,
        // A document of the server's Library is a rulebook until the GM files it elsewhere.
        folder: folder ?? (asset.scope === 'GLOBAL' ? LIBRARY_FOLDER : null),
        ...(hidden ? { hidden } : {}),
      },
      // Already shared: nothing to change, and not an error worth surfacing.
      update: {},
    });

    return res.status(201).json({ link });
  } catch (error) {
    logger.error('Error linking document to campaign', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to share document.' });
  }
});

/**
 * PATCH /api/campaigns/:campaignId/documents/:assetId
 * File a document of this campaign in a folder, hide it from the players or
 * show it again. Requires: Campaign GM role
 *
 * The document must belong to the campaign: shared with it by link, or its
 * own (created or uploaded at CAMPAIGN scope for it), which gets a link row
 * here to hold the folder and the flag. Anything else is a 404.
 */
router.patch('/:campaignId/documents/:assetId', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const parsed = UpdateDocumentLinkSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validation Error', message: parsed.error.issues[0]?.message ?? 'Invalid request' });
    }
    const { campaignId, assetId } = req.params;
    const { folder, hidden } = parsed.data;

    const belongs = (await prisma.campaignDocument.count({ where: { campaignId, assetId } })) > 0
      || (await prisma.asset.count({ where: { id: assetId, type: 'DOCUMENT', scope: 'CAMPAIGN', campaignId } })) > 0;
    if (!belongs) {
      return res.status(404).json({ error: 'Not Found', message: 'That document is not in this campaign' });
    }

    const link = await prisma.campaignDocument.upsert({
      where: { campaignId_assetId: { campaignId, assetId } },
      create: { campaignId, assetId, linkedById: req.session.userId!, ...(folder !== undefined ? { folder } : {}), ...(hidden !== undefined ? { hidden } : {}) },
      update: { ...(folder !== undefined ? { folder } : {}), ...(hidden !== undefined ? { hidden } : {}) },
    });

    return res.status(200).json({ link: { id: link.id, folder: link.folder ?? DEFAULT_FOLDER, hidden: link.hidden } });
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
    // Not a campaign's own document, which has a link row only to hold its folder and flag: that goes with the asset.
    const { count } = await prisma.campaignDocument.deleteMany({
      where: { campaignId, assetId, asset: { NOT: { scope: 'CAMPAIGN', campaignId } } },
    });

    if (count === 0) {
      return res.status(404).json({ error: 'Not Found', message: 'That document is not shared with this campaign' });
    }

    return res.status(200).json({ message: 'Document unshared' });
  } catch (error) {
    logger.error('Error unlinking document from campaign', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to unshare document.' });
  }
});

export default router;
