// Added for Mistwarden on 2027-01-01.
/**
 * The migration that moves a campaign's weather onto the scene it shows: each old effect becomes the nearest new kind there, the
 * campaign's key goes, and the rest of its settings and every other scene stay as they were.
 *
 * Run on temporary tables of the same names, as shownAtMigration.test.ts.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import path from 'path';
import { Client } from 'pg';
import { WeatherSchema, readShelteredAreas } from '../utils/weather';

const MIGRATIONS = path.resolve(__dirname, '../../prisma/migrations');
const name = fs.readdirSync(MIGRATIONS).find((entry) => entry.endsWith('_scene_weather'));
if (!name) throw new Error('no migration ending in _scene_weather');
const SQL = fs.readFileSync(path.join(MIGRATIONS, name, 'migration.sql'), 'utf8');

const named = (kind: string) => ({ kind, wind: 0.5, direction: 180, density: 0.5 });
const CASES: Array<[effect: unknown, becomes: unknown]> = [
  ...['rain', 'mist', 'leaves', 'sparkles', 'snow'].map((kind): [unknown, unknown] => [kind, named(kind)]),
  ['wind', { kind: 'leaves', wind: 1, direction: 90, density: 0.5 }],
  ['lava', null],
  [null, null],
];

it('puts a campaign\'s effect onto its current scene as the nearest kind, and takes the key away', async () => {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query('CREATE TEMP TABLE "Map" (id TEXT, "campaignId" TEXT)');
    await client.query('CREATE TEMP TABLE "Campaign" (id TEXT, "currentMapId" TEXT, "vibeSettings" JSONB)');
    await client.query('CREATE TEMP TABLE "MapExploration" (id TEXT)');
    await client.query('CREATE TEMP TABLE "AtmosphereMood" (id TEXT, effect TEXT)');
    for (const [i, [effect]] of CASES.entries()) {
      await client.query('INSERT INTO "Map" VALUES ($1, $2), ($3, $2)', [`current-${i}`, `c${i}`, `other-${i}`]);
      await client.query('INSERT INTO "Campaign" VALUES ($1, $2, $3)', [`c${i}`, `current-${i}`, JSON.stringify({ enabled: true, atmosphereEffect: effect })]);
    }
    await client.query(`INSERT INTO "Campaign" VALUES ('no-scene', NULL, '{"atmosphereEffect":"rain"}'), ('text', NULL, '"odd"')`);
    await client.query(`INSERT INTO "AtmosphereMood" VALUES ('a', 'wind'), ('b', 'rain'), ('c', NULL)`);
    await client.query(SQL);

    for (const [i, [, becomes]] of CASES.entries()) {
      const { rows: [row] } = await client.query('SELECT weather, "shelteredAreas" FROM "Map" WHERE id = $1', [`current-${i}`]);
      expect(row).toEqual({ weather: becomes, shelteredAreas: [] });
      if (becomes) expect(WeatherSchema.safeParse(row.weather).success).toBe(true);
      expect(readShelteredAreas(row.shelteredAreas)).toEqual([]);
    }
    expect((await client.query(`SELECT id FROM "Map" WHERE id LIKE 'other-%' AND weather IS NOT NULL`)).rows).toEqual([]);
    expect((await client.query(`SELECT DISTINCT "vibeSettings" FROM "Campaign" WHERE id LIKE 'c%'`)).rows).toEqual([{ vibeSettings: { enabled: true } }]);
    expect((await client.query(`SELECT "vibeSettings" FROM "Campaign" WHERE id IN ('no-scene', 'text') ORDER BY id`)).rows).toEqual([{ vibeSettings: {} }, { vibeSettings: 'odd' }]);
    expect((await client.query('SELECT effect FROM "AtmosphereMood" ORDER BY id')).rows).toEqual([{ effect: 'leaves' }, { effect: 'rain' }, { effect: null }]);
  } finally {
    await client.end();
  }
});
