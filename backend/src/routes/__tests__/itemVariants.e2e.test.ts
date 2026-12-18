/**
 * The GM giving a magic variant from the Item Library (Mistwarden,
 * 2026-12-14, C-p12; services/itemGive.ts): a base item with a bonus ("+2
 * Chain Mail"), a generic family entry on a base, a base-dependent entry on a
 * base, and the family entries left out of the list. The family rows are
 * read by the Markdown import from SRD 5.1-shaped type lines, as the library
 * stores them; their prices are the test's own (the SRD prices no magic item).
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
import { readItemMarkdown } from '../../services/itemMarkdown';
import { fifthEditionArmorClassBreakdown } from '../../utils/rules/fifthEdition';
import { BASE_DOES_NOT_FIT, DEPENDENT_NO_BONUS, FAMILY_NEEDS_BASE, NO_BASE_HERE, NO_BONUS_HERE } from '../../services/itemGive';

const app = createTestApp();
const run = randomUUID().slice(0, 8);
const users: string[] = [];
const campaigns: string[] = [];

/** SRD 5.1's entries, as a book prints them. */
const MAGIC = [
  '## Armor, +1, +2, or +3',
  '*Armor (light, medium, or heavy), rare (+1), very rare (+2), or legendary (+3)*',
  'You have a bonus to AC while wearing this armor.',
  '',
  '## Weapon, +1, +2, or +3',
  '*Weapon (any), uncommon (+1), rare (+2), or very rare (+3)*',
  'You have a bonus to attack and damage rolls made with this magic weapon.',
  '',
  '## Shield, +1, +2, or +3',
  '*Armor (shield), uncommon (+1), rare (+2), or very rare (+3)*',
  'While holding this shield, you have a bonus to AC.',
  '',
  '## Ammunition, +1, +2, or +3',
  '*Weapon (any ammunition), uncommon (+1), rare (+2), or very rare (+3)*',
  'You have a bonus to attack and damage rolls made with this piece of magic ammunition.',
  '',
  '## Adamantine Armor',
  '*Armor (medium or heavy, but not hide), uncommon*',
  'While you are wearing it, any critical hit against you becomes a normal hit.',
].join('\n');

/** Per family: what the library charges for a variant, in copper (the test's own prices). */
const PRICE: Record<string, number> = {
  'Armor, +1, +2, or +3': 600_000, 'Weapon, +1, +2, or +3': 100_000,
  'Shield, +1, +2, or +3': 150_000, 'Ammunition, +1, +2, or +3': 5_000,
};

const MUNDANE = [
  { name: 'Chain Mail', kind: 'armor', subtype: 'Heavy armor', costCp: 7_500, weightLb: 55, armorClass: '16', strengthReq: 13, stealthDisadvantage: true },
  { name: 'Hide', kind: 'armor', subtype: 'Medium armor', costCp: 1_000, weightLb: 12, armorClass: '12 + Dex modifier (max 2)' },
  { name: 'Leather', kind: 'armor', subtype: 'Light armor', costCp: 1_000, weightLb: 10, armorClass: '11 + Dex modifier' },
  { name: 'Shield', kind: 'shield', subtype: 'Shield', costCp: 1_000, weightLb: 6, armorClass: '+2' },
  { name: 'Longsword', kind: 'weapon', subtype: 'Martial melee weapons', costCp: 1_500, weightLb: 3, damage: '1d8 slashing', properties: ['Versatile (1d10)'] },
  { name: 'Arrows (20)', kind: 'gear', subtype: 'Ammunition', costCp: 100, weightLb: 1 },
  { name: 'Rope, hempen (50 feet)', kind: 'gear', costCp: 100, weightLb: 10 },
];

let gm: request.Agent;
let player: request.Agent;
let campaignId: string;
let heroId: string;
const ids: Record<string, string> = {};

const give = (body: object) => gm.post(`/api/campaigns/${campaignId}/characters/${heroId}/inventory`).send(body);
const inventory = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: heroId } })).data as { inventory: Array<Record<string, unknown>> }).inventory;
const rowNamed = async (name: string) => (await inventory()).filter((r) => r.name === name);

beforeAll(async () => {
  const signIn = async () => {
    const user = await createTestUser({ displayName: `Variant ${run}` });
    users.push(user.id);
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
    return { id: user.id, agent };
  };
  const g = await signIn();
  const p = await signIn();
  gm = g.agent;
  player = p.agent;
  const campaign = await createTestCampaign(g.id, { gameSystem: 'FIFTH_EDITION' });
  campaigns.push(campaign.id);
  campaignId = campaign.id;
  await prisma.campaignMembership.create({ data: { userId: g.id, campaignId, role: 'GM', characterIds: [] } });
  const hero = await prisma.character.create({
    data: {
      userId: p.id, name: `Variant hero ${run}`, gameSystem: 'FIFTH_EDITION', campaignId,
      data: { ...(getBlankCharacterTemplate(GameSystem.FIFTH_EDITION) as Record<string, unknown>), characterName: 'Variant hero', inventory: [] } as Prisma.InputJsonObject,
    },
  });
  heroId = hero.id;
  await prisma.campaignMembership.create({ data: { userId: p.id, campaignId, role: 'PLAYER', characterIds: [hero.id] } });

  const read = readItemMarkdown(MAGIC);
  expect(read.map((r) => r.status)).toEqual(['item', 'item', 'item', 'item', 'item']);
  for (const row of read) {
    if (row.status !== 'item') continue;
    const made = await gm.post(`/api/campaigns/${campaignId}/items`).send({ ...row.item, costCp: PRICE[row.name] ?? null });
    expect(made.status).toBe(201);
    ids[row.name] = made.body.id;
  }
  for (const item of MUNDANE) {
    const made = await gm.post(`/api/campaigns/${campaignId}/items`).send({ gameSystem: 'FIFTH_EDITION', ...item });
    expect(made.status).toBe(201);
    ids[item.name] = made.body.id;
  }
});

afterAll(async () => {
  await cleanupCampaigns(campaigns);
  await cleanupUsers(users);
  await prisma.$disconnect();
});

describe('giving a base item with a bonus', () => {
  it('gives +2 Chain Mail: AC 18, very rare, the family\'s price, linked to Chain Mail', async () => {
    const res = await give({ itemId: ids['Chain Mail'], quantity: 1, bonus: 2 });
    expect(res.status).toBe(200);
    const [row] = await rowNamed('+2 Chain Mail');
    expect(row).toMatchObject({
      name: '+2 Chain Mail', armor: { kind: 'heavy', base: 16, bonus: 2, strengthReq: 13 }, rarity: 'very rare', value: 6000,
      weight: 55, libraryItemId: ids['Chain Mail'], libraryBonus: 2, requiresAttunement: false,
    });
    const sheet = { level: 5, stats: { strength: { score: 15 }, dexterity: { score: 14 } }, inventory: [{ ...row, equipped: true }] };
    expect(fifthEditionArmorClassBreakdown(sheet).total).toBe(18);
  });

  it('adds a second +2 Chain Mail to its row, and a plain Chain Mail to a row of its own', async () => {
    expect((await give({ itemId: ids['Chain Mail'], quantity: 1, bonus: 2 })).body.quantity).toBe(2);
    expect((await give({ itemId: ids['Chain Mail'], quantity: 1 })).body).toMatchObject({ added: true, quantity: 1 });
    expect(await rowNamed('+2 Chain Mail')).toHaveLength(1);
    const [plain] = await rowNamed('Chain Mail');
    expect(plain).toMatchObject({ value: 75, armor: { base: 16 } });
    expect(plain.libraryBonus).toBeUndefined();
    expect(plain.rarity).toBeUndefined();
  });

  it('reads a shield, a weapon and ammunition from their own families', async () => {
    expect((await give({ itemId: ids.Shield, quantity: 1, bonus: 1 })).status).toBe(200);
    expect((await give({ itemId: ids.Longsword, quantity: 1, bonus: 3 })).status).toBe(200);
    expect((await give({ itemId: ids['Arrows (20)'], quantity: 2, bonus: 1 })).status).toBe(200);
    expect((await rowNamed('+1 Shield'))[0]).toMatchObject({ armor: { kind: 'shield', base: 2, bonus: 1 }, rarity: 'uncommon', value: 1500 });
    expect((await rowNamed('+3 Longsword'))[0]).toMatchObject({ rarity: 'very rare', value: 1000, libraryBonus: 3, notes: '1d8 slashing; Versatile (1d10)' });
    expect((await rowNamed('+1 Arrows (20)'))[0]).toMatchObject({ rarity: 'uncommon', value: 50, quantity: 2 });
  });

  it('refuses a bonus on an item that takes none, and a baseItemId on a plain item', async () => {
    const rope = await give({ itemId: ids['Rope, hempen (50 feet)'], quantity: 1, bonus: 1 });
    expect(rope.status).toBe(400);
    expect(rope.body.message).toBe(NO_BONUS_HERE);
    const base = await give({ itemId: ids.Longsword, quantity: 1, baseItemId: ids.Shield });
    expect(base.status).toBe(400);
    expect(base.body.message).toBe(NO_BASE_HERE);
    expect((await give({ itemId: ids.Longsword, quantity: 1, bonus: 4 })).status).toBe(400);
  });
});

describe('giving from a family entry', () => {
  it('gives "Armor, +1, +2, or +3" on Leather as +1 Leather', async () => {
    const res = await give({ itemId: ids['Armor, +1, +2, or +3'], quantity: 1, bonus: 1, baseItemId: ids.Leather });
    expect(res.status).toBe(200);
    expect((await rowNamed('+1 Leather'))[0]).toMatchObject({
      armor: { kind: 'light', base: 11, bonus: 1 }, rarity: 'rare', value: 6000, libraryItemId: ids.Leather, libraryBonus: 1,
    });
    // The same variant given straight from the base adds to that row.
    expect((await give({ itemId: ids.Leather, quantity: 1, bonus: 1 })).body.quantity).toBe(2);
  });

  it('refuses a family entry without a base and a bonus, or on a base of another family', async () => {
    for (const body of [{}, { bonus: 1 }, { baseItemId: ids.Leather }]) {
      const res = await give({ itemId: ids['Armor, +1, +2, or +3'], quantity: 1, ...body });
      expect(res.status).toBe(400);
      expect(res.body.message).toBe(FAMILY_NEEDS_BASE);
    }
    const wrong = await give({ itemId: ids['Weapon, +1, +2, or +3'], quantity: 1, bonus: 1, baseItemId: ids['Chain Mail'] });
    expect(wrong.status).toBe(400);
    expect(wrong.body.message).toBe(BASE_DOES_NOT_FIT);
    expect((await give({ itemId: ids['Shield, +1, +2, or +3'], quantity: 1, bonus: 1, baseItemId: randomUUID() })).status).toBe(404);
  });
});

describe('a base-dependent entry', () => {
  it('gives Adamantine Armor on Chain Mail, linked to the entry and its base', async () => {
    expect((await give({ itemId: ids['Adamantine Armor'], quantity: 1, baseItemId: ids['Chain Mail'] })).status).toBe(200);
    expect((await rowNamed('Adamantine Armor (Chain Mail)'))[0]).toMatchObject({
      armor: { kind: 'heavy', base: 16 }, rarity: 'uncommon', weight: 55,
      libraryItemId: ids['Adamantine Armor'], libraryBaseItemId: ids['Chain Mail'],
    });
  });

  it('refuses a bonus, and a base its type line rules out', async () => {
    const bonus = await give({ itemId: ids['Adamantine Armor'], quantity: 1, bonus: 1, baseItemId: ids['Chain Mail'] });
    expect(bonus.body.message).toBe(DEPENDENT_NO_BONUS);
    for (const base of [ids.Hide, ids.Leather, ids.Longsword]) {
      const res = await give({ itemId: ids['Adamantine Armor'], quantity: 1, baseItemId: base });
      expect(res.status).toBe(400);
      expect(res.body.message).toBe(BASE_DOES_NOT_FIT);
    }
  });
});

describe('family entries in the list', () => {
  it('are left out of the list for the GM and the player, and read family: true by id', async () => {
    for (const agent of [gm, player]) {
      const listed = (await agent.get(`/api/campaigns/${campaignId}/items`)).body.items as Array<{ name: string; family: boolean }>;
      const names = listed.map((i) => i.name);
      expect(names).toEqual(expect.arrayContaining(['Chain Mail', 'Adamantine Armor', 'Shield']));
      expect(names.filter((n) => /\+1, \+2, or \+3/.test(n))).toEqual([]);
      expect(listed.every((i) => i.family === false)).toBe(true);
    }
    const one = await gm.get(`/api/campaigns/${campaignId}/items/${ids['Shield, +1, +2, or +3']}`);
    expect(one.body).toMatchObject({ name: 'Shield, +1, +2, or +3', family: true, rarity: 'varies' });
    expect((await gm.get(`/api/campaigns/${campaignId}/items/${ids.Shield}`)).body.family).toBe(false);
  });

  it('gives a variant without price or rarity where the campaign holds no family row', async () => {
    await prisma.itemTemplate.delete({ where: { id: ids['Weapon, +1, +2, or +3'] } });
    const res = await give({ itemId: ids.Longsword, quantity: 1, bonus: 1 });
    expect(res.status).toBe(200);
    const [row] = await rowNamed('+1 Longsword');
    expect(row).toMatchObject({ libraryBonus: 1, name: '+1 Longsword' });
    // The plain Longsword's 15 gp is no price for a magic one.
    expect(row.value).not.toBe(15);
    // An instance row of another suite could stand in for the family; where there is none, the variant has no rarity or price.
    const instanceFamily = await prisma.itemTemplate.count({ where: { campaignId: null, name: { startsWith: 'Weapon, +1' } } });
    if (instanceFamily === 0) expect([row.value, row.rarity]).toEqual([undefined, undefined]);
  });
});
