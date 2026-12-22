/**
 * A 5E sheet's feature building blocks at the table (rules/fifthEdition.ts,
 * utils/featureSpend.ts, services/dice.ts):
 *
 * - `character.die.grant`: a feature's die given to another character of the
 *   campaign, one use spent, both sheets in one transaction; the giver's owner
 *   or the GM only, a recipient of this campaign only.
 * - `dice.roll` with `grantedDie`: the die added to the roll and taken off the
 *   sheet, once, and only the die the sheet holds; kept when the roll fails to
 *   store.
 * - `dice.roll` with `extraD20`: one use spent for one more d20, likewise.
 * - `dice.roll` with `characterId`: the character's reroll rules applied to the
 *   dice and named in the purpose.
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
const blank = () => getBlankTemplate(GameSystem.FIFTH_EDITION).data as Record<string, unknown>;

const bardSheet = (used = 0) => ({
  ...blank(),
  characterName: 'Lia',
  classes: [{ name: 'Bard', level: 5 }],
  featuresAndTraits: [
    { name: 'Song of Rest', description: '' },
    {
      name: 'Bardic Inspiration',
      description: '',
      uses: { max: 3, used, recharge: 'long' },
      grant: { die: { class: 'bard', steps: [{ level: 1, value: 6 }, { level: 5, value: 8 }, { level: 10, value: 10 }, { level: 15, value: 12 }] } },
    },
  ],
});
const INSPIRATION = { die: 8, from: 'Lia', featureName: 'Bardic Inspiration' };
const fighterSheet = (grantedDice?: unknown[], extraUsed = 0) => ({
  ...blank(),
  characterName: 'Brann',
  classes: [{ name: 'Fighter', level: 5 }],
  featuresAndTraits: [
    { name: 'Lucky', description: '', reroll: { type: 'reroll', on: ['attack', 'check', 'save'], atMost: 1 } },
    { name: 'Great Weapon Fighting', description: '', reroll: { type: 'reroll', on: ['damage'], atMost: 2, weaponOnly: true } },
    { name: 'Second Chance', description: '', uses: { max: 2, used: extraUsed, recharge: 'long' }, reroll: { type: 'extraD20', on: ['attack', 'check', 'save'] } },
  ],
  ...(grantedDice && { grantedDice }),
});

type Who = { id: string; agent: ReturnType<typeof request.agent>; cookie: string };
let server: WsTestServer;
const userIds: string[] = [];
const campaignIds: string[] = [];
const sockets: ClientSocket[] = [];
let gm: Who;
let bardOwner: Who;
let fighterOwner: Who;
let spectator: Who;
let campaignId: string;
let bardId: string;
let fighterId: string;

async function signedIn(displayName: string): Promise<Who> {
  const user = await createTestUser({ displayName });
  userIds.push(user.id);
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
  return { id: user.id, agent, cookie: '' };
}

const sheetOf = async (id: string) => (await prisma.character.findUniqueOrThrow({ where: { id } })).data as Record<string, unknown>;
const heldDice = async () => (await sheetOf(fighterId)).grantedDice;
const featureUsed = async (id: string, index: number) => ((await sheetOf(id)).featuresAndTraits as Array<{ uses?: { used: number } }>)[index].uses?.used;
const setSheets = async (fighter: Record<string, unknown> = fighterSheet(), bard: Record<string, unknown> = bardSheet()) => {
  await prisma.character.update({ where: { id: fighterId }, data: { data: toJson(fighter) } });
  await prisma.character.update({ where: { id: bardId }, data: { data: toJson(bard) } });
};
const rollCount = () => prisma.diceRoll.count({ where: { campaignId } });
const connect = async (who: Who) => {
  const socket = await server.connectAndAuth(who.cookie, campaignId);
  sockets.push(socket);
  return socket;
};
type Answer = { ok: true; id?: string; die?: unknown; warning?: string } | { ok: false; error: string };
const emit = (socket: ClientSocket, event: string, data: Record<string, unknown>) => new Promise<Answer>((resolve) => socket.emit(event, data, resolve));
const roll = (socket: ClientSocket, extra: Record<string, unknown>) =>
  emit(socket, 'dice.roll', { expression: '1d20+5', characterName: 'Brann', purpose: 'Longsword Attack', kind: 'attack', ...extra });
const grant = (socket: ClientSocket, extra: Record<string, unknown> = {}) =>
  emit(socket, 'character.die.grant', { fromCharacterId: bardId, featureIndex: 1, featureName: 'Bardic Inspiration', toCharacterId: fighterId, ...extra });
const spendDie = (socket: ClientSocket, die: Record<string, unknown> = INSPIRATION, extra: Record<string, unknown> = {}) =>
  roll(socket, { grantedDie: { characterId: fighterId, index: 0, ...die }, ...extra });
const extraD20 = (socket: ClientSocket, extra: Record<string, unknown> = {}) =>
  roll(socket, { extraD20: { characterId: fighterId, featureIndex: 2, featureName: 'Second Chance' }, ...extra });

/**
 * Math.random giving these values first, then as always; the dice parser rolls by it. The server checks an expression
 * by rolling it once (parseDiceExpression), so the first die or dice of each call are that check's.
 */
function diceShow(...values: number[]) {
  const real = Math.random;
  return jest.spyOn(Math, 'random').mockImplementation(() => (values.length ? values.shift()! : real()));
}

beforeAll(async () => {
  [gm, bardOwner, fighterOwner, spectator] = [await signedIn('GM'), await signedIn('Bard'), await signedIn('Fighter'), await signedIn('Watcher')];
  const campaign = await createTestCampaign(gm.id, { gameSystem: 'FIFTH_EDITION' });
  campaignId = campaign.id;
  campaignIds.push(campaignId);
  bardId = (await prisma.character.create({ data: { userId: bardOwner.id, campaignId, name: 'Lia', gameSystem: 'FIFTH_EDITION', data: toJson(bardSheet()) } })).id;
  fighterId = (await prisma.character.create({ data: { userId: fighterOwner.id, campaignId, name: 'Brann', gameSystem: 'FIFTH_EDITION', data: toJson(fighterSheet()) } })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: gm.id, campaignId, role: 'GM', characterIds: [] },
      { userId: bardOwner.id, campaignId, role: 'PLAYER', characterIds: [bardId] },
      { userId: fighterOwner.id, campaignId, role: 'PLAYER', characterIds: [fighterId] },
      { userId: spectator.id, campaignId, role: 'SPECTATOR', characterIds: [] },
    ],
  });
  // A roll whose purpose says so fails to store, to see what it spent come back.
  await prisma.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION feature_blocks_test_fail() RETURNS trigger AS $$ BEGIN IF NEW.purpose LIKE '%boom%' THEN RAISE EXCEPTION 'forced failure'; END IF; RETURN NEW; END $$ LANGUAGE plpgsql`);
  await prisma.$executeRawUnsafe('CREATE TRIGGER feature_blocks_test_fail BEFORE INSERT ON "DiceRoll" FOR EACH ROW EXECUTE FUNCTION feature_blocks_test_fail()');
  server = await createWsTestServer();
  for (const who of [gm, bardOwner, fighterOwner, spectator]) who.cookie = await server.loginAs(who.id);
});

beforeEach(() => setSheets());
afterEach(() => {
  jest.restoreAllMocks();
  for (const socket of sockets.splice(0)) socket.disconnect();
});

afterAll(async () => {
  await server?.close();
  await prisma.$executeRawUnsafe('DROP TRIGGER IF EXISTS feature_blocks_test_fail ON "DiceRoll"');
  await prisma.$executeRawUnsafe('DROP FUNCTION IF EXISTS feature_blocks_test_fail()');
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { userId: { in: userIds } } });
  await cleanupCampaigns(campaignIds);
  await cleanupUsers(userIds);
  await prisma.$disconnect();
});

describe('granting a die', () => {
  it('spends one use of the feature and gives the recipient the die at the giver\'s level, both sheets refreshed', async () => {
    const [bardSocket, fighterSocket] = [await connect(bardOwner), await connect(fighterOwner)];
    type Update = { characterId: string; character?: { data: Record<string, unknown> } };
    const updates: Update[] = [];
    fighterSocket.on('character.updated', (u: Update) => updates.push(u));
    const answer = await grant(bardSocket);
    expect(answer).toEqual({ ok: true, die: INSPIRATION });
    expect(await featureUsed(bardId, 1)).toBe(1);
    expect(await heldDice()).toEqual([INSPIRATION]);
    await new Promise((r) => setTimeout(r, 200));
    expect(updates.map((u) => u.characterId).sort()).toEqual([bardId, fighterId].sort());
    expect(updates.find((u) => u.characterId === fighterId)?.character?.data.grantedDice).toEqual([INSPIRATION]);
  });

  it('refuses a second Bardic Inspiration die, whoever gave the first, and spends no use', async () => {
    const socket = await connect(bardOwner);
    expect((await grant(socket)).ok).toBe(true);
    const refusal = { ok: false, error: 'This character already holds a Bardic Inspiration die, and may hold only one at a time.' };
    expect(await grant(socket)).toEqual(refusal);
    expect(await featureUsed(bardId, 1)).toBe(1);
    const another = { ...INSPIRATION, die: 6, from: 'Somebody Else' };
    await setSheets(fighterSheet([another]));
    expect(await grant(socket)).toEqual(refusal);
    expect(await featureUsed(bardId, 1)).toBe(0);
    expect(await heldDice()).toEqual([another]);
  });

  it('the roster names the inspiration die held to every reader of the sheet, and a GM creature\'s to no player', async () => {
    const dice = [{ ...INSPIRATION, featureName: 'Guidance' }, INSPIRATION];
    await setSheets(fighterSheet(dice));
    const npc = await prisma.character.create({ data: { userId: gm.id, campaignId, name: 'Ogre', gameSystem: 'FIFTH_EDITION', data: toJson(fighterSheet(dice)) } });
    const gmsSheets = (characterIds: string[]) => prisma.campaignMembership.updateMany({ where: { userId: gm.id, campaignId }, data: { characterIds } });
    await gmsSheets([npc.id]);
    try {
      const seen = async (who: Who) => {
        const { body } = await who.agent.get(`/api/campaigns/${campaignId}/characters`).expect(200);
        return Object.fromEntries((body.roster as Array<{ characters: Array<{ id: string; inspirationDie?: unknown }> }>).flatMap((m) => m.characters).map((c) => [c.id, c.inspirationDie]));
      };
      const held = { die: INSPIRATION.die, from: INSPIRATION.from };
      expect(await seen(gm)).toEqual({ [npc.id]: held, [bardId]: undefined, [fighterId]: held });
      expect(await seen(bardOwner)).toEqual({ [bardId]: undefined, [fighterId]: held });
    } finally {
      await gmsSheets([]);
      await prisma.character.delete({ where: { id: npc.id } });
    }
  });

  it('gives beside another feature\'s die, and refuses once the uses are spent', async () => {
    const guidance = { die: 4, from: 'Cleo', featureName: 'Guidance' };
    await setSheets(fighterSheet([guidance]), bardSheet(2));
    const socket = await connect(bardOwner);
    expect((await grant(socket)).ok).toBe(true);
    expect(await heldDice()).toEqual([guidance, INSPIRATION]);
    await setSheets(fighterSheet(), bardSheet(3));
    expect(await grant(socket)).toEqual({ ok: false, error: 'No uses of Bardic Inspiration left' });
  });

  it('is the giver\'s owner\'s or the DM\'s to send: not the recipient\'s owner, not a spectator', async () => {
    expect((await grant(await connect(fighterOwner))).ok).toBe(false);
    expect((await grant(await connect(spectator))).ok).toBe(false);
    expect(await featureUsed(bardId, 1)).toBe(0);
    expect(await heldDice()).toBeUndefined();
    expect((await grant(await connect(gm))).ok).toBe(true);
    expect(await heldDice()).toEqual([INSPIRATION]);
  });

  it('answers a recipient of another table as if it were not there, and changes neither sheet', async () => {
    const elsewhere = await createTestCampaign(gm.id, { gameSystem: 'FIFTH_EDITION' });
    campaignIds.push(elsewhere.id);
    const foreign = await prisma.character.create({ data: { userId: fighterOwner.id, campaignId: elsewhere.id, name: 'Elsewhere', gameSystem: 'FIFTH_EDITION', data: toJson(fighterSheet()) } });
    expect(await grant(await connect(bardOwner), { toCharacterId: foreign.id })).toEqual({ ok: false, error: 'Character not found' });
    expect(await featureUsed(bardId, 1)).toBe(0);
    expect((await sheetOf(foreign.id)).grantedDice).toBeUndefined();
  });

  it('refuses a feature that is not there by that name, or grants no die', async () => {
    const socket = await connect(bardOwner);
    expect(await grant(socket, { featureIndex: 0 })).toEqual({ ok: false, error: 'The features changed meanwhile: Bardic Inspiration is no longer there' });
    expect(await grant(socket, { featureIndex: 0, featureName: 'Song of Rest' })).toEqual({ ok: false, error: 'Song of Rest grants no die' });
    expect(await heldDice()).toBeUndefined();
  });

  it('lets two tabs granting the last use grant once', async () => {
    await setSheets(fighterSheet(), bardSheet(2));
    const [first, second] = [await connect(bardOwner), await connect(bardOwner)];
    const answers = await Promise.all([grant(first), grant(second)]);
    expect(answers.filter((a) => a.ok)).toHaveLength(1);
    expect(await featureUsed(bardId, 1)).toBe(3);
    expect(await heldDice()).toEqual([INSPIRATION]);
  });
});

describe('spending a granted die in a roll', () => {
  beforeEach(() => setSheets(fighterSheet([INSPIRATION])));

  it('adds the die to the roll, names it in the purpose and takes it off the sheet', async () => {
    const socket = await connect(fighterOwner);
    const heard = waitForEvent<{ expression: string; purpose: string; breakdown: { rolls: Array<{ sides?: number }> } }>(socket, 'dice.rolled');
    expect((await spendDie(socket)).ok).toBe(true);
    const rolled = await heard;
    expect(rolled.expression).toBe('1d20+5+1d8');
    expect(rolled.breakdown.rolls.filter((r) => r.sides).map((r) => r.sides)).toEqual([20, 8]);
    expect(rolled.purpose).toMatch(/^Longsword Attack \(\+d8 Bardic Inspiration from Lia\)/);
    expect(await heldDice()).toBeUndefined();
  });

  it('refuses a forged die: another size, another giver, another feature, an index it does not hold; logs no roll', async () => {
    const socket = await connect(fighterOwner);
    const before = await rollCount();
    for (const forged of [{ ...INSPIRATION, die: 12 }, { ...INSPIRATION, from: 'Someone' }, { ...INSPIRATION, featureName: 'Rally' }, { ...INSPIRATION, index: 1 }, { ...INSPIRATION, die: 7 }]) {
      expect((await spendDie(socket, forged)).ok).toBe(false);
    }
    expect(await heldDice()).toEqual([INSPIRATION]);
    expect(await rollCount()).toBe(before);
  });

  it('lets two sockets spending a die held once spend it once', async () => {
    const [first, second] = [await connect(fighterOwner), await connect(fighterOwner)];
    const answers = await Promise.all([spendDie(first), spendDie(second)]);
    expect(answers.filter((a) => a.ok)).toHaveLength(1);
    expect(answers.find((a) => !a.ok)).toMatchObject({ error: 'The sheet holds no d8 Bardic Inspiration die from Lia there' });
    expect(await heldDice()).toBeUndefined();
  });

  it('keeps the die when storing the roll fails: spent and stored are one step', async () => {
    const socket = await connect(fighterOwner);
    const before = await rollCount();
    expect((await spendDie(socket, INSPIRATION, { purpose: 'Longsword boom' })).ok).toBe(false);
    expect(await heldDice()).toEqual([INSPIRATION]);
    expect(await rollCount()).toBe(before);
    expect((await spendDie(socket)).ok).toBe(true);
    expect(await heldDice()).toBeUndefined();
  });

  it('gives back a foretold value spent in the same roll when the die is refused', async () => {
    await setSheets({ ...fighterSheet([INSPIRATION]), featuresAndTraits: [{ name: 'Foreseer', description: '', foretold: { count: 2 } }] as unknown[], foretoldRolls: [17] });
    const socket = await connect(fighterOwner);
    expect((await spendDie(socket, { ...INSPIRATION, die: 12 }, { foretold: { characterId: fighterId, value: 17 } })).ok).toBe(false);
    expect((await sheetOf(fighterId)).foretoldRolls).toEqual([17]);
    expect(await heldDice()).toEqual([INSPIRATION]);
  });

  it('is the owner\'s or the DM\'s to spend, not another player\'s', async () => {
    expect((await spendDie(await connect(bardOwner))).ok).toBe(false);
    expect((await spendDie(await connect(spectator))).ok).toBe(false);
    expect(await heldDice()).toEqual([INSPIRATION]);
    expect((await spendDie(await connect(gm))).ok).toBe(true);
    expect(await heldDice()).toBeUndefined();
  });

  it('spends without a table over REST, once, and refuses a forged die and anyone else', async () => {
    const over = (who: Who, body: Record<string, unknown>) =>
      who.agent.post(`/api/characters/${fighterId}/granted-dice/spend`).set('X-Requested-With', 'XMLHttpRequest').send(body);
    expect((await over(bardOwner, { index: 0, ...INSPIRATION })).status).toBe(404);
    expect((await over(fighterOwner, { index: 0, ...INSPIRATION, die: 6 })).status).toBe(400);
    expect((await over(fighterOwner, { index: 0, die: 8 })).status).toBe(400);
    const answers = await Promise.all([over(fighterOwner, { index: 0, ...INSPIRATION }), over(fighterOwner, { index: 0, ...INSPIRATION })]);
    expect(answers.map((a) => a.status).sort()).toEqual([200, 400]);
    expect(await heldDice()).toBeUndefined();
  });

  it('drops one of two like dice where the same view drops one twice', async () => {
    const guidance = { die: 4, from: 'Cleo', featureName: 'Guidance' };
    await setSheets(fighterSheet([guidance, guidance]));
    const drop = () => fighterOwner.agent.post(`/api/characters/${fighterId}/granted-dice/spend`).set('X-Requested-With', 'XMLHttpRequest').send({ index: 0, ...guidance, copies: 2, drop: true });
    expect((await drop()).status).toBe(200);
    expect((await drop()).status).toBe(400);
    expect(await heldDice()).toEqual([guidance]);
  });

  it('is dropped unrolled by the owner or the GM, a Guidance die too, and by nobody else', async () => {
    const guidance = { die: 4, from: 'Cleo', featureName: 'Guidance' };
    await setSheets(fighterSheet([INSPIRATION, guidance]));
    const drop = (who: Who, body: Record<string, unknown>) =>
      who.agent.post(`/api/characters/${fighterId}/granted-dice/spend`).set('X-Requested-With', 'XMLHttpRequest').send({ ...body, drop: true });
    for (const who of [bardOwner, spectator]) expect((await drop(who, { index: 0, ...INSPIRATION })).status).toBe(404);
    expect((await drop(fighterOwner, { index: 1, ...INSPIRATION })).status).toBe(400);
    const before = await rollCount();
    expect((await drop(fighterOwner, { index: 1, ...guidance })).status).toBe(200);
    expect(await heldDice()).toEqual([INSPIRATION]);
    expect((await drop(gm, { index: 0, ...INSPIRATION })).status).toBe(200);
    expect(await heldDice()).toBeUndefined();
    expect(await rollCount()).toBe(before);
  });
});

describe('spending a use for an extra d20', () => {
  it('rolls one more d20 with the roll\'s modifiers and spends one use', async () => {
    const socket = await connect(fighterOwner);
    const heard = waitForEvent<{ expression: string; purpose: string }>(socket, 'dice.rolled');
    expect((await extraD20(socket, { expression: '2d20kh1+5' })).ok).toBe(true);
    const rolled = await heard;
    expect(rolled.expression).toBe('1d20+5');
    expect(rolled.purpose).toMatch(/^Longsword Attack \(Extra d20: Second Chance\)/);
    expect(await featureUsed(fighterId, 2)).toBe(1);
  });

  it('lets two sockets spending the last use spend it once, and refuses with none left', async () => {
    await setSheets(fighterSheet(undefined, 1));
    const [first, second] = [await connect(fighterOwner), await connect(fighterOwner)];
    const answers = await Promise.all([extraD20(first), extraD20(second)]);
    expect(answers.filter((a) => a.ok)).toHaveLength(1);
    expect(answers.find((a) => !a.ok)).toMatchObject({ error: 'No uses of Second Chance left' });
    expect(await featureUsed(fighterId, 2)).toBe(2);
  });

  it('keeps the use when storing the roll fails, and refuses a forged feature or a roll it is not for', async () => {
    const socket = await connect(fighterOwner);
    expect((await extraD20(socket, { purpose: 'boom' })).ok).toBe(false);
    expect(await featureUsed(fighterId, 2)).toBe(0);
    expect((await roll(socket, { extraD20: { characterId: fighterId, featureIndex: 0, featureName: 'Lucky' } })).ok).toBe(false);
    expect((await extraD20(socket, { kind: 'damage', expression: '1d20' })).ok).toBe(false);
    expect((await extraD20(socket, { expression: '1d8+1d20' })).ok).toBe(false);
    expect((await extraD20(socket, { foretold: { characterId: fighterId, value: 3 } })).ok).toBe(false);
    expect((await extraD20(await connect(bardOwner))).ok).toBe(false);
    expect(await featureUsed(fighterId, 2)).toBe(0);
  });
});

describe('reroll rules in a roll', () => {
  it('roll a natural 1 on the d20 again once, and name it in the purpose and the breakdown', async () => {
    const socket = await connect(fighterOwner);
    diceShow(0.3, 0, 0.5);
    const heard = waitForEvent<{ result: number; purpose: string; breakdown: { rolls: Array<{ results?: number[]; rerolls?: unknown[] }> } }>(socket, 'dice.rolled');
    expect((await roll(socket, { characterId: fighterId })).ok).toBe(true);
    const rolled = await heard;
    expect(rolled.breakdown.rolls[0].results).toEqual([11]);
    expect(rolled.breakdown.rolls[0].rerolls).toEqual([{ index: 0, from: 1, to: 11, reason: 'Lucky' }]);
    expect(rolled.result).toBe(16);
    expect(rolled.purpose).toBe('Longsword Attack (Lucky: 1 → 11)');
  });

  it('roll 1s and 2s on a weapon\'s damage dice again, and not on damage that is no weapon\'s', async () => {
    const socket = await connect(fighterOwner);
    type Rolled = { purpose: string; breakdown: { rolls: Array<{ results?: number[]; rerolls?: unknown[] }> } };
    diceShow(0.3, 0.3, 0, 0.95, 0.5);
    let heard = waitForEvent<Rolled>(socket, 'dice.rolled');
    expect((await roll(socket, { characterId: fighterId, kind: 'damage', weapon: true, expression: '2d6+3', purpose: 'Greatsword Damage' })).ok).toBe(true);
    let rolled = await heard;
    expect(rolled.breakdown.rolls[0].results).toEqual([6, 4]);
    expect(rolled.purpose).toBe('Greatsword Damage (Great Weapon Fighting: 1 → 6)');
    diceShow(0.3, 0, 0.95);
    heard = waitForEvent<Rolled>(socket, 'dice.rolled');
    expect((await roll(socket, { characterId: fighterId, kind: 'damage', expression: '1d6', purpose: 'Fire Damage' })).ok).toBe(true);
    rolled = await heard;
    expect(rolled.breakdown.rolls[0].results).toEqual([1]);
    expect(rolled.breakdown.rolls[0]).not.toHaveProperty('rerolls');
  });

  it('keep to the weapon\'s own dice, never a rider\'s', async () => {
    const socket = await connect(fighterOwner);
    // The check rolls both terms once (three dice), then the sword's 4 and 5 and the rider's 1.
    diceShow(0.3, 0.3, 0.3, 0.6, 0.7, 0);
    const heard = waitForEvent<{ breakdown: { rolls: Array<{ results?: number[]; rerolls?: unknown[] }> } }>(socket, 'dice.rolled');
    const damageParts = [{ expression: '2d6', type: 'slashing' }, { expression: '1d8', type: 'radiant' }];
    expect((await roll(socket, { characterId: fighterId, kind: 'damage', weapon: true, expression: '2d6+1d8', damageParts, purpose: 'Greatsword Damage' })).ok).toBe(true);
    const dice = (await heard).breakdown.rolls.filter((r) => r.results);
    expect(dice.map((r) => r.results)).toEqual([[4, 5], [1]]);
    expect(dice.some((r) => r.rerolls)).toBe(false);
  });

  it('apply to a roll for the character\'s token, for those who may spend for it, and tell no rule of one the table may not name', async () => {
    type Rolled = { purpose: string; breakdown: { rolls: Array<{ results?: number[]; rerolls?: Array<{ reason: string }> }> } };
    const token = { id: 'brann', name: 'Brann', x: 0, y: 0, size: 1, imageUrl: '', visible: true, disposition: 'friendly', characterId: fighterId };
    const map = await prisma.map.create({ data: { campaignId, name: 'Field', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 20, annotations: [], tokens: toJson([token]) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: map.id } });
    const socket = await connect(gm);
    const rolled = async (from: ClientSocket, more: Record<string, unknown> = {}) => {
      diceShow(0.3, 0, 0.5);
      const heard = waitForEvent<Rolled>(from, 'dice.rolled');
      expect((await roll(from, { kind: 'save', purpose: 'Dexterity Save', tokenId: token.id, mapId: map.id, ...more })).ok).toBe(true);
      const answer = await heard;
      jest.restoreAllMocks();
      return answer;
    };
    expect((await rolled(socket)).purpose).toBe('Dexterity Save (Lucky: 1 → 11)');
    // Another player's click on the token is no roll of its owner: rolled plainly, not refused.
    expect((await rolled(await connect(bardOwner))).breakdown.rolls[0].results).toEqual([1]);
    await prisma.map.update({ where: { id: map.id }, data: { tokens: toJson([{ ...token, nameHidden: true }]) } });
    const kept = await rolled(socket);
    expect(kept.breakdown.rolls[0].results).toEqual([11]);
    expect(JSON.stringify(kept)).not.toContain('Lucky');
    // An NPC sheet's token by its public name: the players do not read the sheet, so not its rule either, a creature named in the roll or not.
    const npc = await prisma.character.create({ data: { userId: gm.id, campaignId, name: 'Orvane', gameSystem: 'FIFTH_EDITION', data: toJson(fighterSheet()) } });
    await prisma.map.update({ where: { id: map.id }, data: { tokens: toJson([{ ...token, name: 'Guard', characterId: npc.id }]) } });
    for (const named of [{ characterName: undefined }, { characterName: 'Orvane' }]) {
      const guard = await rolled(socket, named);
      expect(guard.breakdown.rolls[0].results).toEqual([11]);
      expect(guard.purpose).toBe('Dexterity Save (Reroll: 1 → 11)');
    }
    await prisma.character.delete({ where: { id: npc.id } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
    await prisma.map.delete({ where: { id: map.id } });
  });

  it('are the rolling character\'s own: another player\'s character\'s rules are refused', async () => {
    expect((await roll(await connect(bardOwner), { characterId: fighterId })).ok).toBe(false);
  });

  it('do not stop the GM\'s roll from a sheet whose owner left the table', async () => {
    const gone = await prisma.character.create({ data: { userId: (await createTestUser({ displayName: 'Gone' }).then((u) => (userIds.push(u.id), u))).id, campaignId, name: 'Wren', gameSystem: 'FIFTH_EDITION', data: toJson(fighterSheet()) } });
    const socket = await connect(gm);
    diceShow(0.3, 0, 0.5);
    const heard = waitForEvent<{ breakdown: { rolls: Array<{ results?: number[] }> } }>(socket, 'dice.rolled');
    expect((await roll(socket, { characterId: gone.id })).ok).toBe(true);
    expect((await heard).breakdown.rolls[0].results).toEqual([1]);
  });
});
