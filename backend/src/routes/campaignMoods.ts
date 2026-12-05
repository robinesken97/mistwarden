// Added for Mistwarden on 2026-12-05.
// ============================================
// A campaign's moods: one tap for the map's tint, the weather and a playlist,
// put in force through atmosphere.control { action: 'mood' } (services/
// nowPlaying.ts activateMood). The GM's alone: players are sent the tint and
// the weather, never the list. A campaign gets the starter moods the first
// time its moods are listed, once. Mounted under /api/campaigns.
// ============================================

import { Router, Response } from 'express';
import type { AtmosphereMood } from '@prisma/client';
import { AuthenticatedRequest } from '../middleware/rbac';
import { campaignGM } from '../middleware/compose';
import { gmActionLimiter } from '../middleware/gmActionLimiter';
import { prisma } from '../config/database';
import { getSocketInstance } from '../websocket/utils';
import { ATMOSPHERE_EFFECTS } from '../services/atmosphereAudio';
import { retintMood } from '../services/nowPlaying';
import { MAX_MOODS, MoodSchema } from '../validators/moods';
import logger from '../utils/logger';

const router = Router();

/** The moods every campaign starts with; their playlists are the GM's to pick. */
export const STARTER_MOODS: ReadonlyArray<{ name: string; hue: string; effect: (typeof ATMOSPHERE_EFFECTS)[number] | null }> = [
  { name: 'Crypt', hue: '#3b2a5e', effect: 'mist' },
  { name: 'Misty Forest', hue: '#2f4a3a', effect: 'mist' },
  { name: 'Haunted House', hue: '#5a1f2a', effect: 'mist' },
  { name: 'Thunderstorm', hue: '#2b3550', effect: 'rain' },
  { name: 'Tavern', hue: '#7a4a1e', effect: null },
  { name: 'Campfire', hue: '#9a4d16', effect: 'sparkles' },
];

const UpdateSchema = MoodSchema.partial();

const view = (m: AtmosphereMood) => ({ id: m.id, name: m.name, hue: m.hue, effect: m.effect, playlistId: m.playlistId });

const invalid = (res: Response, message: string | undefined) =>
  res.status(400).json({ error: 'Validation Error', message: message ?? 'Invalid mood' });

/** Whether `playlistId` is none or one of this campaign's playlists. */
async function playlistOfCampaign(campaignId: string, playlistId: string | null | undefined): Promise<boolean> {
  return !playlistId || !!(await prisma.atmospherePlaylist.findFirst({ where: { id: playlistId, campaignId }, select: { id: true } }));
}

/** Add the starter moods to a campaign that never had them; claimed in the same transaction, so twice at once adds them once. */
async function seedStarterMoods(campaignId: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.campaign.updateMany({ where: { id: campaignId, moodsSeeded: false }, data: { moodsSeeded: true } });
    if (count === 1) {
      await tx.atmosphereMood.createMany({ data: STARTER_MOODS.map((m, position) => ({ ...m, campaignId, position })) });
    }
  });
}

/** GET /api/campaigns/:campaignId/moods — the campaign's moods in their order (GM only). */
router.get('/:campaignId/moods', campaignGM, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId } = req.params;
    await seedStarterMoods(campaignId);
    const moods = await prisma.atmosphereMood.findMany({ where: { campaignId }, orderBy: [{ position: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }] });
    return res.json({ moods: moods.map(view) });
  } catch (error) {
    logger.error('Error listing moods', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to load moods' });
  }
});

/** POST /api/campaigns/:campaignId/moods — make a mood. Body { name, hue, effect?, playlistId? }; it goes last. */
router.post('/:campaignId/moods', campaignGM, gmActionLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const parsed = MoodSchema.safeParse(req.body);
    if (!parsed.success) return invalid(res, parsed.error.issues[0]?.message);
    const { campaignId } = req.params;
    if ((await prisma.atmosphereMood.count({ where: { campaignId } })) >= MAX_MOODS) {
      return invalid(res, `A campaign holds at most ${MAX_MOODS} moods`);
    }
    if (!(await playlistOfCampaign(campaignId, parsed.data.playlistId))) return invalid(res, 'The playlist must be one of this campaign');
    const last = await prisma.atmosphereMood.aggregate({ where: { campaignId }, _max: { position: true } });
    const created = await prisma.atmosphereMood.create({
      data: {
        campaignId,
        name: parsed.data.name,
        hue: parsed.data.hue,
        effect: parsed.data.effect ?? null,
        playlistId: parsed.data.playlistId ?? null,
        position: (last._max.position ?? -1) + 1,
      },
    });
    return res.status(201).json({ mood: view(created) });
  } catch (error) {
    logger.error('Error creating a mood', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to create mood' });
  }
});

/** PATCH /api/campaigns/:campaignId/moods/:moodId — change any of its fields; the mood in force shows a new tint at once. */
router.patch('/:campaignId/moods/:moodId', campaignGM, gmActionLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const parsed = UpdateSchema.safeParse(req.body);
    if (!parsed.success) return invalid(res, parsed.error.issues[0]?.message);
    const { campaignId, moodId } = req.params;
    if (!(await prisma.atmosphereMood.findFirst({ where: { id: moodId, campaignId }, select: { id: true } }))) {
      return res.status(404).json({ error: 'Not Found', message: 'Mood not found' });
    }
    if (!(await playlistOfCampaign(campaignId, parsed.data.playlistId))) return invalid(res, 'The playlist must be one of this campaign');
    const updated = await prisma.atmosphereMood.update({ where: { id: moodId }, data: parsed.data });
    await retintMood(getSocketInstance(), campaignId, req.session.userId!, moodId, updated.hue);
    return res.json({ mood: view(updated) });
  } catch (error) {
    logger.error('Error updating a mood', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to update mood' });
  }
});

/** DELETE /api/campaigns/:campaignId/moods/:moodId — delete it; if it is in force, its tint goes (the weather and music stay). */
router.delete('/:campaignId/moods/:moodId', campaignGM, gmActionLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { campaignId, moodId } = req.params;
    const { count } = await prisma.atmosphereMood.deleteMany({ where: { id: moodId, campaignId } });
    if (count === 0) return res.status(404).json({ error: 'Not Found', message: 'Mood not found' });
    await retintMood(getSocketInstance(), campaignId, req.session.userId!, moodId, null);
    return res.status(204).end();
  } catch (error) {
    logger.error('Error deleting a mood', { err: error });
    return res.status(500).json({ error: 'Internal Server Error', message: 'Failed to delete mood' });
  }
});

export default router;
