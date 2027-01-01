// Takes every picture of README.md from the app's dev pages, which show sample data only.
//
//   cd frontend && npm run dev                      (any port)
//   node scripts/readme-pictures.mjs http://localhost:5173 [name ...]
//
// Needs Playwright's WebKit (cd frontend && npx playwright install webkit), cwebp and img2webp (for the film).
// PLAYWRIGHT_FROM: another package.json to load Playwright from. OUT: another folder than docs/images.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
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

async function open(path, width, height, storage = {}) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, colorScheme: 'dark' });
  await context.addInitScript((entries) => { for (const [k, v] of entries) localStorage.setItem(k, v); }, Object.entries({ 'mistwarden.tourOffered.gm': 'yes', 'mistwarden.tourOffered.player': 'yes', ...storage }));
  const page = await context.newPage();
  page.on('pageerror', (e) => { console.error(path, e.message); process.exitCode = 1; });
  await page.goto(new URL(path, base).href, { waitUntil: 'networkidle', timeout: 120_000 });
  await page.waitForTimeout(3500);
  return page;
}

/** The grid square under a point of the window, from the toolbar's "(column, row)" readout. */
async function squareAt(page, x, y) {
  await page.mouse.move(x, y);
  await page.waitForTimeout(30);
  const text = await page.getByText(/^\(-?\d+, -?\d+\)$/).first().textContent({ timeout: 700 });
  return text.match(/-?\d+/g).map(Number);
}

/** Size and top left corner of a map of `rows` rows in the window, found by looking for the edges of grid squares. */
async function mapAt(page, rows) {
  // A point with a creature on it has no readout, so several are tried.
  for (const [fx, fy] of [[560, 320], [700, 600], [900, 200], [650, 160], [1000, 620], [580, 500], [760, 300]]) {
    try {
      const edge = async (axis, from) => {
        const at = async (n) => (await squareAt(page, axis ? fx : n, axis ? n : fy))[axis];
        const first = await at(from);
        let span = 1;
        while ((await at(from + span)) === first) span *= 2;
        let lo = from;
        let hi = from + span;
        while (hi - lo > 0.6) {
          const mid = (lo + hi) / 2;
          if ((await at(mid)) === first) lo = mid; else hi = mid;
        }
        return { at: hi, next: await at(hi + 1) };
      };
      const x1 = await edge(0, fx);
      const x2 = await edge(0, x1.at + 4);
      const y1 = await edge(1, fy);
      const size = x2.at - x1.at;
      return { left: x1.at - x1.next * size, top: y1.at - (rows - 1 - y1.next) * size, from: [fx, fy] };
    } catch { /* a creature is in the way */ }
  }
  throw new Error('no free square to read the map from');
}

/** The table of a scene (pages/dev/themes/readmeScenes.ts) with its map's top left corner at `at`. */
async function scene(name, { tab, width, height, zoom, at: [left, top], rows = 16, fold = false, player = false, layout }) {
  const page = await open(`/dev/themes-table?scene=${name}&tab=${tab}&reaction=0&rail=none${player ? '&player' : ''}${layout ? `&layout=${layout}` : ''}`, width, height);
  await page.keyboard.press('Escape');
  if (fold) await page.getByRole('button', { name: 'Fold panel' }).click();
  await page.getByRole('button', { name: 'Fit map' }).click();
  for (let i = 0; i < zoom; i++) await page.getByRole('button', { name: 'Zoom in' }).click();
  await page.waitForTimeout(500);
  const was = await mapAt(page, rows);
  // The wheel drags the map.
  await page.mouse.move(...was.from);
  await page.mouse.wheel(was.left - left, was.top - top);
  await page.keyboard.press('Escape'); // closes the toolbar of a selected token
  await page.mouse.move(200, 32); // on the header: no tooltip and no readout stays
  await page.waitForTimeout(1500);
  return page;
}

const whole = async (path, width, height) => (await open(path, width, height)).screenshot();

/** The same with nothing selected, so that no card or token toolbar covers the map. */
async function calm(path, width, height) {
  const page = await open(path, width, height);
  await page.keyboard.press('Escape');
  await page.mouse.move(1, 1);
  await page.waitForTimeout(1500); // the phone's map moves to its token after it loads
  return page.screenshot();
}

const element = async (path, width, height, selector) => (await open(path, width, height)).locator(selector).first().screenshot();

/** Aim, burst and outline of an area as an animated WebP, from the dev page that draws it at any time. */
async function film(webp) {
  const page = await open('/dev/area-look?view=readmeFilm', 700, 500);
  const frames = [];
  const urls = [];
  for (let i = 0; 0.4 + i / 12 <= 7.6; i++) {
    urls.push(await page.evaluate((t) => window.areaFrame(t), 0.4 + i / 12));
    frames.push([await framed(page, `aim-${i}`, urls.at(-1)), 83]);
  }
  // As the walk's film does it: out to the dark ground and in again at the start, so that the loop has no jump.
  for (let i = 1; i <= 4; i++) frames.push([await framed(page, `aim-out-${i}`, urls.at(-1), null, i / 4), 83]);
  for (let i = 3; i >= 1; i--) frames.push([await framed(page, `aim-in-${i}`, urls[0], null, i / 4), 83]);
  animate(webp, frames, 60);
}

/** A film's picture, 1000 px wide with its rounded corner and edge, written as `name`.png; `over`, or the dark ground, lies on it at `mix`. */
async function framed(page, name, url, over = null, mix = 0) {
  const png = await page.evaluate(async ([url, over, mix]) => {
    const [image, top] = await Promise.all([url, over ?? url].map(async (src) => {
      const i = new Image();
      i.src = src;
      await i.decode();
      return i;
    }));
    const width = 1000;
    const canvas = Object.assign(document.createElement('canvas'), { width, height: Math.round((width * image.height) / image.width) });
    const ctx = canvas.getContext('2d');
    // The edge lies on the picture: half over nothing, it would add up from frame to frame into a white line.
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(0, 0, canvas.width, canvas.height, 33);
    ctx.clip();
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    ctx.globalAlpha = mix;
    ctx.fillStyle = '#090908';
    if (over) ctx.drawImage(top, 0, 0, canvas.width, canvas.height);
    else ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
    ctx.beginPath();
    ctx.roundRect(1, 1, canvas.width - 2, canvas.height - 2, 32);
    ctx.strokeStyle = 'rgba(236,235,232,0.22)';
    ctx.lineWidth = 2;
    ctx.stroke();
    return canvas.toDataURL('image/png').split(',')[1];
  }, [url, over, mix]);
  const file = join(tmp, `${name}.png`);
  writeFileSync(file, Buffer.from(png, 'base64'));
  return file;
}

/** `frames`: [png, milliseconds it stays]. */
const animate = (webp, frames, quality) => execFileSync('img2webp',
  ['-loop', '0', '-lossy', '-q', String(quality), '-m', '6', ...frames.flatMap(([png, ms]) => ['-d', String(ms), png]), '-o', webp]);

/**
 * A player's night (scene `night`): Corvin walks with his torch from the campfire to the tavern, the door opens, a dip
 * to the dark and back. The app draws every picture. The whole map and nothing else: a window wide enough that no card lies on it.
 */
async function walk(webp) {
  const page = await scene('night', { tab: 'party', width: 1400, height: 1000, zoom: 0, at: [120, 90], player: true, fold: true });
  const shot = async () => `data:image/png;base64,${(await page.screenshot({ clip: { x: 120, y: 90, width: 1160, height: 773 } })).toString('base64')}`;
  // Squares from the map's top left: by the fire, the bend, before the door.
  const [from, bend, to] = [[8, 9], [10, 6], [13, 6]];
  const walked = [await shot()];
  for (let i = 1; i <= 36; i++) {
    const u = (1 - Math.cos((Math.PI * i) / 36)) / 2; // eased
    const at = from.map((v, axis) => (1 - u) ** 2 * v + 2 * u * (1 - u) * bend[axis] + u ** 2 * to[axis]);
    await page.evaluate(([column, row]) => window.readmeWalk(column, row), at);
    await page.waitForTimeout(350); // the explored memory is reported at most every 300 ms
    walked.push(await shot());
  }
  await page.evaluate(() => window.readmeDoor());
  await page.waitForTimeout(600);
  const open = await shot();
  const closed = walked.at(-1);
  // The open door comes first: it is the still picture, and the loop's end walks into it. Then out to the dark ground
  // and in again at the fire, so that Corvin is never seen twice.
  const frames = [[await framed(page, 'open', open), 1400]];
  for (let i = 1; i <= 4; i++) frames.push([await framed(page, `out-${i}`, open, null, i / 4), 83]);
  for (let i = 3; i >= 1; i--) frames.push([await framed(page, `in-${i}`, walked[0], null, i / 4), 83]);
  for (const [i, url] of walked.entries()) frames.push([await framed(page, `walk-${i}`, url), i === 36 ? 450 : 83]);
  // The light behind the door comes up; Corvin stands in both pictures.
  for (let i = 1; i <= 3; i++) frames.push([await framed(page, `door-${i}`, closed, open, i / 4), 83]);
  animate(webp, frames, 75);
}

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

/**
 * The lantern beside the README's title. GitHub draws a line under the title: a patch in the page's colour breaks it 12 px
 * before and after the lantern, whose middle lies on it. 94 x 96 px, 28 of them at the right for the line to go on.
 */
const lantern = (page) => async (webp) => {
  const logo = readFileSync(join(root, 'assets/default-logo.png')).toString('base64');
  const tab = await (await browser.newContext({ viewport: { width: 94, height: 96 }, deviceScaleFactor: 3 })).newPage();
  await tab.setContent(`<style>body{margin:0;overflow:hidden} i,img{position:absolute} i{top:41px;width:66px;height:18px;background:${page}} img{height:109.36px;left:-21.75px;top:-4.68px}</style><i></i><img src="data:image/png;base64,${logo}">`);
  await tab.evaluate(() => document.images[0].decode());
  const png = join(tmp, 'lantern.png');
  writeFileSync(png, await tab.screenshot({ omitBackground: true }));
  execFileSync('cwebp', ['-quiet', '-lossless', png, '-o', webp]);
};

// name -> [width of the written picture, how to take it]; no width: it writes its own file
const PICTURES = {
  'lantern-dark': [null, lantern('#0d1117')], // GitHub's two page colours
  'lantern-light': [null, lantern('#ffffff')],
  table: [1920, async () => (await scene('fight', { tab: 'initiative', width: 1280, height: 880, zoom: 7, at: [0, -30] })).screenshot()],
  map: [null, walk],
  aim: [null, film],
  log: [800, async () => (await open('/dev/log?cast&open&row=r6,r7', 420, 1400)).screenshot({ clip: { x: 18, y: 99, width: 385, height: 469 } })],
  // Taller than the picture, so that no card fades out inside it; 876 ends every column between two rows.
  sheet: [1600, async () => (await open('/dev/play/readme', 1280, 1400)).screenshot({ clip: { x: 16, y: 64, width: 1248, height: 876 } })],
  builder: [1600, () => whole('/dev/builder?step=3', 1180, 820)],
  // Tall enough that the preview's fade at the window's foot lies below the page.
  print: [1200, async () => {
    const page = await open('/dev/print/readme', 820, 1600);
    const box = await page.locator('.print-page').first().boundingBox();
    // Whole pixels inside the page: an element screenshot rounds outwards and takes a line of the preview with it.
    return page.screenshot({ clip: { x: Math.ceil(box.x), y: Math.ceil(box.y), width: Math.floor(box.width), height: Math.floor(box.height) } });
  }],
  books: [1600, async () => {
    const dialog = await open('/dev/table-dialogs?c=book-import&form', 900, 900);
    await dialog.getByRole('button', { name: 'Check import', disabled: false }).waitFor(); // the dev page fills the form itself
    await dialog.waitForTimeout(500);
    await dialog.addStyleTag({ content: '[role=dialog] :focus-visible > svg { outline: none !important }' }); // no focus ring on the X
    return beside([
      await dialog.locator('[role=dialog]').first().screenshot(),
      await element('/dev/library?tab=items', 900, 900, 'main section'),
    ], { height: 800 });
  }],
  devices: [1600, async () => beside([
    // Zoomed until the map's height fills the iPad.
    await (await scene('fight', { tab: 'party', width: 820, height: 1180, zoom: 3, at: [-500, -80], layout: 'tablet' })).screenshot(),
    await calm('/dev/themes-table?scene=fight&layout=phone&tab=sheet&reaction=0', 390, 844),
  ], { height: 900 })],
};

const unknown = only.filter((name) => !(name in PICTURES));
if (unknown.length) throw new Error(`no such picture: ${unknown.join(', ')}. Known: ${Object.keys(PICTURES).join(', ')}`);

let bytes = 0;
for (const [name, [width, take]] of Object.entries(PICTURES)) {
  if (only.length && !only.includes(name)) continue;
  const png = join(tmp, `${name}.png`);
  const webp = join(out, `${name}.webp`);
  if (width) {
    writeFileSync(png, await take());
    execFileSync('cwebp', ['-quiet', '-q', '82', '-m', '6', '-resize', String(width), '0', png, '-o', webp]);
  } else await take(webp);
  bytes += statSync(webp).size;
  console.log(`${name}.webp ${Math.round(statSync(webp).size / 1024)} KB`);
}
console.log(`sum ${Math.round(bytes / 1024)} KB`);
await browser.close();
rmSync(tmp, { recursive: true, force: true });
