// Without a graphics card the browser works WebGL out on the processor: three.js would freeze the table, so the simple view throws the dice.
import { afterEach, expect, it, vi } from 'vitest';
import { rollDice } from '@/utils/dice-parser';
import { createDiceLayer } from '../layer';
import { device } from '../mode';

const h = vi.hoisted(() => ({ name: '', lost: 0, rooms: 0, asked: 0 }));
vi.mock('three', async (load) => ({
  ...(await load<typeof import('three')>()),
  WebGLRenderer: class {
    shadowMap = {};
    constructor() { h.asked++; }
    getContext = () => ({ getExtension: () => ({ UNMASKED_RENDERER_WEBGL: 1 }), getParameter: () => h.name });
    setPixelRatio() {}
    dispose() {}
    forceContextLoss() { h.lost++; }
  },
  // As far as the test follows the 3D view: the costly light of the room.
  PMREMGenerator: class { constructor() { h.rooms++; throw new Error('far enough'); } },
}));

const layer = createDiceLayer({ mode: () => '3d', center: () => ({ x: 0, y: 0 }), target: () => ({ x: 0, y: 0 }), arrived() {}, rolling() {}, sound: () => () => {} });
afterEach(() => { layer.destroy(); device.software = false; });

it.each([
  ['ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (LLVM 10.0.0) (0x0000C0DE)), SwiftShader driver)', 0],
  ['llvmpipe (LLVM 17.0.6, 256 bits)', 0],
  ['ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0)', 0],
  ['Apple Software Renderer', 0],
  ['Mesa OffScreen', 0],
  ['ANGLE (Apple, ANGLE Metal Renderer: Apple M5, Unspecified Version)', 1],
  ['Apple GPU', 1],
])('%s: the 3D view starts %i times', async (name, rooms) => {
  Object.assign(h, { name, lost: 0, rooms: 0 });
  layer.play(rollDice('1d20', () => 0.4), 'seed', 'r1', '#e0a458');
  await vi.waitFor(() => expect(layer.el.querySelector('.dice-css-die')).toBeTruthy(), 10_000);
  expect([h.rooms, h.lost]).toEqual([rooms, 1 - rooms]);
});

it('asks the device once: the next view after a rest is the simple one at once', async () => {
  Object.assign(h, { name: 'llvmpipe', asked: 0 });
  for (const id of ['r1', 'r2']) {
    layer.play(rollDice('1d20', () => 0.4), 'seed', id, '#e0a458');
    await vi.waitFor(() => expect(layer.el.querySelector('.dice-css-die')).toBeTruthy(), 10_000);
    layer.destroy();
  }
  expect(h.asked).toBe(1);
});
