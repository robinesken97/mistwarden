/**
 * What a vibe period's `audio` value means.
 *
 * The field held the id of an audio asset the table played while that period
 * was the vibe; periods no longer play music, but stored settings and archives
 * still carry it (before that it was a free-text note, so it can hold
 * anything). Only a value shaped like an asset id counts as a track. The
 * server reads it to check a save and to count an asset as in use.
 */

const ASSET_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The asset id a period's stored `audio` names, or null when it names none. */
export function vibePeriodAudioAssetId(audio: unknown): string | null {
  return typeof audio === 'string' && ASSET_ID_PATTERN.test(audio) ? audio : null;
}
