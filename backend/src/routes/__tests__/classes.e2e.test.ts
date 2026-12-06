// Added for Mistwarden on 2026-12-06.
/**
 * The class library's routes: who may import the SRD classes (an
 * administrator), what a campaign's members read (the SRD's, the instance's
 * and their campaign's classes, never another campaign's), and that an
 * imported class's texts reach a player only when the GM lets them, its
 * numbers always.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns, TEST_PASSWORD } from '../../__tests__/helpers/db';
import fixture from '../../services/__tests__/fixtures/open5eSrdClasses.json';

const app = createTestApp();
const run = randomUUID().slice(0, 8);
const users: string[] = [];
const campaigns: string[] = [];

async function signIn(role: 'ADMIN' | 'USER' = 'USER'): Promise<{ id: string; agent: request.Agent }> {
  const user = await createTestUser({ role, displayName: `Class ${role}` });
  users.push(user.id);
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
  return { id: user.id, agent };
}

async function campaignOf(gmId: string): Promise<string> {
  const campaign = await createTestCampaign(gmId);
  campaigns.push(campaign.id);
  await prisma.campaignMembership.create({ data: { userId: gmId, campaignId: campaign.id, role: 'GM', characterIds: [] } });
  return campaign.id;
}

/** Open5e's page of SRD classes, each named for this run. */
const SRD_PAGE = () => new Response(JSON.stringify({
  ...fixture,
  results: fixture.results.map((c) => ({ ...c, name: `${c.name} ${run}` })),
}), { status: 200 });

const minimalProgression = {
  hitDie: 8, savingThrows: ['wisdom'], casterKind: 'none', subclassLevel: 3,
  levels: Array.from({ length: 20 }, () => ({ features: [] })),
};

let admin: { id: string; agent: request.Agent };
let gm: { id: string; agent: request.Agent };
let player: { id: string; agent: request.Agent };
let otherGm: { id: string; agent: request.Agent };
let campaignId: string;
let otherCampaignId: string;

beforeAll(async () => {
  admin = await signIn('ADMIN');
  gm = await signIn();
  player = await signIn();
  otherGm = await signIn();
  campaignId = await campaignOf(gm.id);
  otherCampaignId = await campaignOf(otherGm.id);
  await prisma.campaignMembership.create({ data: { userId: player.id, campaignId, role: 'PLAYER', characterIds: [] } });
});

afterEach(() => jest.restoreAllMocks());

afterAll(async () => {
  await prisma.classTemplate.deleteMany({ where: { name: { endsWith: run } } });
  await prisma.subclassTemplate.deleteMany({ where: { className: { endsWith: run } } });
  await cleanupCampaigns(campaigns);
  await cleanupUsers(users);
  await prisma.$disconnect();
});

describe('POST /api/classes/seed', () => {
  it('refuses a user who is not an administrator, and fetches nothing', async () => {
    const fetch = jest.spyOn(globalThis, 'fetch');
    expect((await gm.agent.post('/api/classes/seed')).status).toBe(403);
    expect(fetch).not.toHaveBeenCalled();
    expect((await request(app).post('/api/classes/seed')).status).toBe(401);
  });

  it('imports the SRD classes with their SRD subclass, and a second import writes nothing', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(SRD_PAGE()).mockResolvedValueOnce(SRD_PAGE());
    const first = await admin.agent.post('/api/classes/seed');
    expect(first.status).toBe(200);
    // Two classes, one SRD subclass each; the made-up publisher's are left out.
    expect(first.body).toMatchObject({ fetched: 2, created: 4, updated: 0, rejected: 0 });
    const wizard = await prisma.classTemplate.findFirstOrThrow({ where: { source: 'srd', name: `Wizard ${run}` } });
    expect(wizard).toMatchObject({ campaignId: null, createdById: null, progression: { casterKind: 'full', hitDie: 6 } });
    expect(await prisma.subclassTemplate.findMany({ where: { className: `Wizard ${run}` }, select: { name: true } }))
      .toEqual([{ name: 'School of Evocation' }]);

    const second = await admin.agent.post('/api/classes/seed');
    expect(second.body).toMatchObject({ fetched: 2, created: 0, updated: 0, unchanged: 4 });
    expect((await prisma.classTemplate.findUniqueOrThrow({ where: { id: wizard.id } })).updatedAt).toEqual(wizard.updatedAt);
  });

  it('answers 502, having written nothing, when Open5e cannot be read', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('{}', { status: 503, statusText: 'Service Unavailable' }));
    const res = await admin.agent.post('/api/classes/seed');
    expect(res.status).toBe(502);
  });

  it('says how many SRD classes there are, and whether the caller may import them', async () => {
    const asGm = await gm.agent.get('/api/classes/seed/status');
    expect(asGm.status).toBe(200);
    expect(asGm.body).toMatchObject({ seedInProgress: false, canSeed: false });
    expect(asGm.body.srdClasses).toBeGreaterThanOrEqual(2);
    expect((await request(app).get('/api/classes/seed/status')).status).toBe(401);
  });
});

describe('GET /api/campaigns/:campaignId/classes', () => {
  let importedId: string;
  let otherCampaignClassId: string;

  beforeAll(async () => {
    const imported = await prisma.classTemplate.create({
      data: { name: `Imported ${run}`, source: 'custom:book', progression: minimalProgression, description: 'Book intro', featureTexts: { Thing: 'Book text' } },
    });
    importedId = imported.id;
    await prisma.subclassTemplate.create({
      data: { name: 'Imported Path', className: imported.name, source: 'custom:book', progression: { features: [{ level: 3, name: 'Thing' }] }, description: 'Path intro', featureTexts: { Thing: 'Path text' } },
    });
    otherCampaignClassId = (await prisma.classTemplate.create({
      data: { name: `Other ${run}`, campaignId: otherCampaignId, progression: minimalProgression },
    })).id;
  });

  it("lists the SRD's and the instance's classes with their numbers and no texts, never another campaign's", async () => {
    const res = await player.agent.get(`/api/campaigns/${campaignId}/classes`);
    expect(res.status).toBe(200);
    const names = res.body.classes.map((c: { name: string }) => c.name);
    expect(names).toEqual(expect.arrayContaining([`Wizard ${run}`, `Ranger ${run}`, `Imported ${run}`]));
    expect(names).not.toContain(`Other ${run}`);
    const wizard = res.body.classes.find((c: { name: string }) => c.name === `Wizard ${run}`);
    expect(wizard.progression.levels).toHaveLength(20);
    expect(wizard).not.toHaveProperty('featureTexts');
    expect(wizard).not.toHaveProperty('description');
    expect(res.body.subclasses.some((s: { className: string }) => s.className === `Wizard ${run}`)).toBe(true);
    expect((await otherGm.agent.get(`/api/campaigns/${campaignId}/classes`)).status).toBe(403);
  });

  it('reads an SRD class with its texts and its subclasses to any member', async () => {
    const wizard = await prisma.classTemplate.findFirstOrThrow({ where: { name: `Wizard ${run}` } });
    const res = await player.agent.get(`/api/campaigns/${campaignId}/classes/${wizard.id}`);
    expect(res.status).toBe(200);
    expect(res.body.featureTexts['Arcane Recovery']).toEqual(expect.any(String));
    expect(res.body.subclasses).toEqual([expect.objectContaining({ name: 'School of Evocation', featureTexts: expect.any(Object) })]);
    expect((await player.agent.get(`/api/campaigns/${campaignId}/classes/${otherCampaignClassId}`)).status).toBe(404);
  });

  it("keeps an imported class's texts from a player until the GM lets players read them; its numbers always", async () => {
    const asPlayer = await player.agent.get(`/api/campaigns/${campaignId}/classes/${importedId}`);
    expect(asPlayer.status).toBe(200);
    expect(asPlayer.body).toMatchObject({ description: null, featureTexts: null, progression: { hitDie: 8 } });
    expect(asPlayer.body.subclasses).toEqual([expect.objectContaining({ description: null, featureTexts: null, progression: { features: [{ level: 3, name: 'Thing' }] } })]);

    const asGm = await gm.agent.get(`/api/campaigns/${campaignId}/classes/${importedId}`);
    expect(asGm.body).toMatchObject({ description: 'Book intro', featureTexts: { Thing: 'Book text' } });
    expect(asGm.body.subclasses[0].featureTexts).toEqual({ Thing: 'Path text' });

    await prisma.campaign.update({ where: { id: campaignId }, data: { playersReadImportedTexts: true } });
    const allowed = await player.agent.get(`/api/campaigns/${campaignId}/classes/${importedId}`);
    expect(allowed.body).toMatchObject({ description: 'Book intro', featureTexts: { Thing: 'Book text' } });
    expect(allowed.body.subclasses[0].description).toBe('Path intro');
  });
});
