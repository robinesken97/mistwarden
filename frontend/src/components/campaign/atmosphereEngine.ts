// Added for Mistwarden on 2026-12-05.
// ============================================
// The page's music player: two audio elements, so the next track can fade
// in while the last fades out, by the elements' volume.
//
// No Web Audio: in WebKit an element routed through a MediaElementSource
// carried no signal when routed before it played (Playwright WebKit and the
// iPad simulator), or after a pause or a new address (Playwright WebKit). Where a browser ignores a volume set from script, the
// tracks play at the device's volume and cut over at the end instead of
// fading.
//
// The player follows the server loosely: it joins a track where the table
// is, by the server's clock, and moves only when it is more than a few
// seconds off. At a track's end it tells the server (onEnded), which moves
// the table on; it never moves on by itself.
// ============================================

import type { NowPlaying } from '@/types';
import { crossfadeDue, needsSeek, positionSeconds } from '@/utils/nowPlaying';

/** A cut without a crossfade still fades, this long (s), so it does not click. */
const SWITCH_FADE = 0.4;
/** A track that starts plays up from silence over this long (s). */
const FADE_IN = 0.5;
const HAVE_METADATA = 1;
/** How close a page is placed when the GM moved the table (s). */
const SEEK_SECONDS = 0.5;

/** A tenth of a second of silence (8-bit, 8 kHz, mono WAV), to play in the tap that unlocks an empty element. */
export const SILENT_WAV = (() => {
  const samples = 800;
  const bytes = new Uint8Array(44 + samples);
  const view = new DataView(bytes.buffer);
  const text = (at: number, s: string) => { for (let i = 0; i < s.length; i++) bytes[at + i] = s.charCodeAt(i); };
  text(0, 'RIFF'); view.setUint32(4, 36 + samples, true); text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, 8000, true); view.setUint32(28, 8000, true); view.setUint16(32, 1, true); view.setUint16(34, 8, true);
  text(36, 'data'); view.setUint32(40, samples, true); bytes.fill(128, 44);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return `data:audio/wav;base64,${btoa(binary)}`;
})();

interface Channel {
  el: HTMLAudioElement;
  /** The track loaded, or null. */
  assetId: string | null;
  /** Fading out on its way to being emptied; not to be reused until then. */
  fadingOut: boolean;
  fadeTimer?: ReturnType<typeof setInterval>;
}

export interface EngineOptions {
  makeAudio: () => HTMLAudioElement;
  /** The track the table is on has ended here. */
  onEnded: (report: { version: number; assetId: string }) => void;
  /** The browser refuses to play until a tap (true), or plays again (false). */
  onBlocked: (blocked: boolean) => void;
  onDuration?: (assetId: string, seconds: number) => void;
  now?: () => number;
}

export const audioUrl = (assetId: string) => `/api/assets/audio/${assetId}`;

export class AtmosphereEngine {
  private readonly channels: [Channel, Channel];
  private active = 0;
  private state: NowPlaying | null = null;
  private clockOffset = 0;
  /** The track the crossfade is fading in, while it does. */
  private crossfadingTo: string | null = null;
  /** The track and table start this page was last placed for; another start of that track is the GM moving it (a seek, a resume). */
  private placedFor: { assetId: string; startedAt: number } | null = null;
  private reported = '';
  private blocked = false;
  private readonly now: () => number;
  /** Whether a volume set from script is kept; without it there are no fades. */
  readonly fades: boolean;

  constructor(private readonly opts: EngineOptions) {
    this.now = opts.now ?? Date.now;
    this.channels = [this.channel(), this.channel()];
    const probe = this.channels[0].el;
    probe.volume = 0.5;
    this.fades = Math.abs(probe.volume - 0.5) < 0.01;
    probe.volume = 0;
  }

  private channel(): Channel {
    const el = this.opts.makeAudio();
    el.preload = 'auto';
    el.volume = 0;
    const c: Channel = { el, assetId: null, fadingOut: false };
    el.addEventListener('ended', () => this.ended(c));
    // WebKit can stop a track it let start without a tap (seen in Playwright
    // WebKit): the table's track paused by anything but the engine needs one.
    el.addEventListener('pause', () => {
      const s = this.state;
      if (c !== this.channels[this.active] || !el.paused || el.ended) return;
      if (!s?.assetId || s.assetId !== c.assetId || s.pausedAt !== null || this.reported === `${s.version}:${s.assetId}`) return;
      this.setBlocked(true);
    });
    el.addEventListener('timeupdate', () => this.timeUpdate(c));
    el.addEventListener('loadedmetadata', () => {
      if (c.assetId && Number.isFinite(el.duration)) this.opts.onDuration?.(c.assetId, el.duration);
      if (this.channels[this.active] === c) this.sync();
    });
    return c;
  }

  /** The channel playing the table's track, for tests. */
  get current(): HTMLAudioElement { return this.channels[this.active].el; }
  get idle(): HTMLAudioElement { return this.channels[1 - this.active].el; }

  /** A new state from the server (clockOffset: server minus device, ms). */
  update(state: NowPlaying | null, clockOffset: number): void {
    this.state = state;
    this.clockOffset = clockOffset;
    this.sync();
  }

  // ── Levels ──────────────────────────────────────────────────────

  private level(c: Channel): number {
    return c.el.volume;
  }

  /** Move a channel's level to `target` over `seconds`. */
  private ramp(c: Channel, target: number, seconds: number): void {
    clearInterval(c.fadeTimer);
    if (seconds <= 0) { c.el.volume = target; return; }
    const from = c.el.volume;
    const start = this.now();
    c.fadeTimer = setInterval(() => {
      const p = Math.min(1, (this.now() - start) / (seconds * 1000));
      c.el.volume = Math.min(1, Math.max(0, from + (target - from) * p));
      if (p >= 1) clearInterval(c.fadeTimer);
    }, 50);
  }

  // ── Loading ─────────────────────────────────────────────────────

  private load(c: Channel, assetId: string): void {
    c.assetId = assetId;
    c.fadingOut = false;
    c.el.src = audioUrl(assetId);
    c.el.load();
  }

  /** Stop and empty; removing the address, never setting it to '' (which loads the page). */
  private unload(c: Channel): void {
    clearInterval(c.fadeTimer);
    c.el.pause();
    c.el.removeAttribute('src');
    c.el.load();
    c.assetId = null;
    c.fadingOut = false;
  }

  private fadeOutAndUnload(c: Channel, seconds: number): void {
    if (!this.fades) { this.unload(c); return; }
    c.fadingOut = true;
    this.ramp(c, 0, seconds);
    setTimeout(() => {
      if (!c.fadingOut) return;
      this.unload(c);
      this.preloadNext();
    }, seconds * 1000 + 50);
  }

  private play(c: Channel): void {
    let promise: Promise<void> | undefined;
    try { promise = c.el.play(); } catch { promise = undefined; }
    promise?.then(
      () => this.setBlocked(false),
      (error: { name?: string }) => { if (error?.name === 'NotAllowedError') this.setBlocked(true); },
    );
  }

  private setBlocked(blocked: boolean): void {
    if (this.blocked === blocked) return;
    this.blocked = blocked;
    this.opts.onBlocked(blocked);
  }

  /** Whether this page's sound is on, for the GM's count. */
  get unlocked(): boolean {
    return !this.blocked;
  }

  // ── Following the table ─────────────────────────────────────────

  private sync(): void {
    const s = this.state;
    if (!s || !s.assetId) {
      this.crossfadingTo = null;
      for (const c of this.channels) if (c.assetId && !c.fadingOut) this.fadeOutAndUnload(c, SWITCH_FADE);
      return;
    }

    const previous = this.channels[this.active];
    // A crossfade is over once the table is on neither of the tracks it joins
    // (the GM chose another); left set, it kept the new track silent.
    if (this.crossfadingTo && s.assetId !== this.crossfadingTo && s.assetId !== previous.assetId) this.crossfadingTo = null;
    let c = this.channels.find((x) => x.assetId === s.assetId && !x.fadingOut);
    const adopted = !!c && this.crossfadingTo === s.assetId;
    if (!c) {
      c = this.channels[1 - this.active];
      if (c.assetId) this.unload(c);
      this.load(c, s.assetId);
      this.ramp(c, 0, 0);
    }
    if (c !== previous) {
      this.active = this.channels.indexOf(c);
      // After a crossfade the old track is fading out already and ends by itself.
      if (previous.assetId && !adopted) this.fadeOutAndUnload(previous, SWITCH_FADE);
    }
    if (this.crossfadingTo === s.assetId) this.crossfadingTo = null;
    c.el.loop = s.loop;

    // A seek during a crossfade cuts it short: this track plays on from there, the next one waits.
    if (this.crossfadingTo && this.crossfadingTo !== s.assetId && s.startedAt !== this.placedFor?.startedAt) {
      this.crossfadingTo = null;
      this.unload(this.channels[1 - this.active]);
    }

    if (s.pausedAt !== null) {
      // A crossfade cut short by the pause starts again after it.
      this.crossfadingTo = null;
      for (const x of this.channels) x.el.pause();
      return;
    }

    if (!this.place(c, s)) return;
    if (c.el.paused) this.play(c);
    if (!adopted && !this.crossfadingTo) {
      this.ramp(c, s.volume, this.level(c) < 0.01 ? FADE_IN : SWITCH_FADE);
    }
    this.preloadNext();
  }

  /**
   * Put the channel where the table is. False when the table is past the end
   * of this non-looping track (a page that joined late): it is reported as
   * ended instead of played.
   */
  private place(c: Channel, s: NowPlaying): boolean {
    const duration = c.el.readyState >= HAVE_METADATA ? c.el.duration : NaN;
    const expected = positionSeconds(s, this.clockOffset, this.now(), Number.isFinite(duration) ? duration : null);
    if (Number.isFinite(duration) && !s.loop && expected >= duration - 0.5) {
      c.el.pause();
      this.report(s);
      return false;
    }
    // Moved by the GM: placed closely, not left within the drift. A new
    // track (one a crossfade started, too) keeps the drift.
    const moved = this.placedFor?.assetId === s.assetId && this.placedFor.startedAt !== s.startedAt;
    this.placedFor = { assetId: s.assetId!, startedAt: s.startedAt };
    // Before the metadata this sets where it starts; after, it seeks.
    if (c.el.readyState < HAVE_METADATA || needsSeek(c.el.currentTime, expected, moved ? SEEK_SECONDS : undefined)) {
      try { c.el.currentTime = expected; } catch { /* placed again once it has loaded */ }
    }
    return true;
  }

  /** Load the next track into the idle element, so the crossfade starts at once. */
  private preloadNext(): void {
    const s = this.state;
    if (!s?.nextAssetId || s.nextAssetId === s.assetId || s.loop) return;
    const idle = this.channels[1 - this.active];
    if (idle.fadingOut || idle.assetId === s.nextAssetId) return;
    if (idle.assetId) this.unload(idle);
    this.load(idle, s.nextAssetId);
    this.ramp(idle, 0, 0);
  }

  private timeUpdate(c: Channel): void {
    const s = this.state;
    if (!s || !this.fades || c !== this.channels[this.active] || this.crossfadingTo) return;
    if (!crossfadeDue(s, c.el.currentTime, c.el.duration)) return;
    const next = this.channels[1 - this.active];
    if (next.fadingOut) this.unload(next);
    if (next.assetId !== s.nextAssetId) this.load(next, s.nextAssetId!);
    const lead = Math.max(0.1, c.el.duration - c.el.currentTime);
    this.crossfadingTo = s.nextAssetId;
    this.ramp(next, 0, 0);
    try { next.el.currentTime = 0; } catch { /* starts at 0 anyway */ }
    this.play(next);
    this.ramp(next, s.volume, lead);
    this.ramp(c, 0, lead);
  }

  private ended(c: Channel): void {
    const s = this.state;
    if (s && c.assetId === s.assetId && !s.loop) this.report(s);
    // The track faded out by a crossfade: empty it for the one after.
    if (c !== this.channels[this.active]) {
      this.unload(c);
      this.preloadNext();
    }
  }

  private report(s: NowPlaying): void {
    const key = `${s.version}:${s.assetId}`;
    if (this.reported === key || !s.assetId) return;
    this.reported = key;
    this.opts.onEnded({ version: s.version, assetId: s.assetId });
  }

  /**
   * In the tap that turns sound on: start every element once, so iPad Safari
   * lets each play later without a tap. The table's track plays; the other
   * element plays silence, never its preloaded track (heard where volume
   * cannot be set), and is loaded again afterwards. Synchronous up to the
   * play() calls, so they run inside the tap.
   */
  async unlock(): Promise<boolean> {
    const playing = this.state?.assetId && this.state.pausedAt === null ? this.channels[this.active] : null;
    // The idle element is emptied, so a crossfade into it is over.
    this.crossfadingTo = null;
    const starts = this.channels.map((c) => {
      if (c === playing) return c.el.play();
      this.unload(c);
      c.el.src = SILENT_WAV;
      return c.el.play().then(() => {
        c.el.pause();
        c.el.removeAttribute('src');
        c.el.load();
      });
    });
    const results = await Promise.allSettled(starts);
    const ok = playing
      ? results[this.channels.indexOf(playing)].status === 'fulfilled'
      : results.some((r) => r.status === 'fulfilled');
    this.setBlocked(!ok);
    if (ok) this.sync();
    return ok;
  }

  /** The page is shown again: pick the table's track up where it is, if it was stopped while hidden. */
  wake(): void {
    this.sync();
  }

  dispose(): void {
    for (const c of this.channels) this.unload(c);
  }
}
