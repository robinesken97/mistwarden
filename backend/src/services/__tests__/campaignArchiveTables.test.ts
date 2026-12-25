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
import { importedEventPrompts } from '../eventPrompts';
import { prepareTables, ImportReport } from '../campaignImportContent';
import { prisma, createTestUser, createTestCampaign, cleanupUsers } from '../../__tests__/helpers/db';
import { openArchiveFile } from '../../utils/archive';
import { CampaignSettingsSchema } from '../../validators/campaignImport';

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

it('carries what rows give and the library tables they name, and rolls the import\'s own copies', async () => {
  const source = (await createTestCampaign(userId, { name: 'Giving' })).id;
  await prisma.campaignMembership.create({ data: { userId, campaignId: source, role: 'GM', characterIds: [] } });
  const libraryTable = { source: 'custom:not-here', key: 'beasts' };
  const coins = [{ dice: '2d10', times: 10, coin: 'gp' }];
  const inner = await prisma.campaignTable.create({ data: { campaignId: source, name: 'Inner', die: 'd10', rows: [{ from: 1, to: 10, text: 'a', libraryTable }], createdAt: new Date(1) } });
  const gives = (tableId: string) => ({ coins, items: [{ name: 'Rope', count: '1d4' }, { name: 'Blue stone', value: 10 }], creatures: [{ name: 'Wolf' }], rolls: [{ count: '1d4', tableId }, { count: 1, libraryTable }] });
  await prisma.campaignTable.create({ data: { campaignId: source, name: 'Outer', die: 'd10', rows: [{ from: 1, to: 10, text: 'b', gives: gives(inner.id) }], createdAt: new Date(2) } });

  const imported = (await importCampaign(await exportTo(source), userId)).campaignId;
  const [copy, outer] = await tablesOf(imported);
  expect(copy.rows).toEqual([{ from: 1, to: 10, text: 'a', libraryTable }]);
  expect(outer.rows).toEqual([{ from: 1, to: 10, text: 'b', gives: gives(copy.id) }]);
  // The library table itself does not travel.
  expect(await prisma.libraryTable.count({ where: { source: libraryTable.source } })).toBe(0);
});

it('carries the event prompts, each naming the copy of its table; an archive without them has none', async () => {
  const source = (await createTestCampaign(userId, { name: 'Prompting' })).id;
  await prisma.campaignMembership.create({ data: { userId, campaignId: source, role: 'GM', characterIds: [] } });
  const wounds = await prisma.campaignTable.create({ data: { campaignId: source, name: 'Wounds', die: 'd4', rows: [{ from: 1, to: 4, text: 'A scar' }] } });
  const prompt = { id: 'p1', label: 'Wound', when: 'half', who: 'characters', save: { ability: 'con' }, on: true };
  await prisma.campaign.update({ where: { id: source }, data: { eventPrompts: [{ ...prompt, tableId: wounds.id }, { ...prompt, id: 'p2', tableId: 'gone' }] } });
  const promptsOf = async (id: string) => (await prisma.campaign.findUniqueOrThrow({ where: { id }, select: { eventPrompts: true } })).eventPrompts;

  const imported = (await importCampaign(await exportTo(source), userId)).campaignId;
  const [copy] = await tablesOf(imported);
  expect(await promptsOf(imported)).toEqual([{ ...prompt, tableId: copy.id }, { ...prompt, id: 'p2' }]);
  // One entry that cannot be read is left out alone, and said.
  const warned: string[] = [];
  expect(importedEventPrompts([prompt, { ...prompt, id: 'odd', when: 'full moon' }, { ...prompt, id: 'p3' }], new Map(), (text) => warned.push(text))).toEqual([prompt, { ...prompt, id: 'p3' }]);
  expect(warned).toEqual([expect.stringContaining('Event prompt 2')]);
  // As an archive made before them reads: the field left out, or nothing that can be read.
  expect(CampaignSettingsSchema.parse({ name: 'Old' })).not.toHaveProperty('eventPrompts');
  expect(CampaignSettingsSchema.parse({ name: 'Odd', eventPrompts: 'x' }).eventPrompts).toBeUndefined();
  expect(await promptsOf((await createTestCampaign(userId, { name: 'New' })).id)).toEqual([]);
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
