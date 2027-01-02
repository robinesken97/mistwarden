/**
 * The Item Library's routes: the Markdown import and its tag (an
 * administrator's), a campaign's overrides and hidden items (its GM's), what
 * each member is shown, and the GM giving a character an item. Every item
 * here is invented for the test.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Prisma } from '@prisma/client';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { getBlankCharacterTemplate } from '../../validators/game-systems';
import { GameSystem } from '../../game-systems';
import { SHEET_LINK_REFUSAL } from '../../services/itemLinks';

const app = createTestApp();
const run = randomUUID().slice(0, 8);
const tag = `itemtest-${run}`;
const users: string[] = [];
const campaigns: string[] = [];

type Agent = request.Agent;

async function signIn(role: 'ADMIN' | 'USER' = 'USER'): Promise<{ id: string; agent: Agent }> {
  const user = await createTestUser({ role, displayName: `Item ${role}` });
  users.push(user.id);
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
  return { id: user.id, agent };
}

async function campaignOf(gmId: string): Promise<string> {
  const campaign = await createTestCampaign(gmId, { gameSystem: 'FIFTH_EDITION' });
  campaigns.push(campaign.id);
  await prisma.campaignMembership.create({ data: { userId: gmId, campaignId: campaign.id, role: 'GM', characterIds: [] } });
  return campaign.id;
}

const sheet = (inventory: object[] = []) => ({
  ...(getBlankCharacterTemplate(GameSystem.FIFTH_EDITION) as Record<string, unknown>),
  characterName: 'Item Hero',
  inventory,
}) as Prisma.InputJsonObject;

async function heroOf(userId: string, campaignId: string, inventory: object[] = []) {
  const hero = await prisma.character.create({
    data: { userId, name: `Hero ${run}`, gameSystem: 'FIFTH_EDITION', campaignId, data: sheet(inventory) },
  });
  await prisma.campaignMembership.update({
    where: { userId_campaignId: { userId, campaignId } },
    data: { characterIds: { push: hero.id } },
  });
  return hero;
}

const FILE = [
  '## Marsh Gear',
  '',
  '| Item | Cost | Weight |',
  '| --- | --- | --- |',
  `| Reed rope ${run} | 2 sp | 3 lb. |`,
  '',
  `## LANTERN OF THE MOSS-KING ${run}`,
  '',
  '*Wondrous item, uncommon*',
  '',
  'It glows green over still water.',
].join('\n');

const importFile = (agent: Agent, body: Record<string, unknown>) =>
  agent.post('/api/items/import-markdown').send({ markdown: FILE, sourceTag: tag, edition: '2014', ...body });

let admin: { id: string; agent: Agent };
let gm: { id: string; agent: Agent };
let player: { id: string; agent: Agent };
let otherPlayer: { id: string; agent: Agent };
let campaignId: string;
let lanternId: string;
let ropeId: string;

beforeAll(async () => {
  admin = await signIn('ADMIN');
  gm = await signIn();
  player = await signIn();
  otherPlayer = await signIn();
  campaignId = await campaignOf(gm.id);
  for (const p of [player, otherPlayer]) {
    await prisma.campaignMembership.create({ data: { userId: p.id, campaignId, role: 'PLAYER', characterIds: [] } });
  }
  // Four sign-ins, the first of them on a machine that has yet to load everything.
}, 30000);

afterAll(async () => {
  await prisma.itemTemplate.deleteMany({ where: { OR: [{ source: `custom:${tag}` }, { name: { endsWith: run } }] } });
  await cleanupCampaigns(campaigns);
  await cleanupUsers(users);
  await prisma.$disconnect();
});

describe('the Markdown import', () => {
  it('is an administrator\'s, and a dry run writes nothing', async () => {
    expect((await importFile(gm.agent, { dryRun: true })).status).toBe(403);
    const dry = await importFile(admin.agent, { dryRun: true });
    expect(dry.status).toBe(200);
    expect(dry.body.counts).toEqual({ imported: 2, updated: 0, unchanged: 0, kept: 0, skipped: 0, errors: 0 });
    expect(await prisma.itemTemplate.count({ where: { source: `custom:${tag}` } })).toBe(0);
  });

  it('imports with no campaign, and leaves an item whose content is unchanged alone', async () => {
    const first = await importFile(admin.agent, {});
    expect(first.body.counts).toMatchObject({ imported: 2 });
    const before = await prisma.itemTemplate.findMany({ where: { source: `custom:${tag}` }, orderBy: { name: 'asc' } });
    expect(before.map((i) => [i.kind, i.campaignId, i.costCp])).toEqual([['wondrous', null, null], ['gear', null, 20]]);
    [lanternId, ropeId] = before.map((i) => i.id);

    const kept = await importFile(admin.agent, { markdown: FILE.replace('2 sp', '3 sp') });
    expect(kept.body.counts).toEqual({ imported: 0, updated: 0, unchanged: 1, kept: 1, skipped: 0, errors: 0 });
    expect((await prisma.itemTemplate.findUniqueOrThrow({ where: { id: ropeId } })).costCp).toBe(20);

    const again = await importFile(admin.agent, { markdown: FILE.replace('2 sp', '3 sp'), replaceExisting: true });
    expect(again.body.counts).toEqual({ imported: 0, updated: 1, unchanged: 1, kept: 0, skipped: 0, errors: 0 });
    const after = await prisma.itemTemplate.findMany({ where: { source: `custom:${tag}` }, orderBy: { name: 'asc' } });
    expect(after.map((i) => i.id)).toEqual(before.map((i) => i.id));
    expect(after[0].updatedAt).toEqual(before[0].updatedAt);
    expect(after[1].costCp).toBe(30);
  });

  it('keeps an imported item\'s description from a player, not from the DM', async () => {
    const asPlayer = await player.agent.get(`/api/campaigns/${campaignId}/items/${lanternId}`);
    expect(asPlayer.status).toBe(200);
    expect(asPlayer.body).toMatchObject({ kind: 'wondrous', rarity: 'uncommon', description: null });
    expect((await gm.agent.get(`/api/campaigns/${campaignId}/items/${lanternId}`)).body.description).toMatch(/^It glows green/);
  });
});

describe('items written by hand', () => {
  it('are an administrator\'s on the instance, which cannot hide one, and a DM\'s in the campaign', async () => {
    const body = { name: `Tin Whistle ${run}`, kind: 'gear', costCp: 4, hidden: true };
    expect((await gm.agent.post('/api/items').send(body)).status).toBe(403);
    const made = await admin.agent.post('/api/items').send(body);
    expect(made.status).toBe(201);
    expect(made.body).toMatchObject({ source: 'custom', campaignId: null, hidden: false });
    expect((await admin.agent.post('/api/items').send(body)).status).toBe(409);
    expect((await admin.agent.put(`/api/items/${made.body.id}`).send({ costCp: 6, hidden: true })).body).toMatchObject({ costCp: 6, hidden: false });
    expect((await admin.agent.put(`/api/items/${made.body.id}`).send({ kind: 'spoon' })).status).toBe(400);
    expect((await gm.agent.delete(`/api/items/${made.body.id}`)).status).toBe(403);
    expect((await admin.agent.delete(`/api/items/${made.body.id}`)).status).toBe(200);

    const own = await gm.agent.post(`/api/campaigns/${campaignId}/items`).send(body);
    expect(own.body).toMatchObject({ campaignId, hidden: true });
    expect((await player.agent.delete(`/api/campaigns/${campaignId}/items/${own.body.id}`)).status).toBe(403);
    expect((await gm.agent.delete(`/api/campaigns/${campaignId}/items/${own.body.id}`)).status).toBe(200);
  });
});

describe('the item editor\'s structured fields', () => {
  it('write the text fields older readers take, keep a hidden group\'s values on a change of type, and come in the list', async () => {
    const made = await gm.agent.post(`/api/campaigns/${campaignId}/items`).send({
      name: `Trident ${run}`, kind: 'weapon', rarity: 'uncommon', bonus: 1, material: 'silvered', weaponCategory: 'simple', weaponRange: 'melee',
      damageDice: '1d6', damageType: 'piercing', hands: 'versatile', versatileDie: '1d8', properties: ['Thrown'], rangeNormal: 20, rangeLong: 60,
    });
    expect(made.status).toBe(201);
    expect(made.body).toMatchObject({ subtype: 'Simple Melee Weapons', damage: '1d6 piercing', properties: ['Thrown (range 20/60)', 'Versatile (1d8)'], material: 'silvered' });
    const url = `/api/campaigns/${campaignId}/items/${made.body.id}`;
    expect((await gm.agent.put(url).send({ kind: 'wondrous' })).body).toMatchObject({ kind: 'wondrous', damageDice: '1d6', hands: 'versatile', rangeNormal: 20 });
    expect((await gm.agent.put(url).send({ rangeNormal: 60, rangeLong: 20 })).status).toBe(400);
    expect((await gm.agent.put(url).send({ material: 'gold' })).status).toBe(400);
    const listed = (await gm.agent.get(`/api/campaigns/${campaignId}/items`)).body.items as Array<{ id: string; material: string; versatileDie: string | null }>;
    expect(listed.find((i) => i.id === made.body.id)).toMatchObject({ material: 'silvered', versatileDie: '1d8' });
    expect((await gm.agent.delete(url)).status).toBe(200);
  });

  it('make a plate\'s mithral version ask no Strength and give no Stealth disadvantage', async () => {
    const made = await gm.agent.post(`/api/campaigns/${campaignId}/items`).send({
      name: `Mithral Plate ${run}`, kind: 'armor', material: 'mithral', armorCategory: 'heavy', baseAc: 18, strengthReq: 15, stealthDisadvantage: true,
    });
    expect(made.body).toMatchObject({ subtype: 'Heavy Armor', armorClass: '18', strengthReq: null, stealthDisadvantage: false });
    expect((await gm.agent.delete(`/api/campaigns/${campaignId}/items/${made.body.id}`)).status).toBe(200);
  });
});

/** The DM's Library puts the answer into its list instead of reading the whole list again (frontend ItemLibrary.tsx putInList). */
it('answers a switch with the row as the list then has it, and the description', async () => {
  // `family` comes from the name alone: no switch changes it, and the page keeps the one it has.
  const row = async (id: string) => {
    const { family: _name, ...rest } = ((await gm.agent.get(`/api/campaigns/${campaignId}/items`)).body.items as Array<{ id: string; family?: boolean }>).find((i) => i.id === id)!;
    return rest;
  };
  const made = await gm.agent.post(`/api/campaigns/${campaignId}/items/${ropeId}/override`).send({ hidden: true });
  expect(made.status).toBe(201);
  const { description: _text, ...listed } = made.body;
  expect(listed).toMatchObject({ hidden: true, baseItemId: ropeId });
  expect(listed).toEqual(expect.objectContaining(await row(made.body.id)));
  const shown = await gm.agent.put(`/api/campaigns/${campaignId}/items/${made.body.id}`).send({ hidden: false });
  expect(shown.body).toEqual(expect.objectContaining(await row(made.body.id)));
  await gm.agent.delete(`/api/campaigns/${campaignId}/items/${made.body.id}`);
});

describe('a campaign\'s override', () => {
  let overrideId: string;

  it('stands in for the instance item in the campaign: listed in its place, and read by the base\'s id', async () => {
    const made = await gm.agent.post(`/api/campaigns/${campaignId}/items/${ropeId}/override`).send({});
    expect(made.status).toBe(201);
    overrideId = made.body.id;
    expect(made.body).toMatchObject({ baseItemId: ropeId, source: `custom:${tag}`, campaignId });
    expect((await gm.agent.post(`/api/campaigns/${campaignId}/items/${ropeId}/override`).send({})).status).toBe(409);
    expect((await gm.agent.put(`/api/campaigns/${campaignId}/items/${overrideId}`).send({ costCp: 5 })).status).toBe(200);

    const list = await player.agent.get(`/api/campaigns/${campaignId}/items`);
    const ids = list.body.items.map((i: { id: string }) => i.id);
    expect(ids).toContain(overrideId);
    expect(ids).not.toContain(ropeId);
    const byBase = await player.agent.get(`/api/campaigns/${campaignId}/items/${ropeId}`);
    expect(byBase.body).toMatchObject({ id: overrideId, costCp: 5 });
  });

  it('is left, as an item of its own, when the import is deleted by its tag', async () => {
    const res = await admin.agent.delete(`/api/items/imported/${tag}`);
    expect(res.body).toMatchObject({ deleted: 2 });
    expect(await prisma.itemTemplate.findUnique({ where: { id: overrideId } })).toMatchObject({ baseItemId: null, source: `custom:${tag}`, costCp: 5 });
    // Its source is still an import's, so its text stays the GM's.
    expect((await player.agent.get(`/api/campaigns/${campaignId}/items/${overrideId}`)).body.description).toBeNull();
    await importFile(admin.agent, {});
    [lanternId, ropeId] = (await prisma.itemTemplate.findMany({ where: { source: `custom:${tag}`, campaignId: null }, orderBy: { name: 'asc' } })).map((i) => i.id);
  });
});

describe('a hidden item, and giving items', () => {
  let secretId: string;
  let hero: { id: string; updatedAt: Date };
  let otherHero: { id: string };

  beforeAll(async () => {
    const made = await gm.agent.post(`/api/campaigns/${campaignId}/items`).send({ name: `Whisper Key ${run}`, kind: 'wondrous', rarity: 'rare', hidden: true, costCp: 12_345 });
    expect(made.status).toBe(201);
    secretId = made.body.id;
    hero = await heroOf(player.id, campaignId);
    otherHero = await heroOf(otherPlayer.id, campaignId);
  });

  const sees = async (agent: Agent) => {
    const list = await agent.get(`/api/campaigns/${campaignId}/items`);
    const one = await agent.get(`/api/campaigns/${campaignId}/items/${secretId}`);
    return { listed: JSON.stringify(list.body).includes(secretId), status: one.status };
  };

  it('is the DM\'s alone until a character holds it: never in a player\'s list, item or export', async () => {
    expect(await sees(gm.agent)).toEqual({ listed: true, status: 200 });
    expect(await sees(player.agent)).toEqual({ listed: false, status: 404 });
    expect((await player.agent.get(`/api/campaigns/${campaignId}/export`)).status).toBe(403);
  });

  it('refuses a player\'s save that links to it, and a link to nothing; one to an item they see is kept', async () => {
    const put = (inventory: object[]) => player.agent.put(`/api/characters/${hero.id}`).send({ data: sheet(inventory) });
    const hidden = await put([{ name: 'Key', libraryItemId: secretId }]);
    expect(hidden.status).toBe(400);
    expect(hidden.body.message).toBe(SHEET_LINK_REFUSAL);
    expect((await put([{ name: 'Key', libraryAppliedId: randomUUID() }])).status).toBe(400);
    expect((await put([{ name: 'Lantern', libraryItemId: lanternId, libraryAppliedId: lanternId }])).status).toBe(200);
    expect((await put([])).status).toBe(200);
    hero = await prisma.character.findUniqueOrThrow({ where: { id: hero.id } });
  });

  it('refuses a player\'s save that links to another campaign\'s spell; one to a spell the campaign may use is kept', async () => {
    const elsewhere = await campaignOf(gm.id);
    const [foreign, ours] = await Promise.all([
      prisma.spellTemplate.create({ data: { name: `Far Glimmer ${run}`, level: 1, campaignId: elsewhere } }),
      prisma.spellTemplate.create({ data: { name: `Near Glimmer ${run}`, level: 1, campaignId } }),
    ]);
    const put = (spellId: string) => player.agent.put(`/api/characters/${hero.id}`).send({
      data: { ...sheet(), spellcasting: { ability: 'Intelligence', spells: [{ level: 1, name: 'Glimmer', prepared: true, ritual: false, concentration: false, librarySpellId: spellId, libraryAppliedId: spellId }] } },
    });
    const refused = await put(foreign.id);
    expect(refused.status).toBe(400);
    expect(refused.body.message).toBe(SHEET_LINK_REFUSAL);
    expect((await put(ours.id)).status).toBe(200);
    expect((await player.agent.put(`/api/characters/${hero.id}`).send({ data: sheet() })).status).toBe(200);
    hero = await prisma.character.findUniqueOrThrow({ where: { id: hero.id } });
  });

  it('drops, on a new character, links its creator cannot use, keeping the rows (a character file from elsewhere)', async () => {
    const made = await otherPlayer.agent.post('/api/characters').send({
      name: `Courier ${run}`, gameSystem: 'FIFTH_EDITION',
      data: sheet([{ name: 'Key', libraryItemId: secretId, libraryAppliedId: secretId }, { name: 'Lantern', libraryItemId: lanternId, libraryAppliedId: lanternId }]),
    });
    expect(made.status).toBe(201);
    const [key, lantern] = made.body.character.data.inventory;
    expect(key).toMatchObject({ name: 'Key' });
    expect(key).not.toHaveProperty('libraryItemId');
    expect(lantern).toMatchObject({ name: 'Lantern', libraryItemId: lanternId });
  });

  it('is given by the DM alone, to a character of the campaign, and more of it adds to the row', async () => {
    const give = (agent: Agent, characterId: string, body: object) => agent.post(`/api/campaigns/${campaignId}/characters/${characterId}/inventory`).send(body);
    expect((await give(player.agent, hero.id, { itemId: secretId, quantity: 1 })).status).toBe(403);
    expect((await give(gm.agent, randomUUID(), { itemId: secretId, quantity: 1 })).status).toBe(404);
    expect((await give(gm.agent, hero.id, { itemId: randomUUID(), quantity: 1 })).status).toBe(404);

    const first = await give(gm.agent, hero.id, { itemId: secretId, quantity: 2 });
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ added: true, quantity: 2 });
    const second = await give(gm.agent, hero.id, { itemId: secretId, quantity: 3 });
    expect(second.body).toMatchObject({ added: false, quantity: 5 });
    const stored = (await prisma.character.findUniqueOrThrow({ where: { id: hero.id } })).data as { inventory: Array<Record<string, unknown>> };
    expect(stored.inventory).toEqual([expect.objectContaining({
      name: `Whisper Key ${run}`, quantity: 5, value: 123.45, libraryItemId: secretId, libraryAppliedId: secretId, librarySyncedAt: expect.any(String),
    })]);
  });

  it('answers 409 to the save of an editor opened before the gift, since the gift moved updatedAt', async () => {
    const loadedAt = hero.updatedAt.toISOString();
    const stale = await player.agent.put(`/api/characters/${hero.id}`).send({ data: sheet([]), updatedAt: loadedAt });
    expect(stale.status).toBe(409);
    expect(stale.body.code).toBe('CHARACTER_CHANGED');
  });

  it('is shown to the holder once given, and its id still reaches no other player, not even in the holder\'s sheet', async () => {
    expect(await sees(player.agent)).toEqual({ listed: true, status: 200 });
    expect(await sees(otherPlayer.agent)).toEqual({ listed: false, status: 404 });

    const asOther = await otherPlayer.agent.get(`/api/characters/${hero.id}`);
    expect(asOther.status).toBe(200);
    expect(JSON.stringify(asOther.body)).not.toContain(secretId);
    expect(asOther.body.character.data.inventory[0]).toMatchObject({ name: `Whisper Key ${run}`, quantity: 5 });
    expect(JSON.stringify((await player.agent.get(`/api/characters/${hero.id}`)).body)).toContain(secretId);
    expect(JSON.stringify((await gm.agent.get(`/api/characters/${hero.id}`)).body)).toContain(secretId);

    // Nor can the other player link to it from their own sheet.
    const copy = await otherPlayer.agent.put(`/api/characters/${otherHero.id}`).send({ data: sheet([{ name: 'Key', libraryItemId: secretId }]) });
    expect(copy.status).toBe(400);
  });

  it('keeps the holder\'s save of a sheet that already links to it', async () => {
    const current = (await prisma.character.findUniqueOrThrow({ where: { id: hero.id } })).data as { inventory: object[] };
    expect((await player.agent.put(`/api/characters/${hero.id}`).send({ data: sheet(current.inventory) })).status).toBe(200);
  });

  it('copies an imported item\'s stats into the row, never its description, which the player may not read', async () => {
    const res = await gm.agent.post(`/api/campaigns/${campaignId}/characters/${otherHero.id}/inventory`).send({ itemId: lanternId, quantity: 1 });
    expect(res.status).toBe(200);
    const stored = (await prisma.character.findUniqueOrThrow({ where: { id: otherHero.id } })).data as { inventory: Array<Record<string, unknown>> };
    const row = stored.inventory.find((r) => r.libraryItemId === lanternId)!;
    expect(row).toMatchObject({ name: expect.stringMatching(/moss-king/i), quantity: 1 });
    expect(JSON.stringify(row)).not.toMatch(/glows/i);
    expect(JSON.stringify(res.body)).not.toMatch(/glows/i);
  });

  it('refuses a gift the sheet\'s list has no room for', async () => {
    const full = Array.from({ length: 500 }, (_, i) => ({ name: `Pebble ${i}` }));
    await prisma.character.update({ where: { id: otherHero.id }, data: { data: sheet(full) } });
    const res = await gm.agent.post(`/api/campaigns/${campaignId}/characters/${otherHero.id}/inventory`).send({ itemId: lanternId, quantity: 1 });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/at most 500/);
  });

  it('leaves the last campaign\'s links behind when a character moves to another campaign, keeping the rows', async () => {
    const traveller = await heroOf(player.id, campaignId, [
      { name: 'Key', libraryItemId: secretId, libraryAppliedId: secretId },
      { name: 'Lantern', libraryItemId: lanternId, libraryAppliedId: lanternId },
    ]);
    const elsewhere = await campaignOf(gm.id);
    await prisma.campaignMembership.create({ data: { userId: player.id, campaignId: elsewhere, role: 'PLAYER', characterIds: [] } });
    const moved = await player.agent.post(`/api/characters/${traveller.id}/assign`).send({ campaignId: elsewhere });
    expect(moved.status).toBe(200);
    const stored = (await prisma.character.findUniqueOrThrow({ where: { id: traveller.id } })).data as { inventory: Array<Record<string, unknown>> };
    expect(stored.inventory[0]).toEqual({ name: 'Key' });
    expect(stored.inventory[1]).toMatchObject({ name: 'Lantern', libraryItemId: lanternId, libraryAppliedId: lanternId });
  });
});

describe("gear a book prints as the SRD does", () => {
  it('is listed once, by the entry that says more, and both are still found by id and by source', async () => {
    const [dm, user] = [await signIn(), await signIn()];
    const campaignId = await campaignOf(dm.id);
    await prisma.campaignMembership.create({ data: { userId: user.id, campaignId, role: 'PLAYER', characterIds: [] } });
    const gear = (name: string, source: string, more: object = {}) =>
      prisma.itemTemplate.create({ data: { name: `${name} ${run}`, source, kind: 'gear', gameSystem: 'FIFTH_EDITION', costCp: 1, ...more } });
    const text = { weightLb: 1, description: 'It burns.' };
    const [srdTorch, bookTorch] = [await gear('Pine torch', 'srd', text), await gear('Pine Torch', `custom:${tag}`)];
    const [srdLamp, bookLamp] = [await gear('Clay lamp', 'srd', text), await gear('Clay lamp', `custom:${tag}`, { ...text, subtype: 'Lights' })];
    const [srdKept, keptBook] = [await gear('Tin bell', 'srd', text), await gear('Tin bell', `custom:${tag}`, { ...text, subtype: 'Bells', dmOnly: true })];
    // Two books and no SRD row; and the SRD's shorter text against a book's longer one.
    const [thin, full] = [await gear('Glass float', `custom:${tag}`), await gear('Glass float', `custom:${tag}-b`, { weightLb: 1 })];
    const [srdHook, bookHook] = [await gear('Bent hook', 'srd', text), await gear('Bent hook', `custom:${tag}`, { ...text, description: 'It burns, and it holds.' })];
    const [srdNail, bookNail] = [await gear('Long nail', 'srd', { ...text, description: 'It burns, and it holds.' }), await gear('Long nail', `custom:${tag}`, text)];
    const own = await prisma.itemTemplate.create({ data: { name: `Pine torch ${run}`, campaignId, kind: 'gear' } });

    for (const who of [dm, user]) {
      const { items } = (await who.agent.get(`/api/campaigns/${campaignId}/items`)).body as { items: Array<{ id: string; sameAs?: string }> };
      const sameAs = (id: string) => items.find((i) => i.id === id)?.sameAs ?? null;
      expect([srdTorch, bookTorch, srdLamp, bookLamp, srdKept, own].map((i) => sameAs(i.id))).toEqual([null, srdTorch.id, bookLamp.id, null, null, null]);
      expect([thin, full, srdHook, bookHook, srdNail, bookNail].map((i) => sameAs(i.id))).toEqual([full.id, null, bookHook.id, null, null, srdNail.id]);
      expect(items.some((i) => i.id === keptBook.id)).toBe(who === dm);
      expect((await who.agent.get(`/api/campaigns/${campaignId}/items/${bookTorch.id}`)).status).toBe(200);
    }
    const server = (await user.agent.get('/api/items')).body.items as Array<{ id: string; sameAs?: string }>;
    expect(server.find((i) => i.id === srdLamp.id)?.sameAs).toBe(bookLamp.id);
    await prisma.itemTemplate.deleteMany({ where: { id: { in: [srdTorch, bookTorch, srdLamp, bookLamp, srdKept, keptBook, thin, full, srdHook, bookHook, srdNail, bookNail].map((i) => i.id) } } });
  });
});

describe('gear of one name with a version of the campaign', () => {
  type Listed = { id: string; name: string; hidden: boolean; sameAs?: string };
  async function table() {
    const [dm, user] = [await signIn(), await signIn()];
    const campaignId = await campaignOf(dm.id);
    await prisma.campaignMembership.create({ data: { userId: user.id, campaignId, role: 'PLAYER', characterIds: [] } });
    const name = `Wick ${randomUUID().slice(0, 8)}`;
    const gear = (source: string, more: object = {}) => prisma.itemTemplate.create({ data: { name, source, kind: 'gear', gameSystem: 'FIFTH_EDITION', costCp: 1, weightLb: 1, ...more } });
    const list = async (who: { agent: Agent }) => ((await who.agent.get(`/api/campaigns/${campaignId}/items`)).body.items as Listed[]).filter((i) => i.name.startsWith(name));
    const change = async (id: string, body: object) => {
      const made = await dm.agent.post(`/api/campaigns/${campaignId}/items/${id}/override`).send({});
      expect((await dm.agent.put(`/api/campaigns/${campaignId}/items/${made.body.id}`).send(body)).status).toBe(200);
      return made.body.id as string;
    };
    return { dm, user, campaignId, gear, list, change, clear: () => prisma.itemTemplate.deleteMany({ where: { name: { startsWith: name }, campaignId: null } }) };
  }
  const brief = (items: Listed[]) => Object.fromEntries(items.map((i) => [i.id, i.sameAs ?? null]));

  it('stands for none as the changed version of a DM only entry, until the DM shows it', async () => {
    const t = await table();
    const srd = await t.gear('srd');
    const book = await t.gear(`custom:${tag}`, { dmOnly: true });
    const version = await t.change(book.id, { costCp: 5 });
    expect((await t.list(t.dm)).map((i) => [i.id, i.hidden, i.sameAs]).sort()).toEqual([[srd.id, false, undefined], [version, true, undefined]].sort());
    expect((await t.list(t.user)).map((i) => i.id)).toEqual([srd.id]);
    await t.dm.agent.put(`/api/campaigns/${t.campaignId}/items/${version}`).send({ hidden: false });
    expect((await t.list(t.user)).find((i) => i.id === srd.id)?.sameAs).toBe(version);
    await t.clear();
  });

  it('is the one entry with a new price, for the DM and the players', async () => {
    const t = await table();
    const [srd, book] = [await t.gear('srd', { description: 'It burns.' }), await t.gear(`custom:${tag}`)];
    const own = await t.change(srd.id, { costCp: 9 });
    for (const who of [t.dm, t.user]) expect(brief(await t.list(who))).toEqual({ [own]: null, [book.id]: own });
    await t.clear();
  });

  it('hidden, keeps every entry of the name from the players, who are not told of it, but for one they hold', async () => {
    const t = await table();
    const [srd, book] = [await t.gear('srd', { description: 'It burns.' }), await t.gear(`custom:${tag}`)];
    const own = await t.change(srd.id, { hidden: true });
    expect(brief(await t.list(t.dm))).toEqual({ [own]: null, [book.id]: own });
    expect(await t.list(t.user)).toEqual([]);
    await heroOf(t.user.id, t.campaignId, [{ name: book.name, libraryItemId: book.id }]);
    expect(brief(await t.list(t.user))).toEqual({ [book.id]: null });
    await t.clear();
  });

  it('under another name leaves the name to the rest', async () => {
    const t = await table();
    const [srd, book] = [await t.gear('srd', { description: 'It burns.' }), await t.gear(`custom:${tag}`)];
    const own = await t.change(srd.id, { name: `${srd.name} of mine`, hidden: true });
    expect(brief(await t.list(t.dm))).toEqual({ [own]: null, [book.id]: null });
    expect(brief(await t.list(t.user))).toEqual({ [book.id]: null });
    await t.clear();
  });

  it('goes by the edition the campaign prefers before the fuller entry', async () => {
    const t = await table();
    const other = `custom:${tag}-2024`;
    await prisma.librarySource.create({ data: { tag: other, edition: '2024' } });
    await prisma.campaignSource.create({ data: { campaignId: t.campaignId, tag: other, allowed: true } });
    // Both editions are allowed, and the newer print wins.
    await prisma.campaign.update({ where: { id: t.campaignId }, data: { contentPolicy: '2024-legacy-fallback' } });
    const [bare, full] = [await t.gear(other), await t.gear(`custom:${tag}`, { subtype: 'Lights', description: 'It burns.' })];
    expect(brief(await t.list(t.user))).toEqual({ [bare.id]: null, [full.id]: bare.id });
    await t.clear();
    await prisma.librarySource.delete({ where: { tag: other } });
  });
});

it('gives ammunition by the piece, more of it on the same row, and a magic arrow as one', async () => {
  const dm = await signIn();
  const campaignId = await campaignOf(dm.id);
  const hero = await heroOf(dm.id, campaignId);
  const arrows = await prisma.itemTemplate.create({ data: { name: 'Arrows (20)', campaignId, kind: 'gear', subtype: 'Ammunition', costCp: 100, weightLb: 1 } });
  const slaying = await prisma.itemTemplate.create({ data: { name: 'Arrow of Slaying', campaignId, kind: 'weapon', subtype: 'Weapon (arrow)', rarity: 'very rare' } });
  const give = (itemId: string, more: object = {}) => dm.agent.post(`/api/campaigns/${campaignId}/characters/${hero.id}/inventory`).send({ itemId, ...more });
  expect((await give(arrows.id)).body).toMatchObject({ added: true, quantity: 20 });
  expect((await give(arrows.id, { quantity: 2 })).body).toMatchObject({ added: false, quantity: 60 });
  expect((await give(arrows.id, { quantity: 1, bonus: 1 })).body).toMatchObject({ added: true, quantity: 20 });
  expect((await give(slaying.id, { baseItemId: arrows.id })).body).toMatchObject({ added: true, quantity: 1 });
  expect((await give(arrows.id, { quantity: 600 })).status).toBe(400);
  const { data } = await prisma.character.findUniqueOrThrow({ where: { id: hero.id } });
  expect((data as { inventory: object[] }).inventory).toMatchObject([
    { name: 'Arrows', quantity: 60, weight: 0.05, value: 0.05 }, { name: '+1 Arrows', quantity: 20, weight: 0.05 }, { name: 'Arrow of Slaying (Arrows)', quantity: 1 },
  ]);
});
