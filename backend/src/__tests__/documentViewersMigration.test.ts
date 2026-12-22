// Added for Mistwarden on 2026-12-22.
/**
 * The migration that adds the players a hidden document is shown to: every
 * row from before keeps who sees it, with an empty list.
 *
 * Run on a temporary table of the same name, which PostgreSQL finds before
 * the real one, so no other test waits for a lock on it.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import path from 'path';
import { Client } from 'pg';

const MIGRATIONS = path.resolve(__dirname, '../../prisma/migrations');
const name = fs.readdirSync(MIGRATIONS).find((entry) => entry.endsWith('_document_viewers'));
if (!name) throw new Error('no migration ending in _document_viewers');
const SQL = fs.readFileSync(path.join(MIGRATIONS, name, 'migration.sql'), 'utf8');

it('leaves who sees each document as it was, and gives a new row an empty list', async () => {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query('CREATE TEMP TABLE "CampaignDocument" (id TEXT, folder TEXT, hidden BOOLEAN NOT NULL DEFAULT false)');
    await client.query(`INSERT INTO "CampaignDocument" VALUES ('open', NULL, false), ('hidden', 'Rules', true)`);
    await client.query(SQL);
    await client.query(`INSERT INTO "CampaignDocument" (id) VALUES ('new')`);
    expect((await client.query('SELECT * FROM "CampaignDocument" ORDER BY id')).rows).toEqual([
      { id: 'hidden', folder: 'Rules', hidden: true, shownTo: [] },
      { id: 'new', folder: null, hidden: false, shownTo: [] },
      { id: 'open', folder: null, hidden: false, shownTo: [] },
    ]);
  } finally {
    await client.end();
  }
});
