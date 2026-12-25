// Added for Mistwarden on 2026-12-25.
// A random table as the DM writes it (routes/campaignTables.ts) and an archive
// carries it. Whether the rows cover the die is checked by
// services/randomTables.ts.

import { z } from 'zod';

export const MAX_TABLES = 100;
export const MAX_TABLE_ROWS = 100;
export const MAX_TABLE_NAME = 80;
export const MAX_ROW_TEXT = 300;
/** The furthest from 0 a row's bound, a weight or a die's total may be. */
export const MAX_ROW_BOUND = 10_000;

const bound = z
  .int({ error: 'from and to must be whole numbers' })
  .min(-MAX_ROW_BOUND, { error: `from and to are at least -${MAX_ROW_BOUND}` })
  .max(MAX_ROW_BOUND, { error: `from and to are at most ${MAX_ROW_BOUND}` });

/** A row with its range (`from`, `to`), or with a `weight` the server turns into one. */
export const TableRowSchema = z.object({
  from: bound.optional(),
  to: bound.optional(),
  weight: z.int({ error: 'weight must be a whole number' }).min(1, { error: 'weight is at least 1' }).max(MAX_ROW_BOUND, { error: `weight is at most ${MAX_ROW_BOUND}` }).optional(),
  text: z.string({ error: 'Every row needs a text' }).trim().min(1, { error: 'Every row needs a text' }).max(MAX_ROW_TEXT, { error: `A row's text is at most ${MAX_ROW_TEXT} characters` }),
  tableId: z.string({ error: 'tableId must be a table id' }).min(1, { error: 'tableId must be a table id' }).max(100, { error: 'tableId must be a table id' }).nullable().optional(),
}, { error: 'Each row is { from, to, text, tableId? } or { weight, text, tableId? }' });

export const TableSchema = z.object({
  name: z.string({ error: 'name is required' }).trim().min(1, { error: 'Give the table a name' }).max(MAX_TABLE_NAME, { error: `A table name is at most ${MAX_TABLE_NAME} characters` }),
  die: z.string({ error: 'die is required' }).trim().min(1, { error: 'die is required' }).max(50, { error: 'A die expression is at most 50 characters' }),
  rows: z.array(TableRowSchema, { error: 'rows must be a list' }).min(1, { error: 'Give the table at least one row' }).max(MAX_TABLE_ROWS, { error: `A table has at most ${MAX_TABLE_ROWS} rows` }),
}, { error: 'A table is { name, die, rows }' });

export const RollTableSchema = z.object({
  share: z.boolean({ error: 'share must be true or false' }).optional(),
});
