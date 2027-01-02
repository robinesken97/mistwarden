// Added for Mistwarden on 2027-01-01.
/**
 * Who may create a campaign (the server's setting `usersCreateCampaigns`,
 * Administration, Settings): everyone, as before, or administrators only.
 * It holds for a new campaign, an import and its preview; the practice
 * campaign stays open to all.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, cleanupUsers, cleanupCampaigns, TEST_PASSWORD } from '../../__tests__/helpers/db';

jest.setTimeout(60000);

/** The settings row is every test file's: this one's switch is kept here, so that no neighbour's import or new campaign is refused meanwhile. */
const mockKept: { usersCreateCampaigns?: boolean } = {};
jest.mock('../../services/systemSettings', () => {
  const real = jest.requireActual('../../services/systemSettings');
  return {
    ...real,
    getSystemSettings: async (...args: unknown[]) => ({ ...(await real.getSystemSettings(...args)), ...mockKept }),
    updateSystemSettings: async ({ usersCreateCampaigns, ...rest }: { usersCreateCampaigns?: boolean }) => {
      if (usersCreateCampaigns !== undefined) mockKept.usersCreateCampaigns = usersCreateCampaigns;
      return { ...(await real.updateSystemSettings(rest)), ...mockKept };
    },
  };
});

const app = createTestApp();
const ids: string[] = [];
let user: request.Agent;
let admin: request.Agent;

async function signIn(role: 'ADMIN' | 'USER') {
  const account = await createTestUser({ role, displayName: `Creator ${role}` });
  ids.push(account.id);
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/login').send({ email: account.email, password: TEST_PASSWORD });
  expect(res.status).toBe(200);
  return { agent, said: res.body.user.mayCreateCampaigns as boolean };
}
const set = async (usersCreateCampaigns: boolean) => expect((await admin.put('/api/admin/settings').send({ usersCreateCampaigns })).status).toBe(200);
const create = (agent: request.Agent) => agent.post('/api/campaigns').send({ name: 'Mine', gameSystem: 'FIFTH_EDITION' });
const upload = (agent: request.Agent, path: string) => agent.post(path).attach('file', Buffer.from('no archive'), 'x.mistwarden');
const told = async (agent: request.Agent) => (await agent.get('/api/auth/me')).body.user.mayCreateCampaigns;

beforeAll(async () => {
  admin = (await signIn('ADMIN')).agent;
  user = (await signIn('USER')).agent;
  await set(true);
});
afterAll(async () => {
  await set(true);
  await cleanupCampaigns((await prisma.campaign.findMany({ where: { ownerId: { in: ids } }, select: { id: true } })).map((c) => c.id));
  await cleanupUsers(ids);
  await prisma.$disconnect();
});

it('is everyone at first', async () => {
  const [column] = await prisma.$queryRaw<Array<{ column_default: string }>>`SELECT column_default FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'SystemSettings' AND column_name = 'usersCreateCampaigns'`;
  expect(column.column_default).toBe('true');
  expect([await told(user), await told(admin)]).toEqual([true, true]);
  expect((await create(user)).status).toBe(201);
});

it('can be administrators only, for a new campaign, an import and its preview', async () => {
  await set(false);
  expect([await told(user), await told(admin), (await signIn('USER')).said]).toEqual([false, true, false]);
  const made = await prisma.campaign.count({ where: { ownerId: { in: ids } } });
  for (const res of [await create(user), await upload(user, '/api/campaigns/import'), await upload(user, '/api/campaigns/import/preview')]) {
    expect([res.status, res.body.message]).toEqual([403, 'Only an administrator can create campaigns on this server. Ask your DM for an invitation.']);
  }
  expect(await prisma.campaign.count({ where: { ownerId: { in: ids } } })).toBe(made);
  expect((await create(admin)).status).toBe(201);
  // Not refused for who it is, but for what it is.
  expect((await upload(admin, '/api/campaigns/import')).status).toBe(400);
  expect((await request(app).post('/api/campaigns').send({ name: 'Mine' })).status).toBe(401);
});

it('leaves the practice campaign to all, and the campaigns somebody runs already', async () => {
  await set(false);
  const practice = await user.post('/api/campaigns/practice');
  expect([200, 201]).toContain(practice.status);
  const own = await prisma.campaign.findFirstOrThrow({ where: { owner: { displayName: 'Creator USER' }, isPractice: false } });
  expect((await user.get(`/api/campaigns/${own.id}`)).status).toBe(200);
});

it('is the administrators\' to set', async () => {
  expect((await user.put('/api/admin/settings').send({ usersCreateCampaigns: true })).status).toBe(403);
  expect((await admin.put('/api/admin/settings').send({ usersCreateCampaigns: 'yes' })).status).toBe(400);
});
