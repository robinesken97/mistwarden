// Added for Mistwarden on 2027-01-01.
/**
 * What a panel at the table keeps while another tab shows. The panels not shown are put aside with content-visibility
 * (index.css .panel-away), which each browser engine does in its own way: the place a list was scrolled to, typed text,
 * the newest message and the row whose turn it is in sight, and no press caught by a panel that is not there.
 */

import { test, expect, type Page } from '@playwright/test';
import { io } from 'socket.io-client';
import { ADMIN, BASE_URL } from './instance';

const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true });
/** The log's scrolling list. */
const log = (page: Page) => page.locator('#session-tabpanel-log').evaluateHandle((panel) => [...panel.querySelectorAll('*')].find((el) => /auto|scroll/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight + 100)!);

test('a tab keeps its place and its text while another shows', async ({ page }) => {
  const signedIn = await page.request.post('/api/auth/login', { data: { email: ADMIN.email, password: ADMIN.password } });
  expect(signedIn.status()).toBe(200);
  const made = await page.request.post('/api/campaigns', { data: { name: `Tabs ${Date.now()}` } });
  expect(made.status()).toBe(201);
  const body = (await made.json()) as { campaign?: { id: string }; id?: string };
  const campaignId = body.campaign?.id ?? body.id!;
  const say = async (content: string) => expect((await page.request.post(`/api/campaigns/${campaignId}/messages`, { data: { content } })).status()).toBe(201);
  for (let i = 1; i <= 24; i++) await say(`Line ${i} of a log that is longer than its panel, so that it scrolls.`);

  await page.goto(`/campaigns/${campaignId}`);
  await expect(page.locator('#session-tab-log')).toBeVisible({ timeout: 30_000 });
  test.skip((await page.locator('[role=tablist][aria-label=Panels]').getAttribute('aria-orientation')) !== 'vertical', 'The tabs stand beside their panel on the wide layout.');
  const dice = page.locator('#session-tab-log');
  if ((await dice.getAttribute('aria-selected')) !== 'true') await dice.click();
  await expect(page.getByText('Line 24 of a log')).toBeInViewport();
  const list = await log(page);

  // Read further up: the place stays.
  await list.evaluate((el) => { el.scrollTop = 200; });
  await page.waitForTimeout(200);
  await tab(page, 'Notes').click();
  await expect(page.getByText('Line 24 of a log')).not.toBeVisible();
  // A press in the panel that shows reaches it, whatever lies aside in the same place.
  await page.locator('#notes-tab-sessions').click();
  await expect(page.locator('#notes-tab-sessions')).toHaveAttribute('aria-selected', 'true');
  await page.locator('#notes-tab-mine').click();
  const search = page.locator('#session-tabpanel-notes').getByRole('searchbox').or(page.locator('#session-tabpanel-notes').getByRole('textbox')).first();
  await search.fill('half a word');
  await dice.click();
  await expect.poll(() => list.evaluate((el) => Math.round(el.scrollTop))).toBe(200);

  // Read to its end: what comes meanwhile is in sight on the way back.
  await list.evaluate((el) => { el.scrollTop = el.scrollHeight; });
  await page.waitForTimeout(200);
  await tab(page, 'Notes').click();
  await expect(search).toHaveValue('half a word');
  await say('The newest of them all.');
  await dice.click();
  await expect(page.getByText('The newest of them all.')).toBeInViewport();

  await page.request.delete(`/api/campaigns/${campaignId}`);
});

test('the row whose turn it is is in sight as Initiative opens, and a list scrolled by hand stays', async ({ page }) => {
  const signedIn = await page.request.post('/api/auth/login', { data: { email: ADMIN.email, password: ADMIN.password } });
  expect(signedIn.status()).toBe(200);
  const made = await page.request.post('/api/campaigns', { data: { name: `Turns ${Date.now()}` } });
  expect(made.status()).toBe(201);
  const body = (await made.json()) as { campaign?: { id: string }; id?: string };
  const campaignId = body.campaign?.id ?? body.id!;
  const uploaded = await page.request.post('/api/assets/upload', {
    multipart: {
      type: 'MAP', scope: 'CAMPAIGN', campaignId, name: 'field.png',
      file: { name: 'field.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR42mNk+M9Qz8DAwMDEwMDAAAAWgQIB2zRdPwAAAABJRU5ErkJggg==', 'base64') },
    },
  });
  expect(uploaded.status(), await uploaded.text()).toBe(201);
  const imageUrl = ((await uploaded.json()) as { asset: { id: string } }).asset.id;
  const map = await page.request.post(`/api/campaigns/${campaignId}/maps`, { data: { name: 'Field', imageUrl, width: 30, height: 10, gridSize: 50 } });
  expect(map.status(), await map.text()).toBe(201);
  const mapId = ((await map.json()) as { map: { id: string } }).map.id;

  await page.goto(`/campaigns/${campaignId}`);
  await expect(page.locator('#session-tab-log')).toBeVisible({ timeout: 30_000 });
  test.skip((await page.locator('[role=tablist][aria-label=Panels]').getAttribute('aria-orientation')) !== 'vertical', 'The tabs stand beside their panel on the wide layout.');

  // The fight is led from another connection of the DM's, so that this page shows another tab meanwhile.
  const origin = new URL(test.info().project.use.baseURL ?? BASE_URL).origin;
  const cookie = (await page.context().cookies()).map((c) => `${c.name}=${c.value}`).join('; ');
  const dm = io(origin, { extraHeaders: { cookie, origin }, forceNew: true });
  try {
    await new Promise<void>((joined, failed) => {
      dm.on('connect', () => dm.emit('authenticate', { campaignId }));
      dm.on('authenticated', () => joined());
      dm.on('connect_error', failed);
    });
    const rows = page.locator('#session-tabpanel-initiative [data-combatant-name]');
    for (let i = 1; i <= 24; i++) {
      const added = await page.request.post(`/api/campaigns/${campaignId}/maps/${mapId}/tokens`, {
        data: { id: crypto.randomUUID(), name: `Scout ${i}`, imageUrl: '', position: { x: i, y: 4 }, size: { width: 1, height: 1 }, layer: 'token', visible: true, controlledBy: null, rotation: 0, conditions: [], metadata: {} },
      });
      expect(added.status(), await added.text()).toBe(201);
      const tokenId = ((await added.json()) as { token: { id: string } }).token.id;
      dm.emit('initiative.add', { tokenId, mapId });
      await expect(rows).toHaveCount(i);
      dm.emit('initiative.set', { tokenId, mapId, value: 30 - i });
    }
    expect(await dm.emitWithAck('initiative.start', {})).toMatchObject({ ok: true });

    if ((await page.locator('#session-tab-log').getAttribute('aria-selected')) !== 'true') await page.locator('#session-tab-log').click();
    for (let i = 0; i < 20; i++) expect(await dm.emitWithAck('initiative.next', {})).toMatchObject({ ok: true });
    const current = page.locator('#session-tabpanel-initiative [aria-current="true"]');
    await expect(current).toContainText('Scout 21');
    await page.locator('#session-tab-initiative').click();
    await expect(current).toBeInViewport({ ratio: 1 });

    // No turn passed: the place the DM scrolled to is still there.
    const list = page.locator('[data-initiative-scroll]');
    await list.evaluate((el) => { el.scrollTop = 0; });
    await page.locator('#session-tab-log').click();
    await expect(page.locator('#session-tabpanel-initiative')).toHaveAttribute('aria-hidden', 'true');
    await page.locator('#session-tab-initiative').click();
    await expect(page.locator('#session-tabpanel-initiative')).not.toHaveAttribute('aria-hidden', 'true');
    expect(await list.evaluate((el) => el.scrollTop)).toBe(0);
  } finally {
    dm.disconnect();
  }

  await page.request.delete(`/api/campaigns/${campaignId}`);
});
