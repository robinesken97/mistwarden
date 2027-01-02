// /dev/dice-motion: today's dice beside two new ways of throwing them, over the whole table (ThemesTable: real map, lights, weather, log).
// Never in a production build.
//   ?variant=today|a|b   b needs the physics package's address (VITE_DICE_PHYSICS, see diceMotion/cannon.ts)
//   ?bar=0               without the page's own controls, for films
// All parameters of /dev/themes-table work too.
// window.diceMotion throws from outside: roll(name, seed), dice(count, sides, seed), and tells the sounds of a throw.

import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import ChoiceSegments from '@/components/ui/ChoiceSegments';
import Button from '@/components/ui/Button';
import { createDiceLayer } from '@/dice/layer';
import { planRoll, seeded } from '@/dice/plan';
import { soundThrow } from '@/dice/show/hits';
import { createShowLayer } from '@/dice/show/layer';
import { throwDice, type Throw } from '@/dice/show/throw';
import { showOf, type Show } from '@/dice/show/timeline';
import type { DiceRolledEvent } from '@/types';
import { loadCannon, throwWithCannon, type Cannon } from './diceMotion/cannon';
import { roll } from './eventSample';
import '@/styles/dice.css';

const Q = new URLSearchParams(window.location.search);
// The table's own page reads these when it loads.
for (const [key, value] of Object.entries({ scene: 'night', tab: 'log', weather: 'rain', rail: 'none', reaction: '0', quiet: '1' })) if (!Q.has(key)) Q.set(key, value);
window.history.replaceState(null, '', `?${Q}`);
const Table = lazy(() => import('./ThemesTable'));

type Variant = 'today' | 'a' | 'b';
const OPTIONS: readonly (readonly [Variant, string])[] = [['today', 'Today'], ['a', 'A'], ['b', 'B']];
const OWN = '#e0a458';
type Faces = Array<[number, number]>;
const ROLLS: Record<string, [expression: string, faces: Faces, label: string, kind: string, seed: string]> = {
  '1d20': ['1d20+5', [[14, 20]], 'Perception', 'check', 'one'],
  '8d6': ['8d6', [6, 3, 4, 2, 5, 1, 3, 4].map((v) => [v, 6]) as Faces, 'Fireball', 'damage', 'fireball'],
  Advantage: ['2d20kh1+5', [[7, 20], [17, 20]], 'Athletics', 'check', 'two'],
  'Natural 20': ['1d20+5', [[20, 20]], 'Stealth', 'check', 'twenty'],
  'Natural 1': ['1d20+5', [[1, 20]], 'Acrobatics', 'check', 'fumble'],
};

const rowOf = () => [...document.querySelectorAll<HTMLElement>('[data-log-scroll] [data-log-row]')].pop();
/** The free map between the panel and the toolbar, and the newest entry of the log (the log's button while the panel is shut). */
function places() {
  const panel = document.querySelector('[data-log-scroll]')?.closest('section, aside, [data-panel]')?.getBoundingClientRect() ?? document.querySelector('[data-log-scroll]')?.getBoundingClientRect();
  const wide = panel && window.innerWidth - panel.right > 420;
  const row = rowOf()?.getBoundingClientRect();
  const button = [...document.querySelectorAll('button')].find((b) => /^(Dice|Log)$/.test(b.textContent?.trim() ?? ''))?.getBoundingClientRect();
  const goal = row ?? button;
  return {
    center: { x: wide ? (panel.right + window.innerWidth - 60) / 2 : window.innerWidth / 2, y: window.innerHeight / 2 },
    target: goal ? { x: goal.left + goal.width / 2, y: goal.top + goal.height / 2 } : { x: 48, y: 290 },
  };
}
/** The entry lights up once. */
const arrived = () => void rowOf()?.animate([
  { boxShadow: 'inset 0 0 0 200px rgb(var(--rgb-accent) / 0)' }, { boxShadow: 'inset 0 0 0 200px rgb(var(--rgb-accent) / 0.3)', offset: 0.22 }, { boxShadow: 'inset 0 0 0 200px rgb(var(--rgb-accent) / 0)' },
], { duration: 620, easing: 'ease-out' });

export default function DiceMotion() {
  const host = useRef<HTMLDivElement>(null);
  const [variant, setVariant] = useState<Variant>((Q.get('variant') as Variant) ?? 'a');
  const [cannon, setCannon] = useState<Cannon | null>(null);
  const variantNow = useRef(variant);
  variantNow.current = variant;
  const throwRef = useRef<(event: DiceRolledEvent, seed: string) => void>(() => undefined);
  const count = useRef(0);

  useEffect(() => {
    let physics: Cannon | null = null;
    let audio: AudioContext | null = null;
    const ready = loadCannon().then((c) => { physics = c; setCannon(c); });
    const throwShow = (show: Show): Throw => (variantNow.current === 'b' && physics ? throwWithCannon(physics, show.dice, show.seed, show.scale) : throwDice(show.dice, show.seed, show.scale));
    const today = createDiceLayer(() => '3d');
    const next = createShowLayer({
      places, arrived, throwShow,
      sound: (thrown, show) => {
        if (Q.get('bar') === '0') return () => undefined;
        audio ??= new AudioContext();
        return soundThrow(audio, audio.destination, thrown, show.mood, Math.random, audio.currentTime);
      },
    });
    host.current?.append(today.el, next.el);
    throwRef.current = (event, seed) => {
      // The log has the result at once and never waits for the dice.
      (window as unknown as { tableFire?: (key: string, data: unknown) => void }).tableFire?.('onDiceRolled', event);
      if (variantNow.current === 'today') { const plan = planRoll(event.breakdown.rolls, seed); if (plan) void today.play(plan, OWN); }
      else void next.play(event.breakdown, seed, OWN);
    };
    const event = (expression: string, faces: Faces, label: string, kind: string) =>
      roll(`show-${++count.current}`, 0, 'Corvin', expression, faces, { userId: 'dm', userName: 'Robin', kind, label, purpose: `${label} ${kind}` });
    const many = (n: number, sides: number): Faces => Array.from({ length: n }, (_, i) => [(i % sides) + 1, sides]);
    Object.assign(window, { diceMotion: {
      ready,
      roll: (name: string) => { const [expression, faces, label, kind, seed] = ROLLS[name]; throwRef.current(event(expression, faces, label, kind), seed); },
      dice: (n: number, sides: number, seed: string) => throwRef.current(event(`${n}d${sides}`, many(n, sides), 'Measure', 'damage'), seed),
      /** When a named roll's show ends, and its sound as 16-bit samples, for the film. */
      sound: async (name: string) => {
        const [expression, faces, , , seed] = ROLLS[name];
        const show = showOf(roll('sound', 0, 'Corvin', expression, faces, {}).breakdown, seed)!;
        const offline = new OfflineAudioContext(1, 48000 * 3, 48000);
        soundThrow(offline, offline.destination, throwShow(show), show.mood, seeded(seed), 0);
        return [...(await offline.startRendering()).getChannelData(0)].map((v) => Math.round(Math.max(-1, Math.min(1, v)) * 32767));
      },
      /** What the throw alone costs, in milliseconds. */
      cost: (n: number, sides: number, seed: string) => {
        const show = showOf(event(`${n}d${sides}`, many(n, sides), '', 'damage').breakdown, seed)!;
        const from = performance.now();
        const thrown = throwShow(show);
        return { ms: performance.now() - from, last: [...thrown.frames.slice(-7 * n)] };
      },
    } });
    return () => { today.destroy(); next.destroy(); void audio?.close(); };
  }, []);

  const bar = Q.get('bar') !== '0';
  return (
    <>
      <Suspense fallback={null}><Table /></Suspense>
      <div ref={host} className="fixed inset-0 z-[45] pointer-events-none" aria-hidden="true" />
      {bar && (
        <div className="fixed bottom-2 left-1/2 z-50 flex -translate-x-1/2 flex-wrap items-center gap-2 rounded-card float-edge bg-surface p-4">
          <ChoiceSegments label="Dice" value={variant} onChange={setVariant} hideLabel fit options={cannon ? OPTIONS : OPTIONS.slice(0, 2)} />
          {Object.keys(ROLLS).map((name) => <Button key={name} variant="secondary" onClick={() => (window as unknown as { diceMotion: { roll(n: string): void } }).diceMotion.roll(name)}>{name}</Button>)}
        </div>
      )}
    </>
  );
}
