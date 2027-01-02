// Added for Mistwarden on 2026-12-25.
/**
 * A campaign's random tables (the DM's alone): roles, another campaign's
 * tables, limits, and rolls with a fixed random source.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import request from 'supertest';
import type { Prisma } from '@prisma/client';
import { Server } from 'socket.io';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { setSocketInstance } from '../../websocket/utils';
import { MAX_TABLES, MAX_TABLE_ROWS } from '../../validators/randomTables';
import * as chat from '../../services/chat';
import * as damage from '../../websocket/handlers/damage';

jest.setTimeout(30000);

const app = createTestApp();
const io = new Server();
setSocketInstance(io);

const ids: string[] = [];
let campaignId: string;
let otherCampaignId: string;
let foreignId: string;
type Agent = ReturnType<typeof request.agent>;
let gm: Agent, player: Agent, spectator: Agent, stranger: Agent;

const url = (rest = '') => `/api/campaigns/${campaignId}/tables${rest}`;
const wolves = { name: 'Wolves in the wood', die: 'd6', rows: [{ from: 1, to: 3, text: '2d4 wolves' }, { from: 4, to: 6, text: 'Nothing' }] };
const make = async (body: object = wolves) => {
  const res = await gm.post(url()).send(body);
  expect(res.status).toBe(201);
  return res.body.table as { id: string; rows: Array<{ from: number; to: number; tableId?: string }> };
};

beforeAll(async () => {
  const users = await Promise.all(['GM', 'Player', 'Spectator', 'Stranger'].map((n) => createTestUser({ displayName: `Table ${n}` })));
  ids.push(...users.map((u) => u.id));
  campaignId = (await createTestCampaign(ids[0], { name: 'Tables' })).id;
  otherCampaignId = (await createTestCampaign(ids[0], { name: 'Elsewhere' })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: ids[0], campaignId, role: 'GM', characterIds: [] },
      { userId: ids[1], campaignId, role: 'PLAYER', characterIds: [] },
      { userId: ids[2], campaignId, role: 'SPECTATOR', characterIds: [] },
    ],
  });
  // One after another: sign-ins at once count against the sign-in limit before they succeed.
  const agents: Agent[] = [];
  for (const u of users) {
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ email: u.email, password: TEST_PASSWORD })).status).toBe(200);
    agents.push(agent);
  }
  [gm, player, spectator, stranger] = agents;
});

afterAll(async () => {
  await cleanupCampaigns([campaignId, otherCampaignId]);
  await cleanupUsers(ids);
  await prisma.$disconnect();
});

beforeEach(async () => {
  await prisma.campaignTable.deleteMany({ where: { campaignId: { in: [campaignId, otherCampaignId] } } });
  await prisma.message.deleteMany({ where: { campaignId } });
  foreignId = (await prisma.campaignTable.create({ data: { campaignId: otherCampaignId, name: 'Theirs', die: 'd6', rows: [{ from: 1, to: 6, text: 'Theirs alone' }] } })).id;
});

afterEach(() => jest.restoreAllMocks());

describe('the table routes', () => {
  it('make, list, change and delete a table', async () => {
    const made = await make();
    expect(made).toMatchObject({ name: 'Wolves in the wood', die: 'd6', min: 1, max: 6 });
    expect((await gm.get(url())).body.tables).toEqual([made]);

    const renamed = await gm.patch(url(`/${made.id}`)).send({ name: 'Wolves' });
    expect(renamed.status).toBe(200);
    expect(renamed.body.table).toMatchObject({ name: 'Wolves', die: 'd6', rows: wolves.rows });

    // A die the stored rows do not cover is refused; with new rows it goes.
    const refused = await gm.patch(url(`/${made.id}`)).send({ die: 'd8' });
    expect([refused.status, refused.body.message]).toEqual([400, 'No row covers 7 to 8']);
    const weighted = await gm.patch(url(`/${made.id}`)).send({ die: 'd8', rows: [{ weight: 6, text: 'a' }, { weight: 2, text: 'b' }] });
    expect(weighted.body.table.rows).toEqual([{ from: 1, to: 6, text: 'a' }, { from: 7, to: 8, text: 'b' }]);

    expect((await gm.delete(url(`/${made.id}`))).status).toBe(204);
    expect((await gm.get(url())).body.tables).toEqual([]);
  });

  it.each([
    ['a gap', { rows: [{ from: 1, to: 5, text: 'a' }] }, 'No row covers 6'],
    ['an overlap', { rows: [{ from: 1, to: 4, text: 'a' }, { from: 4, to: 6, text: 'b' }] }, 'Two rows cover 4'],
    ['no name', { name: ' ' }, 'Give the table a name'],
    ['too many rows', { rows: Array.from({ length: MAX_TABLE_ROWS + 1 }, () => ({ weight: 1, text: 'a' })) }, `A table has at most ${MAX_TABLE_ROWS} rows`],
    ['a row without a text', { rows: [{ from: 1, to: 6, text: '' }] }, 'Every row needs a text'],
  ])('refuse %s with a readable message', async (_what, change, message) => {
    const res = await gm.post(url()).send({ ...wolves, ...change });
    expect([res.status, res.body.message]).toEqual([400, message]);
  });

  it(`hold at most ${MAX_TABLES} tables a campaign`, async () => {
    await prisma.campaignTable.createMany({ data: Array.from({ length: MAX_TABLES }, () => ({ campaignId, name: 'n', die: 'd6', rows: [] })) });
    const res = await gm.post(url()).send(wolves);
    expect([res.status, res.body.message]).toEqual([400, `A campaign holds at most ${MAX_TABLES} tables`]);
  });

  it('answer everyone but the DM 403, with no table or name of one', async () => {
    const { id } = await make();
    for (const agent of [player, spectator, stranger]) {
      for (const res of [
        await agent.get(url()),
        await agent.post(url()).send(wolves),
        await agent.patch(url(`/${id}`)).send({ name: 'x' }),
        await agent.delete(url(`/${id}`)),
        await agent.post(url(`/${id}/roll`)).send({ share: true }),
      ]) {
        expect(res.status).toBe(403);
        expect(JSON.stringify(res.body)).not.toContain('Wolves');
      }
    }
    expect((await request(app).get(url())).status).toBe(401);
    expect(await prisma.message.count({ where: { campaignId } })).toBe(0);
    expect(await prisma.campaignTable.count({ where: { campaignId } })).toBe(1);
  });

  it('never reach another campaign\'s table, by address or by a row', async () => {
    expect((await gm.patch(url(`/${foreignId}`)).send({ name: 'x' })).status).toBe(404);
    expect((await gm.delete(url(`/${foreignId}`))).status).toBe(404);
    expect((await gm.post(url(`/${foreignId}/roll`)).send({})).status).toBe(404);
    const rows = [{ from: 1, to: 6, text: 'a', tableId: foreignId }];
    const made = await gm.post(url()).send({ ...wolves, rows });
    expect([made.status, made.body.message]).toEqual([400, 'A row names a table that is not one of this campaign']);
    const { id } = await make();
    expect((await gm.patch(url(`/${id}`)).send({ rows })).status).toBe(400);
    const own = await gm.patch(url(`/${id}`)).send({ rows: [{ ...rows[0], tableId: id }] });
    expect([own.status, own.body.message]).toEqual([400, 'A row cannot roll on its own table']);
    expect(await prisma.campaignTable.findUniqueOrThrow({ where: { id: foreignId } })).toMatchObject({ name: 'Theirs' });
  });

  it('take a deleted table off the rows that rolled on it', async () => {
    const beasts = await make();
    const wood = await make({ name: 'Wood', die: 'd6', rows: [{ from: 1, to: 6, text: 'Beasts', tableId: beasts.id }] });
    expect((await gm.delete(url(`/${beasts.id}`))).status).toBe(204);
    expect((await gm.get(url())).body.tables).toEqual([expect.objectContaining({ id: wood.id, rows: [{ from: 1, to: 6, text: 'Beasts' }] })]);
  });
});

describe('two windows writing at once', () => {
  /** Send `request` while another write holds the campaign row with `change` made and not yet committed, then let both finish. */
  async function during(request: () => PromiseLike<request.Response>, change: (tx: Prisma.TransactionClient) => Promise<unknown>) {
    let sent: Promise<request.Response> | undefined;
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Campaign" WHERE id = ${campaignId} FOR UPDATE`;
      await change(tx);
      sent = Promise.resolve(request().then((res) => res));
      await new Promise((resolve) => setTimeout(resolve, 700));
    }, { timeout: 10_000 });
    return sent!;
  }
  const rows = [{ from: 1, to: 6, text: 'Changed' }];

  it('a change keeps what the other one saved', async () => {
    const { id } = await make();
    const res = await during(() => gm.patch(url(`/${id}`)).send({ name: 'Renamed' }), (tx) => tx.campaignTable.update({ where: { id }, data: { rows } }));
    expect(res.status).toBe(200);
    expect(await prisma.campaignTable.findUniqueOrThrow({ where: { id } })).toMatchObject({ name: 'Renamed', rows });
  });

  it('a delete keeps what the other one saved in a table that rolled on the deleted one', async () => {
    const beasts = await make();
    const wood = await make({ name: 'Wood', die: 'd6', rows: [{ from: 1, to: 6, text: 'Beasts', tableId: beasts.id }] });
    const changed = [{ from: 1, to: 6, text: 'Changed', tableId: beasts.id }];
    const res = await during(() => gm.delete(url(`/${beasts.id}`)), (tx) => tx.campaignTable.update({ where: { id: wood.id }, data: { rows: changed } }));
    expect(res.status).toBe(204);
    expect((await prisma.campaignTable.findUniqueOrThrow({ where: { id: wood.id } })).rows).toEqual(rows);
  });

  it('a new table cannot name one being deleted', async () => {
    const beasts = await make();
    const res = await during(
      () => gm.post(url()).send({ name: 'Wood', die: 'd6', rows: [{ from: 1, to: 6, text: 'Beasts', tableId: beasts.id }] }),
      (tx) => tx.campaignTable.delete({ where: { id: beasts.id } }),
    );
    expect(res.status).toBe(400);
  });

  it(`two new tables cannot pass the limit of ${MAX_TABLES}`, async () => {
    await prisma.campaignTable.createMany({ data: Array.from({ length: MAX_TABLES - 1 }, () => ({ campaignId, name: 'n', die: 'd6', rows: [] })) });
    const res = await during(() => gm.post(url()).send(wolves), (tx) => tx.campaignTable.create({ data: { campaignId, name: 'last', die: 'd6', rows: [] } }));
    expect(res.status).toBe(400);
    expect(await prisma.campaignTable.count({ where: { campaignId } })).toBe(MAX_TABLES);
  });
});

describe('a roll on a table', () => {
  const nested = async () => {
    const beasts = await make();
    return make({ name: 'Wood', die: '2d6', rows: [{ from: 2, to: 12, text: 'Beasts', tableId: beasts.id }] });
  };

  it('answers every step and stores nothing unshared', async () => {
    const wood = await nested();
    jest.spyOn(Math, 'random').mockReturnValue(0);
    const before = await prisma.diceRoll.count({ where: { campaignId } });
    const res = await gm.post(url(`/${wood.id}/roll`)).send({});
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      shared: false,
      truncated: false,
      steps: [
        { tableName: 'Wood', roll: 2, result: 'Beasts' },
        { tableName: 'Wolves in the wood', roll: 1, text: '2d4 wolves', result: '2 wolves', dice: [{ expression: '2d4', total: 2 }] },
      ],
    });
    expect(await prisma.message.count({ where: { campaignId } })).toBe(0);
    expect(await prisma.diceRoll.count({ where: { campaignId } })).toBe(before);
  });

  it('shared, is a chat message of the DM\'s with the results alone', async () => {
    const wood = await nested();
    jest.spyOn(Math, 'random').mockReturnValue(0);
    const res = await gm.post(url(`/${wood.id}/roll`)).send({ share: true });
    expect(res.body.shared).toBe(true);
    const messages = await prisma.message.findMany({ where: { campaignId } });
    expect(messages.map((m) => [m.type, m.content, m.metadata])).toEqual([['GM', 'Beasts\n2 wolves', null]]);
  });

  it('is still answered when the chat cooldown refuses the message', async () => {
    const { id } = await make();
    await prisma.campaign.update({ where: { id: campaignId }, data: { chatCooldownEnabled: true, chatCooldownSeconds: 60 } });
    try {
      expect((await gm.post(url(`/${id}/roll`)).send({ share: true })).body.shared).toBe(true);
      const second = await gm.post(url(`/${id}/roll`)).send({ share: true });
      expect(second.status).toBe(200);
      expect(second.body).toMatchObject({ shared: false, shareError: expect.stringContaining('Rate limit') });
      expect(second.body.steps).toHaveLength(1);
    } finally {
      await prisma.campaign.update({ where: { id: campaignId }, data: { chatCooldownEnabled: false } });
    }
  });

  it('refuses a share that is not true or false', async () => {
    const { id } = await make();
    expect((await gm.post(url(`/${id}/roll`)).send({ share: 'yes' })).status).toBe(400);
  });
});

describe('what a result does to creatures', () => {
  const lung = { name: 'Spore Lung', conditions: ['poisoned'], rounds: 10 };
  const spores = { name: 'Secret spores', die: 'd6', rows: [{ from: 1, to: 6, text: 'Spores', gives: { damage: [{ dice: 7, type: 'poison' }], effects: [lung] } }] };
  let characterId: string;
  let mapId: string;
  const ogreHp = async () => ((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens as Array<{ hp: { current: number } }>)[0].hp.current;
  const sheetHp = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: characterId } })).data as { hp: { current: number } }).hp.current;
  const effects = () => prisma.activeEffect.findMany({ where: { campaignId }, orderBy: { createdAt: 'asc' } });
  const mode = (value: string) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: value } } });

  beforeEach(async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { gameSystem: 'FIFTH_EDITION', automation: {} } });
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await prisma.character.deleteMany({ where: { campaignId } });
    await prisma.map.deleteMany({ where: { campaignId } });
    characterId = (await prisma.character.create({ data: { userId: ids[1], campaignId, name: 'Mira', gameSystem: 'FIFTH_EDITION', data: { characterName: 'Mira', stats: {}, hp: { current: 20, maximum: 30, temporary: 0 } } } })).id;
    const ogre = { id: 'ogre', name: 'Ogre', imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0, conditions: [], metadata: {}, visible: true, type: 'npc', hp: { current: 40, max: 40, temp: 0 }, statBlock: { damageResistances: 'poison' } };
    mapId = (await prisma.map.create({ data: { campaignId, name: 'Cave', imageUrl: '/x', baseLayerUrl: '/x', width: 10, height: 10, gridSize: 50, annotations: [], tokens: [ogre, { ...ogre, id: 'crate', name: 'Crate', hp: null, statBlock: null }] } })).id;
  });
  afterAll(async () => { await prisma.activeEffect.deleteMany({ where: { campaignId } }); });

  it('is the DM\'s to apply, once for a request, through each creature\'s own defenses', async () => {
    const { id } = await make(spores);
    const rolled = await gm.post(url(`/${id}/roll`)).send({ targets: [{ characterId }] });
    expect(rolled.body).toMatchObject({ damage: [{ amount: 7, type: 'poison' }], effects: [lung] });
    // On Suggest the roll itself does nothing.
    expect(rolled.body).not.toHaveProperty('applied');
    expect([await sheetHp(), (await effects()).length]).toEqual([20, 0]);

    const body = { requestId: 'r1', targets: [{ characterId }, { tokenId: 'ogre' }, { tokenId: 'crate' }], damage: rolled.body.damage, effects: rolled.body.effects };
    const applied = await gm.post(url('/apply')).send(body);
    expect(applied.body).toEqual({ applied: [
      { name: 'Mira', done: ['7 poison damage', 'Spore Lung'], problems: [] }, { name: 'Ogre', done: ['7 poison damage', 'Spore Lung'], problems: [] },
      { name: 'Crate', done: ['Spore Lung'], problems: ['It keeps no hit points'] },
    ] });
    expect((await gm.post(url('/apply')).send(body)).body).toEqual(applied.body);
    expect([await sheetHp(), await ogreHp()]).toEqual([13, 37]);
    const rows = await effects();
    expect(rows).toHaveLength(3);
    expect(rows[0].effect).toMatchObject({ name: 'Spore Lung', modifiers: [{ kind: 'condition', condition: 'poisoned' }], duration: { rounds: 10 } });
    // The table's name is in nothing the players may read.
    expect(JSON.stringify(rows)).not.toContain('Secret spores');

    expect((await gm.post(url('/apply')).send({ requestId: 'r2', targets: [{ characterId }], healing: 50 })).body).toEqual({ applied: [{ name: 'Mira', done: ['50 hit points back'], problems: [] }] });
    expect(await sheetHp()).toBe(30);
  });

  it('happens at once on Automatic to the creatures named with the roll, and to nobody without them', async () => {
    await mode('auto');
    const { id } = await make(spores);
    expect((await gm.post(url(`/${id}/roll`)).send({})).body).not.toHaveProperty('applied');
    expect(await sheetHp()).toBe(20);
    expect((await gm.post(url(`/${id}/roll`)).send({ targets: [{ characterId }] })).body).toMatchObject({ applied: [{ name: 'Mira', done: ['7 poison damage', 'Spore Lung'] }] });
    expect(await sheetHp()).toBe(13);
    expect((await gm.post(url(`/${id}/roll`)).send({ targets: [{ tokenId: 'gone' }] })).body).toMatchObject({ applyError: 'Token not found' });
  });

  it('happens once on Automatic for a request sent again, by another DM too, and is rolled anew where nothing was done', async () => {
    const { id } = await make(spores);
    const roll = (agent: typeof gm, requestId: string) => agent.post(url(`/${id}/roll`)).send({ requestId, targets: [{ characterId }] });
    const suggested = [(await roll(gm, 'card:0')).body, (await roll(gm, 'card:0')).body];
    expect(suggested.map((r) => typeof r.rollId)).toEqual(['string', 'string']);
    expect(suggested[0].rollId).not.toBe(suggested[1].rollId);
    await mode('auto');
    await prisma.campaignMembership.updateMany({ where: { campaignId, userId: ids[1] }, data: { role: 'GM' } });
    try {
      const both = await Promise.all([roll(gm, 'card:0'), roll(player, 'card:0')]);
      expect(both[0].body).toMatchObject({ applied: [{ name: 'Mira' }] });
      expect(both[1].body.rollId).toBe(both[0].body.rollId);
      expect((await roll(player, 'card:0')).body.applied).toEqual(both[0].body.applied);
      expect(await sheetHp()).toBe(13);
      await roll(gm, 'card:1');
      expect(await sheetHp()).toBe(6);
    } finally { await prisma.campaignMembership.updateMany({ where: { campaignId, userId: ids[1] }, data: { role: 'PLAYER' } }); }
  });

  it('stays done once where the message beside it fails', async () => {
    await mode('auto');
    const { id } = await make(spores);
    const roll = () => gm.post(url(`/${id}/roll`)).send({ requestId: 'card:chat', share: true, targets: [{ characterId }] });
    const failing = jest.spyOn(chat, 'sendChatMessage').mockRejectedValueOnce(new Error('no connection'));
    try {
      const first = await roll();
      expect([first.status, first.body]).toEqual([200, expect.objectContaining({ shared: false, shareError: 'The message could not be sent', applied: [expect.objectContaining({ name: 'Mira' })] })]);
      expect((await roll()).body.rollId).toBe(first.body.rollId);
      expect(await sheetHp()).toBe(13);
    } finally { failing.mockRestore(); }
  });

  it('names the creature it failed at, goes on with the others, and is not done twice', async () => {
    const body = { requestId: 'r-half', targets: [{ characterId }, { tokenId: 'ogre' }], damage: [{ amount: 7, type: 'fire' }] };
    const before = await ogreHp();
    const failing = jest.spyOn(damage, 'damageToken').mockRejectedValueOnce(new Error('no connection'));
    try {
      const first = await gm.post(url('/apply')).send(body);
      expect(first.body.applied).toEqual([{ name: 'Mira', done: ['7 fire damage'], problems: [] }, { name: 'Ogre', done: [], problems: [expect.stringMatching(/^Something went wrong/)] }]);
      expect((await gm.post(url('/apply')).send(body)).body).toEqual(first.body);
      expect([await sheetHp(), await ogreHp()]).toEqual([13, before]);
    } finally { failing.mockRestore(); }
  });

  it('is refused to everybody else, for another campaign\'s creature and with nothing in it', async () => {
    const body = { requestId: 'r3', targets: [{ characterId }], damage: [{ amount: 7, type: 'fire' }] };
    for (const agent of [player, spectator, stranger]) expect((await agent.post(url('/apply')).send(body)).status).toBe(403);
    expect((await gm.post(`/api/campaigns/${otherCampaignId}/tables/apply`).send(body)).status).toBe(403);
    for (const wrong of [{ ...body, damage: undefined }, { ...body, targets: [] }, { ...body, damage: [{ amount: 7, type: 'sonic' }] }, { ...body, targets: [{ characterId: 'gone' }] }]) {
      expect((await gm.post(url('/apply')).send(wrong)).status).toBe(400);
    }
    expect(await sheetHp()).toBe(20);
  });
});
