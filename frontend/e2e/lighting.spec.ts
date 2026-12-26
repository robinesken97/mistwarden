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
  walk(name: string): { remembered: number; wrong: number[]; grey: number; leaked: number };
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
  const { remembered, wrong, grey, leaked } = (globalThis as unknown as { scenes: Scenes }).scenes.walk(scene);
  return { remembered, wrong, grey, leaked };
}, name);

const SCENES = ['torch', 'darkvision', 'blindsight', 'door', 'bothSides', 'corner', 'darkness', 'fog', 'daylight'];

for (const name of SCENES) {
  test(`${name}: remembers what was seen and nothing beside it`, async ({ page }) => {
    const found = await walk(page, name);
    expect(found.remembered).toBeGreaterThan(100);
    expect(found.wrong).toEqual([]);
    expect(found.grey).toBeGreaterThan(100);
    expect(found.leaked).toBe(0);
  });
}
