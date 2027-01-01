// Added for Mistwarden on 2027-01-01.
/**
 * Campaign scores: the DM writes them, a player reads their own alone, and no
 * membership a campaign read sends carries them.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns, TEST_PASSWORD } from '../../__tests__/helpers/db';

const app = createTestApp();
type Who = { id: string; agent: ReturnType<typeof request.agent> };
const userIds: string[] = [];
let campaignId: string;
let gm: Who, alice: Who, bob: Who, spec: Who;

async function signedIn(displayName: string): Promise<Who> {
  const user = await createTestUser({ displayName });
  userIds.push(user.id);
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
  return { id: user.id, agent };
}

const url = () => `/api/campaigns/${campaignId}/scores`;
const set = (who: Who, of: string, scores: unknown) => who.agent.put(`${url()}/${of}`).set('X-Requested-With', 'XMLHttpRequest').send({ scores });

beforeAll(async () => {
  [gm, alice, bob, spec] = [await signedIn('Gm'), await signedIn('Alice'), await signedIn('Bob'), await signedIn('Spec')];
  campaignId = (await createTestCampaign(gm.id)).id;
  await prisma.campaignMembership.createMany({
    data: ([[gm, 'GM'], [alice, 'PLAYER'], [bob, 'PLAYER'], [spec, 'SPECTATOR']] as const).map(([who, role]) => ({ userId: who.id, campaignId, role, characterIds: [] })),
    skipDuplicates: true,
  });
});

afterAll(async () => {
  await cleanupCampaigns([campaignId]);
  await cleanupUsers(userIds);
});

describe('campaign scores', () => {
  it('are the GM\'s to write and each player\'s own to read', async () => {
    expect((await set(gm, alice.id, [{ name: 'Renown', value: 3 }])).status).toBe(200);
    expect((await set(gm, bob.id, [{ name: 'Sanity', value: 12 }])).status).toBe(200);
    expect((await alice.agent.get(url())).body).toEqual({ members: [{ userId: alice.id, name: 'Alice', scores: [{ name: 'Renown', value: 3 }] }] });
    expect((await gm.agent.get(url())).body.members.map((m: { name: string }) => m.name).sort()).toEqual(['Alice', 'Bob']);
    expect((await spec.agent.get(url())).body).toEqual({ members: [] });
    for (const who of [alice, spec]) expect((await set(who, alice.id, [])).status).toBe(403);
  });

  it('takes no two of one name, and no one who is not a player', async () => {
    expect((await set(gm, alice.id, [{ name: 'Renown', value: 1 }, { name: 'renown', value: 2 }])).status).toBe(400);
    expect((await set(gm, spec.id, [])).status).toBe(404);
  });

  it('are in no campaign read', async () => {
    const read = await alice.agent.get(`/api/campaigns/${campaignId}`);
    expect(read.status).toBe(200);
    expect(JSON.stringify(read.body)).not.toMatch(/Sanity|Renown|"scores"/);
  });
});
