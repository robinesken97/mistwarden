// Added for Mistwarden on 2026-12-25.
// ============================================
// A campaign's random tables, the DM's alone: nobody else is sent a table or
// its name. A roll is stored nowhere and sent over no socket: it exists in
// the route's answer, unless the DM shares it, which posts the rolled texts
// (no table name, no dice) as a chat message. Mounted under /api/campaigns.
// ============================================

import { Router, Response } from 'express';
import type { CampaignTable, Prisma } from '@prisma/client';
import { AuthenticatedRequest } from '../middleware/rbac';
import { campaignGM } from '../middleware/compose';
import { gmActionLimiter } from '../middleware/gmActionLimiter';
import { prisma } from '../config/database';
import { getSocketInstance } from '../websocket/utils';
import { sendChatMessage } from '../services/chat';
import { prepareRows, rollOnTables, totalRange, type StoredTable, type TableRow } from '../services/randomTables';
import { MAX_TABLES, RollTableSchema, TableSchema } from '../validators/randomTables';
import { MAX_CHAT_MESSAGE_LENGTH } from '../validators/chatLimits';
import { toJson } from '../utils/prisma-json';
import logger from '../utils/logger';

const router = Router();

const UpdateSchema = TableSchema.partial();

const stored = (t: CampaignTable): StoredTable => ({ id: t.id, name: t.name, die: t.die, rows: t.rows as unknown as TableRow[] });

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
  const named = [...new Set(rows.flatMap((row) => (row.tableId ? [row.tableId] : [])))];
  if (ownId && named.includes(ownId)) return 'A row cannot roll on its own table';
  if (named.length === 0) return null;
  const found = await tx.campaignTable.count({ where: { campaignId, id: { in: named } } });
  return found === named.length ? null : 'A row names a table that is not one of this campaign';
}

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
      if ((await tx.campaignTable.count({ where: { campaignId } })) >= MAX_TABLES) return `A campaign holds at most ${MAX_TABLES} tables`;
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
      const others = (await tx.campaignTable.findMany({ where: { campaignId } })).filter((t) => stored(t).rows.some((row) => row.tableId === tableId));
      for (const other of others) {
        const rows = stored(other).rows.map(({ tableId: named, ...row }) => (named && named !== tableId ? { ...row, tableId: named } : row));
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

/**
 * POST /api/campaigns/:campaignId/tables/:tableId/roll — roll on it. Body
 * { share? }. 200 { steps, truncated, shared, shareError? }: `share: true`
 * sends the table the rolled texts as a chat message of the GM's, under the
 * campaign's chat cooldown; a refused message leaves the roll answered.
 */
router.post('/:campaignId/tables/:tableId/roll', campaignGM, gmActionLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const parsed = RollTableSchema.safeParse(req.body ?? {});
    if (!parsed.success) return invalid(res, parsed.error.issues[0]?.message);
    const { campaignId, tableId } = req.params;
    const tables = new Map((await prisma.campaignTable.findMany({ where: { campaignId } })).map((t) => [t.id, stored(t)]));
    if (!tables.has(tableId)) return notFound(res);
    const result = rollOnTables(tables, tableId);
    if (!parsed.data.share) return res.json({ ...result, shared: false });
    const content = result.steps.map((step) => step.result).join('\n').slice(0, MAX_CHAT_MESSAGE_LENGTH);
    const outcome = await sendChatMessage(getSocketInstance(), { campaignId, userId: req.session.userId!, role: 'GM' }, { content, type: 'GM' });
    return res.json({ ...result, shared: outcome.ok, ...(!outcome.ok && { shareError: outcome.error }) });
  } catch (error) {
    return failed(res, error, 'roll on');
  }
});

export default router;
