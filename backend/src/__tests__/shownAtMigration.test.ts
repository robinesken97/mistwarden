// Added for Mistwarden on 2026-12-23.
/**
 * The migration that adds since when each reader sees a picture, a document
 * or a shared note: a row from before gets no date, whoever sees it.
 *
 * Run on temporary tables of the same names, as documentViewersMigration.test.ts.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import path from 'path';
import { Client } from 'pg';

const MIGRATIONS = path.resolve(__dirname, '../../prisma/migrations');
const name = fs.readdirSync(MIGRATIONS).find((entry) => entry.endsWith('_shown_at'));
if (!name) throw new Error('no migration ending in _shown_at');
const SQL = fs.readFileSync(path.join(MIGRATIONS, name, 'migration.sql'), 'utf8');

it('gives what was shown before no date', async () => {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    for (const table of ['GalleryPicture', 'CampaignDocument', 'PersonalNote']) {
      await client.query(`CREATE TEMP TABLE "${table}" (id TEXT, "updatedAt" TIMESTAMP(3) DEFAULT now())`);
      await client.query(`INSERT INTO "${table}" VALUES ('old')`);
    }
    await client.query(SQL);
    expect((await client.query('SELECT "shownAt" FROM "GalleryPicture"')).rows).toEqual([{ shownAt: null }]);
    expect((await client.query('SELECT "shownAt" FROM "CampaignDocument"')).rows).toEqual([{ shownAt: null }]);
    expect((await client.query('SELECT "sharedAt" FROM "PersonalNote"')).rows).toEqual([{ sharedAt: null }]);
  } finally {
    await client.end();
  }
});
