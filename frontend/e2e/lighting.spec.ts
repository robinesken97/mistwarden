// Added for Mistwarden on 2026-12-26.
/**
 * The darkness a player sees and the ground they remember, pixel by pixel in
 * a real browser. The app's own drawing code is built from
 * src/test/lightingScenes.ts and run on an empty page, so it needs no
 * instance: `npx playwright test lighting --no-deps`.
 */

import path from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import { build } from 'vite';

/** What src/test/lightingScenes.ts hands out, as far as a test reads it. */
interface Scenes {
  walk(name: string): { remembered: number; wrong: number[]; grey: number; soft: number; leaked: number; behindWall: number };
  edge(name: string, gmPreview: boolean): { lighter: number; softened: number; softenedAtWall: number; glowing: number; overdark: string[] };
  joins(name: string): number[][];
  lines(name: string): number;
  emptied(): number[];
  darknessEmptied(): Promise<{ before: number; emptied: number; after: number }>;
  bigMap(): { size: number; lit: number };
  marks(): Array<{ at: number; beside: number }>;
  dragged(): Promise<{ off: number; changed: number; emptied: Record<string, number> }>;
}

const src = path.resolve(import.meta.dirname, '../src');
let script = '';

test.beforeAll(async () => {
  const built = await build({
    configFile: false,
    logLevel: 'error',
    resolve: { alias: { '@': src } },
    build: { write: false, minify: false, lib: { entry: path.join(src, 'test/lightingScenes.ts'), name: 'scenes', formats: ['iife'] } },
  });
  script = (Array.isArray(built) ? built : [built]).flatMap((b) => ('output' in b ? b.output : [])).map((o) => ('code' in o ? o.code : '')).join('\n');
});

test.beforeEach(async ({ page }) => {
  await page.addScriptTag({ content: script });
});

const walk = (page: Page, name: string) => page.evaluate((scene) => {
  const { remembered, wrong, grey, soft, leaked, behindWall } = (globalThis as unknown as { scenes: Scenes }).scenes.walk(scene);
  return { remembered, wrong, grey, soft, leaked, behindWall };
}, name);

const SCENES = ['torch', 'darkvision', 'blindsight', 'door', 'bothSides', 'corner', 'slanted', 'darkness', 'fog', 'companionFirst', 'companionLast', 'daylight'];

for (const name of SCENES) {
  test(`${name}: remembers what was seen and nothing beside it`, async ({ page }) => {
    const found = await walk(page, name);
    expect(found.remembered).toBeGreaterThan(100);
    expect(found.wrong).toEqual([]);
    expect(found.grey).toBeGreaterThan(100);
    expect(found.leaked).toBe(0);
    expect(found.behindWall).toBe(0);
    // By daylight all that was seen ends at walls.
    if (name !== 'daylight') expect(found.soft).toBeGreaterThan(100);
  });

  test(`${name}: the edge of sight is soft, inwards only, and stays on a wall`, async ({ page }) => {
    for (const gmPreview of [false, true]) {
      const found = await page.evaluate(
        ([scene, gm]) => (globalThis as unknown as { scenes: Scenes }).scenes.edge(scene, gm),
        [name, gmPreview] as const
      );
      expect(found.lighter).toBe(0);
      expect(found.softened).toBeGreaterThan(100);
      expect(found.softenedAtWall).toBe(0);
      expect(found.glowing).toBe(0);
      expect(found.overdark).toEqual([]);
    }
  });
}

const scenes = <T>(page: Page, ask: 'joins' | 'lines' | 'bigMap' | 'emptied' | 'darknessEmptied' | 'dragged' | 'marks', name = '') =>
  page.evaluate(([fn, scene]) => (globalThis as unknown as { scenes: Record<string, (n: string) => unknown> }).scenes[fn](scene), [ask, name] as const) as Promise<T>;

for (const name of ['blindsight', 'corner', 'door']) {
  test(`${name}: the soft edge runs into the wall in one line`, async ({ page }) => {
    for (const offsets of await scenes<number[][]>(page, 'joins', name)) {
      const steps = offsets.slice(1).map((off, i) => Math.abs(off - offsets[i]));
      expect(Math.max(...steps), offsets.join(' ')).toBeLessThanOrEqual(1);
      // Soft away from the wall, or the line would be straight for want of a soft edge.
      expect(Math.max(...offsets)).toBeGreaterThan(2);
      if (name === 'blindsight') expect(Math.max(...offsets) - Math.min(...offsets), offsets.join(' ')).toBeLessThanOrEqual(1);
    }
  });
}

test('daylight: draws no line over ground in sight', async ({ page }) => {
  expect(await scenes<number>(page, 'lines', 'daylight')).toBe(0);
});

test('remembered ground does not show once the browser has emptied its canvas, until more is seen', async ({ page }) => {
  const [two, blank, third] = await scenes<number[]>(page, 'emptied');
  // Two squares of 150 px a side, less their soft edge.
  expect(two).toBeGreaterThan(35_000);
  expect(blank).toBe(0);
  // With the square seen after, the two before it are back.
  expect(third).toBeGreaterThan(two * 1.5 - 500);
  expect(third).toBeLessThan(two * 1.5 + 500);
});

test('the darkness is drawn again once the browser has emptied it without a word and the view moves', async ({ page }) => {
  const { before, emptied, after } = await scenes<{ before: number; emptied: number; after: number }>(page, 'darknessEmptied');
  expect(emptied).toBeGreaterThan(100_000);
  expect(after).toBe(before);
});

test('a map too big for one canvas is dark all over beyond the light', async ({ page }) => {
  const { size, lit } = await scenes<{ size: number; lit: number }>(page, 'bigMap');
  expect(size).toBeLessThan(1);
  expect(lit).toBe(0);
});

test('the marks on the grey ground let no pixel of the map through', async ({ page }) => {
  for (const { at, beside } of await scenes<ReturnType<Scenes['marks']>>(page, 'marks')) {
    expect(beside).toBeGreaterThan(14);
    expect(Math.abs(at - beside)).toBeLessThan(10);
  }
});

test('a torch that is dragged looks as it does drawn at once, and an emptied canvas is found out under way', async ({ page }) => {
  const { off, changed, emptied } = await scenes<Awaited<ReturnType<Scenes['dragged']>>>(page, 'dragged');
  expect(changed).toBeGreaterThan(10000);
  // Rounding of a pixel here and there on an outline.
  expect(off).toBeLessThan(60);
  for (const [canvas, wrong] of Object.entries(emptied)) expect(wrong, canvas).toBeLessThan(60);
});
