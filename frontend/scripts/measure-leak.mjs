// Added for Mistwarden on 2027-01-02.
/**
 * Does a page of ours grow while it stays open? The part `leak` of measure-table.mjs: the table as the DM and as a player, a
 * sheet alone and the library, each in a browser of its own, left alone for --minutes and then used for as long, beside a blank
 * page that shows what the browser itself does. After each minute, garbage collected: the heap, what the page's nodes, listeners and
 * canvases have come to, and the memory of the process that draws it.
 *
 * It fails (exit code 1) where a count still rises in the second half of its use, past LIMITS: then something is added and never
 * taken away. What is filled once (a log up to its 400 entries, a cache with an end) has stopped rising by then.
 * In the end each page is put into the background and may draw nothing there. A page that a driver opened is never hidden, so it is
 * given what a browser gives one that is: `hidden`, the event, and no more frames. What still draws then does so past the frames.
 */
import { execFileSync } from 'node:child_process';

/** How much more each may be at the end of its use than halfway through it. */
const LIMITS = { 'heap MB': 8, nodes: 1500, detached: 1500, listeners: 150, 'canvas MB': 24, canvases: 12, textures: 8, timers: 25, intervals: 2, urls: 2 };

/** In the page before its scripts: what it makes, held so weakly that it counts only while the page holds it. */
function counting() {
  const L = (window.__leak = { canvases: [], gl: new Map(), urls: 0, draws: 0 });
  const create = Document.prototype.createElement;
  Document.prototype.createElement = function made(name, ...rest) { const el = create.call(this, name, ...rest); if (String(name).toLowerCase() === 'canvas') L.canvases.push(new WeakRef(el)); return el; };
  if (window.OffscreenCanvas) window.OffscreenCanvas = class extends OffscreenCanvas { constructor(...a) { super(...a); L.canvases.push(new WeakRef(this)); } };
  for (const of of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
    if (!of) continue;
    const { createTexture, deleteTexture, drawArrays, drawElements } = of.prototype;
    // By context: one that was collected or given back has none left.
    const more = (gl, by) => { const ref = (gl.__ref ??= new WeakRef(gl)); L.gl.set(ref, (L.gl.get(ref) ?? 0) + by); };
    of.prototype.createTexture = function make() { more(this, 1); return createTexture.call(this); };
    of.prototype.deleteTexture = function gone(t) { if (t) more(this, -1); return deleteTexture.call(this, t); };
    of.prototype.drawArrays = function draw(...a) { L.draws += 1; return drawArrays.apply(this, a); };
    of.prototype.drawElements = function draw(...a) { L.draws += 1; return drawElements.apply(this, a); };
  }
  for (const word of ['clearRect', 'fillRect', 'drawImage', 'fill', 'stroke', 'putImageData']) {
    const was = CanvasRenderingContext2D.prototype[word];
    CanvasRenderingContext2D.prototype[word] = function draw(...a) { L.draws += 1; return was.apply(this, a); };
  }
  const { createObjectURL, revokeObjectURL } = URL;
  URL.createObjectURL = (...a) => { L.urls += 1; return createObjectURL.apply(URL, a); };
  URL.revokeObjectURL = (...a) => { L.urls -= 1; return revokeObjectURL.apply(URL, a); };
  const [frame, cancel] = [window.requestAnimationFrame, window.cancelAnimationFrame];
  const waiting = new Map();
  let hidden = false;
  window.requestAnimationFrame = (run) => { const id = frame.call(window, (t) => { if (hidden) waiting.set(id, run); else run(t); }); return id; };
  window.cancelAnimationFrame = (id) => { waiting.delete(id); cancel.call(window, id); };
  L.hide = (on) => {
    hidden = on;
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (on ? 'hidden' : 'visible') });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => on });
    document.dispatchEvent(new Event('visibilitychange'));
    if (!on) for (const [id, run] of waiting) { waiting.delete(id); window.requestAnimationFrame(run); }
  };
  L.read = () => {
    L.canvases = L.canvases.filter((r) => r.deref());
    const all = L.canvases.map((r) => r.deref());
    const walk = document.createTreeWalker(document, NodeFilter.SHOW_ALL);
    let attached = 1;
    while (walk.nextNode()) attached += 1;
    return { attached, canvases: all.length, 'canvas MB': all.reduce((sum, c) => sum + c.width * c.height * 4, 0) / 1048576, textures: [...L.gl].reduce((sum, [ref, n]) => sum + (ref.deref()?.isContextLost() === false ? n : 0), 0), urls: L.urls, timers: window.__table.timers.size, intervals: window.__table.intervals.size };
  };
}

/** The memory of the browser's largest drawing process, in MB (Linux): the page's own, as each page has a browser to itself. */
function processMemory(tag) {
  try {
    const all = execFileSync('ps', ['-eo', 'pid=,ppid=,rss=,args='], { encoding: 'utf8', maxBuffer: 1 << 26 }).trim().split('\n').map((l) => /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/.exec(l)).filter(Boolean).map(([, p, pp, rss, args]) => ({ pid: +p, parent: +pp, rss: +rss, args }));
    const family = new Set(all.filter((p) => p.args.includes(tag)).map((p) => p.pid));
    for (let more = true; more;) { more = false; for (const p of all) if (family.has(p.parent) && !family.has(p.pid)) { family.add(p.pid); more = true; } }
    return Math.max(0, ...all.filter((p) => family.has(p.pid) && /type=renderer|WebProcess/.test(p.args)).map((p) => p.rss)) / 1024;
  } catch { return NaN; }
}

/** `tools`: what measure-table.mjs has ready. Gives whether every page kept within its limits. */
export async function leak({ launch, open, dm, player, api, campaignPath, mapPath, campaign, caster, minutes, pages: wanted, note, instrument }) {
  const MINUTE = 60_000;
  const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
  const get = async (path) => (await api.get(path)).json();
  // Two lit scenes to go between: the table's own, the largest, and the next that is lit.
  const home = campaign.currentMapId;
  const { maps } = await get(`${campaignPath}/maps`);
  const away = [...maps].reverse().find((m) => m.id !== home && !m.isTemplate && m.lightingEnabled)?.id ?? maps.find((m) => m.id !== home && !m.isTemplate).id;
  const { map } = await get(mapPath);
  await api.put(mapPath, { data: { weather: { kind: 'rain', wind: 0.6, density: 0.8 } } });
  const own = map.tokens.find((t) => t.name === 'Speed caster') ?? (await (await api.post(`${mapPath}/tokens`, { data: { name: 'Speed caster', imageUrl: '', position: { x: 20, y: 14 }, size: { width: 1, height: 1 }, type: 'player', characterId: caster.id, visible: true, controlledBy: player.me.id, displayMode: 'pog', disposition: 'friendly' } })).json()).token;
  const foe = map.tokens.find((t) => t.type === 'npc' && t.visible);
  const order = `${campaignPath}/initiative`;
  await api.post(`${order}/end`);
  for (const t of [own, foe]) await api.post(`${order}/combatants`, { data: { tokenId: t.id, mapId: home } });
  await api.post(`${order}/start`);

  // ── What the table does meanwhile, told by a second client: rolls, messages, turns, moves and the scene changed ──
  let busy = false;
  let under = false;
  let over = false;
  const table = (async () => {
    for (let n = 0; !over; n++) {
      if (!busy) { await sleep(100); continue; }
      under = true;
      const told = [
        () => api.post(`${campaignPath}/dice-rolls`, { data: { expression: '1d20+1', purpose: 'Speed: leak' } }),
        () => api.post(`${campaignPath}/messages`, { data: { content: `Speed: leak ${n}` } }),
        () => api.put(`${mapPath}/tokens/${own.id}`, { data: { position: { x: 20 + (n % 3), y: 14 } } }),
        () => api.put(`${mapPath}/tokens/${foe.id}`, { data: { position: { x: foe.position.x + (n % 2), y: foe.position.y } } }),
        () => api.post(`${order}/next`),
      ][n % 5];
      await told().catch(() => undefined);
      // Away for a while and back, every half minute.
      if (n % 40 === 19) await api.put(`${campaignPath}/maps/${away}/set-current`).catch(() => undefined);
      if (n % 40 === 29) await api.put(`${campaignPath}/maps/${home}/set-current`).catch(() => undefined);
      under = false;
      await sleep(700);
    }
  })();
  /** Counted at rest, always on the table's own scene: another has other walls, lights and flames, and so other canvases. */
  const quiet = async () => { busy = false; while (under) await sleep(50); await api.put(`${campaignPath}/maps/${home}/set-current`).catch(() => undefined); await sleep(4000); };

  // ── What is pressed in each page, over and over ──
  const press = async (page, selector) => { const el = page.locator(selector).first(); if (await el.count() && await el.isVisible().catch(() => false)) await el.click({ timeout: 1500 }).catch(() => undefined); await page.waitForTimeout(350); };
  const tabs = (...ids) => ids.map((id) => (page) => press(page, `#session-tab-${id}:not([aria-selected=true])`));
  const window_ = (selector) => async (page) => { await press(page, selector); await page.waitForTimeout(500); await page.keyboard.press('Escape'); await page.waitForTimeout(300); };
  const inner = (...selectors) => selectors.map((s) => (page) => press(page, s));
  const sheetTabs = ['inventory', 'spells', 'effects', 'sheet'].map((id) => `[role=tab][id$="-tab-${id}"]`);
  const zoom = async (page) => { await page.mouse.move(900, 500); for (const by of [-120, -120, 120, 120]) { await page.mouse.wheel(0, by); await page.waitForTimeout(60); } };
  const PAGES = {
    'Table, DM': { who: dm, path: campaignPath.replace('/api', ''), ready: '[data-rail-body] button', steps: [
      ...tabs('initiative', 'party', 'log', 'notes', 'handouts', 'session', 'scenes'), ...tabs('library'), ...inner(...['creatures', 'spells', 'items', 'options', 'tables', 'tokens'].map((id) => `#library-tab-${id}`)),
      ...tabs('sheet'), ...inner(...sheetTabs), window_('[data-tour="tool-atmosphere"]'), window_('[data-tour="more-menu"]'), zoom ] },
    'Table, player': { who: player, path: campaignPath.replace('/api', ''), ready: '[data-rail-body] button', steps: [...tabs('initiative', 'party', 'log', 'notes', 'handouts', 'library', 'sheet'), ...inner(...sheetTabs), window_('[data-tour="more-menu"]'), zoom] },
    'Sheet alone': { who: player, path: `/characters/${caster.id}/play`, ready: '[data-sheet]', steps: [...inner(...sheetTabs), async (page) => press(page, '[data-sheet-tab]:not([hidden], [data-tab-away]) [data-row-item] button[aria-expanded]:not([aria-haspopup])'), window_('[data-sheet-menu]')] },
    'Asset library': { who: dm, path: '/assets', ready: 'main', steps: [async (page) => { const box = page.locator('input[type=search]').first(); await box.fill('ogre'); await page.waitForTimeout(700); await box.fill(''); await page.waitForTimeout(700); }, async (page) => { await page.mouse.move(700, 500); await page.mouse.wheel(0, 900); await page.waitForTimeout(300); await page.mouse.wheel(0, -900); }, window_('main img')] },
    'A blank page': { who: null, steps: [] },
  };
  const failed = [];
  const list = Object.entries(PAGES).filter(([name]) => !wanted || wanted.some((w) => name.toLowerCase().includes(w.trim().toLowerCase())));
  const opened = await Promise.all(list.map(async ([name, what]) => {
    const tag = `--mistwarden-leak=${process.pid}-${name.replace(/\W/g, '')}`;
    const browser = await launch([tag]);
    const at = what.who
      ? await open(what.who, what.path, { ready: what.ready, slow: 1, browser, hooks: (page) => page.addInitScript(counting) })
      : await (async () => { const context = await browser.newContext(); await context.addInitScript(instrument); await context.addInitScript(counting); const page = await context.newPage(); await page.goto('about:blank'); await page.setContent('<p>Blank</p>'); const cdp = await context.newCDPSession(page); await cdp.send('Performance.enable'); return { context, page, cdp, metrics: async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value])) }; })();
    return { name, what, browser, tag, ...at, read: [] };
  }));
  const count = async (one) => {
    for (let i = 0; i < 3; i++) { await one.cdp.send('HeapProfiler.collectGarbage'); await sleep(50); }
    const m = await one.metrics();
    const { attached, ...own_ } = await one.page.evaluate(() => window.__leak.read());
    one.read.push({ 'heap MB': m.JSHeapUsedSize / 1048576, nodes: m.Nodes, detached: Math.max(0, m.Nodes - attached), listeners: m.JSEventListeners, ...own_, 'process MB': processMemory(one.tag) });
  };
  const from = Date.now();
  const show = (one, when) => note('leak', `${one.name}, ${when}`, one.read.at(-1));
  // A table's log is filled to its end first: it is let grow that far, and would look like something that rises.
  await Promise.all(opened.filter((one) => one.name.startsWith('Table')).map(async (one) => {
    await press(one.page, '#session-tab-log:not([aria-selected=true])');
    for (let i = 0; i < 12; i++) { const more = one.page.getByRole('button', { name: 'Load more' }).first(); if (!await more.isVisible().catch(() => false)) break; await more.click({ timeout: 2000 }).catch(() => undefined); await sleep(700); }
  }));
  await quiet();
  await Promise.all(opened.map(async (one) => { await count(one); show(one, 'opened'); }));
  // Alone. The seconds go to the page: nothing is counted in between but once a minute.
  for (let minute = 1; minute <= minutes; minute++) { await sleep(Math.max(0, from + minute * MINUTE - Date.now())); for (const one of opened) { await count(one); if (minute === 1) show(one, 'left alone 1 min'); } }
  for (const one of opened) show(one, `left alone ${minutes} min`);
  for (const one of opened) one.step = 0;
  for (let minute = 1; minute <= minutes; minute++) {
    busy = true;
    const until = Date.now() + MINUTE;
    await Promise.all(opened.map(async (one) => { while (Date.now() < until) { if (one.what.steps.length) await one.what.steps[one.step++ % one.what.steps.length](one.page); else await sleep(1000); } }));
    await quiet();
    for (const one of opened) {
      await count(one);
      if (minute === Math.ceil(minutes / 2)) one.half = one.read.at(-1);
      if (minute === 1 || minute === Math.ceil(minutes / 2) || minute === minutes) show(one, `used ${minute} min`);
    }
  }
  for (const one of opened) one.rounds = Math.floor(one.step / (one.what.steps.length || 1));
  for (const one of opened) {
    for (const [what, most] of Object.entries(LIMITS)) {
      const by = one.read.at(-1)[what] - one.half[what];
      if (by > most) failed.push(`${one.name}: ${what} rose by ${Math.round(by)} in the second half of its use (limit ${most})`);
    }
    console.error(`${one.name}: ${one.rounds} rounds; heap by the minute ${one.read.map((r) => r['heap MB'].toFixed(0)).join(' ')}; nodes ${one.read.map((r) => r.nodes).join(' ')}; process ${one.read.map((r) => r['process MB'].toFixed(0)).join(' ')}`);
  }
  // ── In the background, the table going on without it ──
  for (const one of opened.filter((o) => o.what.who)) {
    const draws = async (hide) => {
      await one.page.evaluate((on) => window.__leak.hide(on), hide);
      await sleep(1000);
      await one.page.evaluate(() => { window.__leak.draws = 0; });
      busy = true; await sleep(6000); busy = false;
      return one.page.evaluate(() => window.__leak.draws);
    };
    const [front, back] = [await draws(false), await draws(true)];
    await one.page.evaluate(() => window.__leak.hide(false));
    note('background', one.name, { 'draws in 6 s, in front': front, 'in the background': back });
    if (back) failed.push(`${one.name}: drew ${back} times in the background`);
  }
  over = true; await table;
  await Promise.all(opened.map((one) => one.browser.close()));
  await api.put(`${campaignPath}/maps/${home}/set-current`);
  await api.post(`${order}/end`);
  await api.delete(`${mapPath}/tokens/${own.id}`);
  await api.put(mapPath, { data: { weather: map.weather ?? { kind: 'none', wind: 0.5, density: 0.5 } } });
  for (const line of failed) console.error(`RISES: ${line}`);
  return failed.length === 0;
}
