// ============================================
// What saving the vibe periods does to the table
// ============================================
//
// Every member's page shows the periods and the vibe's tint, so a save sends
// each of them the periods as saved and the vibe they leave. The vibe (shown
// as Time of Day) is visuals only: music comes from moods and the Atmosphere
// panel, so neither a save nor a switch touches what is playing. A period's
// stored `audio` is still read and checked (old campaigns and archives carry
// it) but never played.

import { Server } from 'socket.io';
import type { Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { findVibePeriod, normalizeVibeSettings } from '../utils/vibe-presets';
import { vibePeriodAudioAssetId } from '../utils/vibeAudio';
import { getSocketInstance, sendSystemMessage } from '../websocket/utils';
import { resendSightAfterChange } from '../websocket/shared';
import { lightsDecidingPeriod, type TimeOfDay } from '../utils/lightsDecide';
import { resendInitiative } from './initiative';
import logger from '../utils/logger';
import type { VibeSettingsInput } from '../validators/campaigns';
import { canReadAsset } from './permissions';
import { sendByRole, vibeSettingsFor } from './nowPlaying';
import { replaceVibeSettingsKeepingLive } from './vibeSettingsColumn';

/**
 * Why a period's track cannot be saved, or null when each can be. A period's
 * audio is no longer played, but older clients and archives still send it, so
 * a save keeps asking the question the ambient setter asks: may this GM open
 * this track to the room? Never as an admin, for the same reason the setter
 * refuses that.
 */
export async function vibeAudioRefusal(
  campaignId: string,
  actingUserId: string,
  settings: Pick<VibeSettingsInput, 'periods'>,
): Promise<string | null> {
  const checked = new Map<string, boolean>();
  for (const period of settings.periods) {
    if (period.audio === null) continue;
    const assetId = vibePeriodAudioAssetId(period.audio);
    let allowed = false;
    if (assetId) {
      if (checked.has(assetId)) {
        allowed = checked.get(assetId) === true;
      } else {
        const asset = await prisma.asset.findUnique({ where: { id: assetId } });
        allowed = !!asset
          && asset.type === 'AUDIO'
          && !(asset.scope === 'CAMPAIGN' && asset.campaignId !== campaignId)
          && (await canReadAsset(asset, actingUserId, false));
        checked.set(assetId, allowed);
      }
    }
    if (!allowed) return `The "${period.name}" period's audio must be an audio track available to this campaign, or none`;
  }
  return null;
}

/**
 * Save a campaign's vibe settings, for both routes that take them. The
 * stored track and weather are kept (replaceVibeSettingsKeepingLive); the period in
 * force stays the vibe under its saved spelling, written only while it is
 * still the one read, so a switch made meanwhile stands, and the vibe ends
 * once that period is renamed or deleted. The table is then told
 * (announceVibeSave). The periods' tracks must have passed vibeAudioRefusal.
 */
export async function saveVibeSettings(
  campaignId: string,
  actingUserId: string,
  settings: VibeSettingsInput,
): Promise<{ vibeSettings: Prisma.JsonValue; currentVibe: string | null }> {
  const before = await prisma.campaign.findUnique({
    where: { id: campaignId },
    select: { currentVibe: true, vibeSettings: true },
  });
  await replaceVibeSettingsKeepingLive(campaignId, settings);
  const vibeBefore = before?.currentVibe ?? null;
  const vibeAfter = vibeAfterSave(settings, vibeBefore);
  if (vibeAfter !== vibeBefore) {
    await prisma.campaign.updateMany({
      where: { id: campaignId, currentVibe: vibeBefore },
      data: { currentVibe: vibeAfter },
    });
  }
  const saved = await prisma.campaign.findUniqueOrThrow({
    where: { id: campaignId },
    select: { vibeSettings: true, currentVibe: true },
  });

  // The save is stored; a failure to tell the table is logged, and the
  // pages catch up when they next load the campaign.
  try {
    const io = getSocketInstance();
    await announceVibeSave(io, campaignId, actingUserId, saved);
    // Ticking lights decide on the period in force, or deleting that period.
    await resendSightIfLightsTurned(io, campaignId, before, saved);
  } catch (err) {
    logger.warn('Vibe save not broadcast', { err, campaignId });
  }
  return saved;
}

/**
 * The vibe a save leaves: the period in force under its saved spelling, or
 * none once it is renamed or deleted. Periods are matched ignoring case, as
 * a switch matches them, so a change only to a period's capitals keeps it in
 * force; pages match the stored name exactly, so it takes the new spelling.
 */
export function vibeAfterSave(saved: { periods: readonly { name: string }[] }, currentVibe: string | null): string | null {
  if (!currentVibe) return null;
  return findVibePeriod(saved, currentVibe)?.name ?? null;
}


/**
 * Tell the table about a save: every member is sent the periods and the vibe
 * as stored, the music in them as each may read it (vibeSettingsFor). What is
 * playing is left alone.
 */
export async function announceVibeSave(
  io: Server,
  campaignId: string,
  actingUserId: string,
  saved: { currentVibe: string | null; vibeSettings: Prisma.JsonValue },
): Promise<void> {
  const timestamp = new Date().toISOString();
  await sendByRole(io, campaignId, (s, isGM) => s.emit('vibe.settings.updated', {
    campaignId,
    vibeSettings: vibeSettingsFor(saved.vibeSettings, isGM),
    currentVibe: saved.currentVibe,
    updatedBy: actingUserId,
    timestamp,
  }));
}

/**
 * When the time of day turns Global light off on every map (a period with
 * lights decide comes into force) or back on (it goes, by a switch, by
 * losing the flag, or by being deleted), players are sent the table's map
 * and the initiative order again as they now see them, as a Global light
 * change on the map itself sends them (PUT /maps/:id). The maps keep their
 * stored setting. Nothing is sent between two periods that agree.
 */
async function resendSightIfLightsTurned(io: Server, campaignId: string, before: TimeOfDay | null, after: TimeOfDay): Promise<void> {
  if ((lightsDecidingPeriod(before) === null) === (lightsDecidingPeriod(after) === null)) return;
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } });
  // Players are sent the table's map only, and only a lit one goes by sight.
  if (campaign?.currentMapId) resendSightAfterChange(io, campaignId, campaign.currentMapId);
  await resendInitiative(campaignId);
}

/** What a switch of the vibe answers: refused with the GM's message, or done. */
export type VibeSwitchOutcome =
  | { ok: true; period: string }
  | { ok: false; status: 400 | 404 | 409; error: string };

/**
 * Switch the campaign's vibe (Time of Day) to `period`, for the socket's
 * vibe.update and REST alike. Every member is sent `vibe.updated` and the
 * chat gets a system message. A mood in force stays, its tint drawn over the
 * period's, and what is playing is left alone.
 */
export async function switchVibe(io: Server, campaignId: string, actingUserId: string, period: unknown): Promise<VibeSwitchOutcome> {
  if (!period || typeof period !== 'string') {
    return { ok: false, status: 400, error: 'period (string) is required' };
  }

  const campaign = await prisma.campaign.findUnique({
    where: { id: campaignId },
    select: { vibeSettings: true, currentVibe: true },
  });
  if (!campaign) return { ok: false, status: 404, error: 'Campaign not found' };

  // Normalize settings to handle old and new formats
  const vibeSettings = normalizeVibeSettings(campaign.vibeSettings);
  if (!vibeSettings.enabled) {
    return { ok: false, status: 409, error: 'Time of Day is not enabled for this campaign' };
  }

  const vibePeriod = findVibePeriod(vibeSettings, period);
  if (!vibePeriod) {
    const availablePeriods = vibeSettings.periods.map((p: { name: string }) => p.name).join(', ');
    return { ok: false, status: 400, error: `Unknown time of day '${period}'. Available: ${availablePeriods}` };
  }

  await prisma.campaign.update({
    where: { id: campaignId },
    data: { currentVibe: vibePeriod.name },
  });
  // To all campaign members, the sender included for confirmation.
  io.to(campaignId).emit('vibe.updated', {
    period: vibePeriod.name,
    hue: vibePeriod.hue,
    filter: vibePeriod.filter,
    audio: vibePeriod.audio,
    updatedBy: actingUserId,
    timestamp: new Date().toISOString(),
  });

  const periodDisplayName = vibePeriod.name.charAt(0).toUpperCase() + vibePeriod.name.slice(1);
  await sendSystemMessage(
    campaignId,
    `Time advances to ${periodDisplayName}.`,
    { userId: actingUserId, action: 'vibe.update', period: vibePeriod.name }
  );

  try {
    await resendSightIfLightsTurned(io, campaignId, campaign, { vibeSettings: campaign.vibeSettings, currentVibe: vibePeriod.name });
  } catch (err) {
    logger.warn('Players not sent their sight after a time of day switch; the switch stands', { err, campaignId });
  }

  logger.info('vibe.update', { period: vibePeriod.name, userId: actingUserId, campaignId });
  return { ok: true, period: vibePeriod.name };
}
