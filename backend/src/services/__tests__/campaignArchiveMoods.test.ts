// Added for Mistwarden on 2026-12-05.
/**
 * An archive carries a campaign's moods, and an import makes them again,
 * each naming the import's own copy of its playlist: never a playlist of
 * the campaign it came from, nor of any other.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';

const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-archive-moods-'));
process.env.UPLOAD_DIR = path.join(SCRATCH, 'uploads');

import { importCampaign } from '../campaignImporter';
import { prepareCampaignExport } from '../campaignExporter';
import { prisma, createTestUser, createTestCampaign, cleanupUsers } from '../../__tests__/helpers/db';

let userId: string;
let sourceId: string;
let otherId: string;
let playlistId: string;

async function exportAndImport(campaignId: string): Promise<string> {
  const file = path.join(SCRATCH, `export-${campaignId}.mistwarden`);
  const prepared = await prepareCampaignExport(campaignId, { userId, isAdmin: false }, { includeAudio: false });
  await prepared.writeTo(fs.createWriteStream(file));
  return (await importCampaign(file, userId)).campaignId;
}

beforeAll(async () => {
  userId = (await createTestUser({ displayName: 'Archive Moods' })).id;
  sourceId = (await createTestCampaign(userId, { name: 'Moody' })).id;
  otherId = (await createTestCampaign(userId, { name: 'Other' })).id;
  await prisma.campaignMembership.create({ data: { userId, campaignId: sourceId, role: 'GM', characterIds: [] } });
  playlistId = (await prisma.atmospherePlaylist.create({ data: { campaignId: sourceId, name: 'Crypt' } })).id;
  const foreignPlaylist = (await prisma.atmospherePlaylist.create({ data: { campaignId: otherId, name: 'Theirs' } })).id;
  await prisma.campaign.update({ where: { id: sourceId }, data: { moodsSeeded: true } });
  await prisma.atmosphereMood.createMany({
    data: [
      { campaignId: sourceId, name: 'Crypt', hue: '#3b2a5e', effect: 'mist', playlistId, position: 0 },
      { campaignId: sourceId, name: 'Tavern', hue: '#7a4a1e', effect: null, position: 1 },
      // Only a direct write could make this; an archive of it must still not carry the link across.
      { campaignId: sourceId, name: 'Stray', hue: '#000000', effect: 'snow', playlistId: foreignPlaylist, position: 2 },
    ],
  });
});

afterAll(async () => {
  await prisma.campaign.deleteMany({ where: { ownerId: userId } });
  await cleanupUsers([userId]);
  await prisma.$disconnect();
  fs.rmSync(SCRATCH, { recursive: true, force: true });
});

it('imports the moods in their order, each with the imported copy of its playlist or none', async () => {
  const imported = await exportAndImport(sourceId);
  const [copy] = await prisma.atmospherePlaylist.findMany({ where: { campaignId: imported } });
  expect(copy.id).not.toBe(playlistId);
  const moods = await prisma.atmosphereMood.findMany({ where: { campaignId: imported }, orderBy: { position: 'asc' } });
  expect(moods.map((m) => [m.name, m.hue, m.effect, m.playlistId])).toEqual([
    ['Crypt', '#3b2a5e', 'mist', copy.id],
    ['Tavern', '#7a4a1e', null, null],
    ['Stray', '#000000', 'snow', null],
  ]);
  expect((await prisma.campaign.findUniqueOrThrow({ where: { id: imported } })).moodsSeeded).toBe(true);
});

it('imports a campaign whose moods were all deleted with none, and one that never had its starters without any yet', async () => {
  const emptied = (await createTestCampaign(userId, { name: 'Emptied' })).id;
  await prisma.campaign.update({ where: { id: emptied }, data: { moodsSeeded: true } });
  const fresh = (await createTestCampaign(userId, { name: 'Fresh' })).id;

  const fromEmptied = await exportAndImport(emptied);
  expect(await prisma.atmosphereMood.count({ where: { campaignId: fromEmptied } })).toBe(0);
  expect((await prisma.campaign.findUniqueOrThrow({ where: { id: fromEmptied } })).moodsSeeded).toBe(true);

  // Still unseeded, so the import gets the starters when its moods are first listed.
  const fromFresh = await exportAndImport(fresh);
  expect((await prisma.campaign.findUniqueOrThrow({ where: { id: fromFresh } })).moodsSeeded).toBe(false);
});
