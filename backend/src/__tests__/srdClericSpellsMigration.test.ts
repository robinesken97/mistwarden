// Added for Mistwarden on 2027-01-01.
/**
 * The migration that takes the domains' spells off the cleric's list of the
 * SRD spells imported before the seed left them out (services/spellSeed.ts).
 * Run inside a transaction that is undone.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import path from 'path';
import { Client } from 'pg';
import { SRD_CLERIC_SPELLS } from '../services/spellSeed';

const SQL = fs.readFileSync(path.resolve(__dirname, '../../prisma/migrations/20270101130000_srd_cleric_spell_list/migration.sql'), 'utf8');

it('keeps the list the seed knows', () => {
  const named = [...SQL.slice(SQL.indexOf('NOT IN')).matchAll(/'((?:[^']|'')+)'/g)].map((m) => m[1].replace(/''/g, "'"));
  expect(named).toEqual(SRD_CLERIC_SPELLS.map((n) => n.toLowerCase()));
});

it('takes the cleric off imported SRD spells alone, leaves none without a class, and changes nothing the second time', async () => {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query('BEGIN');
    const rows = [
      ['a', 'Burning Hands', 'srd', ['Cleric', 'Sorcerer', 'Wizard'], ['Sorcerer', 'Wizard']],
      ['b', "Heroes' Feast", 'srd', ['Cleric', 'Druid'], ['Cleric', 'Druid']],
      ['c', 'Burning Hands', 'custom:mine', ['Cleric'], ['Cleric']],
      // No other class named, whatever its name: kept, never an empty list.
      ['d', 'Heroes’ Feast', 'srd', ['Cleric'], ['Cleric']],
    ] as const;
    for (const [id, name, source, classes] of rows) {
      await client.query(
        `INSERT INTO "SpellTemplate" (id, name, "gameSystem", source, level, school, "castingTime", range, components, duration, description, classes, "updatedAt")
         VALUES ($1, $2, 'FIFTH_EDITION', $3, 1, 'Evocation', '1 action', 'Self', 'V', 'Instantaneous', 'x', $4, now())`,
        [`cleric-migration-${id}`, name, source, classes]);
    }
    for (let run = 0; run < 2; run += 1) {
      await client.query(SQL);
      const { rows: after } = await client.query(`SELECT classes FROM "SpellTemplate" WHERE id LIKE 'cleric-migration-%' ORDER BY id`);
      expect(after.map((r: { classes: string[] }) => r.classes)).toEqual(rows.map((r) => r[4]));
    }
  } finally {
    await client.query('ROLLBACK');
    await client.end();
  }
});
