// Added for Mistwarden on 2026-12-05.
/**
 * What a campaign archive carries of a token's vision and of who an obscured
 * token is revealed to.
 *
 * Vision on or off goes with the token. Who it is revealed to does not:
 * those are user ids of the exporting server, like the controller, which the
 * archive leaves out too, and an archive that carries them anyway (a script,
 * an edited file) imports without them.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';

const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), 'cozyvtt-archive-vision-'));
process.env.UPLOAD_DIR = path.join(SCRATCH, 'uploads');

import { importCampaign } from '../campaignImporter';
import { prepareCampaignExport } from '../campaignExporter';
import { prisma, createTestUser, createTestCampaign, cleanupUsers } from '../../__tests__/helpers/db';
import { openArchiveFile, readArchiveEntry, UnpackedTotal } from '../../utils/archive';
import { toJson } from '../../utils/prisma-json';
import { ImportTokenSchema } from '../../validators/campaignImport';

jest.setTimeout(120000);

let userId: string;
let playerId: string;

beforeAll(async () => {
  userId = (await createTestUser({ displayName: 'Archive Vision' })).id;
  playerId = (await createTestUser({ displayName: 'Archive Vision Player' })).id;
});

afterAll(async () => {
  await prisma.campaign.deleteMany({ where: { ownerId: userId } });
  await cleanupUsers([userId, playerId]);
  await prisma.$disconnect();
  fs.rmSync(SCRATCH, { recursive: true, force: true });
});

const base = { imageUrl: '', size: { width: 1, height: 1 }, layer: 'token', visible: true, rotation: 0, conditions: [], metadata: {} };

it('keeps vision off and leaves out who an obscured token is revealed to, in the archive and on import', async () => {
  const source = await createTestCampaign(userId, { name: 'Revealed' });
  await prisma.campaignMembership.createMany({
    data: [
      { userId, campaignId: source.id, role: 'GM', characterIds: [] },
      { userId: playerId, campaignId: source.id, role: 'PLAYER', characterIds: [] },
    ],
  });
  await prisma.map.create({
    data: {
      campaignId: source.id, name: 'Plan', imageUrl: '', baseLayerUrl: '', width: 20, height: 20, gridSize: 50, annotations: [],
      tokens: toJson([
        { ...base, id: 'owl', name: 'Owl', position: { x: 1, y: 1 }, controlledBy: playerId, visionEnabled: false },
        { ...base, id: 'veiled', name: 'Hooded Figure', position: { x: 2, y: 2 }, controlledBy: null, obscured: true, revealedTo: [playerId] },
        { ...base, id: 'older', name: 'Older', position: { x: 3, y: 3 }, controlledBy: null },
      ]),
    },
  });

  const file = path.join(SCRATCH, 'revealed.cozyvtt');
  const prepared = await prepareCampaignExport(source.id, { userId, isAdmin: false });
  await prepared.writeTo(fs.createWriteStream(file));

  const directory = await openArchiveFile(file, 100);
  const entry = directory.files.find((f) => f.path === 'maps/map-0.json')!;
  const text = (await readArchiveEntry(file, entry, { maxEntryBytes: 64 * 1024 * 1024, total: new UnpackedTotal(64 * 1024 * 1024) })).toString('utf8');
  expect(text).not.toContain('revealedTo');
  expect(text).not.toContain(playerId);

  const result = await importCampaign(file, userId);
  const [map] = await prisma.map.findMany({ where: { campaignId: result.campaignId } });
  const byName = Object.fromEntries((map.tokens as Array<Record<string, unknown>>).map((t) => [t.name, t]));
  expect(byName.Owl.visionEnabled).toBe(false);
  // A token from before the setting sees.
  expect(byName.Older.visionEnabled).toBe(true);
  expect(byName['Hooded Figure'].obscured).toBe(true);
  for (const t of Object.values(byName)) expect(t).not.toHaveProperty('revealedTo');
});

it('reads a token an archive carries with a reveal list anyway without it', () => {
  const read = ImportTokenSchema.parse({
    name: 'Hooded Figure', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: 'token',
    obscured: true, revealedTo: [playerId], visionEnabled: 'yes',
  });
  expect(read).not.toHaveProperty('revealedTo');
  expect(read.obscured).toBe(true);
  // A flag that is not one leaves the token seeing.
  expect(read.visionEnabled).toBe(true);
});

it('keeps the conditions only the GM sees and the flying height of an imported token', () => {
  const read = ImportTokenSchema.parse({
    name: 'Marsh Ogre', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: 'token',
    conditions: ['Poisoned', 'Baned'], hiddenConditions: ['Baned'], elevation: 30,
  });
  expect(read.hiddenConditions).toEqual(['Baned']);
  expect(read.elevation).toBe(30);
  expect(ImportTokenSchema.parse({ name: 'Bat', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', elevation: -5 }).elevation).toBeUndefined();
});
