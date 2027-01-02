// Added for Mistwarden on 2026-12-18.
/**
 * An NPC sheet stays an NPC sheet when the GM seat moves (Character.npc,
 * services/sheetHp.ts). Before and after PUT /api/campaigns/:id/gm, no player
 * reads an NPC sheet: not by REST, not in the roster or the campaign, not by
 * `character.updated`, not by the name on a roll made from it. The new GM
 * reads every NPC sheet; the old one, now a player, reads none. A player's
 * character is read by everyone throughout.
 *
 * One NPC sheet is made by the GM through the API (marked on creation), one
 * is written straight to the database with no mark (a sheet from before the
 * mark): the hand-over marks and moves both. Bob, who takes the seat, has an
 * unmarked character of his own: it stays his and the table's, also when he
 * hands the seat back.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { createWsTestServer, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { toJson } from '../../utils/prisma-json';

jest.setTimeout(30000);

const app = createTestApp();
const runId = randomUUID().slice(0, 8);
const email = (name: string) => `npcmark-${name}-${runId}@test.mistwarden.local`;
const NPC_NAME = 'Quillon Marrowgate';
const OLD_NPC_NAME = 'Brannoch Siltvane';
const NPC_TEXT = /Quillon Marrowgate|Brannoch Siltvane|Zenthra note 6612/;

type Who = 'gm' | 'alice' | 'bob';
let server: WsTestServer;
const ids = {} as Record<Who | 'spec', string>;
const agents = {} as Record<Who, ReturnType<typeof request.agent>>;
const sockets = {} as Record<Who, ClientSocket>;
const heard: Record<Who, Array<[string, unknown]>> = { gm: [], alice: [], bob: [] };
let campaignId: string, npcId: string, oldNpcId: string, pcId: string, bobPcId: string;
const pcs = () => [pcId, bobPcId].sort();

const sheet = (name: string) => ({
  characterName: name, class: 'Fighter', level: 3, race: 'Human', proficiencyBonus: 2,
  stats: {
    strength: { score: 16, modifier: 3 }, dexterity: { score: 12, modifier: 1 }, constitution: { score: 14, modifier: 2 },
    intelligence: { score: 10, modifier: 0 }, wisdom: { score: 12, modifier: 1 }, charisma: { score: 8, modifier: -1 },
  },
  hp: { maximum: 20, current: 20, temporary: 0 },
  deathSaves: { successes: 0, failures: 0 },
  hitDice: [{ class: 'fighter', die: 'd10', maximum: 3, remaining: 3 }],
});
const npcSheet = (name: string) => ({ ...sheet(name), backstory: 'Zenthra note 6612' });

const signIn = async (name: string) => {
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email: email(name), password: TEST_PASSWORD })).status).toBe(200);
  return agent;
};
const quiet = () => new Promise((resolve) => setTimeout(resolve, 400));
const clear = () => { for (const who of Object.keys(heard) as Who[]) heard[who] = []; };

/** What `who` may read of the NPC sheets and the PC, by every REST route that lists or serves a sheet. */
async function reads(who: Who) {
  const agent = agents[who];
  const one = async (id: string) => (await agent.get(`/api/characters/${id}`)).status;
  const campaign = (await agent.get(`/api/campaigns/${campaignId}`)).body.campaign as { characters: Array<{ id: string }>; memberships: Array<{ characterIds: string[] }> };
  const roster = (await agent.get(`/api/campaigns/${campaignId}/characters`)).body as { roster: Array<{ characters: Array<{ id: string }> }> };
  const list = (await agent.get('/api/campaigns')).body as unknown;
  return {
    npc: await one(npcId),
    oldNpc: await one(oldNpcId),
    pc: await one(pcId),
    bobPc: await one(bobPcId),
    campaignCharacters: campaign.characters.map((c) => c.id).sort(),
    membershipIds: campaign.memberships.flatMap((m) => m.characterIds).sort(),
    roster: roster.roster.flatMap((m) => m.characters.map((c) => c.id)).sort(),
    rows: roster.roster.flatMap((m) => m.characters),
    text: JSON.stringify([campaign, roster, list]),
  };
}

/** `who` reads no NPC sheet by REST; the PC they do. */
async function expectNoNpc(who: Who) {
  const r = await reads(who);
  expect(r.npc).toBe(404);
  expect(r.oldNpc).toBe(404);
  expect([r.pc, r.bobPc]).toEqual([200, 200]);
  expect(r.campaignCharacters).toEqual(pcs());
  expect(r.membershipIds).toEqual(pcs());
  expect(r.roster).toEqual(pcs());
  expect(r.text).not.toMatch(NPC_TEXT);
}

/** `who` reads every sheet by REST. */
async function expectAll(who: Who) {
  const r = await reads(who);
  expect([r.npc, r.oldNpc, r.pc, r.bobPc]).toEqual([200, 200, 200, 200]);
  expect(r.campaignCharacters).toEqual([npcId, oldNpcId, ...pcs()].sort());
  expect(r.roster).toEqual([npcId, oldNpcId, ...pcs()].sort());
}

/** The GM `gm` saves an NPC sheet and rolls from it in public: `players` hear neither its sheet nor its name. */
async function expectQuietSocket(gm: Who, players: Who[]) {
  clear();
  const saved = waitForEvent(sockets[gm], 'character.updated');
  expect((await agents[gm].put(`/api/characters/${npcId}`).send({ data: npcSheet(NPC_NAME) })).status).toBe(200);
  await saved;
  const rolled = waitForEvent<{ characterName: string | null }>(sockets[gm], 'dice.rolled');
  sockets[gm].emit('dice.roll', { expression: '1d20', characterName: NPC_NAME, characterId: npcId, purpose: 'Strength Check', kind: 'check', secret: false });
  expect((await rolled).characterName).toBe(NPC_NAME);
  await quiet();
  for (const who of players) {
    expect(heard[who].filter(([event, p]) => event === 'character.updated' && (p as { characterId?: string }).characterId === npcId)).toEqual([]);
    expect(JSON.stringify(heard[who])).not.toMatch(NPC_TEXT);
  }
}

beforeAll(async () => {
  for (const who of ['gm', 'alice', 'bob'] as const) ids[who] = (await createTestUser({ email: email(who), displayName: `Mark ${who}` })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `NPC mark ${runId}`, ownerId: ids.gm, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
  // A sheet from before the mark: written with none.
  oldNpcId = (await prisma.character.create({ data: { userId: ids.gm, campaignId, name: OLD_NPC_NAME, gameSystem: 'FIFTH_EDITION', data: toJson(npcSheet(OLD_NPC_NAME)) } })).id;
  pcId = (await prisma.character.create({ data: { userId: ids.alice, campaignId, name: 'Aldra', gameSystem: 'FIFTH_EDITION', data: toJson(sheet('Aldra')) } })).id;
  bobPcId = (await prisma.character.create({ data: { userId: ids.bob, campaignId, name: 'Brin', gameSystem: 'FIFTH_EDITION', data: toJson(sheet('Brin')) } })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: ids.gm, campaignId, role: 'GM', characterIds: [oldNpcId] },
      { userId: ids.alice, campaignId, role: 'PLAYER', characterIds: [pcId] },
      { userId: ids.bob, campaignId, role: 'PLAYER', characterIds: [bobPcId] },
    ],
  });
  server = await createWsTestServer();
  for (const who of ['gm', 'alice', 'bob'] as const) {
    sockets[who] = await server.connectAndAuth(await server.loginAs(ids[who]), campaignId);
    sockets[who].onAny((event: string, payload: unknown) => { heard[who].push([event, payload]); });
    // One after another: the sign-in limiter counts sign-ins arriving together.
    agents[who] = await signIn(who);
  }
  // The GM makes an NPC through the API.
  const made = await agents.gm.post('/api/characters').send({ name: NPC_NAME, gameSystem: 'FIFTH_EDITION', campaignId, data: npcSheet(NPC_NAME) });
  expect(made.status).toBe(201);
  npcId = made.body.character.id;
});

afterAll(async () => {
  for (const s of Object.values(sockets)) s?.disconnect();
  await server?.close();
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: Object.values(ids) } } });
});

describe('the roster', () => {
  it('carries each character\'s classes and level for those who may read it, and nothing else of the sheet', async () => {
    const [gm, alice] = [await reads('gm'), await reads('alice')];
    const Fighter = { classes: [{ name: 'Fighter', level: 3 }], level: 3 };
    for (const id of pcs()) expect(alice.rows.find((c) => c.id === id)).toMatchObject(Fighter);
    expect(gm.rows.find((c) => c.id === npcId)).toMatchObject(Fighter);
    expect(alice.rows.map((c) => c.id).sort()).toEqual(pcs());
    const fields = ['classes', 'gameSystem', 'hp', 'icon', 'id', 'level', 'name', 'tokenImageUrl', 'userId'];
    for (const row of alice.rows) expect(Object.keys(row).sort()).toEqual(fields);
    // Whether a sheet is an NPC's goes to the GM alone: on a travel map those come along only where picked.
    for (const row of gm.rows) expect(Object.keys(row).sort()).toEqual([...fields, 'npc'].sort());
  });
});

describe('a GM hand-over', () => {
  it('keeps every NPC sheet from the players before and after, and gives it to the new GM, not the old one', async () => {
    // Before: the GM reads all; neither player reads an NPC sheet.
    await expectAll('gm');
    await expectNoNpc('alice');
    await expectNoNpc('bob');
    await expectQuietSocket('gm', ['alice', 'bob']);

    const handed = await agents.gm.put(`/api/campaigns/${campaignId}/gm`).send({ userId: ids.bob });
    expect(handed.status).toBe(200);
    // The old GM, the caller, is told the seat moved, not the ids of the sheets that went with it.
    expect(JSON.stringify(handed.body)).not.toContain(npcId);
    expect(JSON.stringify(handed.body)).not.toContain(oldNpcId);
    await quiet();
    // The new GM's and the old GM's pages are told to refetch for each sheet that moved; Alice is told nothing of them.
    const rosterFor = (who: Who) => heard[who].filter(([event]) => event === 'roster.updated').map(([, p]) => (p as { characterId?: string }).characterId);
    for (const who of ['bob', 'gm'] as const) expect(rosterFor(who)).toEqual(expect.arrayContaining([npcId, oldNpcId]));
    expect(rosterFor('alice')).not.toContain(npcId);

    // After: Bob is the GM and reads every NPC sheet; the old GM, a player now, reads none, nor does Alice.
    await expectAll('bob');
    await expectNoNpc('gm');
    await expectNoNpc('alice');
    await expectQuietSocket('bob', ['gm', 'alice']);

    // Both NPC sheets carry the mark and sit with the new GM; the PC is untouched.
    const rows = await prisma.character.findMany({ where: { campaignId }, select: { id: true, userId: true, npc: true } });
    expect(rows.find((r) => r.id === npcId)).toMatchObject({ userId: ids.bob, npc: true });
    expect(rows.find((r) => r.id === oldNpcId)).toMatchObject({ userId: ids.bob, npc: true });
    expect(rows.find((r) => r.id === pcId)).toMatchObject({ userId: ids.alice });
    expect(rows.find((r) => r.id === bobPcId)).toMatchObject({ userId: ids.bob, npc: false });
    const lists = await prisma.campaignMembership.findMany({ where: { campaignId }, select: { userId: true, characterIds: true } });
    expect(lists.find((m) => m.userId === ids.bob)?.characterIds.sort()).toEqual([npcId, oldNpcId, bobPcId].sort());
    expect(lists.find((m) => m.userId === ids.gm)?.characterIds).toEqual([]);
    expect(lists.find((m) => m.userId === ids.alice)?.characterIds).toEqual([pcId]);
  });

  it('handed back, the NPC sheets go with the seat again and Bob keeps his character', async () => {
    expect((await agents.bob.put(`/api/campaigns/${campaignId}/gm`).send({ userId: ids.gm })).status).toBe(200);
    await quiet();
    await expectAll('gm');
    await expectNoNpc('bob');
    await expectNoNpc('alice');
    const rows = await prisma.character.findMany({ where: { campaignId }, select: { id: true, userId: true } });
    expect(rows.find((r) => r.id === npcId)?.userId).toBe(ids.gm);
    expect(rows.find((r) => r.id === oldNpcId)?.userId).toBe(ids.gm);
    expect(rows.find((r) => r.id === bobPcId)?.userId).toBe(ids.bob);
    // Seat to Bob once more, for the mark tests below.
    expect((await agents.gm.put(`/api/campaigns/${campaignId}/gm`).send({ userId: ids.bob })).status).toBe(200);
    await quiet();
  });
});

describe('the mark through the API', () => {
  // After the hand-over above: Bob is the GM, the old GM and Alice are players.
  it('is refused from a player, on create and on update; the GM gives it, and a PC the GM makes is the table\'s', async () => {
    const made = await agents.alice.post('/api/characters').send({ name: 'Sneaky', gameSystem: 'FIFTH_EDITION', campaignId, data: sheet('Sneaky'), npc: true });
    expect(made.status).toBe(403);
    expect((await agents.alice.put(`/api/characters/${pcId}`).send({ npc: true })).status).toBe(403);
    expect((await prisma.character.findUnique({ where: { id: pcId }, select: { npc: true } }))?.npc).not.toBe(true);

    // A player's own sheet in the campaign is their character, unasked.
    const own = await agents.alice.post('/api/characters').send({ name: 'Second', gameSystem: 'FIFTH_EDITION', campaignId, data: sheet('Second') });
    expect(own.status).toBe(201);
    expect((await prisma.character.findUnique({ where: { id: own.body.character.id }, select: { npc: true } }))?.npc).toBe(false);

    // The GM makes a PC of their own: every member reads it; marked NPC again, none does.
    const hero = await agents.bob.post('/api/characters').send({ name: 'Bob Hero', gameSystem: 'FIFTH_EDITION', campaignId, data: sheet('Bob Hero'), npc: false });
    expect(hero.status).toBe(201);
    expect((await agents.alice.get(`/api/characters/${hero.body.character.id}`)).status).toBe(200);
    clear();
    const told = waitForEvent(sockets.bob, 'roster.updated');
    expect((await agents.bob.put(`/api/characters/${hero.body.character.id}`).send({ npc: true })).status).toBe(200);
    expect(await told).toMatchObject({ action: 'character.assigned', characterId: hero.body.character.id });
    await quiet();
    // Alice read it before: she is told it went, and nothing else.
    const rosterTo = (who: Who) => heard[who].filter(([event]) => event === 'roster.updated').map(([, p]) => p);
    expect(rosterTo('alice')).toEqual([expect.objectContaining({ action: 'character.unassigned', characterId: hero.body.character.id })]);
    expect((await agents.alice.get(`/api/characters/${hero.body.character.id}`)).status).toBe(404);
    // A sheet she never read, marked NPC: she hears nothing of it.
    const kept = (await prisma.character.create({ data: { userId: ids.bob, campaignId, name: 'Kept', gameSystem: 'FIFTH_EDITION', data: toJson(sheet('Kept')) } })).id;
    await prisma.campaignMembership.update({ where: { userId_campaignId: { userId: ids.bob, campaignId } }, data: { characterIds: { push: kept } } });
    clear();
    const toGm = waitForEvent(sockets.bob, 'roster.updated');
    expect((await agents.bob.put(`/api/characters/${kept}`).send({ npc: true })).status).toBe(200);
    expect(await toGm).toMatchObject({ characterId: kept });
    await quiet();
    for (const who of ['alice', 'gm'] as const) expect(JSON.stringify(heard[who])).not.toContain(kept);
    // Nor does the campaign list name it under the GM.
    expect(JSON.stringify((await agents.alice.get('/api/campaigns')).body)).not.toContain(hero.body.character.id);
  });

  it('true to false: the players who can now read the sheet are told it is theirs to read, the GM too', async () => {
    const made = await agents.bob.post('/api/characters').send({ name: 'Turncoat', gameSystem: 'FIFTH_EDITION', campaignId, data: sheet('Turncoat'), npc: true });
    expect(made.status).toBe(201);
    const id = made.body.character.id as string;
    expect((await agents.alice.get(`/api/characters/${id}`)).status).toBe(404);
    await quiet();
    clear();
    expect((await agents.bob.put(`/api/characters/${id}`).send({ npc: false })).status).toBe(200);
    await quiet();
    const rosterTo = (who: Who) => heard[who].filter(([event]) => event === 'roster.updated').map(([, p]) => p);
    for (const who of Object.keys(heard) as Who[]) expect(rosterTo(who)).toEqual([expect.objectContaining({ action: 'character.assigned', characterId: id })]);
    for (const who of ['alice', 'gm'] as const) expect((await agents[who].get(`/api/characters/${id}`)).status).toBe(200);
  });

  it('a player\'s sheet marked NPC goes from every other player, who are told it is gone; its owner and the GM keep it', async () => {
    const made = await agents.alice.post('/api/characters').send({ name: 'Defector', gameSystem: 'FIFTH_EDITION', campaignId, data: sheet('Defector') });
    expect(made.status).toBe(201);
    const id = made.body.character.id as string;
    // `gm` is a player since the hand-over: they read Alice's character.
    expect((await agents.gm.get(`/api/characters/${id}`)).status).toBe(200);
    await quiet();
    clear();
    expect((await agents.bob.put(`/api/characters/${id}`).send({ npc: true })).status).toBe(200);
    await quiet();
    const rosterTo = (who: Who) => heard[who].filter(([event]) => event === 'roster.updated').map(([, p]) => p);
    expect(rosterTo('gm')).toEqual([expect.objectContaining({ action: 'character.unassigned', characterId: id })]);
    for (const who of ['alice', 'bob'] as const) expect(rosterTo(who)).toEqual([expect.objectContaining({ action: 'character.assigned', characterId: id })]);
    expect((await agents.gm.get(`/api/characters/${id}`)).status).toBe(404);
    expect(JSON.stringify((await agents.gm.get(`/api/campaigns/${campaignId}`)).body)).not.toContain(id);
    expect(JSON.stringify((await agents.gm.get(`/api/campaigns/${campaignId}/characters`)).body)).not.toContain(id);
    for (const who of ['alice', 'bob'] as const) expect((await agents[who].get(`/api/characters/${id}`)).status).toBe(200);
  });

  it('leaves a spectator\'s sheet unmarked, theirs and the GM\'s alone, made in the campaign or brought to it', async () => {
    const specId = (await createTestUser({ email: email('spec'), displayName: 'Mark spec' })).id;
    ids.spec = specId;
    await prisma.campaignMembership.create({ data: { userId: specId, campaignId, role: 'SPECTATOR', characterIds: [] } });
    const spec = await signIn('spec');
    const made = await spec.post('/api/characters').send({ name: 'Watcher', gameSystem: 'FIFTH_EDITION', campaignId, data: sheet('Watcher') });
    expect(made.status).toBe(201);
    const loose = await spec.post('/api/characters').send({ name: 'Drifter', gameSystem: 'FIFTH_EDITION', data: sheet('Drifter') });
    expect((await spec.post(`/api/characters/${loose.body.character.id}/assign`).send({ campaignId })).status).toBe(200);
    for (const id of [made.body.character.id, loose.body.character.id]) {
      expect((await prisma.character.findUnique({ where: { id }, select: { npc: true } }))?.npc).toBeNull();
      expect((await agents.alice.get(`/api/characters/${id}`)).status).toBe(404);
      expect((await spec.get(`/api/characters/${id}`)).status).toBe(200);
      expect((await agents.bob.get(`/api/characters/${id}`)).status).toBe(200);
    }
  });
});
