// Added for Mistwarden on 2027-01-01.
/**
 * Whether a track of the campaign's library may be put on (services/nowPlaying.ts mayAddTrack): the answer for its DM and
 * a player, and that the database is asked once for it.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

/** The app's client counts what is asked of the database; helpers/testFileEnd.ts closes the one on `global`. */
let mockQueries = 0;
jest.mock('../../config/database', () => {
  const { createPrismaClient } = jest.requireActual<typeof import('../../config/prismaClient')>('../../config/prismaClient');
  const counted = createPrismaClient().$extends({ query: { $allOperations: ({ args, query }) => { mockQueries += 1; return query(args); } } });
  (global as unknown as { prisma?: unknown }).prisma = counted;
  return { prisma: counted };
});

import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns } from '../../__tests__/helpers/db';
import { mayAddTrack } from '../nowPlaying';

let dm: string, player: string, campaignId: string;
const track = (uploadedById: string) => prisma.asset.create({ data: {
  type: 'AUDIO', scope: 'CAMPAIGN', campaignId, uploadedById, filename: 'a.ogg', originalName: 'a.ogg', mimeType: 'audio/ogg', fileSize: 1, filePath: '/nonexistent/a.ogg', name: 'A',
} });
const play = (audio: object) => prisma.campaign.update({ where: { id: campaignId }, data: { vibeSettings: { atmosphereAudio: audio as never } } });

beforeAll(async () => {
  dm = (await createTestUser({ displayName: 'Track DM' })).id;
  player = (await createTestUser({ displayName: 'Track Player' })).id;
  campaignId = (await createTestCampaign(dm)).id;
  await prisma.campaignMembership.createMany({ data: [{ userId: dm, campaignId, role: 'GM', characterIds: [] }, { userId: player, campaignId, role: 'PLAYER', characterIds: [] }] });
});

afterAll(async () => {
  await prisma.asset.deleteMany({ where: { campaignId } });
  await cleanupCampaigns([campaignId]);
  await cleanupUsers([dm, player]);
  await prisma.$disconnect();
});

it('asks the database once for a track of the campaign, for its DM and a player', async () => {
  // Uploaded by somebody who has left.
  const asset = await track(dm);
  const gone = { ...asset, uploadedById: null };
  const asked = async (userId: string, isGM: boolean, which: typeof gone | typeof asset = gone) => {
    const before = mockQueries;
    return [await mayAddTrack(campaignId, which, userId, isGM), mockQueries - before];
  };
  await play({});
  expect(await asked(dm, true)).toEqual([true, 1]);
  expect(await asked(player, false)).toEqual([false, 1]);
  await play({ assetId: asset.id, playersSeeTitles: true });
  expect(await asked(player, false)).toEqual([true, 1]);
  await play({ nextAssetId: asset.id, playersSeeTitles: true });
  expect(await asked(player, false)).toEqual([true, 1]);
  await play({ assetId: asset.id, playersSeeTitles: false });
  expect(await asked(player, false)).toEqual([false, 1]);
  expect(await asked(dm, true)).toEqual([true, 1]);
});

it('takes a player\'s own track, and none of another campaign', async () => {
  const own = await track(player);
  expect(await mayAddTrack(campaignId, own, player, false)).toBe(true);
  expect(await mayAddTrack('another', own, player, true)).toBe(false);
  expect(await mayAddTrack(campaignId, { ...own, type: 'MAP', uploadedById: null }, dm, true)).toBe(false);
  expect(await mayAddTrack(campaignId, null, dm, true)).toBe(false);
});
