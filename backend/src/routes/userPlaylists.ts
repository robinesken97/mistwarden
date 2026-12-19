// Added for Mistwarden on 2026-12-05.
// ============================================
// A user's own playlists, kept in the Dashboard and played by reference in
// every campaign they run as GM (services/nowPlaying.ts loadPlaylist). Each
// is its owner's alone: anyone else gets 404. A track is audio of the
// server's library or the owner's own upload (mayKeepInOwnPlaylist). There
// is no campaign room here, so an edit or a delete reaches every campaign
// playing the playlist (playlistChanged, playlistDeletedEverywhere), as the
// campaign routes do for theirs. Mounted under /api/playlists.
// ============================================

import { Router, Response } from 'express';
import { AuthenticatedRequest } from '../middleware/rbac';
import { authenticated } from '../middleware/compose';
import { gmActionLimiter } from '../middleware/gmActionLimiter';
import { prisma } from '../config/database';
import { getSocketInstance } from '../websocket/utils';
import { playlistChanged, playlistDeletedEverywhere } from '../services/nowPlaying';
import { createPlaylist, mayKeepInOwnPlaylist, trackRows } from '../services/playlists';
import { include, invalid, MAX_PLAYLISTS, PlaylistSchema, UpdateSchema, view } from './campaignPlaylists';
import logger from '../utils/logger';

const router = Router();

const notFound = (res: Response) => res.status(404).json({ error: 'Not Found', message: 'Playlist not found' });
const findOwn = (userId: string, id: string) => prisma.atmospherePlaylist.findFirst({ where: { id, ownerUserId: userId }, include });

/** Whether every track is one the user may keep in their own playlist. */
async function allKeepable(userId: string, tracks: Array<{ assetId: string }>): Promise<boolean> {
  const assets = await prisma.asset.findMany({ where: { id: { in: tracks.map((t) => t.assetId) } }, select: { id: true, type: true, scope: true, uploadedById: true } });
  const byId = new Map(assets.map((a) => [a.id, a]));
  return tracks.every((t) => mayKeepInOwnPlaylist(byId.get(t.assetId) ?? null, userId));
}

const TRACKS_REFUSED = 'Every track must be audio from your own uploads or the server library';

/** GET /api/playlists — the caller's own playlists with their tracks. */
router.get('/', authenticated, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const playlists = await prisma.atmospherePlaylist.findMany({
      where: { ownerUserId: req.session.userId! },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      include,
    });
    return res.json({ playlists: playlists.map(view) });
  } catch (error) {
    logger.error('Error listing own playlists', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to load playlists.' });
  }
});

/** POST /api/playlists — make one of the caller's own. Body { name, shuffle?, tracks: [{ assetId, durationSeconds? }] }. */
router.post('/', authenticated, gmActionLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const parsed = PlaylistSchema.safeParse(req.body);
    if (!parsed.success) return invalid(res, parsed.error.issues[0]?.message);
    const userId = req.session.userId!;
    if ((await prisma.atmospherePlaylist.count({ where: { ownerUserId: userId } })) >= MAX_PLAYLISTS) {
      return invalid(res, `You can keep at most ${MAX_PLAYLISTS} playlists`);
    }
    if (!(await allKeepable(userId, parsed.data.tracks))) return invalid(res, TRACKS_REFUSED);
    const created = await createPlaylist({ ownerUserId: userId }, parsed.data, include);
    return res.status(201).json({ playlist: view(created) });
  } catch (error) {
    logger.error('Error creating an own playlist', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to create playlist.' });
  }
});

/**
 * PATCH /api/playlists/:playlistId — rename it, turn shuffle on or off, or
 * replace its tracks. Every campaign playing it goes on with its track and
 * takes the new order; one that has no track left goes quiet.
 */
router.patch('/:playlistId', authenticated, gmActionLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const parsed = UpdateSchema.safeParse(req.body);
    if (!parsed.success) return invalid(res, parsed.error.issues[0]?.message);
    const { playlistId } = req.params;
    const userId = req.session.userId!;
    if (!(await findOwn(userId, playlistId))) return notFound(res);
    const { name, shuffle, tracks } = parsed.data;
    if (tracks && !(await allKeepable(userId, tracks))) return invalid(res, TRACKS_REFUSED);
    await prisma.$transaction(async (tx) => {
      await tx.atmospherePlaylist.update({ where: { id: playlistId }, data: { name, shuffle } });
      if (tracks) {
        await tx.atmospherePlaylistTrack.deleteMany({ where: { playlistId } });
        await tx.atmospherePlaylistTrack.createMany({ data: trackRows(tracks).map((t) => ({ ...t, playlistId })) });
      }
    });
    await playlistChanged(getSocketInstance(), playlistId, userId);
    return res.json({ playlist: view((await findOwn(userId, playlistId))!) });
  } catch (error) {
    logger.error('Error updating an own playlist', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to update playlist.' });
  }
});

/** DELETE /api/playlists/:playlistId — delete it; every campaign playing it goes quiet, and moods naming it keep their tint and weather. */
router.delete('/:playlistId', authenticated, gmActionLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { playlistId } = req.params;
    const userId = req.session.userId!;
    const { count } = await prisma.atmospherePlaylist.deleteMany({ where: { id: playlistId, ownerUserId: userId } });
    if (count === 0) return notFound(res);
    await playlistDeletedEverywhere(getSocketInstance(), playlistId, userId);
    return res.status(204).end();
  } catch (error) {
    logger.error('Error deleting an own playlist', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to delete playlist.' });
  }
});

export default router;
