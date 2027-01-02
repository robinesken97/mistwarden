// Added for Mistwarden on 2027-01-02.
/**
 * A campaign's choices of the server's library in its archive: the books its DM turned on or off, and the DM only entries
 * its players are shown. Another server has other ids, so they are matched by tag and name there, and what has no match is said.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';

const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), 'mistwarden-archive-sources-'));
process.env.UPLOAD_DIR = path.join(SCRATCH, 'uploads');

import { importCampaign } from '../campaignImporter';
import { prepareCampaignExport } from '../campaignExporter';
import { importLibraryChoices } from '../librarySources';
import { prisma, createTestUser, createTestCampaign, cleanupUsers } from '../../__tests__/helpers/db';

jest.setTimeout(60_000);

const stamp = randomUUID().slice(0, 8);
const HOUSE = `custom:house-${stamp}`, OTHER = `custom:other-${stamp}`, SECRET = `custom:secret-${stamp}`;
const TAGS = [HOUSE, OTHER, SECRET];
let userId: string;
let campaignId: string;
let file: string;

const spell = (name: string, source: string, dmOnly: boolean | null = null) => prisma.spellTemplate.create({ data: { name, source, dmOnly, level: 1, description: '' } });
const entries = async () => {
  await spell('Bell Toll', SECRET);
  await spell('Ember Ring', SECRET);
  await spell('Ember Ring', HOUSE);
  await prisma.subclassTemplate.create({ data: { name: 'Order of the Rope', className: 'Bellringer', source: HOUSE, dmOnly: true, progression: { features: [] } } });
  await prisma.subclassTemplate.create({ data: { name: 'Order of the Rope', className: 'Sexton', source: HOUSE, dmOnly: true, progression: { features: [] } } });
};
const clear = async () => {
  await prisma.spellTemplate.deleteMany({ where: { source: { in: TAGS } } });
  await prisma.subclassTemplate.deleteMany({ where: { source: { in: TAGS } } });
};
/** The campaign's choices by name. */
async function choices(id: string) {
  const shown = (await prisma.campaignShownEntry.findMany({ where: { campaignId: id } })).map((e) => e.entryId);
  const [spells, subclasses, sources] = await Promise.all([
    prisma.spellTemplate.findMany({ where: { id: { in: shown } } }), prisma.subclassTemplate.findMany({ where: { id: { in: shown } } }),
    prisma.campaignSource.findMany({ where: { campaignId: id }, orderBy: { tag: 'asc' } }),
  ]);
  return { shown: [...spells.map((s) => `${s.name} of ${s.source}`), ...subclasses.map((s) => `${s.name}, ${s.className}`)].sort(), count: shown.length, sources: sources.map((s) => [s.tag, s.allowed]) };
}

beforeAll(async () => {
  userId = (await createTestUser()).id;
  campaignId = (await createTestCampaign(userId)).id;
  await prisma.campaignMembership.create({ data: { userId, campaignId, role: 'GM', characterIds: [] } });
  await prisma.librarySource.createMany({ data: [{ tag: HOUSE, name: 'House book' }, { tag: OTHER }, { tag: SECRET, name: 'Secret book', dmOnly: true }] });
  await entries();
  await prisma.campaignSource.createMany({ data: [{ campaignId, tag: HOUSE, allowed: false }, { campaignId, tag: OTHER, allowed: false }] });
  const rows = [await prisma.spellTemplate.findFirstOrThrow({ where: { name: 'Bell Toll', source: SECRET } }), await prisma.spellTemplate.findFirstOrThrow({ where: { name: 'Ember Ring', source: SECRET } }), await prisma.subclassTemplate.findFirstOrThrow({ where: { className: 'Bellringer', source: HOUSE } })];
  await prisma.campaignShownEntry.createMany({ data: rows.map((row) => ({ campaignId, entryId: row.id })) });
  file = path.join(SCRATCH, 'campaign.mistwarden');
  await (await prepareCampaignExport(campaignId, { userId, isAdmin: false })).writeTo(fs.createWriteStream(file));
});

afterAll(async () => {
  await prisma.campaign.deleteMany({ where: { ownerId: userId } });
  await clear();
  await prisma.librarySource.deleteMany({ where: { tag: { in: TAGS } } });
  await cleanupUsers([userId]);
  fs.rmSync(SCRATCH, { recursive: true, force: true });
});

it('come back where the books are, though every entry has a new id', async () => {
  await clear();
  await entries();
  const { campaignId: made, warnings } = await importCampaign(file, userId);
  expect(warnings).toEqual([]);
  expect(await choices(made)).toEqual({ shown: [`Bell Toll of ${SECRET}`, `Ember Ring of ${SECRET}`, 'Order of the Rope, Bellringer'], count: 3, sources: [[HOUSE, false], [OTHER, false]] });
});

it('say which book and which entry this server has nothing for, and keep the rest', async () => {
  await prisma.librarySource.delete({ where: { tag: HOUSE } });
  await prisma.spellTemplate.deleteMany({ where: { name: 'Bell Toll', source: SECRET } });
  const { campaignId: made, warnings } = await importCampaign(file, userId);
  expect(warnings).toEqual([
    'This server\'s library has no book "House book", so the choice to leave it out was not kept.',
    'This server\'s library does not have "Bell Toll", which the DM had shown to the players, so it is not shown here.',
  ]);
  expect(await choices(made)).toEqual({ shown: [`Ember Ring of ${SECRET}`, 'Order of the Rope, Bellringer'], count: 2, sources: [[OTHER, false]] });
});

it('show no item, which the campaign\'s own version shows', async () => {
  const { id } = await prisma.itemTemplate.create({ data: { name: `Bell ${stamp}`, source: SECRET, kind: 'gear', description: '' } });
  const { id: made } = await createTestCampaign(userId);
  const said: string[] = [];
  try {
    await prisma.$transaction((tx) => importLibraryChoices(tx, made, '2014-only', { shownEntries: [{ kind: 'items', source: SECRET, name: `Bell ${stamp}` }, { kind: 'spells', source: SECRET, name: 'Ember Ring' }] }, (text) => said.push(text)));
    expect([(await choices(made)).shown, (await choices(made)).count, said]).toEqual([[`Ember Ring of ${SECRET}`], 1, []]);
  } finally {
    await prisma.itemTemplate.delete({ where: { id } });
  }
});

it('show nothing that players may see here anyway', async () => {
  await prisma.librarySource.update({ where: { tag: SECRET }, data: { dmOnly: false } });
  const { campaignId: made } = await importCampaign(file, userId);
  expect((await choices(made)).shown).toEqual(['Order of the Rope, Bellringer']);
});
