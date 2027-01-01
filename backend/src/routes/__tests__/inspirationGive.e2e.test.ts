// Added for Mistwarden on 2027-01-01.
/**
 * POST /api/characters/:id/inspiration/give: one Inspiration moves from a
 * character to another player's, once, and nobody else is reached.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { GameSystem } from '@prisma/client';
import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { toJson } from '../../utils/prisma-json';

const app = createTestApp();
type Who = { id: string; agent: ReturnType<typeof request.agent> };
const userIds: string[] = [];
let campaignId: string;
let gm: Who, alice: Who, bob: Who, spec: Who;
let aldra: string, brannoc: string, npc: string;

async function signedIn(displayName: string): Promise<Who> {
  const user = await createTestUser({ displayName });
  userIds.push(user.id);
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
  return { id: user.id, agent };
}

const give = (who: Who, from: string, to: string) => who.agent.post(`/api/characters/${from}/inspiration/give`).set('X-Requested-With', 'XMLHttpRequest').send({ to });
const held = async (id: string) => ((await prisma.character.findUniqueOrThrow({ where: { id } })).data as { inspiration?: unknown }).inspiration;
const hold = (id: string, inspiration: unknown) => prisma.character.update({ where: { id }, data: { data: toJson({ inspiration }) } });

beforeAll(async () => {
  [gm, alice, bob, spec] = [await signedIn('Gm'), await signedIn('Alice'), await signedIn('Bob'), await signedIn('Spec')];
  campaignId = (await createTestCampaign(gm.id)).id;
  await prisma.campaignMembership.createMany({
    data: [[gm, 'GM'], [alice, 'PLAYER'], [bob, 'PLAYER'], [spec, 'SPECTATOR']].map(([who, role]) => ({ userId: (who as Who).id, campaignId, role: role as 'GM', characterIds: [] })),
    skipDuplicates: true,
  });
  const make = async (who: Who, name: string, isNpc = false) =>
    (await prisma.character.create({ data: { userId: who.id, campaignId, name, npc: isNpc, gameSystem: GameSystem.FIFTH_EDITION, data: {} } })).id;
  [aldra, brannoc, npc] = [await make(alice, 'Aldra'), await make(bob, 'Brannoc'), await make(gm, 'Innkeeper', true)];
});

beforeEach(async () => {
  await hold(aldra, true);
  await hold(brannoc, 0);
});

afterAll(async () => {
  await prisma.character.deleteMany({ where: { campaignId } });
  await cleanupCampaigns([campaignId]);
  await cleanupUsers(userIds);
});

describe('giving Inspiration', () => {
  it('moves it once, whatever presses arrive at once', async () => {
    const answers = await Promise.all([give(alice, aldra, brannoc), give(alice, aldra, brannoc)]);
    expect(answers.map((a) => a.status).sort()).toEqual([200, 400]);
    expect([await held(aldra), await held(brannoc)]).toEqual([0, 1]);
  });

  it('keeps it where the other already holds one', async () => {
    await hold(brannoc, 1);
    expect((await give(alice, aldra, brannoc)).status).toBe(400);
    expect(await held(aldra)).toBe(true);
  });

  it('is for who plays the giver or the GM, to a player character alone', async () => {
    for (const who of [bob, spec]) expect((await give(who, aldra, brannoc)).status).toBe(404);
    expect((await give(alice, aldra, npc)).status).toBe(404);
    expect((await give(alice, aldra, aldra)).status).toBe(400);
    expect((await give(gm, aldra, brannoc)).status).toBe(200);
  });
});
