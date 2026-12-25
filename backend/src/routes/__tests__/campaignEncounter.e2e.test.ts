// Added for Mistwarden on 2026-12-26.
/**
 * The encounter rating (routes/campaignEncounter.ts) and the table it reads
 * (/api/admin/encounter-table): who may store it and who may rate, what an
 * answer holds, and that nothing of it is written or sent.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import request from 'supertest';
import { randomUUID } from 'crypto';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { TEST_TABLE } from '../../__tests__/helpers/encounterTable';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns, TEST_PASSWORD } from '../../__tests__/helpers/db';

const app = createTestApp();
const run = randomUUID().slice(0, 8);
const users: string[] = [];
const campaigns: string[] = [];

const token = (id: string, more: Record<string, unknown> = {}) => ({
  id, name: id, imageUrl: '', position: { x: 0, y: 0 }, size: { width: 1, height: 1 }, layer: 'token', visible: true, rotation: 0, conditions: [], metadata: {}, ...more,
});

let campaignId: string;
let otherId: string;
const agents: Record<string, request.Agent> = {};
const chars: Record<string, string> = {};
const creatures: Record<string, string> = {};

const rate = (body: object, who = 'gm', inCampaign = campaignId) => agents[who].post(`/api/campaigns/${inCampaign}/encounter/rate`).send(body);
const TABLE = '/api/admin/encounter-table';

beforeAll(async () => {
  const roles = ['admin', 'gm', 'player', 'spectator', 'stranger'];
  const made = await Promise.all(roles.map((name) => createTestUser({ displayName: `Encounter ${name}`, role: name === 'admin' ? 'ADMIN' : 'USER' })));
  const id = Object.fromEntries(roles.map((name, i) => [name, made[i].id]));
  users.push(...made.map((u) => u.id));
  campaignId = (await createTestCampaign(id.gm, { gameSystem: 'FIFTH_EDITION' })).id;
  otherId = (await createTestCampaign(id.stranger, { gameSystem: 'FIFTH_EDITION' })).id;
  campaigns.push(campaignId, otherId);
  await prisma.campaignMembership.createMany({ data: [
    { userId: id.gm, campaignId, role: 'GM', characterIds: [] },
    { userId: id.player, campaignId, role: 'PLAYER', characterIds: [] },
    { userId: id.spectator, campaignId, role: 'SPECTATOR', characterIds: [] },
    { userId: id.stranger, campaignId: otherId, role: 'GM', characterIds: [] },
  ] });
  const character = async (name: string, userId: string, inCampaign: string, data: object, npc: boolean | null = null) => {
    chars[name] = (await prisma.character.create({ data: { userId, campaignId: inCampaign, gameSystem: 'FIFTH_EDITION', name, npc, data: { notes: name, ...data } } })).id;
  };
  await character('Bram', id.player, campaignId, { level: 1 });
  await character('Ida', id.player, campaignId, { level: 11 });
  await character('Villain', id.player, campaignId, { level: 5 }, true);
  await character('Elsewhere', id.stranger, otherId, { level: 3 });
  const creature = async (key: string, more: object) => {
    creatures[key] = (await prisma.creatureTemplate.create({ data: { name: 'Goblin', source: 'custom', size: { width: 1, height: 1 }, statBlock: {}, challengeRating: '1/4', ...more } as never })).id;
  };
  await creature('own', { campaignId });
  await creature('blank', { campaignId, name: 'Statue', challengeRating: null });
  await creature('foreign', { campaignId: otherId });
  // A source the campaign does not list: a book of the other edition.
  await prisma.librarySource.create({ data: { tag: `custom:enc${run}`, name: 'Test', edition: '2024' } });
  await creature('unlisted', { source: `custom:enc${run}` });
  const map = (inCampaign: string, tokens: object[]) => prisma.map.create({ data: { campaignId: inCampaign, name: 'Cave', imageUrl: '', baseLayerUrl: '', width: 10, height: 10, annotations: [], tokens: tokens as never } });
  await map(campaignId, [
    token('goblin', { statBlock: { challengeRating: '1/4' } }),
    token('hidden', { statBlock: { challengeRating: '1/4' }, visible: false, nameHidden: true }),
    token('blank', { statBlock: {} }),
    token('hero', { characterId: chars.Bram }),
  ]);
  await map(otherId, [token('foreign', { statBlock: { challengeRating: '1/4' } })]);
  // One after another: the server limits how many passwords one address may have checked at once.
  for (const [i, name] of roles.entries()) {
    agents[name] = request.agent(app);
    expect((await agents[name].post('/api/auth/login').send({ email: made[i].email, password: TEST_PASSWORD })).status).toBe(200);
  }
});

beforeEach(async () => {
  await prisma.campaign.update({ where: { id: campaignId }, data: { advancement: 'xp', gameSystem: 'FIFTH_EDITION' } });
  await prisma.encounterTable.deleteMany({});
});

afterAll(async () => {
  await prisma.encounterTable.deleteMany({});
  await prisma.creatureTemplate.deleteMany({ where: { id: { in: Object.values(creatures) } } });
  await prisma.librarySource.deleteMany({ where: { tag: `custom:enc${run}` } });
  await cleanupCampaigns(campaigns);
  await cleanupUsers(users);
  await prisma.$disconnect();
});

describe('the table', () => {
  it('is an administrator\'s to read, store and delete', async () => {
    for (const who of ['gm', 'player']) {
      expect((await agents[who].get(TABLE)).status).toBe(403);
      expect((await agents[who].put(TABLE).send(TEST_TABLE)).status).toBe(403);
      expect((await agents[who].delete(TABLE)).status).toBe(403);
    }
    expect(await prisma.encounterTable.count()).toBe(0);
  });

  it('is none until one is stored, is replaced as a whole, and leaves a line in the activity log', async () => {
    const { admin } = agents;
    expect((await admin.get(TABLE)).body).toEqual({ table: null, updatedAt: null });
    expect((await admin.delete(TABLE)).status).toBe(404);
    expect((await admin.put(TABLE).send(TEST_TABLE)).body.table).toEqual(TEST_TABLE);
    const { dayBudget: _dropped, ...less } = TEST_TABLE;
    expect((await admin.put(TABLE).send(less)).status).toBe(200);
    expect((await admin.get(TABLE)).body.table).toEqual(less);
    expect(await prisma.encounterTable.count()).toBe(1);
    expect((await admin.delete(TABLE)).body).toEqual({ deleted: true });
    const lines = await prisma.systemLog.findMany({ where: { userId: users[0] }, select: { message: true } });
    expect(lines.map((l) => l.message)).toEqual(expect.arrayContaining(['Stored the encounter table', 'Deleted the encounter table']));
  });

  it('keeps the stored one when a new one has a gap or an overlap', async () => {
    await agents.admin.put(TABLE).send(TEST_TABLE);
    for (const from of [3, 1]) {
      const res = await agents.admin.put(TABLE).send({ ...TEST_TABLE, counts: [{ from: 1, to: 1, rung: 1 }, { from, to: null, rung: 2 }] });
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/^counts\.1\.from: /);
    }
    expect((await agents.admin.get(TABLE)).body.table).toEqual(TEST_TABLE);
  });
});

describe('the rating', () => {
  it('needs a stored table', async () => {
    const res = await rate({ tokens: [{ tokenId: 'goblin' }] });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('No encounter table is stored');
  });

  describe('with a table stored', () => {
    beforeEach(async () => { await prisma.encounterTable.create({ data: { table: TEST_TABLE as never } }); });

    it('rates tokens and library creatures against the campaign\'s characters', async () => {
      const res = await rate({ tokens: [{ tokenId: 'goblin' }, { tokenId: 'hidden', leftOut: true }], creatures: [{ creatureId: creatures.own, count: 2 }] });
      expect(res.status).toBe(200);
      // Four goblins of 50 XP, three of them counted; levels 1 and 11: 10 + 100 for the first step.
      expect(res.body).toMatchObject({
        rawXp: 200, counted: 3, factor: 10, rung: { before: 2, after: 2 }, adjustedXp: 2000, step: { index: 3, name: 'Step D' },
        perCharacter: { each: 100, rest: 0 }, day: { budget: 1100 }, skipped: [], withoutXp: [], partyTokenIds: [], unknownTokenIds: [], unknownCreatureIds: [],
      });
      expect(res.body.thresholds.map((t: { xp: number }) => t.xp)).toEqual([110, 220, 330, 440]);
      expect(res.body.party.map((p: { name: string; level: number }) => [p.name, p.level])).toEqual([['Bram', 1], ['Ida', 11]]);
      expect(res.body.creatures[1]).toEqual({ tokenId: 'hidden', name: 'hidden', count: 1, points: 50, leftOut: true });
    });

    it('counts a creature without an XP value and lists it, and takes no token of the party for one', async () => {
      const res = await rate({ tokens: [{ tokenId: 'goblin' }, { tokenId: 'blank' }, { tokenId: 'hero' }], creatures: [{ creatureId: creatures.blank }] });
      expect(res.body).toMatchObject({ rawXp: 50, counted: 3, partyTokenIds: ['hero'] });
      expect(res.body.withoutXp).toEqual([{ tokenId: 'blank', name: 'blank', count: 1 }, { creatureId: creatures.blank, name: 'Statue', count: 1 }]);
    });

    it('takes no player character for a creature, rated or not, but the sheet of an NPC', async () => {
      const levelless = await prisma.character.create({ data: { userId: users[2], campaignId, gameSystem: 'FIFTH_EDITION', name: 'Blank', data: {} } });
      const map = await prisma.map.create({ data: { campaignId, name: 'Hall', imageUrl: '', baseLayerUrl: '', width: 10, height: 10, annotations: [], tokens: [token('levelless', { characterId: levelless.id }), token('villain', { characterId: chars.Villain })] as never } });
      const res = await rate({ tokens: ['goblin', 'hero', 'levelless'].map((tokenId) => ({ tokenId })), characterIds: [chars.Ida] });
      expect(res.body).toMatchObject({ counted: 1, rung: { before: 1 }, partyTokenIds: ['hero', 'levelless'] });
      const npc = await rate({ tokens: ['goblin', 'villain'].map((tokenId) => ({ tokenId })), characterIds: [chars.Ida] });
      expect(npc.body).toMatchObject({ counted: 2, partyTokenIds: [], withoutXp: [{ tokenId: 'villain' }] });
      await prisma.map.delete({ where: { id: map.id } });
      await prisma.character.delete({ where: { id: levelless.id } });
    });

    it('reads the level of a multiclass sheet from its classes, and skips one above 20 with its reason', async () => {
      const sheet = (a: number, b: number) => ({ level: 3, classes: [{ name: 'Fighter', level: a }, { name: 'Wizard', level: b }] });
      const made = [];
      for (const [name, a, b] of [['Nine', 3, 6], ['Over', 11, 10]] as const) made.push(await prisma.character.create({ data: { userId: users[2], campaignId, gameSystem: 'FIFTH_EDITION', name, data: sheet(a, b) } }));
      const res = await rate({ tokens: [{ tokenId: 'goblin' }], characterIds: made.map((c) => c.id) });
      expect(res.body.party).toEqual([{ characterId: made[0].id, name: 'Nine', level: 9 }]);
      expect(res.body.skipped).toEqual([{ characterId: made[1].id, name: 'Over', reason: 'Its level is above 20' }]);
      await prisma.character.deleteMany({ where: { id: { in: made.map((c) => c.id) } } });
    });

    it('answers a foreign token, a foreign creature and one of a source the campaign does not list as unknown', async () => {
      const gone = randomUUID();
      const res = await rate({ tokens: [{ tokenId: 'goblin' }, { tokenId: 'foreign' }, { tokenId: 'gone' }], creatures: [creatures.foreign, creatures.unlisted, gone].map((creatureId) => ({ creatureId })) });
      expect(res.body).toMatchObject({ rawXp: 50, counted: 1, unknownTokenIds: ['foreign', 'gone'], unknownCreatureIds: [creatures.foreign, creatures.unlisted, gone] });
    });

    it('rates the characters named, and says why one was skipped', async () => {
      const levelless = await prisma.character.create({ data: { userId: users[2], campaignId, gameSystem: 'FIFTH_EDITION', name: 'Blank', data: {} } });
      const res = await rate({ tokens: [{ tokenId: 'goblin' }], characterIds: [chars.Bram, chars.Villain, chars.Elsewhere, levelless.id] });
      // One character: the factor's rung moves up by one.
      expect(res.body).toMatchObject({ rung: { before: 1, after: 2 }, adjustedXp: 500, perCharacter: { each: 50, rest: 0 } });
      expect(res.body.skipped).toEqual([
        { characterId: chars.Villain, name: 'Villain', reason: 'An NPC sheet' },
        { characterId: chars.Elsewhere, reason: 'Not a character of this campaign' },
        { characterId: levelless.id, name: 'Blank', reason: 'Its sheet holds no level' },
      ]);
      expect((await rate({ tokens: [{ tokenId: 'goblin' }] })).body.skipped).toEqual([{ characterId: levelless.id, name: 'Blank', reason: 'Its sheet holds no level' }]);
      const none = await rate({ tokens: [{ tokenId: 'goblin' }], characterIds: [levelless.id] });
      expect(none.status).toBe(400);
      expect(none.body.skipped).toHaveLength(1);
      await prisma.character.delete({ where: { id: levelless.id } });
    });

    it('rates a milestone campaign, and refuses one that is not 5E', async () => {
      await prisma.campaign.update({ where: { id: campaignId }, data: { advancement: 'milestone' } });
      expect((await rate({ tokens: [{ tokenId: 'goblin' }] })).status).toBe(200);
      await prisma.campaign.update({ where: { id: campaignId }, data: { gameSystem: 'FANTASY_D20' } });
      const res = await rate({ tokens: [{ tokenId: 'goblin' }] });
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/5E/);
    });

    it.each(['player', 'spectator', 'stranger'])('refuses a %s, with no number in the answer', async (who) => {
      const res = await rate({ tokens: [{ tokenId: 'hidden' }] }, who);
      expect(res.status).toBe(403);
      expect(JSON.stringify(res.body)).not.toMatch(/Xp|step|\d{2}/i);
    });

    it('writes nothing: no message, no log line, no change to a sheet or map', async () => {
      const state = async () => JSON.stringify([
        await prisma.message.count({ where: { campaignId } }), await prisma.diceRoll.count({ where: { campaignId } }), await prisma.systemLog.count({ where: { userId: users[1] } }),
        await prisma.character.findMany({ where: { campaignId }, orderBy: { id: 'asc' } }), await prisma.map.findMany({ where: { campaignId } }), await prisma.campaign.findUnique({ where: { id: campaignId } }),
      ]);
      const before = await state();
      expect((await rate({ tokens: [{ tokenId: 'hidden' }] })).status).toBe(200);
      expect(await state()).toBe(before);
    });
  });
});
