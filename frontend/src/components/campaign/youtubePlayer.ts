// Added for Mistwarden on 2026-12-05.
// ============================================
// The YouTube player of the table's now-playing state: YouTube's IFrame
// Player API, loaded only once a video plays, and the arithmetic that keeps
// its player with the table.
//
// It follows the server loosely, as the audio engine does: a video starts
// where the table is, by the server's clock; it is moved only when the GM
// moves the table (resume, start again) or when it starts playing more than
// DRIFT_SECONDS off, and then at most once every SEEK_COOLDOWN_MS, since a
// seek lands on a keyframe, not on the second asked for. Nothing here skips,
// hides or mutes what YouTube shows, ads included. At the video's end it
// tells the server (onEnded), which moves the table on.
// ============================================

import type { NowPlaying } from '@/types';
import { needsSeek, positionSeconds } from '@/utils/nowPlaying';

/** The parts of YT.Player used here (no type package: one more dependency for a dozen lines). */
export interface YouTubePlayerLike {
  loadVideoById(args: { videoId: string; startSeconds?: number }): void;
  cueVideoById(args: { videoId: string; startSeconds?: number }): void;
  playVideo(): void;
  pauseVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  setVolume(volume: number): void;
  getCurrentTime(): number;
  getDuration(): number;
  getPlayerState(): number;
  destroy(): void;
}

export interface YouTubeNamespace {
  Player: new (el: HTMLElement, options: Record<string, unknown>) => YouTubePlayerLike;
}

declare global {
  interface Window {
    YT?: YouTubeNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

/** YT.PlayerState. */
export const YT_STATE = { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 } as const;

export const YOUTUBE_API_URL = 'https://www.youtube.com/iframe_api';
/** The player's own site: the privacy-enhanced one, which sets no cookie until the video plays. */
export const YOUTUBE_HOST = 'https://www.youtube-nocookie.com';
/** How long a video may take to start after it was asked to before the page counts as needing a tap. */
const START_GRACE_MS = 2500;
const SEEK_COOLDOWN_MS = 10_000;

let loading: Promise<YouTubeNamespace> | null = null;

/** YouTube's IFrame Player API, loaded once; a failed load may be tried again. */
export function loadYouTubeApi(): Promise<YouTubeNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  loading ??= new Promise<YouTubeNamespace>((resolve, reject) => {
    const before = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      before?.();
      if (window.YT) resolve(window.YT);
    };
    const script = document.createElement('script');
    script.src = YOUTUBE_API_URL;
    script.async = true;
    script.onerror = () => {
      loading = null;
      script.remove();
      reject(new Error('The YouTube player could not be loaded.'));
    };
    document.head.appendChild(script);
  });
  return loading;
}

export interface YouTubeSyncOptions {
  /** The video the table is on has ended here. */
  onEnded: (report: { version: number; videoId: string }) => void;
  /** The browser waits for a tap before the video plays (true), or it plays (false). */
  onBlocked: (blocked: boolean) => void;
  onDuration?: (videoId: string, seconds: number) => void;
  now?: () => number;
}

export class YouTubeSync {
  private state: NowPlaying | null = null;
  private clockOffset = 0;
  /** The video in the player, and the start and pause it was placed for. */
  private loaded: string | null = null;
  private placedFor = '';
  private lastSeek = -Infinity;
  private reported = '';
  private startTimer?: ReturnType<typeof setTimeout>;
  private readonly now: () => number;

  constructor(private readonly player: YouTubePlayerLike, private readonly opts: YouTubeSyncOptions) {
    this.now = opts.now ?? Date.now;
  }

  private expected(s: NowPlaying): number {
    return positionSeconds(s, this.clockOffset, this.now());
  }

  /** A new state from the server (clockOffset: server minus device, ms). */
  update(state: NowPlaying | null, clockOffset: number): void {
    this.state = state;
    this.clockOffset = clockOffset;
    const s = state;
    if (!s?.videoId) return;
    this.player.setVolume(Math.round(s.volume * 100));
    const placement = `${s.startedAt}:${s.pausedAt}`;
    if (s.videoId !== this.loaded) {
      this.loaded = s.videoId;
      this.placedFor = placement;
      const at = { videoId: s.videoId, startSeconds: this.expected(s) };
      if (s.pausedAt !== null) this.player.cueVideoById(at);
      else {
        this.player.loadVideoById(at);
        this.watchStart();
      }
      return;
    }
    if (s.pausedAt !== null) {
      clearTimeout(this.startTimer);
      this.player.pauseVideo();
      this.placedFor = placement;
      return;
    }
    if (placement !== this.placedFor) {
      // The GM moved the table: resumed, or started the video again.
      this.placedFor = placement;
      this.seekIfOff(s, true);
    }
    // An ended video waits for the server to move the table on; played, it would start again.
    const at = this.player.getPlayerState();
    if (at !== YT_STATE.PLAYING && at !== YT_STATE.ENDED) this.play();
  }

  /** Move the player to the table if it is more than a few seconds off. */
  private seekIfOff(s: NowPlaying, asked: boolean): void {
    const expected = this.expected(s);
    // Asked: the GM moved the table (a seek, a resume), so placed closely, not left within the drift.
    if (!needsSeek(this.player.getCurrentTime(), expected, asked ? 0.5 : undefined)) return;
    if (!asked && this.now() - this.lastSeek < SEEK_COOLDOWN_MS) return;
    this.lastSeek = this.now();
    this.player.seekTo(expected, true);
  }

  private play(): void {
    this.player.playVideo();
    this.watchStart();
  }

  /** Counts the page as waiting for a tap if the video has not started a little after it was asked to. */
  private watchStart(): void {
    clearTimeout(this.startTimer);
    this.startTimer = setTimeout(() => {
      const s = this.state;
      if (!s?.videoId || s.pausedAt !== null) return;
      const at = this.player.getPlayerState();
      if (at !== YT_STATE.PLAYING && at !== YT_STATE.BUFFERING && at !== YT_STATE.ENDED) this.opts.onBlocked(true);
    }, START_GRACE_MS);
  }

  /** The player's onStateChange. */
  stateChanged(code: number): void {
    const s = this.state;
    if (!s?.videoId || s.videoId !== this.loaded) return;
    if (code === YT_STATE.PLAYING) {
      clearTimeout(this.startTimer);
      this.opts.onBlocked(false);
      const duration = this.player.getDuration();
      if (duration > 0) this.opts.onDuration?.(s.videoId, duration);
      if (s.pausedAt !== null) this.player.pauseVideo();
      else this.seekIfOff(s, false);
    } else if (code === YT_STATE.ENDED && s.pausedAt === null) {
      const key = `${s.version}:${s.videoId}`;
      if (this.reported === key) return;
      this.reported = key;
      this.opts.onEnded({ version: s.version, videoId: s.videoId });
    }
  }

  /** The browser would not start the video on its own (the player's onAutoplayBlocked). */
  autoplayBlocked(): void {
    if (this.state?.videoId && this.state.pausedAt === null) this.opts.onBlocked(true);
  }

  /** In a tap (the Sound on pill, or any tap on the page): start the video, synchronously, inside the gesture. */
  start(): void {
    const s = this.state;
    if (!s?.videoId || s.pausedAt !== null) return;
    this.play();
  }

  dispose(): void {
    clearTimeout(this.startTimer);
  }
}
