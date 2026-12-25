// Added for Mistwarden on 2026-12-26.
/**
 * The DM's event prompts over HTTP (routes/campaignEventPrompts.ts): roles, limits, tables, and that no campaign read
 * carries the list.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import request from 'supertest';
import { Server } from 'socket.io';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { setSocketInstance } from '../../websocket/utils';

jest.setTimeout(30000);

const app = createTestApp();
setSocketInstance(new Server());

type Agent = ReturnType<typeof request.agent>;
const ids: string[] = [];
let campaignId: string, otherId: string;
let gm: Agent, player: Agent, spectator: Agent, stranger: Agent;
const url = () => `/api/campaigns/${campaignId}/event-prompts`;
const LABEL = 'Lingering wound';
const wound = { label: LABEL, when: 'half', who: 'characters', on: true };
const put = (agent: Agent, prompts: unknown) => agent.put(url()).send({ prompts });

beforeAll(async () => {
  const users = await Promise.all(['GM', 'Player', 'Spectator', 'Stranger'].map((n) => createTestUser({ displayName: `Prompt ${n}` })));
  ids.push(...users.map((u) => u.id));
  campaignId = (await createTestCampaign(ids[0], { name: 'Prompted' })).id;
  otherId = (await createTestCampaign(ids[0], { name: 'Elsewhere' })).id;
  await prisma.campaignMembership.createMany({ data: (['GM', 'PLAYER', 'SPECTATOR'] as const).map((role, i) => ({ userId: ids[i], campaignId, role, characterIds: [] })) });
  const agents: Agent[] = [];
  for (const u of users) {
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ email: u.email, password: TEST_PASSWORD })).status).toBe(200);
    agents.push(agent);
  }
  [gm, player, spectator, stranger] = agents;
});

afterAll(async () => {
  await cleanupCampaigns([campaignId, otherId]);
  await cleanupUsers(ids);
  await prisma.$disconnect();
});

it('starts empty, and stores the list whole with an id for each entry', async () => {
  expect((await gm.get(url())).body).toEqual({ prompts: [] });
  const saved = await put(gm, [{ ...wound, save: { ability: 'con', dc: 15 }, note: 'Roll it openly' }, { label: 'Morale', when: 'bigHit', amount: 12, who: 'both', on: false }]);
  expect(saved.status).toBe(200);
  expect(saved.body.prompts).toEqual([
    { ...wound, id: expect.any(String), save: { ability: 'con', dc: 15 }, note: 'Roll it openly' }, { id: expect.any(String), label: 'Morale', when: 'bigHit', amount: 12, who: 'both', on: false },
  ]);
  expect((await gm.get(url())).body).toEqual(saved.body);
  // Sent back as read: the ids stay.
  expect((await put(gm, saved.body.prompts)).body).toEqual(saved.body);
});

it('refuses an eleventh entry and one that cannot be read, and changes nothing', async () => {
  await put(gm, [wound]);
  expect((await put(gm, Array(11).fill(wound))).status).toBe(400);
  expect((await put(gm, [{ ...wound, when: 'full moon' }])).status).toBe(400);
  expect((await put(gm, 'none')).status).toBe(400);
  expect((await gm.get(url())).body.prompts).toHaveLength(1);
});

it('refuses everyone but the DM', async () => {
  for (const agent of [player, spectator]) {
    expect((await agent.get(url())).status).toBe(403);
    expect((await put(agent, [])).status).toBe(403);
  }
  expect([403, 404]).toContain((await stranger.get(url())).status);
  expect((await request(app).get(url())).status).toBe(401);
});

it('names a table of this campaign alone, and loses it as the table is deleted', async () => {
  const table = (campaign: string) => prisma.campaignTable.create({ data: { campaignId: campaign, name: 'Wounds', die: 'd4', rows: [{ from: 1, to: 4, text: 'A scar' }] } });
  const [own, foreign] = [await table(campaignId), await table(otherId)];
  expect((await put(gm, [{ ...wound, tableId: foreign.id }])).status).toBe(400);
  expect((await put(gm, [{ ...wound, tableId: own.id }])).body.prompts[0].tableId).toBe(own.id);
  expect((await gm.delete(`/api/campaigns/${campaignId}/tables/${own.id}`)).status).toBe(204);
  const [left] = (await gm.get(url())).body.prompts;
  expect(left).toEqual({ ...wound, id: expect.any(String) });
});

it('is in no campaign read of a member, nor in the answer to the DM\'s settings', async () => {
  await put(gm, [wound]);
  const reads = [
    ...await Promise.all([gm, player, spectator].flatMap((agent) => ['/api/campaigns', `/api/campaigns/${campaignId}`, `/api/campaigns/${campaignId}/characters`].map((path) => agent.get(path)))),
    await gm.put(`/api/campaigns/${campaignId}`).send({ name: 'Prompted again' }),
  ];
  for (const res of reads) {
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toMatch(new RegExp(`eventPrompts|${LABEL}`));
  }
});
