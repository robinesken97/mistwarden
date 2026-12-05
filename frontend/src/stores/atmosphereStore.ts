// Added for Mistwarden on 2026-12-05.
// ============================================
// What the table is playing, as this page last heard it from the server
// (atmosphere.state), and what this page's player knows about it: whether
// the browser lets it play, and how long the tracks it loaded are. The
// player (AtmospherePlayer) writes it; the GM's panel reads it.
// ============================================

import { create } from 'zustand';
import type { NowPlaying } from '@/types';

interface AtmosphereState {
  /** Null until the server has answered this page. */
  nowPlaying: NowPlaying | null;
  /** The server's clock minus this device's, ms, as of the last state. */
  clockOffset: number;
  /** For the GM: players with sound on, and without. */
  listeners: { listening: number; notListening: number } | null;
  /** The browser refused to play until someone taps (the Sound on pill). */
  blocked: boolean;
  /** The same for the YouTube player, which has a start of its own (Mistwarden). */
  youtubeBlocked: boolean;
  /** Track lengths in seconds by asset id (or YouTube video id), as this page loaded them. */
  durations: Record<string, number>;
  setNowPlaying: (state: NowPlaying, serverNow: number) => void;
  setListeners: (counts: { listening: number; notListening: number }) => void;
  setBlocked: (blocked: boolean) => void;
  setYouTubeBlocked: (blocked: boolean) => void;
  setDuration: (assetId: string, seconds: number) => void;
  reset: () => void;
}

export const useAtmosphereStore = create<AtmosphereState>((set) => ({
  nowPlaying: null,
  clockOffset: 0,
  listeners: null,
  blocked: false,
  youtubeBlocked: false,
  durations: {},
  // An older version than the one held (a late answer to a request) is ignored.
  setNowPlaying: (state, serverNow) => set((s) =>
    s.nowPlaying && s.nowPlaying.version > state.version ? {} : { nowPlaying: state, clockOffset: serverNow - Date.now() }),
  setListeners: (listeners) => set({ listeners }),
  setBlocked: (blocked) => set((s) => (s.blocked === blocked ? {} : { blocked })),
  setYouTubeBlocked: (youtubeBlocked) => set((s) => (s.youtubeBlocked === youtubeBlocked ? {} : { youtubeBlocked })),
  setDuration: (assetId, seconds) => set((s) => (s.durations[assetId] === seconds ? {} : { durations: { ...s.durations, [assetId]: seconds } })),
  reset: () => set({ nowPlaying: null, clockOffset: 0, listeners: null, blocked: false, youtubeBlocked: false }),
}));
