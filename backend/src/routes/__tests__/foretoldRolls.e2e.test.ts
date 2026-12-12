/**
 * Foretold rolls: the d20s a feature's holder rolls in advance and later
 * spends in place of a d20.
 *
 * - A `dice.roll` that carries `foretold` spends one value of the character's
 *   stored list as the roll's first d20, once: a value the sheet does not
 *   hold, a second request for a value held once, another player's
 *   character, and a roll with advantage or disadvantage are refused.
 * - The list is the owner's and the GM's to read, on every read and every
 *   live update, and a save keeps what the form is sent.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { GameSystem } from '@prisma/client';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { createWsTestServer, waitForEvent, type WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { getBlankTemplate } from '../../utils/character-templates';
import { toJson } from '../../utils/prisma-json';

const app = createTestApp();
const sheet = (foretoldRolls?: number[]): Record<string, unknown> => ({
  ...(getBlankTemplate(GameSystem.FIFTH_EDITION).data as Record<string, unknown>),
  characterName: 'Liora',
  featuresAndTraits: [{ name: 'Foreseer', description: '', foretold: { count: 2 } }],
  ...(foretoldRolls && { foretoldRolls }),
});

let server: WsTestServer;
const userIds: string[] = [];
const campaignIds: string[] = [];
const sockets: ClientSocket[] = [];
let gm: { id: string; agent: ReturnType<typeof request.agent>; cookie: string };
let owner: { id: string; agent: ReturnType<typeof request.agent>; cookie: string };
let other: { id: string; agent: ReturnType<typeof request.agent>; cookie: string };
let campaignId: string;
let characterId: string;

async function signedIn(displayName: string) {
  const user = await createTestUser({ displayName });
  userIds.push(user.id);
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
  return { id: user.id, agent, cookie: '' };
}

const held = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: characterId } })).data as { foretoldRolls?: number[] }).foretoldRolls;
const setHeld = (values?: number[]) => prisma.character.update({ where: { id: characterId }, data: { data: toJson(sheet(values)) } });
const connect = async (who: { cookie: string }) => {
  const socket = await server.connectAndAuth(who.cookie, campaignId);
  sockets.push(socket);
  return socket;
};
type Answer = { ok: true; id?: string } | { ok: false; error: string };
const roll = (socket: ClientSocket, extra: Record<string, unknown>) =>
  new Promise<Answer>((resolve) => socket.emit('dice.roll', { expression: '1d20+5', characterName: 'Liora', purpose: 'Longsword Attack', ...extra }, resolve));
const spend = (socket: ClientSocket, value: number, extra: Record<string, unknown> = {}) => roll(socket, { foretold: { characterId, value }, ...extra });

beforeAll(async () => {
  gm = await signedIn('GM');
  owner = await signedIn('Owner');
  other = await signedIn('Other');
  const campaign = await createTestCampaign(gm.id, { gameSystem: 'FIFTH_EDITION' });
  campaignId = campaign.id;
  campaignIds.push(campaignId);
  characterId = (await prisma.character.create({
    data: { userId: owner.id, campaignId, name: 'Liora', gameSystem: 'FIFTH_EDITION', data: toJson(sheet([17, 17, 4])) },
  })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: gm.id, campaignId, role: 'GM', characterIds: [] },
      { userId: owner.id, campaignId, role: 'PLAYER', characterIds: [characterId] },
      { userId: other.id, campaignId, role: 'PLAYER', characterIds: [] },
    ],
  });
  // A roll whose purpose says so fails to store, to see the spent value come back.
  await prisma.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION foretold_test_fail() RETURNS trigger AS $$ BEGIN IF NEW.purpose LIKE '%boom%' THEN RAISE EXCEPTION 'forced failure'; END IF; RETURN NEW; END $$ LANGUAGE plpgsql`);
  await prisma.$executeRawUnsafe('CREATE TRIGGER foretold_test_fail BEFORE INSERT ON "DiceRoll" FOR EACH ROW EXECUTE FUNCTION foretold_test_fail()');
  server = await createWsTestServer();
  for (const who of [gm, owner, other]) who.cookie = await server.loginAs(who.id);
});

beforeEach(() => setHeld([17, 17, 4]));
afterEach(() => { for (const socket of sockets.splice(0)) socket.disconnect(); });

afterAll(async () => {
  await server?.close();
  await prisma.$executeRawUnsafe('DROP TRIGGER IF EXISTS foretold_test_fail ON "DiceRoll"');
  await prisma.$executeRawUnsafe('DROP FUNCTION IF EXISTS foretold_test_fail()');
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { userId: { in: userIds } } });
  await cleanupCampaigns(campaignIds);
  await cleanupUsers(userIds);
  await prisma.$disconnect();
});

describe('spending a foretold d20 in a roll', () => {
  it('uses the value as the d20 and takes one of it out of the list, leaving the other 17', async () => {
    const socket = await connect(owner);
    const heard = waitForEvent<{ result: number; expression: string; purpose: string; breakdown: { rolls: Array<{ results?: number[] }> } }>(socket, 'dice.rolled');
    expect((await spend(socket, 17)).ok).toBe(true);
    const rolled = await heard;
    expect(rolled.expression).toBe('1d20+5');
    expect(rolled.breakdown.rolls[0].results).toEqual([17]);
    expect(rolled.result).toBe(22);
    expect(rolled.purpose).toBe('Longsword Attack (Foretold 17)');
    expect(await held()).toEqual([17, 4]);
  });

  it('refreshes the sheets open: the owner and the GM see the new list, another player none', async () => {
    const [ownerSocket, gmSocket, otherSocket] = [await connect(owner), await connect(gm), await connect(other)];
    type Update = { character?: { data: Record<string, unknown> } };
    const [toOwner, toGm, toOther] = [waitForEvent<Update>(ownerSocket, 'character.updated'), waitForEvent<Update>(gmSocket, 'character.updated'), waitForEvent<Update>(otherSocket, 'character.updated')];
    expect((await spend(ownerSocket, 4)).ok).toBe(true);
    expect((await toOwner).character?.data.foretoldRolls).toEqual([17, 17]);
    expect((await toGm).character?.data.foretoldRolls).toEqual([17, 17]);
    expect((await toOther).character?.data).not.toHaveProperty('foretoldRolls');
  });

  it('refuses a value the sheet does not hold, and logs no roll', async () => {
    const socket = await connect(owner);
    const before = await prisma.diceRoll.count({ where: { campaignId } });
    const answer = await spend(socket, 20);
    expect(answer.ok).toBe(false);
    expect(await held()).toEqual([17, 17, 4]);
    expect(await prisma.diceRoll.count({ where: { campaignId } })).toBe(before);
  });

  it('gives the value back when storing the roll fails: spent and stored are one step', async () => {
    const socket = await connect(owner);
    const before = await prisma.diceRoll.count({ where: { campaignId } });
    const answer = await spend(socket, 17, { purpose: 'Longsword boom' });
    expect(answer.ok).toBe(false);
    expect(await held()).toEqual([17, 17, 4]);
    expect(await prisma.diceRoll.count({ where: { campaignId } })).toBe(before);
    expect((await spend(socket, 17)).ok).toBe(true);
    expect(await held()).toEqual([17, 4]);
  });

  it('refuses a value that is no d20', async () => {
    const socket = await connect(owner);
    for (const value of [0, 21, 1.5, '17', null]) {
      expect((await roll(socket, { foretold: { characterId, value } })).ok).toBe(false);
    }
    expect(await held()).toEqual([17, 17, 4]);
  });

  it('lets two tabs spend a value held once only once', async () => {
    await setHeld([9, 4]);
    const [first, second] = [await connect(owner), await connect(owner)];
    const answers = await Promise.all([spend(first, 9), spend(second, 9)]);
    expect(answers.filter((a) => a.ok)).toHaveLength(1);
    expect(await held()).toEqual([4]);
  });

  it('refuses a roll made with advantage or disadvantage, or with a die other than the d20 first', async () => {
    const socket = await connect(owner);
    for (const expression of ['2d20kh1+5', '2d20kl1', '1d20kh1', '1d8+1d20', '1d200']) {
      expect((await spend(socket, 17, { expression })).ok).toBe(false);
    }
    expect(await held()).toEqual([17, 17, 4]);
  });

  it('forces only the d20 of a roll with more dice', async () => {
    const socket = await connect(owner);
    const heard = waitForEvent<{ breakdown: { rolls: Array<{ sides?: number; results?: number[] }> } }>(socket, 'dice.rolled');
    expect((await spend(socket, 4, { expression: '1d20+1d4+2' })).ok).toBe(true);
    const dice = (await heard).breakdown.rolls.filter((r) => r.sides);
    expect(dice[0].results).toEqual([4]);
    expect(dice[1].sides).toBe(4);
  });

  it('is the owner\'s or the GM\'s to spend, not another player\'s', async () => {
    const intruder = await connect(other);
    expect((await spend(intruder, 17)).ok).toBe(false);
    expect(await held()).toEqual([17, 17, 4]);
    const gmSocket = await connect(gm);
    expect((await spend(gmSocket, 17)).ok).toBe(true);
    expect(await held()).toEqual([17, 4]);
  });

  it('answers a character of another table as if it were not there', async () => {
    const elsewhere = await createTestCampaign(gm.id, { gameSystem: 'FIFTH_EDITION' });
    campaignIds.push(elsewhere.id);
    const foreign = await prisma.character.create({ data: { userId: owner.id, campaignId: elsewhere.id, name: 'Elsewhere', gameSystem: 'FIFTH_EDITION', data: toJson(sheet([12])) } });
    const socket = await connect(owner);
    const answer = await roll(socket, { foretold: { characterId: foreign.id, value: 12 } });
    expect(answer).toEqual({ ok: false, error: 'Character not found' });
    expect(((await prisma.character.findUniqueOrThrow({ where: { id: foreign.id } })).data as { foretoldRolls: number[] }).foretoldRolls).toEqual([12]);
  });
});

describe('spending a value without a roll', () => {
  const spendOver = (who: { agent: ReturnType<typeof request.agent> }, value: unknown, id = characterId) =>
    who.agent.post(`/api/characters/${id}/foretold/spend`).set('X-Requested-With', 'XMLHttpRequest').send({ value });

  it('takes one occurrence out of the list and sends the owner and the GM the rest', async () => {
    const res = await spendOver(owner, 17);
    expect(res.status).toBe(200);
    expect(res.body.character.data.foretoldRolls).toEqual([17, 4]);
    expect(await held()).toEqual([17, 4]);
    expect((await spendOver(gm, 4)).status).toBe(200);
    expect(await held()).toEqual([17]);
  });

  it('refuses a value the sheet does not hold, a value that is no d20, and anyone but the owner and the GM', async () => {
    expect((await spendOver(owner, 9)).status).toBe(400);
    for (const value of [0, 21, 1.5, '17', null]) expect((await spendOver(owner, value)).status).toBe(400);
    expect((await spendOver(other, 17)).status).toBe(404);
    expect(await held()).toEqual([17, 17, 4]);
  });

  it('lets two requests for a value held once spend it once', async () => {
    await setHeld([9, 4]);
    const answers = await Promise.all([spendOver(owner, 9), spendOver(owner, 9)]);
    expect(answers.map((a) => a.status).sort()).toEqual([200, 400]);
    expect(await held()).toEqual([4]);
  });

  it('serves a sheet with no campaign, to its owner alone', async () => {
    const alone = await prisma.character.create({ data: { userId: owner.id, name: 'Alone', gameSystem: 'FIFTH_EDITION', data: toJson(sheet([12, 5])) } });
    expect((await spendOver(other, 12, alone.id)).status).toBe(404);
    expect((await spendOver(gm, 12, alone.id)).status).toBe(404);
    expect((await spendOver(owner, 11, alone.id)).status).toBe(400);
    const res = await spendOver(owner, 12, alone.id);
    expect(res.status).toBe(200);
    expect(res.body.character.data.foretoldRolls).toEqual([5]);
  });
});

describe('reading and saving the list', () => {
  it('sends it to the owner and the GM and to no other player', async () => {
    expect((await owner.agent.get(`/api/characters/${characterId}`)).body.character.data.foretoldRolls).toEqual([17, 17, 4]);
    expect((await gm.agent.get(`/api/characters/${characterId}`)).body.character.data.foretoldRolls).toEqual([17, 17, 4]);
    const asOther = await other.agent.get(`/api/characters/${characterId}`);
    expect(asOther.status).toBe(200);
    expect(asOther.body.character.data).not.toHaveProperty('foretoldRolls');
  });

  it('keeps the feature\'s count and the list through a save, and takes a list typed by hand', async () => {
    const fresh = (await owner.agent.get(`/api/characters/${characterId}`)).body.character;
    const saved = await owner.agent.put(`/api/characters/${characterId}`).send({ data: { ...fresh.data, foretoldRolls: [14, 3] }, updatedAt: fresh.updatedAt });
    expect(saved.status).toBe(200);
    expect(saved.body.character.data.foretoldRolls).toEqual([14, 3]);
    expect(saved.body.character.data.featuresAndTraits[0].foretold).toEqual({ count: 2 });
  });

  it('refuses a list that is no d20s or is longer than a feature can foretell', async () => {
    const fresh = (await owner.agent.get(`/api/characters/${characterId}`)).body.character;
    for (const list of [[0], [21], [1.5], [1, 2, 3, 4, 5, 6]]) {
      expect((await owner.agent.put(`/api/characters/${characterId}`).send({ data: { ...fresh.data, foretoldRolls: list }, updatedAt: fresh.updatedAt })).status).toBe(400);
    }
    expect(await held()).toEqual([17, 17, 4]);
  });
});
