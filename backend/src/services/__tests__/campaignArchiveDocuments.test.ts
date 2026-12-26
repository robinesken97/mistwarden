// Added for Mistwarden on 2026-12-22.
/**
 * A campaign's archive names no document and nobody a document is shown to,
 * and an import brings none.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';

const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), 'mistwarden-archive-documents-'));
process.env.UPLOAD_DIR = path.join(SCRATCH, 'uploads');

import { importCampaign } from '../campaignImporter';
import { prepareCampaignExport } from '../campaignExporter';
import { prisma, createTestUser, createTestCampaign, cleanupUsers } from '../../__tests__/helpers/db';
import { readZip } from '../../__tests__/helpers/zipFixtures';

let gmId: string;
let playerId: string;

beforeAll(async () => {
  gmId = (await createTestUser({ displayName: 'Archive Documents' })).id;
  playerId = (await createTestUser({ displayName: 'Archive Reader' })).id;
});

afterAll(async () => {
  await prisma.asset.deleteMany({ where: { uploadedById: gmId } });
  await prisma.campaign.deleteMany({ where: { ownerId: gmId } });
  await cleanupUsers([gmId, playerId]);
  await prisma.$disconnect();
  fs.rmSync(SCRATCH, { recursive: true, force: true });
});

it('holds no document, no list of its readers, and imports without either', async () => {
  const campaignId = (await createTestCampaign(gmId, { name: 'Letters' })).id;
  await prisma.campaignMembership.createMany({
    data: [{ userId: gmId, campaignId, role: 'GM', characterIds: [] }, { userId: playerId, campaignId, role: 'PLAYER', characterIds: [] }],
  });
  const document = await prisma.asset.create({
    data: {
      type: 'DOCUMENT', scope: 'CAMPAIGN', campaignId, uploadedById: gmId, filename: 'sealed.md', originalName: 'sealed.md',
      mimeType: 'text/markdown', fileSize: 1, filePath: path.join(SCRATCH, 'sealed.md'), name: 'Sealed letter',
    },
  });
  await prisma.campaignDocument.create({ data: { campaignId, assetId: document.id, linkedById: gmId, hidden: true, shownTo: [playerId] } });

  const file = path.join(SCRATCH, 'export.mistwarden');
  await (await prepareCampaignExport(campaignId, { userId: gmId, isAdmin: false }, { includeAudio: true })).writeTo(fs.createWriteStream(file));
  const entries = await readZip(file);
  expect(entries.length).toBeGreaterThan(0);
  const all = entries.map((entry) => `${entry.path}\n${entry.data.toString()}`).join('\n');
  expect(all).toContain('Letters');
  for (const text of ['shownTo', 'Sealed letter', 'sealed.md', document.id]) expect(all).not.toContain(text);

  const imported = await importCampaign(file, gmId);
  expect(await prisma.campaignDocument.count({ where: { campaignId: { not: campaignId }, campaign: { ownerId: gmId } } })).toBe(0);
  expect(imported).toBeDefined();
});
