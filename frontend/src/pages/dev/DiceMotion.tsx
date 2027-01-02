// /dev/dice-motion: the table's dice over the whole table (ThemesTable: real map, lights, weather, log; the live DiceOverlay draws them).
// Never in a production build.
//   ?bar=0               without the page's own controls, for films
// All parameters of /dev/themes-table work too; the dice setting is the app's own (localStorage mistwarden.diceMode).
// window.diceMotion throws from outside: roll(name, seed), dice(count, sides, seed), and tells the sounds of a throw.

import { lazy, Suspense } from 'react';
import Button from '@/components/ui/Button';
import { soundThrow } from '@/dice/hits';
import { seeded } from '@/dice/plan';
import { throwDice } from '@/dice/throw';
import { showOf } from '@/dice/timeline';
import { roll } from './eventSample';

const Q = new URLSearchParams(window.location.search);
// The table's own page reads these when it loads.
for (const [key, value] of Object.entries({ scene: 'night', tab: 'log', weather: 'rain', rail: 'none', reaction: '0', quiet: '1', dice: '1' })) if (!Q.has(key)) Q.set(key, value);
window.history.replaceState(null, '', `?${Q}`);
const Table = lazy(() => import('./ThemesTable'));

type Faces = Array<[number, number]>;
/** What the buttons throw. */
const ROLLS: Record<string, [expression: string, faces: Faces, label: string, kind: string, seed: string]> = {
  '1d20': ['1d20+5', [[14, 20]], 'Perception', 'check', 'one'],
  '8d6': ['8d6', [6, 3, 4, 2, 5, 1, 3, 4].map((v) => [v, 6]) as Faces, 'Fireball', 'damage', 'fireball'],
  Advantage: ['2d20kh1+5', [[7, 20], [17, 20]], 'Athletics', 'check', 'two'],
  'Natural 20': ['1d20+5', [[20, 20]], 'Stealth', 'check', 'twenty'],
  'Natural 1': ['1d20+5', [[1, 20]], 'Acrobatics', 'check', 'fumble'],
};
let count = 0;
/** The roll's id is the seed of its throw: a named roll looks the same every time. */
const send = (expression: string, faces: Faces, label: string, kind: string, seed: string) =>
  (window as unknown as { tableFire?: (key: string, data: unknown) => void }).tableFire?.('onDiceRolled', {
    ...roll(`${seed}-${++count}`, 0, 'Corvin', expression, faces, { userId: 'dm', userName: 'Robin', kind, label, purpose: `${label} ${kind}` }),
    timestamp: new Date().toISOString(),
  });
const throwNamed = (name: string) => send(...ROLLS[name]);
const many = (n: number, sides: number): Faces => Array.from({ length: n }, (_, i) => [(i % sides) + 1, sides]);

Object.assign(window, { diceMotion: {
  roll: throwNamed,
  dice: (n: number, sides: number, seed: string) => send(`${n}d${sides}`, many(n, sides), 'Measure', 'damage', seed),
  /** The sound of a throw by its roll's id, as 16-bit samples, for the film. */
  sound: async (name: string, id: string) => {
    const [expression, faces] = ROLLS[name];
    const show = showOf(roll('sound', 0, 'Corvin', expression, faces, {}).breakdown, id)!;
    const offline = new OfflineAudioContext(1, 48000 * 3, 48000);
    soundThrow(offline, offline.destination, throwDice(show.dice, show.seed, show.scale), show.mood, seeded(id), 0);
    return [...(await offline.startRendering()).getChannelData(0)].map((v) => Math.round(Math.max(-1, Math.min(1, v)) * 32767));
  },
  /** What the throw alone costs, in milliseconds. */
  cost: (n: number, sides: number, seed: string) => {
    const show = showOf(roll('cost', 0, 'Corvin', `${n}d${sides}`, many(n, sides), {}).breakdown, seed)!;
    const from = performance.now();
    throwDice(show.dice, show.seed, show.scale);
    return performance.now() - from;
  },
} });

export default function DiceMotion() {
  return (
    <>
      <Suspense fallback={null}><Table /></Suspense>
      {Q.get('bar') !== '0' && (
        <div className="fixed bottom-2 left-1/2 z-50 flex -translate-x-1/2 flex-wrap items-center gap-2 rounded-card float-edge bg-surface p-4">
          {Object.keys(ROLLS).map((name) => <Button key={name} variant="secondary" onClick={() => throwNamed(name)}>{name}</Button>)}
        </div>
      )}
    </>
  );
}
