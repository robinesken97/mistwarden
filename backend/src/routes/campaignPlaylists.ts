// Added for Mistwarden on 2026-12-05.
// ============================================
// A campaign's playlists: the GM's ordered lists of audio tracks, played for
// the table from the Atmosphere panel (atmosphere.control, services/
// nowPlaying.ts). The GM's alone: players never see the list, only the track
// that plays. A track must be one the GM may play for this campaign, the
// rule the single-track picker uses. Mounted under /api/campaigns.
// ============================================

import { Router, Response } from 'express';
import { z } from 'zod';
import { AuthenticatedRequest } from '../middleware/rbac';
import { campaignGM, campaignMember } from '../middleware/compose';
import { gmActionLimiter } from '../middleware/gmActionLimiter';
import { prisma } from '../config/database';
import { getSocketInstance } from '../websocket/utils';
import { changeQueue, mayAddTrack, playlistDeleted, readTableMusic, reorderPlaylist, TableBusyError } from '../services/nowPlaying';
import { createPlaylist, trackRows } from '../services/playlists';
import { lookupVideoTitle, parseVideoId, youtubeEnabled } from '../services/youtube';
import logger from '../utils/logger';

const router = Router();

export const MAX_PLAYLISTS = 100;
const MAX_TRACKS = 200;

const TrackSchema = z.object({
  assetId: z.uuid({ error: 'Each track must be an audio asset id' }),
  durationSeconds: z.number().positive().max(24 * 60 * 60).nullable().optional(),
});
export const PlaylistSchema = z.object({
  name: z.string({ error: 'name is required' }).trim().min(1, { error: 'Give the playlist a name' }).max(80, { error: 'A playlist name is at most 80 characters' }),
  shuffle: z.boolean().optional(),
  tracks: z.array(TrackSchema).max(MAX_TRACKS, { error: `A playlist holds at most ${MAX_TRACKS} tracks` }),
});
export const UpdateSchema = PlaylistSchema.partial();

export const include = { tracks: { orderBy: [{ position: 'asc' as const }, { id: 'asc' as const }], include: { asset: { select: { name: true } } } } };
export type Loaded = NonNullable<Awaited<ReturnType<typeof findPlaylist>>>;

function findPlaylist(campaignId: string, id: string) {
  return prisma.atmospherePlaylist.findFirst({ where: { id, campaignId }, include });
}

export function view(p: Loaded) {
  return {
    id: p.id,
    name: p.name,
    shuffle: p.shuffle,
    tracks: p.tracks.map((t) => ({ id: t.id, assetId: t.assetId, name: t.asset.name, durationSeconds: t.durationSeconds })),
  };
}

export const invalid = (res: Response, message: string | undefined) =>
  res.status(400).json({ error: 'Validation Error', message: message ?? 'Invalid playlist' });

/** The playlist is stored; a table that kept clashing is logged (TableBusyError) and takes it at its next change. */
export const tableLater = (error: unknown) => {
  if (!(error instanceof TableBusyError)) throw error;
};

/** The first track the GM may not play for this campaign, or null. */
async function refusedTrack(campaignId: string, userId: string, tracks: Array<{ assetId: string }>): Promise<string | null> {
  for (const { assetId } of tracks) {
    const asset = await prisma.asset.findUnique({ where: { id: assetId } });
    if (!(await mayAddTrack(campaignId, asset, userId, true))) return assetId;
  }
  return null;
}

/** GET /api/campaigns/:campaignId/playlists — the campaign's playlists with their tracks (GM only). */
router.get('/:campaignId/playlists', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const playlists = await prisma.atmospherePlaylist.findMany({
      where: { campaignId: req.params.campaignId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      include,
    });
    return res.json({ playlists: playlists.map(view) });
  } catch (error) {
    logger.error('Error listing playlists', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to load playlists.' });
  }
});

/** POST /api/campaigns/:campaignId/playlists — make a playlist. Body { name, shuffle?, tracks: [{ assetId, durationSeconds? }] }. */
router.post('/:campaignId/playlists', campaignGM, gmActionLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const parsed = PlaylistSchema.safeParse(req.body);
    if (!parsed.success) return invalid(res, parsed.error.issues[0]?.message);
    const { campaignId } = req.params;
    if ((await prisma.atmospherePlaylist.count({ where: { campaignId } })) >= MAX_PLAYLISTS) {
      return invalid(res, `A campaign holds at most ${MAX_PLAYLISTS} playlists`);
    }
    if (await refusedTrack(campaignId, req.session.userId!, parsed.data.tracks)) {
      return invalid(res, 'Every track must be an audio track available to this campaign');
    }
    const created = await createPlaylist({ campaignId }, parsed.data, include);
    return res.status(201).json({ playlist: view(created) });
  } catch (error) {
    logger.error('Error creating a playlist', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to create playlist.' });
  }
});

/**
 * PATCH /api/campaigns/:campaignId/playlists/:playlistId — rename it, turn
 * shuffle on or off, or replace its tracks (in the order sent). A playlist
 * that is playing goes on with its track and takes the new order.
 */
router.patch('/:campaignId/playlists/:playlistId', campaignGM, gmActionLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const parsed = UpdateSchema.safeParse(req.body);
    if (!parsed.success) return invalid(res, parsed.error.issues[0]?.message);
    const { campaignId, playlistId } = req.params;
    const userId = req.session.userId!;
    if (!(await findPlaylist(campaignId, playlistId))) return res.status(404).json({ error: 'Not Found', message: 'Playlist not found' });
    const { name, shuffle, tracks } = parsed.data;
    if (tracks && (await refusedTrack(campaignId, userId, tracks))) {
      return invalid(res, 'Every track must be an audio track available to this campaign');
    }
    await prisma.$transaction(async (tx) => {
      await tx.atmospherePlaylist.update({ where: { id: playlistId }, data: { name, shuffle } });
      if (tracks) {
        await tx.atmospherePlaylistTrack.deleteMany({ where: { playlistId } });
        await tx.atmospherePlaylistTrack.createMany({ data: trackRows(tracks).map((t) => ({ ...t, playlistId })) });
      }
    });
    await reorderPlaylist(getSocketInstance(), campaignId, playlistId, userId).catch(tableLater);
    return res.json({ playlist: view((await findPlaylist(campaignId, playlistId))!) });
  } catch (error) {
    logger.error('Error updating a playlist', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to update playlist.' });
  }
});

/** DELETE /api/campaigns/:campaignId/playlists/:playlistId — delete it; if it is playing, the table goes quiet. */
router.delete('/:campaignId/playlists/:playlistId', campaignGM, gmActionLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, playlistId } = req.params;
    const { count } = await prisma.atmospherePlaylist.deleteMany({ where: { id: playlistId, campaignId } });
    if (count === 0) return res.status(404).json({ error: 'Not Found', message: 'Playlist not found' });
    await playlistDeleted(getSocketInstance(), campaignId, playlistId, req.session.userId!).catch(tableLater);
    return res.status(204).end();
  } catch (error) {
    logger.error('Error deleting a playlist', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to delete playlist.' });
  }
});

/**
 * POST /api/campaigns/:campaignId/youtube/lookup — read a pasted YouTube link
 * (the GM, or a player while the GM lets players add to the queue; Mistwarden). Body { url }. Answers { videoId, title }, the title
 * from YouTube's oEmbed endpoint or null when it could not be asked, so the GM
 * types one. 404 while the instance has YouTube switched off.
 */
router.post('/:campaignId/youtube/lookup', campaignMember, gmActionLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!youtubeEnabled()) return res.status(404).json({ error: 'Not Found', message: 'YouTube is switched off on this server' });
    if (req.campaignMembership?.role !== 'GM' && !(await readTableMusic(req.params.campaignId))?.playersMayQueue) {
      return res.status(403).json({ error: 'Forbidden', message: 'The DM has not opened the queue to players' });
    }
    const videoId = parseVideoId((req.body as { url?: unknown } | undefined)?.url);
    if (!videoId) {
      return res.status(400).json({ error: 'Validation Error', message: 'Paste a link to one YouTube video (watch, youtu.be, shorts or embed)' });
    }
    const found = await lookupVideoTitle(videoId);
    if ('refused' in found) {
      return res.status(422).json({ error: 'Unprocessable Entity', message: 'YouTube says this video does not exist or may not be played on other sites' });
    }
    return res.json({ videoId, title: found.title });
  } catch (error) {
    logger.error('Error reading a YouTube link', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to read the link.' });
  }
});

/**
 * GET /api/campaigns/:campaignId/atmosphere/queue — what plays now and the
 * queue (GM only; Mistwarden), as members are sent it: no file ids.
 */
router.get('/:campaignId/atmosphere/queue', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const state = await readTableMusic(req.params.campaignId);
    if (!state) return res.status(404).json({ error: 'Not Found', message: 'Campaign not found' });
    return res.json({ state });
  } catch (error) {
    logger.error('Error reading the queue', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to read the queue.' });
  }
});

/**
 * POST /api/campaigns/:campaignId/atmosphere/queue — add to the queue as the
 * GM, as the socket's atmosphere.queue { action: 'add' } does.
 * Body { assetId } or { videoId, title? }, and at: 'next' | 'end' (default end).
 */
router.post('/:campaignId/atmosphere/queue', campaignGM, gmActionLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const outcome = await changeQueue(getSocketInstance(), req.params.campaignId, req.session.userId!, true, {
      action: 'add', assetId: body.assetId, videoId: body.videoId, title: body.title, at: body.at,
    });
    if (!outcome.ok) return res.status(400).json({ error: 'Validation Error', message: outcome.message });
    return res.status(201).json({ state: outcome.state && (await readTableMusic(req.params.campaignId)) });
  } catch (error) {
    logger.error('Error adding to the queue', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to add to the queue.' });
  }
});

export default router;
