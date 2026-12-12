// Added for Mistwarden on 2026-12-04.
/**
 * Geometry sweep: opens the table's side panels in a real browser and checks
 * the house layout rules by measuring, not by comparing pictures.
 *
 *   node scripts/geometry-sweep.mjs --base http://localhost:3160 \
 *     --creds creds.json --campaign <id> \
 *     [--viewports 1440,1024t,390t] [--roles gm,ana] \
 *     [--panels Chat,Dice,Initiative,Party,Notes,Gallery,Table,Scenes] \
 *     [--out geometry-sweep] [--browser chromium|webkit]
 *   node scripts/geometry-sweep.mjs --selftest
 *
 * --creds is a JSON file of `<role>Email` / `<role>Password` pairs (gmEmail,
 * gmPassword, anaEmail, …); each role signs in once through the API and its
 * session is reused for every viewport. A viewport is its width, `t` for a
 * touch screen (1440 is 1440x900 with a mouse, 1024t 1024x768, 768t
 * 768x1024, 640t 640x960 and 390t 390x844 with a finger). --roles defaults to gm and the first other role in
 * the file. A panel whose tab a layout does not show (Scenes on a phone, GM
 * tabs for a player) is noted and skipped.
 *
 * --panels also takes surfaces that are not a tab's panel (SURFACES below):
 * Tokens (the Token Manager), NoteOpen (the Notes tab with a note open), SceneList (Scenes with its Templates shown, a
 * sheet on a phone too), Creatures, TokenTemplates and Spells (the Library
 * tab's other panels), Documents (its tab, a tile in ⋯ on a phone), Mapmaker (on the scene seed-ui-fixtures.mjs draws, opened to
 * prepare), SpellArea, SpellAreaPlace and Measure (the map rail's cards),
 * Shortcuts (a Modal), Confirm (a ConfirmDialog), Invite, About and
 * CropAvatar (dialogs with a footer). Each is opened in a browser context of
 * its own, never confirmed, and measured inside its own root instead of
 * #wide-panel; a dialog keeps Tab inside, so its focus walk ends where it
 * comes round.
 *
 * Inside each open panel (#wide-panel) it asserts:
 *   insets  the visible content's left and right insets are equal (±1.5 px),
 *           measured to what is drawn: text, pictures, icons, and boxes with
 *           a border or a fill; a borderless button counts by its icon, and
 *           text cut off by an ancestor (an ellipsis) by what is left of it;
 *           a grid of equal columns whose last row is short (one picture in
 *           a two-column gallery) counts by its columns, not by its items
 *   rows    a row of controls (flex or grid, at least half the panel wide)
 *           starts and ends flush with its box, on every wrapped line
 *           (words beside the controls, such as a label, count as part of it);
 *           a chip group, marked data-sweep="chips", is exempt: its pills
 *           keep their own width, left-aligned, the last line ragged; an
 *           end-aligned row (justify-content: end, a dialog's footer from
 *           640 px up) need only end flush
 *   touch   on a touch screen every control takes a 44 by 44 px touch,
 *           its touch-hit area (::after) included
 *   text    no text under 12 px
 *   focus   a keyboard focus ring (outline or ring shadow) is not clipped
 *           by a scrolling or overflow-hidden ancestor
 * and saves a screenshot of each panel to --out. Findings are printed by
 * panel and rule and written to <out>/findings.json; the exit code is 1
 * when there are any. Nothing is changed on the instance: it only signs in
 * and opens panels. Each view also prints how many controls it measured and
 * how many focus stops it tabbed through, so a quiet view is told apart from
 * one that measured nothing. --selftest runs the rules on a made-up panel
 * that breaks each of them once and fails unless every rule catches it.
 */

import { chromium, webkit } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

const { values: args } = parseArgs({
  options: {
    base: { type: 'string' },
    creds: { type: 'string' },
    campaign: { type: 'string' },
    viewports: { type: 'string', default: '1440,1024t,390t' },
    roles: { type: 'string' },
    panels: { type: 'string', default: 'Chat,Dice,Initiative,Party,Notes,Gallery,Table,Scenes' },
    out: { type: 'string', default: 'geometry-sweep' },
    browser: { type: 'string', default: 'chromium' },
    selftest: { type: 'boolean', default: false },
  },
});
if (!args.selftest && (!args.base || !args.creds || !args.campaign)) {
  console.error('Usage: node scripts/geometry-sweep.mjs --base <url> --creds <file.json> --campaign <id> [--viewports 1440,1024t,390t] [--roles gm,ana] [--panels Chat,Dice,Tokens,SpellArea,Shortcuts,Confirm] [--out dir] [--browser chromium|webkit]');
  process.exit(2);
}

const creds = args.selftest ? {} : JSON.parse(fs.readFileSync(args.creds, 'utf8'));
const allRoles = Object.keys(creds).filter((k) => k.endsWith('Email')).map((k) => k.slice(0, -'Email'.length));
const roles = args.roles ? args.roles.split(',') : ['gm', allRoles.find((r) => r !== 'gm')].filter(Boolean);
const HEIGHTS = { 1440: 900, 1024: 768, 768: 1024, 640: 960, 390: 844 };
const viewports = args.viewports.split(',').map((v) => {
  const width = Number.parseInt(v, 10);
  return { name: v, width, height: HEIGHTS[width] ?? 900, touch: v.endsWith('t') };
});
const panels = args.panels.split(',');
if (!args.selftest) fs.mkdirSync(args.out, { recursive: true });

/** Runs in the page: every rule but focus, over the open panel (or the surface `root` names). */
function measure({ touch, root: rootSelector = '#wide-panel' }) {
  const root = document.querySelector(rootSelector);
  if (!root) return { findings: [{ rule: 'panel', el: '', detail: `no ${rootSelector} on the page` }], controls: 0 };
  const findings = [];
  const add = (rule, el, detail) => findings.push({ rule, el: describe(el), detail });
  function describe(el) {
    if (!el || el.nodeType !== 1) return '';
    const name = el.getAttribute('aria-label') || el.getAttribute('title') || (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40);
    return `<${el.tagName.toLowerCase()}> ${name}`.trim();
  }
  const shown = (el) => {
    // Laid out but not seen: a hidden tab's panel, screen-reader-only text.
    if (el.closest('[inert], .sr-only')) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    const st = getComputedStyle(el);
    return st.visibility === 'visible' && Number(st.opacity) > 0;
  };
  const alpha = (color) => {
    if (!color || color === 'transparent') return 0;
    const m = color.match(/rgba?\(([^)]+)\)/) || color.match(/color\([^ ]+ ([^)]+)\)/);
    if (!m) return 1;
    const parts = m[1].split(/[ ,/]+/).filter(Boolean);
    return parts.length >= 4 ? Number.parseFloat(parts[3]) : 1;
  };
  const drawnBox = (st) =>
    alpha(st.backgroundColor) > 0.02 || st.backgroundImage !== 'none' ||
    ['Left', 'Right', 'Top', 'Bottom'].some((s) => Number.parseFloat(st[`border${s}Width`]) > 0 && st[`border${s}Style`] !== 'none' && alpha(st[`border${s}Color`]) > 0.02);
  const all = [...root.querySelectorAll('*')].filter(shown);
  const panelRect = root.getBoundingClientRect();

  // text: every element that holds text of its own.
  const seenText = new Set();
  for (const el of all) {
    const own = [...el.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim()).map((n) => n.textContent.trim()).join(' ');
    if (!own) continue;
    const px = Number.parseFloat(getComputedStyle(el).fontSize);
    const key = `${px}|${own.slice(0, 30)}`;
    if (px < 11.95 && !seenText.has(key)) { seenText.add(key); add('text', el, `${px}px "${own.slice(0, 30)}"`); }
  }

  // touch: each control's own box, or its touch-hit ::after when larger.
  const CONTROLS = 'button, a[href], select, textarea, summary, [role=button], [role=tab], [role=switch], [role=menuitem], input:not([type=hidden], [type=checkbox], [type=radio]), label:has(> input[type=checkbox], > input[type=radio])';
  const controls = all.filter((el) => el.matches(CONTROLS) && !el.matches('.sr-only'));
  if (touch) {
    for (const el of controls) {
      const r = el.getBoundingClientRect();
      let w = r.width;
      let h = r.height;
      const after = getComputedStyle(el, '::after');
      if (after.content !== 'none' && after.position === 'absolute') {
        w = Math.max(w, Number.parseFloat(after.width) || 0);
        h = Math.max(h, Number.parseFloat(after.height) || 0);
      }
      if (w < 43.5 || h < 43.5) add('touch', el, `${Math.round(w)}x${Math.round(h)}`);
    }
  }

  // insets: what is drawn, against the client box of the scroller it sits in.
  const clientBox = (el) => {
    const r = el.getBoundingClientRect();
    return { left: r.left + el.clientLeft, right: r.left + el.clientLeft + el.clientWidth };
  };
  const scrollerOf = (el) => {
    for (let a = el.parentElement; a && a !== root; a = a.parentElement) {
      const st = getComputedStyle(a);
      if (/auto|scroll/.test(st.overflowY) && a.scrollHeight > a.clientHeight) return a;
    }
    return root;
  };
  // What the ancestors up to the panel let show across: a truncated name is drawn only that far.
  const shownAcross = (el) => {
    let left = -Infinity;
    let right = Infinity;
    for (let a = el; a && a !== root; a = a.parentElement) {
      if (getComputedStyle(a).overflowX === 'visible') continue;
      const box = clientBox(a);
      left = Math.max(left, box.left);
      right = Math.min(right, box.right);
    }
    return { left, right };
  };
  const atoms = [];
  const push = (el, left, right) => {
    const clip = shownAcross(el);
    const l = Math.max(left, clip.left);
    const r = Math.min(right, clip.right);
    if (r > l) atoms.push({ el, left: l, right: r });
  };
  const fullWidth = panelRect.width - 2;
  // A grid of equal columns with a short last row: its columns are its extent.
  for (const el of all) {
    const st = getComputedStyle(el);
    if (!st.display.includes('grid')) continue;
    const tracks = st.gridTemplateColumns.split(' ').map(Number.parseFloat).filter((n) => n > 0);
    if (tracks.length < 2 || Math.max(...tracks) - Math.min(...tracks) > 1) continue;
    const kids = [...el.children].filter(shown);
    if (!kids.length) continue;
    const lastTop = Math.max(...kids.map((k) => k.getBoundingClientRect().top));
    if (kids.filter((k) => Math.abs(k.getBoundingClientRect().top - lastTop) < 1).length >= tracks.length) continue;
    const r = el.getBoundingClientRect();
    const left = r.left + Number.parseFloat(st.borderLeftWidth) + Number.parseFloat(st.paddingLeft);
    push(el, left, left + tracks.reduce((a, b) => a + b, 0) + Number.parseFloat(st.columnGap || '0') * (tracks.length - 1));
  }
  for (const el of all) {
    const st = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    if (r.width >= fullWidth) continue; // a full-bleed line or fill says nothing about the insets
    if (el.matches('img, svg, canvas, video') || drawnBox(st)) {
      if (el.closest('svg') !== el && el.closest('svg')) continue;
      push(el, r.left, r.right);
    }
    for (const n of el.childNodes) {
      if (n.nodeType !== 3 || !n.textContent.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      for (const lr of range.getClientRects()) if (lr.width > 0) push(el, lr.left, lr.right);
    }
  }
  // Per region: the heading row (whose borderless buttons sit by their icons) and the body under it.
  // The row is the heading's parent, or up to two levels above it until it holds the close button
  // (a dialog's title sits in a group with its icon, the X beside that group); a card's title is an h3.
  let header = [...root.querySelectorAll('h2, h3')].find(shown)?.parentElement ?? null;
  for (let up = 0; header && up < 2 && !header.querySelector('button') && header.parentElement !== root; up += 1) header = header.parentElement;
  for (const [region, mine] of [['header', (el) => header?.contains(el)], ['body', (el) => !header?.contains(el)]]) {
    let L = { gap: Infinity };
    let R = { gap: Infinity };
    const list = atoms.filter((a) => mine(a.el));
    for (const a of list) {
      const box = clientBox(scrollerOf(a.el));
      if (a.left - box.left < L.gap) L = { gap: a.left - box.left, el: a.el };
      if (box.right - a.right < R.gap) R = { gap: box.right - a.right, el: a.el };
    }
    if (list.length && Math.abs(L.gap - R.gap) > 1.5) {
      findings.push({ rule: 'insets', el: `${region}: left ${describe(L.el)} | right ${describe(R.el)}`, detail: `left ${L.gap.toFixed(1)} px, right ${R.gap.toFixed(1)} px` });
    }
  }

  // rows: a row of controls fills its box at both edges, line by line.
  const isControl = (el) => el.matches(CONTROLS) || el.matches('label:has(input), [role=group]');
  for (const el of all) {
    const st = getComputedStyle(el);
    const row = (st.display.includes('flex') && st.flexDirection.startsWith('row')) || st.display.includes('grid');
    if (!row || el.closest('[data-sweep~="chips"]')) continue;
    const kids = [...el.children].filter((k) => shown(k) && getComputedStyle(k).position !== 'absolute');
    // Controls, and at most words beside them ("Show to" before a row of pills).
    if (kids.filter(isControl).length < 2 || !kids.every((k) => isControl(k) || !k.querySelector(CONTROLS))) continue;
    const r = el.getBoundingClientRect();
    if (r.width < panelRect.width / 2) continue;
    const inner = {
      left: r.left + Number.parseFloat(st.borderLeftWidth) + Number.parseFloat(st.paddingLeft),
      right: r.right - Number.parseFloat(st.borderRightWidth) - Number.parseFloat(st.paddingRight),
    };
    // A line is what overlaps vertically: a 32-px button and the text centred beside it share one.
    const lines = [];
    for (const kr of kids.map((k) => k.getBoundingClientRect())) {
      const line = lines.find((l) => kr.top < l.bottom - 2 && kr.bottom > l.top + 2);
      if (line) { line.items.push(kr); line.top = Math.min(line.top, kr.top); line.bottom = Math.max(line.bottom, kr.bottom); }
      else lines.push({ top: kr.top, bottom: kr.bottom, items: [kr] });
    }
    // An end-aligned row (a dialog's footer from 640 px up) keeps its buttons' own width at the right.
    const endAligned = /end/.test(st.justifyContent);
    lines.map((l) => l.items).forEach((line, i) => {
      const first = endAligned ? 0 : Math.min(...line.map((k) => k.left)) - inner.left;
      const last = inner.right - Math.max(...line.map((k) => k.right));
      if (first > 1.5 || last > 1.5) add('rows', el, `line ${i + 1}: ${first.toFixed(0)} px free at the start, ${last.toFixed(0)} px at the end`);
    });
  }
  return { findings, controls: controls.length };
}

/** Runs in the page on the focused element: whether its ring is clipped, or it has none. */
function focusRing(rootSelector = '#wide-panel') {
  const root = document.querySelector(rootSelector);
  const el = document.activeElement;
  if (!root || !el || !root.contains(el) || el === root) return null;
  // The ring may still be fading in (input-field's transition-all): read where it ends.
  const transition = el.style.transition;
  el.style.transition = 'none';
  const st = getComputedStyle(el);
  const outlineWidth = st.outlineStyle !== 'none' ? Number.parseFloat(st.outlineWidth) : 0;
  const shadow = Math.max(0, ...[...st.boxShadow.matchAll(/(-?[\d.]+)px (-?[\d.]+)px (-?[\d.]+)px (-?[\d.]+)px/g)].map((m) => Number.parseFloat(m[4])));
  // An outline drawn inside the box (a negative offset) is seen and reaches nothing outside it.
  const ring = Math.max(0, outlineWidth > 0 ? outlineWidth + Number.parseFloat(st.outlineOffset) : 0, shadow);
  el.style.transition = transition;
  const name = `<${el.tagName.toLowerCase()}> ${el.getAttribute('aria-label') || (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40)}`;
  if (outlineWidth <= 0 && shadow <= 0) return { rule: 'focus', el: name, detail: 'no visible focus ring' };
  if (ring <= 0) return null;
  const r = el.getBoundingClientRect();
  const ringBox = { left: r.left - ring, right: r.right + ring, top: r.top - ring, bottom: r.bottom + ring };
  for (let a = el.parentElement; a; a = a.parentElement) {
    const ast = getComputedStyle(a);
    if (ast.overflowX !== 'visible' || ast.overflowY !== 'visible') {
      const ar = a.getBoundingClientRect();
      const clip = { left: ar.left + a.clientLeft, top: ar.top + a.clientTop, right: ar.left + a.clientLeft + a.clientWidth, bottom: ar.top + a.clientTop + a.clientHeight };
      const sides = ['left', 'top'].filter((s) => ringBox[s] < clip[s] - 0.5).concat(['right', 'bottom'].filter((s) => ringBox[s] > clip[s] + 0.5));
      if (sides.length) return { rule: 'focus', el: name, detail: `ring (${ring.toFixed(0)} px) clipped at ${sides.join(', ')} by <${a.tagName.toLowerCase()}${a.id ? `#${a.id}` : ''}>` };
    }
    if (a === root) break;
  }
  return null;
}

/** Measures the open panel (or `root`), then tabs through it from its heading. */
async function sweepView(page, touch, root = '#wide-panel') {
  const { findings, controls } = await page.evaluate(measure, { touch, root });
  await page.locator(root).locator('h2, h3').first().click({ position: { x: 2, y: 2 }, timeout: 2000 }).catch(() => {});
  await page.evaluate(() => document.querySelectorAll('[data-sweep-stop]').forEach((el) => el.removeAttribute('data-sweep-stop')));
  const seen = new Set();
  let stops = 0;
  // Enough for a long roster (every row's actions); the loop ends when focus leaves the panel,
  // or comes round to a stop again (a dialog keeps Tab inside).
  for (let i = 0; i < 300; i += 1) {
    await page.keyboard.press('Tab');
    const inside = await page.evaluate((sel) => {
      const el = document.activeElement;
      if (!document.querySelector(sel)?.contains(el) || el.hasAttribute('data-sweep-stop')) return false;
      el.setAttribute('data-sweep-stop', '');
      return true;
    }, root);
    if (!inside) break;
    stops += 1;
    // WebKit scrolls the focused control into view a frame later: measure after it has.
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    const f = await page.evaluate(focusRing, root);
    if (f && !seen.has(f.el)) { seen.add(f.el); findings.push(f); }
  }
  return { findings, controls, stops };
}

const browser = await (args.browser === 'webkit' ? webkit : chromium).launch();

if (args.selftest) {
  // A 320-px panel whose heading row is even and whose body breaks each rule once.
  const page = await browser.newPage({ viewport: { width: 400, height: 600 }, hasTouch: true });
  await page.setContent(`<section id="wide-panel" style="width:320px;font:14px sans-serif">
    <div style="display:flex;align-items:center;height:52px;padding:0 16px"><h2 style="flex:1;margin:0;font-size:20px">Panel</h2><button style="width:44px;height:44px;border:1px solid #888">x</button></div>
    <div style="padding:16px 24px 16px 16px">
      <div style="height:20px;border:1px solid #888"></div>
      <div style="display:flex;gap:8px"><span>Show to</span><button style="width:30px;height:30px;border:1px solid #888">a</button><button style="width:30px;height:30px;border:1px solid #888">b</button></div>
      <p style="font-size:10px">tiny</p>
      <div style="overflow:hidden;width:100px"><button style="width:100px;height:44px;outline-offset:2px">c</button></div>
    </div></section>`);
  const { findings, stops } = await sweepView(page, true);
  // Text cut off with an ellipsis counts by what is shown; text running out of the panel still fails.
  const cut = async (overflow) => {
    await page.setContent(`<section id="wide-panel" style="width:320px;font:14px sans-serif"><div style="padding:16px">
      <div style="height:20px;border:1px solid #888"></div>
      <p style="margin:0;white-space:nowrap;overflow:${overflow};text-overflow:ellipsis">${'A very long token name '.repeat(4)}</p>
    </div></section>`);
    return (await page.evaluate(measure, { touch: false })).findings.filter((f) => f.rule === 'insets');
  };
  const [clipped, overflowing] = [await cut('hidden'), await cut('visible')];
  // One picture in a two-column grid counts by its columns; a chip group may end ragged.
  await page.setContent(`<section id="wide-panel" style="width:320px;font:14px sans-serif"><div style="padding:16px">
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><div style="height:60px;border:1px solid #888"></div></div>
      <div data-sweep="chips" style="display:flex;flex-wrap:wrap;gap:6px"><span>Show to</span><button style="height:30px">one</button><button style="height:30px">two</button></div>
      <div style="display:flex;justify-content:flex-end;gap:12px"><button style="height:30px">Cancel</button><button style="height:30px">Save</button></div>
    </div></section>`);
  const lenient = (await page.evaluate(measure, { touch: false })).findings.filter((f) => f.rule === 'insets' || f.rule === 'rows');
  // A dialog root: measured inside it, not #wide-panel; its title row is the one holding the X; Tab comes round.
  await page.setContent(`<section id="wide-panel" style="width:320px"><p style="margin:0 40px 0 0">beside</p></section>
    <div role="dialog" id="dlg" style="width:320px;padding:16px;font:14px sans-serif">
      <div style="display:flex;justify-content:space-between"><div style="display:flex"><h2 style="margin:0">Title</h2></div><button style="width:32px;height:32px;border:1px solid #888">x</button></div>
      <div style="height:20px;border:1px solid #888"></div><button style="width:30px;height:30px">y</button>
    </div>`);
  await page.evaluate(() => document.getElementById('dlg').addEventListener('focusout', (e) => { if (!e.relatedTarget || !e.currentTarget.contains(e.relatedTarget)) e.currentTarget.querySelector('button').focus(); }));
  const dialog = await sweepView(page, true, '#dlg');
  const rooted = [
    dialog.findings.some((f) => f.rule === 'insets') && `the dialog was not measured alone: ${dialog.findings.filter((f) => f.rule === 'insets').map((f) => f.detail).join('; ')}`,
    !dialog.findings.some((f) => f.rule === 'touch' && f.el.includes('y')) && 'the dialog\'s small button was not caught',
    dialog.stops !== 2 && `the dialog's focus walk took ${dialog.stops} stops, not 2`,
  ].filter(Boolean);
  await browser.close();
  const broken = [
    clipped.length && 'truncated text was measured past its ellipsis',
    !overflowing.length && 'text running out of the panel was not caught',
    lenient.length && `a short last grid row, a chip group or an end-aligned footer was flagged: ${lenient.map((f) => f.detail).join('; ')}`,
    ...rooted,
  ].filter(Boolean);
  if (broken.length) {
    console.error(`selftest failed: ${broken.join('; ')}`);
    process.exit(1);
  }
  for (const f of findings) console.log(`  ${f.rule}  ${f.el}  ${f.detail}`);
  console.log(`  ${stops} focus stops`);
  const missed = ['insets', 'rows', 'touch', 'text', 'focus'].filter((rule) => !findings.some((f) => f.rule === rule));
  const header = findings.some((f) => f.rule === 'insets' && f.el.startsWith('header'));
  if (missed.length || header) {
    console.error(`selftest failed:${missed.length ? ` not caught: ${missed.join(', ')}` : ''}${header ? ' the even heading row was flagged' : ''}`);
    process.exit(1);
  }
  console.log('selftest passed: every rule caught its break');
  process.exit(0);
}

const states = {};
for (const role of roles) {
  const ctx = await browser.newContext({ baseURL: args.base });
  const res = await ctx.request.post('/api/auth/login', { data: { email: creds[`${role}Email`], password: creds[`${role}Password`] } });
  if (!res.ok()) throw new Error(`${role} could not sign in: ${res.status()}`);
  states[role] = await ctx.storageState();
  await ctx.close();
}

/**
 * Surfaces that are not a tab's panel, by the name --panels takes: how to open
 * one (read-only: a dialog is never confirmed) and the element it is measured
 * in, which is marked data-sweep-root. Each starts from a fresh page. A role
 * the surface is not offered to (`roles`) is noted and skipped.
 */
// A press on the open tab folds its panel, so only a closed one is pressed.
const openTab = async (page, name) => {
  const tab = page.getByRole('tab', { name: new RegExp(`^${name}`) }).first();
  if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
};
// A Library panel, by its tab (Scenes, Library and its sub-tab, Documents) or, on a
// phone, the tiles at the top of ⋯ (Token Templates through Tokens). Measured is the
// panel's own region, the innermost of that name: the side panel and the dock's sheet
// carry the tab's name too.
const libraryPanel = async (page, tour, name) => {
  const tabName = tour === 'tool-maps' ? 'Scenes' : tour === 'documents' ? 'Documents' : 'Library';
  const tab = page.getByRole('tab', { name: new RegExp(`^${tabName}`) }).first();
  if (await tab.isVisible()) {
    if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
  } else {
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.locator(`[data-tour="${tour === 'tool-templates' ? 'tool-tokens' : tour}"]:visible`).first().click();
  }
  const panel = page.getByRole('region', { name, exact: true }).last();
  // A player's Library is the Spells alone, with no sub-tabs.
  if (tabName === 'Library' && (await panel.waitFor(), await page.getByRole('tablist', { name: 'Library' }).count())) {
    if (tour === 'tool-templates') await page.locator('[data-tour="tool-tokens"]:visible').first().click();
    await page.locator(`[data-tour="${tour}"]:visible`).first().click();
  }
  return panel;
};
// The Scenes panel with its Templates shown (seed-ui-fixtures.mjs adds one).
const scenesWithTemplates = async (page) => {
  const scenes = await libraryPanel(page, 'tool-maps', 'Scenes');
  const show = scenes.getByRole('button', { name: 'Show templates' });
  if (await show.isVisible().catch(() => false)) await show.click();
  // Off the toggle, so its hover fill is not measured as a box.
  await page.mouse.move(0, 0);
  return scenes;
};
// A dialog of Campaign info, under ⋯.
const fromCampaignInfo = async (page, button, dialog) => {
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: /^Campaign info/ }).click();
  await page.getByRole('dialog', { name: 'Campaign info' }).getByRole('button', { name: button }).click();
  return page.getByRole('dialog', { name: dialog });
};
/** The scene seed-ui-fixtures.mjs makes for Mapmaker: drawn here, so Mapmaker is offered on it. */
const BLANK_SCENE = 'Fixture: blank scene for Mapmaker';
const railCard = async (page, name) => {
  await page.getByRole('button', { name, exact: true }).click();
  return page.locator(`section[aria-label="${name}"]`);
};
const SURFACES = {
  // The Library's Token Manager: in the side panel (wide) or a sheet (compact).
  Tokens: { roles: ['gm'], open: (page) => libraryPanel(page, 'tool-tokens', 'Library') },
  // The map rail's Spell area card, a strip across the map's foot on a phone; Measure shares its frame.
  SpellArea: {
    open: async (page) => {
      const card = await railCard(page, 'Spell area');
      // With its spell search open.
      await card.getByRole('button', { name: /^From spell/ }).click();
      return card;
    },
  },
  // Place for everyone on: its Element select, Label field and (GM) Who sees it.
  SpellAreaPlace: {
    open: async (page) => {
      const card = await railCard(page, 'Spell area');
      await card.getByRole('radiogroup', { name: 'Place for everyone' }).getByRole('radio', { name: 'On' }).click();
      return card;
    },
  },
  Measure: { open: (page) => railCard(page, 'Measure') },
  // The Notes tab with a note open (the longest title of the member's own), rendered.
  NoteOpen: {
    open: async (page) => {
      await openTab(page, 'Notes');
      // A phone's dock is still rising.
      const rows = page.locator('li > button:visible').filter({ has: page.locator('span.rounded-full') });
      await rows.first().waitFor();
      await page.waitForTimeout(800);
      const titles = await rows.locator('span:nth-child(2) > span:first-child').allTextContents();
      await rows.filter({ hasText: titles.reduce((a, b) => (b.length > a.length ? b : a)) }).first().click();
      await page.getByRole('heading', { level: 3 }).first().waitFor();
      return page.locator('#wide-panel');
    },
  },
  // The Library's Scenes panel (a sheet on a phone, where it has no tab), Templates shown.
  SceneList: { roles: ['gm'], open: scenesWithTemplates },
  Creatures: { roles: ['gm'], open: (page) => libraryPanel(page, 'tool-creatures', 'Library') },
  TokenTemplates: { roles: ['gm'], open: (page) => libraryPanel(page, 'tool-templates', 'Library') },
  Spells: { open: (page) => libraryPanel(page, 'spells', 'Library') },
  // The Documents tab (a tile in ⋯ on a phone), every member's.
  Documents: { open: (page) => libraryPanel(page, 'documents', 'Documents') },
  // Mapmaker on the fixture's blank scene, opened to prepare (the table stays where it is):
  // the GM tool stack it heads with a mouse and on a tablet, the strip at the map's foot on a phone.
  Mapmaker: {
    roles: ['gm'],
    open: async (page) => {
      const scenes = await libraryPanel(page, 'tool-maps', 'Scenes');
      const title = page.getByRole('heading', { name: BLANK_SCENE, exact: true });
      const prepare = page.getByRole('button', { name: 'Open to prepare' });
      // The innermost box holding both is the scene's card.
      await scenes.locator('div').filter({ has: title }).filter({ has: prepare }).last().getByRole('button', { name: 'Open to prepare' }).click();
      await page.getByRole('button', { name: 'More', exact: true }).click();
      await page.getByRole('button', { name: 'Mapmaker', exact: true }).click();
      const panel = page.getByRole('region', { name: 'Mapmaker' });
      await panel.waitFor({ timeout: 10_000 });
      const stack = page.locator('.gm-panels').filter({ has: panel });
      return (await stack.count()) ? stack : panel;
    },
  },
  // Dialogs with a footer: Invite Player (GM) and About, from Campaign info.
  Invite: { roles: ['gm'], open: (page) => fromCampaignInfo(page, 'Invite Player', 'Invite Player') },
  About: { open: (page) => fromCampaignInfo(page, 'About Mistwarden', /^About/) },
  // Crop Avatar, on the profile page, with a picture drawn here.
  CropAvatar: {
    open: async (page) => {
      await page.goto('/profile');
      const png = await page.evaluate(() => {
        const c = document.createElement('canvas');
        c.width = 320; c.height = 240;
        const g = c.getContext('2d');
        g.fillStyle = '#5a7'; g.fillRect(0, 0, 320, 240); g.fillStyle = '#a53'; g.fillRect(80, 40, 160, 160);
        return c.toDataURL('image/png').split(',')[1];
      });
      await page.locator('input[type=file][accept*="image/png"]').setInputFiles({ name: 'avatar.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
      return page.getByRole('dialog', { name: 'Crop Avatar' });
    },
  },
  // A Modal with an icon and no footer: the bar's button on the wide layout, else in ⋯.
  Shortcuts: {
    open: async (page) => {
      const button = page.getByRole('button', { name: 'Keyboard shortcuts', exact: true });
      if (!(await button.isVisible())) await page.getByRole('button', { name: 'More', exact: true }).click();
      await page.getByRole('button', { name: /shortcuts/i }).click();
      return page.getByRole('dialog', { name: 'Keyboard shortcuts' });
    },
  },
  // A ConfirmDialog (its footer, the overlay layer): Remove token for the GM, Leave Campaign for a player.
  Confirm: {
    open: async (page, role) => {
      if (role === 'gm') {
        await openTab(page, 'Party');
        await page.getByRole('button', { name: /^Remove .+ from map$/ }).first().click();
      } else {
        // In Campaign info, under ⋯.
        await page.getByRole('button', { name: 'More', exact: true }).click();
        await page.getByRole('button', { name: /^Campaign info/ }).click();
        await page.locator('button:visible', { hasText: /^\s*Leave Campaign\s*$/ }).first().click();
      }
      return page.locator('[role=dialog][aria-modal=true]').last();
    },
  },
};

const report = [];
const counts = [];
for (const role of roles) {
  for (const vp of viewports) {
    const contextOptions = { baseURL: args.base, storageState: states[role], viewport: { width: vp.width, height: vp.height }, hasTouch: vp.touch };
    const ctx = await browser.newContext(contextOptions);
    const page = await ctx.newPage();
    await page.goto(`/campaigns/${args.campaign}`);
    await page.getByRole('tab', { name: /^Chat/ }).first().waitFor({ timeout: 30_000 });
    if (vp.touch && !(await page.evaluate(() => matchMedia('(pointer: coarse)').matches))) throw new Error(`${vp.name}: the browser does not report a coarse pointer`);
    for (const panel of panels) {
      const where = `${role} ${vp.name} ${panel}`;
      const surface = SURFACES[panel];
      if (surface) {
        if (surface.roles && !surface.roles.includes(role)) {
          report.push({ where, rule: 'skipped', el: '', detail: `not offered to ${role}` });
          continue;
        }
        // A context of its own: what a surface leaves in the browser's storage (an open
        // dock or tab, a scene being prepared) would otherwise greet the next one.
        const sctx = await browser.newContext(contextOptions);
        const spage = await sctx.newPage();
        await spage.goto(`/campaigns/${args.campaign}`);
        await spage.getByRole('tab', { name: /^Chat/ }).first().waitFor({ timeout: 30_000 });
        await spage.waitForTimeout(800);
        const root = await surface.open(spage, role);
        await root.waitFor({ timeout: 10_000 });
        await root.evaluate((el) => el.setAttribute('data-sweep-root', ''));
        await spage.waitForTimeout(800);
        await spage.screenshot({ path: path.join(args.out, `${role}-${vp.name}-${panel}.png`) });
        const { findings, controls, stops } = await sweepView(spage, vp.touch, '[data-sweep-root]');
        counts.push(`${where}: ${controls} controls, ${stops} focus stops`);
        for (const f of findings) report.push({ where, ...f });
        await sctx.close();
        continue;
      }
      const tab = page.getByRole('tab', { name: new RegExp(`^${panel}`) }).first();
      if (!(await tab.isVisible().catch(() => false))) {
        report.push({ where, rule: 'skipped', el: '', detail: 'no tab for it in this layout' });
        continue;
      }
      // A press on the open tab folds its panel.
      if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
      await page.waitForTimeout(800);
      // Before tabbing, which scrolls the panel.
      await page.screenshot({ path: path.join(args.out, `${role}-${vp.name}-${panel}.png`) });
      const { findings, controls, stops } = await sweepView(page, vp.touch);
      counts.push(`${where}: ${controls} controls, ${stops} focus stops`);
      for (const f of findings) report.push({ where, ...f });
    }
    await ctx.close();
  }
}
await browser.close();

fs.writeFileSync(path.join(args.out, 'findings.json'), JSON.stringify(report, null, 2));
const failures = report.filter((f) => f.rule !== 'skipped');
const byPanel = Map.groupBy(report, (f) => f.where);
for (const [where, list] of byPanel) {
  console.log(`\n${where}`);
  for (const [rule, items] of Map.groupBy(list, (f) => f.rule)) {
    console.log(`  ${rule} (${items.length})`);
    for (const f of items.slice(0, 6)) console.log(`    ${f.el}  ${f.detail}`);
    if (items.length > 6) console.log(`    … ${items.length - 6} more in findings.json`);
  }
}
console.log(`\nMeasured:\n  ${counts.join('\n  ')}`);
console.log(`\n${failures.length} findings over ${counts.length} panel views; screenshots and findings.json in ${args.out}`);
process.exit(failures.length ? 1 : 0);
