// Added for Mistwarden on 2026-12-13.
/**
 * GET /api/feature-mappings and GET /api/feature-mappings/origins
 * (routes/featureMappings.ts): the instance's mappings and the library rows a
 * sheet's names point at, read by any signed-in user (the level-up, the
 * builder and the sheet's feature groups), never written. The origins are the
 * rows the library's own read routes list for the same reader: a campaign's
 * own rows and listed sources for its members only, the instance's alone
 * without a campaign. Invented and SRD names only.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import fixture from '../../services/__tests__/fixtures/open5eSrdClasses.json';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns, TEST_PASSWORD } from '../../__tests__/helpers/db';

const app = createTestApp();
const run = randomUUID().slice(0, 8);
const users: string[] = [];
const campaigns: string[] = [];

async function signIn(role: 'ADMIN' | 'USER' = 'USER'): Promise<{ id: string; agent: request.Agent }> {
  const user = await createTestUser({ role, displayName: `Mappings ${role}` });
  users.push(user.id);
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
  return { id: user.id, agent };
}

const className = `Lampwright ${run}`;
const progression = { hitDie: 8, savingThrows: ['wisdom'], casterKind: 'none', subclassLevel: 3, levels: Array.from({ length: 20 }, (_, i) => ({ features: i === 0 ? ['Kindle'] : i === 4 ? ['Steady Flame'] : [] })) };
const bookTag = `custom:fm${run}`;
const bookClass = `Hearthwarden ${run}`;
const ownClass = `Tablecraft ${run}`;
let admin: { id: string; agent: request.Agent };
let member: { id: string; agent: request.Agent };
let outsider: { id: string; agent: request.Agent };
let campaignId: string;

beforeAll(async () => {
  admin = await signIn('ADMIN');
  member = await signIn();
  outsider = await signIn();
  campaignId = (await createTestCampaign(member.id)).id;
  campaigns.push(campaignId);
  await prisma.campaignMembership.create({ data: { userId: member.id, campaignId, role: 'PLAYER' } });
  await prisma.classTemplate.create({ data: { name: className, source: 'custom', progression } });
  await prisma.classTemplate.create({ data: { name: ownClass, campaignId, progression } });
  await prisma.librarySource.create({ data: { tag: bookTag, edition: '2014' } });
  await prisma.classTemplate.create({ data: { name: bookClass, source: bookTag, progression } });
  await prisma.featureMapping.create({ data: { kind: 'class', owner: className.toLowerCase(), name: 'kindle', mapping: { uses: { max: 2, recharge: 'long' } } } });
});

afterEach(() => jest.restoreAllMocks());

afterAll(async () => {
  await prisma.featureMapping.deleteMany({ where: { owner: { endsWith: run } } });
  await prisma.subclassTemplate.deleteMany({ where: { className: { endsWith: run } } });
  await prisma.classTemplate.deleteMany({ where: { name: { endsWith: run } } });
  await prisma.librarySource.deleteMany({ where: { tag: bookTag } });
  await cleanupCampaigns(campaigns);
  await cleanupUsers(users);
  await prisma.$disconnect();
});

describe('GET /api/feature-mappings', () => {
  it('is for signed-in users only', async () => {
    expect((await request(app).get('/api/feature-mappings')).status).toBe(401);
    expect((await request(app).get('/api/feature-mappings/origins')).status).toBe(401);
  });

  it('answers a mapping as it stands now, changed, made invalid, put right and deleted', async () => {
    const key = { kind: 'class', owner: className.toLowerCase(), name: 'steady flame' };
    const listed = async () => (await member.agent.get('/api/feature-mappings')).body.mappings.find((m: { owner: string; name: string }) => m.owner === key.owner && m.name === key.name)?.mapping;
    const uses = (max: number) => ({ uses: { max, recharge: 'long' } });
    const { id } = await prisma.featureMapping.create({ data: { ...key, mapping: uses(1) } });
    expect(await listed()).toEqual(uses(1));
    expect(await listed()).toEqual(uses(1));
    await prisma.featureMapping.update({ where: { id }, data: { mapping: uses(3) } });
    expect(await listed()).toEqual(uses(3));
    await prisma.featureMapping.update({ where: { id }, data: { mapping: { uses: 'many' } } });
    expect(await listed()).toBeUndefined();
    await prisma.featureMapping.update({ where: { id }, data: { mapping: uses(2) } });
    expect(await listed()).toEqual(uses(2));
    await prisma.featureMapping.delete({ where: { id } });
    expect(await listed()).toBeUndefined();
  });

  it('lists the mappings compactly for a player, and takes no write', async () => {
    const res = await member.agent.get('/api/feature-mappings');
    expect(res.status).toBe(200);
    const row = res.body.mappings.find((m: { owner: string }) => m.owner === className.toLowerCase());
    expect(row).toEqual({ kind: 'class', owner: className.toLowerCase(), name: 'kindle', mapping: { uses: { max: 2, recharge: 'long' } } });
    expect((await member.agent.put('/api/feature-mappings').send({})).status).toBe(404);
    expect((await member.agent.post('/api/feature-mappings').send({})).status).toBe(404);
  });
});

describe('GET /api/feature-mappings/origins', () => {
  it('returns the library rows of the names, with their features and levels', async () => {
    const res = await member.agent.get('/api/feature-mappings/origins').query({ class: className, race: 'Nobody', background: 'Nothing' });
    expect(res.status).toBe(200);
    expect(res.body.library.classes).toEqual([{ name: className, features: [{ name: 'Kindle', level: 1 }, { name: 'Steady Flame', level: 5 }] }]);
    expect(res.body.library.subclasses).toEqual([]);
    expect(Array.isArray(res.body.library.feats)).toBe(true);
  });

  const origins = (who: { agent: request.Agent }, q: Record<string, string>) => who.agent.get('/api/feature-mappings/origins').query(q);
  const classNames = (res: request.Response) => res.body.library.classes.map((c: { name: string }) => c.name).sort();

  it('lists a campaign\'s own rows for its members, the instance\'s alone without a campaign', async () => {
    expect(classNames(await origins(member, { class: ownClass, campaignId }))).toEqual([ownClass]);
    expect(classNames(await origins(member, { class: ownClass }))).toEqual([]);
    expect(classNames(await origins(member, { class: bookClass }))).toEqual([bookClass]);
  });

  it('answers a non-member, an administrator too, as the campaign\'s own library routes do', async () => {
    for (const who of [outsider, admin]) {
      expect((await origins(who, { class: ownClass, campaignId })).status).toBe(403);
      expect((await who.agent.get(`/api/campaigns/${campaignId}/classes`)).status).toBe(403);
    }
  });

  it('gives an administrator and a player the same rows without a campaign', async () => {
    const q = { class: className, race: 'Nobody', background: 'Nothing' };
    // Rows of the test files that run beside this one, named with their own run's id, come and go between the two reads.
    const ofThisRun = (row: unknown) => {
      const id = / ([0-9a-f]{8})$/.exec(typeof row === 'string' ? row : (row as { name: string }).name)?.[1];
      return !id || id === run;
    };
    const settled = async (who: typeof admin) => {
      const { library, ...rest } = (await origins(who, q)).body as { library: Record<string, unknown[]> };
      return { ...rest, library: Object.fromEntries(Object.entries(library).map(([kind, rows]) => [kind, rows.filter(ofThisRun)])) };
    };
    const forAdmin = await settled(admin);
    expect(JSON.stringify(forAdmin)).toContain(className);
    expect(forAdmin).toEqual(await settled(member));
  });

  it('leaves out a book the campaign has switched off, as the campaign\'s class list does', async () => {
    const listed = async () => (await member.agent.get(`/api/campaigns/${campaignId}/classes`)).body.classes.map((c: { name: string }) => c.name);
    expect(await listed()).toContain(bookClass);
    expect(classNames(await origins(member, { class: bookClass, campaignId }))).toEqual([bookClass]);
    await prisma.campaignSource.create({ data: { campaignId, tag: bookTag, allowed: false } });
    expect(await listed()).not.toContain(bookClass);
    expect(classNames(await origins(member, { class: bookClass, campaignId }))).toEqual([]);
    // The instance's own list, with no campaign, still has it.
    expect(classNames(await origins(member, { class: bookClass }))).toEqual([bookClass]);
    await prisma.campaignSource.deleteMany({ where: { campaignId } });
  });

  it('carries no texts, and shows a seeded SRD class\'s features as the seed stored them, a feature two classes share under both', async () => {
    jest.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({
      ...fixture, results: fixture.results.map((c) => ({ ...c, name: `${c.name} ${run}` })),
    }), { status: 200 }));
    expect((await admin.agent.post('/api/classes/seed')).status).toBe(200);
    const res = await origins(member, { class: [`Ranger ${run}`, `Wizard ${run}`] as unknown as string });
    expect(classNames(res)).toEqual([`Ranger ${run}`, `Wizard ${run}`]);
    const owners = (feature: string) => res.body.library.classes.filter((c: { features: Array<{ name: string }> }) => c.features.some((f) => f.name === feature)).length;
    expect(owners('Spellcasting')).toBe(2);
    expect(JSON.stringify(res.body)).not.toMatch(/description|featureTexts/);
  });

  it('refuses a malformed query', async () => {
    expect((await origins(member, { campaignId: 'nope' })).status).toBe(400);
    expect((await origins(member, { class: 'x'.repeat(101) })).status).toBe(400);
  });
});
