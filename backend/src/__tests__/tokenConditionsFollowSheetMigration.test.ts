// Added for Mistwarden on 2026-12-05.
/**
 * The migration that brings a coupled token's conditions and its sheet's
 * together once (utils/sheetConditions.ts), losing nothing: each sheet takes
 * the listed conditions its coupled tokens carry, then each coupled token
 * the listed conditions its sheet records. A token not coupled (another
 * campaign's character, a Fantasy d20 one, none) is left as it was.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import path from 'path';
import { Client } from 'pg';
import { prisma as appPrisma } from '../config/database';
import { prisma } from './helpers/db';

jest.setTimeout(120000);

const MIGRATIONS = path.resolve(__dirname, '../../prisma/migrations');
const ALL = fs.readdirSync(MIGRATIONS, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort();
const MIGRATION = ALL.find((name) => name.endsWith('_token_conditions_follow_sheet'));
const SCHEMA = 'token_conditions_sheet_migration_test';

let client: Client;
const sqlOf = (name: string) => fs.readFileSync(path.join(MIGRATIONS, name, 'migration.sql'), 'utf8');

async function inSchema(sql: string): Promise<void> {
  await client.query(`SET search_path TO "${SCHEMA}"`);
  try {
    await client.query(sql);
  } finally {
    await client.query('RESET search_path');
  }
}

const q = (sql: string, values: unknown[]) => client.query(sql.replaceAll('"S".', `"${SCHEMA}".`), values);

async function addCharacter(id: string, userId: string, campaignId: string | null, gameSystem: string, data: unknown): Promise<void> {
  await q(
    `INSERT INTO "S"."Character" (id, "userId", "campaignId", name, "gameSystem", data, "updatedAt") VALUES ($1, $2, $3, $1, $4::"S"."GameSystem", $5, NOW())`,
    [id, userId, campaignId, gameSystem, JSON.stringify(data)]
  );
}

const token = (id: string, characterId: string | null, conditions: unknown) => ({ id, characterId, name: id, conditions });

const sheetOf = async (id: string) =>
  (await q(`SELECT data FROM "S"."Character" WHERE id = $1`, [id])).rows[0].data as Record<string, unknown>;
const tokensOf = async (id: string) =>
  (await q(`SELECT tokens FROM "S"."Map" WHERE id = $1`, [id])).rows[0].tokens as Array<{ id: string; conditions: unknown }>;

beforeAll(async () => {
  const base = process.env.DATABASE_URL;
  if (!base) throw new Error('This test needs DATABASE_URL');
  if (!MIGRATION) throw new Error('No migration brings token conditions and sheets together');
  client = new Client({ connectionString: base });
  await client.connect();
  await client.query(`DROP SCHEMA IF EXISTS "${SCHEMA}" CASCADE`);
  await client.query(`CREATE SCHEMA "${SCHEMA}"`);
  for (const name of ALL.slice(0, ALL.indexOf(MIGRATION))) await inSchema(sqlOf(name));

  for (const user of ['gm', 'owner', 'gone']) {
    await q(`INSERT INTO "S"."User" (id, email, "passwordHash", "displayName", "updatedAt") VALUES ($1, $2, 'x', $1, NOW())`, [user, `${user}@test.invalid`]);
  }
  for (const campaign of ['c1', 'c2']) {
    await q(`INSERT INTO "S"."Campaign" (id, name, "ownerId", "vibeSettings", "updatedAt") VALUES ($1, $1, 'gm', '{}', NOW())`, [campaign]);
    await q(`INSERT INTO "S"."CampaignMembership" (id, "userId", "campaignId", role) VALUES ($1, 'gm', $2, 'GM')`, [`gm-${campaign}`, campaign]);
  }
  await q(`INSERT INTO "S"."CampaignMembership" (id, "userId", "campaignId", role) VALUES ('owner-c1', 'owner', 'c1', 'PLAYER')`, []);

  await addCharacter('fifth', 'owner', 'c1', 'FIFTH_EDITION', { conditions: ['prone', 'cursed'], hp: { maximum: 9 } });
  await addCharacter('tired', 'owner', 'c1', 'FIFTH_EDITION', { exhaustionLevel: 2 });
  await addCharacter('horror', 'owner', 'c1', 'HORROR_D100', { conditions: { dying: true } });
  await addCharacter('free', 'owner', 'c1', 'FANTASY_D20', { conditions: ['frightened'] });
  await addCharacter('elsewhere', 'owner', 'c2', 'FIFTH_EDITION', { conditions: [] });
  await addCharacter('left', 'gone', 'c1', 'FIFTH_EDITION', { conditions: [] });

  const mapRow = `INSERT INTO "S"."Map" (id, "campaignId", name, "imageUrl", width, height, "baseLayerUrl", tokens, annotations, "updatedAt") VALUES ($1, $2, $1, '', 10, 10, '', $3, '[]', NOW())`;
  await q(mapRow, ['m1', 'c1', JSON.stringify([
    token('fifth-1', 'fifth', [' poisoned', 'Blessed', 'Exhausted']),
    token('tired-1', 'tired', ['Marked']),
    token('horror-1', 'horror', ['Major Wound']),
    token('free-1', 'free', ['Prone']),
    token('elsewhere-1', 'elsewhere', ['Poisoned']),
    token('left-1', 'left', ['Poisoned']),
    token('plain', null, ['Poisoned']),
  ])]);
  await q(mapRow, ['m2', 'c1', JSON.stringify([token('fifth-2', 'fifth', 'not a list')])]);

  await inSchema(sqlOf(MIGRATION));
});

afterAll(async () => {
  await client.query(`DROP SCHEMA IF EXISTS "${SCHEMA}" CASCADE`);
  await client.end();
  await prisma.$disconnect();
  await appPrisma.$disconnect();
});

describe('the migration bringing token conditions and sheets together', () => {
  it('gives a 5E sheet what its tokens carry, Exhausted as level 1, and keeps what it held', async () => {
    expect(await sheetOf('fifth')).toEqual({ conditions: ['prone', 'cursed', 'poisoned'], exhaustionLevel: 1, hp: { maximum: 9 } });
  });

  it("gives a coupled token what its sheet records, after its own", async () => {
    const m1 = await tokensOf('m1');
    expect(m1.find((t) => t.id === 'fifth-1')?.conditions).toEqual([' poisoned', 'Blessed', 'Exhausted', 'Prone']);
    expect(m1.find((t) => t.id === 'tired-1')?.conditions).toEqual(['Marked', 'Exhausted']);
    expect((await tokensOf('m2'))[0].conditions).toEqual(['Exhausted', 'Poisoned', 'Prone']);
  });

  it('ticks a Horror d100 sheet and gives its token every tick', async () => {
    expect(await sheetOf('horror')).toEqual({ conditions: { dying: true, majorWound: true } });
    expect((await tokensOf('m1')).find((t) => t.id === 'horror-1')?.conditions).toEqual(['Major Wound', 'Dying']);
  });

  it('leaves alone a token not coupled and its character', async () => {
    const m1 = await tokensOf('m1');
    for (const id of ['free-1', 'elsewhere-1', 'left-1', 'plain']) {
      expect(m1.find((t) => t.id === id)?.conditions).toEqual(id === 'free-1' ? ['Prone'] : ['Poisoned']);
    }
    expect(await sheetOf('free')).toEqual({ conditions: ['frightened'] });
    expect(await sheetOf('elsewhere')).toEqual({ conditions: [] });
    expect(await sheetOf('left')).toEqual({ conditions: [] });
  });

  it('changes nothing run a second time', async () => {
    const before = [await tokensOf('m1'), await tokensOf('m2'), await sheetOf('fifth'), await sheetOf('horror')];
    await inSchema(sqlOf(MIGRATION!));
    expect([await tokensOf('m1'), await tokensOf('m2'), await sheetOf('fifth'), await sheetOf('horror')]).toEqual(before);
  });
});
