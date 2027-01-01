/**
 * Every member of a campaign holds a colour of their own: given on joining,
 * changed by the member or the GM, never one another member holds.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import request from 'supertest';
import { randomUUID } from 'crypto';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, cleanupUsers, cleanupCampaigns, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { PLAYER_COLORS } from '../../utils/memberColors';
import { lockMemberColors } from '../../services/memberColor';

jest.setTimeout(30000);

const app = createTestApp();
let server: WsTestServer; // the change is announced to the campaign's open pages
const users: string[] = [];
const campaigns: string[] = [];

async function person(label: string) {
  const user = await createTestUser({ displayName: label });
  users.push(user.id);
  const agent = request.agent(app);
  await agent.post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD }).expect(200);
  return { id: user.id, agent };
}
type Person = Awaited<ReturnType<typeof person>>;

const colorOf = async (who: Person, campaignId: string) =>
  (await prisma.campaignMembership.findUnique({ where: { userId_campaignId: { userId: who.id, campaignId } } }))?.color;
const change = (by: Person, whose: Person, campaignId: string, color: unknown) =>
  by.agent.put(`/api/campaigns/${campaignId}/members/${whose.id}/color`).send({ color });

let gm: Person, ann: Person, ben: Person, outsider: Person;
let campaignId: string;

beforeAll(async () => {
  server = await createWsTestServer();
  gm = await person('Colour GM');
  ann = await person('Colour Ann');
  ben = await person('Colour Ben');
  outsider = await person('Colour Outsider');
  const created = await gm.agent.post('/api/campaigns').send({ name: `Colours ${randomUUID().slice(0, 8)}` }).expect(201);
  campaignId = created.body.campaign.id;
  campaigns.push(campaignId);
  const invites = await Promise.all([ann, ben].map((who) => prisma.campaignInvitation.create({ data: { campaignId, userId: who.id } })));
  // Both at once: each must still get a colour of its own.
  const joins = await Promise.all([ann, ben].map((who, i) => who.agent.post(`/api/invitations/${invites[i].id}/accept`)));
  expect(joins.map((r) => r.status)).toEqual([200, 200]);
});

afterAll(async () => {
  await cleanupCampaigns(campaigns);
  await cleanupUsers(users);
  await server.close();
  await prisma.$disconnect();
});

it('gives each member a colour of their own on joining, two joining at once included', async () => {
  const [g, a, b] = await Promise.all([gm, ann, ben].map((who) => colorOf(who, campaignId)));
  expect(g).toBe(PLAYER_COLORS[0]);
  expect([a, b].sort()).toEqual([PLAYER_COLORS[1], PLAYER_COLORS[2]].sort());
});

it('lets a member change their own colour, and the GM anyone\'s', async () => {
  await change(ann, ann, campaignId, PLAYER_COLORS[5]).expect(200);
  expect(await colorOf(ann, campaignId)).toBe(PLAYER_COLORS[5]);
  await change(gm, ben, campaignId, PLAYER_COLORS[6]).expect(200);
  expect(await colorOf(ben, campaignId)).toBe(PLAYER_COLORS[6]);
});

it('refuses another player, an outsider, a taken colour and anything off the palette', async () => {
  await change(ann, ben, campaignId, PLAYER_COLORS[7]).expect(403);
  await change(outsider, ann, campaignId, PLAYER_COLORS[7]).expect(403);
  await change(gm, outsider, campaignId, PLAYER_COLORS[7]).expect(404);
  await change(ann, ann, campaignId, PLAYER_COLORS[0]).expect(409);
  await change(ann, ann, campaignId, '#000000').expect(400);
  await change(ann, ann, campaignId, undefined).expect(400);
});

it('lets a change wait for a join in progress, which keeps the colour it picked', async () => {
  let asked!: Promise<request.Response>;
  await prisma.$transaction(async (tx) => {
    await lockMemberColors(tx, campaignId);
    asked = change(ann, ann, campaignId, PLAYER_COLORS[8]).then((r) => r);
    await new Promise((resolve) => setTimeout(resolve, 500));
    // The join's write, after the change was asked for: without the lock this one fails.
    await tx.campaignMembership.update({ where: { userId_campaignId: { userId: ben.id, campaignId } }, data: { color: PLAYER_COLORS[8] } });
  });
  expect((await asked).status).toBe(409);
  expect(await colorOf(ben, campaignId)).toBe(PLAYER_COLORS[8]);
});
