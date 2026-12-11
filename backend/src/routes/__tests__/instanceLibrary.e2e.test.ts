// Added for Mistwarden on 2026-12-11.
/**
 * The instance's library for the character builder without a campaign:
 * /api/character-options, /api/classes, /api/spells and /api/items read by
 * any signed-in user, the instance's rows only (never a campaign's), and an
 * imported row's texts only for an administrator or, for everything but
 * items, while SystemSettings.usersReadImportedTexts is on. SRD and the
 * instance's own (custom) rows are always read in full.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { prisma as appPrisma } from '../../config/database';
import { getSystemSettings } from '../../services/systemSettings';

const app = createTestApp();
const run = randomUUID().slice(0, 8);
const users: string[] = [];
const campaigns: string[] = [];

async function signIn(role: 'ADMIN' | 'USER' = 'USER'): Promise<{ id: string; agent: request.Agent }> {
  const user = await createTestUser({ role, displayName: `Library ${role}` });
  users.push(user.id);
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
  return { id: user.id, agent };
}

/** The stored settings with usersReadImportedTexts as given, for this test only (the row is shared by every suite). */
async function usersRead(on: boolean) {
  const settings = await getSystemSettings();
  jest.spyOn(appPrisma.systemSettings, 'findFirst').mockResolvedValue({ ...settings, usersReadImportedTexts: on } as never);
}

const progression = { hitDie: 8, savingThrows: ['wisdom'], casterKind: 'none', subclassLevel: 3, levels: Array.from({ length: 20 }, () => ({ features: [] })) };
const kin = { size: 'Medium', speed: 30, abilityBonuses: [], traits: [] };

let admin: { id: string; agent: request.Agent };
let user: { id: string; agent: request.Agent };
let campaignId: string;
const ids: Record<string, string> = {};

beforeAll(async () => {
  admin = await signIn('ADMIN');
  user = await signIn();
  const campaign = await createTestCampaign(user.id);
  campaigns.push(campaign.id);
  campaignId = campaign.id;
  const make = async (key: string, create: () => Promise<{ id: string }>) => { ids[key] = (await create()).id; };
  await make('srdClass', () => prisma.classTemplate.create({ data: { name: `Srd Class ${run}`, source: 'srd', progression, description: 'SRD intro', featureTexts: { A: 'SRD text' } } }));
  await make('bookClass', () => prisma.classTemplate.create({ data: { name: `Book Class ${run}`, source: 'custom:abc', progression, description: 'Book intro', featureTexts: { A: 'Book text' } } }));
  await prisma.subclassTemplate.create({ data: { name: `Book Path ${run}`, className: `Book Class ${run}`, source: 'custom:abc', progression, description: 'Path intro', featureTexts: { B: 'Path text' } } });
  await prisma.subclassTemplate.create({ data: { name: `Table Path ${run}`, className: `Book Class ${run}`, campaignId, progression } });
  await make('campaignClass', () => prisma.classTemplate.create({ data: { name: `Table Class ${run}`, campaignId, progression } }));
  await prisma.speciesTemplate.create({ data: { name: `Book Kin ${run}`, source: 'custom:abc', data: kin, description: 'Book kin', featureTexts: { Gift: 'Book gift' } } });
  await prisma.speciesTemplate.create({ data: { name: `Own Kin ${run}`, source: 'custom', data: kin, description: 'Own kin' } });
  await prisma.speciesTemplate.create({ data: { name: `Table Kin ${run}`, campaignId, data: kin } });
  await make('srdSpell', () => prisma.spellTemplate.create({ data: { name: `Srd Spell ${run}`, source: 'srd', level: 1, description: 'SRD spell text' } }));
  await make('bookSpell', () => prisma.spellTemplate.create({ data: { name: `Book Spell ${run}`, source: 'custom:abc', level: 1, description: 'Book spell text' } }));
  await make('ownSpell', () => prisma.spellTemplate.create({ data: { name: `Own Spell ${run}`, source: 'custom', level: 1, description: 'Own spell text' } }));
  await make('campaignSpell', () => prisma.spellTemplate.create({ data: { name: `Table Spell ${run}`, source: 'custom', campaignId, level: 1 } }));
  await make('bookItem', () => prisma.itemTemplate.create({ data: { name: `Book Item ${run}`, source: 'custom:abc', description: 'Book item text' } }));
  await make('ownItem', () => prisma.itemTemplate.create({ data: { name: `Own Item ${run}`, source: 'custom', description: 'Own item text' } }));
  await make('campaignItem', () => prisma.itemTemplate.create({ data: { name: `Table Item ${run}`, source: 'custom', campaignId } }));
});

afterEach(() => jest.restoreAllMocks());

afterAll(async () => {
  const mine = { name: { endsWith: run } };
  await prisma.subclassTemplate.deleteMany({ where: mine });
  await prisma.classTemplate.deleteMany({ where: mine });
  await prisma.speciesTemplate.deleteMany({ where: mine });
  await prisma.spellTemplate.deleteMany({ where: mine });
  await prisma.itemTemplate.deleteMany({ where: mine });
  await cleanupCampaigns(campaigns);
  await cleanupUsers(users);
});

const named = (rows: Array<{ name: string }>) => rows.map((r) => r.name).filter((n) => n.endsWith(run)).sort();

describe('the instance library without a campaign', () => {
  it('answers 401 to a visitor who is not signed in', async () => {
    for (const path of ['/api/character-options', '/api/classes', `/api/classes/${ids.srdClass}`, '/api/spells', `/api/spells/${ids.srdSpell}`, '/api/items', `/api/items/${ids.ownItem}`]) {
      expect((await request(app).get(path)).status).toBe(401);
    }
  });

  it("lists the instance's rows and never a campaign's, even its GM's", async () => {
    const options = await user.agent.get('/api/character-options');
    expect(options.status).toBe(200);
    expect(named(options.body.species)).toEqual([`Book Kin ${run}`, `Own Kin ${run}`]);
    const classes = await user.agent.get('/api/classes');
    expect(named(classes.body.classes)).toEqual([`Book Class ${run}`, `Srd Class ${run}`]);
    expect(named(classes.body.subclasses)).toEqual([`Book Path ${run}`]);
    expect(named((await user.agent.get('/api/spells')).body.spells)).toEqual([`Book Spell ${run}`, `Own Spell ${run}`, `Srd Spell ${run}`]);
    expect(named((await user.agent.get('/api/items')).body.items)).toEqual([`Book Item ${run}`, `Own Item ${run}`]);
    expect((await user.agent.get(`/api/classes/${ids.campaignClass}`)).status).toBe(404);
    expect((await user.agent.get(`/api/spells/${ids.campaignSpell}`)).status).toBe(404);
    expect((await user.agent.get(`/api/items/${ids.campaignItem}`)).status).toBe(404);
    const detail = await user.agent.get(`/api/classes/${ids.bookClass}`);
    expect(named(detail.body.subclasses)).toEqual([`Book Path ${run}`]);
  });

  it('reads SRD and own rows in full for a user while the setting is off', async () => {
    await usersRead(false);
    expect((await user.agent.get(`/api/classes/${ids.srdClass}`)).body).toMatchObject({ description: 'SRD intro', featureTexts: { A: 'SRD text' } });
    expect((await user.agent.get(`/api/spells/${ids.srdSpell}`)).body.description).toBe('SRD spell text');
    expect((await user.agent.get(`/api/spells/${ids.ownSpell}`)).body.description).toBe('Own spell text');
    expect((await user.agent.get(`/api/items/${ids.ownItem}`)).body.description).toBe('Own item text');
    const own = (await user.agent.get('/api/character-options')).body.species.find((s: { name: string }) => s.name === `Own Kin ${run}`);
    expect(own.description).toBe('Own kin');
  });

  it("hides an imported row's texts from a user while the setting is off, its numbers kept", async () => {
    await usersRead(false);
    const cls = await user.agent.get(`/api/classes/${ids.bookClass}`);
    expect(cls.body).toMatchObject({ name: `Book Class ${run}`, description: null, featureTexts: null, progression: { hitDie: 8 } });
    expect(cls.body.subclasses[0]).toMatchObject({ description: null, featureTexts: null });
    expect((await user.agent.get(`/api/spells/${ids.bookSpell}`)).body).toMatchObject({ name: `Book Spell ${run}`, level: 1, description: null });
    expect((await user.agent.get(`/api/items/${ids.bookItem}`)).body).toMatchObject({ name: `Book Item ${run}`, description: null });
    const kinRow = (await user.agent.get('/api/character-options')).body.species.find((s: { name: string }) => s.name === `Book Kin ${run}`);
    expect(kinRow).toMatchObject({ description: null, featureTexts: null });
  });

  it("gives a user an imported row's texts while the setting is on, but never an imported item's", async () => {
    await usersRead(true);
    const cls = await user.agent.get(`/api/classes/${ids.bookClass}`);
    expect(cls.body).toMatchObject({ description: 'Book intro', featureTexts: { A: 'Book text' } });
    expect(cls.body.subclasses[0]).toMatchObject({ description: 'Path intro' });
    expect((await user.agent.get(`/api/spells/${ids.bookSpell}`)).body.description).toBe('Book spell text');
    const kinRow = (await user.agent.get('/api/character-options')).body.species.find((s: { name: string }) => s.name === `Book Kin ${run}`);
    expect(kinRow).toMatchObject({ description: 'Book kin', featureTexts: { Gift: 'Book gift' } });
    expect((await user.agent.get(`/api/items/${ids.bookItem}`)).body.description).toBeNull();
  });

  it("gives an administrator every imported text while the setting is off", async () => {
    await usersRead(false);
    expect((await admin.agent.get(`/api/classes/${ids.bookClass}`)).body).toMatchObject({ description: 'Book intro', featureTexts: { A: 'Book text' } });
    expect((await admin.agent.get(`/api/spells/${ids.bookSpell}`)).body.description).toBe('Book spell text');
    expect((await admin.agent.get(`/api/items/${ids.bookItem}`)).body.description).toBe('Book item text');
    const kinRow = (await admin.agent.get('/api/character-options')).body.species.find((s: { name: string }) => s.name === `Book Kin ${run}`);
    expect(kinRow.description).toBe('Book kin');
  });

  it('lets an administrator turn the setting on and off, and no one else', async () => {
    const before = (await getSystemSettings()).usersReadImportedTexts;
    try {
      expect((await user.agent.put('/api/admin/settings').send({ usersReadImportedTexts: true })).status).toBe(403);
      const on = await admin.agent.put('/api/admin/settings').send({ usersReadImportedTexts: true });
      expect(on.status).toBe(200);
      expect(on.body.settings.usersReadImportedTexts).toBe(true);
      expect((await admin.agent.put('/api/admin/settings').send({ usersReadImportedTexts: 'yes' })).status).toBe(400);
    } finally {
      await prisma.systemSettings.updateMany({ data: { usersReadImportedTexts: before } });
    }
  });
});
