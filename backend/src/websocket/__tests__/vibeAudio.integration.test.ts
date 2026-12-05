/**
 * A switch of the time of day (the vibe) changes only the look: whatever a
 * period's stored audio says (a track, a free-text note from before the track
 * picker, a deleted or a stranger's asset), the switch neither plays nor
 * stops anything and tells the GM nothing about audio. Older campaigns carry
 * such values, so they must still switch cleanly.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import { prisma } from '../../config/database';
import {
  createWsTestServer,
  waitForEvent,
  expectNoEvent,
  WsTestServer,
} from '../../__tests__/helpers/websocket-test-server';

jest.setTimeout(20000);

const runId = randomUUID().slice(0, 8);
const email = (name: string) => `vibeaudio-${name}-${runId}@test.mistwarden.local`;

let server: WsTestServer;
let gmId: string;
let playerId: string;
let outsiderId: string;
let campaignId: string;
let gmCookie: string;
let playerCookie: string;
let trackId: string;
let strangersTrackId: string;

async function audioAsset(uploaderId: string, scope: 'USER' | 'GLOBAL', name: string): Promise<string> {
  const asset = await prisma.asset.create({
    data: {
      type: 'AUDIO', scope, uploadedById: uploaderId,
      filename: `${name}.mp3`, originalName: `${name}.mp3`, mimeType: 'audio/mpeg',
      fileSize: 1, filePath: `/nonexistent/${name}.mp3`, name,
    },
  });
  return asset.id;
}

async function storedState(): Promise<{ currentVibe: string | null; ambientAssetId: string | null }> {
  const campaign = await prisma.campaign.findUnique({
    where: { id: campaignId },
    select: { currentVibe: true, vibeSettings: true },
  });
  const settings = campaign?.vibeSettings as { atmosphereAudio?: { assetId?: string } | null } | null;
  return {
    currentVibe: campaign?.currentVibe ?? null,
    ambientAssetId: settings?.atmosphereAudio?.assetId ?? null,
  };
}

beforeAll(async () => {
  const [gm, player, outsider] = await Promise.all(
    ['dm', 'player', 'outsider'].map((name) =>
      prisma.user.create({
        data: { email: email(name), passwordHash: 'not-used-by-socket-auth', displayName: `VibeAudio ${name}` },
      })
    )
  );
  gmId = gm.id;
  playerId = player.id;
  outsiderId = outsider.id;

  campaignId = (await prisma.campaign.create({
    data: { name: `VibeAudio ${runId}`, ownerId: gmId, vibeSettings: {} },
  })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: gmId, campaignId, role: 'GM', characterIds: [] },
      { userId: playerId, campaignId, role: 'PLAYER', characterIds: [] },
    ],
  });

  trackId = await audioAsset(gmId, 'USER', 'battle-drums');
  strangersTrackId = await audioAsset(outsiderId, 'USER', 'private-recording');

  server = await createWsTestServer();
  gmCookie = await server.loginAs(gmId);
  playerCookie = await server.loginAs(playerId);
});

afterAll(async () => {
  await server?.close();
  await prisma.asset.deleteMany({ where: { uploadedById: { in: [gmId, outsiderId] } } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId, outsiderId] } } });
  await prisma.$disconnect();
});

describe('a time-of-day switch leaves the music alone', () => {
  const playing = { assetId: '', volume: 0.8, loop: true, source: 'track', version: 3 };

  it.each([
    ['a track', () => trackId],
    ['no track', () => null],
    ['a free-text note from the old field', () => 'birds_chirping.mp3'],
    ["a stranger's track", () => strangersTrackId],
    ['a deleted track', () => randomUUID()],
  ])('to a period with %s: nothing starts or stops, and no audio error', async (_label, audioOf) => {
    playing.assetId = trackId;
    await prisma.campaign.update({
      where: { id: campaignId },
      data: {
        currentVibe: null,
        vibeSettings: {
          enabled: true,
          periods: [{ name: 'chosen', hue: '#FF9966', filter: 'none', audio: audioOf() }],
          atmosphereAudio: playing,
        },
      },
    });
    const before = (await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } })).vibeSettings as Record<string, unknown>;

    const gm = await server.connectAndAuth(gmCookie, campaignId);
    const player = await server.connectAndAuth(playerCookie, campaignId);
    const vibe = waitForEvent(player, 'vibe.updated');
    const noAudio = expectNoEvent(player, 'atmosphere.audio.updated', 600);
    const noState = expectNoEvent(player, 'atmosphere.state', 600);
    const noError = expectNoEvent(gm, 'error', 600);
    gm.emit('vibe.update', { period: 'chosen' });
    await vibe;
    await Promise.all([noAudio, noState, noError]);

    expect(await storedState()).toEqual({ currentVibe: 'chosen', ambientAssetId: trackId });
    const after = (await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } })).vibeSettings as Record<string, unknown>;
    expect(after.atmosphereAudio).toEqual(before.atmosphereAudio);
    gm.disconnect();
    player.disconnect();
  });
});
