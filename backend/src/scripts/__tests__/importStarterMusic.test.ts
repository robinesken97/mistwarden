/**
 * The starter music importer against a real database, with the download
 * mocked: no test reaches the network.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import { randomUUID } from 'crypto';
import { prisma, createTestUser, createTestCampaign, cleanupUsers } from '../../__tests__/helpers/db';
import { mp3, pdf } from '../../__tests__/helpers/wholeFiles';
import { mayPlayAsset } from '../../services/nowPlaying';
import { storedFilePath } from '../../utils/storedPath';
import { seedStarterMoods } from '../../services/starterMoods';
import {
  importStarterMusic,
  creditLine,
  parseArgs,
  STARTER_TAG,
  type Download,
  type StarterManifest,
} from '../import-starter-music';
import starterMusic from '../starter-music.json';

// Names no other suite uses, so the global rows this makes are this run's alone.
const run = randomUUID().slice(0, 8);
const url = (name: string) => `https://music.test/mp3/${encodeURIComponent(`${name} ${run}`)}.mp3`;
const track = (title: string, license = 'CC-BY-4.0') => ({ title, mp3Url: url(title), durationSeconds: 60, license });

const manifest: StarterManifest = {
  moods: [
    { name: 'Crypt', tracks: [track('Low Bells'), track('Not Free', 'CC-BY-NC-4.0'), track('Long Hall')] },
    { name: 'Tavern', tracks: [track('Ale Song')] },
  ],
};

let gmId: string;
let campaignId: string;
const downloaded: string[] = [];
const fakeDownload: Download = async (source, dest) => {
  downloaded.push(source);
  await fs.promises.writeFile(dest, mp3(true));
};

beforeAll(async () => {
  gmId = (await createTestUser({ displayName: 'Starter GM' })).id;
  campaignId = (await createTestCampaign(gmId)).id;
  await prisma.campaignMembership.create({ data: { userId: gmId, campaignId, role: 'GM' } });
});

beforeEach(() => {
  downloaded.length = 0;
});

afterAll(async () => {
  await prisma.asset.deleteMany({ where: { originalName: { endsWith: ` ${run}.mp3` } } });
  await prisma.campaign.deleteMany({ where: { ownerId: gmId } });
  await cleanupUsers([gmId]);
  await prisma.$disconnect();
});

const starterAssets = () => prisma.asset.findMany({ where: { originalName: { endsWith: ` ${run}.mp3` } }, orderBy: { name: 'asc' } });
const playlists = () =>
  prisma.atmospherePlaylist.findMany({
    where: { campaignId },
    orderBy: { name: 'asc' },
    include: { tracks: { orderBy: { position: 'asc' }, include: { asset: { select: { name: true } } } } },
  });

describe('the credit', () => {
  it('is the FAQ form with the title in front', () => {
    expect(creditLine('Low Bells')).toBe(
      'Low Bells Kevin MacLeod (incompetech.com) Licensed under Creative Commons: By Attribution 4.0 https://creativecommons.org/licenses/by/4.0/'
    );
  });
});

describe('the shipped manifest', () => {
  it('lists only CC BY 4.0 tracks from incompetech.com, metadata only', () => {
    const tracks = (starterMusic as StarterManifest).moods.flatMap((m) => m.tracks);
    expect(tracks.length).toBeGreaterThan(0);
    for (const t of tracks) {
      expect(t.license).toBe('CC-BY-4.0');
      expect(t.mp3Url).toMatch(/^https:\/\/incompetech\.com\/music\/royalty-free\/mp3-royaltyfree\/[^/]+\.mp3$/);
    }
  });
});

describe('importStarterMusic', () => {
  it('in a dry run lists what it would do and downloads and writes nothing', async () => {
    const report = await importStarterMusic(prisma, { dryRun: true, campaignId, manifest, download: fakeDownload });
    expect(report.imported).toEqual(['Low Bells', 'Long Hall', 'Ale Song']);
    expect(report.playlistsCreated).toEqual(['Crypt', 'Tavern']);
    expect(report.moodsLinked).toEqual(['Crypt', 'Tavern']);
    expect(downloaded).toEqual([]);
    expect(await starterAssets()).toEqual([]);
    expect(await playlists()).toEqual([]);
    // Not even the starter moods are made.
    expect(await prisma.atmosphereMood.count({ where: { campaignId } })).toBe(0);
    expect((await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } })).moodsSeeded).toBe(false);
  });

  it('imports each CC BY track as a global audio asset with its credit, and one playlist per mood', async () => {
    const report = await importStarterMusic(prisma, { campaignId, manifest, download: fakeDownload });
    expect(report.imported).toEqual(['Low Bells', 'Long Hall', 'Ale Song']);
    expect(report.skipped).toEqual([{ title: 'Not Free', reason: 'its licence is CC-BY-NC-4.0, not CC BY 4.0' }]);
    // The track under another licence is never even downloaded.
    expect(downloaded).toEqual([url('Low Bells'), url('Long Hall'), url('Ale Song')]);

    const assets = await starterAssets();
    expect(assets.map((a) => a.name)).toEqual(['Ale Song', 'Long Hall', 'Low Bells']);
    for (const a of assets) {
      expect(a).toMatchObject({ type: 'AUDIO', scope: 'GLOBAL', uploadedById: null, campaignId: null, mimeType: 'audio/mpeg' });
      expect(a.description).toBe(creditLine(a.name));
      expect(a.tags).toContain(STARTER_TAG);
      expect(a.filePath).toMatch(/audio\/global\/[0-9a-f-]+\.mp3$/);
      expect(fs.existsSync(storedFilePath(a.filePath))).toBe(true);
      // Any GM may play it in their campaign.
      expect(await mayPlayAsset(campaignId, a, gmId)).toBe(true);
    }

    const lists = await playlists();
    expect(lists.map((p) => [p.name, p.tracks.map((t) => t.asset.name)])).toEqual([
      ['Crypt', ['Low Bells', 'Long Hall']],
      ['Tavern', ['Ale Song']],
    ]);
    expect(lists[0].tracks.map((t) => [t.position, t.durationSeconds])).toEqual([[0, 60], [1, 60]]);

    // The campaign had no moods yet: it gets the starter moods, and Crypt and Tavern play their playlists.
    expect(report.moodsLinked).toEqual(['Crypt', 'Tavern']);
    const moods = await prisma.atmosphereMood.findMany({ where: { campaignId }, orderBy: { position: 'asc' } });
    const byName = new Map(lists.map((p) => [p.name, p.id]));
    expect(moods.map((m) => [m.name, m.playlistId])).toEqual([
      ['Crypt', byName.get('Crypt')],
      ['Misty Forest', null],
      ['Haunted House', null],
      ['Thunderstorm', null],
      ['Tavern', byName.get('Tavern')],
      ['Campfire', null],
    ]);
  });

  it('run again, downloads nothing and duplicates nothing', async () => {
    const report = await importStarterMusic(prisma, { campaignId, manifest, download: fakeDownload });
    expect(report.imported).toEqual([]);
    expect(report.existing).toEqual(['Low Bells', 'Long Hall', 'Ale Song']);
    expect(report.playlistsCreated).toEqual([]);
    expect(report.playlistsExtended).toEqual([]);
    expect(report.moodsLinked).toEqual([]);
    expect(downloaded).toEqual([]);
    expect(await prisma.atmosphereMood.count({ where: { campaignId } })).toBe(6);
    expect(await starterAssets()).toHaveLength(3);
    expect((await playlists()).map((p) => p.tracks.length)).toEqual([2, 1]);
  });

  it('adds a new track to the mood playlist that exists, after its tracks', async () => {
    const more: StarterManifest = { moods: [{ name: 'Tavern', tracks: [track('Ale Song'), track('Last Round')] }] };
    const report = await importStarterMusic(prisma, { campaignId, manifest: more, download: fakeDownload });
    expect(report.imported).toEqual(['Last Round']);
    expect(report.playlistsExtended).toEqual([{ name: 'Tavern', added: 1 }]);
    const tavern = (await playlists()).find((p) => p.name === 'Tavern')!;
    expect(tavern.tracks.map((t) => [t.asset.name, t.position])).toEqual([['Ale Song', 0], ['Last Round', 1]]);
  });

  it('without a campaign imports the tracks and makes no playlist', async () => {
    const solo: StarterManifest = { moods: [{ name: 'Campfire', tracks: [track('Embers')] }] };
    const report = await importStarterMusic(prisma, { manifest: solo, download: fakeDownload });
    expect(report.imported).toEqual(['Embers']);
    expect(report.playlistsCreated).toEqual([]);
    expect(await prisma.atmospherePlaylist.count({ where: { name: 'Campfire', campaign: { ownerId: gmId } } })).toBe(0);
  });

  it('refuses a file whose bytes are not audio, keeps nothing of it, and tries again next run', async () => {
    const bad: StarterManifest = { moods: [{ name: 'Crypt', tracks: [track('Handout')] }] };
    const document: Download = async (_source, dest) => fs.promises.writeFile(dest, pdf());
    const report = await importStarterMusic(prisma, { manifest: bad, download: document });
    expect(report.skipped).toEqual([{ title: 'Handout', reason: 'its content is not an audio format an upload may be' }]);
    expect((await starterAssets()).map((a) => a.name)).not.toContain('Handout');

    const again = await importStarterMusic(prisma, { manifest: bad, download: fakeDownload });
    expect(again.imported).toEqual(['Handout']);
  });

  it('refuses a download over the audio upload limit', async () => {
    const big: StarterManifest = { moods: [{ name: 'Crypt', tracks: [track('Too Long')] }] };
    const tooBig: Download = async (_source, dest, maxBytes) => fs.promises.writeFile(dest, Buffer.concat([mp3(true), Buffer.alloc(maxBytes)]));
    const report = await importStarterMusic(prisma, { manifest: big, download: tooBig });
    expect(report.skipped).toEqual([{ title: 'Too Long', reason: expect.stringContaining('MAX_AUDIO_SIZE_MB') }]);
    expect((await starterAssets()).map((a) => a.name)).not.toContain('Too Long');
  });

  it('keeps a playlist the GM picked for a mood, and links the others', async () => {
    const own = (await createTestCampaign(gmId)).id;
    await seedStarterMoods(prisma, own);
    const mine = await prisma.atmospherePlaylist.create({ data: { campaignId: own, name: 'My crypt songs' } });
    await prisma.atmosphereMood.updateMany({ where: { campaignId: own, name: 'Crypt' }, data: { playlistId: mine.id } });

    const report = await importStarterMusic(prisma, { campaignId: own, manifest, download: fakeDownload });
    expect(report.moodsLinked).toEqual(['Tavern']);
    const moods = await prisma.atmosphereMood.findMany({ where: { campaignId: own }, include: { playlist: true } });
    expect(moods.find((m) => m.name === 'Crypt')!.playlistId).toBe(mine.id);
    expect(moods.find((m) => m.name === 'Tavern')!.playlist!.name).toBe('Tavern');
    expect(moods).toHaveLength(6);
  });

  it('leaves a mood none of whose tracks was imported without a playlist, and says so', async () => {
    const own = (await createTestCampaign(gmId)).id;
    const none: StarterManifest = { moods: [{ name: 'Thunderstorm', tracks: [track('Not Free', 'CC-BY-NC-4.0')] }] };
    const report = await importStarterMusic(prisma, { campaignId: own, manifest: none, download: fakeDownload });
    expect(report.moodsUnlinked).toEqual([{ name: 'Thunderstorm', reason: 'none of its tracks was imported' }]);
    expect(report.moodsLinked).toEqual([]);
    expect((await prisma.atmosphereMood.findFirstOrThrow({ where: { campaignId: own, name: 'Thunderstorm' } })).playlistId).toBeNull();
    expect(await prisma.atmospherePlaylist.count({ where: { campaignId: own } })).toBe(0);
  });

  it('refuses a campaign that does not exist', async () => {
    await expect(importStarterMusic(prisma, { campaignId: randomUUID(), manifest, download: fakeDownload })).rejects.toThrow('No campaign');
  });
});

describe('parseArgs', () => {
  it('reads --dry-run and --campaign, and refuses anything else', () => {
    expect(parseArgs(['--dry-run', '--campaign', 'abc'])).toEqual({ dryRun: true, campaignId: 'abc' });
    expect(parseArgs([])).toEqual({ dryRun: false });
    expect(() => parseArgs(['--campaign'])).toThrow('Usage');
    expect(() => parseArgs(['--force'])).toThrow('Unknown argument --force');
  });
});
