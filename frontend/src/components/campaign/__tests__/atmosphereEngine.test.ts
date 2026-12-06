// Added for Mistwarden on 2026-12-05.
/**
 * The page's music player: it joins the table where the table is, leaves a
 * small drift alone, fades the next track in before the end, says once when a
 * track ends, and turns sound on for both of its elements in one tap.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AtmosphereEngine, SILENT_WAV, audioUrl } from '../atmosphereEngine';
import type { NowPlaying } from '@/types';

class FakeAudio {
  preload = '';
  loop = false;
  volume = 1;
  paused = true;
  currentTime = 0;
  duration = NaN;
  readyState = 0;
  plays = 0;
  srcs: string[] = [];
  refuse = false;
  private address: string | null = null;
  private listeners = new Map<string, Array<() => void>>();
  get src() { return this.address ?? ''; }
  set src(v: string) { this.address = v; this.srcs.push(v); this.readyState = 0; this.duration = NaN; this.currentTime = 0; }
  getAttribute(name: string) { return name === 'src' ? this.address : null; }
  removeAttribute(name: string) { if (name === 'src') this.address = null; }
  load() {}
  play() {
    if (this.refuse) return Promise.reject(Object.assign(new Error('blocked'), { name: 'NotAllowedError' }));
    this.plays += 1;
    this.paused = false;
    return Promise.resolve();
  }
  pause() { this.paused = true; }
  addEventListener(type: string, cb: () => void) { this.listeners.set(type, [...(this.listeners.get(type) ?? []), cb]); }
  fire(type: string) { for (const cb of this.listeners.get(type) ?? []) cb(); }
  /** The file's metadata arrives. */
  loaded(duration: number) { this.readyState = 1; this.duration = duration; this.fire('loadedmetadata'); }
}

const NOW = 2_000_000;
let made: FakeAudio[];
let onEnded: ReturnType<typeof vi.fn<(report: { version: number; assetId: string }) => void>>;
let onBlocked: ReturnType<typeof vi.fn<(blocked: boolean) => void>>;

function engine() {
  return new AtmosphereEngine({
    makeAudio: () => { const a = new FakeAudio(); made.push(a); return a as unknown as HTMLAudioElement; },
    onEnded,
    onBlocked,
    now: () => NOW,
  });
}

function state(extra: Partial<NowPlaying> = {}): NowPlaying {
  return {
    version: 3, assetId: 'a', title: 'A', source: 'playlist', videoId: null, playlistId: 'p', playlistName: 'P', trackId: 't1',
    order: ['t1', 't2'], trackIndex: 0, shuffle: false, nextAssetId: 'b', startedAt: NOW - 30_000, pausedAt: null,
    duration: null, volume: 0.6, loop: false, crossfadeSeconds: 4, setBy: 'gm', mood: null, queue: [], fromQueue: false, resume: null, playersMayQueue: false, ...extra,
  };
}

const flush = () => new Promise((r) => setTimeout(r, 0));
const playingOf = (id: string) => made.find((a) => a.src === audioUrl(id))!;

beforeEach(() => {
  made = [];
  onEnded = vi.fn();
  onBlocked = vi.fn();
});

describe('joining the table', () => {
  it('starts the track where the table is, by the server\'s clock', () => {
    const e = engine();
    // The device is 5 s behind the server: the table is 35 s in.
    e.update(state(), 5000);
    const a = playingOf('a');
    expect(a.currentTime).toBe(35);
    expect(a.plays).toBe(1);
    // The next track is loaded ahead in the other element, not played.
    expect(playingOf('b').plays).toBe(0);
  });

  it('leaves a drift of a few seconds alone, and moves a larger one', () => {
    const e = engine();
    e.update(state(), 0);
    const a = playingOf('a');
    a.loaded(200);
    a.currentTime = 32;
    e.update({ ...state(), volume: 0.5 }, 0);
    expect(a.currentTime).toBe(32);
    a.currentTime = 20;
    e.update({ ...state(), volume: 0.4 }, 0);
    expect(a.currentTime).toBe(30);
  });

  it('follows a seek closely: a move of less than the drift is not left alone', () => {
    const e = engine();
    e.update(state(), 0);
    const a = playingOf('a');
    a.loaded(200);
    expect(a.currentTime).toBe(30);
    // The GM seeks a second on: a new start, the same track.
    e.update(state({ version: 4, startedAt: NOW - 31_000 }), 0);
    expect(a.currentTime).toBe(31);
  });

  it('says a one-shot has ended, and does not play it, when it joins after the end', () => {
    const e = engine();
    e.update(state({ startedAt: NOW - 300_000 }), 0);
    const a = playingOf('a');
    a.loaded(200);
    expect(onEnded).toHaveBeenCalledWith({ version: 3, assetId: 'a' });
    expect(a.paused).toBe(true);
  });
});

describe('the crossfade', () => {
  it('fades the next track in before the end and takes it over when the table moves on', async () => {
    const e = engine();
    e.update(state(), 0);
    const a = playingOf('a');
    const b = playingOf('b');
    a.loaded(100);

    a.currentTime = 95;
    a.fire('timeupdate');
    expect(b.plays).toBe(0);

    a.currentTime = 96.5;
    a.fire('timeupdate');
    expect(b.plays).toBe(1);
    expect(b.currentTime).toBe(0);

    // Its end is reported once, however often it fires.
    a.fire('ended');
    a.fire('ended');
    expect(onEnded).toHaveBeenCalledTimes(1);
    expect(onEnded).toHaveBeenCalledWith({ version: 3, assetId: 'a' });

    // The server moves the table on, the next track started a crossfade ago:
    // the element already playing it goes on, neither restarted nor moved.
    b.loaded(120);
    b.currentTime = 2;
    e.update(state({ version: 4, assetId: 'b', nextAssetId: 'a', startedAt: NOW - 4000 }), 0);
    expect(e.current).toBe(b);
    expect(b.plays).toBe(1);
    expect(b.currentTime).toBe(2);
    await flush();
  });

  it('does not crossfade with the crossfade off: the next track starts when the table moves on', () => {
    const e = engine();
    e.update(state({ crossfadeSeconds: 0 }), 0);
    const a = playingOf('a');
    a.loaded(100);
    a.currentTime = 99.5;
    a.fire('timeupdate');
    expect(playingOf('b').plays).toBe(0);
    a.fire('ended');
    e.update(state({ version: 4, assetId: 'b', nextAssetId: 'a', startedAt: NOW, crossfadeSeconds: 0 }), 0);
    expect(playingOf('b').plays).toBe(1);
  });

  it('is cut short by a seek back: the track plays on at full level, the next one waits', () => {
    vi.useFakeTimers({ now: NOW });
    const e = new AtmosphereEngine({
      makeAudio: () => { const a = new FakeAudio(); made.push(a); return a as unknown as HTMLAudioElement; },
      onEnded,
      onBlocked,
    });
    try {
      e.update(state(), 0);
      const a = playingOf('a');
      a.loaded(100);
      vi.advanceTimersByTime(1000);
      a.currentTime = 97;
      a.fire('timeupdate');
      expect(playingOf('b').plays).toBe(1);

      // Mid-fade the GM seeks back to 0:20 of the same track.
      e.update(state({ version: 4, startedAt: Date.now() - 20_000 }), 0);
      vi.advanceTimersByTime(1000);
      expect(e.current).toBe(a);
      expect(a.currentTime).toBe(20);
      expect(a.volume).toBeCloseTo(0.6);
      expect(e.idle.paused).toBe(true);
      expect(e.idle.volume).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('ends a crossfade the table leaves for another track: that track is faded in, not left silent', () => {
    vi.useFakeTimers({ now: NOW });
    const e = new AtmosphereEngine({
      makeAudio: () => { const a = new FakeAudio(); made.push(a); return a as unknown as HTMLAudioElement; },
      onEnded,
      onBlocked,
    });
    try {
      e.update(state(), 0);
      const a = playingOf('a');
      a.loaded(100);
      vi.advanceTimersByTime(1000);
      a.currentTime = 97;
      a.fire('timeupdate');
      expect(playingOf('b').plays).toBe(1);

      // Mid-fade the GM starts another playlist: neither a nor b plays on.
      e.update(state({ version: 4, assetId: 'x', nextAssetId: 'y', startedAt: NOW }), 0);
      vi.advanceTimersByTime(1000);
      expect(e.current).toBe(playingOf('x'));
      expect(playingOf('x').volume).toBeCloseTo(0.6);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('sound on', () => {
  it('is asked for when the browser refuses to play, and one tap starts both elements', async () => {
    const e = engine();
    const [first, second] = made;
    first.refuse = true;
    second.refuse = true;
    e.update(state(), 0);
    await flush();
    expect(onBlocked).toHaveBeenLastCalledWith(true);
    expect(e.unlocked).toBe(false);

    first.refuse = false;
    second.refuse = false;
    const ok = await e.unlock();
    expect(ok).toBe(true);
    expect(onBlocked).toHaveBeenLastCalledWith(false);
    // Both elements were started in the tap, the playing one and the idle one.
    expect(first.plays).toBeGreaterThan(0);
    expect(second.plays).toBeGreaterThan(0);
    expect(e.unlocked).toBe(true);
  });

  it('is asked for when the browser stops the table\'s track by itself', () => {
    const e = engine();
    e.update(state(), 0);
    const a = playingOf('a');
    a.loaded(200);
    expect(e.unlocked).toBe(true);
    a.paused = true;
    a.fire('pause');
    expect(onBlocked).toHaveBeenLastCalledWith(true);
    expect(e.unlocked).toBe(false);
  });

  it('is not asked for when the table pauses', () => {
    const e = engine();
    e.update(state(), 0);
    e.update(state({ pausedAt: NOW }), 0);
    playingOf('a').fire('pause');
    expect(onBlocked).not.toHaveBeenCalledWith(true);
  });

  it('plays silence in an empty element to unlock it, and empties it again', async () => {
    const e = engine();
    const ok = await e.unlock();
    expect(ok).toBe(true);
    for (const el of made) {
      expect(el.srcs).toContain(SILENT_WAV);
      expect(el.getAttribute('src')).toBeNull();
      expect(el.srcs).not.toContain('');
    }
  });
});

describe('the volume', () => {
  it('is the element\'s volume, faded in', async () => {
    vi.useFakeTimers({ now: NOW });
    const e = new AtmosphereEngine({
      makeAudio: () => { const a = new FakeAudio(); made.push(a); return a as unknown as HTMLAudioElement; },
      onEnded,
      onBlocked,
    });
    expect(e.fades).toBe(true);
    e.update(state({ volume: 0.6 }), 0);
    vi.advanceTimersByTime(1000);
    expect(playingOf('a').volume).toBeCloseTo(0.6);
    vi.useRealTimers();
  });

  it('where the browser ignores a volume from script: no crossfade, the next track starts when the table moves on', () => {
    class FixedVolume extends FakeAudio {
      constructor() {
        super();
        // Ignored, as Apple documents for iOS Safari.
        Object.defineProperty(this, 'volume', { get: () => 1, set: () => {} });
      }
    }
    const e = new AtmosphereEngine({
      makeAudio: () => { const a = new FixedVolume(); made.push(a); return a as unknown as HTMLAudioElement; },
      onEnded,
      onBlocked,
      now: () => NOW,
    });
    expect(e.fades).toBe(false);
    e.update(state(), 0);
    const a = playingOf('a');
    a.loaded(100);
    a.currentTime = 97;
    a.fire('timeupdate');
    expect(playingOf('b').plays).toBe(0);
    a.fire('ended');
    expect(onEnded).toHaveBeenCalledTimes(1);
    e.update(state({ version: 4, assetId: 'b', nextAssetId: 'a', startedAt: NOW }), 0);
    expect(playingOf('b').plays).toBe(1);
    // The old track stops at once rather than playing on at full volume.
    expect(a.paused).toBe(true);
  });
});
