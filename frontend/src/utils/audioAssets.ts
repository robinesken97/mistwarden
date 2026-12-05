import { AssetScope } from '@/types';
import type { Asset } from '@/types';

/**
 * The audio assets this GM may open to the table: global tracks, their own,
 * and this campaign's. The asset list the API returns is wider, it also
 * carries audio belonging to other campaigns this GM is in, and other
 * people's personal tracks, which the server refuses to set because a
 * campaign's audio belongs to that table and a stranger's file is not the
 * GM's to open to the room. Offering one gives a control that does nothing,
 * so the Atmosphere panel picks from this.
 */
export function settableAudioAssets(
  assets: Asset[],
  userId: string | undefined,
  campaignId: string,
): Asset[] {
  return assets.filter(
    (a) =>
      a.scope === AssetScope.GLOBAL ||
      (a.scope === AssetScope.USER && a.uploadedById === userId) ||
      (a.scope === AssetScope.CAMPAIGN && a.campaignId === campaignId),
  );
}

/** The audio a user may put in their own playlist, which plays in every campaign they run: their own uploads and the server's library (Mistwarden). */
export function ownPlaylistAudio(assets: Asset[], userId: string | undefined): Asset[] {
  return assets.filter((a) => a.scope === AssetScope.GLOBAL || (a.scope === AssetScope.USER && a.uploadedById === userId));
}
