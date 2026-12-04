/**
 * The data migrations that move what an instance stored under CozyVTT's
 * name to Mistwarden's. Each is run against rows as an older version left
 * them, inside a transaction that is undone afterwards, and run a second
 * time to show it changes nothing more.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import path from 'path';
import type { Prisma } from '@prisma/client';
import { prisma } from './helpers/db';

const MIGRATIONS = path.resolve(__dirname, '../../prisma/migrations');

function sqlOf(suffix: string): string {
  const name = fs.readdirSync(MIGRATIONS).find((entry) => entry.endsWith(suffix));
  if (!name) throw new Error(`no migration ending in ${suffix}`);
  return fs.readFileSync(path.join(MIGRATIONS, name, 'migration.sql'), 'utf8');
}

class Undo extends Error {}

/** Runs `body` in a transaction that is rolled back, so the test database keeps nothing. */
async function undone(body: (tx: Prisma.TransactionClient) => Promise<void>): Promise<void> {
  await expect(
    prisma.$transaction(async (tx) => {
      await body(tx);
      throw new Undo();
    })
  ).rejects.toBeInstanceOf(Undo);
}

afterAll(async () => {
  await prisma.$disconnect();
});

describe('the mistwarden_drawn_map_tag migration', () => {
  const sql = sqlOf('_mistwarden_drawn_map_tag');

  it("renames the drawn-map tag on stored pictures, keeping every other tag in its place", async () => {
    await undone(async (tx) => {
      const asset = (tags: string[]) =>
        tx.asset.create({
          data: { type: 'MAP', scope: 'CAMPAIGN', filename: 'd.png', originalName: 'd.png', mimeType: 'image/png', fileSize: 1, filePath: 'maps/d.png', name: 'Drawn map', tags },
        });
      const old = await asset(['dungeon', 'cozyvtt-drawn-map', 'cellar']);
      const both = await asset(['mistwarden-drawn-map', 'cozyvtt-drawn-map']);
      const plain = await asset(['dungeon']);

      const tagsOf = async () =>
        Promise.all([old, both, plain].map(async ({ id }) => (await tx.asset.findUniqueOrThrow({ where: { id } })).tags));
      const expected = [['dungeon', 'mistwarden-drawn-map', 'cellar'], ['mistwarden-drawn-map'], ['dungeon']];

      await tx.$executeRawUnsafe(sql);
      expect(await tagsOf()).toEqual(expected);
      await tx.$executeRawUnsafe(sql);
      expect(await tagsOf()).toEqual(expected);
    });
  });
});

describe('the mistwarden_instance_name migration', () => {
  const sql = sqlOf('_mistwarden_instance_name');

  it.each([
    ['CozyVTT', 'Mistwarden'],
    ['CozyVTT Tavern', 'CozyVTT Tavern'],
    ['cozyvtt', 'cozyvtt'],
    ['The Lantern Table', 'The Lantern Table'],
  ])('turns the stored name %s into %s', async (stored, after) => {
    await undone(async (tx) => {
      const row = await tx.systemSettings.create({ data: { instanceName: stored } });
      const nameNow = async () => (await tx.systemSettings.findUniqueOrThrow({ where: { id: row.id } })).instanceName;

      await tx.$executeRawUnsafe(sql);
      expect(await nameNow()).toBe(after);
      await tx.$executeRawUnsafe(sql);
      expect(await nameNow()).toBe(after);
    });
  });
});
