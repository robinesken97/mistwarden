// ============================================
// The campaign's ambient track, set from one place
// ============================================
//
// Setting a track is what opens it to the campaign: the read rule lets a
// member fetch whatever their campaign is playing, because the sound is not
// relayed through the server, each player's browser fetches the file itself.
// So every setter has to ask the same question the serving route asks, of the
// acting GM. The Atmosphere panel's handler, REST and the tools go
// through here, so that question is asked once, the persisted state has one
// shape, and the broadcast is the same event however the track was chosen.

import { Server } from 'socket.io';
import { prisma } from '../config/database';
import logger from '../utils/logger';
import { canReadAsset } from './permissions';
import { setVibeSettingsLiveKey } from './vibeSettingsColumn';
import { setSingleTrack } from './nowPlaying';

export interface SetAmbientAudioResult {
  ok: boolean;
  /** On refusal: what to tell the GM. */
  message?: string;
}

/**
 * Set or stop the campaign's ambient track, persist it, and tell the room.
 *
 * `assetId: null` stops the audio. A track the acting GM cannot read answers
 * the same as one that does not exist, so the reply cannot be used to
 * discover which ids are real. The admin exemption stays off: an admin may
 * read any file, but setting one here is not reading it, it opens the file
 * to everyone at the table.
 */
export async function setCampaignAmbientAudio(
  io: Server,
  campaignId: string,
  actingUserId: string,
  assetId: string | null,
  opts: { volume?: number; loop?: boolean } = {},
): Promise<SetAmbientAudioResult> {
  let track: { assetId: string; title: string } | null = null;

  if (assetId) {
    const asset = await prisma.asset.findUnique({ where: { id: assetId } });

    if (!asset || asset.type !== 'AUDIO') {
      return { ok: false, message: 'Audio asset not found' };
    }

    if (asset.scope === 'CAMPAIGN' && asset.campaignId !== campaignId) {
      return { ok: false, message: 'Asset does not belong to this campaign' };
    }

    if (!(await canReadAsset(asset, actingUserId, false))) {
      return { ok: false, message: 'Audio asset not found' };
    }

    track = { assetId, title: asset.name };
  }

  const volume = typeof opts.volume === 'number'
    ? Math.min(1, Math.max(0, opts.volume))
    : 0.5;
  const loop = opts.loop !== false; // default true

  // The table's now-playing state (services/nowPlaying.ts), which sends
  // atmosphere.state and atmosphere.audio.updated.
  await setSingleTrack(io, campaignId, actingUserId, track, { volume, loop });

  logger.info('atmosphere audio set', { assetId: assetId ?? 'none', userId: actingUserId, campaignId });
  return { ok: true };
}

/** The weather effects a GM may lay over the map; null is none. */
export const ATMOSPHERE_EFFECTS = ['rain', 'mist', 'leaves', 'sparkles', 'snow', 'wind'] as const;

/** Store the campaign's weather effect (null for none), leaving the rest of its vibe settings alone. */
export async function setCampaignAtmosphereEffect(campaignId: string, effect: string | null): Promise<void> {
  await setVibeSettingsLiveKey(campaignId, 'atmosphereEffect', effect);
}

/** Store the campaign's weather effect and tell the room, for the socket and REST alike. */
export async function applyAtmosphereEffect(io: Server, campaignId: string, actingUserId: string | undefined, effect: string | null): Promise<void> {
  await setCampaignAtmosphereEffect(campaignId, effect);

  io.to(campaignId).emit('atmosphere.effect.updated', {
    effect,
    setBy: actingUserId,
    timestamp: new Date().toISOString(),
  });

  logger.info('atmosphere.effect.set', { effect: effect ?? 'none', userId: actingUserId, campaignId });
}
