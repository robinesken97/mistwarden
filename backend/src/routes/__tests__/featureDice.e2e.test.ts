/**
 * DIE: a feature's dice action at the table (rules/fifthEdition.ts DieAction, utils/featureSpend.ts, services/dice.ts):
 *
 * - `dice.roll` with `dieAction`: the server reads the die off the feature, pays its cost (a use, pool points, or a use of
 *   another feature) and rolls it alone ("add", "reduce"), or rolls the d20 test with its d20 counted as 20 ("set20");
 *   charged and stored are one step.
 * - `POST /characters/:id/feature-dice/spend`: the same payment for a sheet with no table.
 * - `character.die.grant` with a cantrip's name: Guidance and Resistance give a die for one kind of roll.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import { GameSystem } from '@prisma/client';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { createWsTestServer, waitForEvent, type WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { getBlankTemplate } from '../../utils/character-templates';
import { toJson } from '../../utils/prisma-json';

const app = createTestApp();
const blank = () => getBlankTemplate(GameSystem.FIFTH_EDITION).data as Record<string, unknown>;

// Index in the feature list: 0 Edge (a d10, one use), 1 Dice Pool (a d8 for 2 of 4 points), 2 Peerless (a Bardic die, a use of 3), 3 Bardic Inspiration,
// 4 Cutting (take a die off another's roll), 5 Twenty (a d20 counts as 20), 6 Lucky (reroll 1s), 7 Great Weapon Fighting (reroll damage 1s and 2s), 8 Plain, 9 Again (a failed save rolled again, the new roll counts).
const sheetWith = (over: { edgeUsed?: number; poolUsed?: number; bardicUsed?: number; extra?: Record<string, unknown> } = {}) => ({
  ...blank(),
  characterName: 'Sera',
  classes: [{ name: 'Bard', level: 5 }],
  featuresAndTraits: [
    { name: 'Edge', description: '', uses: { max: 1, used: over.edgeUsed ?? 0, recharge: 'short' }, die: { do: 'add', on: ['check', 'save'], die: 10, whose: 'own' } },
    { name: 'Dice Pool', description: '', pool: { max: 4, used: over.poolUsed ?? 0, recharge: 'short' }, die: { do: 'add', on: ['attack', 'check'], die: 8, whose: 'own', amount: 2 } },
    { name: 'Peerless', description: '', die: { do: 'add', on: ['check'], die: { class: 'bard', steps: [{ level: 1, value: 6 }, { level: 5, value: 8 }] }, whose: 'own', from: 'Bardic Inspiration' } },
    { name: 'Bardic Inspiration', description: '', uses: { max: 3, used: over.bardicUsed ?? 0, recharge: 'long' } },
    { name: 'Cutting', description: '', die: { do: 'reduce', on: ['attack', 'check', 'damage'], die: 6, whose: 'other', from: 'Bardic Inspiration' } },
    { name: 'Twenty', description: '', uses: { max: 1, used: 0, recharge: 'short' }, die: { do: 'set20', on: ['check'], whose: 'own' } },
    { name: 'Lucky', description: '', reroll: { type: 'reroll', on: ['attack', 'check', 'save'], atMost: 1 } },
    { name: 'Great Weapon Fighting', description: '', reroll: { type: 'reroll', on: ['damage'], atMost: 2, weaponOnly: true } },
    { name: 'Plain', description: '' },
    { name: 'Again', description: '', uses: { max: 1, used: 0, recharge: 'long' }, die: { do: 'reroll', on: ['save'], whose: 'own' } },
  ],
  spellcasting: { cantrips: ['Guidance'] },
  ...over.extra,
});
const casterSheet = (cantrips: string[]) => ({ ...blank(), characterName: 'Cleo', classes: [{ name: 'Cleric', level: 3 }], spellcasting: { cantrips } });

type Who = { id: string; agent: ReturnType<typeof request.agent>; cookie: string };
let server: WsTestServer;
const userIds: string[] = [];
const campaignIds: string[] = [];
const sockets: ClientSocket[] = [];
let gm: Who;
let owner: Who;
let other: Who;
let campaignId: string;
let charId: string;
let casterId: string;
let admin: Who;
const run = randomUUID().slice(0, 8);

async function signedIn(displayName: string): Promise<Who> {
  const user = await createTestUser({ displayName });
  userIds.push(user.id);
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
  return { id: user.id, agent, cookie: '' };
}

const sheetOf = async (id: string) => (await prisma.character.findUniqueOrThrow({ where: { id } })).data as Record<string, unknown>;
const feature = async (index: number) => ((await sheetOf(charId)).featuresAndTraits as Array<{ uses?: { used: number }; pool?: { used: number } }>)[index];
const setSheet = (data: Record<string, unknown> = sheetWith()) => prisma.character.update({ where: { id: charId }, data: { data: toJson(data) } });
const rollCount = () => prisma.diceRoll.count({ where: { campaignId } });
const connect = async (who: Who) => {
  const socket = await server.connectAndAuth(who.cookie, campaignId);
  sockets.push(socket);
  return socket;
};
type Answer = { ok: true; id?: string; die?: unknown } | { ok: false; error: string };
const emit = (socket: ClientSocket, event: string, data: Record<string, unknown>) => new Promise<Answer>((resolve) => socket.emit(event, data, resolve));
type Rolled = { expression: string; result: number; purpose: string; kind: string; breakdown: { rolls: Array<{ sides?: number; results?: number[]; rerolls?: unknown[] }> } };
const act = (socket: ClientSocket, featureIndex: number, featureName: string, extra: Record<string, unknown> = {}) =>
  emit(socket, 'dice.roll', { expression: '1d20+5', characterName: 'Sera', purpose: 'Athletics Check', kind: 'check', dieAction: { characterId: charId, featureIndex, featureName }, ...extra });

/** Math.random giving these values first, then as always (the dice parser rolls by it; the server checks an expression by rolling it once). */
function diceShow(...values: number[]) {
  const real = Math.random;
  return jest.spyOn(Math, 'random').mockImplementation(() => (values.length ? values.shift()! : real()));
}

beforeAll(async () => {
  [gm, owner, other] = [await signedIn('GM'), await signedIn('Owner'), await signedIn('Other')];
  const adminUser = await createTestUser({ role: 'ADMIN', displayName: 'Admin' });
  userIds.push(adminUser.id);
  const adminAgent = request.agent(app);
  expect((await adminAgent.post('/api/auth/login').send({ email: adminUser.email, password: TEST_PASSWORD })).status).toBe(200);
  admin = { id: adminUser.id, agent: adminAgent, cookie: '' };
  const campaign = await createTestCampaign(gm.id, { gameSystem: 'FIFTH_EDITION' });
  campaignId = campaign.id;
  campaignIds.push(campaignId);
  charId = (await prisma.character.create({ data: { userId: owner.id, campaignId, name: 'Sera', gameSystem: 'FIFTH_EDITION', data: toJson(sheetWith()) } })).id;
  casterId = (await prisma.character.create({ data: { userId: other.id, campaignId, name: 'Cleo', gameSystem: 'FIFTH_EDITION', data: toJson(casterSheet(['Guidance'])) } })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: gm.id, campaignId, role: 'GM', characterIds: [] },
      { userId: owner.id, campaignId, role: 'PLAYER', characterIds: [charId] },
      { userId: other.id, campaignId, role: 'PLAYER', characterIds: [casterId] },
    ],
  });
  await prisma.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION feature_dice_test_fail() RETURNS trigger AS $$ BEGIN IF NEW.purpose LIKE '%boom%' THEN RAISE EXCEPTION 'forced failure'; END IF; RETURN NEW; END $$ LANGUAGE plpgsql`);
  await prisma.$executeRawUnsafe('CREATE TRIGGER feature_dice_test_fail BEFORE INSERT ON "DiceRoll" FOR EACH ROW EXECUTE FUNCTION feature_dice_test_fail()');
  server = await createWsTestServer();
  for (const who of [gm, owner, other]) who.cookie = await server.loginAs(who.id);
});

beforeEach(async () => {
  await setSheet();
  await prisma.character.update({ where: { id: casterId }, data: { data: toJson(casterSheet(['Guidance'])) } });
});
afterEach(() => {
  jest.restoreAllMocks();
  for (const socket of sockets.splice(0)) socket.disconnect();
});
afterAll(async () => {
  await server?.close();
  await prisma.$executeRawUnsafe('DROP TRIGGER IF EXISTS feature_dice_test_fail ON "DiceRoll"');
  await prisma.$executeRawUnsafe('DROP FUNCTION IF EXISTS feature_dice_test_fail()');
  await prisma.featureMapping.deleteMany({ where: { name: { endsWith: run } } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { userId: { in: userIds } } });
  await cleanupCampaigns(campaignIds);
  await cleanupUsers(userIds);
  await prisma.$disconnect();
});

describe('a die added to a roll', () => {
  it('rolls the feature\'s die alone, whatever the client sent, names it in the purpose and spends the use', async () => {
    const socket = await connect(owner);
    const heard = waitForEvent<Rolled>(socket, 'dice.rolled');
    expect((await act(socket, 0, 'Edge', { expression: '1d4+99' })).ok).toBe(true);
    const rolled = await heard;
    expect(rolled.expression).toBe('1d10');
    expect(rolled.breakdown.rolls.map((r) => r.sides)).toEqual([10]);
    expect(rolled.purpose).toMatch(/^Athletics Check \(\+d10 Edge\)/);
    expect(rolled.kind).toBe('check');
    expect((await feature(0)).uses?.used).toBe(1);
  });

  it('is for the rolls it names: a save yes, an attack no, a roll of no kind no, and nothing is spent or logged then', async () => {
    const socket = await connect(owner);
    const before = await rollCount();
    expect((await act(socket, 0, 'Edge', { kind: 'save', purpose: 'Dexterity Save' })).ok).toBe(true);
    await setSheet();
    expect(await act(socket, 0, 'Edge', { kind: 'attack', purpose: 'Longsword Attack' })).toEqual({ ok: false, error: 'Edge is not for this roll' });
    expect((await act(socket, 0, 'Edge', { kind: undefined })).ok).toBe(false);
    expect((await feature(0)).uses?.used).toBe(0);
    expect(await rollCount()).toBe(before + 1);
  });

  it('takes the points a pool die costs, and refuses with too few', async () => {
    const socket = await connect(owner);
    expect((await act(socket, 1, 'Dice Pool')).ok).toBe(true);
    expect((await feature(1)).pool?.used).toBe(2);
    expect((await act(socket, 1, 'Dice Pool')).ok).toBe(true);
    expect((await feature(1)).pool?.used).toBe(4);
    expect(await act(socket, 1, 'Dice Pool')).toEqual({ ok: false, error: 'Dice Pool has 0 left, and this costs 2' });
    expect((await feature(1)).pool?.used).toBe(4);
  });

  it('takes a use of another feature, at the die its level gives, and refuses once they are spent', async () => {
    await setSheet(sheetWith({ bardicUsed: 2 }));
    const socket = await connect(owner);
    const heard = waitForEvent<Rolled>(socket, 'dice.rolled');
    expect((await act(socket, 2, 'Peerless')).ok).toBe(true);
    expect((await heard).expression).toBe('1d8');
    expect((await feature(3)).uses?.used).toBe(3);
    expect(await act(socket, 2, 'Peerless')).toEqual({ ok: false, error: 'No uses of Bardic Inspiration left' });
  });

  it('lets two sockets spending the last use spend it once', async () => {
    const [first, second] = [await connect(owner), await connect(owner)];
    const answers = await Promise.all([act(first, 0, 'Edge'), act(second, 0, 'Edge')]);
    expect(answers.filter((a) => a.ok)).toHaveLength(1);
    expect(answers.find((a) => !a.ok)).toMatchObject({ error: 'No uses of Edge left' });
    expect((await feature(0)).uses?.used).toBe(1);
  });

  it('keeps the use when storing the roll fails: charged and stored are one step', async () => {
    const socket = await connect(owner);
    const before = await rollCount();
    expect((await act(socket, 0, 'Edge', { purpose: 'Athletics boom' })).ok).toBe(false);
    expect((await feature(0)).uses?.used).toBe(0);
    expect(await rollCount()).toBe(before);
    expect((await act(socket, 0, 'Edge')).ok).toBe(true);
    expect((await feature(0)).uses?.used).toBe(1);
  });

  it('is not rolled again by the character\'s reroll rules: a die rolled alone is no d20 test', async () => {
    const socket = await connect(owner);
    diceShow(0, 0, 0);
    const heard = waitForEvent<Rolled>(socket, 'dice.rolled');
    expect((await act(socket, 4, 'Cutting', { kind: 'damage', purpose: 'Goblin Damage', characterId: charId, weapon: true })).ok).toBe(true);
    const rolled = await heard;
    expect(rolled.breakdown.rolls[0].results).toEqual([1]);
    expect(rolled.breakdown.rolls[0].rerolls ?? []).toEqual([]);
  });
});

describe('a die taken off another creature\'s roll', () => {
  it('rolls the die, names it as taken off, and spends the use of Bardic Inspiration', async () => {
    const socket = await connect(owner);
    const heard = waitForEvent<Rolled>(socket, 'dice.rolled');
    expect((await act(socket, 4, 'Cutting', { kind: 'attack', purpose: 'Goblin Attack' })).ok).toBe(true);
    const rolled = await heard;
    expect(rolled.expression).toBe('1d6');
    expect(rolled.purpose).toMatch(/^Goblin Attack \(-d6 Cutting\)/);
    expect((await feature(3)).uses?.used).toBe(1);
  });
});

describe('a d20 that counts as 20', () => {
  it('rolls a plain d20 test with 20 on the d20, names it, and spends the use', async () => {
    const socket = await connect(owner);
    const heard = waitForEvent<Rolled>(socket, 'dice.rolled');
    expect((await act(socket, 5, 'Twenty')).ok).toBe(true);
    const rolled = await heard;
    expect(rolled.expression).toBe('1d20+5');
    expect(rolled.breakdown.rolls[0].results).toEqual([20]);
    expect(rolled.result).toBe(25);
    expect(rolled.purpose).toMatch(/^Athletics Check \(The d20 counts as 20: Twenty\)/);
    expect((await feature(5)).uses?.used).toBe(1);
  });

  it('is never rolled again by Lucky, and refuses a roll with advantage, leaving the use', async () => {
    const socket = await connect(owner);
    const heard = waitForEvent<Rolled>(socket, 'dice.rolled');
    expect((await act(socket, 5, 'Twenty', { characterId: charId })).ok).toBe(true);
    expect((await heard).breakdown.rolls[0].rerolls ?? []).toEqual([]);
    await setSheet();
    expect((await act(socket, 5, 'Twenty', { expression: '2d20kh1+5' })).ok).toBe(false);
    expect((await feature(5)).uses?.used).toBe(0);
  });
});

describe('a reroll', () => {
  it('rolls the d20 test again as it is, says the new roll counts, and spends the use', async () => {
    const socket = await connect(owner);
    const heard = waitForEvent<Rolled>(socket, 'dice.rolled');
    expect((await act(socket, 9, 'Again', { kind: 'save', purpose: 'Dexterity Save', expression: '1d20+3' })).ok).toBe(true);
    const rolled = await heard;
    expect(rolled.expression).toBe('1d20+3');
    expect(rolled.purpose).toMatch(/^Dexterity Save \(Rerolled: Again, the new roll counts\)/);
    expect((await feature(9)).uses?.used).toBe(1);
    expect(await act(socket, 9, 'Again', { kind: 'save', purpose: 'Dexterity Save' })).toEqual({ ok: false, error: 'No uses of Again left' });
  });

  it('is for a save only, and for a d20 test, and spends nothing otherwise', async () => {
    const socket = await connect(owner);
    expect((await act(socket, 9, 'Again', { kind: 'check' })).ok).toBe(false);
    expect((await act(socket, 9, 'Again', { kind: 'save', purpose: 'Dexterity Save', expression: '1d8+3' })).ok).toBe(false);
    expect((await feature(9)).uses?.used).toBe(0);
  });
});

describe('who and what is refused', () => {
  it('refuses another player of the same campaign on every route that spends, and spends nothing', async () => {
    const stranger = await connect(other);
    const before = await rollCount();
    expect((await act(stranger, 0, 'Edge')).ok).toBe(false);
    expect((await act(stranger, 5, 'Twenty')).ok).toBe(false);
    expect((await act(stranger, 9, 'Again', { kind: 'save', purpose: 'Dexterity Save' })).ok).toBe(false);
    const rest = (body: Record<string, unknown>) => other.agent.post(`/api/characters/${charId}/feature-dice/spend`).set('X-Requested-With', 'XMLHttpRequest').send(body);
    expect((await rest({ use: 'die', featureIndex: 0, featureName: 'Edge', kind: 'check' })).status).toBe(404);
    expect((await rest({ use: 'extraD20', featureIndex: 0, featureName: 'Edge', kind: 'check' })).status).toBe(404);
    expect(await rollCount()).toBe(before);
    for (const i of [0, 5, 9]) expect((await feature(i)).uses?.used).toBe(0);
  });

  it('is the owner\'s or the GM\'s, not another player\'s, and answers a stranger as if the character were not there', async () => {
    expect((await act(await connect(other), 0, 'Edge')).ok).toBe(false);
    expect((await feature(0)).uses?.used).toBe(0);
    expect((await act(await connect(gm), 0, 'Edge')).ok).toBe(true);
    expect((await feature(0)).uses?.used).toBe(1);
  });

  it('refuses a feature that is not there by that name, has no action, or is combined with another spend; logs nothing', async () => {
    const socket = await connect(owner);
    const before = await rollCount();
    expect((await act(socket, 1, 'Edge')).ok).toBe(false);
    expect(await act(socket, 8, 'Plain')).toEqual({ ok: false, error: 'Plain rolls no die' });
    expect((await act(socket, 0, 'Edge', { foretold: { characterId: charId, value: 3 } })).ok).toBe(false);
    expect((await act(socket, 0, 'Edge', { extraD20: { characterId: charId, featureIndex: 0, featureName: 'Edge' } })).ok).toBe(false);
    expect(await rollCount()).toBe(before);
    expect((await feature(0)).uses?.used).toBe(0);
  });
});

describe('over REST, for a sheet with no table', () => {
  const over = (who: Who, body: Record<string, unknown>) =>
    who.agent.post(`/api/characters/${charId}/feature-dice/spend`).set('X-Requested-With', 'XMLHttpRequest').send(body);

  it('pays a dice action and says what it rolls, once; refuses a stranger, a roll it is not for and a forged name', async () => {
    expect((await over(other, { use: 'die', featureIndex: 0, featureName: 'Edge', kind: 'check' })).status).toBe(404);
    expect((await over(owner, { use: 'die', featureIndex: 0, featureName: 'Edge', kind: 'attack' })).status).toBe(400);
    expect((await over(owner, { use: 'die', featureIndex: 1, featureName: 'Edge', kind: 'check' })).status).toBe(400);
    expect((await over(owner, { use: 'die', featureIndex: 0, featureName: 'Edge' })).status).toBe(400);
    const answers = await Promise.all([over(owner, { use: 'die', featureIndex: 0, featureName: 'Edge', kind: 'check' }), over(owner, { use: 'die', featureIndex: 0, featureName: 'Edge', kind: 'check' })]);
    expect(answers.map((a) => a.status).sort()).toEqual([200, 400]);
    expect(answers.find((a) => a.status === 200)?.body.die).toEqual({ do: 'add', sides: 10 });
    expect((await feature(0)).uses?.used).toBe(1);
  });

  it('pays the extra d20 of a feature that has one', async () => {
    await setSheet(sheetWith({ extra: { featuresAndTraits: [{ name: 'Spare Roll', description: '', uses: { max: 1, used: 0, recharge: 'long' }, reroll: { type: 'extraD20', on: ['save'] } }] } }));
    expect((await over(owner, { use: 'extraD20', featureIndex: 0, featureName: 'Spare Roll', kind: 'attack' })).status).toBe(400);
    expect((await over(owner, { use: 'extraD20', featureIndex: 0, featureName: 'Spare Roll', kind: 'save' })).status).toBe(200);
    expect((await feature(0)).uses?.used).toBe(1);
    expect((await over(owner, { use: 'extraD20', featureIndex: 0, featureName: 'Spare Roll', kind: 'save' })).status).toBe(400);
  });
});

describe('a cantrip that gives a die', () => {
  const guide = (socket: ClientSocket, extra: Record<string, unknown> = {}) =>
    emit(socket, 'character.die.grant', { fromCharacterId: casterId, spell: 'Guidance', toCharacterId: charId, ...extra });
  const spend = (socket: ClientSocket, extra: Record<string, unknown>) =>
    emit(socket, 'dice.roll', { expression: '1d20+5', characterName: 'Sera', purpose: 'Athletics Check', kind: 'check', grantedDie: { characterId: charId, index: 0, die: 4, from: 'Cleo', featureName: 'Guidance' }, ...extra });

  it('gives the recipient a d4 for checks from a giver who knows it, spending nothing', async () => {
    expect(await guide(await connect(other))).toEqual({ ok: true, die: { die: 4, from: 'Cleo', featureName: 'Guidance', on: ['check'] } });
    expect((await sheetOf(charId)).grantedDice).toEqual([{ die: 4, from: 'Cleo', featureName: 'Guidance', on: ['check'] }]);
  });

  it('refuses a cantrip the giver does not know, a spell that gives no die, and a giver who is not the sender\'s', async () => {
    await prisma.character.update({ where: { id: casterId }, data: { data: toJson(casterSheet(['Light'])) } });
    expect(await guide(await connect(other))).toEqual({ ok: false, error: 'Cleo does not know Guidance' });
    await prisma.character.update({ where: { id: casterId }, data: { data: toJson(casterSheet(['Guidance', 'Bless'])) } });
    expect(await guide(await connect(other), { spell: 'Bless' })).toEqual({ ok: false, error: 'Bless gives no die' });
    expect((await guide(await connect(owner))).ok).toBe(false);
    expect((await sheetOf(charId)).grantedDice).toBeUndefined();
  });

  it('is spent by a check, and refused by an attack, which keeps the die', async () => {
    await guide(await connect(other));
    const socket = await connect(owner);
    expect(await spend(socket, { kind: 'attack', purpose: 'Longsword Attack' })).toEqual({ ok: false, error: 'The Guidance die is not for this roll' });
    expect((await sheetOf(charId)).grantedDice).toHaveLength(1);
    expect((await spend(socket, {})).ok).toBe(true);
    expect((await sheetOf(charId)).grantedDice).toBeUndefined();
  });

  it('rolled alone, is a roll of its own: the die and nothing else', async () => {
    await guide(await connect(other));
    const socket = await connect(owner);
    diceShow(0);
    const heard = waitForEvent<Rolled>(socket, 'dice.rolled');
    expect((await spend(socket, { characterId: charId, grantedDie: { characterId: charId, index: 0, die: 4, from: 'Cleo', featureName: 'Guidance', alone: true } })).ok).toBe(true);
    const rolled = await heard;
    expect(rolled.expression).toBe('1d4');
    expect(rolled.purpose).toMatch(/^Athletics Check \(\+d4 Guidance from Cleo\)/);
    expect(rolled.breakdown.rolls[0].rerolls ?? []).toEqual([]);
    expect((await sheetOf(charId)).grantedDice).toBeUndefined();
  });
});

describe('an instance mapping with a pool die', () => {
  it('reaches the sheet through the feature re-sync, keeps its spent points, and rolls at the table', async () => {
    const name = `Spark Reserve ${run}`;
    const mapping = { pool: { max: 4, used: 0, recharge: 'short' }, die: { do: 'add', on: ['attack', 'check'], die: 8, whose: 'own', amount: 2 } };
    const key = { kind: 'feat', owner: '*', name: name.toLowerCase() };
    expect((await admin.agent.put('/api/admin/feature-mappings').send({ ...key, mapping: { ...mapping, die: { ...mapping.die, die: 7 } } })).status).toBe(400);
    expect((await admin.agent.put('/api/admin/feature-mappings').send({ ...key, mapping })).status).toBe(200);
    await setSheet({ ...blank(), characterName: 'Sera', classes: [{ name: 'Bard', level: 5 }], featuresAndTraits: [{ name, description: '', origin: { kind: 'feat', owner: 'Anything' }, pool: { max: 4, used: 1, recharge: 'short' }, blocksMode: { pool: 'manual' } }] });
    const synced = await owner.agent.post(`/api/characters/${charId}/feature-sync`).send({});
    expect(synced.status).toBe(200);
    expect(((await sheetOf(charId)).featuresAndTraits as Array<Record<string, unknown>>)[0]).toMatchObject({ die: mapping.die, pool: { max: 4, used: 1 }, blocksMode: { die: 'computed', pool: 'manual' } });
    expect((await act(await connect(owner), 0, name)).ok).toBe(true);
    expect((await feature(0)).pool?.used).toBe(3);
  });
});
