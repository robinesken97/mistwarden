// Added for Mistwarden on 2027-01-02.
/**
 * What measure-tabs.mjs does not press: opening the pages, a turn in a fight, rows of long lists, the log, the large map in
 * motion, a player's page while the DM moves tokens, and a page that has heard two hours of events. Run it as that one,
 * on the same seed (backend/src/__tests__/helpers/measure-tabs-seed.ts) and against a production build:
 *
 *   node scripts/measure-table.mjs --base http://localhost:4173 --creds creds.json --campaign <id> \
 *     [--only load,fight,rows,search,marks,log,map,player,hours] [--only leak --runs 1 --minutes 10 [--pages DM,player] [--headed]] [--runs 3] [--slow 4] [--out file.json] [--executable <path>] [--browser webkit]
 *
 * The middle of the runs, in milliseconds. `work` is what the page's main thread did, which a machine without a graphics
 * card measures as well as any; `frames` are as they came, drawn by the processor here. The fight ends as it began, and the
 * weather is taken off again; the log and the caster's target keep what was done to them. WebKit tells no work, memory or listeners.
 */

import { chromium, webkit, request as apiRequest } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import { parseArgs } from 'node:util';
import { leak } from './measure-leak.mjs';

const { values: args } = parseArgs({ options: {
  base: { type: 'string' }, creds: { type: 'string' }, campaign: { type: 'string' }, only: { type: 'string', default: 'load,fight,rows,search,marks,log,map,player,hours' },
  runs: { type: 'string', default: '3' }, slow: { type: 'string', default: '4' }, out: { type: 'string' }, executable: { type: 'string' }, browser: { type: 'string', default: 'chromium' },
  minutes: { type: 'string', default: '10' }, pages: { type: 'string' }, headed: { type: 'boolean', default: false },
} });
if (!args.base || !args.creds || !args.campaign) {
  console.error('Usage: node scripts/measure-table.mjs --base <url> --creds <file.json> --campaign <id> [--only load,fight,rows,search,marks,log,map,player,hours] [--runs 3] [--slow 4] [--out file.json] [--executable <path>] [--browser chromium|webkit]');
  process.exit(2);
}
const creds = JSON.parse(fs.readFileSync(args.creds, 'utf8'));
const C = `/api/campaigns/${args.campaign}`;
const chrome = args.browser === 'chromium';
const only = new Set(args.only.split(','));

async function signIn(email, password) {
  const api = await apiRequest.newContext({ baseURL: args.base });
  const answer = await api.post('/api/auth/login', { data: { email, password } });
  if (!answer.ok()) throw new Error(`sign-in: ${answer.status()}`);
  return { api, state: await api.storageState(), me: (await (await api.get('/api/auth/me')).json()).user };
}
const dm = await signIn(creds.gmEmail, creds.gmPassword);
const { campaign } = await (await dm.api.get(C)).json();
const caster = campaign.characters.find((c) => c.name === 'Sample Caster');
const mapPath = `${C}/maps/${campaign.currentMapId}`;
const launch = (more = []) => { const how = { ...(more.length && args.browser === 'chromium' && { args: more }), ...(args.executable && { executablePath: args.executable }), headless: !args.headed }; return { chromium, webkit }[args.browser].launch(how); };
const browser = await launch();

const median = (list) => { const s = list.filter(Number.isFinite).sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
const results = {};
const note = (part, what, values) => { const row = ((results[part] ??= {})[what] ??= {}); for (const [k, v] of Object.entries(values)) (row[k] ??= []).push(v); };

/** In the page before its scripts: long tasks, and the timers that are set. */
function instrument() {
  const S = (window.__table = { tasks: [], timers: new Set(), intervals: new Set() });
  try { new PerformanceObserver((list) => { for (const e of list.getEntries()) S.tasks.push([e.startTime, e.duration]); }).observe({ type: 'longtask', buffered: true }); } catch { /* WebKit has none */ }
  const { setTimeout: set, clearTimeout: clear, setInterval: every, clearInterval: stop } = window;
  window.setTimeout = (run, wait, ...rest) => { const id = set((...a) => { S.timers.delete(id); if (typeof run === 'function') run(...a); }, wait, ...rest); S.timers.add(id); return id; };
  window.clearTimeout = (id) => { S.timers.delete(id); clear(id); };
  window.setInterval = (...a) => { const id = every(...a); S.intervals.add(id); return id; };
  window.clearInterval = (id) => { S.intervals.delete(id); stop(id); };
  S.blocked = (from) => Math.max(0, ...S.tasks.filter(([at, long]) => at + long > from).map(([, long]) => long));
  /** Runs `then` once the frame being made is on the screen. */
  S.painted = (then) => requestAnimationFrame(() => { const c = new MessageChannel(); c.port1.onmessage = () => then(performance.now()); c.port2.postMessage(0); });
  /** From the next press until `done` (a selector's count or text that changed, as a function's source) shows. */
  S.until = (source, arg) => {
    const done = new Function('arg', `return (${source})(arg)`);
    S.at = S.shown = null;
    window.addEventListener('click', (e) => {
      S.at = e.timeStamp;
      const look = () => { if (done(arg)) S.painted((now) => { S.shown = now; }); else requestAnimationFrame(look); };
      requestAnimationFrame(look);
    }, { capture: true, once: true });
  };
  S.frames = () => { const at = []; let on = true; const tick = (t) => { at.push(t); if (on) requestAnimationFrame(tick); }; requestAnimationFrame(tick); return () => { on = false; return at; }; };
}

async function open(who, path, { ready, slow = Number(args.slow), sheet = true, hooks, browser: where = browser } = {}) {
  const context = await where.newContext({ viewport: { width: 1440, height: 900 }, baseURL: args.base, storageState: who.state });
  await context.addInitScript(instrument);
  await context.addInitScript(([key, value]) => { localStorage.setItem('mistwarden.railHintSeen', '9'); if (value) localStorage.setItem(key, value); }, [`mistwarden.sheet.${args.campaign}.${who.me.id}`, sheet && caster ? JSON.stringify({ characterId: caster.id }) : null]);
  const page = await context.newPage();
  await hooks?.(page);
  const cdp = chrome ? await context.newCDPSession(page) : null;
  if (cdp) { await cdp.send('Performance.enable'); await cdp.send('Network.enable'); }
  const throttle = (rate) => cdp?.send('Emulation.setCPUThrottlingRate', { rate });
  if (ready) {
    await page.goto(path);
    await page.waitForSelector(ready);
    await page.waitForTimeout(2500);
    await throttle(slow);
  }
  const metrics = async () => (cdp ? Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value])) : {});
  return { context, page, cdp, metrics, throttle };
}
const TABLE = { path: `/campaigns/${args.campaign}`, ready: '[data-rail-body] button' };
const openTable = (who = dm, more = {}) => open(who, TABLE.path, { ready: TABLE.ready, ...more });
/** What the main thread did while `run` ran: [what run gives, ms]. */
async function worked({ metrics }, run) {
  const before = (await metrics()).TaskDuration;
  const given = await run();
  return [given, ((await metrics()).TaskDuration - before) * 1000];
}
/** Presses `target` and waits until `done` holds in the page: ms to its picture, and the longest stretch blocked. */
async function press(page, target, done, arg) {
  await target.scrollIntoViewIfNeeded();
  await page.evaluate(([source, given]) => window.__table.until(source, given), [done.toString(), arg]);
  await target.click({ position: undefined });
  await page.waitForFunction(() => window.__table.shown !== null, null, { timeout: 15_000 });
  await page.waitForTimeout(300);
  return page.evaluate(() => ({ done: window.__table.shown - window.__table.at, blocked: window.__table.blocked(window.__table.at) }));
}

// ── Opening the pages, with nothing kept and then again ──
/** What must be on the page before it can be used. */
const PAGES = {
  Dashboard: ['/dashboard', 'a[href*="/campaigns/"], button:has-text("Measured campaign"), h3:has-text("Measured campaign")'],
  Table: [TABLE.path, `${TABLE.ready}`],
  'Character sheet': [`/characters/${caster?.id}/play`, '[data-sheet]'],
  'Asset library': ['/assets', 'main img, [data-asset-id], main ul li'],
  'Print page': [`/characters/${caster?.id}/print`, '.print-root'],
};
async function load() {
  for (const [name, [path, ready]] of Object.entries(PAGES)) {
    const table = await open(dm, path);
    for (const turn of ['first', 'again']) {
      const sent = { n: 0, kb: 0, code: 0, data: 0 };
      const of = new Map();
      const asked = (e) => { of.set(e.requestId, e.type); };
      const ended = (e) => { const type = of.get(e.requestId); if (!type) return; sent.n += 1; sent.kb += e.encodedDataLength / 1024; if (type === 'Script' || type === 'Stylesheet') sent.code += e.encodedDataLength / 1024; if (type === 'XHR' || type === 'Fetch') sent.data += e.encodedDataLength / 1024; };
      table.cdp?.on('Network.requestWillBeSent', asked); table.cdp?.on('Network.loadingFinished', ended);
      await table.throttle(Number(args.slow));
      await page_goto(table.page, path);
      await table.page.waitForSelector(ready, { timeout: 30_000 });
      const use = await table.page.evaluate(() => new Promise((done) => window.__table.painted(done)));
      // Quiet: no long task for half a second.
      await table.page.waitForFunction(() => { const last = window.__table.tasks.at(-1); return performance.now() - (last ? last[0] + last[1] : 0) > 500; }, null, { timeout: 30_000 });
      const quiet = await table.page.evaluate(() => { const last = window.__table.tasks.at(-1); return last ? last[0] + last[1] : 0; });
      await table.page.waitForTimeout(300);
      const blocked = await table.page.evaluate(() => window.__table.blocked(0));
      table.cdp?.off('Network.requestWillBeSent', asked); table.cdp?.off('Network.loadingFinished', ended);
      note('load', `${name}, ${turn}`, { shown: use, quiet: Math.max(use, quiet), blocked, requests: sent.n, kB: sent.kb, 'code kB': sent.code, 'data kB': sent.data });
    }
    await table.context.close();
  }
}
const page_goto = (page, path) => page.goto(path, { waitUntil: 'commit' });

// ── Rows of long lists ──
async function rows() {
  const table = await openTable();
  const { page } = table;
  const lists = {
    Items: ['#session-tab-library', '#library-tab-items', '[data-table-part="library"] [data-row-item] button[aria-expanded]:not([aria-haspopup])'],
    Creatures: ['#session-tab-library', '#library-tab-creatures', '[data-table-part="library"] [data-row-item] button[aria-expanded], [data-table-part="library"] .row button[aria-expanded]:not([aria-haspopup])'],
    Spells: ['#session-tab-library', '#library-tab-spells', '[data-table-part="library"] [data-row-item] button[aria-expanded], [data-table-part="library"] .row button[aria-expanded]:not([aria-haspopup])'],
    "Sheet's inventory": ['#session-tab-sheet', '#wide-panel [role=tab][id$="-tab-inventory"]', '[data-sheet-tab="inventory"] [data-row-item] button[aria-expanded]:not([aria-haspopup])'],
    "Sheet's spells": ['#session-tab-sheet', '#wide-panel [role=tab][id$="-tab-spells"]', '[data-sheet-tab="spells"] [data-row-item] button[aria-expanded]:not([aria-haspopup])'],
  };
  for (const [name, [panel, tab, row]] of Object.entries(lists)) {
    // A second press would fold the panel.
    if ((await page.locator(panel).getAttribute('aria-selected')) !== 'true') { await page.locator(panel).click(); await page.waitForTimeout(700); }
    await page.locator(tab).first().click(); await page.waitForTimeout(1800);
    const all = page.locator(row);
    const at = Math.min(5, (await all.count()) - 1);
    if (at < 0) { console.error(`${name}: no rows`); continue; }
    const target = await all.nth(at).elementHandle();
    for (const way of ['open', 'fold']) {
      await page.evaluate((el) => { window.__row = el; }, target);
      note('rows', `${name}, ${way}`, await press(page, target, `(want) => window.__row.getAttribute('aria-expanded') === want`, way === 'open' ? 'true' : 'false'));
    }
  }
  await table.context.close();
}

/** Frames of something that goes on for a while: ms between them (middle, 95th of 100, over 34 ms in percent) and the work in each. */
async function inMotion(table, run) {
  await table.page.evaluate(() => { window.__stop = window.__table.frames(); });
  const [, work] = await worked(table, run);
  const at = await table.page.evaluate(() => window.__stop());
  const gaps = at.slice(1).map((t, i) => t - at[i]).sort((a, b) => a - b);
  return { frame: gaps[Math.floor(gaps.length / 2)], 'frame 95th': gaps[Math.floor(gaps.length * 0.95)], 'over 34 ms, %': (gaps.filter((g) => g > 34).length / gaps.length) * 100, 'work a frame': work / gaps.length, frames: gaps.length };
}

async function log() {
  const table = await openTable();
  const { page } = table;
  await page.locator('#session-tab-log').click(); await page.waitForTimeout(1200);
  const box = await page.locator('#session-tabpanel-log').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  note('log', 'Scrolling the log up', await inMotion(table, async () => { for (let i = 0; i < 40; i++) { await page.mouse.wheel(0, -400); await page.waitForTimeout(30); } }));
  note('log', 'and down again', await inMotion(table, async () => { for (let i = 0; i < 40; i++) { await page.mouse.wheel(0, 400); await page.waitForTimeout(30); } }));
  await table.context.close();
}

// ── The large map in motion ──
async function map() {
  const { map: before } = await (await dm.api.get(mapPath)).json();
  const weather = (kind) => dm.api.put(mapPath, { data: { weather: { kind, wind: 0.6, density: 0.8 } } });
  for (const kind of ['none', 'rain']) {
    const set = await weather(kind);
    if (!set.ok()) console.error(`weather: ${set.status()} ${await set.text()}`);
    const table = await openTable();
    const { page } = table;
    const word = kind === 'none' ? 'no weather' : 'rain and flickering lights';
    const [x, y] = [900, 500];
    await page.mouse.move(x, y);
    note('map', `Standing still, ${word}`, await inMotion(table, () => page.waitForTimeout(2000)));
    note('map', `Dragging, ${word}`, await inMotion(table, async () => {
      await page.mouse.move(x, y); await page.mouse.down({ button: 'middle' });
      for (let i = 0; i < 60; i++) { await page.mouse.move(x + 200 * Math.sin(i / 8), y + 120 * Math.cos(i / 8)); await page.waitForTimeout(16); }
      await page.mouse.up({ button: 'middle' });
    }));
    note('map', `Zooming, ${word}`, await inMotion(table, async () => { for (let i = 0; i < 40; i++) { await page.mouse.wheel(0, i % 20 < 10 ? -100 : 100); await page.waitForTimeout(40); } }));
    await table.context.close();
  }
  await dm.api.put(mapPath, { data: { weather: before.weather ?? { kind: 'none', wind: 0.5, density: 0.5 } } });
}

// ── A player's page while the DM moves ten tokens ──
async function player() {
  if (!creds.playerEmail) { console.error('player: the creds have no player; seed again'); return; }
  const who = await signIn(creds.playerEmail, creds.playerPassword ?? creds.gmPassword);
  const table = await openTable(who);
  const { map: now } = await (await dm.api.get(mapPath)).json();
  const ten = now.tokens.filter((t) => t.visible !== false).slice(0, 10);
  const from = await table.page.evaluate(() => performance.now());
  const [, work] = await worked(table, async () => {
    for (const t of ten) await dm.api.put(`${mapPath}/tokens/${t.id}`, { data: { position: { x: t.position.x + (t.position.x > 3 ? -1 : 1), y: t.position.y } } });
    await table.page.waitForTimeout(1500);
  });
  note('player', 'Ten tokens moved', { work, 'work a token': work / ten.length, blocked: await table.page.evaluate((t) => window.__table.blocked(t), from) });
  await table.context.close();
  await who.api.dispose();
}

// ── Two hours of events ──
/** A roll and a message are heard from the server; the page is then told of such ones, and of a token's moves, as often as two hours bring them. */
const HOURS = { 'dice.rolled': 600, 'chat.message': 300, 'token.moved': 1500 };
async function hours() {
  let toPage = null;
  const heard = new Map();
  const table = await openTable(dm, { slow: 1, hooks: (page) => page.routeWebSocket(/socket\.io/, (ws) => {
    const server = ws.connectToServer();
    toPage = (text) => ws.send(text);
    ws.onMessage((m) => server.send(m));
    server.onMessage((m) => { const event = /^42\["([^"]+)"/.exec(String(m))?.[1]; if (event) heard.set(event, String(m)); ws.send(m); });
  }) });
  const { page, cdp, metrics } = table;
  const count = async () => {
    await page.waitForTimeout(6000);
    for (let i = 0; i < 2; i++) await cdp?.send('HeapProfiler.collectGarbage');
    const m = await metrics();
    const timers = await page.evaluate(() => ({ timers: window.__table.timers.size, intervals: window.__table.intervals.size }));
    return { 'memory MB': m.JSHeapUsedSize / 1048576, listeners: m.JSEventListeners, 'page nodes': m.Nodes, ...timers };
  };
  const { map: now } = await (await dm.api.get(mapPath)).json();
  const token = now.tokens[0];
  const act = async () => {
    await dm.api.post(`${C}/dice-rolls`, { data: { expression: '1d20+1', purpose: 'Speed: hours' } });
    await dm.api.post(`${C}/messages`, { data: { content: 'Speed: hours' } });
  };
  await act();
  note('hours', 'At the start', await count());
  const known = Object.entries(HOURS).filter(([event]) => event === 'token.moved' || heard.has(event));
  if (known.length < 3) console.error(`hours: heard only ${[...heard.keys()].join(', ')}`);
  const all = known.flatMap(([event, n]) => Array.from({ length: n }, (_, i) => [i / n, event, i])).sort((a, b) => a[0] - b[0]);
  const moved = [5, 6].map((x) => `42${JSON.stringify(['token.moved', { tokenId: token.id, mapId: now.id, x, y: 5, movedBy: dm.me.id }])}`);
  const from = Date.now();
  for (const [n, [, event, i]] of all.entries()) {
    // Another roll or message each time, and a token that goes to and fro.
    if (event === 'token.moved') { toPage(moved[i % 2]); if (n % 20 === 19) await page.waitForTimeout(40); continue; }
    const own = heard.get(event)
      .replace(/"(id|rollId|messageId)":"[0-9a-f-]{36}"/g, (_, key) => `"${key}":"${String(n).padStart(8, '0')}-0000-4000-8000-000000000000"`);
    toPage(own);
    if (n % 20 === 19) await page.waitForTimeout(40);
  }
  note('hours', 'After two hours of events', { ...(await count()), 'ms an event': (Date.now() - from - 6000) / all.length });
  note('hours', 'Tab Party then', await press(page, page.locator('#session-tab-party'), `() => document.querySelector('#session-tab-party').getAttribute('aria-selected') === 'true'`).then((r) => ({ shown: r.done, blocked: r.blocked })));
  await table.context.close();
}

// ── A turn in a fight: from the press of an attack until the damage is off the token ──
/** Where the scene stands on a page of 1440 by 900 as it opens: the left of its first square, the foot of its first row, a square. */
const SCENE = { left: 526, foot: 805, square: 21.67 };
async function fight() {
  const tell = async (answer, what) => { if (!(await answer).ok()) throw new Error(`fight: ${what} ${(await answer).status()} ${await (await answer).text()}`); return (await answer).json().catch(() => null); };
  const { map: before } = await (await dm.api.get(mapPath)).json();
  const old = before.tokens.find((t) => t.name === 'Speed caster');
  const own = old ?? (await tell(dm.api.post(`${mapPath}/tokens`, { data: { name: 'Speed caster', imageUrl: '', position: { x: 20, y: 14 }, size: { width: 1, height: 1 }, type: 'player', characterId: caster.id, visible: true, controlledBy: null, displayMode: 'pog', disposition: 'friendly' } }), 'token')).token;
  const far = (t) => Math.hypot(t.position.x - 20, t.position.y - 14);
  const foe = before.tokens.filter((t) => t.type === 'npc' && t.visible).sort((x, y) => far(x) - far(y))[0];
  // Hit by nearly every roll.
  await tell(dm.api.put(`${mapPath}/tokens/${foe.id}`, { data: { statBlock: { ...foe.statBlock, ac: 1 }, hp: { current: 20, max: 20, temp: 0 } } }), 'target');
  const order = `${C}/initiative`;
  await dm.api.post(`${order}/end`);
  for (const [t, value] of [[own, 30], [foe, 1]]) {
    await tell(dm.api.post(`${order}/combatants`, { data: { tokenId: t.id, mapId: campaign.currentMapId } }), 'order');
    await tell(dm.api.put(`${order}/combatants/${t.id}`, { data: { mapId: campaign.currentMapId, value } }), 'initiative');
  }
  await tell(dm.api.post(`${order}/start`), 'start');
  const table = await openTable();
  const { page } = table;
  try {
    await page.locator('#session-tab-sheet').click(); await page.waitForTimeout(1500);
    // A result left open by an earlier run.
    for (const done = page.locator('section[aria-label="Attack, result"] button:has-text("Done"), section[aria-label="Attack, result"] button:has-text("Apply")').first(); await done.count();) { await done.click(); await page.waitForTimeout(800); }
    const attack = page.locator('[data-attack-entry="Fire Bolt"] button').first();
    note('fight', 'Attack pressed, target asked for', await press(page, attack, `() => [...document.querySelectorAll('#wide-panel button')].some((b) => b.textContent === 'Without target')`));
    await page.evaluate(() => window.__table.until(`() => !!document.querySelector('section[aria-label="Attack, result"]')`));
    await page.mouse.click(SCENE.left + (foe.position.x + 0.5) * SCENE.square, SCENE.foot - (foe.position.y + 0.5) * SCENE.square);
    await page.waitForFunction(() => window.__table.shown !== null, null, { timeout: 15_000 });
    await page.waitForTimeout(600);
    note('fight', 'Target pressed, result shown', await page.evaluate(() => ({ done: window.__table.shown - window.__table.at, blocked: window.__table.blocked(window.__table.at) })));
    const apply = page.locator('section[aria-label="Attack, result"] button:has-text("Apply")');
    if (await apply.count()) note('fight', 'Apply pressed, damage taken', await press(page, apply, `() => !document.querySelector('section[aria-label="Attack, result"]')`));
  } finally {
    await table.context.close();
    await dm.api.post(`${order}/end`);
    await dm.api.put(`${mapPath}/tokens/${foe.id}`, { data: { statBlock: foe.statBlock, hp: foe.hp } });
    await dm.api.delete(`${mapPath}/tokens/${own.id}`);
  }
}

// ── Six rounds of: search, open the hit, switch it, clear the search ──
/** A name as it is typed, and what the switch is in its menu. Scenes have nothing to hide: there it is the pin. */
const SWITCH = {
  Items: { panel: '#session-tab-library', tab: '#library-tab-items', list: '/items', command: 'Hide', on: 'Hidden', opens: true },
  Scenes: { panel: '#session-tab-scenes', list: '/maps', command: 'Pin', on: null, opens: false },
};
async function search() {
  for (const [name, { panel, tab, list, command, on, opens }] of Object.entries(SWITCH)) {
    for (const [how, wait, second] of [['', 0, false], [', a second page open', 0, true], [', answers after 130 ms', 130, false]]) {
      const read = await (await dm.api.get(`${C}${list}`)).json();
      const all = (read.items ?? read.maps).filter((x) => !x.hidden && !x.pinnedAt && !x.baseItemId && !x.campaignId === (name === 'Items'));
      const six = Array.from({ length: 6 }, (_, n) => all[Math.floor(((n + 0.5) / 6) * all.length)]);
      const other = second ? await openTable(dm, { slow: 1 }) : null;
      if (other) { await other.page.locator(panel).click(); await other.page.waitForTimeout(500); if (tab) await other.page.locator(tab).click(); }
      const table = await openTable();
      const { page } = table;
      const sent = { n: 0, kb: 0, lists: 0 };
      await page.locator(panel).click(); await page.waitForTimeout(700);
      if (tab) await page.locator(tab).click();
      await page.waitForTimeout(1500);
      if (wait) await page.route('**/api/**', async (route) => { const at = Date.now(); const answer = await route.fetch(); await new Promise((done) => setTimeout(done, wait - (Date.now() - at))); await route.fulfill({ response: answer }); });
      page.on('requestfinished', async (q) => {
        const { pathname } = new URL(q.url());
        if (!pathname.startsWith('/api/') || q.resourceType() === 'image') return;
        sent.n += 1; if (q.method() === 'GET' && pathname === `${C}${list}`) sent.lists += 1;
        try { sent.kb += (await (await q.response()).body()).length / 1024; } catch { /* gone */ }
      });
      const box = page.locator(`[data-table-part="library"] input[type="search"], [data-table-part="library"] [role="searchbox"], [data-table-part="library"] input[aria-label^="Search"]`).first();
      const row = (title) => page.locator('[data-table-part="library"] .row', { hasText: title }).first();
      const keys = []; const kept = { text: 0, open: 0 };
      await page.evaluate(() => { window.__keys = []; window.addEventListener('keydown', (e) => { window.__table.painted((now) => window.__keys.push(now - e.timeStamp)); }, true); });
      for (const hit of six) {
        await box.click();
        await page.evaluate(() => { window.__keys.length = 0; });
        for (const key of hit.name) { await page.keyboard.press(key === ' ' ? 'Space' : key); await page.waitForTimeout(60); }
        await page.waitForTimeout(500);
        keys.push(...await page.evaluate(() => window.__keys));
        if (opens) { await row(hit.name).locator('button[aria-expanded]').first().click(); await page.waitForTimeout(500); }
        await row(hit.name).locator(`button[aria-label^="More for"]`).first().click();
        const entry = page.locator(`[role=menuitem]:has-text("${command}")`).first();
        await entry.waitFor();
        await page.evaluate(([word, title]) => {
          window.__table.until(word
            ? `() => [...document.querySelectorAll('[data-table-part="library"] [data-row-item], [data-table-part="library"] [data-open]')].some((r) => r.textContent.includes(${JSON.stringify(title)}) && r.textContent.includes(${JSON.stringify(word)}))`
            : `() => !document.querySelector('[role=menu]')`);
        }, [on, hit.name]);
        const before = sent.n;
        await entry.click();
        await page.waitForFunction(() => window.__table.shown !== null, null, { timeout: 30_000 });
        const shown = await page.evaluate(() => ({ 'switch shown': window.__table.shown - window.__table.at, 'blocked by it': window.__table.blocked(window.__table.at) }));
        // Everything it asked for has come.
        for (let quiet = 0, n = before; quiet < 6;) { await page.waitForTimeout(100); if (sent.n === n) quiet += 1; else { n = sent.n; quiet = 0; } }
        if ((await box.inputValue()) === hit.name) kept.text += 1;
        if (!opens || (await row(hit.name).locator('button[aria-expanded="true"]').count())) kept.open += 1;
        note('search', `${name}${how}`, shown);
        await box.click(); await page.keyboard.press('ControlOrMeta+a');
        await page.evaluate(() => { window.__keys.length = 0; });
        await page.keyboard.press('Backspace'); await page.waitForTimeout(600);
        note('search', `${name}${how}`, { cleared: (await page.evaluate(() => window.__keys))[0] });
      }
      keys.sort((a, b) => a - b);
      note('search', `${name}${how}`, { 'a key': median(keys), 'slowest key': keys.at(-1), requests: sent.n, 'whole lists': sent.lists, kB: sent.kb, 'text kept of 6': kept.text, 'row kept of 6': kept.open });
      await table.context.close(); await other?.context.close();
      // As it was.
      const after = await (await dm.api.get(`${C}${list}`)).json();
      for (const x of after.items ?? after.maps) {
        if (name === 'Items') { if (six.some((h) => h.id === x.baseItemId)) await dm.api.delete(`${C}/items/${x.id}`); }
        else if (six.some((h) => h.id === x.id)) await dm.api.put(`${C}/maps/${x.id}`, { data: { pinned: false } });
      }
    }
  }
}

// ── Administration, Library: DM only for six books and six entries found by a search, one after the other, and back ──
async function marks() {
  if (!creds.adminEmail) { console.error('marks: the creds have no administrator; seed again'); return; }
  const admin = await signIn(creds.adminEmail, creds.adminPassword ?? creds.gmPassword);
  const table = await open(admin, '/admin', { ready: '[role=tab]:has-text("Library")', sheet: false });
  const { page } = table;
  const sent = { n: 0, kb: 0 };
  page.on('requestfinished', async (q) => { if (!new URL(q.url()).pathname.startsWith('/api/')) return; sent.n += 1; try { sent.kb += (await (await q.response()).body()).length / 1024; } catch { /* gone */ } });
  await page.locator('[role=tab]:has-text("Library")').first().click();
  const field = page.getByRole('searchbox', { name: 'Search entries' });
  await field.fill('Sample'); await page.waitForTimeout(2500);
  const labels = await page.evaluate(() => [...document.querySelectorAll('[role=switch]')].map((e) => e.getAttribute('aria-label')).filter((l) => l?.endsWith(': DM only')));
  const flip = async (label, what) => {
    const mark = page.getByRole('switch', { name: label, exact: true }).first();
    const was = await mark.getAttribute('aria-checked');
    Object.assign(sent, { n: 0, kb: 0 });
    await page.evaluate((el) => { window.__mark = el; }, await mark.elementHandle());
    const read = await press(page, mark, '(was) => window.__mark.getAttribute("aria-checked") !== was', was);
    await page.waitForTimeout(1200);
    if (what) note('marks', what, { 'switch shown': read.done, 'blocked by it': read.blocked, requests: sent.n, kB: sent.kb });
  };
  for (const [what, six] of [['A book', labels.slice(0, 6)], ['An entry', labels.slice(-6)]]) {
    for (const label of six) await flip(label, what);
    for (const label of six) await flip(label, null);
  }
  await table.context.close();
  await admin.api.dispose();
}

/** Whether a page grows while it stays open (measure-leak.mjs): only when asked for, as it takes 2 x --minutes. */
async function leaks() {
  const player = await signIn(creds.playerEmail, creds.playerPassword ?? creds.gmPassword);
  const kept = await leak({ launch, open, dm, player, api: dm.api, campaignPath: C, mapPath, campaign, caster, minutes: Number(args.minutes), pages: args.pages?.split(','), headed: args.headed, note, instrument });
  if (!kept) process.exitCode = 1;
  await player.api.dispose();
}

const PARTS = { load, fight, rows, search, marks, log, map, player, hours, leak: leaks };
const started = Date.now();
for (let run = 0; run < Number(args.runs); run++) for (const [name, part] of Object.entries(PARTS)) if (only.has(name)) await part();
await browser.close();
await dm.api.dispose();

const show = (n) => (n === null ? '?' : Math.abs(n) < 10 && !Number.isInteger(n) ? n.toFixed(1) : String(Math.round(n)));
console.log(`${args.browser}, 1440x900, processor ${args.slow} times slower, middle of ${args.runs} runs, ${os.cpus()[0]?.model ?? '?'} x${os.cpus().length}`);
const sum = {};
for (const [part, list] of Object.entries(results)) {
  const columns = [...new Set(Object.values(list).flatMap((row) => Object.keys(row)))];
  console.log(`\n| ${part} | ${columns.join(' | ')} |\n|${'---|'.repeat(columns.length + 1)}`);
  for (const [what, row] of Object.entries(list)) {
    (sum[part] ??= {})[what] = Object.fromEntries(Object.entries(row).map(([k, v]) => [k, median(v)]));
    console.log(`| ${what} | ${columns.map((c) => (row[c] ? show(median(row[c])) : '')).join(' | ')} |`);
  }
}
console.log(`\n${Math.round((Date.now() - started) / 1000)} s`);
if (args.out) fs.writeFileSync(args.out, JSON.stringify(sum, null, 1));
