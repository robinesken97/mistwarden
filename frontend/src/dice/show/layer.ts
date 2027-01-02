// The dice over the map: takes a roll, works out its throw, plays it and says when it has reached the log.
import { type DiceRollBreakdown } from '@/types';
import { readableOn } from '../layer';
import { throwDice, type Throw } from './throw';
import { LIFT_MS, playOf, showOf, type Show } from './timeline';

const RELEASE_MS = 30_000;
/** With reduced motion the dice only lie there, turned to the viewer, and then fade. */
const STILL_MS = 1800, FADE_MS = 300;

interface Options {
  /** The middle of the free map and the log's place, both in the layer's own pixels. */
  places(): { center: { x: number; y: number }; target: { x: number; y: number } };
  /** The first die has reached the log. */
  arrived(): void;
  /** Starts the sound of a throw; returns what stops it. */
  sound?(thrown: Throw, show: Show): () => void;
  /** How a show is thrown; the page for comparing puts the other variant in here. */
  throwShow?(show: Show): Throw;
  reduced?: boolean;
}

export function createShowLayer({ places, arrived, sound, throwShow = (show) => throwDice(show.dice, show.seed, show.scale), reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches }: Options) {
  const el = document.createElement('div');
  el.className = 'dice-layer';
  el.setAttribute('aria-hidden', 'true');
  type View = ReturnType<typeof import('./view').createShowView>;
  let view: View | null = null;
  let loading: Promise<View> | null = null;
  let raf = 0, run = 0;
  let release: ReturnType<typeof setTimeout> | undefined;
  let hush: (() => void) | undefined;
  const load = async () => (await import('./view')).createShowView(el);
  const drop = () => { cancelAnimationFrame(raf); view?.destroy(); view = loading = null; };

  return {
    el,
    /** Plays a roll; one still running gives way at once. */
    async play(breakdown: DiceRollBreakdown | undefined, seed: string, color: string): Promise<void> {
      const show = showOf(breakdown, seed);
      if (!show) return;
      const id = ++run;
      clearTimeout(release);
      hush?.();
      const mine = (loading ??= load()), loaded = await mine;
      // Another roll, or the page was left, while it loaded.
      if (id !== run) { if (loading !== mine) loaded.destroy(); return; }
      view = loaded;
      cancelAnimationFrame(raf);
      const thrown = throwShow(show);
      const played = playOf(show, thrown);
      view.build(played, color, readableOn(color));
      let start = -1, told = false, shown = false;
      const tick = (now: number) => {
        // The clock starts after the first picture, so that what loading and the new pictures took does not eat the throw.
        if (!shown) {
          shown = true;
          view?.frame(1, { width: el.clientWidth, height: el.clientHeight, ...places(), alpha: 1 });
          raf = requestAnimationFrame(tick);
          return;
        }
        if (start < 0) { start = now; if (!reduced) hush = sound?.(thrown, show); }
        const ms = now - start;
        const end = reduced ? STILL_MS + FADE_MS : played.endAt;
        const alpha = reduced ? Math.max(0, Math.min(1, (end - ms) / FADE_MS)) : 1;
        if (!told && ms >= (reduced ? STILL_MS : played.endAt - 60)) { told = true; arrived(); }
        if (ms >= end) { view?.clear(); release = setTimeout(drop, RELEASE_MS); return; }
        view?.frame(reduced ? played.liftAt + LIFT_MS : ms, { width: el.clientWidth, height: el.clientHeight, ...places(), alpha });
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    },
    destroy(): void { run++; clearTimeout(release); hush?.(); drop(); el.remove(); },
  };
}
