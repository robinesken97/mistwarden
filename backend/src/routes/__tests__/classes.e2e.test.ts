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
import options from '../../services/__tests__/fixtures/open5eSrdCharacterOptions.json';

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

/** Open5e's pages by address: the classes, and the species, backgrounds and feats (stage 3), each named for this run. */
const open5e = () => jest.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
  const named = <T extends { name: string }>(list: T[]) => list.map((x) => ({ ...x, name: `${x.name} ${run}` }));
  const list = String(url).includes('/races/') ? named(options.races)
    : String(url).includes('/backgrounds/') ? named(options.backgrounds)
      : String(url).includes('/feats/') ? named(options.feats) : null;
  return list ? new Response(JSON.stringify({ count: list.length, next: null, results: list }), { status: 200 }) : SRD_PAGE();
});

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
  for (const table of [prisma.speciesTemplate, prisma.backgroundTemplate, prisma.featTemplate] as unknown as Array<typeof prisma.featTemplate>) {
    await table.deleteMany({ where: { name: { endsWith: run } } });
  }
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
    open5e();
    const first = await admin.agent.post('/api/classes/seed');
    expect(first.status).toBe(200);
    // Two classes, one SRD subclass each, the made-up publisher's left out; three species, a background, a feat.
    expect(first.body).toMatchObject({ fetched: 7, created: 9, updated: 0, rejected: 0 });
    const elf = await prisma.speciesTemplate.findFirstOrThrow({ where: { source: 'srd', name: `Elf ${run}` } });
    expect(elf).toMatchObject({ campaignId: null, data: { speed: 30, subspecies: [expect.objectContaining({ name: 'High Elf' })] } });
    expect(await prisma.backgroundTemplate.count({ where: { source: 'srd', name: `Acolyte ${run}` } })).toBe(1);
    expect(await prisma.featTemplate.count({ where: { source: 'srd', name: `Grappler ${run}` } })).toBe(1);
    const wizard = await prisma.classTemplate.findFirstOrThrow({ where: { source: 'srd', name: `Wizard ${run}` } });
    expect(wizard).toMatchObject({ campaignId: null, createdById: null, progression: { casterKind: 'full', hitDie: 6 } });
    expect(await prisma.subclassTemplate.findMany({ where: { className: `Wizard ${run}` }, select: { name: true } }))
      .toEqual([{ name: 'School of Evocation' }]);

    const second = await admin.agent.post('/api/classes/seed');
    expect(second.body).toMatchObject({ fetched: 7, created: 0, updated: 0, unchanged: 9 });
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
    expect(asGm.body.srdSpecies).toBeGreaterThanOrEqual(3);
    expect((await request(app).get('/api/classes/seed/status')).status).toBe(401);
  });
});

describe('PATCH /api/classes/:classId/icon', () => {
  let classId: string;
  beforeAll(async () => {
    classId = (await prisma.classTemplate.create({ data: { name: `Iconic ${run}`, progression: minimalProgression } })).id;
  });

  it('lets an administrator set and clear the icon, and members read it in the list and the detail', async () => {
    const set = await admin.agent.patch(`/api/classes/${classId}/icon`).send({ icon: 'gear' });
    expect(set.status).toBe(200);
    const list = await player.agent.get(`/api/campaigns/${campaignId}/classes`);
    expect(list.body.classes.find((c: { id: string }) => c.id === classId).icon).toBe('gear');
    expect((await player.agent.get(`/api/campaigns/${campaignId}/classes/${classId}`)).body.icon).toBe('gear');
    expect((await admin.agent.patch(`/api/classes/${classId}/icon`).send({ icon: null })).status).toBe(200);
    expect((await prisma.classTemplate.findUniqueOrThrow({ where: { id: classId } })).icon).toBeNull();
  });

  it('refuses a user who is not an administrator, and an unknown key', async () => {
    expect((await gm.agent.patch(`/api/classes/${classId}/icon`).send({ icon: 'axe' })).status).toBe(403);
    expect((await request(app).patch(`/api/classes/${classId}/icon`).send({ icon: 'axe' })).status).toBe(401);
    expect((await admin.agent.patch(`/api/classes/${classId}/icon`).send({ icon: 'not-an-icon' })).status).toBe(400);
    expect((await admin.agent.patch(`/api/classes/${classId}/icon`).send({})).status).toBe(400);
    expect((await prisma.classTemplate.findUniqueOrThrow({ where: { id: classId } })).icon).toBeNull();
    expect((await admin.agent.patch(`/api/classes/${randomUUID()}/icon`).send({ icon: 'axe' })).status).toBe(404);
  });
});

describe('a name stored as an SRD row and as a book’s', () => {
  it('lists the book’s row alone, unless ?all=1 asks for both', async () => {
    const [srd, book] = await Promise.all([
      prisma.classTemplate.create({ data: { name: `Twin ${run}`, source: 'srd', progression: minimalProgression } }),
      prisma.classTemplate.create({ data: { name: `Twin ${run}`, source: 'custom:book', progression: minimalProgression } }),
    ]);
    const ids = async (query: string) => (await player.agent.get(`/api/campaigns/${campaignId}/classes${query}`)).body.classes
      .filter((c: { name: string }) => c.name === `Twin ${run}`).map((c: { id: string }) => c.id).sort();
    expect(await ids('')).toEqual([book.id]);
    expect(await ids('?all=1')).toEqual([srd.id, book.id].sort());

    // The instance's own list answers alike, and carries each row's icon.
    await prisma.classTemplate.update({ where: { id: srd.id }, data: { icon: 'axe' } });
    const instance = async (query: string) => (await player.agent.get(`/api/classes${query}`)).body.classes.filter((c: { name: string }) => c.name === `Twin ${run}`);
    expect((await instance('')).map((c: { id: string }) => c.id)).toEqual([book.id]);
    const both = await instance('?all=1');
    expect(both.map((c: { id: string }) => c.id).sort()).toEqual([srd.id, book.id].sort());
    expect(both.find((c: { id: string }) => c.id === srd.id).icon).toBe('axe');
  });
});

describe('GET /api/campaigns/:campaignId/classes', () => {
  let importedId: string;
  let otherCampaignClassId: string;

  beforeAll(async () => {
    const imported = await prisma.classTemplate.create({
      data: { name: `Imported ${run}`, source: 'custom:book', progression: minimalProgression, description: 'Book intro', featureTexts: { Thing: 'Book text' }, shorts: { Thing: 'Book line.' } },
    });
    importedId = imported.id;
    await prisma.subclassTemplate.create({
      data: { name: 'Imported Path', className: imported.name, source: 'custom:book', progression: { features: [{ level: 3, name: 'Thing' }] }, description: 'Path intro', featureTexts: { Thing: 'Path text' }, shorts: { Thing: 'Path line.' } },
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

  it("keeps an imported class's texts from a player until the DM lets players read them; its numbers always", async () => {
    const asPlayer = await player.agent.get(`/api/campaigns/${campaignId}/classes/${importedId}`);
    expect(asPlayer.status).toBe(200);
    expect(asPlayer.body).toMatchObject({ description: null, featureTexts: null, shorts: null, progression: { hitDie: 8 } });
    expect(JSON.stringify(asPlayer.body)).not.toMatch(/Book line|Path line/);
    expect(asPlayer.body.subclasses).toEqual([expect.objectContaining({ description: null, featureTexts: null, shorts: null, progression: { features: [{ level: 3, name: 'Thing' }] } })]);

    const asGm = await gm.agent.get(`/api/campaigns/${campaignId}/classes/${importedId}`);
    expect(asGm.body).toMatchObject({ description: 'Book intro', featureTexts: { Thing: 'Book text' }, shorts: { Thing: 'Book line.' } });
    expect(asGm.body.subclasses[0].featureTexts).toEqual({ Thing: 'Path text' });

    await prisma.campaign.update({ where: { id: campaignId }, data: { playersReadImportedTexts: true } });
    const allowed = await player.agent.get(`/api/campaigns/${campaignId}/classes/${importedId}`);
    expect(allowed.body).toMatchObject({ description: 'Book intro', featureTexts: { Thing: 'Book text' }, shorts: { Thing: 'Book line.' } });
    expect(allowed.body.subclasses[0].description).toBe('Path intro');
  });
});

describe('GET /api/campaigns/:campaignId/character-options', () => {
  beforeAll(async () => {
    const data = { skills: [], languages: [], proficiencies: [], traits: ['Gift'], abilityBonuses: [], subspecies: [] };
    await prisma.speciesTemplate.create({ data: { name: `Imported Kin ${run}`, source: 'custom:book', data, description: 'Book kin', featureTexts: { Gift: 'Book gift' }, shorts: { Gift: 'Gift line.' } } });
    await prisma.speciesTemplate.create({ data: { name: `Other Kin ${run}`, campaignId: otherCampaignId, data } });
    await prisma.backgroundTemplate.create({ data: { name: `Own Past ${run}`, campaignId, data: { skills: ['Arcana'] } } });
  });

  it("lists the SRD's, the instance's and the campaign's own options, never another campaign's", async () => {
    const res = await player.agent.get(`/api/campaigns/${campaignId}/character-options`);
    expect(res.status).toBe(200);
    const names = res.body.species.map((s: { name: string }) => s.name);
    expect(names).toEqual(expect.arrayContaining([`Elf ${run}`, `Imported Kin ${run}`]));
    expect(names).not.toContain(`Other Kin ${run}`);
    expect(res.body.backgrounds.map((b: { name: string }) => b.name)).toEqual(expect.arrayContaining([`Acolyte ${run}`, `Own Past ${run}`]));
    expect(res.body.feats.map((f: { name: string }) => f.name)).toContain(`Grappler ${run}`);
    const elf = res.body.species.find((s: { name: string }) => s.name === `Elf ${run}`);
    expect(elf.featureTexts['Keen Senses']).toEqual(expect.any(String));
    expect((await otherGm.agent.get(`/api/campaigns/${campaignId}/character-options`)).status).toBe(403);
  });

  it("keeps an imported option's texts from a player until the DM lets players read them; its numbers always", async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersReadImportedTexts: false } });
    const kin = async (agent: request.Agent) => (await agent.get(`/api/campaigns/${campaignId}/character-options`)).body.species
      .find((s: { name: string }) => s.name === `Imported Kin ${run}`);
    expect(await kin(player.agent)).toMatchObject({ description: null, featureTexts: null, shorts: null, data: { traits: ['Gift'] } });
    expect(await kin(gm.agent)).toMatchObject({ description: 'Book kin', featureTexts: { Gift: 'Book gift' }, shorts: { Gift: 'Gift line.' } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersReadImportedTexts: true } });
    expect(await kin(player.agent)).toMatchObject({ featureTexts: { Gift: 'Book gift' }, shorts: { Gift: 'Gift line.' } });
  });
});
