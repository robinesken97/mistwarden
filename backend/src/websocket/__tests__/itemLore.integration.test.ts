// Added for Mistwarden on 2027-01-02.
/**
 * Sentient items (services/itemLore.ts): what the DM keeps and shows, what a save keeps, how it goes with an unidentified item, and
 * the contest and the control of a thwarted item, by the campaign's automation. That a player learns nothing of a mind the
 * row does not show is swept in roleLeakSweep.integration.test.ts.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import request from 'supertest';
import { prisma } from '../../config/database';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { cleanupCampaigns, cleanupUsers, createTestCampaign, createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { createWsTestServer, type WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { getBlankCharacterTemplate } from '../../validators/game-systems';
import { GameSystem } from '../../game-systems';
import { toJson } from '../../utils/prisma-json';
import { collectModifiers } from '../../utils/rules/effects/evaluate';
import { Prisma } from '@prisma/client';
import { restMinds } from '../../services/itemLore';
import { passCalendar } from '../../services/calendar';
import { passTime } from '../../services/effectClock';
import { getSocketInstance } from '../utils';

jest.setTimeout(30000);

type Row = Record<string, unknown>;
const app = createTestApp();
const SWORD = 'Ford sword';
const MIND = { scores: { int: 12, wis: 10, cha: 16 }, voice: 'speech', senses: { hearing: 60, darkvision: 60 }, languages: ['Common', 'Elvish'], purpose: 'Guard the ford' };
const users: string[] = [];
const campaigns: string[] = [];
let server: WsTestServer;
let gm: request.Agent;
let player: { id: string; agent: request.Agent };
let campaignId: string;
let heroId: string;

async function signIn(name: string) {
  const user = await createTestUser({ displayName: name });
  users.push(user.id);
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
  return { id: user.id, agent };
}
const sheet = (inventory: Row[] = []) => ({ ...(getBlankCharacterTemplate(GameSystem.FIFTH_EDITION) as Row), characterName: 'Mira', inventory });
const sword = (more: Row = {}): Row => ({ name: SWORD, quantity: 1, ...more });
const hero = () => prisma.character.findUniqueOrThrow({ where: { id: heroId } });
const inventoryNow = async () => ((await hero()).data as { inventory: Row[] }).inventory;
const base = () => `/api/campaigns/${campaignId}/characters/${heroId}`;
const keep = (body: object) => gm.put(`${base()}/item-lore`).send(body);
const lore = (step: string, body: object) => gm.post(`${base()}/item-lore/${step}`).send(body);
const list = async () => ((await gm.get(`${base()}/item-secrets`)).body.lore ?? []) as Array<Row & { id: string; rows: Row[] }>;
const kept = async (mind: object = MIND): Promise<string> => {
  const res = await keep({ inventoryIndex: 0, expectedName: SWORD, mind });
  expect(res.status).toBe(200);
  return res.body.lore.id;
};
const automate = (effects: string) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects } } });
const charms = () => prisma.activeEffect.findMany({ where: { campaignId, targetCharacterId: heroId } });

beforeAll(async () => {
  server = await createWsTestServer();
  const dm = await signIn('Lore DM');
  gm = dm.agent;
  player = await signIn('Lore Player');
  campaignId = (await createTestCampaign(dm.id, { gameSystem: 'FIFTH_EDITION' })).id;
  campaigns.push(campaignId);
  await prisma.campaignMembership.createMany({ data: [
    { userId: dm.id, campaignId, role: 'GM', characterIds: [] }, { userId: player.id, campaignId, role: 'PLAYER', characterIds: [] },
  ] });
});
beforeEach(async () => {
  await automate('auto');
  heroId = (await prisma.character.create({ data: { userId: player.id, campaignId, name: 'Mira', gameSystem: 'FIFTH_EDITION', data: toJson(sheet([sword()])) } })).id;
});
afterEach(async () => {
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { userId: player.id } });
});
afterAll(async () => {
  await server?.close();
  await cleanupCampaigns(campaigns);
  await cleanupUsers(users);
  await prisma.$disconnect();
});

describe('a mind the DM keeps', () => {
  it('writes nothing to the character, and is changed and taken away the same way', async () => {
    const before = await hero();
    const id = await kept();
    expect(await list()).toEqual([{ id, visibleName: SWORD, mind: MIND, controlDc: 15, rows: [{ inventoryIndex: 0, quantity: 1 }] }]);
    const rolled = await keep({ secretId: id, mind: { scores: 'roll' } });
    for (const score of Object.values(rolled.body.lore.mind.scores)) { expect(score).toBeGreaterThanOrEqual(3); expect(score).toBeLessThanOrEqual(18); }
    expect((await keep({ secretId: id, mind: null })).status).toBe(200);
    expect(await list()).toEqual([]);
    expect(await hero()).toEqual(before);
  });

  it('is not taken for a curse or an unidentified item', async () => {
    const id = await kept();
    expect((await gm.get(`${base()}/item-secrets`)).body.secrets).toEqual([]);
    expect((await gm.put(`${base()}/item-curses`).send({ secretId: id, curse: { text: 'x' } })).status).toBe(404);
    expect((await gm.put(`${base()}/item-curses`).send({ inventoryIndex: 0, expectedName: SWORD, curse: { text: 'x' } })).status).toBe(200);
    expect(await list()).toHaveLength(1);
  });

  it('shows the fields the DM picks, keeps them through a player\'s save, and takes them back', async () => {
    const id = await kept();
    const row = { secretId: id, inventoryIndex: 0, expectedName: SWORD };
    expect((await lore('show', { ...row, mind: ['voice', 'languages'] })).status).toBe(200);
    const shown = { voice: 'speech', languages: ['Common', 'Elvish'] };
    expect(await inventoryNow()).toEqual([sword({ mind: shown })]);
    const save = (inventory: Row[]) => player.agent.put(`/api/characters/${heroId}`).send({ data: sheet(inventory) });
    expect((await save([sword({ equipped: true, mind: { purpose: 'Mine' } })])).status).toBe(200);
    expect(await inventoryNow()).toEqual([sword({ equipped: true, mind: shown })]);
    expect((await lore('show', { ...row, mind: [] })).status).toBe(200);
    expect(await inventoryNow()).toEqual([sword({ equipped: true })]);
    expect((await lore('show', { ...row, expectedName: 'Rope', mind: [] })).status).toBe(409);
  });

  it('goes with the item as it is made unidentified and identified again', async () => {
    const id = await kept();
    const hid = await gm.post(`${base()}/inventory`).send({ inventoryIndex: 0, expectedName: SWORD, unidentified: { name: 'Wet blade' } });
    expect(hid.status).toBe(200);
    expect(await list()).toMatchObject([{ id, visibleName: 'Wet blade', rows: [{ inventoryIndex: 0 }] }]);
    expect((await gm.post(`${base()}/item-secrets/${hid.body.secret.id}/identify`).send({ how: 'dm', inventoryIndex: 0, expectedName: 'Wet blade' })).status).toBe(200);
    expect(await list()).toMatchObject([{ id, visibleName: SWORD, rows: [{ inventoryIndex: 0 }] }]);
  });

  it('is the DM\'s alone', async () => {
    const id = await kept();
    expect((await player.agent.put(`${base()}/item-lore`).send({ secretId: id, mind: null })).status).toBe(403);
    for (const step of ['show', 'contest', 'control']) expect((await player.agent.post(`${base()}/item-lore/${step}`).send({ secretId: id })).status).toBe(403);
  });
});

describe('the contest', () => {
  it('is rolled, the item\'s side and that of an owner who knows of no mind in secret', async () => {
    const id = await kept();
    const res = await lore('contest', { secretId: id, demand: 'Guard the ford' });
    expect(res.status).toBe(200);
    const { totals, winner, bonus } = res.body;
    expect(bonus).toEqual({ item: 3, owner: expect.any(Number) });
    expect(winner).toBe(totals.item > totals.owner ? 'item' : totals.item < totals.owner ? 'owner' : 'tie');
    const rolls = await prisma.diceRoll.findMany({ where: { campaignId }, orderBy: { rolledAt: 'desc' }, take: 2 });
    expect(rolls.map((r) => r.secret)).toEqual([true, true]);
  });

  it('takes totals from the table, and rolls nothing on manual', async () => {
    const id = await kept();
    await automate('manual');
    expect((await lore('contest', { secretId: id })).body).toEqual({ rolled: false, bonus: { item: 3, owner: expect.any(Number) } });
    const typed = { item: 14, owner: 9 };
    expect((await lore('contest', { secretId: id, demand: 'Cross the river', typed })).body).toMatchObject({ rolled: false, totals: typed, winner: 'item', demand: 'Cross the river' });
  });
});

describe('the control', () => {
  it('rolls the save once a day and puts a hidden charm on who fails', async () => {
    // Charisma 30: no save of a blank sheet reaches DC 22 but by a natural 20 and more.
    const id = await kept({ ...MIND, scores: { int: 10, wis: 10, cha: 30 } });
    const res = await lore('control', { secretId: id });
    expect(res.body).toMatchObject({ dc: 22, rolled: true, passed: false, applied: true });
    const [row] = await charms();
    expect(row).toMatchObject({ hidden: true, remainingRounds: res.body.hours * 600, setConditions: ['charmed'] });
    expect((await lore('control', { secretId: id })).status).toBe(409);
    await restMinds(campaignId);
    expect((await list())[0].mind).not.toHaveProperty('controlUsed');
    expect((await lore('control', { secretId: id, repeat: true, result: { passed: true } })).body).toMatchObject({ ended: true });
    expect(await charms()).toEqual([]);
  });

  it('waits for the DM on suggest, and rolls nothing on manual', async () => {
    const id = await kept({ ...MIND, scores: { int: 10, wis: 10, cha: 30 } });
    await automate('suggest');
    const rolled = await lore('control', { secretId: id });
    expect(rolled.body).toMatchObject({ passed: false, applied: false });
    expect(await charms()).toEqual([]);
    expect((await lore('control', { secretId: id, result: { passed: false, hours: rolled.body.hours } })).body).toMatchObject({ applied: true, hours: rolled.body.hours });
    const [stands] = await charms();
    // The same result again, and without its hours: the row that stands, not a second one.
    for (const result of [{ passed: false, hours: rolled.body.hours }, { passed: false }]) {
      expect((await lore('control', { secretId: id, result })).body).toMatchObject({ applied: true, hours: rolled.body.hours, effectId: stands.id });
    }
    expect((await charms()).map((c) => c.id)).toEqual([stands.id]);
    await automate('manual');
    expect((await lore('control', { secretId: id, repeat: true })).body).toEqual({ dc: 22, rolled: false });
  });

  it('answers a new try with a new charm, in the place of the old one', async () => {
    const id = await kept();
    const fails = { passed: false, hours: 12 };
    const first = (await lore('control', { secretId: id, result: fails })).body;
    await keep({ secretId: id, mind: { ...MIND, controlUsed: true, purpose: 'Burn the ford' } });
    // The DM's own change of the mind is no new try.
    expect((await lore('control', { secretId: id, result: fails })).body.effectId).toBe(first.effectId);
    await restMinds(campaignId);
    const second = (await lore('control', { secretId: id, result: { passed: false, hours: 3 } })).body;
    expect(second).toMatchObject({ applied: true, hours: 3 });
    expect(second.effectId).not.toBe(first.effectId);
    expect((await charms()).map((c) => [c.id, c.remainingRounds])).toEqual([[second.effectId, 1800]]);
  });

  it('a failed die corrected to a success ends the charm of that try, and no older one', async () => {
    const id = await kept();
    const fails = { passed: false, hours: 4 };
    await lore('control', { secretId: id, result: fails });
    expect(await charms()).toHaveLength(1);
    expect((await lore('control', { secretId: id, result: { passed: true } })).body).toMatchObject({ passed: true, ended: true });
    expect(await charms()).toEqual([]);
    const old = (await lore('control', { secretId: id, result: fails })).body;
    await restMinds(campaignId);
    const fresh = (await lore('control', { secretId: id, result: { passed: true } })).body;
    expect(fresh).toMatchObject({ passed: true });
    expect(fresh).not.toHaveProperty('ended');
    // Sent again, the new try still has no charm of its own to end.
    await lore('control', { secretId: id, result: { passed: true } });
    expect((await charms()).map((c) => c.id)).toEqual([old.effectId]);
  });

  it('the same try with other hours takes the new ones, less what has passed', async () => {
    const id = await kept();
    const { effectId } = (await lore('control', { secretId: id, result: { passed: false, hours: 4 } })).body;
    await prisma.activeEffect.update({ where: { id: effectId }, data: { remainingRounds: 4 * 600 - 100 } });
    expect((await lore('control', { secretId: id, result: { passed: false, hours: 9 } })).body).toMatchObject({ applied: true, hours: 9, effectId });
    const [row] = await charms();
    expect(row).toMatchObject({ id: effectId, remainingRounds: 9 * 600 - 100, effect: { duration: { rounds: 5400 } } });
    // Once more the same, or without hours: as it stands.
    for (const result of [{ passed: false, hours: 9 }, { passed: false }]) await lore('control', { secretId: id, result });
    expect((await charms())[0].remainingRounds).toBe(9 * 600 - 100);
  });

  it('takes a charm with no rounds left for over', async () => {
    const id = await kept();
    const first = (await lore('control', { secretId: id, result: { passed: false, hours: 2 } })).body;
    // As the round clock by hand leaves it.
    await prisma.activeEffect.update({ where: { id: first.effectId }, data: { remainingRounds: 0, createdAt: new Date(Date.now() - 60_000) } });
    expect((await lore('control', { secretId: id, repeat: true })).status).toBe(409);
    const again = (await lore('control', { secretId: id, result: { passed: false, hours: 2 } })).body;
    expect(again).toMatchObject({ applied: true, hours: 2 });
    expect(again.effectId).not.toBe(first.effectId);
  });

  it('does nothing to who cannot be charmed', async () => {
    const id = await kept();
    await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: heroId, effect: { name: 'Calm', source: { kind: 'manual', name: 'Calm' }, modifiers: [{ kind: 'conditionImmunity', conditions: ['charmed'] }] } } });
    expect((await lore('control', { secretId: id })).body).toEqual({ dc: 15, immune: true });
  });
});

describe('the next dawn', () => {
  const tried = async () => { const id = await kept(); await lore('control', { secretId: id, result: { passed: true } }); };
  const used = async () => 'controlUsed' in ((await list())[0].mind as object);

  it('comes with a day the calendar moves on, not with an hour of the same day', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { calendar: { day: 10, minute: 600 } } });
    await tried();
    await passCalendar(campaignId, 60);
    expect(await used()).toBe(true);
    await passCalendar(campaignId, 1000);
    expect(await used()).toBe(false);
  });

  it('comes with a later date the DM sets', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { calendar: { day: 10, minute: 600 } } });
    await tried();
    expect((await gm.put(`/api/campaigns/${campaignId}`).send({ calendar: { day: 9, minute: 0 } })).status).toBe(200);
    expect(await used()).toBe(true);
    expect((await gm.put(`/api/campaigns/${campaignId}`).send({ calendar: { day: 10, minute: 0 } })).status).toBe(200);
    expect(await used()).toBe(false);
  });

  it('comes with a day that passes where no calendar is kept', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { calendar: Prisma.DbNull } });
    await tried();
    await passTime(getSocketInstance(), campaignId, { minutes: 1440 });
    expect(await used()).toBe(false);
  });
});

describe('an artifact', () => {
  const TWO = [{ kind: 'minorGood', text: 'Warm to the touch' }, { kind: 'majorBad', text: 'It hungers' }];
  const written = async () => (await keep({ inventoryIndex: 0, expectedName: SWORD, artifact: TWO })).body.lore as { id: string; artifact: Array<{ id: string; kind: string; text: string }> };

  it('has the properties the DM writes, beside its mind and without writing the sheet; none is rolled', async () => {
    const before = await hero();
    const id = await kept();
    expect(await written()).toMatchObject({ id, mind: MIND, artifact: TWO });
    expect((await keep({ secretId: id, mind: null })).body.lore.artifact).toHaveLength(2);
    expect((await lore('roll', { secretId: id, draw: { minorGood: 1 } })).status).toBe(404);
    expect((await keep({ secretId: id, artifact: null })).status).toBe(200);
    expect(await list()).toEqual([]);
    expect(await hero()).toEqual(before);
  });

  it('is edited by the DM, and a property counts once the row shows it', async () => {
    const { id, artifact } = await written();
    const own = { kind: 'majorGood', text: 'Tougher', modifiers: [{ kind: 'bonus', target: 'save.all', amount: 1 }] };
    const edited = (await keep({ secretId: id, artifact: [{ ...artifact[0], text: 'Changed' }, own] })).body.lore.artifact;
    expect(edited).toEqual([{ ...artifact[0], text: 'Changed' }, { id: expect.any(String), ...own }]);
    const counted = async () => collectModifiers({ sheet: (await hero()).data }).filter((m) => m.source.name === SWORD).map((m) => m.modifier);
    await prisma.character.update({ where: { id: heroId }, data: { data: toJson(sheet([sword({ equipped: true })])) } });
    expect(await counted()).toEqual([]);
    const show = (ids: string[]) => lore('show', { secretId: id, inventoryIndex: 0, expectedName: SWORD, artifact: ids });
    expect((await show([edited[1].id])).status).toBe(200);
    expect(await counted()).toEqual(own.modifiers);
    // A player's save neither drops a bad one nor adds a good one.
    expect((await player.agent.put(`/api/characters/${heroId}`).send({ data: sheet([sword({ equipped: true, artifact: [] })]) })).status).toBe(200);
    expect(await counted()).toEqual(own.modifiers);
    await show([]);
    expect(await inventoryNow()).toEqual([sword({ equipped: true })]);
  });
});
