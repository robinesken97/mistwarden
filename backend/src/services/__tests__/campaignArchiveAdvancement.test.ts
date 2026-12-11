// Added for Mistwarden on 2026-12-11.
/**
 * A campaign archive carries how the campaign levels (Campaign.advancement),
 * and an archive from before the setting imports as milestone.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';

const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), 'cozyvtt-archive-advancement-'));
process.env.UPLOAD_DIR = path.join(SCRATCH, 'uploads');

import { importCampaign } from '../campaignImporter';
import { prepareCampaignExport } from '../campaignExporter';
import { prisma, createTestUser, createTestCampaign, cleanupUsers } from '../../__tests__/helpers/db';

jest.setTimeout(120000);

let userId: string;

beforeAll(async () => {
  userId = (await createTestUser({ displayName: 'Archive Advancement' })).id;
});

afterAll(async () => {
  await prisma.campaign.deleteMany({ where: { ownerId: userId } });
  await cleanupUsers([userId]);
  await prisma.$disconnect();
  fs.rmSync(SCRATCH, { recursive: true, force: true });
});

async function roundTrip(advancement: string | undefined): Promise<string> {
  const source = await createTestCampaign(userId, { name: `Levels ${advancement}` });
  await prisma.campaignMembership.create({ data: { userId, campaignId: source.id, role: 'GM', characterIds: [] } });
  if (advancement) await prisma.campaign.update({ where: { id: source.id }, data: { advancement } });
  const file = path.join(SCRATCH, `${advancement ?? 'default'}.cozyvtt`);
  const prepared = await prepareCampaignExport(source.id, { userId, isAdmin: false });
  await prepared.writeTo(fs.createWriteStream(file));
  const result = await importCampaign(file, userId);
  return (await prisma.campaign.findUniqueOrThrow({ where: { id: result.campaignId } })).advancement;
}

it('keeps XP leveling through an export and an import', async () => {
  expect(await roundTrip('xp')).toBe('xp');
});

it('a campaign that never set it levels by milestone, and so does its import', async () => {
  expect(await roundTrip(undefined)).toBe('milestone');
});
