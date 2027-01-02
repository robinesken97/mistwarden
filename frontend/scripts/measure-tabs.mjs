// Added for Mistwarden on 2027-01-01.
/**
 * How fast the table's tabs and the map's tools answer a press, in a real browser. Run it against a production build
 * before a release and compare with the last run:
 *
 *   npm run build && npx vite preview --port 4173          # the backend on port 4000, on the database seeded by
 *                                                          # backend/src/__tests__/helpers/measure-tabs-seed.ts (owner, double or fresh)
 *   node scripts/measure-tabs.mjs --base http://localhost:4173 --creds creds.json --campaign <id> \
 *     [--runs 3] [--slow 4] [--browser chromium|webkit] [--touch] [--only Log,Measure] [--out measure-tabs.json] [--names] [--executable <path>]
 *
 * --creds is the JSON file scripts/geometry-sweep.mjs reads; the `gm` in it is enough. --slow is how many times slower the
 * processor is made (Chromium only). --touch is an iPad on its side (1180 by 820, a finger), else 1440 by 900 with a mouse.
 *
 * Every tab and tool is pressed twice, the whole round once and then again, in a page of its own per run; the table
 * shows the median of the runs:
 *   chosen   from the press (the event's own time stamp) to the end of the first frame that shows it chosen
 *   done     to the end of the frame after the last change on the screen inside the panel, the card or the window, no request open
 *   blocked  the longest task in between (50 ms is the shortest a browser reports; '-' is none)
 *   drawn    components that rendered, counted in a page of its own, since counting takes time
 *   map      'page' the campaign page rendered, 'map' the map's component did, 'canvas' it drew a picture again
 *   sent     requests, with what they brought in kB unpacked, and pieces of code among them
 * The last lines tell what parts of the table not shown render while a dice roll, a message and a moved token arrive.
 * --names prints what rendered most for each press; of use with a build made with `--minify false`.
 * Nothing is changed on the instance but the log and one token's place.
 */

import { chromium, webkit, request as apiRequest } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import { parseArgs } from 'node:util';

const { values: args } = parseArgs({
  options: {
    base: { type: 'string' }, creds: { type: 'string' }, campaign: { type: 'string' }, runs: { type: 'string', default: '3' },
    slow: { type: 'string', default: '4' }, browser: { type: 'string', default: 'chromium' }, touch: { type: 'boolean', default: false },
    only: { type: 'string' }, executable: { type: 'string' }, out: { type: 'string' }, names: { type: 'boolean', default: false },
  },
});
if (!args.base || !args.creds || !args.campaign) {
  console.error('Usage: node scripts/measure-tabs.mjs --base <url> --creds <file.json> --campaign <id> [--runs 3] [--slow 4] [--browser chromium|webkit] [--touch] [--only Log,Measure] [--out file.json] [--names]');
  process.exit(2);
}
const creds = JSON.parse(fs.readFileSync(args.creds, 'utf8'));
const C = `/api/campaigns/${args.campaign}`;

/** What is pressed: a name, what to press, where its content stands, and what must be open before it. */
const PANEL = '#wide-panel';
/** Where a tab's own content stands; `ready` is in the page, and not hidden, before `done` is read. */
const CONTENT = { party: '[data-tour="panel-party"]', sheet: '[data-tour="panel-sheet"] [data-sheet]', scenes: '[data-table-part="library"] [id^="scenes-tab-"]', library: '[data-table-part="library"] [id^="library-tab-"]' };
const tab = (name, id) => ({ name, press: `#session-tab-${id}`, root: PANEL, ready: CONTENT[id] ?? `#session-tabpanel-${id}` });
const inside = (name, press, before, ready) => ({ name, press, root: PANEL, before: `#session-tab-${before}`, ready });
const tool = (name, label = name) => ({ name, press: `[data-rail-body] button[aria-label="${label}"]`, root: '[data-rail-body]' });
const GROUPS = [
  [tab('Initiative', 'initiative'), tab('Party', 'party'), tab('Log', 'log'), tab('Notes', 'notes'), tab('Handouts', 'handouts'), tab('Session', 'session'),
    tab('Scenes', 'scenes'), tab('Library', 'library'), tab('Sheet', 'sheet')],
  ['tokens', 'creatures', 'spells', 'items', 'options', 'tables'].map((id) => inside(`Library: ${id}`, `#library-tab-${id}`, 'library', `#library-tab-${id}[aria-selected=true]`)),
  ['sessions', 'mine'].map((id) => inside(`Notes: ${id}`, `#notes-tab-${id}`, 'notes')),
  ['tokens', 'templates', 'scenes'].map((id) => inside(`Scenes: ${id}`, `#scenes-tab-${id}`, 'scenes')),
  ['spells', 'inventory', 'effects', 'sheet'].map((id) => inside(`Sheet: ${id}`, `#wide-panel [role=tab][id$="-tab-${id}"]`, 'sheet', `[data-sheet-tab="${id}"]:not([hidden], [data-tab-away])`)),
  // The creature's card: a token's stat block on the map (openCreature).
  ['info', 'effects', 'block'].map((id) => ({ name: `Creature card: ${id}`, press: `[role=tablist][aria-label$="stat block"] [id$="-tab-${id}"]`, root: 'body', creature: true })),
  [tool('Measure'), tool('Spell area'), tool('Draw'), tool('Active effects'), tool('DM tools'), tool('Grid')],
  ['Walls', 'Lights', 'Terrain', 'Fog'].map((word) => ({ name: `DM tools: ${word}`, press: `[role=tablist][aria-label="DM tools"] [role=tab]:has-text("${word}")`, root: '[data-rail-body]', before: '[data-rail-body] button[aria-label="DM tools"]' })),
  // Named by what it is when it is on the page (Mapmaker is a row of the ⋯ menu).
  [{ name: 'Music', press: '[data-tour="tool-atmosphere"]', root: 'body', window: true }, { name: 'Mapmaker', press: '[data-tour="more-menu"]', root: 'body', menu: 'Mapmaker', window: true }],
];

/** Runs in the page before its scripts: the clock of a press, and with `counting` React's commits, told apart by part. */
function instrument({ counting }) {
  const S = (window.__speed = { tasks: [], drawn: null, press: null });
  try { new PerformanceObserver((list) => { for (const e of list.getEntries()) S.tasks.push([e.startTime, e.duration]); }).observe({ type: 'longtask', buffered: true }); } catch { /* WebKit has none */ }
  // The map's canvases: how many times one was wiped, the first step of each draw.
  S.wipes = 0;
  const clear = CanvasRenderingContext2D.prototype.clearRect;
  CanvasRenderingContext2D.prototype.clearRect = function wiped(...at) { if (this.canvas.closest?.('[data-table-part="map"]')) S.wipes += 1; return clear.apply(this, at); };
  /** Runs `then` once the frame being made is on the screen. */
  const painted = (then) => requestAnimationFrame(() => { const c = new MessageChannel(); c.port1.onmessage = () => then(performance.now()); c.port2.postMessage(0); });
  const isOn = (el) => el?.getAttribute('aria-selected') === 'true' || el?.getAttribute('aria-pressed') === 'true' || el?.getAttribute('aria-expanded') === 'true';
  const inSight = (el) => !!el && !el.closest('.panel-away, [data-tab-away]') && getComputedStyle(el).visibility === 'visible' && el.getClientRects().length > 0;
  const onScreen = (el) => {
    if (!inSight(el)) return false;
    const box = el.getBoundingClientRect();
    const view = el.closest('#wide-panel')?.getBoundingClientRect() ?? { top: 0, bottom: innerHeight };
    return box.bottom > view.top && box.top < view.bottom;
  };
  S.arm = ({ selector, root, opens, ready }) => {
    const press = (S.press = { at: null, chosen: null, last: null, ready: null });
    const before = opens ? document.querySelectorAll('[role=dialog]').length : 0;
    const find = () => [...document.querySelectorAll(selector.replace(/:has-text\("(.+)"\)/, ''))].find((el) => !selector.includes(':has-text') || el.textContent.includes(selector.match(/:has-text\("(.+)"\)/)[1]));
    // A Library tab's old row of tabs marks the press too, in a panel named for what it still shows: a new row has come.
    const old = ready?.startsWith('#library-tab-') ? document.querySelector('[data-table-part="library"] section') : null;
    const there = () => !ready || ([...document.querySelectorAll(ready)].some(inSight) && !(old && old.isConnected));
    const on = () => (opens ? document.querySelectorAll('[role=dialog]').length > before || isOn(find()) : isOn(find()));
    const first = (e) => {
      press.at = e.timeStamp;
      const wait = () => { if (there()) painted((now) => { press.ready = now; }); else if (performance.now() - press.at < 8000) requestAnimationFrame(wait); else press.ready = NaN; };
      requestAnimationFrame(wait);
      const look = () => painted((now) => { if (press.chosen !== null) return; if (on()) press.chosen = now; else if (now - press.at < 5000) look(); });
      look();
    };
    window.addEventListener('click', first, { capture: true, once: true });
    press.watch = new MutationObserver((changes) => {
      if (press.at === null) return;
      // What came is looked at itself, not the list it came to: rows under the screen's edge are not waited for.
      const changed = new Set(changes.flatMap((c) => {
        const came = [...c.addedNodes].filter((n) => n.nodeType === 1);
        return came.length ? came : [c.target.nodeType === 1 ? c.target : c.target.parentElement];
      }).filter((el) => el?.closest(root)));
      if (!changed.size) return;
      const before = press.last;
      press.last = Infinity;
      // A tab not shown may change too; that is not the content waited for.
      painted((now) => { press.last = [...changed].some(onScreen) ? now : press.last === Infinity ? before : press.last; });
    });
    press.watch.observe(document.body, { childList: true, characterData: true, subtree: true });
  };
  S.read = () => {
    const { at, chosen, last, ready, watch } = S.press;
    watch.disconnect();
    const end = Math.max(chosen ?? 0, last ?? 0, ready || 0);
    const blocked = Math.max(0, ...S.tasks.filter(([from, long]) => from + long > at && from <= end).map(([, long]) => long));
    return { chosen: chosen === null ? null : chosen - at, done: end - at, blocked, wipes: S.wipes };
  };
  if (!counting) return;
  const nameOf = (type) => (typeof type === 'function' ? type.displayName || type.name : type?.render ? type.render.name : type?.type ? nameOf(type.type) : '') || '?';
  const fiberOf = (el) => { const key = el && Object.keys(el).find((k) => k.startsWith('__reactFiber$')); return key ? el[key] : null; };
  /** The component that draws `selector`'s element, found on the page as the build has no names. */
  const owner = (selector) => { let f = fiberOf(document.querySelector(selector)); while (f && typeof f.type !== 'function') f = f.return; return f?.type ?? null; };
  S.zero = () => { S.drawn = { all: 0, names: {}, zones: {}, page: false, map: false, mapType: owner('[data-table-part="map"] canvas'), pageType: owner('[data-table-page]') }; S.wipes = 0; };
  const COMPONENT = new Set([0, 1, 11, 14, 15]);
  const zoneOf = (fiber) => {
    const p = fiber.memoizedProps;
    if (fiber.tag === 5) return p?.id?.startsWith?.('session-tabpanel-') ? p.id.slice(17) : null;
    return fiber.tag === 4 ? fiber.stateNode?.containerInfo?.dataset?.tablePart ?? null : null;
  };
  const walk = (fiber, zone) => {
    for (let f = fiber; f; f = f.sibling) {
      const was = f.alternate;
      const at = zoneOf(f) ?? zone;
      if (COMPONENT.has(f.tag) && (f.flags & 1) && was !== f) {
        const D = S.drawn;
        D.all += 1;
        D.zones[at] = (D.zones[at] ?? 0) + 1;
        const name = nameOf(f.type);
        D.names[name] = (D.names[name] ?? 0) + 1;
        if (f.type === D.mapType) D.map = true;
        if (f.type === D.pageType) D.page = true;
      }
      if (!was || was.child !== f.child) walk(f.child, at);
    }
  };
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true, renderers: new Map(), inject: () => 1, onCommitFiberUnmount() {}, onPostCommitFiberRoot() {},
    onCommitFiberRoot(_id, root) { if (S.drawn) walk(root.current, 'table'); },
  };
}

const api = await apiRequest.newContext({ baseURL: args.base });
const signedIn = await api.post('/api/auth/login', { data: { email: creds.gmEmail, password: creds.gmPassword } });
if (!signedIn.ok()) throw new Error(`sign-in: ${signedIn.status()}`);
const me = (await (await api.get('/api/auth/me')).json()).user;
const { campaign } = await (await api.get(C)).json();
const sheet = campaign.characters.find((c) => c.name === 'Sample Caster') ?? campaign.characters[0];
const session = await api.storageState();
const engine = { chromium, webkit }[args.browser];
const browser = await engine.launch(args.executable ? { executablePath: args.executable } : {});
const SCREEN = args.touch ? { viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: args.browser === 'chromium' } : { viewport: { width: 1440, height: 900 } };

async function openTable(counting) {
  const context = await browser.newContext({ ...SCREEN, baseURL: args.base, storageState: session });
  await context.addInitScript(instrument, { counting });
  // The caster's sheet is the one the DM had open last (SheetHost).
  if (sheet) await context.addInitScript(([key, value]) => { localStorage.setItem(key, value); localStorage.setItem('mistwarden.railHintSeen', '9'); }, [`mistwarden.sheet.${args.campaign}.${me.id}`, JSON.stringify({ characterId: sheet.id })]);
  const page = await context.newPage();
  const sent = { open: 0, list: [] };
  /** What an answer weighed, unpacked. */
  const weigh = async (r) => { try { r.bytes = Number((await (await r.response())?.body())?.length ?? 0); } catch { r.bytes = 0; } };
  page.on('request', (r) => { if (r.url().startsWith('ws') || r.url().includes('/socket.io/')) return; sent.open += 1; sent.list.push(r); });
  for (const over of ['requestfinished', 'requestfailed']) page.on(over, (r) => { if (r.url().includes('/socket.io/')) return; if (counting && over === 'requestfinished') void weigh(r); sent.open -= 1; });
  page.on('websocket', (ws) => ws.on('framesent', ({ payload }) => { const text = String(payload); if (text.startsWith('42')) sent.list.push({ frame: text.slice(2, 60) }); }));
  await page.goto(`/campaigns/${args.campaign}`);
  await page.waitForSelector('[data-rail-body] button');
  await page.waitForTimeout(2500);
  if (!counting && args.browser === 'chromium' && Number(args.slow) > 1) {
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(args.slow) });
  }
  return { page, sent, context };
}

/** Until nothing has changed for `quiet` ms and no request is open. */
async function settle(page, sent, quiet = 250) {
  const until = Date.now() + 8000;
  while (Date.now() < until) {
    const idle = await page.evaluate((ms) => { const p = window.__speed.press; return !p || (p.at !== null && p.chosen !== null && p.ready !== null && p.last !== Infinity && performance.now() - Math.max(p.chosen, p.last ?? 0, p.ready || 0) > ms); }, quiet);
    if (idle && sent.open <= 0) return;
    await page.waitForTimeout(50);
  }
}

const isOn = (page, selector) => page.locator(selector).first().evaluate((el) => ['aria-selected', 'aria-expanded', 'aria-pressed'].some((a) => el.getAttribute(a) === 'true'));

/** Opens a creature's card: presses across the map, a token's width apart, until one is hit. */
async function openCreature(page) {
  const card = page.locator('[role=tablist][aria-label$="stat block"]');
  const { width, height } = SCREEN.viewport;
  for (let y = height * 0.35; y < height * 0.65 && !(await card.count()); y += 12) {
    for (let x = width * 0.45; x < width * 0.7 && !(await card.count()); x += 12) {
      if (args.touch) await page.touchscreen.tap(x, y); else await page.mouse.click(x, y);
      await page.waitForTimeout(40);
    }
  }
  await page.waitForTimeout(600);
}

async function pressOne({ page, sent }, target, counting) {
  if (target.before && !(await isOn(page, target.before))) { await page.locator(target.before).first().click(); await page.waitForTimeout(700); }
  if (target.creature && !(await page.locator('[role=tablist][aria-label$="stat block"]').count())) await openCreature(page);
  let selector = target.press;
  if (target.menu) { await page.locator(target.press).click(); await page.waitForTimeout(300); selector = `[role=menuitem]:has-text("${target.menu}")`; }
  const el = page.locator(selector).first();
  if (!(await el.count())) return null;
  // Chosen already (the panel the table opened on): nothing to measure.
  if (!target.window && await isOn(page, selector)) return null;
  await el.scrollIntoViewIfNeeded();
  sent.list.length = 0;
  await page.evaluate(({ arm, count }) => { window.__speed.wipes = 0; if (count) window.__speed.zero(); window.__speed.arm(arm); }, { arm: { selector, root: target.root, opens: !!target.window, ready: target.ready }, count: counting });
  const box = await el.boundingBox();
  const at = [box.x + box.width / 2, box.y + box.height / 2];
  if (args.touch) await page.touchscreen.tap(...at); else await page.mouse.click(...at);
  await settle(page, sent);
  const read = await page.evaluate(() => window.__speed.read());
  const code = sent.list.filter((r) => !r.frame && r.resourceType() === 'script').length;
  read.sent = sent.list.filter((r) => r.frame || !['image', 'media', 'font'].includes(r.resourceType())).map((r) => r.frame ?? `${r.method()} ${new URL(r.url()).pathname}`);
  read.code = code;
  if (counting) { await page.waitForTimeout(50); read.kb = Math.round(sent.list.reduce((sum, r) => sum + (['image', 'media', 'font'].includes(r.resourceType?.()) ? 0 : r.bytes ?? 0), 0) / 1024); }
  if (counting) {
    const d = await page.evaluate(() => { const { mapType, pageType, ...rest } = window.__speed.drawn; void mapType; void pageType; return rest; });
    Object.assign(read, { drawn: d.all, page: d.page, map: d.map, zones: d.zones, names: d.names });
  }
  if (target.window) { await page.keyboard.press('Escape'); await page.waitForTimeout(400); }
  return read;
}

const wanted = args.only?.split(',');
const groups = GROUPS.map((g) => g.filter((t) => !wanted || wanted.some((w) => t.name.toLowerCase().startsWith(w.trim().toLowerCase())))).filter((g) => g.length);
const results = {};
async function round(counting) {
  const table = await openTable(counting);
  for (const group of groups) {
    for (const turn of ['first', 'again']) {
      for (const target of group) {
        const read = await pressOne(table, target, counting);
        if (!read) continue;
        const row = ((results[target.name] ??= { first: [], again: [] })[turn]);
        if (counting) row.counts = read; else row.push(read);
      }
    }
  }
  return table;
}

const started = Date.now();
const counted = await round(true);
// What is not shown and works all the same: three events of a fight, with Party on screen, each told apart by part.
const background = {};
if (!wanted) {
  const { page } = counted;
  if (!(await isOn(page, '#session-tab-party'))) await page.locator('#session-tab-party').click();
  await page.waitForTimeout(800);
  const { map } = await (await api.get(`${C}/maps/${campaign.currentMapId}`)).json();
  const token = map.tokens[0];
  const EVENTS = {
    nothing: async () => undefined,
    'a dice roll': () => api.post(`${C}/dice-rolls`, { data: { expression: '1d20+1', purpose: 'Speed: background' } }),
    'a message': () => api.post(`${C}/messages`, { data: { content: 'Speed: background' } }),
    'a moved token': () => api.put(`${C}/maps/${map.id}/tokens/${token.id}`, { data: { position: { x: token.position.x + (token.position.x > 3 ? -1 : 1), y: token.position.y } } }),
  };
  for (const [name, act] of Object.entries(EVENTS)) {
    await page.evaluate(() => window.__speed.zero());
    const r = await act();
    if (r && !r.ok()) console.error(`${name}: ${r.status()}`);
    await page.waitForTimeout(1500);
    background[name] = await page.evaluate(() => ({ zones: window.__speed.drawn.zones, canvas: window.__speed.wipes }));
  }
}
await counted.context.close();
for (let i = 0; i < Number(args.runs); i++) await (await round(false)).context.close();
await browser.close();
await api.dispose();

const median = (list) => { const s = list.filter((n) => n !== null && Number.isFinite(n)).sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
const ms = (n) => (n === null ? '?' : String(Math.round(n)));
const sum = {};
console.log(`${args.browser}${args.touch ? ', touch 1180x820' : ', 1440x900'}, processor ${args.slow} times slower, ${args.runs} runs, ${os.cpus()[0]?.model ?? '?'} x${os.cpus().length}\n`);
console.log('| Pressed | chosen 1st / again | done 1st / again | blocked 1st / again | drawn 1st / again | map | sent 1st / again |');
console.log('|---|---|---|---|---|---|---|');
for (const [name, { first, again }] of Object.entries(results)) {
  const cell = (key, show = ms) => `${show(median(first.map((r) => r[key])))} / ${show(median(again.map((r) => r[key])))}`;
  const c = again.counts ?? first.counts;
  const where = c && [c.page && 'page', c.map && 'map', c.wipes > 0 && `canvas ${c.wipes}`].filter(Boolean).join(', ');
  const sentCell = [first, again].map((t) => `${t.counts?.sent.length ?? '?'}${t.counts?.kb ? ` (${t.counts.kb} kB)` : ''}${t.counts?.code ? `, ${t.counts.code} code` : ''}`).join(' / ');
  console.log(`| ${name} | ${cell('chosen')} | ${cell('done')} | ${cell('blocked', (n) => (n ? ms(n) : '-'))} | ${first.counts?.drawn ?? '?'} / ${again.counts?.drawn ?? '?'} | ${where || '-'} | ${sentCell} |`);
  if (args.names && c) console.log(`    ${Object.entries(c.names).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([n, k]) => `${n} ${k}`).join(', ')}\n    zones ${JSON.stringify(c.zones)}\n    sent ${JSON.stringify(first.counts?.sent)} then ${JSON.stringify(again.counts?.sent)}`);
  sum[name] = { first: { chosen: median(first.map((r) => r.chosen)), done: median(first.map((r) => r.done)), blocked: median(first.map((r) => r.blocked)) }, again: { chosen: median(again.map((r) => r.chosen)), done: median(again.map((r) => r.done)), blocked: median(again.map((r) => r.blocked)) }, counts: { first: first.counts, again: again.counts } };
}
for (const [name, { zones, canvas }] of Object.entries(background)) console.log(`\nWith Party shown, ${name}: ${Object.entries(zones).map(([z, n]) => `${z} ${n}`).join(', ') || 'nothing rendered'}; canvas wiped ${canvas} times`);
console.log(`\n${Math.round((Date.now() - started) / 1000)} s`);
if (args.out) fs.writeFileSync(args.out, JSON.stringify({ sum, background }, null, 1));
