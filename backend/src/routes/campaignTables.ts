// Added for Mistwarden on 2026-12-25.
// ============================================
// A campaign's random tables, the DM's alone: nobody else is sent a table or
// its name. A roll is stored nowhere and sent over no socket: it exists in
// the route's answer, unless the DM shares it, which posts the rolled texts
// (no table name, no dice) as a chat message. Mounted under /api/campaigns.
// ============================================

import { Router, Response } from 'express';
import type { CampaignTable, LibraryTable, Prisma } from '@prisma/client';
import { AuthenticatedRequest } from '../middleware/rbac';
import { campaignGM } from '../middleware/compose';
import { gmActionLimiter } from '../middleware/gmActionLimiter';
import { prisma } from '../config/database';
import { rollForGm } from '../services/libraryTables';
import { applyResult } from '../services/tableResults';
import { getSocketInstance } from '../websocket/utils';
import { mapTableIds, prepareRows, tableIds, TableLimitError, totalRange, type StoredTable, type TableRow } from '../services/randomTables';
import { ApplyResultSchema, MAX_TABLES, RollTableSchema, TableSchema } from '../validators/randomTables';
import { toJson } from '../utils/prisma-json';
import logger from '../utils/logger';

const router = Router();

const UpdateSchema = TableSchema.partial();

const stored = (t: CampaignTable): StoredTable => ({ id: t.id, name: t.name, die: t.die, rows: t.rows as unknown as TableRow[] });

const FULL = `A campaign holds at most ${MAX_TABLES} tables`;

const view = (t: CampaignTable) => {
  const range = totalRange(t.die);
  return { ...stored(t), ...(range.ok && { min: range.min, max: range.max }) };
};

const invalid = (res: Response, message: string | undefined) =>
  res.status(400).json({ error: 'Validation Error', message: message ?? 'Invalid table' });

const notFound = (res: Response) => res.status(404).json({ error: 'Not Found', message: 'Table not found' });

const failed = (res: Response, error: unknown, what: string) => {
  logger.error(`Error: ${what} a random table`, { err: error });
  return res.status(500).json({ error: 'Internal Server Error', message: `Failed to ${what} the table.` });
};

/**
 * Every write of the campaign's tables, one after another under the campaign's
 * row lock: what a write reads stays true until it has written.
 */
const writing = <T>(campaignId: string, write: (tx: Prisma.TransactionClient) => Promise<T>) =>
  prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Campaign" WHERE id = ${campaignId} FOR UPDATE`;
    return write(tx);
  });

/** Whether every row names no table, or another table of this campaign. */
async function nestedTablesError(tx: Prisma.TransactionClient, campaignId: string, rows: readonly TableRow[], ownId?: string): Promise<string | null> {
  const named = [...new Set(tableIds(rows))];
  if (ownId && named.includes(ownId)) return 'A row cannot roll on its own table';
  if (named.length === 0) return null;
  const found = await tx.campaignTable.count({ where: { campaignId, id: { in: named } } });
  return found === named.length ? null : 'A row names a table that is not one of this campaign';
}

/** A library table's rows as a new table of the campaign, or why not (routes/campaignLibraryTables.ts). Its references to library tables stay. */
export const copyIntoCampaign = async (campaignId: string, { name, die, rows }: LibraryTable) => {
  const made = await writing(campaignId, async (tx) => ((await tx.campaignTable.count({ where: { campaignId } })) >= MAX_TABLES
    ? FULL : tx.campaignTable.create({ data: { campaignId, name, die, rows: toJson(rows) } })));
  return typeof made === 'string' ? made : view(made);
};

/** GET /api/campaigns/:campaignId/tables — the campaign's tables, oldest first (GM only). */
router.get('/:campaignId/tables', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const tables = await prisma.campaignTable.findMany({ where: { campaignId: req.params.campaignId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    return res.json({ tables: tables.map(view) });
  } catch (error) {
    return failed(res, error, 'load');
  }
});

/** POST /api/campaigns/:campaignId/tables — make a table. Body { name, die, rows }. */
router.post('/:campaignId/tables', campaignGM, gmActionLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const parsed = TableSchema.safeParse(req.body);
    if (!parsed.success) return invalid(res, parsed.error.issues[0]?.message);
    const { campaignId } = req.params;
    const { name, die } = parsed.data;
    const prepared = prepareRows(die, parsed.data.rows);
    if (!prepared.ok) return invalid(res, prepared.error);
    const created = await writing(campaignId, async (tx) => {
      if ((await tx.campaignTable.count({ where: { campaignId } })) >= MAX_TABLES) return FULL;
      return (await nestedTablesError(tx, campaignId, prepared.rows)) ?? tx.campaignTable.create({ data: { campaignId, name, die, rows: toJson(prepared.rows) } });
    });
    if (typeof created === 'string') return invalid(res, created);
    return res.status(201).json({ table: view(created) });
  } catch (error) {
    return failed(res, error, 'create');
  }
});

/** PATCH /api/campaigns/:campaignId/tables/:tableId — change any of name, die and rows; the die and rows are checked together. */
router.patch('/:campaignId/tables/:tableId', campaignGM, gmActionLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const parsed = UpdateSchema.safeParse(req.body);
    if (!parsed.success) return invalid(res, parsed.error.issues[0]?.message);
    const { campaignId, tableId } = req.params;
    const updated = await writing(campaignId, async (tx) => {
      const existing = await tx.campaignTable.findFirst({ where: { id: tableId, campaignId } });
      if (!existing) return null;
      const name = parsed.data.name ?? existing.name;
      const die = parsed.data.die ?? existing.die;
      const prepared = prepareRows(die, parsed.data.rows ?? stored(existing).rows);
      if (!prepared.ok) return prepared.error;
      const nested = parsed.data.rows ? await nestedTablesError(tx, campaignId, prepared.rows, tableId) : null;
      // All three, so the stored die and rows are always a pair that was checked.
      return nested ?? tx.campaignTable.update({ where: { id: tableId }, data: { name, die, rows: toJson(prepared.rows) } });
    });
    if (updated === null) return notFound(res);
    if (typeof updated === 'string') return invalid(res, updated);
    return res.json({ table: view(updated) });
  } catch (error) {
    return failed(res, error, 'update');
  }
});

/** DELETE /api/campaigns/:campaignId/tables/:tableId — delete it; rows of other tables that rolled on it keep their text and roll on nothing. */
router.delete('/:campaignId/tables/:tableId', campaignGM, gmActionLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, tableId } = req.params;
    const deleted = await writing(campaignId, async (tx) => {
      const { count } = await tx.campaignTable.deleteMany({ where: { id: tableId, campaignId } });
      if (count === 0) return false;
      const others = (await tx.campaignTable.findMany({ where: { campaignId } })).filter((t) => tableIds(stored(t).rows).includes(tableId));
      for (const other of others) {
        const rows = mapTableIds(stored(other).rows, (named) => (named === tableId ? undefined : named));
        await tx.campaignTable.update({ where: { id: other.id }, data: { rows: toJson(rows) } });
      }
      return true;
    });
    if (!deleted) return notFound(res);
    return res.status(204).end();
  } catch (error) {
    return failed(res, error, 'delete');
  }
});

/** POST /api/campaigns/:campaignId/tables/apply — put a result's damage, healing and effects on creatures. Body { requestId, targets, damage?, healing?, effects? }; 200 { applied }. */
router.post('/:campaignId/tables/apply', campaignGM, gmActionLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const parsed = ApplyResultSchema.safeParse(req.body);
    if (!parsed.success) return invalid(res, parsed.error.issues[0]?.message);
    const done = await applyResult(getSocketInstance(), { campaignId: req.params.campaignId, userId: req.session.userId! }, parsed.data);
    return done.ok ? res.json({ applied: done.applied }) : invalid(res, done.error);
  } catch (error) {
    return failed(res, error, 'apply the result of');
  }
});

/**
 * POST /api/campaigns/:campaignId/tables/:tableId/roll — roll on it. Body
 * { share?, targets?, requestId? }. 200 { rollId, steps, truncated, coins?, items?, creatures?, missing?,
 * damage?, healing?, effects?, applied?, applyError?, shared, shareError? }; 400 where the result would pass a limit. `share: true`
 * sends the table the rolled texts as a chat message of the GM's, under the
 * campaign's chat cooldown; a refused message leaves the roll answered.
 */
router.post('/:campaignId/tables/:tableId/roll', campaignGM, gmActionLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const parsed = RollTableSchema.safeParse(req.body ?? {});
    if (!parsed.success) return invalid(res, parsed.error.issues[0]?.message);
    const { campaignId, tableId } = req.params;
    const tables = new Map((await prisma.campaignTable.findMany({ where: { campaignId } })).map((t) => [t.id, stored(t)]));
    const table = tables.get(tableId);
    if (!table) return notFound(res);
    return res.json(await rollForGm(campaignId, req.session.userId!, table, tables, parsed.data.share === true, parsed.data.targets, parsed.data.requestId));
  } catch (error) {
    if (error instanceof TableLimitError) return invalid(res, error.message);
    return failed(res, error, 'roll on');
  }
});

export default router;
