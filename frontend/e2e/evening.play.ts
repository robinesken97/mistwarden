// Added for Mistwarden on 2027-01-02.
/**
 * A whole evening through the screens: one DM and four players, each in a browser of their own, Bo on a phone, Cy with a
 * sheet typed in by hand and real dice. From an empty server to a player who leaves and comes back.
 *
 * It presses what people press. The API is only read, to hold the pages against what the server has stored. Dice are the
 * server's, so a step asks for what must follow from a roll and never for the roll itself.
 *
 * Takes some three minutes and an instance that was never set up, so it runs by hand: E2E_EVENING=1 (playwright.config.ts).
 */

import { test, expect, devices, type Browser, type Locator, type Page } from '@playwright/test';
import { BASE_URL, SETUP_TOKEN } from './instance';

const PASSWORD = 'Evening-Test-Passw0rd!';
const CAMPAIGN = 'The Long Evening';
type Name = 'gm' | 'ada' | 'bo' | 'cy' | 'di';
const HERO = { ada: 'Aelin', bo: 'Borin', cy: 'Corin', di: 'Dillo' } as const;
const PLAYERS = Object.keys(HERO) as Array<keyof typeof HERO>;

const pages = {} as Record<Name, Page>;
/** What a console or an answer said that it should not, by page. */
const faults: string[] = [];
/** Answers that belong to the evening: nobody is signed in yet, or the setup is not done. */
const EXPECTED = /\b(401|403) GET \/api\/auth\/|Failed to load resource|System setup must be completed|WebSocket connection to|\[Socket\] Connection error/;

async function sit(browser: Browser, name: Name): Promise<void> {
  const context = await browser.newContext({ baseURL: BASE_URL, reducedMotion: 'reduce', ...(name === 'bo' ? devices['Pixel 7'] : { viewport: { width: 1440, height: 900 } }) });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  const note = (text: string) => { if (!EXPECTED.test(text)) faults.push(`${name}: ${text.slice(0, 300)}`); };
  page.on('pageerror', (error) => note(String(error)));
  page.on('console', (message) => { if (message.type() === 'error') note(message.text()); });
  page.on('response', (response) => { if (response.status() >= 400) note(`${response.status()} ${response.request().method()} ${new URL(response.url()).pathname}`); });
  pages[name] = page;
}

// ── What is stored ──

interface Sheet { name: string; id: string; data: { hp: { current: number; maximum: number }; level: number; armorClass: number; conditions?: string[]; deathSaves: { successes: number; failures: number }; concentration?: { spell: string } | null; spellcasting?: { slots: Record<string, { total: number; expended: number }> }; inventory: Array<{ name: string; quantity: number }> } }
const campaignId = () => /campaigns\/([0-9a-f-]{36})/.exec(pages.gm.url())![1];
const read = async <T>(path: string): Promise<T> => {
  const answer = await pages.gm.request.get(path);
  expect(answer.status(), path).toBe(200);
  return (await answer.json()) as T;
};
const ids: Partial<Record<keyof typeof HERO, string>> = {};
async function sheet(player: keyof typeof HERO): Promise<Sheet['data']> {
  if (!ids[player]) {
    const { roster } = await read<{ roster: Array<{ characters: Array<{ id: string; name: string }> }> }>(`/api/campaigns/${campaignId()}/characters`);
    ids[player] = roster.flatMap((m) => m.characters).find((c) => c.name === HERO[player])!.id;
  }
  return (await read<{ character: Sheet }>(`/api/characters/${ids[player]}`)).character.data;
}
const hitPoints = async (player: keyof typeof HERO) => (await sheet(player)).hp.current;

// ── What people press ──

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
/** A tab beside the table, or at a phone's foot. A press on the open one would fold it. */
async function openTab(page: Page, name: string): Promise<void> {
  const tab = page.getByRole('tab', { name: new RegExp(`^${name}|^.\\n?${name}`) }).first();
  if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
}
async function sheetTab(page: Page, name: 'sheet' | 'inventory' | 'spells' | 'effects'): Promise<void> {
  await openTab(page, 'Sheet');
  await page.locator(`[data-tour="sheet-tab-${name}"]`).click();
}
/** Where a square stands on the screen; its row is counted from the map's foot, as the server stores it. The map is one canvas, so its pan and zoom are read from the component that draws it. */
async function place(page: Page, column: number, row: number): Promise<[number, number]> {
  const at = await page.evaluate(([x, y]) => {
    type Fiber = { return: Fiber | null; memoizedState: unknown };
    type Hook = { memoizedState: unknown; next: Hook | null };
    const canvas = document.querySelector('[role="application"][aria-label="Map"]')!;
    const own = canvas as unknown as Record<string, Fiber>;
    const box = canvas.getBoundingClientRect();
    const [square, rows] = [70, 20];
    for (let fiber: Fiber | null = own[Object.keys(own).find((key) => key.startsWith('__reactFiber'))!]; fiber; fiber = fiber.return) {
      for (let hook = fiber.memoizedState as Hook | null; hook && typeof hook === 'object' && 'next' in hook; hook = hook.next) {
        const view = (hook.memoizedState as { current?: { zoom?: number; pan?: { x: number; y: number } } } | null)?.current;
        if (typeof view?.zoom === 'number' && view.pan) return [box.x + view.pan.x + (x + 0.5) * square * view.zoom, box.y + view.pan.y + (rows - y - 0.5) * square * view.zoom] as [number, number];
      }
    }
    return null;
  }, [column, row] as const);
  expect(at, 'the map has a view').not.toBeNull();
  return at!;
}
interface Placed { name: string; position: { x: number; y: number }; size: { width: number }; conditions?: string[]; hp?: { current: number } | null }
const sceneId = async () => {
  const answer = await read<{ currentMapId?: string; campaign?: { currentMapId: string } }>(`/api/campaigns/${campaignId()}`);
  return (answer.campaign ?? answer).currentMapId!;
};
async function tokenOf(name: string): Promise<Placed> {
  const { map } = await read<{ map: { tokens: Placed[] } }>(`/api/campaigns/${campaignId()}/maps/${await sceneId()}`);
  return map.tokens.find((t) => t.name === name)!;
}
/** A token dragged onto a square, by the DM or its player. */
async function drag(page: Page, name: string, x: number, y: number): Promise<void> {
  const { position, size } = await tokenOf(name);
  const middle = (size.width - 1) / 2;
  await button(page, 'Fit map').click();
  await page.waitForTimeout(400);
  await page.mouse.move(...(await place(page, position.x + middle, position.y + middle)));
  await page.mouse.down();
  await page.mouse.move(...(await place(page, x + middle, y + middle)), { steps: 12 });
  await page.mouse.up();
  await expect.poll(async () => (await tokenOf(name)).position, { message: `${name} stands on ${x}, ${y}` }).toEqual({ x, y });
}
async function pick(page: Page, label: string | RegExp, option: RegExp): Promise<void> {
  await page.getByRole('combobox', { name: label }).first().click();
  await page.getByRole('option', { name: option }).first().click();
}
async function trackerMenu(item: RegExp): Promise<void> {
  await openTab(pages.gm, 'Initiative');
  await pages.gm.getByRole('region', { name: 'Initiative' }).getByRole('button', { name: 'More', exact: true }).last().click();
  await pages.gm.getByRole('menuitem', { name: item }).click();
}
/** A press on a card of the stack or a list. One that only just came or moved holds presses back for half a second (stackSettle). */
async function onCard(what: Locator): Promise<void> {
  await what.waitFor();
  await what.page().waitForTimeout(700);
  await what.click();
}
/** The DM accepts what waits. The card then folds into the "Undo" line, or stays with its own **Done**. */
async function accept(): Promise<void> {
  const { gm } = pages;
  const apply = button(gm, /^Apply (?!again)/);
  await onCard(apply.first());
  await expect(apply).toHaveCount(0);
  await putAway();
}
async function putAway(): Promise<void> {
  const done = button(pages.gm, 'Done');
  for (let left = await done.count(); left > 0; left--) await onCard(done.last());
}
const turnOf = (who: string) => expect(pages.gm.getByText(`${who}’s turn`, { exact: true })).toBeVisible();
/** On to a creature's turn, by the DM's button. */
async function nextUntil(who: string): Promise<void> {
  const { gm } = pages;
  await openTab(gm, 'Initiative');
  for (let i = 0; i < 12 && !(await gm.getByText(`${who}’s turn`, { exact: true }).isVisible()); i++) {
    const before = await gm.getByText(/’s turn$/).last().innerText();
    await button(gm, 'Next turn').click();
    await expect(gm.getByText(before, { exact: true })).toHaveCount(0);
  }
  await turnOf(who);
}
/** The target in the turn order: as good as a press on the map, and it does not hang on where the map stands. */
const aimAt = (page: Page, name: string) => page.getByRole('tabpanel').getByRole('button', { name, exact: true }).first().click();
/** The slot to cast with. */
async function slotLevel(page: Page, level: RegExp): Promise<void> {
  const row = page.getByRole('menuitem', { name: level });
  await onCard(row);
  await expect(row).toHaveCount(0);
}
async function ruleSet(name: 'Digital' | 'Hybrid' | 'Table'): Promise<void> {
  const { gm } = pages;
  await button(gm, 'Campaign settings').click();
  await gm.getByRole('tab', { name: 'Rules' }).click();
  await gm.getByRole('radio', { name, exact: true }).click();
  await expect(gm.getByText(`${name} is set.`)).toBeVisible();
  await gm.keyboard.press('Escape');
}
async function fight(creatures: string[]): Promise<void> {
  const { gm } = pages;
  await openTab(gm, 'Initiative');
  await button(gm, 'Add combatant').click();
  const list = gm.getByRole('dialog', { name: 'Add combatant' });
  for (const name of [...PLAYERS.map((p) => HERO[p]), ...creatures]) {
    const row = list.getByRole('button', { name: new RegExp(`^${name}`) }).first();
    await row.click();
    await expect(row.getByRole('img', { name: 'In the order' })).toBeVisible();
  }
  await list.getByRole('button', { name: 'Done' }).click();
  await trackerMenu(/^Roll for all creatures/);
  for (const player of PLAYERS) {
    const page = pages[player];
    await openTab(page, 'Initiative');
    await button(page, new RegExp(`initiative.*${HERO[player]}`)).first().click();
    if (player === 'cy') {
      await page.getByRole('textbox', { name: 'Total rolled' }).fill('15');
      await button(page, 'Done').click();
    }
  }
  await expect(button(gm, /^Roll initiative for/)).toHaveCount(0);
  await button(gm, 'Start combat').click();
  await gm.getByRole('dialog').getByRole('button', { name: 'Start combat' }).dblclick();
  await expect(gm.getByRole('heading', { name: 'Round 1' })).toBeVisible();
}
async function endFight(): Promise<void> {
  await trackerMenu(/^End combat/);
  await pages.gm.getByRole('dialog').getByRole('button', { name: 'End combat' }).click();
  await expect(pages.gm.getByText('No combatants yet.', { exact: false })).toBeVisible();
}

// ── The evening ──

test.describe.configure({ mode: 'serial' });
test.setTimeout(120_000);

test.beforeAll(async ({ browser }) => {
  for (const name of ['gm', ...PLAYERS] as Name[]) await sit(browser, name);
});
/** What everyone saw when a step failed. */
test.afterEach(async ({ browserName: _ }, info) => {
  if (info.status === info.expectedStatus) return;
  for (const [name, page] of Object.entries(pages)) await page.screenshot({ path: info.outputPath(`${name}.png`) }).catch(() => undefined);
});
test.afterAll(async () => { for (const page of Object.values(pages)) await page.context().close(); });

test('an empty server: the first administrator, a campaign, the invitation link', async () => {
  const { gm } = pages;
  await gm.goto('/');
  await expect(gm, 'the evening needs an instance that was never set up').toHaveURL(/\/setup$/);
  await button(gm, 'Next').click();
  await gm.getByLabel('Setup token').fill(SETUP_TOKEN);
  await gm.getByLabel('Display name').fill('Mira');
  await gm.getByLabel('Email').fill('mira@example.com');
  await gm.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await gm.getByLabel('Confirm password').fill(PASSWORD);
  await button(gm, 'Next').click();
  await button(gm, 'Next').click();
  await button(gm, 'Complete setup').click();
  await expect(gm).toHaveURL(/\/dashboard$/);

  await button(gm, 'Create campaign').first().click();
  const made = gm.getByRole('dialog', { name: 'Create campaign' });
  await made.getByLabel('Campaign name').fill(CAMPAIGN);
  await made.getByRole('button', { name: 'Create campaign' }).click();
  await button(gm, `Open ${CAMPAIGN}`).click();
  // The server fetches the SRD by itself once it is set up. Nothing can be built before.
  await expect.poll(async () => {
    const counts = await Promise.all(['spells', 'items', 'creatures'].map(async (what) => {
      const answer = await gm.request.get(`/api/campaigns/${campaignId()}/${what}`);
      return answer.ok() ? (await answer.text()).length : 0;
    }));
    return Math.min(...counts);
  }, { message: 'the SRD library is there', timeout: 100_000, intervals: [1000] }).toBeGreaterThan(20_000);

  await openTab(gm, 'Party');
  await button(gm, 'Invite player').click();
  await button(gm, 'Create link').click();
  const link = await gm.getByLabel('Link address').inputValue();

  for (const player of PLAYERS) {
    const page = pages[player];
    await page.goto(link);
    await button(page, 'Create account').click();
    await page.getByLabel('Display name').fill(player[0].toUpperCase() + player.slice(1));
    await page.getByLabel('Email').fill(`${player}@example.com`);
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await page.getByLabel('Confirm password').fill(PASSWORD);
    await button(page, 'Create account and join').click();
    await expect(page.getByRole('heading', { name: 'Almost there' })).toBeVisible();
  }

  await gm.goto('/dashboard');
  await button(gm, 'Go to Admin Panel. 4 accounts wait for approval.').click();
  await gm.getByRole('tab', { name: /^Users/ }).click();
  for (let left = PLAYERS.length; left > 0; left--) {
    await expect(button(gm, 'Approve')).toHaveCount(left);
    await button(gm, 'Approve').first().click();
  }
  await expect(button(gm, 'Approve')).toHaveCount(0);

  for (const player of PLAYERS) {
    const page = pages[player];
    await page.getByRole('link', { name: 'Back to sign in' }).click();
    await page.getByLabel('Email').fill(`${player}@example.com`);
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await button(page, 'Sign in').click();
    await button(page, `View the invitation to ${CAMPAIGN}`).click();
    await button(page, /^Accept and create/).click();
    await expect(page.getByRole('dialog', { name: 'New character' })).toBeVisible();
  }
});

interface Build { race: RegExp; cls: RegExp; level: number; sub: RegExp; best: string; asi: string; skills: string[]; spells: string[]; cantrip?: string }
async function build(player: 'ada' | 'bo' | 'di', is: Build): Promise<void> {
  const page = pages[player];
  const next = () => button(page, /^Next:/).click();
  await button(page, "Let's go").click();
  await button(page, is.race).first().click();
  await next();
  await button(page, is.cls).first().click();
  for (let level = 1; level < is.level; level++) await button(page, 'Raise starting level').click();
  await pick(page, 'Subclass', is.sub);
  await next();
  await button(page, /^Acolyte/).first().click();
  await next();
  await pick(page, `${is.best} score`, /^15/);
  await button(page, `Level 4: +2 to ${is.asi}`).click();
  await next();
  for (const skill of is.skills) await button(page, new RegExp(`^${skill}`)).first().click();
  await next();
  await next();
  if (is.cantrip) {
    await button(page, 'Choose a cantrip').click();
    await button(page, `Choose ${is.cantrip}`).click();
    await button(page, 'Done').click();
  }
  if (is.spells.length > 0) {
    await button(page, 'From the Spell Library').click();
    for (const spell of is.spells) await button(page, `Add ${spell}`).click();
    await button(page, 'Done').click();
  }
  await next();
  await page.getByLabel('Name', { exact: true }).fill(HERO[player]);
  await button(page, 'Create character').last().click();
  await expect(page.getByRole('heading', { name: HERO[player] })).toBeVisible();
}

test('three characters from the builder, one of them on a phone', async () => {
  await build('ada', { race: /^Elf DEX/, cls: /^Wizard d6/, level: 5, sub: /Evocation/, best: 'Intelligence', asi: 'intelligence', skills: ['Arcana', 'Investigation'], cantrip: 'Shocking Grasp', spells: ['Fire Bolt', 'Light', 'Ray of Frost', 'Mage Hand', 'Magic Missile', 'Shield', 'Mage Armor', 'Misty Step', 'Fireball'] });
  await build('bo', { race: /^Dwarf CON/, cls: /^Cleric d8/, level: 5, sub: /Life/, best: 'Wisdom', asi: 'wisdom', skills: ['Medicine', 'Persuasion'], spells: ['Sacred Flame', 'Healing Word', 'Guiding Bolt'] });
  await build('di', { race: /^Halfling DEX/, cls: /^Rogue d8/, level: 4, sub: /Thief/, best: 'Dexterity', asi: 'dexterity', skills: ['Stealth', 'Acrobatics', 'Perception', 'Sleight of Hand'], spells: [] });
});

test('a character from paper, typed in by hand, with the numbers that follow from it', async () => {
  const { cy } = pages;
  await cy.getByRole('radio', { name: /^Blank sheet/ }).click();
  await button(cy, "Let's go").click();
  await cy.getByLabel('Character name').fill(HERO.cy);
  await button(cy, 'Create character').last().click();
  await button(cy, 'Sheet menu').click();
  await cy.getByRole('menuitem', { name: 'Edit', exact: true }).click();
  await button(cy, 'All fields').click();
  await cy.getByLabel('Level', { exact: true }).fill('5');
  await button(cy, 'Abilities').first().click();
  for (const [ability, score] of [['Strength', 18], ['Dexterity', 14], ['Constitution', 16]] as const) {
    await button(cy, new RegExp(`^${ability} 10`)).click();
    for (let at = 10; at < score; at++) await button(cy, 'Base raise').click();
  }
  await button(cy, 'Save').click();
  await expect(cy.getByRole('dialog')).toHaveCount(0);
  // Unarmored: 10 + Dexterity. Nobody typed an Armor Class.
  await expect(button(cy, 'AC 12')).toBeVisible();

  // d10 and +3: 13, then four times 6 + 3. Nobody typed hit points either.
  await expect(button(cy, 'Hit points 49, of 49')).toBeVisible();

  await cy.getByRole('tab', { name: 'Inventory' }).click();
  await button(cy, 'Add item').click();
  for (const item of ['Chain mail', 'Shield', 'Longsword', 'Potion of Healing']) {
    await cy.getByRole('searchbox', { name: 'Search items' }).fill(item);
    await button(cy, `Add ${item}`).first().click();
  }
  await button(cy, 'Done').click();
  for (const [item, place] of [['Chain mail', /^Worn/], ['Shield', /^Off hand/], ['Longsword', /^Main hand$/]] as const) {
    await cy.getByRole('tabpanel').getByRole('button', { name: item, exact: true }).click();
    await pick(cy, `Place of ${item}`, place);
  }
  await expect(button(cy, 'AC 18')).toBeVisible();
  await button(cy, 'Sheet menu').click();
  await cy.getByRole('menuitemcheckbox', { name: 'Roll real dice' }).click();
  await cy.keyboard.press('Escape');
});

test('the road: a route on the travel map, an encounter on the way, its scene', async () => {
  const { gm } = pages;
  for (const player of PLAYERS) {
    await button(pages[player], 'Back to the table').click();
    await expect(pages[player]).toHaveURL(/\/campaigns\//);
  }
  await gm.goto('/dashboard');
  await button(gm, `Open ${CAMPAIGN}`).click();
  await openTab(gm, 'Library');
  await gm.getByRole('tab', { name: 'Tables' }).click();
  const chooser = gm.waitForEvent('filechooser');
  await button(gm, 'Import a table').click();
  await (await chooser).setFiles({ name: 'encounters.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ name: 'Random encounters', die: 'd6', rows: [{ from: 1, to: 6, text: 'Goblins lie in wait', gives: { creatures: [{ name: 'Goblin', count: 2 }] } }] })) });
  await expect(gm.getByText('Added Random encounters.')).toBeVisible();

  await openTab(gm, 'Scenes');
  for (const [name, miles] of [['Cave', false], ['The North Road', true]] as const) {
    await button(gm, 'New scene').click();
    await gm.getByRole('menuitem', { name: /^New scene/ }).click();
    const made = gm.getByRole('dialog').last();
    await made.getByRole('radio', { name: 'Draw a map' }).click();
    await made.getByLabel('Name', { exact: true }).fill(name);
    if (miles) {
      await made.getByRole('radio', { name: 'Miles' }).click();
      await made.getByLabel('Miles per square').fill('2');
    }
    await made.getByRole('button', { name: 'Create', exact: true }).click();
    await expect(gm.getByRole('dialog')).toHaveCount(0);
    await button(gm, 'Done painting').click();
    await expect(button(gm, 'Done painting')).toHaveCount(0);
    await openTab(gm, 'Scenes');
  }
  await button(gm, 'Show to players: The North Road').click();
  await button(gm, 'Start session').click();

  const travel = gm.getByRole('region', { name: 'Travel', exact: true });
  await expect(travel).toBeVisible();
  // The party stands in the middle of the map; ten squares to the right of it the way ends.
  await gm.getByRole('button', { name: 'Fit map' }).click();
  const from = await place(gm, 10, 10);
  const to = await place(gm, 18, 10);
  await gm.mouse.move(...from);
  await gm.mouse.down();
  await gm.mouse.move(...to, { steps: 16 });
  await gm.mouse.up();
  await travel.getByRole('button', { name: 'Travel', exact: true }).click();
  await expect(travel.getByText('Goblins lie in wait')).toBeVisible();
  await travel.getByRole('button', { name: /^Fight/ }).click();
  await button(gm, 'Bring everyone here').click();
  await expect(gm.getByText('2 creatures are hidden.', { exact: false })).toBeVisible();
});

/** The DM's creature strikes until something lands; the dice decide how often. Its stat block is open. */
async function strikeUntilHit(creature: string, target: keyof typeof HERO): Promise<void> {
  const { gm } = pages;
  await nextUntil(creature);
  const before = await hitPoints(target);
  for (let i = 0; i < 20 && (await hitPoints(target)) === before; i++) {
    // A card in the stack folds the stat block.
    const whole = button(gm, new RegExp(`^Show the whole head of ${creature}`));
    if (await whole.count()) await whole.click();
    await button(gm, /^To hit/).first().click();
    await aimAt(gm, HERO[target]);
    await gm.waitForTimeout(1500);
    // A player with a reaction to the hit (the wizard's Shield) is asked first, and lets it pass.
    const skip = button(pages[target], 'Skip');
    if (await skip.count()) { await onCard(skip.last()); await gm.waitForTimeout(1500); }
    for (const name of [/^Apply \d/, 'Done'] as const) if (await button(gm, name).count()) await onCard(button(gm, name).last());
  }
  expect(await hitPoints(target), `${creature} landed a blow`).toBeLessThan(before);
}
/** Cy's Longsword with real dice: what the d20 and, after a hit, the d8 show. */
async function swing(target: string, d20: string, d8?: string): Promise<void> {
  const { cy } = pages;
  await sheetTab(cy, 'sheet');
  await button(cy, /^Roll Longsword: to hit/).click();
  await cy.mouse.click(...(await aimed(cy, target)));
  await cy.getByRole('textbox', { name: /^Your d20/ }).fill(d20);
  await cy.keyboard.press('Enter');
  if (d8 === undefined) return;
  await cy.getByRole('textbox', { name: /^Your 1d8/ }).fill(d8);
  await button(cy, 'Deal damage').click();
}
async function aimed(page: Page, name: string): Promise<[number, number]> {
  const { position, size } = await tokenOf(name);
  return place(page, position.x + (size.width - 1) / 2, position.y + (size.width - 1) / 2);
}

test('everything automatic: paper dice, a reload in the middle of a card, the line lost, two windows, a creature at 0', async () => {
  const { gm, cy, bo, ada } = pages;
  await ruleSet('Digital');
  await openTab(gm, 'Library');
  await gm.getByRole('tab', { name: /^Creatures/ }).click();
  await gm.getByRole('switch', { name: 'Hidden' }).click();
  await gm.getByRole('searchbox', { name: 'Search creatures' }).fill('Ogre');
  await button(gm, 'Ogre').first().click();
  await button(gm, 'Place on map').click();
  await expect.poll(async () => !!(await tokenOf('Ogre'))).toBe(true);
  await drag(gm, 'Ogre', 10, 10);
  await drag(gm, HERO.cy, 9, 10);
  await drag(gm, HERO.ada, 12, 10);
  await fight(['Ogre']);
  // The goblins of the road are still hidden: no player is sent them, and the creature on the table is there.
  const { map } = await (await ada.request.get(`/api/campaigns/${campaignId()}/maps/${await sceneId()}`)).json() as { map: { tokens: Placed[] } };
  expect(map.tokens.map((t) => t.name).sort()).toEqual([...Object.values(HERO), 'Ogre'].sort());

  await nextUntil(HERO.cy);
  await button(cy, 'Fit map').click();
  await swing('Ogre', '12');
  await cy.reload();
  await expect(cy.getByRole('textbox', { name: /^Your 1d8/ }), 'the question for the damage is there again').toBeVisible();
  await cy.getByRole('textbox', { name: /^Your 1d8/ }).fill('5');
  await button(cy, 'Deal damage').dblclick();
  await accept();
  expect((await tokenOf('Ogre')).hp!.current, '59 less 5 + 4, once').toBe(50);

  const second = await gm.context().newPage();
  await second.goto(gm.url());
  await openTab(second, 'Initiative');
  const turn = (page: Page) => page.getByText(/’s turn$/).last();
  const before = await turn(gm).innerText();
  await expect(turn(second)).toHaveText(before);
  const order = await gm.getByRole('tabpanel').getByRole('button', { name: /^Initiative for/ }).evaluateAll((all) => all.map((b) => /for (.*): /.exec(b.getAttribute('aria-label')!)![1]));
  // Both at one moment of the clock: a window that has the new turn already would rightly go on to the one after.
  const moment = Date.now() + 1000;
  await Promise.all([gm, second].map((page) => button(page, 'Next turn').evaluate((b: HTMLElement, when) => new Promise<void>((done) => { setTimeout(() => { b.click(); done(); }, when - Date.now()); }), moment)));
  const following = `${order[(order.indexOf(before.replace('’s turn', '')) + 1) % order.length]}’s turn`;
  await expect(turn(gm), 'two presses at once are one turn').toHaveText(following);
  await expect(turn(second)).toHaveText(following);
  await second.close();

  // To 0 by the DM's hand, then a death save of 1 with real dice, then back up by the phone.
  await nextUntil(HERO.cy);
  await openTab(gm, 'Party');
  await button(gm, /hit points of Corin/).click();
  await gm.getByRole('textbox', { name: /Corin/ }).fill('49');
  await button(gm, 'Damage').first().click();
  const deal = button(gm, /^Deal/);
  if (await deal.isVisible().catch(() => false)) await deal.click();
  await expect.poll(() => hitPoints('cy')).toBe(0);
  await nextUntil(HERO.ada);
  await nextUntil(HERO.cy);
  await cy.context().setOffline(true);
  await expect(cy.getByText('Disconnected')).toBeVisible();
  await cy.context().setOffline(false);
  await expect(cy.getByText('Live')).toBeVisible();
  await sheetTab(cy, 'sheet');
  await cy.getByPlaceholder('d20').fill('1');
  await button(cy, 'I rolled it').click();
  await expect.poll(async () => (await sheet('cy')).deathSaves.failures, { message: 'a 1 is two failures' }).toBe(2);

  await nextUntil(HERO.bo);
  await sheetTab(bo, 'spells');
  await button(bo, 'Cast Healing Word').click();
  await slotLevel(bo, /^1st level/);
  // The phone's map brings the cleric and whoever the spell reaches into view by itself.
  await bo.waitForTimeout(900);
  await bo.touchscreen.tap(...(await aimed(bo, HERO.cy)));
  await accept();
  expect(await hitPoints('cy')).toBeGreaterThan(0);
  const risen = await sheet('cy');
  expect(risen.deathSaves).toMatchObject({ successes: 0, failures: 0 });
  expect((await sheet('bo')).spellcasting!.slots['1'].expended).toBe(1);
});

test('the DM takes a blow back, in one window and the other', async () => {
  const { gm } = pages;
  await nextUntil('Ogre');
  await gm.mouse.click(...(await aimed(gm, 'Ogre')));
  const whole = button(gm, /^Show the whole head of Ogre/);
  if (await whole.count()) await whole.click();
  const before = await hitPoints('ada');
  await strikeUntilHit('Ogre', 'ada');
  const after = await hitPoints('ada');
  const undo = button(gm, /^Undo (one of|Attack)/);
  await undo.click();
  await onCard(button(gm, 'Undo').last());
  await expect.poll(() => hitPoints('ada')).toBe(before);
  await onCard(button(gm, 'Apply again').last());
  await expect.poll(() => hitPoints('ada')).toBe(after);
  await onCard(button(gm, 'Done').last());
  // The X of a folded stat block closes it.
  await openTab(gm, 'Initiative');
  const close = button(gm, 'Close');
  for (let left = await close.count(); left > 0; left--) await onCard(close.last());
  await expect(whole).toHaveCount(0);
  await endFight();
});

test('a potion, a check for everyone, a short and a long rest', async () => {
  const { gm, ada, bo, cy, di } = pages;
  await sheetTab(cy, 'inventory');
  await button(cy, 'Potion of Healing').click();
  const before = await hitPoints('cy');
  await button(cy, 'Drink Potion of Healing').click();
  await cy.getByRole('textbox', { name: 'Total rolled' }).fill('5');
  await button(cy, 'Done').dblclick();
  await expect.poll(() => hitPoints('cy'), { message: '5 and the potion\'s 2, once' }).toBe(before + 7);
  expect((await sheet('cy')).inventory.some((i) => i.name === 'Potion of Healing')).toBe(false);

  await trackerMenu(/^Ask for a check/);
  await gm.getByRole('textbox', { name: 'DC' }).fill('10');
  await button(gm, 'Ask').click();
  for (const page of [ada, bo, di]) await onCard(button(page, 'Roll').last());
  await cy.getByRole('textbox', { name: /otal/ }).last().fill('13');
  await onCard(button(cy, 'Use total'));
  await expect(gm.getByText('4 of 4 have rolled', { exact: false })).toBeVisible();
  await onCard(button(gm, 'Done').last());

  for (const rest of ['Short rest', 'Long rest']) {
    await openTab(gm, 'Initiative');
    await button(gm, 'Pass time').click();
    await gm.getByRole('dialog').getByRole('button', { name: new RegExp(`^${rest} Takes`) }).click();
    await gm.getByRole('dialog').getByRole('button', { name: rest, exact: true }).click();
    await expect(gm.getByRole('dialog')).toHaveCount(0);
    for (const player of PLAYERS) {
      const page = pages[player];
      await expect(page.getByText(`The party takes a ${rest.toLowerCase()}.`, { exact: false })).toBeVisible();
      await onCard(button(page, rest).last());
      await page.getByRole('dialog').getByRole('button', { name: rest, exact: true }).dblclick();
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }
  }
  for (const player of PLAYERS) await expect.poll(async () => { const { hp } = await sheet(player); return hp.maximum - hp.current; }).toBe(0);
  expect((await sheet('bo')).spellcasting!.slots['1'].expended).toBe(0);
});

test('a level up, which every list of the party shows at once', async () => {
  const { gm, di, ada } = pages;
  for (const page of [gm, ada]) await openTab(page, 'Party');
  await sheetTab(di, 'sheet');
  await button(di, 'Sheet menu').click();
  await di.getByRole('menuitem', { name: 'Level up', exact: true }).click();
  for (let i = 0; i < 5; i++) await button(di, /^Next:/).click();
  await button(di, 'Advance to level 5').dblclick();
  await expect.poll(async () => (await sheet('di')).level).toBe(5);
  for (const page of [gm, ada]) await expect(page.getByText('Rogue 5').first()).toBeVisible();
});

test('hybrid: everyone types their save against a Fireball, the DM applies it', async () => {
  const { gm, ada } = pages;
  await ruleSet('Hybrid');
  await fight(['Ogre']);
  await nextUntil(HERO.ada);
  const ogre = (await tokenOf('Ogre')).hp!.current;
  const was = { ada: await hitPoints('ada'), cy: await hitPoints('cy') };
  await sheetTab(ada, 'spells');
  await button(ada, /^\d+\/\d+ Prepared$/).click();
  const fireball = ada.getByRole('switch', { name: 'Prepare Fireball' });
  if (!(await fireball.isChecked())) await fireball.click();
  await expect(fireball).toBeChecked();
  await button(ada, 'Done').click();
  await button(ada, 'Cast Fireball').click();
  await button(ada, 'Fit map').click();
  await ada.waitForTimeout(400);
  const middle = await place(ada, 10, 10);
  await ada.mouse.move(...middle);
  await ada.mouse.click(...middle);
  // An evoker is asked first whom the spell spares (Sculpt Spells).
  await button(ada, 'Spare nobody').click();
  // Aelin and Corin stand beside the ogre.
  for (const [player, total] of [['ada', '16'], ['cy', '4']] as const) {
    await pages[player].getByRole('textbox', { name: /otal/ }).last().fill(total);
    await onCard(button(pages[player], 'Use total'));
  }
  const rest = button(gm, 'Roll the rest and go on');
  const apply = button(gm, /^Apply (?!again)/).first();
  await expect(rest.or(apply).first()).toBeVisible();
  // Gone by itself once the last save is in.
  await gm.waitForTimeout(1500);
  if (await rest.isVisible()) await rest.click();
  await accept();
  const full = was.cy - (await hitPoints('cy'));
  expect(full, '8d6').toBeGreaterThanOrEqual(8);
  expect(was.ada - (await hitPoints('ada')), 'half on a 16 against DC 15').toBe(Math.floor(full / 2));
  expect([full, Math.floor(full / 2)]).toContain(ogre - (await tokenOf('Ogre')).hp!.current);
  expect((await sheet('ada')).spellcasting!.slots['3'].expended).toBe(1);
});

test('hybrid: a spider bites, its player types the save, and the DM skips the next one', async () => {
  const { gm, cy } = pages;
  // Outside a fight nobody answers the spider's way to its place.
  await endFight();
  await openTab(gm, 'Library');
  await gm.getByRole('tab', { name: /^Creatures/ }).click();
  await gm.getByRole('searchbox', { name: 'Search creatures' }).fill('Giant Spider');
  await button(gm, 'Giant Spider').first().click();
  await button(gm, 'Place on map').click();
  await expect.poll(async () => !!(await tokenOf('Giant Spider'))).toBe(true);
  const { x, y } = (await tokenOf(HERO.cy)).position;
  await drag(gm, 'Giant Spider', x - 2, y);
  await fight(['Ogre', 'Giant Spider']);
  await nextUntil('Giant Spider');
  await gm.mouse.click(...(await aimed(gm, 'Giant Spider')));
  const asked = cy.getByRole('region', { name: 'Saving throw' });
  /** Until a bite lands and its save waits. */
  const bite = async () => {
    for (let i = 0; i < 20 && !(await asked.isVisible()); i++) {
      // The block unfolds by itself once the last card is gone.
      await gm.waitForTimeout(700);
      const whole = button(gm, /^Show the whole head of Giant Spider/);
      if (await whole.count()) await whole.click();
      await button(gm, /^To hit/).first().click();
      await aimAt(gm, HERO.cy);
      await gm.waitForTimeout(1500);
      if (!(await asked.isVisible())) await putAway();
    }
    await expect(asked).toBeVisible();
    await expect(asked).toContainText('Bite');
    await expect(asked, 'the DC stays with the DM').not.toContainText('11');
  };
  /** The DM applies it; the damage of the poison was a secret roll of theirs, which comes up in a window of its own. */
  const take = async () => {
    await onCard(button(gm, /^Apply (?!again)/).first());
    const secret = gm.getByRole('dialog', { name: 'Secret roll' });
    await gm.waitForTimeout(1500);
    if (await secret.isVisible()) await secret.getByRole('button', { name: 'Close', exact: true }).click();
    await putAway();
  };
  const before = await hitPoints('cy');
  await bite();
  await expect(gm.getByText('The hit asks Corin for a saving throw', { exact: false })).toBeVisible();
  expect(await hitPoints('cy'), 'nothing lands before the number is in').toBe(before);
  await asked.getByRole('textbox', { name: /otal/ }).fill('12');
  await onCard(button(cy, 'Use total'));
  await take();
  const bitten = await hitPoints('cy');
  expect(bitten).toBeLessThan(before);

  await bite();
  await onCard(button(gm, 'Skip the save'));
  await expect(asked).toHaveCount(0);
  await take();
  // 1d8 + 3 piercing and no poison.
  expect(bitten - (await hitPoints('cy'))).toBeLessThanOrEqual(11);
});

test('everything by hand: hit points and a fall to 0 by the DM, and nothing by itself', async () => {
  const { gm, ada } = pages;
  await ruleSet('Table');
  await nextUntil('Ogre');
  await openTab(gm, 'Party');
  await button(gm, /hit points of Aelin/).click();
  await gm.getByRole('textbox', { name: /Aelin/ }).fill('60');
  await button(gm, 'Damage').first().click();
  await expect.poll(() => hitPoints('ada')).toBe(0);
  await sheetTab(ada, 'sheet');
  await expect(button(ada, 'Stabilize')).toBeVisible();
  await expect(button(ada, 'I rolled it')).toHaveCount(0);
  expect((await sheet('ada')).deathSaves).toMatchObject({ successes: 0, failures: 0 });
  await endFight();
});

test('a player leaves and comes back with the character', async () => {
  const { gm, bo } = pages;
  await button(bo, 'More').first().click();
  await button(bo, 'Leave campaign').click();
  await bo.getByRole('dialog').getByRole('button', { name: 'Leave campaign' }).click();
  await expect(bo).toHaveURL(/\/dashboard$/);
  expect((await tokenOf(HERO.bo)).name, 'the token stays for the DM').toBe(HERO.bo);
  await openTab(gm, 'Party');
  await button(gm, 'Invite player').click();
  await button(gm, 'New link').click();
  const field = gm.getByLabel('Link address');
  await expect(field).toBeVisible();
  await bo.goto(await field.inputValue());
  await button(bo, 'Join campaign').click();
  await bo.getByRole('dialog', { name: 'Choose your character' }).getByRole('button', { name: 'Bring' }).click();
  await expect.poll(async () => (await read<{ roster: Array<{ characters: Array<{ name: string }> }> }>(`/api/campaigns/${campaignId()}/characters`)).roster.flatMap((m) => m.characters.map((c) => c.name)).sort()).toEqual(Object.values(HERO).sort());
});

test('no page had an error the whole evening', () => {
  expect(faults).toEqual([]);
});
