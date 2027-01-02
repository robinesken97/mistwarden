// Added for Mistwarden on 2027-01-01.
/**
 * Measures the Library's tabs, the scenes and the notes while somebody types in their search field, on
 * the sample page (/dev/library?many=2000), which needs no backend:
 *
 *   npx vite --port 5199 &
 *   node scripts/measure-library.mjs --base http://localhost:5199 \
 *     [--many 2000] [--slow 4] [--tabs spells,items,creatures,options,templates,scenes,notes,item-picker,spell-picker] [--json] [--chrome <path>]
 *
 * --slow is how many times slower than this machine the page runs (an old
 * tablet is about 4 to 6). For each tab it types a word, a letter every
 * 150 ms, and prints
 *   key       from a letter to the next picture, the median (ms)
 *   word      from the word's last letter to its list drawn (ms)
 *   rows      how many rows React worked out while the word was typed
 *   draw      from emptying the field to the whole list drawn again (ms),
 *             and how many rows that were
 *   requests  how many lists the typed word asked the server for
 *   late      whether an older answer, coming after a newer one, replaced it
 *             ("none" where the browser searches the list it has)
 * A searched list waits 300 ms for the next letter before it asks, which is
 * part of its `word` and `draw`. It is a development build of React, two to
 * three times slower than what is released: compare two runs on one machine.
 */

import { chromium } from '@playwright/test';

const argument = (name, otherwise) => {
  const at = process.argv.indexOf(`--${name}`);
  return at < 0 ? otherwise : process.argv[at + 1];
};
const base = argument('base', 'http://localhost:5199');
const many = Number(argument('many', 2000));
const slow = Number(argument('slow', 4));
const tabs = argument('tabs', 'spells,items,creatures,options,templates,scenes,notes,item-picker,spell-picker').split(',');

/** What is typed, the api call that lists the rows, and for the sheet's pickers their page. */
const TABS = {
  spells: { word: 'ward', list: 'listCampaignSpells' },
  items: { word: 'sword', list: 'listCampaignItems' },
  creatures: { word: 'sample', list: 'listCreatures' },
  options: { word: 'folk', list: 'listCampaignCharacterOptions' },
  templates: { word: 'guard', list: 'listTokenTemplates' },
  scenes: { word: 'scene', list: 'listMaps', url: (n) => `/dev/scenes?c=manager&many=${n}`, row: 'Row' },
  notes: { word: 'note', list: 'listNotes', url: (n) => `/dev/notes?long=${n}`, row: 'Row' },
  'item-picker': { word: 'sword', list: 'listCampaignItems', query: 'picker=items' },
  'spell-picker': { word: 'ward', list: 'listCampaignSpells', query: 'picker=spells' },
};

/** In the page before React: counts the rows each commit worked out. A row that was has props of its own from that time, one left alone keeps its old ones. */
function countRows([row, at]) {
  window.__rows = 0;
  window.__drawn = 0;
  const seen = new WeakSet();
  const walk = (fiber) => {
    for (let child = fiber.child; child; child = child.sibling) {
      if (child.type?.name === row && !seen.has(child.memoizedProps)) {
        seen.add(child.memoizedProps);
        window.__rows += 1;
      }
      walk(child);
    }
  };
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true, renderers: new Map(), checkDCE() {}, inject: () => 1, onCommitFiberUnmount() {}, onPostCommitFiberRoot() {},
    onCommitFiberRoot: (_id, root) => {
      const before = window.__rows;
      walk(root.current);
      // When the picture with these rows, or without the ones that went, is there.
      if (window.__rows !== before || window.__count !== document.querySelectorAll(at).length) {
        window.__count = document.querySelectorAll(at).length;
        requestAnimationFrame(() => { setTimeout(() => { window.__drawn = performance.now(); }, 0); });
      }
    },
  };
}

const middle = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
const browser = await chromium.launch({ executablePath: argument('chrome', undefined) });
const results = [];

for (const tab of tabs) {
  const { word, list, query = `tab=${tab}`, url = (n) => `/dev/library?${query}&many=${n}`, row = 'SheetRow' } = TABS[tab];
  const at = row === 'Row' ? '.row-title' : '[data-row-item]';
  const page = await browser.newPage({ viewport: { width: 1180, height: 820 } });
  await page.addInitScript(countRows, [row, at]);
  await page.goto(`${base}${url(many)}`);
  await page.locator(at).first().waitFor();
  const field = page.getByRole('searchbox').or(page.getByRole('textbox')).first();
  await page.waitForTimeout(500);
  // Counted, and the first answer held back, so that it comes after the last.
  await page.evaluate(async (call) => {
    // The page's own copy: after an edit Vite serves the module under another address.
    const address = performance.getEntriesByType('resource').map((e) => e.name).find((name) => /\/services\/api\.ts/.test(name));
    const { default: api } = await import(address);
    const ask = api[call];
    window.__asked = [];
    window.__hold = false;
    api[call] = async (...args) => {
      const held = window.__hold;
      window.__hold = false;
      window.__asked.push(args[1]?.search ?? '');
      const answer = await ask(...args);
      if (held) await new Promise((done) => { setTimeout(done, 2500); });
      return answer;
    };
  }, list);

  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setCPUThrottlingRate', { rate: slow });
  await field.focus();
  /** From now to the picture after `value` is typed in the field. */
  const type = (value) => page.evaluate(async (text) => {
    const from = performance.now();
    window.__from = from;
    const input = document.activeElement;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((done) => { requestAnimationFrame(() => { setTimeout(done, 0); }); });
    return performance.now() - from;
  }, value);
  /** Waits until the page has been free for 700 ms (a list still being worked out leaves it no time); from the last letter to the last list drawn. */
  const settled = () => page.evaluate(() => new Promise((done) => {
    let since = performance.now();
    const look = () => {
      const asked = performance.now();
      requestIdleCallback(() => {
        const now = performance.now();
        if (now - asked > 100) since = now;
        if (now - since > 700) done(Math.max(0, window.__drawn - (window.__from ?? window.__drawn)));
        else setTimeout(look, 20);
      });
    };
    look();
  }));
  const rowsFrom = async (act) => {
    await page.evaluate(() => { window.__rows = 0; });
    const result = await act();
    return [result, await page.evaluate(() => window.__rows)];
  };

  await settled();
  const keys = [];
  const [listed, rows] = await rowsFrom(async () => {
    for (let n = 1; n <= word.length; n++) {
      keys.push(await type(word.slice(0, n)));
      if (n < word.length) await page.waitForTimeout(150);
    }
    return settled();
  });
  const requests = await page.evaluate(() => window.__asked.length);
  // Nothing found, then the whole list.
  await type('zzzz');
  await settled();
  const [draw, whole] = await rowsFrom(async () => { await type(''); return settled(); });

  // The older answer after the newer: 'zzzz' finds nothing, '' everything.
  let late = 'none';
  if (requests > 0) {
    await page.evaluate(() => { window.__hold = true; });
    await type('zzzz');
    await page.waitForTimeout(700);
    await type('');
    await page.waitForTimeout(3000);
    late = (await page.locator(at).count()) === 0 ? 'replaces the newer' : 'dropped';
  }
  results.push({ tab, 'key ms': Math.round(middle(keys)), 'word ms': Math.round(listed), rows, 'draw ms': Math.round(draw), 'rows drawn': whole, requests, late });
  await page.close();
}
await browser.close();
if (process.argv.includes('--json')) console.log(JSON.stringify(results));
else console.table(results);
