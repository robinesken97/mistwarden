// Added for Mistwarden on 2026-12-05.
/**
 * Import the optional starter music pack: CC BY 4.0 tracks by Kevin MacLeod
 * (incompetech.com), listed with their moods in starter-music.json. The
 * repository holds only that list; the MP3s are downloaded when this runs.
 *
 *   node dist/scripts/import-starter-music.js --dry-run                 # list what it would do, download nothing
 *   node dist/scripts/import-starter-music.js                           # import the tracks
 *   node dist/scripts/import-starter-music.js --campaign <campaignId>   # and make one playlist per mood there
 *
 * Each track becomes a GLOBAL audio asset, owned by no account, so every GM
 * on the instance can play it in any campaign (the rule in
 * services/nowPlaying.mayPlayAsset). It is held to an audio upload's rules:
 * the MAX_AUDIO_SIZE_MB limit and the check of its bytes; audio is not
 * re-encoded on upload either. Its description is the credit the licence
 * asks for. Playlists belong to a campaign, so they are made only for the
 * campaign named, named after the mood, and each of the campaign's moods of
 * that name without a playlist gets it (its starter moods are made first if
 * it never had them), so tapping Crypt plays the Crypt tracks.
 *
 * Safe to run again: a track already imported (the same file name, global
 * and owned by no account) is not downloaded again, an existing playlist of
 * the mood's name only gets the tracks it lacks, a mood whose playlist the
 * GM picked keeps it, and a track that failed is tried again.
 */

// Loads backend/.env, which the database client does not read itself.
import 'dotenv/config';
import { randomUUID } from 'crypto';
import { createWriteStream } from 'fs';
import fs from 'fs/promises';
import path from 'path';
import { Readable, Transform } from 'stream';
import { pipeline } from 'stream/promises';
import type { PrismaClient } from '@prisma/client';
import { createPrismaClient } from '../config/prismaClient';
import { deleteFile, ensureDirectory, getFilePath, getFileSizeLimit } from '../utils/fileUtils';
import { megabytes } from '../utils/campaignArchiveSize';
import { identifyAsset, displayName } from '../services/campaignImporter';
import { seedStarterMoods, STARTER_MOODS } from '../services/starterMoods';
import starterMusic from './starter-music.json';

export interface StarterTrack { title: string; mp3Url: string; durationSeconds: number; license: string }
export interface StarterManifest { moods: Array<{ name: string; tracks: StarterTrack[] }> }

/** The only licence the pack takes a track under. */
export const STARTER_LICENSE = 'CC-BY-4.0';
/** The tag every imported track carries, so the library can find the pack. */
export const STARTER_TAG = 'starter-music';

/** The credit for a track, in the form incompetech.com's FAQ gives. */
export function creditLine(title: string): string {
  return `${title} Kevin MacLeod (incompetech.com) Licensed under Creative Commons: By Attribution 4.0 https://creativecommons.org/licenses/by/4.0/`;
}

/** Writes `url` to `dest`, refusing more than `maxBytes`. */
export type Download = (url: string, dest: string, maxBytes: number) => Promise<void>;

class TooLarge extends Error {}

const downloadMp3: Download = async (url, dest, maxBytes) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(5 * 60 * 1000) });
  if (!res.ok || !res.body) throw new Error(`the source answered ${res.status}`);
  if (Number(res.headers.get('content-length')) > maxBytes) throw new TooLarge();
  let received = 0;
  const cap = new Transform({
    transform(chunk: Buffer, _enc, done) {
      received += chunk.length;
      done(received > maxBytes ? new TooLarge() : null, chunk);
    },
  });
  await pipeline(Readable.fromWeb(res.body), cap, createWriteStream(dest));
};

export interface StarterReport {
  imported: string[];
  existing: string[];
  /** Tracks not imported, with why. */
  skipped: Array<{ title: string; reason: string }>;
  playlistsCreated: string[];
  /** Playlists that existed, with how many tracks were added. */
  playlistsExtended: Array<{ name: string; added: number }>;
  /** Moods of the campaign given their mood's playlist. */
  moodsLinked: string[];
  /** Moods left without a playlist, with why. */
  moodsUnlinked: Array<{ name: string; reason: string }>;
}

export interface StarterOptions {
  dryRun?: boolean;
  campaignId?: string;
  manifest?: StarterManifest;
  download?: Download;
}

/** The file name a track's URL ends in, which is what an imported track is known by. */
const fileNameOf = (url: string) => decodeURIComponent(new URL(url).pathname.split('/').pop() ?? '');

export async function importStarterMusic(prisma: PrismaClient, options: StarterOptions = {}): Promise<StarterReport> {
  const { dryRun = false, campaignId, manifest = starterMusic as StarterManifest, download = downloadMp3 } = options;
  const report: StarterReport = { imported: [], existing: [], skipped: [], playlistsCreated: [], playlistsExtended: [], moodsLinked: [], moodsUnlinked: [] };
  if (campaignId && !(await prisma.campaign.findUnique({ where: { id: campaignId }, select: { id: true } }))) {
    throw new Error(`No campaign with the id ${campaignId}`);
  }

  // Each mood's tracks as asset ids, in its order; null for one that would be imported in a dry run.
  const moods: Array<{ name: string; tracks: Array<{ assetId: string | null; durationSeconds: number }> }> = [];
  for (const mood of manifest.moods) {
    const tracks: (typeof moods)[number]['tracks'] = [];
    for (const track of mood.tracks) {
      if (track.license !== STARTER_LICENSE) {
        report.skipped.push({ title: track.title, reason: `its licence is ${track.license}, not CC BY 4.0` });
        continue;
      }
      const originalName = fileNameOf(track.mp3Url);
      const found = await prisma.asset.findFirst({
        where: { type: 'AUDIO', scope: 'GLOBAL', uploadedById: null, originalName },
        select: { id: true },
      });
      if (found) {
        report.existing.push(track.title);
        tracks.push({ assetId: found.id, durationSeconds: track.durationSeconds });
      } else if (dryRun) {
        report.imported.push(track.title);
        tracks.push({ assetId: null, durationSeconds: track.durationSeconds });
      } else {
        try {
          const assetId = await storeTrack(prisma, track, mood.name, originalName, download);
          report.imported.push(track.title);
          tracks.push({ assetId, durationSeconds: track.durationSeconds });
        } catch (error) {
          const limit = getFileSizeLimit('AUDIO');
          const reason = error instanceof TooLarge
            ? `it is larger than the ${megabytes(limit)} an audio upload may be (MAX_AUDIO_SIZE_MB)`
            : error instanceof Error ? error.message : String(error);
          report.skipped.push({ title: track.title, reason });
        }
      }
    }
    moods.push({ name: mood.name, tracks });
  }

  if (!campaignId) return report;
  for (const mood of moods) {
    if (mood.tracks.length === 0) {
      report.moodsUnlinked.push({ name: mood.name, reason: 'none of its tracks was imported' });
      continue;
    }
    const playlist = await prisma.atmospherePlaylist.findFirst({
      where: { campaignId, name: mood.name },
      // The oldest of that name, the one linkMoods sets on the mood.
      orderBy: { createdAt: 'asc' },
      include: { tracks: { select: { assetId: true, position: true } } },
    });
    const have = new Set(playlist?.tracks.map((t) => t.assetId));
    const missing = mood.tracks.filter((t) => t.assetId === null || !have.has(t.assetId));
    if (playlist && missing.length === 0) continue;
    if (playlist) report.playlistsExtended.push({ name: mood.name, added: missing.length });
    else report.playlistsCreated.push(mood.name);
    if (dryRun) continue;
    const start = playlist ? Math.max(-1, ...playlist.tracks.map((t) => t.position)) + 1 : 0;
    const rows = missing.map((t, i) => ({ assetId: t.assetId!, position: start + i, durationSeconds: t.durationSeconds }));
    if (playlist) await prisma.atmospherePlaylistTrack.createMany({ data: rows.map((r) => ({ ...r, playlistId: playlist.id })) });
    else await prisma.atmospherePlaylist.create({ data: { campaignId, name: mood.name, tracks: { create: rows } } });
  }
  await linkMoods(prisma, campaignId, moods.filter((m) => m.tracks.length > 0).map((m) => m.name), dryRun, report);
  return report;
}

/**
 * Give each of the campaign's moods of a pack mood's name the playlist of
 * that name, where the mood has none: a playlist the GM picked is kept. A
 * campaign whose starter moods were never made gets them first, as listing
 * its moods would.
 */
async function linkMoods(prisma: PrismaClient, campaignId: string, names: string[], dryRun: boolean, report: StarterReport): Promise<void> {
  if (!dryRun) await seedStarterMoods(prisma, campaignId);
  const { moodsSeeded } = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { moodsSeeded: true } });
  for (const name of names) {
    // In a dry run, a campaign not seeded yet would get the starter moods, none with a playlist.
    const open = moodsSeeded
      ? await prisma.atmosphereMood.count({ where: { campaignId, name, playlistId: null } })
      : STARTER_MOODS.filter((m) => m.name === name).length;
    if (open === 0) continue;
    if (!dryRun) {
      const playlist = await prisma.atmospherePlaylist.findFirst({ where: { campaignId, name }, orderBy: { createdAt: 'asc' }, select: { id: true } });
      if (!playlist) continue;
      await prisma.atmosphereMood.updateMany({ where: { campaignId, name, playlistId: null }, data: { playlistId: playlist.id } });
    }
    report.moodsLinked.push(name);
  }
}

/** Download one track, check it as an audio upload is checked, and store it as a global asset. */
async function storeTrack(prisma: PrismaClient, track: StarterTrack, mood: string, originalName: string, download: Download): Promise<string> {
  // Stored where a global audio upload is (relocateUpload).
  const dir = getFilePath('AUDIO', 'GLOBAL');
  await ensureDirectory(dir);
  const id = randomUUID();
  // Under a name no serving route knows until its bytes say what it is.
  let filePath = path.join(dir, `${id}.importing`);
  try {
    await download(track.mp3Url, filePath, getFileSizeLimit('AUDIO'));
    const { size } = await fs.stat(filePath);
    if (size > getFileSizeLimit('AUDIO')) throw new TooLarge();
    const content = await identifyAsset(filePath, 'AUDIO', originalName);
    if (!content) throw new Error('its content is not an audio format an upload may be');
    const stored = path.join(dir, `${id}.${content.ext}`);
    await fs.rename(filePath, stored);
    filePath = stored;
    const row = await prisma.asset.create({
      data: {
        type: 'AUDIO',
        scope: 'GLOBAL',
        uploadedById: null,
        campaignId: null,
        filename: path.basename(filePath),
        originalName: displayName(originalName, 'AUDIO', content.ext),
        mimeType: content.mime,
        fileSize: size,
        filePath: filePath.replace(/\\/g, '/'),
        name: track.title,
        description: creditLine(track.title),
        tags: [STARTER_TAG, mood],
      },
      select: { id: true },
    });
    return row.id;
  } catch (error) {
    await deleteFile(filePath).catch(() => undefined);
    throw error;
  }
}

function printReport(report: StarterReport, dryRun: boolean, campaignId: string | undefined): void {
  const list = (heading: string, items: string[]) => {
    if (items.length === 0) return;
    console.log(`${heading} (${items.length}):`);
    for (const item of items) console.log(`  ${item}`);
  };
  list(dryRun ? 'Would download and import' : 'Imported', report.imported);
  list('Already imported', report.existing);
  list('Not imported', report.skipped.map((s) => `${s.title}: ${s.reason}`));
  list(dryRun ? 'Would create playlists' : 'Created playlists', report.playlistsCreated);
  list(dryRun ? 'Would add tracks to playlists' : 'Added tracks to playlists', report.playlistsExtended.map((p) => `${p.name}: ${p.added}`));
  list(dryRun ? 'Would give moods their playlist' : 'Gave moods their playlist', report.moodsLinked);
  list('Moods left without a playlist', report.moodsUnlinked.map((m) => `${m.name}: ${m.reason}`));
  if (!campaignId) console.log('\nNo playlists made: name a campaign with --campaign <id> to get one per mood there, set on its moods.');
  if (dryRun) console.log('\nRe-run without --dry-run to apply.');
}

/** --dry-run and --campaign <id>; anything else is refused. */
export function parseArgs(args: string[]): { dryRun: boolean; campaignId?: string } {
  const parsed: { dryRun: boolean; campaignId?: string } = { dryRun: false };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--dry-run') parsed.dryRun = true;
    else if (args[i] === '--campaign' && args[i + 1]) parsed.campaignId = args[++i];
    else throw new Error(`Unknown argument ${args[i]}. Usage: import-starter-music [--dry-run] [--campaign <campaignId>]`);
  }
  return parsed;
}

// Only run when invoked directly.
if (require.main === module) {
  let args: ReturnType<typeof parseArgs>;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error((error as Error).message);
    process.exit(2);
  }
  const prisma = createPrismaClient();
  console.log(args.dryRun ? 'DRY RUN — nothing will be downloaded or written\n' : 'Importing the starter music pack\n');
  importStarterMusic(prisma, args)
    .then((report) => {
      printReport(report, args.dryRun, args.campaignId);
      if (report.skipped.length > 0) process.exitCode = 1;
    })
    .catch((err) => {
      console.error(err instanceof Error ? err.message : err);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
