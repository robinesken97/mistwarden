// Added for Mistwarden on 2026-12-25.
/**
 * An archive carries a campaign's random tables, and an import makes them
 * again, their rows naming the import's own copies.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';

const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-archive-tables-'));
process.env.UPLOAD_DIR = path.join(SCRATCH, 'uploads');

import { importCampaign } from '../campaignImporter';
import { prepareCampaignExport } from '../campaignExporter';
import { prepareTables, ImportReport } from '../campaignImportContent';
import { prisma, createTestUser, createTestCampaign, cleanupUsers } from '../../__tests__/helpers/db';
import { openArchiveFile } from '../../utils/archive';

let userId: string;

async function exportTo(campaignId: string): Promise<string> {
  const file = path.join(SCRATCH, `export-${campaignId}.mistwarden`);
  const prepared = await prepareCampaignExport(campaignId, { userId, isAdmin: false }, { includeAudio: false });
  await prepared.writeTo(fs.createWriteStream(file));
  return file;
}
const entries = async (file: string) => (await openArchiveFile(file, 1000)).files.map((f) => f.path);
const tablesOf = (campaignId: string) => prisma.campaignTable.findMany({ where: { campaignId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });

beforeAll(async () => {
  userId = (await createTestUser({ displayName: 'Archive Tables' })).id;
});

afterAll(async () => {
  await prisma.campaign.deleteMany({ where: { ownerId: userId } });
  await cleanupUsers([userId]);
  await prisma.$disconnect();
  fs.rmSync(SCRATCH, { recursive: true, force: true });
});

it('imports the tables in their order, each row naming the copy of its table', async () => {
  const source = (await createTestCampaign(userId, { name: 'Tabled' })).id;
  await prisma.campaignMembership.create({ data: { userId, campaignId: source, role: 'GM', characterIds: [] } });
  const beasts = await prisma.campaignTable.create({
    data: { campaignId: source, name: 'Beasts', die: 'd4', rows: [{ from: 1, to: 4, text: '1d4 wolves' }], createdAt: new Date(1) },
  });
  await prisma.campaignTable.create({
    data: { campaignId: source, name: 'Wood', die: '2d6', rows: [{ from: 2, to: 12, text: 'Beasts', tableId: beasts.id }], createdAt: new Date(2) },
  });

  const imported = (await importCampaign(await exportTo(source), userId)).campaignId;
  const [copy, wood] = await tablesOf(imported);
  expect(copy.id).not.toBe(beasts.id);
  expect([copy, wood].map((t) => [t.name, t.die, t.rows])).toEqual([
    ['Beasts', 'd4', [{ from: 1, to: 4, text: '1d4 wolves' }]],
    ['Wood', '2d6', [{ from: 2, to: 12, text: 'Beasts', tableId: copy.id }]],
  ]);
});

it('writes no file for a campaign without tables, and loads an archive without one', async () => {
  const bare = (await createTestCampaign(userId, { name: 'Bare' })).id;
  const file = await exportTo(bare);
  expect(await entries(file)).not.toContain('tables/tables.json');
  const imported = (await importCampaign(file, userId)).campaignId;
  expect(await tablesOf(imported)).toEqual([]);
});

it('leaves out a table whose rows do not cover its die, and the naming of it', () => {
  const report = new ImportReport();
  const made = prepareTables([
    { id: 'gap', name: 'Gap', die: 'd6', rows: [{ from: 1, to: 2, text: 'a' }] },
    { id: 'ok', name: 'Fine', die: 'd6', rows: [{ from: 1, to: 6, text: 'a', tableId: 'gap' }] },
    'not a table',
  ], report, 'campaign');
  expect(made.map((t) => [t.name, t.rows])).toEqual([['Fine', [{ from: 1, to: 6, text: 'a' }]]]);
  expect(report.result().warnings).toEqual([
    'Random table 1 of the archive could not be read, so it was left out.',
    'Random table 3 of the archive could not be read, so it was left out.',
  ]);
});
