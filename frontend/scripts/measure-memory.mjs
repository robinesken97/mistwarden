// Added for Mistwarden on 2027-01-02.
/**
 * Does a page of ours take more and more memory in WebKit, the browser of every iPad, while it lies open? Each case has a
 * browser of its own. Every 15 seconds macOS tells the memory (`footprint`, what is swapped out included) of its processes: the
 * page (`web`), the one that draws (`gpu`), the network and the browser itself. The line through the last two thirds is given in MB an hour,
 * and what it is made of. Exit code 1 where the page
 *   RISES     lying still: by more than --limit MB an hour over the blank page; in use, where memory comes and goes: what is left
 *             once collected is over the first reading by 150 MB (it warms up) and --limit an hour. A small leak wants more --minutes.
 *   PILES UP  held at its highest more than 2.5 times what is left once collected: canvases dropped and made anew, say.
 *             This browser also falls behind with its garbage now and then, where Safari on the same build did not: run it again,
 *             and compare builds with `__XPC_JSC_useGC=0` set before the command. Nothing is collected then, and what the page
 *             grows by is the garbage it makes, much the same every time.
 *
 * macOS only. On the seed of measure-table.mjs and against a production build: the development one holds memory of its own.
 *
 *   node scripts/measure-memory.mjs --base http://127.0.0.1:4173 --creds creds.json --campaign <id> --sheet <id> \
 *     [--cases blank,table,sheet] [--minutes 8] [--rest 2] [--at 3] [--limit 250] [--css '<rules>'] [--headed] [--executable <path>] [--out file.json]
 *
 * Cases: blank, table (the DM's: rain, no fire light, which only a player's page draws), calm (no rain), still (asked for less
 * motion), hidden (another tab in front, needs --headed), player (with a token on the scene, so with its lights and flames),
 * sheet, library. What goes on is added to the name, more than one if wanted (`player+walk+used`):
 *   used     opens tabs, moves the view and rolls dice without a stop; tabs, zoom, rolls: that part alone
 *   walk     walks the player's token up and down, and its sight with it
 *   scenes   the scene changes every 5 seconds
 *   fight    a fight is on, whose turn ring breathes; areas: six burning spell areas (both for every table open beside it)
 *   reload   the page is loaded again every 20 seconds
 *   offline  the server is lost
 *   shots    a screenshot every 10 seconds; listen: the console and the answers are listened to; quiet: nothing is written to it.
 *            These tell what a test driver holds, not the page.
 * One case at a time (--at 1) where the numbers decide something: pages side by side share the scene. `--rest 2` reads on for two
 * minutes after the use, and `once collected` is what is left when the browser has thrown away what nobody holds.
 */
import { webkit, request as apiRequest } from '@playwright/test';
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import { parseArgs, promisify } from 'node:util';

const run = promisify(execFile);
const { values: args } = parseArgs({ options: {
  base: { type: 'string' }, creds: { type: 'string' }, campaign: { type: 'string' }, sheet: { type: 'string' }, cases: { type: 'string', default: 'blank,table,sheet' },
  minutes: { type: 'string', default: '8' }, at: { type: 'string', default: '3' }, limit: { type: 'string', default: '250' }, rest: { type: 'string', default: '0' }, every: { type: 'string', default: '15' },
  css: { type: 'string' }, headed: { type: 'boolean', default: false }, executable: { type: 'string' }, out: { type: 'string' },
} });
if (!args.base || !args.creds || !args.campaign || process.platform !== 'darwin') {
  console.error('Usage, on macOS: node scripts/measure-memory.mjs --base <url> --creds <file.json> --campaign <id> [--sheet <id>] [--cases blank,table,...] [--minutes 8]');
  process.exit(2);
}
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const creds = JSON.parse(fs.readFileSync(args.creds, 'utf8'));
const signIn = async (email, password) => {
  const api = await apiRequest.newContext({ baseURL: args.base });
  const answer = await api.post('/api/auth/login', { data: { email, password } });
  if (!answer.ok()) throw new Error(`sign-in: ${answer.status()}`);
  return { api, state: await api.storageState() };
};
const dm = await signIn(creds.gmEmail, creds.gmPassword);
const player = await signIn(creds.playerEmail, creds.playerPassword);
const table = { who: dm, path: `/campaigns/${args.campaign}`, ready: '[data-rail-body] button', rain: true };
const CASES = {
  blank: {}, table, still: { ...table, context: { reducedMotion: 'reduce' } }, hidden: { ...table, behind: true }, player: { ...table, who: player, stands: true },
  sheet: { who: player, path: `/characters/${args.sheet}/play`, ready: '[data-sheet]' }, library: { who: dm, path: '/assets', ready: 'main img' }, calm: { ...table, rain: false },
};

/** What launchd runs for this browser: its page, drawing and network processes. Found by it, as other browsers may be open. */
function processes(browserPid) {
  const services = execFileSync('launchctl', ['print', `pid/${browserPid}`], { encoding: 'utf8' });
  const found = { browser: [browserPid], web: [], gpu: [], net: [] };
  for (const [, pid, kind] of services.matchAll(/^\s+(\d+)\s+\S+\s+com\.apple\.WebKit\.(WebContent|GPU|Networking)\b/gm)) if (pid !== '0') found[{ WebContent: 'web', GPU: 'gpu', Networking: 'net' }[kind]].push(Number(pid));
  return found;
}
/** MB of each kind of process, and of each part of the page's and the drawing one's. */
async function read(browserPid) {
  const of = processes(browserPid);
  const { stdout } = await run('footprint', ['-f', 'bytes', ...Object.values(of).flat().flatMap((pid) => ['-p', String(pid)])], { maxBuffer: 1 << 26 });
  const mb = { browser: 0, web: 0, gpu: 0, net: 0 }, parts = {};
  let kind;
  for (const line of stdout.split('\n')) {
    const head = /\[(\d+)\]:.*Footprint: (\d+) B/.exec(line);
    if (head) { kind = Object.keys(of).find((k) => of[k].includes(Number(head[1]))); if (kind) mb[kind] += Number(head[2]) / 1048576; continue; }
    const part = /^\s*(\d+) B\s+\d+ B\s+\d+ B\s+\d+\s+(.+?)\s*$/.exec(line);
    if ((kind === 'web' || kind === 'gpu') && part && Number(part[1]) > 262144 && !/^TOTAL/.test(part[2])) parts[`${kind}: ${part[2]}`] = (parts[`${kind}: ${part[2]}`] ?? 0) + Number(part[1]) / 1048576;
  }
  return { mb: { ...mb, all: mb.browser + mb.web + mb.gpu + mb.net }, parts };
}
/** The way to the server, which can be cut: setOffline leaves an open live connection as it is. */
async function wire() {
  const { hostname: host, port } = new URL(args.base), open = new Set();
  const server = net.createServer((near) => {
    const far = net.connect(Number(port), host);
    for (const [one, other] of [[near, far], [far, near]]) { open.add(one); one.pipe(other); one.on('error', () => other.destroy()).on('close', () => { open.delete(one); other.destroy(); }); }
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  return { url: `http://127.0.0.1:${server.address().port}`, cut: () => { server.close(); for (const one of open) one.destroy(); } };
}
/** MB an hour: the slope of the straight line nearest the readings. */
function slope(points) {
  const n = points.length, mx = points.reduce((s, [x]) => s + x, 0) / n, my = points.reduce((s, [, y]) => s + y, 0) / n;
  return points.reduce((s, [x, y]) => s + (x - mx) * (y - my), 0) / points.reduce((s, [x]) => s + (x - mx) ** 2, 0) * 3_600_000;
}

const caseOf = (name) => CASES[name.split('+')[0]];
/** One thing a person does at the table or on a sheet, the next each time. */
const TABS = ['initiative', 'party', 'log', 'notes', 'handouts', 'scenes', 'library', 'sheet'].map((id) => `#session-tab-${id}`);
const PRESSES = [...TABS, ...['inventory', 'spells', 'effects', 'sheet'].map((id) => `[role=tab][id$="-tab-${id}"]`)];
async function use(page, n, part) {
  const at = part === 'tabs' ? n % PRESSES.length : part === 'zoom' ? PRESSES.length : part === 'rolls' ? PRESSES.length + 1 : n % (PRESSES.length + 2);
  if (at < PRESSES.length) await page.evaluate((selector) => document.querySelector(selector)?.click(), PRESSES[at]);
  else if (at === PRESSES.length) { await page.mouse.move(400, 400); for (const by of [-120, -120, 120, 120]) await page.mouse.wheel(0, by); }
  else await dm.api.post(`/api/campaigns/${args.campaign}/dice-rolls`, { data: { expression: '1d20+1', purpose: 'Memory run' } });
}
async function measure(name) {
  const what = caseOf(name), driven = name.split('+').slice(1);
  const line = await wire();
  const server = await webkit.launchServer({ headless: !args.headed, ...(args.executable && { executablePath: args.executable }) });
  try {
    // Playwright starts the browser through a shell script: the browser is that one's child.
    const shell = server.process().pid;
    const pid = Number(execFileSync('pgrep', ['-P', String(shell)], { encoding: 'utf8' }).split('\n')[0]) || shell;
    const browser = await webkit.connect(server.wsEndpoint());
    const context = await browser.newContext({ viewport: { width: 1180, height: 820 }, deviceScaleFactor: 2, baseURL: line.url, ...(what.who && { storageState: what.who.state }), ...what.context });
    const page = await context.newPage();
    if (driven.includes('quiet')) await context.addInitScript(() => { for (const say of ['log', 'info', 'debug', 'warn', 'error', 'timeStamp']) console[say] = () => {}; });
    const heard = [];
    if (driven.includes('listen')) { page.on('console', (m) => heard.push(m.text())); page.on('response', (r) => heard.push(r.url())); }
    if (driven.includes('fight')) await (fighting ??= fight());
    if (what.stands || driven.includes('walk')) await walk(0);
    if (driven.includes('areas')) await (burning ??= burn());
    if (what.path) { await page.goto(what.path); await page.waitForSelector(what.ready, { timeout: 60_000 }); }
    if (args.css) await page.addStyleTag({ content: args.css });
    if (what.behind) { const front = await context.newPage(); await front.goto('about:blank'); await front.bringToFront(); await sleep(1000); }
    const state = await page.evaluate(() => new Promise((done) => { let frames = 0; const tick = () => { frames += 1; requestAnimationFrame(tick); }; requestAnimationFrame(tick); setTimeout(() => done({ seen: document.visibilityState, frames }), 2000); }));
    await sleep(5000);
    const from = Date.now(), end = from + Number(args.minutes) * 60_000, readings = [];
    let shooting = driven.includes('shots');
    const camera = (async () => { while (shooting) { await page.screenshot({ scale: 'css' }).catch(() => undefined); await sleep(10_000); } })();
    if (driven.includes('offline')) line.cut();
    let changing = driven.includes('scenes');
    const scenes = (async () => { for (let n = 0; changing; n++) { await dm.api.put(`/api/campaigns/${args.campaign}/maps/${n % 2 ? home : away}/set-current`); await sleep(5_000); } })();
    let walking = driven.includes('walk');
    const walks = (async () => { for (let n = 0; walking; n++) { await walk(n); await sleep(400); } })();
    const part = ['used', 'tabs', 'zoom', 'rolls'].find((p) => driven.includes(p));
    let using = !!part;
    const uses = (async () => { for (let n = 0; using; n++) { await use(page, n, part).catch(() => undefined); await sleep(400); } })();
    let loading = driven.includes('reload');
    const loads = (async () => { while (loading) { await sleep(20_000); if (loading) await page.reload(); } })();
    while (Date.now() < end) { readings.push({ at: Date.now() - from, ...(await read(pid)) }); await sleep(Number(args.every) * 1000); }
    shooting = changing = walking = loading = using = false; await Promise.all([camera, scenes, walks, loads, uses]);
    const rested = [];
    for (const till = Date.now() + Number(args.rest) * 60_000; Date.now() < till;) { rested.push((await read(pid)).mb); await sleep(Number(args.every) * 1000); }
    // What is left once the browser has collected what nobody holds: the rest was only not collected yet.
    for (let n = 0; n < 3; n++) { await page.requestGC(); await sleep(2000); }
    const kept = (await read(pid)).mb;
    await browser.close();
    const settled = readings.slice(Math.floor(readings.length / 3));
    const first = settled[0], last = settled.at(-1);
    const rise = Object.fromEntries(Object.keys(first.mb).map((k) => [k, Math.round(slope(settled.map((r) => [r.at, r.mb[k]])))]));
    const parts = [...new Set([first, last].flatMap((r) => Object.keys(r.parts)))].map((k) => [k, Math.round(slope(settled.map((r) => [r.at, r.parts[k] ?? 0])))]).filter(([, v]) => Math.abs(v) >= 20).sort((a, b) => b[1] - a[1]).slice(0, 6);
    return { name, ...state, start: readings[0].mb, end: last.mb, holds: last.parts, kept, rested, rise, parts, line: readings.map((r) => Math.round(r.mb.web)), gpu: readings.map((r) => Math.round(r.mb.gpu)) };
  } finally { line.cut(); await server.close(); }
}

const wanted = args.cases.split(',');
const home = (await (await dm.api.get(`/api/campaigns/${args.campaign}`)).json()).campaign.currentMapId;
const { maps } = await (await dm.api.get(`/api/campaigns/${args.campaign}/maps`)).json();
const away = [...maps].reverse().find((m) => m.id !== home && !m.isTemplate && m.lightingEnabled)?.id;
const mapPath = `/api/campaigns/${args.campaign}/maps/${home}`;
const before = (await (await dm.api.get(mapPath)).json()).map.weather ?? { kind: 'none', wind: 0.5, density: 0.5 };
const order = `/api/campaigns/${args.campaign}/initiative`;
let fighting, burning;
/** A fight between two tokens of the scene. */
async function fight() {
  const { tokens } = (await (await dm.api.get(mapPath)).json()).map;
  await dm.api.post(`${order}/end`);
  for (const token of tokens.slice(0, 2)) await dm.api.post(`${order}/combatants`, { data: { tokenId: token.id, mapId: home } });
  const started = await dm.api.post(`${order}/start`);
  if (!started.ok()) throw new Error(`fight: ${started.status()}`);
}
/** A token of the player's with the sheet's character, put on the scene for it: a step on, twelve cells there and back. */
let walker;
async function walk(n) {
  if (!walker) {
    const { user } = await (await player.api.get('/api/auth/me')).json();
    const put = await dm.api.post(`${mapPath}/tokens`, { data: { name: 'Memory run', imageUrl: '', position: { x: 12, y: 14 }, size: { width: 1, height: 1 }, type: 'player', characterId: args.sheet, visible: true, controlledBy: user.id } });
    if (!put.ok()) throw new Error(`walker: ${put.status()} ${await put.text()}`);
    walker = (await put.json()).token;
  }
  const step = n % 24;
  const moved = await dm.api.put(`${mapPath}/tokens/${walker.id}`, { data: { position: { x: 12 + (step < 12 ? step : 24 - step), y: 14 } } });
  if (!moved.ok()) throw new Error(`walk: ${moved.status()} ${await moved.text()}`);
}
/** Six fires of spells on the scene. */
async function burn() {
  for (let n = 0; n < 6; n++) {
    const placed = await dm.api.post(`${mapPath}/areas`, { data: { area: { shape: 'sphere', anchorX: 300 + (n % 3) * 600, anchorY: 400 + (n > 2 ? 600 : 0), sizeFt: 20, element: 'fire' } } });
    if (!placed.ok()) throw new Error(`area: ${placed.status()} ${await placed.text()}`);
  }
}
const results = [];
try {
  // The weather is the scene's, so the cases without it have their turn after the others.
  for (const rain of [true, false]) {
    const now = wanted.filter((c) => (caseOf(c).rain ?? true) === rain);
    if (!now.length) continue;
    await dm.api.put(mapPath, { data: { weather: rain ? { kind: 'rain', wind: 0.6, density: 0.8 } : { kind: 'none', wind: 0.5, density: 0.5 } } });
    for (let i = 0; i < now.length; i += Number(args.at)) results.push(...(await Promise.all(now.slice(i, i + Number(args.at)).map(measure))));
  }
} finally { await dm.api.post(`${order}/end`); if (walker) await dm.api.delete(`${mapPath}/tokens/${walker.id}`); if (burning) await dm.api.delete(`${mapPath}/areas`); await dm.api.put(`/api/campaigns/${args.campaign}/maps/${home}/set-current`); await dm.api.put(mapPath, { data: { weather: before } }); }

const blank = results.find((r) => r.name === 'blank')?.rise.all ?? 0;
let risen = 0;
for (const r of results) {
  const rises = r.name.includes('+') ? r.kept.web - r.start.web > 150 + (Number(args.limit) * Number(args.minutes)) / 60 : r.rise.all - blank > Number(args.limit);
  const verdict = r.name === 'blank' ? '' : `${rises ? 'RISES ' : ''}${Math.max(...r.line) > 2.5 * r.kept.web ? 'PILES UP ' : ''}`;
  if (verdict) risen += 1;
  const mb = (o) => `web ${Math.round(o.web)}, gpu ${Math.round(o.gpu)}, net ${Math.round(o.net)}, browser ${Math.round(o.browser)}`;
  console.log(`${verdict}${r.name} (${r.seen}, ${r.frames} frames in 2 s)\n  MB at first: ${mb(r.start)}; at last: ${mb(r.end)}; once collected: ${mb(r.kept)}\n  MB an hour: ${mb(r.rise)}; together ${r.rise.all}\n  web ${r.line.join(' ')}\n  gpu ${r.gpu.join(' ')}${r.rested.length ? `\n  then at rest: web ${r.rested.map((m) => Math.round(m.web)).join(' ')}; gpu ${r.rested.map((m) => Math.round(m.gpu)).join(' ')}` : ''}\n  ${r.parts.map(([k, v]) => `${k} ${v}`).join('; ')}`);
}
if (args.out) fs.writeFileSync(args.out, JSON.stringify(results, null, 1));
process.exitCode = risen ? 1 : 0;
