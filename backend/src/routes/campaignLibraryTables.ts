// Added for Mistwarden on 2026-12-26.
// ============================================
// The instance's library tables as a campaign's DM uses them: read, rolled,
// copied into the campaign (services/libraryTables.ts). The DM's alone, as the
// campaign's own tables are (routes/campaignTables.ts). Mounted at
// /api/campaigns/:campaignId/library-tables.
// ============================================

import { Router, Response } from 'express';
import type { LibraryTable } from '@prisma/client';
import { AuthenticatedRequest } from '../middleware/rbac';
import { campaignGM } from '../middleware/compose';
import { gmActionLimiter } from '../middleware/gmActionLimiter';
import { libraryTable, libraryTableView, listLibraryTables, rollLibraryTable } from '../services/libraryTables';
import { libraryReader } from '../services/libraryText';
import { TableLimitError } from '../services/randomTables';
import { RollTableSchema } from '../validators/randomTables';
import { copyIntoCampaign } from './campaignTables';
import logger from '../utils/logger';

const router = Router({ mergeParams: true });

const invalid = (res: Response, message: string) => res.status(400).json({ error: 'Validation Error', message });

/** A route on the one table its address names. */
const onTable = (what: string, work: (req: AuthenticatedRequest, res: Response, table: LibraryTable) => Promise<Response>) =>
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const table = await libraryTable(req.params.campaignId, libraryReader(req), { source: req.params.source, key: req.params.key });
      if (!table) return res.status(404).json({ error: 'Not Found', message: 'Table not found' });
      return await work(req, res, table);
    } catch (error) {
      if (error instanceof TableLimitError) return invalid(res, error.message);
      logger.error(`Error: ${what} a library table`, { err: error });
      return res.status(500).json({ error: 'Internal Server Error', message: `Failed to ${what} the table.` });
    }
  };

/** GET …/library-tables: the tables of the sources the campaign lists, without their rows. */
router.get('/', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    return res.json({ tables: await listLibraryTables(req.params.campaignId, libraryReader(req)) });
  } catch (error) {
    logger.error('Error listing the library tables', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to load the tables.' });
  }
});

/** GET …/library-tables/:source/:key: one table with its rows. */
router.get('/:source/:key', campaignGM, onTable('load', async (_req, res, table) => res.json({ table: libraryTableView(table) })));

/** POST …/library-tables/:source/:key/roll: as a campaign table's roll. Body { share?, targets?, requestId? }. */
router.post('/:source/:key/roll', campaignGM, gmActionLimiter, onTable('roll on', async (req, res, table) => {
  const parsed = RollTableSchema.safeParse(req.body ?? {});
  if (!parsed.success) return invalid(res, parsed.error.issues[0]?.message ?? 'Invalid request');
  return res.json(await rollLibraryTable(req.params.campaignId, req.session.userId!, table, parsed.data.share === true, parsed.data.targets, parsed.data.requestId));
}));

/** POST …/library-tables/:source/:key/copy: a campaign table of its own with the same rows. */
router.post('/:source/:key/copy', campaignGM, gmActionLimiter, onTable('copy', async (req, res, table) => {
  const made = await copyIntoCampaign(req.params.campaignId, table);
  return typeof made === 'string' ? invalid(res, made) : res.status(201).json({ table: made });
}));

export default router;
