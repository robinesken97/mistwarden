// Added for Mistwarden on 2027-01-02.
/**
 * Dice rolled ahead of time (utils/aheadDice.ts) where a sheet is saved as a whole: only the server writes them, so a save keeps
 * those stored whatever it sent, a long rest ends them, and a character that is created or copied brings none.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupCampaigns, cleanupUsers, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { GameSystem } from '../../game-systems';
import { toJson } from '../../utils/prisma-json';
import { endAheadDice } from '../../services/aheadRest';
import { forgetTakenRests } from '../../services/restOffers';
import { getBlankCharacterTemplate } from '../../validators/game-systems';

jest.setTimeout(60000);

const app = createTestApp();
type Agent = ReturnType<typeof request.agent>;
let users: Array<{ id: string; email: string }>;
let campaignId: string, heroId: string;
let gm: Agent, player: Agent;
const die = { id: 'a', sides: 6, value: 2, feature: 'Test Omen' };
const sheet = (over: object = {}) => ({ ...(getBlankCharacterTemplate(GameSystem.FIFTH_EDITION) as object), characterName: 'Vela', hp: { current: 20, maximum: 20, temporary: 0 }, ...over });
const held = async (id = heroId) => ((await prisma.character.findUniqueOrThrow({ where: { id } })).data as { aheadDice?: unknown }).aheadDice;
const put = (agent: Agent, over: object, extra: object = {}) => agent.put(`/api/characters/${heroId}`).send({ data: sheet(over), ...extra });

beforeAll(async () => {
  const stamp = randomUUID().slice(0, 8);
  users = await Promise.all(['gm', 'player'].map((who) => createTestUser({ email: `ahead-${who}-${stamp}@test.mistwarden.local` })));
  campaignId = (await createTestCampaign(users[0].id, { name: `Ahead ${stamp}`, gameSystem: GameSystem.FIFTH_EDITION })).id;
  heroId = (await prisma.character.create({ data: { userId: users[1].id, campaignId, name: 'Vela', gameSystem: 'FIFTH_EDITION', data: toJson(sheet()) } })).id;
  await prisma.campaignMembership.deleteMany({ where: { campaignId } });
  await prisma.campaignMembership.createMany({ data: [{ userId: users[0].id, campaignId, role: 'GM', characterIds: [] }, { userId: users[1].id, campaignId, role: 'PLAYER', characterIds: [heroId] }] });
  [gm, player] = [request.agent(app), request.agent(app)];
  for (const [i, agent] of [gm, player].entries()) expect((await agent.post('/api/auth/login').send({ email: users[i].email, password: TEST_PASSWORD })).status).toBe(200);
});
beforeEach(() => prisma.character.update({ where: { id: heroId }, data: { data: toJson(sheet({ aheadDice: [die] })) } }));
afterAll(async () => {
  await prisma.character.deleteMany({ where: { userId: { in: users.map((u) => u.id) } } });
  await cleanupCampaigns([campaignId]);
  await cleanupUsers(users.map((u) => u.id));
});

it('keeps the stored dice, whatever a save sends for them', async () => {
  for (const agent of [player, gm]) {
    for (const aheadDice of [[{ ...die, value: 6 }], [die, { ...die, id: 'b', value: 6 }], undefined]) {
      expect((await put(agent, { aheadDice })).status).toBe(200);
      expect(await held()).toEqual([die]);
    }
  }
  await prisma.character.update({ where: { id: heroId }, data: { data: toJson(sheet()) } });
  expect((await put(player, { aheadDice: [die] })).status).toBe(200);
  expect(await held()).toBeUndefined();
});

it('ends them with the long rest a sheet takes, and not with a short one', async () => {
  expect((await put(player, { aheadDice: [die] }, { rest: 'short' })).status).toBe(200);
  expect(await held()).toEqual([die]);
  expect((await put(player, { aheadDice: [die] }, { rest: 'long' })).status).toBe(200);
  expect(await held()).toBeUndefined();
});

it('keeps those rolled after that rest as the DM passes the same one, and ends them with the next', async () => {
  expect((await put(player, {}, { rest: 'long' })).status).toBe(200);
  await prisma.character.update({ where: { id: heroId }, data: { data: toJson(sheet({ aheadDice: [die] })) } });
  await endAheadDice(campaignId, false);
  expect(await held()).toEqual([die]);
  forgetTakenRests(campaignId);
  await endAheadDice(campaignId, false);
  expect(await held()).toBeUndefined();
});

it('gives none to a character that is created or copied', async () => {
  const made = await player.post('/api/characters').send({ name: 'Nim', gameSystem: 'FIFTH_EDITION', data: sheet({ aheadDice: [die] }) });
  expect(made.status).toBe(201);
  const copied = await player.post(`/api/characters/${heroId}/copy`).send({});
  expect(copied.status).toBe(201);
  for (const { body } of [made, copied]) expect(await held((body.character ?? body).id)).toBeUndefined();
});
