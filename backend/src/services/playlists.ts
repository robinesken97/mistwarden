// Added for Mistwarden on 2026-12-05.
// ============================================
// Who a playlist belongs to: a campaign, or a user. A user's own playlist is
// played by reference in every campaign they run as GM (services/
// nowPlaying.ts loadPlaylist). Exactly one of the two is set; the schema
// cannot say so, so every route that makes a playlist goes through here.
// ============================================

import type { Asset } from '@prisma/client';
import { prisma } from '../config/database';

export interface PlaylistOwner { campaignId: string | null; ownerUserId: string | null }

export interface NewPlaylist {
  name: string;
  shuffle?: boolean;
  tracks: Array<{ assetId: string; durationSeconds?: number | null }>;
}

/** The owner as stored, or an error unless exactly one of campaign and user is given. */
export function oneOwner(owner: { campaignId?: string | null; ownerUserId?: string | null }): PlaylistOwner {
  const campaignId = owner.campaignId ?? null;
  const ownerUserId = owner.ownerUserId ?? null;
  if ((campaignId === null) === (ownerUserId === null)) throw new Error('A playlist belongs to exactly one campaign or one user');
  return { campaignId, ownerUserId };
}

/** The track rows of a playlist, in the order given. */
export const trackRows = (tracks: NewPlaylist['tracks']) =>
  tracks.map((t, position) => ({ assetId: t.assetId, position, durationSeconds: t.durationSeconds ?? null }));

/** Make a playlist with its tracks for its one owner. */
export function createPlaylist<I extends object>(owner: { campaignId?: string | null; ownerUserId?: string | null }, data: NewPlaylist, include: I) {
  return prisma.atmospherePlaylist.create({
    data: { ...oneOwner(owner), name: data.name, shuffle: data.shuffle ?? false, tracks: { create: trackRows(data.tracks) } },
    include,
  });
}

/**
 * Whether a track may be in `userId`'s own playlist: audio of the server's
 * library or their own upload. A campaign's audio is not, as it would play
 * in no other campaign.
 */
export function mayKeepInOwnPlaylist(asset: Pick<Asset, 'type' | 'scope' | 'uploadedById'> | null, userId: string): boolean {
  return !!asset && asset.type === 'AUDIO' && (asset.scope === 'GLOBAL' || (asset.scope === 'USER' && asset.uploadedById === userId));
}
