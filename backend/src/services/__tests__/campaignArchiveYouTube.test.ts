// Added for Mistwarden on 2026-12-05.
/**
 * A YouTube video playing when a campaign is exported is not playing in its
 * import. The archive may carry the stored state (an id and a title, nothing
 * of YouTube's), but an import keeps only a track whose file it brought in:
 * what plays is the importing GM's choice, on an instance that may have
 * YouTube switched off. Nor is it reported as a missing file.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';

const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-archive-youtube-'));
process.env.UPLOAD_DIR = path.join(SCRATCH, 'uploads');

import { importCampaign } from '../campaignImporter';
import { prepareCampaignExport } from '../campaignExporter';
import { prisma, createTestUser, createTestCampaign, cleanupUsers } from '../../__tests__/helpers/db';

let userId: string;

afterAll(async () => {
  await prisma.campaign.deleteMany({ where: { ownerId: userId } });
  await cleanupUsers([userId]);
  await prisma.$disconnect();
  fs.rmSync(SCRATCH, { recursive: true, force: true });
});

it('imports a campaign that was playing a YouTube video with nothing playing, and no warning about it', async () => {
  userId = (await createTestUser({ displayName: 'Archive YouTube' })).id;
  const sourceId = (await createTestCampaign(userId, { name: 'Tube' })).id;
  await prisma.campaignMembership.create({ data: { userId, campaignId: sourceId, role: 'GM', characterIds: [] } });
  await prisma.campaign.update({
    where: { id: sourceId },
    data: {
      vibeSettings: {
        enabled: false, periods: [],
        atmosphereAudio: {
          version: 3, assetId: null, source: 'youtube', videoId: 'Ab3_-xYz012', title: 'Night rain',
          startedAt: Date.now(), pausedAt: null, volume: 0.6, loop: false, crossfadeSeconds: 4, playersSeeTitles: true,
        },
      },
    },
  });

  const file = path.join(SCRATCH, 'export.mistwarden');
  const prepared = await prepareCampaignExport(sourceId, { userId, isAdmin: false }, { includeAudio: true });
  await prepared.writeTo(fs.createWriteStream(file));
  const result = await importCampaign(file, userId);

  const imported = await prisma.campaign.findUniqueOrThrow({ where: { id: result.campaignId } });
  // The DM's switch for players seeing titles comes along; nothing of the video does.
  expect((imported.vibeSettings as { atmosphereAudio?: unknown }).atmosphereAudio).toEqual({ playersSeeTitles: true });
  expect(result.warnings.filter((w) => /ambient|track|YouTube/i.test(w))).toEqual([]);
});
