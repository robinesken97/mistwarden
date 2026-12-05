// Added for Mistwarden on 2026-12-05.
/**
 * The YouTube player follows the table: it starts a video where the table is
 * by the server's clock, moves only when the GM moves the table or when it
 * starts far off (and then not again for a while), reports the end once,
 * and counts the page as needing a tap when the video does not start. The
 * IFrame API is loaded once, from YouTube, only when asked for.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { YouTubeSync, YT_STATE, loadYouTubeApi, YOUTUBE_API_URL, type YouTubePlayerLike } from '../youtubePlayer';
import type { NowPlaying } from '@/types';

const NOW = 1_000_000;
const video = (over: Partial<NowPlaying> = {}): NowPlaying => ({
  version: 5, assetId: null, title: 'Night rain', source: 'youtube', videoId: 'Ab3_-xYz012', playlistId: null, playlistName: null,
  trackId: null, order: [], trackIndex: 0, shuffle: false, nextAssetId: null, startedAt: NOW - 30_000, pausedAt: null,
  duration: null, volume: 0.4, loop: false, crossfadeSeconds: 4, setBy: 'gm', mood: null, queue: [], fromQueue: false, resume: null, playersMayQueue: false, ...over,
});

function fakePlayer(): YouTubePlayerLike & { state: number; time: number; calls: string[] } {
  const p = {
    state: YT_STATE.UNSTARTED as number,
    time: 0,
    calls: [] as string[],
    loadVideoById: vi.fn((a: { videoId: string; startSeconds?: number }) => { p.calls.push(`load ${a.videoId} ${a.startSeconds}`); }),
    cueVideoById: vi.fn((a: { videoId: string; startSeconds?: number }) => { p.calls.push(`cue ${a.videoId} ${a.startSeconds}`); }),
    playVideo: vi.fn(() => { p.calls.push('play'); }),
    pauseVideo: vi.fn(() => { p.calls.push('pause'); }),
    seekTo: vi.fn((s: number) => { p.calls.push(`seek ${s}`); }),
    setVolume: vi.fn(),
    getCurrentTime: () => p.time,
    getDuration: () => 600,
    getPlayerState: () => p.state,
    destroy: vi.fn(),
  };
  return p;
}

let now = NOW;
const opts = () => ({ onEnded: vi.fn(), onBlocked: vi.fn(), onDuration: vi.fn(), now: () => now });

beforeEach(() => { now = NOW; vi.useFakeTimers(); });
afterEach(() => vi.useRealTimers());

describe('YouTubeSync', () => {
  it('starts a video where the table is, by the server clock, at the table volume', () => {
    const player = fakePlayer();
    const sync = new YouTubeSync(player, opts());
    // The server's clock is two seconds ahead of this device's.
    sync.update(video(), 2000);
    expect(player.calls).toEqual(['load Ab3_-xYz012 32']);
    expect(player.setVolume).toHaveBeenCalledWith(40);
  });

  it('cues a paused video where it was paused, without playing it', () => {
    const player = fakePlayer();
    new YouTubeSync(player, opts()).update(video({ pausedAt: NOW - 10_000 }), 0);
    expect(player.calls).toEqual(['cue Ab3_-xYz012 20']);
  });

  it('only changes the volume when the GM does, never seeking or reloading the frame', () => {
    const player = fakePlayer();
    const sync = new YouTubeSync(player, opts());
    sync.update(video(), 0);
    player.state = YT_STATE.PLAYING;
    player.time = 5; // well off the table's 30 s, after an ad say: left alone
    sync.update(video({ volume: 0.9, version: 6 }), 0);
    expect(player.calls).toEqual(['load Ab3_-xYz012 30']);
    expect(player.setVolume).toHaveBeenLastCalledWith(90);
  });

  it('pauses, and on resume moves to the table only when it is more than a few seconds off', () => {
    const player = fakePlayer();
    const sync = new YouTubeSync(player, opts());
    sync.update(video(), 0);
    player.state = YT_STATE.PLAYING;
    sync.update(video({ version: 6, pausedAt: NOW }), 0);
    expect(player.calls.slice(-1)[0]).toBe('pause');
    player.state = YT_STATE.PAUSED;
    player.time = 30;
    now = NOW + 60_000;
    // Resumed: started 60 s later, so the table is at 30 s again; 1 s off is left alone.
    player.time = 29;
    sync.update(video({ version: 7, startedAt: NOW + 30_000 }), 0);
    expect(player.calls.slice(-1)).toEqual(['play']);
    // "Start again": the table is at 0, the player at 29.
    player.state = YT_STATE.PLAYING;
    sync.update(video({ version: 8, startedAt: NOW + 60_000 }), 0);
    expect(player.calls.slice(-1)[0]).toBe('seek 0');
  });

  it('moves a video that starts far off once, then not again within the cooldown', () => {
    const player = fakePlayer();
    const sync = new YouTubeSync(player, opts());
    sync.update(video(), 0);
    player.time = 24; // landed on a keyframe 6 s early
    sync.stateChanged(YT_STATE.PLAYING);
    expect(player.calls.slice(-1)[0]).toBe('seek 30');
    player.time = 25;
    sync.stateChanged(YT_STATE.PLAYING);
    expect(player.calls.filter((c) => c.startsWith('seek'))).toHaveLength(1);
  });

  it('reports the end once for the version, never for a paused table', () => {
    const o = opts();
    const player = fakePlayer();
    const sync = new YouTubeSync(player, o);
    sync.update(video(), 0);
    sync.stateChanged(YT_STATE.ENDED);
    sync.stateChanged(YT_STATE.ENDED);
    expect(o.onEnded).toHaveBeenCalledTimes(1);
    expect(o.onEnded).toHaveBeenCalledWith({ version: 5, videoId: 'Ab3_-xYz012' });
    // An ended video waits for the server; a volume change must not start it again.
    player.state = YT_STATE.ENDED;
    sync.update(video({ volume: 0.2 }), 0);
    expect(player.calls).not.toContain('play');
    sync.update(video({ version: 9, pausedAt: NOW }), 0);
    sync.stateChanged(YT_STATE.ENDED);
    expect(o.onEnded).toHaveBeenCalledTimes(1);
  });

  it('counts the page as needing a tap when the video has not started, and the tap starts it', () => {
    const o = opts();
    const player = fakePlayer();
    const sync = new YouTubeSync(player, o);
    sync.update(video(), 0);
    vi.advanceTimersByTime(3000);
    expect(o.onBlocked).toHaveBeenLastCalledWith(true);
    sync.start();
    expect(player.calls.slice(-1)[0]).toBe('play');
    sync.stateChanged(YT_STATE.PLAYING);
    expect(o.onBlocked).toHaveBeenLastCalledWith(false);
    expect(o.onDuration).toHaveBeenCalledWith('Ab3_-xYz012', 600);
  });

  it('does not count a page whose video plays (or buffers) as needing a tap', () => {
    const o = opts();
    const player = fakePlayer();
    new YouTubeSync(player, o).update(video(), 0);
    player.state = YT_STATE.BUFFERING;
    vi.advanceTimersByTime(3000);
    expect(o.onBlocked).not.toHaveBeenCalled();
  });

  it('loads the next video into the same player', () => {
    const player = fakePlayer();
    const sync = new YouTubeSync(player, opts());
    sync.update(video(), 0);
    sync.update(video({ version: 6, videoId: 'Zz9_-xYz012', startedAt: NOW }), 0);
    expect(player.calls).toEqual(['load Ab3_-xYz012 30', 'load Zz9_-xYz012 0']);
    expect(player.destroy).not.toHaveBeenCalled();
  });
});

describe('loadYouTubeApi', () => {
  it('adds YouTube\'s script once and resolves when the API says it is ready', async () => {
    delete window.YT;
    const first = loadYouTubeApi();
    const second = loadYouTubeApi();
    const scripts = [...document.head.querySelectorAll('script')].filter((s) => s.src === YOUTUBE_API_URL);
    expect(scripts).toHaveLength(1);
    const YT = { Player: vi.fn() } as unknown as NonNullable<typeof window.YT>;
    window.YT = YT;
    window.onYouTubeIframeAPIReady?.();
    expect(await first).toBe(YT);
    expect(await second).toBe(YT);
    expect(await loadYouTubeApi()).toBe(YT);
  });
});
