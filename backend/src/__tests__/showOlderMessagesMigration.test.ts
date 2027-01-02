// Added for Mistwarden on 2027-01-01.
/**
 * The migration that adds `Campaign.showOlderMessages`: on for the campaigns that exist, so their members go on reading what
 * they read, and off for one made after it. Run on a temporary table, as sceneWeatherMigration.test.ts.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import path from 'path';
import { Client } from 'pg';

const MIGRATIONS = path.resolve(__dirname, '../../prisma/migrations');
const SQL = fs.readFileSync(path.join(MIGRATIONS, fs.readdirSync(MIGRATIONS).find((entry) => entry.endsWith('_show_older_messages'))!, 'migration.sql'), 'utf8');

it('is on for a campaign from before it and off for a new one', async () => {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query('CREATE TEMP TABLE "Campaign" (id TEXT)');
    await client.query(`INSERT INTO "Campaign" VALUES ('old')`);
    await client.query(SQL);
    await client.query(`INSERT INTO "Campaign" (id) VALUES ('new')`);
    expect((await client.query('SELECT id, "showOlderMessages" AS shown FROM "Campaign" ORDER BY id')).rows).toEqual([{ id: 'new', shown: false }, { id: 'old', shown: true }]);
  } finally {
    await client.end();
  }
});
