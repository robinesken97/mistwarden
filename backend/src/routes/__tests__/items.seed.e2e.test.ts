/**
 * The SRD item import (services/itemSeed.ts) through its routes: who may run
 * it, and what running it again, a source that fails and the rows it must not
 * touch come to. Open5e is mocked with real entries, each name marked with
 * this run.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns, TEST_PASSWORD } from '../../__tests__/helpers/db';
import fixture from '../../services/__tests__/fixtures/open5eSrdItems.json';
import { MISSING_FAMILIES } from '../../services/itemSeed';
import { MISSING_GEAR } from '../../services/srdGear';

const app = createTestApp();
const run = randomUUID().slice(0, 8);
const users: string[] = [];
const campaigns: string[] = [];

async function signIn(role: 'ADMIN' | 'USER' = 'USER'): Promise<{ id: string; agent: request.Agent }> {
  const user = await createTestUser({ role, displayName: `Item seed ${role}` });
  users.push(user.id);
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
  return { id: user.id, agent };
}

const marked = <T extends { name: string }>(entries: T[]) => entries.map((e) => ({ ...e, name: `${e.name} ${run}` }));
const page = (results: unknown[], next: string | null = null) => new Response(JSON.stringify({ count: results.length, next, results }), { status: 200 });
const down = () => new Response('{}', { status: 503, statusText: 'Service Unavailable' });

/** A short gear section, its rows marked like the lists' entries. */
const SECTIONS = [{
  slug: 'adventuring-gear', name: 'Adventuring Gear', document__slug: 'wotc-srd',
  desc: `**_Torch ${run}._** It burns.\n\n### Adventuring Gear\n\n|**Item**|**Cost**|**Weight**|\n|---|---|---|\n|Torch ${run}|1 cp|1 lb.|\n`,
}];

/** Open5e's three lists and its sections, by the address asked for. */
const open5e = (magicItems: () => Response = () => page(marked(fixture.magicitems))) =>
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input);
    if (url.includes('/v1/weapons/')) return page(marked(fixture.weapons));
    if (url.includes('/v1/armor/')) return page(marked(fixture.armor));
    if (url.includes('/v1/sections/')) return page(SECTIONS);
    return magicItems();
  });

const mine = { name: { endsWith: run } };
/** The entries the seed adds itself, which no mock can mark. */
const GEAR_NAMES = MISSING_GEAR.map((row) => row.split('|')[1]);
const families = { name: { in: [...MISSING_FAMILIES.map((f) => f.name), ...GEAR_NAMES] }, source: 'srd', campaignId: null };
const srd = { OR: [{ ...mine, source: 'srd', campaignId: null }, families] };
/** The fixture's entries without the one that is no armor, the gear section's row, and what the seed adds. */
const ITEMS = 9 + MISSING_FAMILIES.length + GEAR_NAMES.length;

let admin: { id: string; agent: request.Agent };
let gm: { id: string; agent: request.Agent };

beforeAll(async () => {
  await prisma.itemTemplate.deleteMany({ where: families });
  admin = await signIn('ADMIN');
  gm = await signIn();
});

afterEach(() => jest.restoreAllMocks());

afterAll(async () => {
  await prisma.itemTemplate.deleteMany({ where: { OR: [mine, families] } });
  await cleanupCampaigns(campaigns);
  await cleanupUsers(users);
  await prisma.$disconnect();
});

describe('POST /api/items/seed', () => {
  it('refuses a user who is not an administrator, and fetches nothing', async () => {
    const fetch = jest.spyOn(globalThis, 'fetch');
    expect((await gm.agent.post('/api/items/seed')).status).toBe(403);
    expect((await request(app).post('/api/items/seed')).status).toBe(401);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('writes nothing when a list, or a later page of one, cannot be read', async () => {
    open5e(down);
    const res = await admin.agent.post('/api/items/seed');
    expect(res.status).toBe(502);
    expect(res.body.message).toMatch(/api\.open5e\.com answered 503/);
    jest.restoreAllMocks();

    const pages = [page(marked(fixture.magicitems), 'https://api.open5e.com/v1/magicitems/?page=2'), down()];
    const fetch = open5e(() => pages.shift()!);
    expect((await admin.agent.post('/api/items/seed')).status).toBe(502);
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(await prisma.itemTemplate.count({ where: mine })).toBe(0);
  });

  it('imports the items once, leaving a second run nothing to write', async () => {
    open5e();
    const first = await admin.agent.post('/api/items/seed');
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ fetched: 10 + GEAR_NAMES.length, created: ITEMS, updated: 0, unchanged: 0, rejected: 0, skipped: 1 });
    const rows = await prisma.itemTemplate.findMany({ where: srd, orderBy: { name: 'asc' } });
    expect(rows).toHaveLength(ITEMS);
    for (const row of rows) expect(row).toMatchObject({ gameSystem: 'FIFTH_EDITION', createdById: null, hidden: false, baseItemId: null });
    expect(await prisma.librarySource.findUnique({ where: { tag: 'srd' } })).toMatchObject({ edition: '2014', builtIn: true });

    const second = await admin.agent.post('/api/items/seed');
    expect(second.body).toMatchObject({ created: 0, updated: 0, unchanged: ITEMS });
    expect(await prisma.itemTemplate.findMany({ where: srd, orderBy: { name: 'asc' } })).toEqual(rows);
  });

  it("brings a changed SRD row back in place, and leaves a campaign's and another source's items alone", async () => {
    const campaign = await createTestCampaign(gm.id);
    campaigns.push(campaign.id);
    await prisma.campaignMembership.create({ data: { userId: gm.id, campaignId: campaign.id, role: 'GM', characterIds: [] } });
    const sword = await prisma.itemTemplate.findFirstOrThrow({ where: { source: 'srd', campaignId: null, name: `Longsword ${run}` } });
    const override = await gm.agent.post(`/api/campaigns/${campaign.id}/items/${sword.id}/override`).send({});
    expect(override.status).toBe(201);
    expect((await gm.agent.put(`/api/campaigns/${campaign.id}/items/${override.body.id}`).send({ costCp: 1 })).status).toBe(200);
    const imported = await prisma.itemTemplate.create({ data: { name: sword.name, source: 'custom:book', kind: 'weapon', description: 'Mine.' } });
    await prisma.itemTemplate.update({ where: { id: sword.id }, data: { costCp: 999, description: 'Changed by hand.' } });
    const before = await prisma.itemTemplate.findMany({ where: { id: { in: [override.body.id, imported.id] } }, orderBy: { id: 'asc' } });

    // An SRD row is not edited through the library.
    expect((await admin.agent.put(`/api/items/${sword.id}`).send({ costCp: 2 })).status).toBe(404);

    open5e();
    expect((await admin.agent.post('/api/items/seed')).body).toMatchObject({ created: 0, updated: 1, unchanged: ITEMS - 1 });
    expect(await prisma.itemTemplate.findUniqueOrThrow({ where: { id: sword.id } })).toMatchObject({ costCp: 1500, description: '' });
    expect(await prisma.itemTemplate.findMany({ where: { id: { in: [override.body.id, imported.id] } }, orderBy: { id: 'asc' } })).toEqual(before);
    expect(before.find((r) => r.id === override.body.id)).toMatchObject({ baseItemId: sword.id, source: 'srd', costCp: 1 });
  });

  it('says how many SRD items there are, and whether the caller may import them', async () => {
    const asGm = await gm.agent.get('/api/items/seed/status');
    expect(asGm.status).toBe(200);
    expect(asGm.body).toMatchObject({ seedInProgress: false, canSeed: false });
    // A campaign's override keeps source "srd" and is not counted.
    expect(asGm.body.srdCount).toBe(await prisma.itemTemplate.count({ where: { source: 'srd', campaignId: null } }));
    expect((await admin.agent.get('/api/items/seed/status')).body.canSeed).toBe(true);
    expect((await request(app).get('/api/items/seed/status')).status).toBe(401);
  });
});
