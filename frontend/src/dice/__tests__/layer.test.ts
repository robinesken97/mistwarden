// The layer says when a roll's figures may be read, and throws nothing where nothing should move.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rollDice } from '@/utils/dice-parser';
import { dieFaces } from '../geometry';
import { createDiceLayer } from '../layer';
import type { DiceMode } from '../mode';
import { faceNumbers } from '../numbers';

const roll = (expression = '8d6') => rollDice(expression, () => 0.4);
const h = { mode: 'simple' as DiceMode, rolling: [] as (string | null)[], sounds: 0, hushed: 0, arrived: 0, reduced: false, hidden: false };
let layer: ReturnType<typeof createDiceLayer>;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
  Object.assign(h, { mode: 'simple', rolling: [], sounds: 0, hushed: 0, arrived: 0, reduced: false, hidden: false });
  vi.stubGlobal('matchMedia', () => ({ matches: h.reduced }));
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => (h.hidden ? 'hidden' : 'visible'));
  layer = createDiceLayer({
    mode: () => h.mode, center: () => ({ x: 500, y: 400 }), target: () => ({ x: 100, y: 300 }),
    arrived: () => { h.arrived++; }, rolling: (key) => { h.rolling.push(key); }, sound: () => { h.sounds++; return () => { h.hushed++; }; },
  });
  Object.defineProperty(layer.el, 'clientWidth', { value: 1000 });
  document.body.append(layer.el);
});
afterEach(() => { layer.destroy(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const last = () => h.rolling[h.rolling.length - 1];
const numbers = () => [...layer.el.querySelectorAll('.dice-css-die')].length;

describe('the dice layer', () => {
  it('holds a roll back until its dice turn to the viewer, and is gone after it', async () => {
    expect(layer.play(roll(), 'seed', 'r1', '#e0a458')).toBe(true);
    expect(h.rolling).toEqual(['r1']);
    await vi.advanceTimersByTimeAsync(700);
    expect(numbers()).toBe(8);
    expect([h.rolling.length, h.sounds]).toEqual([1, 1]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(h.rolling).toEqual(['r1', null]);
    await vi.advanceTimersByTimeAsync(1300);
    expect([numbers(), h.arrived]).toEqual([0, 1]);
  });

  it('shows the figures 2 seconds after the roll, however late its dice come', async () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (draw: FrameRequestCallback) => frames.push(draw));
    layer.play(roll(), 'seed', 'r1', '#e0a458');
    await vi.advanceTimersByTimeAsync(1500);
    // The first picture, and the one that starts the throw's clock.
    for (const _ of [1, 2]) frames.pop()!(performance.now());
    expect(h.sounds).toBe(1);
    await vi.advanceTimersByTimeAsync(490);
    expect(h.rolling).toEqual(['r1']);
    await vi.advanceTimersByTimeAsync(20);
    expect(h.rolling).toEqual(['r1', null]);
  });

  it('gives way to the next roll at once', async () => {
    layer.play(roll(), 'seed', 'r1', '#e0a458');
    await vi.advanceTimersByTimeAsync(400);
    layer.play(roll('1d20'), 'seed', 'r2', '#e0a458');
    expect([last(), h.hushed]).toEqual(['r2', 1]);
    await vi.advanceTimersByTimeAsync(100);
    expect(numbers()).toBe(1);
    await vi.advanceTimersByTimeAsync(3000);
    expect([h.rolling, h.arrived]).toEqual([['r1', 'r2', null], 1]);
  });

  it('throws nothing and holds nothing back when off, hidden, without dice or with too many', () => {
    h.mode = 'off';
    expect(layer.play(roll(), 's', 'r', '#e0a458')).toBe(false);
    h.mode = 'simple';
    h.hidden = true;
    expect(layer.play(roll(), 's', 'r', '#e0a458')).toBe(false);
    h.hidden = false;
    expect(layer.play(roll('21d6'), 's', 'r', '#e0a458')).toBe(false);
    expect(layer.play(undefined, 's', 'r', '#e0a458')).toBe(false);
    expect(h.rolling).toEqual([]);
  });

  it('with reduced motion the dice only lie there, and the figures are there at once', async () => {
    h.reduced = true;
    expect(layer.play(roll('1d20'), 's', 'r', '#e0a458')).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    const at = () => layer.el.querySelector<HTMLElement>('.dice-css-die')?.style.transform;
    const first = at();
    expect(first).toBeTruthy();
    await vi.advanceTimersByTimeAsync(900);
    expect(at()).toBe(first);
    await vi.advanceTimersByTimeAsync(1500);
    expect([numbers(), h.sounds, h.arrived, h.rolling.filter(Boolean)]).toEqual([0, 0, 0, []]);
  });

  it('leaving the page lets the figures go and ends the sound', async () => {
    layer.play(roll(), 'seed', 'r1', '#e0a458');
    await vi.advanceTimersByTimeAsync(300);
    layer.destroy();
    expect([last(), h.hushed, layer.el.isConnected, layer.el.childElementCount]).toEqual([null, 1, false, 0]);
  });
});

it('underlines a 6 and a 9 on every die', () => {
  for (const [kind, lines] of [[6, 1], [8, 1], [10, 2], [12, 2], [20, 2]] as const) {
    const faces = dieFaces(kind, 30), labels = faces.map((_, i) => String(kind === 10 ? i : i + 1));
    expect(faces.flatMap((_, i) => faceNumbers(kind, faces, labels, i, 0)).filter((n) => n.underlined)).toHaveLength(lines);
  }
});
