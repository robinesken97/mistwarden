// Takes every picture of README.md from the app's dev pages, which show sample data only.
//
//   cd frontend && npm run dev                      (any port)
//   node scripts/readme-pictures.mjs http://localhost:5173 [name ...]
//
// Needs Playwright's WebKit (cd frontend && npx playwright install webkit) and cwebp.
// PLAYWRIGHT_FROM: another package.json to load Playwright from. OUT: another folder than docs/images.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const [base, ...only] = process.argv.slice(2);
if (!base) throw new Error('usage: node scripts/readme-pictures.mjs <dev server URL> [name ...]');
const { webkit } = createRequire(process.env.PLAYWRIGHT_FROM ?? join(root, 'frontend/package.json'))('playwright');
const out = process.env.OUT ?? join(root, 'docs/images');
const tmp = mkdtempSync(join(tmpdir(), 'readme-pictures-'));
mkdirSync(out, { recursive: true });

const browser = await webkit.launch();

async function open(path, width, height) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, colorScheme: 'dark' });
  const page = await context.newPage();
  page.on('pageerror', (e) => { console.error(path, e.message); process.exitCode = 1; });
  // The table page draws on a plain sample ground; the practice campaign's own map looks like a real scene.
  await page.route('**/pages/dev/themes/dungeon.svg*', (route) => route.request().resourceType() === 'image'
    ? route.fulfill({ path: join(root, 'backend/assets/practice/courtyard.png'), contentType: 'image/png' })
    : route.continue());
  await page.goto(new URL(path, base).href, { waitUntil: 'load', timeout: 120_000 });
  await page.waitForTimeout(3500);
  return page;
}

async function fitMap(page) {
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Fit map' }).click();
  await page.mouse.move(700, 8); // off the toolbar, so that no tooltip stays
  await page.waitForTimeout(1200);
}

const table = async (query, clip) => {
  const page = await open(`/dev/themes-table?reaction=0&${query}`, 1280, 820);
  await fitMap(page);
  return page.screenshot({ clip });
};

const whole = async (path, width, height) => (await open(path, width, height)).screenshot();

const element = async (path, width, height, selector) => (await open(path, width, height)).locator(selector).first().screenshot();

/** Sets pictures side by side on the app's page colour, all at one height unless `height` is null. */
async function beside(shots, { height, columns = shots.length, width = 1600 }) {
  const page = await (await browser.newContext({ viewport: { width, height: 100 }, deviceScaleFactor: 2 })).newPage();
  const images = shots.map((png) => `<img src="data:image/png;base64,${png.toString('base64')}">`).join('');
  const grid = height
    ? `display:flex;justify-content:center;gap:24px} img{height:${height}px`
    : `display:grid;grid-template-columns:repeat(${columns},1fr);gap:24px;align-items:center} img{width:100%`;
  await page.setContent(`<style>html{background:#090908} body{margin:0;padding:24px;width:max-content;min-width:${height ? 0 : width - 48}px;${grid}}</style>${images}`);
  await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));
  return page.locator('body').screenshot();
}

// name -> [width of the written picture, how to take it]
const PICTURES = {
  table: [1920, () => table('tab=initiative&rail=none')],
  map: [1600, async () => beside([
    await table('player&tab=party&rail=none', { x: 518, y: 169, width: 700, height: 543 }), // the map as a player sees it
    await (async () => {
      const page = await open('/dev/heads-x?c=atmo', 1280, 820);
      await page.evaluate(() => document.activeElement?.blur());
      return page.screenshot({ clip: { x: 830, y: 0, width: 450, height: 820 } });
    })(),
  ], { height: 700 })],
  spells: [1600, async () => {
    const page = await open('/dev/area-hits?p=all&map=dark&hits=1', 1100, 1000);
    const shapes = [];
    for (let i = 0; i < 4; i++) shapes.push(await page.locator('canvas').nth(i).screenshot());
    return beside(shapes, { columns: 2, width: 1100 });
  }],
  log: [1600, () => table('tab=log&rail=none')],
  sheet: [1600, () => whole('/dev/play/aldric', 1280, 820)],
  builder: [1600, () => whole('/dev/builder?step=3', 1180, 820)],
  print: [1600, async () => beside([
    await whole('/dev/print/caster', 820, 1100),
    await element('/dev/act?cards=check-dc', 440, 900, 'section[data-card-state] > :not(a)'),
  ], { columns: 2 })],
  books: [1600, async () => beside([
    await element('/dev/table-dialogs?c=book-import', 900, 900, '[role=dialog]'),
    await element('/dev/library?tab=items', 900, 900, 'main section'),
  ], { height: 800 })],
  devices: [1600, async () => beside([
    await whole('/dev/themes-table?layout=tablet&tab=initiative&reaction=0', 820, 1180),
    await whole('/dev/themes-table?layout=phone&tab=sheet&reaction=0', 390, 844),
  ], { height: 900 })],
};

const unknown = only.filter((name) => !(name in PICTURES));
if (unknown.length) throw new Error(`no such picture: ${unknown.join(', ')}. Known: ${Object.keys(PICTURES).join(', ')}`);

let bytes = 0;
for (const [name, [width, take]] of Object.entries(PICTURES)) {
  if (only.length && !only.includes(name)) continue;
  const png = join(tmp, `${name}.png`);
  const webp = join(out, `${name}.webp`);
  writeFileSync(png, await take());
  execFileSync('cwebp', ['-quiet', '-q', '82', '-m', '6', '-resize', String(width), '0', png, '-o', webp]);
  bytes += statSync(webp).size;
  console.log(`${name}.webp ${Math.round(statSync(webp).size / 1024)} KB`);
}
console.log(`sum ${Math.round(bytes / 1024)} KB`);
await browser.close();
rmSync(tmp, { recursive: true, force: true });
