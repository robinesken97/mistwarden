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

const SCENES = ['torch', 'darkvision', 'blindsight', 'door', 'bothSides', 'corner', 'slanted', 'darkness', 'fog', 'daylight'];

for (const name of SCENES) {
  test(`${name}: remembers what was seen and nothing beside it`, async ({ page }) => {
    const found = await walk(page, name);
    expect(found.remembered).toBeGreaterThan(100);
    expect(found.wrong).toEqual([]);
    expect(found.grey).toBeGreaterThan(100);
    expect(found.leaked).toBe(0);
    expect(found.behindWall).toBe(0);
    expect(found.soft).toBeGreaterThan(name === 'daylight' ? 0 : 100);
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
