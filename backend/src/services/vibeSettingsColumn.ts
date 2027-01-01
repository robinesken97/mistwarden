// ============================================
// Writing a campaign's vibe settings, a part at a time
// ============================================
//
// `Campaign.vibeSettings` is one JSON column holding two things written by
// different hands: the vibe periods (the period editor) and the music (the
// table's live controls, services/nowPlaying.ts). Each writer used to read the
// whole column and write it back with its part changed, so two writes close
// together lost one: periods saved as the track changed put the old track
// back, and the other way round. Each writer here changes its own part in
// one statement, so neither can undo the other.

import { prisma } from '../config/database';

/**
 * Replace the period editor's part of the column (the periods, `enabled` and
 * anything else it sends), keeping the track as it is stored
 * at that moment. The caller's own value for it is ignored: only the live
 * controls set it, after checking the track may be played.
 */
export async function replaceVibeSettingsKeepingLive(campaignId: string, settings: Record<string, unknown>): Promise<void> {
  const { atmosphereAudio: _live, ...incoming } = settings;
  await prisma.$executeRaw`
    UPDATE "Campaign"
    SET "vibeSettings" = ${JSON.stringify(incoming)}::jsonb || (
          SELECT COALESCE(jsonb_object_agg(key, value), '{}'::jsonb)
          FROM jsonb_each(CASE WHEN jsonb_typeof("vibeSettings") = 'object' THEN "vibeSettings" ELSE '{}'::jsonb END)
          WHERE key = 'atmosphereAudio'
        ),
        "updatedAt" = NOW()
    WHERE id = ${campaignId}`;
}
