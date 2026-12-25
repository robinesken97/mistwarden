// Added for Mistwarden on 2026-12-26.
/**
 * The library's random tables (routes/adminLibraryTables.ts, campaignLibraryTables.ts), what a row of either kind of table
 * gives, and the gift to several characters (routes/campaignLoot.ts): roles, references that outlive their table, links to
 * the library, limits, one transaction, a repeated request. The tables are made up.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Prisma } from '@prisma/client';
import { Server } from 'socket.io';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { setSocketInstance } from '../../websocket/utils';
import { GameSystem } from '../../game-systems';
import { getBlankTemplate } from '../../utils/character-templates';
import * as itemGive from '../../services/itemGive';
import { holdCharacter } from '../../utils/memberCharacters';
import { toJson } from '../../utils/prisma-json';

jest.mock('../../websocket/utils', () => ({ ...jest.requireActual('../../websocket/utils'), emitCharacterUpdated: jest.fn().mockResolvedValue(undefined) }));
import { emitCharacterUpdated } from '../../websocket/utils';

jest.setTimeout(30000);

const app = createTestApp();
setSocketInstance(new Server());
const run = randomUUID().slice(0, 8);
const TAG = `tables-${run}`;
const SOURCE = `custom:${TAG}`;
const users: string[] = [];
type Agent = ReturnType<typeof request.agent>;
let admin: Agent, gm: Agent, player: Agent, spectator: Agent, stranger: Agent;
let campaignId: string, otherCampaignId: string, ann: string, ben: string, foreign: string, ropeId: string, wolfId: string;

const url = (rest: string) => `/api/campaigns/${campaignId}${rest}`;
const at = (key: string, rest = '') => url(`/library-tables/${encodeURIComponent(SOURCE)}/${key}${rest}`);
const ref = (key: string, source = SOURCE) => ({ source, key });
const lib = (key: string, row: object = {}, name = `Table ${key}`) => ({ key, name, die: 'd10', rows: [{ from: 1, to: 10, text: `Text of ${key}`, ...row }] });
const store = (tables: object[], more: object = {}, agent = admin) => agent.put('/api/admin/library-tables').send({ sourceTag: TAG, edition: '2014', tables, ...more });
const campaignTable = async (row: object, name = 'Own') => {
  const res = await gm.post(url('/tables')).send({ name, die: 'd10', rows: [{ from: 1, to: 10, text: 'Own text', ...row }] });
  expect([res.status, res.body.message]).toEqual([201, undefined]);
  return res.body.table as { id: string; rows: Array<Record<string, unknown>> };
};
const roll = (id: string, body: object = {}) => gm.post(url(`/tables/${id}/roll`)).send(body);
const give = (gives: unknown, requestId = randomUUID(), agent = gm) => agent.post(url('/loot/give')).send({ requestId, gives });
const dataOf = async (id: string) => (await prisma.character.findUniqueOrThrow({ where: { id } })).data as { currency?: Record<string, number>; inventory?: Array<Record<string, unknown>> };
// A sheet that has neither a purse nor an inventory yet.
const { currency: _purse, inventory: _bag, ...blank } = getBlankTemplate(GameSystem.FIFTH_EDITION).data as Record<string, unknown>;
const sheet = (more: object = {}) => ({ ...blank, characterName: 'Ann', ...more }) as Prisma.InputJsonObject;

beforeAll(async () => {
  const made = await Promise.all((['ADMIN', 'USER', 'USER', 'USER', 'USER'] as const).map((role, i) => createTestUser({ role, displayName: `Loot ${i}` })));
  users.push(...made.map((u) => u.id));
  const agents: Agent[] = [];
  for (const u of made) {
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ email: u.email, password: TEST_PASSWORD })).status).toBe(200);
    agents.push(agent);
  }
  [admin, gm, player, spectator, stranger] = agents;
  campaignId = (await createTestCampaign(users[1], { name: 'Loot' })).id;
  otherCampaignId = (await createTestCampaign(users[1], { name: 'Elsewhere' })).id;
  await prisma.campaign.updateMany({ where: { id: { in: [campaignId, otherCampaignId] } }, data: { gameSystem: 'FIFTH_EDITION' } });
  await prisma.campaignMembership.createMany({ data: [
    { userId: users[1], campaignId, role: 'GM', characterIds: [] }, { userId: users[1], campaignId: otherCampaignId, role: 'GM', characterIds: [] },
    { userId: users[2], campaignId, role: 'PLAYER', characterIds: [] }, { userId: users[3], campaignId, role: 'SPECTATOR', characterIds: [] },
  ] });
  const character = async (name: string, inCampaign: string) => (await prisma.character.create({ data: { userId: users[1], campaignId: inCampaign, name, gameSystem: 'FIFTH_EDITION', data: sheet() } })).id;
  [ann, ben, foreign] = [await character('Ann', campaignId), await character('Ben', campaignId), await character('Far', otherCampaignId)];
  ropeId = (await prisma.itemTemplate.create({ data: { name: `Rope ${run}`, kind: 'gear', source: 'custom' } })).id;
  await prisma.itemTemplate.create({ data: { name: 'Armor, +1, +2, or +3', kind: 'armor', source: 'custom', campaignId } });
  wolfId = (await prisma.creatureTemplate.create({ data: { name: `Wolf ${run}`, source: 'custom', challengeRating: '1/4', statBlock: {} } })).id;
});

afterAll(async () => {
  await prisma.libraryTable.deleteMany({ where: { source: { startsWith: SOURCE } } });
  await prisma.librarySource.deleteMany({ where: { tag: { startsWith: SOURCE } } });
  await prisma.itemTemplate.deleteMany({ where: { OR: [{ id: ropeId }, { campaignId }] } });
  await prisma.creatureTemplate.deleteMany({ where: { id: wolfId } });
  await prisma.character.deleteMany({ where: { id: { in: [ann, ben, foreign] } } });
  await cleanupCampaigns([campaignId, otherCampaignId]);
  await cleanupUsers(users);
  await prisma.$disconnect();
});

beforeEach(async () => {
  await prisma.libraryTable.deleteMany({ where: { source: { startsWith: SOURCE } } });
  await prisma.librarySource.deleteMany({ where: { tag: { startsWith: SOURCE } } });
  await prisma.campaignTable.deleteMany({ where: { campaignId } });
  await prisma.message.deleteMany({ where: { campaignId } });
  await prisma.character.updateMany({ where: { id: { in: [ann, ben, foreign] } }, data: { data: sheet() } });
  (emitCharacterUpdated as jest.Mock).mockClear();
});

describe('the administrator\'s import', () => {
  it('counts in a dry run, then stores, updates in place and deletes what is left out', async () => {
    const first = [lib('beasts'), lib('gems')];
    expect((await store(first, { dryRun: true })).body).toMatchObject({ dryRun: true, counts: { imported: 2, updated: 0, unchanged: 0, deleted: 0 } });
    expect(await prisma.libraryTable.count({ where: { source: SOURCE } })).toBe(0);
    expect(await prisma.librarySource.count({ where: { tag: SOURCE } })).toBe(0);

    expect((await store(first, { name: 'Made up' })).body).toMatchObject({ source: SOURCE, counts: { imported: 2 } });
    expect(await prisma.librarySource.findUnique({ where: { tag: SOURCE } })).toMatchObject({ name: 'Made up', edition: '2014' });
    const { id } = await prisma.libraryTable.findUniqueOrThrow({ where: { source_key: ref('beasts') } });
    expect((await store([lib('beasts', { text: 'Changed' }), lib('coins')])).body.counts).toEqual({ imported: 1, updated: 1, unchanged: 0, deleted: 1 });
    expect(await prisma.libraryTable.findUniqueOrThrow({ where: { source_key: ref('beasts') } })).toMatchObject({ id, rows: [{ text: 'Changed' }] });
    expect((await store([lib('beasts', { text: 'Changed' }), lib('coins')])).body.counts).toMatchObject({ unchanged: 2 });

    // An empty list takes the last away, and the source with it.
    expect((await store([])).body.counts).toMatchObject({ deleted: 2 });
    expect(await prisma.librarySource.count({ where: { tag: SOURCE } })).toBe(0);
  });

  it('stores nothing where one table is wrong, and says which', async () => {
    await store([lib('beasts')]);
    for (const [bad, message] of [
      [[lib('gems'), { ...lib('gap'), rows: [{ from: 1, to: 9, text: 'a' }] }], 'Table "gap": No row covers 10'],
      [[lib('gems'), lib('gems')], 'Two tables have the key "gems"'],
      [[lib('gems', { tableId: 'x' })], 'Table "gems": a library table names library tables only, by libraryTable'],
      [[lib('gems', { gives: { rolls: [{ count: 1, tableId: 'x' }] } })], 'Table "gems": a library table names library tables only, by libraryTable'],
    ] as const) {
      const res = await store([...bad]);
      expect([res.status, res.body.message]).toEqual([400, message]);
    }
    expect((await store(Array.from({ length: 101 }, (_, i) => lib(`t${i}`)))).status).toBe(400);
    expect((await prisma.libraryTable.findMany({ where: { source: SOURCE } })).map((t) => t.key)).toEqual(['beasts']);
  });

  it('names the references that lead nowhere', async () => {
    const res = await store([lib('a', { libraryTable: ref('b') }), lib('b', { gives: { rolls: [{ count: 1, libraryTable: ref('gone') }] } })]);
    expect(res.body.missing).toEqual([ref('gone')]);
  });

  it('warns where it changes the edition of the source, in a dry run too', async () => {
    await store([lib('beasts')]);
    expect((await store([lib('beasts')], { dryRun: true })).body.warnings).toEqual([]);
    expect((await store([lib('beasts')], { edition: '2024', dryRun: true })).body.warnings).toEqual([`${SOURCE} is stored as a 2014 source: this import makes everything of it 2024`]);
    expect(await prisma.librarySource.findUnique({ where: { tag: SOURCE } })).toMatchObject({ edition: '2014' });
  });

  it('is the administrator\'s alone', async () => {
    for (const agent of [gm, player]) expect((await store([lib('beasts')], {}, agent)).status).toBe(403);
    expect((await request(app).put('/api/admin/library-tables').send({})).status).toBe(401);
    expect(await prisma.libraryTable.count({ where: { source: SOURCE } })).toBe(0);
  });

  it('counts and goes with its source', async () => {
    await store([lib('beasts'), lib('gems')]);
    const listed = (await admin.get('/api/admin/library')).body.sources.find((s: { tag: string }) => s.tag === SOURCE);
    expect(listed.counts).toMatchObject({ creatures: 0, tables: 2 });
    expect((await admin.delete(`/api/admin/library/${encodeURIComponent(SOURCE)}`)).body.deleted).toMatchObject({ creatures: 0, tables: 2 });
    expect(await prisma.libraryTable.count({ where: { source: SOURCE } })).toBe(0);
  });
});

describe('a DM and the library\'s tables', () => {
  it('lists those of the sources the campaign lists, and rolls the others by reference', async () => {
    await store([lib('beasts')]);
    const keys = async () => ((await gm.get(url('/library-tables'))).body.tables as Array<{ source: string; key: string }>).filter((t) => t.source === SOURCE);
    expect(await keys()).toEqual([{ ...ref('beasts'), name: 'Table beasts', die: 'd10', min: 1, max: 10 }]);
    expect((await gm.get(at('beasts'))).body.table).toMatchObject({ key: 'beasts', rows: [{ text: 'Text of beasts' }] });
    await gm.put(url(`/sources/${encodeURIComponent(SOURCE)}`)).send({ allowed: false });
    expect(await keys()).toEqual([]);
    expect((await gm.post(at('beasts', '/roll')).send({})).body.steps).toMatchObject([{ tableName: 'Table beasts', library: ref('beasts'), result: 'Text of beasts' }]);
    expect((await gm.post(at('nothing', '/roll')).send({})).status).toBe(404);
  });

  it('copies one into the campaign, where it is a table of its own', async () => {
    await store([lib('beasts', { libraryTable: ref('gems'), gives: { coins: [{ dice: 10, coin: 'gp' }] } }), lib('gems')]);
    const copied = await gm.post(at('beasts', '/copy')).send({});
    expect(copied.status).toBe(201);
    await store([lib('gems', { text: 'Newer' })]);
    expect((await roll(copied.body.table.id)).body).toMatchObject({ steps: [{ result: 'Text of beasts' }, { result: 'Newer' }], coins: { gp: 10 } });
  });

  it('keeps a row\'s reference through a change, an import and the loss of the table, and says that it is missing', async () => {
    await store([lib('beasts')]);
    const { id, rows } = await campaignTable({ libraryTable: ref('beasts') });
    expect(rows[0].libraryTable).toEqual(ref('beasts'));
    expect((await gm.patch(url(`/tables/${id}`)).send({ name: 'Renamed' })).body.table.rows).toEqual(rows);
    await store([lib('beasts', { text: 'Again' })]);
    expect((await roll(id)).body.steps.map((s: { result: string }) => s.result)).toEqual(['Own text', 'Again']);
    await store([]);
    const res = await roll(id);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ steps: [{ result: 'Own text' }], missing: [ref('beasts')] });
  });

  it('is told of items and creatures with their links, and of what is not found as text', async () => {
    const own = (await prisma.itemTemplate.create({ data: { name: `rope ${run}`, kind: 'gear', source: 'custom', campaignId } })).id;
    const { id } = await campaignTable({ gives: {
      items: [{ name: `ROPE ${run}`, count: 2 }, { name: 'Armor, +1, +2, or +3' }, { name: `Rope ${run}`, value: 10 }, { name: `Nothing ${run}` }],
      creatures: [{ name: `wolf ${run}`, count: 3 }, { name: `Ghost of ${run}` }],
    } });
    const { body } = await roll(id);
    // The campaign's own row before the library's; one with a value is not looked up.
    expect(body.items).toEqual([{ name: `rope ${run}`, count: 2, itemId: own }, { name: 'Armor, +1, +2, or +3', count: 1 }, { name: `Rope ${run}`, count: 1, value: 10 }, { name: `Nothing ${run}`, count: 1 }]);
    expect(body.creatures).toEqual([{ name: `Wolf ${run}`, count: 3, creatureId: wolfId, challengeRating: '1/4' }, { name: `Ghost of ${run}`, count: 1 }]);
    await prisma.itemTemplate.delete({ where: { id: own } });
  });

  it('is refused a roll over the limits, with nothing in the chat', async () => {
    await store([lib('a', { libraryTable: ref('b') }), lib('b', { libraryTable: ref('a') })]);
    const loop = await gm.post(at('a', '/roll')).send({ share: true });
    expect([loop.status, loop.body.message]).toEqual([400, 'The tables lead on to each other more than 5 deep']);
    const { id } = await campaignTable({ gives: { rolls: [{ count: 200, libraryTable: ref('c') }] } });
    await store([lib('c')]);
    expect((await roll(id, { share: true })).status).toBe(400);
    expect(await prisma.message.count({ where: { campaignId } })).toBe(0);
  });

  it('is refused six tables in a chain, none of them called missing, and rolls five', async () => {
    const chain = ['a', 'b', 'c', 'd', 'e', 'f'];
    await store(chain.map((key, i) => lib(key, i < 5 ? { libraryTable: ref(chain[i + 1]) } : {})));
    const res = await gm.post(at('a', '/roll')).send({ share: true });
    expect([res.status, res.body.message]).toEqual([400, 'The tables lead on to each other more than 5 deep']);
    expect(await prisma.message.count({ where: { campaignId } })).toBe(0);
    const five = await gm.post(at('b', '/roll')).send({});
    expect([five.status, five.body.steps.length, five.body.missing]).toEqual([200, 5, undefined]);
  });

  it('shares the rolled texts alone', async () => {
    await store([lib('beasts', { gives: { coins: [{ dice: 10, coin: 'gp' }], items: [{ name: 'Secret thing' }] } })]);
    expect((await gm.post(at('beasts', '/roll')).send({ share: true })).body).toMatchObject({ shared: true, coins: { gp: 10 } });
    expect((await prisma.message.findMany({ where: { campaignId } })).map((m) => [m.content, m.metadata])).toEqual([['Text of beasts', null]]);
  });

  it('takes a deleted campaign table off the further rolls on it', async () => {
    const inner = await campaignTable({}, 'Inner');
    const outer = await campaignTable({ gives: { rolls: [{ count: 2, tableId: inner.id }], coins: [{ dice: 10, coin: 'cp' }] } }, 'Outer');
    expect((await roll(outer.id)).body.steps).toHaveLength(3);
    await gm.delete(url(`/tables/${inner.id}`));
    expect((await gm.get(url('/tables'))).body.tables).toMatchObject([{ id: outer.id, rows: [{ gives: { coins: [{ dice: 10, coin: 'cp' }] } }] }]);
    const theirs = await prisma.campaignTable.create({ data: { campaignId: otherCampaignId, name: 'Theirs', die: 'd10', rows: [] } });
    const refused = await gm.post(url('/tables')).send({ name: 'x', die: 'd10', rows: [{ from: 1, to: 10, text: 'a', gives: { rolls: [{ count: 1, tableId: theirs.id }] } }] });
    expect([refused.status, refused.body.message]).toEqual([400, 'A row names a table that is not one of this campaign']);
  });

  it('is alone in it: a player, a spectator and a stranger get 403 and no name', async () => {
    await store([lib('beasts')]);
    for (const agent of [player, spectator, stranger]) {
      for (const res of [await agent.get(url('/library-tables')), await agent.get(at('beasts')), await agent.post(at('beasts', '/roll')).send({}), await agent.post(at('beasts', '/copy')).send({}), await give([{ characterId: ann, coins: { gp: 10 } }], undefined, agent)]) {
        expect(res.status).toBe(403);
        expect(JSON.stringify(res.body)).not.toContain('beasts');
      }
    }
    expect(await dataOf(ann)).not.toHaveProperty('currency');
  });
});

describe('a gift to several characters', () => {
  it('writes every sheet and tells of each', async () => {
    await prisma.character.update({ where: { id: ben }, data: { data: sheet({ currency: { cp: 1, sp: 0, ep: 0, gp: 5, pp: 0 }, inventory: [{ name: 'Blue stone', quantity: 1 }] }) } });
    const res = await give([
      { characterId: ben, coins: { gp: 20 }, items: [{ name: 'Blue stone', quantity: 2, value: 10 }] },
      { characterId: ann, coins: { cp: 30 }, items: [{ itemId: ropeId, quantity: 2 }, { itemId: ropeId }] },
    ]);
    expect([res.status, res.body.characterIds]).toEqual([200, [ben, ann]]);
    // A sheet without a purse gets all five coins; the same item is one row.
    expect(await dataOf(ann)).toMatchObject({ currency: { cp: 30, sp: 0, ep: 0, gp: 0, pp: 0 }, inventory: [{ name: `Rope ${run}`, quantity: 3, libraryItemId: ropeId }] });
    // An item of the DM's own words is a row of its own beside one of that name.
    expect(await dataOf(ben)).toMatchObject({ currency: { cp: 1, gp: 25 }, inventory: [{ name: 'Blue stone', quantity: 1 }, { name: 'Blue stone', quantity: 2, value: 10 }] });
    expect((emitCharacterUpdated as jest.Mock).mock.calls.map(([, character]) => (character as { id: string }).id).sort()).toEqual([ann, ben].sort());
  });

  it('gives nothing twice, nor another gift under the same requestId', async () => {
    const requestId = randomUUID();
    const gives = [{ characterId: ann, coins: { gp: 10 } }];
    const [a, b] = await Promise.all([give(gives, requestId), give(gives, requestId)]);
    expect([a.status, b.status, (await give(gives, requestId)).status]).toEqual([200, 200, 200]);
    expect((await dataOf(ann)).currency).toMatchObject({ gp: 10 });
    expect((await give([{ characterId: ann, coins: { gp: 20 } }], requestId)).status).toBe(409);
  });

  it('gives nobody anything where one of it cannot be given, and may be sent again', async () => {
    const requestId = randomUUID();
    const good = { characterId: ann, coins: { gp: 10 } };
    const stack = { name: `Rope ${run}`, quantity: 10_000, libraryItemId: ropeId };
    await prisma.character.update({ where: { id: ben }, data: { data: toJson(sheet({ inventory: [stack] })) } });
    // Refused inside the transaction, whichever sheet is written first.
    const refused = await give([good, { characterId: ben, items: [{ itemId: ropeId }] }], requestId);
    expect(refused.status).toBe(400);
    expect(refused.body).toMatchObject({ characterId: ben, message: 'Ben: A row holds at most 10,000 of an item' });
    expect((await give([{ characterId: ben, coins: { gp: 10 } }, { characterId: ann, coins: { gp: 10 }, items: [{ itemId: randomUUID() }] }])).status).toBe(404);
    expect((await give([good, { characterId: foreign, coins: { gp: 10 } }])).status).toBe(404);
    for (const id of [ann, ben, foreign]) expect(await dataOf(id)).not.toHaveProperty('currency');
    expect(emitCharacterUpdated).not.toHaveBeenCalled();
    expect((await give([good], requestId)).status).toBe(200);
  });

  it('plans the same item once, however many characters get it', async () => {
    const planned = jest.spyOn(itemGive, 'plannedGift');
    expect((await give([ann, ben].map((characterId) => ({ characterId, items: [{ itemId: ropeId }, { itemId: ropeId }, { itemId: ropeId, quantity: 2 }] })))).status).toBe(200);
    expect(planned).toHaveBeenCalledTimes(2);
    planned.mockRestore();
    for (const id of [ann, ben]) expect((await dataOf(id)).inventory).toMatchObject([{ quantity: 4 }]);
  });

  it('refuses an empty gift, a coin below 0 and a character named twice', async () => {
    for (const gives of [[], [{ characterId: ann }], [{ characterId: ann, coins: { gp: 0 } }], [{ characterId: ann, coins: { gp: -1 } }], [{ characterId: ann, coins: { gp: 1 } }, { characterId: ann, coins: { gp: 1 } }]]) {
      expect((await give(gives)).status).toBe(400);
    }
  });

  it('keeps what another change saved meanwhile', async () => {
    let sent: Promise<request.Response> | undefined;
    await prisma.$transaction(async (tx) => {
      await holdCharacter(tx, ann);
      sent = Promise.resolve(give([{ characterId: ann, coins: { gp: 10 }, items: [{ itemId: ropeId }] }]).then((res) => res));
      await new Promise((resolve) => setTimeout(resolve, 700));
      await tx.character.update({ where: { id: ann }, data: { data: toJson(sheet({ currency: { cp: 0, sp: 0, ep: 0, gp: 30, pp: 0 }, inventory: [{ name: 'Torch', quantity: 1 }] })) } });
    }, { timeout: 10_000 });
    expect((await sent!).status).toBe(200);
    expect(await dataOf(ann)).toMatchObject({ currency: { gp: 40 }, inventory: [{ name: 'Torch' }, { name: `Rope ${run}` }] });
  });
});
