// Added for Mistwarden on 2027-01-01.
/**
 * What a panel at the table keeps while another tab shows. The panels not shown are put aside with content-visibility
 * (index.css .panel-away), which each browser engine does in its own way: the place a list was scrolled to, typed text,
 * the newest message in sight, and no press caught by a panel that is not there.
 */

import { test, expect, type Page } from '@playwright/test';
import { ADMIN } from './instance';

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
