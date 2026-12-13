// Added for Mistwarden on 2026-12-13.
/**
 * GET /api/feature-mappings and GET /api/feature-mappings/origins
 * (routes/featureMappings.ts): the instance's mappings and the library rows a
 * sheet's names point at, read by any signed-in user (the level-up, the
 * builder and the sheet's feature groups), never written. A campaign's own
 * rows only for its members. Invented and SRD names only.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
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
  await prisma.classTemplate.create({ data: { name: `Tablecraft ${run}`, campaignId, progression } });
  await prisma.featureMapping.create({ data: { kind: 'class', owner: className.toLowerCase(), name: 'kindle', mapping: { uses: { max: 2, recharge: 'long' } } } });
});

afterAll(async () => {
  await prisma.featureMapping.deleteMany({ where: { owner: { endsWith: run } } });
  await prisma.classTemplate.deleteMany({ where: { name: { endsWith: run } } });
  await cleanupCampaigns(campaigns);
  await cleanupUsers(users);
  await prisma.$disconnect();
});

describe('GET /api/feature-mappings', () => {
  it('is for signed-in users only', async () => {
    expect((await request(app).get('/api/feature-mappings')).status).toBe(401);
    expect((await request(app).get('/api/feature-mappings/origins')).status).toBe(401);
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

  it('reads a campaign\'s own rows for its members only', async () => {
    const own = `Tablecraft ${run}`;
    const asMember = await member.agent.get('/api/feature-mappings/origins').query({ class: own, campaignId });
    expect(asMember.body.library.classes.map((c: { name: string }) => c.name)).toEqual([own]);
    expect((await member.agent.get('/api/feature-mappings/origins').query({ class: own })).body.library.classes).toEqual([]);
    expect((await outsider.agent.get('/api/feature-mappings/origins').query({ class: own, campaignId })).status).toBe(404);
    expect((await admin.agent.get('/api/feature-mappings/origins').query({ class: own, campaignId })).status).toBe(404);
  });

  it('refuses a malformed query', async () => {
    expect((await member.agent.get('/api/feature-mappings/origins').query({ campaignId: 'nope' })).status).toBe(400);
    expect((await member.agent.get('/api/feature-mappings/origins').query({ class: 'x'.repeat(101) })).status).toBe(400);
  });
});
