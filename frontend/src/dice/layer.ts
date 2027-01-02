// Dice over the map: takes a roll, works out its throw, plays it in one of two views and says when it has reached the log.
// The 3D view (three.js) is only loaded on the first roll; if it fails or 'simple' is selected, the CSS view draws the same
// motion without a second WebGL context.
import type { DiceRollBreakdown } from '@/types';
import { createCssView } from './css-view';
import type { DiceMode } from './mode';
import { throwDice, type Throw } from './throw';
import { LIFT_MS, playOf, showOf, type Played, type Show } from './timeline';

export interface Point { x: number; y: number }
export interface Frame { width: number; height: number; /** The middle of the dice on the screen. */ center: Point; /** Where the log is, on the screen. */ target: Point; /** Fades everything, for the still picture of reduced motion. */ alpha: number }
/** One view of the dice. */
export interface DiceView {
  build(play: Played, color: string, ink: string): void;
  /** One picture, `ms` after the throw. */
  frame(ms: number, frame: Frame): void;
  clear(): void;
  destroy(): void;
}

/** After this idle time the 3D view releases its WebGL context. */
const RELEASE_MS = 30_000;
/** With reduced motion the dice only lie there, turned to the viewer, and then fade. */
const STILL_MS = 1800, FADE_MS = 300;
/** The number can be read this far into the lift. */
const READ_MS = LIFT_MS * 0.6;
/** However long the view takes to load: no figure waits longer than this. */
const LONGEST_MS = 2000;

/** Black or white, whichever is more readable on `color` (#rrggbb). */
function readableOn(color: string): string {
  const n = Number.parseInt(color.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return r * 0.299 + g * 0.587 + b * 0.114 > 150 ? '#1b1a1d' : '#ffffff';
}

interface Options {
  mode(): DiceMode;
  /** The middle of the free map and, once they leave, where the dice fly to: both in the layer's own pixels. */
  center(): Point;
  target(): Point;
  /** The dice have reached the log. */
  arrived(): void;
  /** The roll whose result the dice do not show yet, by the key `play` was given; null once they do. */
  rolling(key: string | null): void;
  /** Starts the sound of a throw; returns what stops it. */
  sound(thrown: Throw, show: Show): () => void;
}

export function createDiceLayer({ mode, center, target, arrived, rolling, sound }: Options) {
  const el = document.createElement('div');
  el.className = 'dice-layer';
  el.setAttribute('aria-hidden', 'true');
  let view: DiceView | null = null;
  let loading: { is3d: boolean; view: Promise<DiceView> } | null = null;
  let raf = 0, run = 0, playedAt = 0;
  let release: ReturnType<typeof setTimeout> | undefined;
  let reveal: ReturnType<typeof setTimeout> | undefined;
  let hush: (() => void) | undefined;

  async function load(is3d: boolean): Promise<DiceView> {
    if (is3d) {
      try {
        return (await import('./three-view')).createThreeView(el);
      } catch {
        // No WebGL or loading failed: simple view.
      }
    }
    return createCssView(el);
  }
  const drop = () => { cancelAnimationFrame(raf); view?.destroy(); view = loading = null; };
  const revealIn = (ms: number) => { clearTimeout(reveal); reveal = setTimeout(rolling, ms, null); };

  async function start(show: Show, color: string, still: boolean): Promise<void> {
    const id = run, is3d = mode() === '3d';
    if (loading?.is3d !== is3d) drop();
    const mine = (loading ??= { is3d, view: load(is3d) }), loaded = await mine.view;
    // Another roll, or the page was left, while it loaded.
    if (id !== run) { if (loading !== mine) loaded.destroy(); return; }
    view = loaded;
    cancelAnimationFrame(raf);
    const thrown = throwDice(show.dice, show.seed, show.scale), played = playOf(show, thrown), middle = center();
    loaded.build(played, color, readableOn(color));
    let goal: Point | null = null, begun = -1, told = false, warm = false;
    const draw = (ms: number, alpha: number) => loaded.frame(ms, { width: el.clientWidth, height: el.clientHeight, center: middle, target: goal ?? middle, alpha });
    const end = still ? STILL_MS + FADE_MS : played.endAt;
    const tick = (now: number) => {
      // The clock starts after the first picture, so that what loading and the new pictures took does not eat the throw.
      if (!warm) {
        warm = true;
        draw(1, 1);
        raf = requestAnimationFrame(tick);
        return;
      }
      if (begun < 0) {
        begun = now;
        if (!still) { hush = sound(thrown, show); revealIn(Math.min(played.liftAt + READ_MS, LONGEST_MS - (performance.now() - playedAt))); }
      }
      const ms = now - begun;
      if (!still && ms >= played.leaveAt) goal ??= target();
      if (!still && !told && ms >= played.endAt - 60) { told = true; arrived(); }
      if (ms >= end) {
        loaded.clear();
        hush?.();
        hush = undefined;
        release = setTimeout(drop, RELEASE_MS);
        return;
      }
      draw(still ? played.liftAt + LIFT_MS : ms, still ? Math.min(1, (end - ms) / FADE_MS) : 1);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }

  /** Ends the show on the screen; the log has all its figures at once. */
  function stop(): void {
    run++;
    clearTimeout(release);
    clearTimeout(reveal);
    hush?.();
    hush = undefined;
  }

  return {
    el,
    /**
     * Plays a roll; one still running gives way at once. `color` is the roller's. `seed` makes the same throw on every screen, `key` is
     * what `rolling` is told. False: nothing is thrown, so there is no sound of its own either (off, a hidden tab, no dice it knows or too
     * many, and with reduced motion, where the dice only lie there).
     */
    play(breakdown: DiceRollBreakdown | undefined, seed: string, key: string, color: string): boolean {
      const show = mode() === 'off' || document.visibilityState === 'hidden' ? null : showOf(breakdown, seed);
      if (!show) return false;
      const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
      stop();
      rolling(still ? null : key);
      playedAt = performance.now();
      if (!still) revealIn(LONGEST_MS);
      void start(show, color, still);
      return !still;
    },
    destroy(): void { stop(); rolling(null); drop(); el.remove(); },
  };
}
