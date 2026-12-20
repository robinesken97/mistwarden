// Added for Mistwarden on 2026-12-20.
/**
 * The migration that moves the instance's default theme and each user's own
 * theme off the thirteen retired presets (four themes instead of seventeen).
 * Run against rows as an older version left them, inside a transaction that
 * is undone afterwards, and run a second time to show it changes nothing more.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import path from 'path';
import { Client } from 'pg';
import { RETIRED_THEME_IDS } from '../validators/appearance';

const MIGRATIONS = path.resolve(__dirname, '../../prisma/migrations');
const name = fs.readdirSync(MIGRATIONS).find((entry) => entry.endsWith('_retired_themes'));
if (!name) throw new Error('no migration ending in _retired_themes');
const SQL = fs.readFileSync(path.join(MIGRATIONS, name, 'migration.sql'), 'utf8');

let client: Client;

beforeAll(async () => {
  if (!process.env.DATABASE_URL) throw new Error('This test needs DATABASE_URL');
  client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
});

afterAll(async () => {
  await client.end();
});

/** Runs `body` in a transaction that is rolled back, so the test database keeps nothing. */
async function undone(body: () => Promise<void>): Promise<void> {
  await client.query('BEGIN');
  try {
    await body();
  } finally {
    await client.query('ROLLBACK');
  }
}

/** Both statements of the migration, twice: the second run must change nothing. */
async function migrateTwice(check: () => Promise<void>): Promise<void> {
  await client.query(SQL);
  await check();
  await client.query(SQL);
  await check();
}

let n = 0;
async function addUser(preferences: unknown): Promise<string> {
  n += 1;
  const id = `retired-themes-${process.pid}-${n}`;
  await client.query(
    `INSERT INTO "User" (id, email, "passwordHash", "displayName", preferences, "updatedAt") VALUES ($1, $2, 'x', $1, $3, NOW())`,
    [id, `${id}@test.invalid`, preferences === null ? null : JSON.stringify(preferences)]
  );
  return id;
}
const preferencesOf = async (id: string) => (await client.query(`SELECT preferences FROM "User" WHERE id = $1`, [id])).rows[0].preferences;

describe('the retired_themes migration', () => {
  it('holds the table the server reads a retired theme by', () => {
    // Each of its two statements lists every pair, and nothing else.
    const lists = [...SQL.matchAll(/FROM \(VALUES\n([\s\S]*?)\n\) AS r\(old_id, new_id\)/g)].map((m) =>
      Object.fromEntries([...m[1].matchAll(/\('([^']+)', '([^']+)'\)/g)].map((p) => [p[1], p[2]]))
    );
    expect(lists).toHaveLength(2);
    for (const list of lists) expect(list).toEqual(RETIRED_THEME_IDS);
  });

  it.each(Object.entries(RETIRED_THEME_IDS))("gives the instance's default %s as %s", async (retired, successor) => {
    await undone(async () => {
      const { rows } = await client.query(`INSERT INTO "SystemSettings" (id, "themeId", "updatedAt") VALUES (gen_random_uuid(), $1, NOW()) RETURNING id`, [retired]);
      const themeOf = async () => (await client.query(`SELECT "themeId" FROM "SystemSettings" WHERE id = $1`, [rows[0].id])).rows[0].themeId;
      await migrateTwice(async () => expect(await themeOf()).toBe(successor));
    });
  });

  it.each(['mistwarden', 'midnight-court', 'custom', 'no-such-theme'])("leaves the instance's default %s as it is", async (themeId) => {
    await undone(async () => {
      const { rows } = await client.query(`INSERT INTO "SystemSettings" (id, "themeId", "updatedAt") VALUES (gen_random_uuid(), $1, NOW()) RETURNING id`, [themeId]);
      const themeOf = async () => (await client.query(`SELECT "themeId" FROM "SystemSettings" WHERE id = $1`, [rows[0].id])).rows[0].themeId;
      await migrateTwice(async () => expect(await themeOf()).toBe(themeId));
    });
  });

  it("changes a user's themeId and nothing else in the preferences", async () => {
    await undone(async () => {
      const colours = { primary: '#112233', accent: '#445566', background: '#FAF6EC', text: '#3A2E26' };
      const ids = {
        dark: await addUser({ themeId: 'shadow-realm', fontId: 'gothic' }),
        light: await addUser({ themeId: 'parchment-classic', fontId: 'medieval', customThemeColors: colours, other: { themeId: 'ocean-depths' } }),
        deep: await addUser({ themeId: 'deep-dungeon' }),
        custom: await addUser({ themeId: 'custom', customThemeColors: colours }),
        current: await addUser({ themeId: 'slate-modern', fontId: 'clean' }),
        unknown: await addUser({ themeId: 'no-such-theme' }),
        fontOnly: await addUser({ fontId: 'elegant' }),
        none: await addUser(null),
        notObject: await addUser(['ocean-depths']),
      };
      await migrateTwice(async () => {
        expect(await preferencesOf(ids.dark)).toEqual({ themeId: 'mistwarden', fontId: 'gothic' });
        expect(await preferencesOf(ids.light)).toEqual({ themeId: 'cozy-default', fontId: 'medieval', customThemeColors: colours, other: { themeId: 'ocean-depths' } });
        expect(await preferencesOf(ids.deep)).toEqual({ themeId: 'midnight-court' });
        expect(await preferencesOf(ids.custom)).toEqual({ themeId: 'custom', customThemeColors: colours });
        expect(await preferencesOf(ids.current)).toEqual({ themeId: 'slate-modern', fontId: 'clean' });
        expect(await preferencesOf(ids.unknown)).toEqual({ themeId: 'no-such-theme' });
        expect(await preferencesOf(ids.fontOnly)).toEqual({ fontId: 'elegant' });
        expect(await preferencesOf(ids.none)).toBeNull();
        expect(await preferencesOf(ids.notObject)).toEqual(['ocean-depths']);
      });
    });
  });
});
