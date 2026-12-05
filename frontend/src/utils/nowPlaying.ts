// Added for Mistwarden on 2026-12-05.
// ============================================
// The arithmetic of playing along with the table: where in the track the
// table is now, by the server's clock, and when a crossfade begins.
// ============================================

import type { NowPlaying } from '@/types';

/** How far a player may drift from the table before it is moved (s); less is left alone. */
export const DRIFT_SECONDS = 3;

/**
 * Where in the track the table is, in seconds: from its start by the
 * server's clock (`clockOffset` = server minus device, ms), or where it was
 * paused. A looping track wraps at `duration` once that is known.
 */
export function positionSeconds(state: Pick<NowPlaying, 'startedAt' | 'pausedAt' | 'loop'>, clockOffset: number, now: number, duration?: number | null): number {
  const at = ((state.pausedAt ?? now + clockOffset) - state.startedAt) / 1000;
  const position = Math.max(0, at);
  return state.loop && duration && Number.isFinite(duration) && duration > 0 ? position % duration : position;
}

/** Whether the player is far enough off the table's position to move it. */
export function needsSeek(current: number, expected: number, tolerance = DRIFT_SECONDS): boolean {
  return Math.abs(current - expected) > tolerance;
}

/** How many seconds before a track's end the next one starts fading in: none for 0, at most half the track. */
export function crossfadeLead(duration: number, crossfadeSeconds: number): number {
  if (!(crossfadeSeconds > 0) || !Number.isFinite(duration) || duration <= 0) return 0;
  return Math.min(crossfadeSeconds, duration / 2);
}

/** Whether to start the crossfade now: a non-looping track with a different next one, inside the lead. */
export function crossfadeDue(state: Pick<NowPlaying, 'loop' | 'nextAssetId' | 'assetId' | 'crossfadeSeconds' | 'pausedAt'>, currentTime: number, duration: number): boolean {
  if (state.loop || state.pausedAt !== null || !state.nextAssetId || state.nextAssetId === state.assetId) return false;
  const lead = crossfadeLead(duration, state.crossfadeSeconds);
  return lead > 0 && duration - currentTime <= lead;
}

/** m:ss, for the panel's times. */
export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
