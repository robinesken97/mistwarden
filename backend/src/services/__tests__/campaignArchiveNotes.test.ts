// Added for Mistwarden on 2027-01-01.
/**
 * An archive carries the notes of who exports it, and nobody else's. An import makes them the importer's: in their
 * folders and places, lore shared with the players where it was, and the pictures in their text pointed at the import's
 * own copies.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import { randomUUID } from 'crypto';

const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-archive-notes-'));
process.env.UPLOAD_DIR = path.join(SCRATCH, 'uploads');

import { importCampaign } from '../campaignImporter';
import { prepareCampaignExport } from '../campaignExporter';
import { ImportReport, prepareNote } from '../campaignImportContent';
import { prisma, createTestUser, createTestCampaign, cleanupUsers } from '../../__tests__/helpers/db';
import { openArchiveFile, readArchiveEntry, UnpackedTotal } from '../../utils/archive';

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082', 'hex');
const GONE = '00000000-0000-4000-8000-000000000000';
let dm: string, player: string;

async function exportTo(campaignId: string): Promise<string> {
  const file = path.join(SCRATCH, `export-${campaignId}.mistwarden`);
  await (await prepareCampaignExport(campaignId, { userId: dm, isAdmin: false }, {})).writeTo(fs.createWriteStream(file));
  return file;
}
const filesOf = async (file: string) => (await openArchiveFile(file, 1000)).files;
const textOf = async (file: string) => {
  const texts: string[] = [];
  for (const f of await filesOf(file)) if (f.path.endsWith('.json')) texts.push((await readArchiveEntry(file, f, { total: new UnpackedTotal(100_000_000), maxEntryBytes: 100_000_000 })).toString());
  return texts.join();
};
const campaign = async (name: string) => {
  const { id } = await createTestCampaign(dm, { name });
  await prisma.campaignMembership.createMany({
    data: [{ userId: dm, campaignId: id, role: 'GM', characterIds: [] }, { userId: player, campaignId: id, role: 'PLAYER', characterIds: [] }],
  });
  return id;
};
const picture = async (uploadedById: string, name: string) => {
  const filePath = path.join(SCRATCH, `${randomUUID()}.png`);
  fs.writeFileSync(filePath, PNG);
  return (await prisma.asset.create({ data: {
    type: 'MAP', scope: 'USER', uploadedById, filename: path.basename(filePath), originalName: `${name}.png`, mimeType: 'image/png', fileSize: PNG.length, filePath, name,
  } })).id;
};

beforeAll(async () => {
  dm = (await createTestUser({ displayName: 'Archive Notes DM' })).id;
  player = (await createTestUser({ displayName: 'Archive Notes Player' })).id;
});

afterAll(async () => {
  await prisma.asset.deleteMany({ where: { uploadedById: { in: [dm, player] } } });
  await prisma.campaign.deleteMany({ where: { ownerId: dm } });
  await cleanupUsers([dm, player]);
  await prisma.$disconnect();
  fs.rmSync(SCRATCH, { recursive: true, force: true });
});

it('brings the DM\'s notes across with folder, place, visibility and pictures', async () => {
  const source = await campaign('Noted');
  const letter = await picture(dm, 'The letter');
  const text = `![The letter](/api/assets/maps/${letter}) and https://old.example:8080/api/assets/maps/${letter}?size=4096 and [lost](/api/assets/documents/${GONE})`;
  const common = { userId: dm, campaignId: source };
  await prisma.personalNote.create({ data: { ...common, title: 'Traitor', content: text, folder: 'Act I/Arc C', sortIndex: 3, createdAt: new Date(1000), updatedAt: new Date(5000) } });
  await prisma.personalNote.create({ data: { ...common, title: 'The town', content: 'Lore', kind: 'lore', shared: true, sharedAt: new Date(3000), createdAt: new Date(2000) } });
  await prisma.personalNote.create({ data: { ...common, title: 'Secret lore', content: 'Hidden', kind: 'lore', createdAt: new Date(3000) } });
  await prisma.campaignMembership.update({ where: { userId_campaignId: { userId: dm, campaignId: source } }, data: { noteFolderOrder: ['Zoo', 'Act I/Arc C'] }, select: { id: true } });

  const before = new Date();
  const result = await importCampaign(await exportTo(source), dm);
  const notes = await prisma.personalNote.findMany({ where: { campaignId: result.campaignId }, orderBy: { createdAt: 'asc' } });
  const copy = (await prisma.asset.findFirstOrThrow({ where: { campaignId: result.campaignId } })).id;
  expect(copy).not.toBe(letter);
  expect(notes.map(({ title, content, kind, shared, folder, sortIndex, userId }) => ({ title, content, kind, shared, folder, sortIndex, userId }))).toEqual([
    {
      title: 'Traitor', kind: 'note', shared: false, folder: 'Act I/Arc C', sortIndex: 3, userId: dm,
      content: `![The letter](/api/assets/maps/${copy}) and /api/assets/maps/${copy}?size=4096 and [lost](/api/assets/documents/${GONE})`,
    },
    { title: 'The town', content: 'Lore', kind: 'lore', shared: true, folder: null, sortIndex: null, userId: dm },
    { title: 'Secret lore', content: 'Hidden', kind: 'lore', shared: false, folder: null, sortIndex: null, userId: dm },
  ]);
  expect([notes[0].createdAt, notes[0].updatedAt, notes[0].sharedAt]).toEqual([new Date(1000), new Date(5000), null]);
  expect(notes[1].sharedAt!.getTime()).toBeGreaterThanOrEqual(before.getTime());
  expect((await prisma.campaignMembership.findFirstOrThrow({ where: { campaignId: result.campaignId }, select: { noteFolderOrder: true } })).noteFolderOrder).toEqual(['Zoo', 'Act I/Arc C']);
  expect(result.warnings).toEqual([expect.stringContaining('Note "Traitor"')]);
});

it('holds no other member\'s note, nor a picture only they may open', async () => {
  const source = await campaign('Private');
  const theirs = await picture(player, 'Diary picture');
  await prisma.personalNote.create({ data: { userId: player, campaignId: source, title: 'Diary', content: 'I am the traitor', kind: 'lore', shared: true } });
  await prisma.personalNote.create({ data: { userId: dm, campaignId: source, title: 'Mine', content: `See /api/assets/maps/${theirs}` } });
  const file = await exportTo(source);
  const text = await textOf(file);
  expect(text).toContain('Mine');
  expect(text).not.toMatch(/Diary|I am the traitor/);
  expect((await filesOf(file)).filter((f) => f.path.includes(theirs))).toEqual([]);
});

it('holds none of them, nor their pictures, where the exporter leaves them out', async () => {
  const source = await campaign('Without');
  const letter = await picture(dm, 'Only in a note');
  await prisma.personalNote.create({ data: { userId: dm, campaignId: source, title: 'Plot', content: `The baker /api/assets/maps/${letter}`, folder: 'Act I' } });
  await prisma.campaignMembership.update({ where: { userId_campaignId: { userId: dm, campaignId: source } }, data: { noteFolderOrder: ['Act I'] }, select: { id: true } });
  const file = path.join(SCRATCH, 'without.mistwarden');
  await (await prepareCampaignExport(source, { userId: dm, isAdmin: false }, { includeNotes: false })).writeTo(fs.createWriteStream(file));
  expect(await textOf(file)).not.toMatch(/Plot|The baker|Act I|Only in a note/);
  expect((await filesOf(file)).filter((f) => f.path.startsWith('notes/') || f.path.includes(letter))).toEqual([]);
});

it('splits many long notes over files an import reads, and writes none without notes', async () => {
  const source = await campaign('Long');
  await prisma.personalNote.createMany({ data: Array.from({ length: 110 }, (_, i) => ({ userId: dm, campaignId: source, title: `Log ${i}`, content: 'x'.repeat(100_000), createdAt: new Date(i) })) });
  const file = await exportTo(source);
  expect((await filesOf(file)).filter((f) => f.path.startsWith('notes/')).length).toBeGreaterThan(1);
  const { campaignId } = await importCampaign(file, dm);
  expect(await prisma.personalNote.count({ where: { campaignId } })).toBe(110);

  const bare = await exportTo(await campaign('Bare'));
  expect((await filesOf(bare)).filter((f) => f.path.startsWith('notes/'))).toEqual([]);
  expect((await importCampaign(bare, dm)).warnings).toEqual([]);
});

it('leaves out a note it cannot read and says so, and shares nothing but lore', () => {
  const report = new ImportReport();
  const at = new Date(9000);
  const note = (raw: unknown) => prepareNote(raw, () => undefined, at, report);
  expect(note({ title: 'Long', content: 'x'.repeat(100_001) })).toBeNull();
  expect(note('no note')).toBeNull();
  expect(note({ title: 'Odd', content: '', kind: 'diary', shared: true, folder: 'a/b/c/d/e', createdAt: 'yesterday' }))
    .toEqual({ title: 'Odd', content: '', kind: 'note', shared: false, sharedAt: null, folder: null, sortIndex: null, createdAt: at, updatedAt: at });
  expect(report.result().warnings).toEqual(['Note "Long" could not be read, so it was left out.', 'Note "unnamed" could not be read, so it was left out.']);
});
