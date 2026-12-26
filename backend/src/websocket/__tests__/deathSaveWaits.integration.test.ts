/**
 * One death save waits for its answer at a time (Mistwarden, 2026-12-25), under the campaign rule that proposes them.
 *
 * - While a rolled save's proposal is open, the next `deathSave.roll` is refused with the reason, for the player and the
 *   DM alike, and rolls nothing; of two rolls at once one proposes.
 * - What closes the proposal frees the roll: accepted, dismissed, expired, healed, dead, the rule changed (which
 *   gives the turn's save back too). A scene change closes nothing.
 * - A restart keeps an open proposal, and a roll it cut off locks nobody out.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { cleanupCampaigns, cleanupUsers, createTestCampaign, createTestUser, prisma, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { createWsTestServer, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import * as proposalStore from '../../services/deathSaveProposals';
import { closeRollProposals, holdRoll, keepRoll, SAVE_WAITS } from '../../services/deathSaveProposals';
import { GameSystem } from '../../game-systems';
import { getBlankCharacterTemplate } from '../../validators/game-systems';
import { prisma as servicePrisma } from '../../config/database';
import { toJson } from '../../utils/prisma-json';
import { clearState, deathSaveRolledNow, deathSavesOwedNow, oweDeathSave, setState, type CombatantEntry } from '../initiativeState';

jest.setTimeout(30000);

let server: WsTestServer;
let gmId: string;
let ownerId: string;
let campaignId: string;
let characterId: string;
let maps: string[];
let rest: ReturnType<typeof request.agent>;
const cookies: Record<string, string> = {};
const open: ClientSocket[] = [];

type Saves = { successes: number; failures: number };
type Proposals = { characterId: string; proposals: Array<{ id: string; d20?: number }> };
const setSheet = (current: number, deathSaves: Saves = { successes: 0, failures: 0 }) =>
  prisma.character.update({ where: { id: characterId }, data: { data: toJson({ hp: { current, maximum: 20, temporary: 0 }, deathSaves }) } });
const setRule = (deathSaves: string) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: { deathSaves } } });
const proposals = () => prisma.deathSaveProposal.findMany({ where: { campaignId } });
const logged = () => prisma.diceRoll.count({ where: { campaignId } });
const connect = async (who: string) => {
  const socket = await server.connectAndAuth(cookies[who], campaignId);
  open.push(socket);
  return socket;
};
const until = async (check: () => Promise<boolean>) => { for (let i = 0; i < 100 && !(await check()); i += 1) await new Promise((r) => setTimeout(r, 50)); };

/** Roll, and wait for the proposal. */
async function roll(socket: ClientSocket, result = 12): Promise<string> {
  const sent = waitForEvent<Proposals>(socket, 'deathSave.proposals', 5000);
  socket.emit('deathSave.roll', { characterId, result });
  const { proposals: list } = await sent;
  expect(list).toHaveLength(1);
  return list[0].id;
}
async function refused(socket: ClientSocket, message = SAVE_WAITS): Promise<void> {
  const error = waitForEvent<{ message: string }>(socket, 'error', 5000);
  socket.emit('deathSave.roll', { characterId });
  expect((await error).message).toBe(message);
}

beforeAll(async () => {
  const stamp = randomUUID().slice(0, 8);
  const gmUser = await createTestUser({ email: `dswait-gm-${stamp}@test.mistwarden.local`, displayName: 'GM' });
  gmId = gmUser.id;
  ownerId = (await createTestUser({ email: `dswait-owner-${stamp}@test.mistwarden.local`, displayName: 'Owner' })).id;
  campaignId = (await createTestCampaign(gmId, { name: `Death save waits ${stamp}` })).id;
  characterId = (await prisma.character.create({ data: { userId: ownerId, campaignId, name: 'Liora', gameSystem: 'FIFTH_EDITION', data: {} } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: ownerId, campaignId, role: 'PLAYER', characterIds: [characterId] },
  ] });
  maps = [];
  for (const name of ['Crypt', 'Road']) {
    maps.push((await prisma.map.create({ data: {
      campaignId, name, imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 10, height: 10, gridSize: 50, annotations: [], tokens: [],
    } })).id);
  }
  rest = request.agent(createTestApp());
  expect((await rest.post('/api/auth/login').send({ email: gmUser.email, password: TEST_PASSWORD })).status).toBe(200);
  server = await createWsTestServer();
  cookies.gm = await server.loginAs(gmId);
  cookies.owner = await server.loginAs(ownerId);
});

beforeEach(async () => {
  clearState(campaignId);
  await setRule('suggest');
  await setSheet(0);
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: maps[0] } });
  await prisma.deathSaveProposal.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
});

afterEach(() => {
  for (const socket of open.splice(0)) socket.disconnect();
});

afterAll(async () => {
  await server?.close();
  clearState(campaignId);
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { id: characterId } });
  await cleanupCampaigns([campaignId]);
  await cleanupUsers([gmId, ownerId]);
});

/** The character's turn (or the goblin's after it) in a running fight. */
function fight(currentTokenId = 't'): void {
  const entry = (tokenId: string, of: string | null): CombatantEntry => ({
    tokenId, mapId: maps[0], name: tokenId, imageUrl: '', initiative: 10, hp: null, type: 'player', disposition: null, characterId: of,
  });
  setState(campaignId, { active: true, round: 1, currentTokenId, combatants: [entry('t', characterId), entry('goblin', null)] });
}

it('refuses the next roll while one waits, to the player and the DM, and rolls nothing', async () => {
  const [owner, gm] = [await connect('owner'), await connect('gm')];
  const id = await roll(owner);
  await refused(owner);
  await refused(gm);
  expect((await proposals()).map((p) => p.id)).toEqual([id]);
  // The first, typed roll stands in the log; the refused ones add nothing.
  expect(await logged()).toBe(1);
});

it('makes one proposal and one logged roll of two rolls at the same moment', async () => {
  const [owner, gm] = [await connect('owner'), await connect('gm')];
  const errors: string[] = [];
  for (const s of [owner, gm]) s.on('error', (e: { message: string }) => errors.push(e.message));
  const sent = waitForEvent<Proposals>(owner, 'deathSave.proposals', 5000);
  owner.emit('deathSave.roll', { characterId });
  gm.emit('deathSave.roll', { characterId });
  expect((await sent).proposals).toHaveLength(1);
  await until(async () => errors.length > 0);
  expect(errors).toEqual([SAVE_WAITS]);
  expect(await proposals()).toHaveLength(1);
  expect(await logged()).toBe(1);
});

it('gives the turn back to a save refused for the one that waits, and it is rolled once that is answered', async () => {
  const owner = await connect('owner');
  const id = await roll(owner);
  fight();
  const sent: Array<{ deathSaveRolled?: boolean }> = [];
  owner.on('initiative.state', (s: { deathSaveRolled?: boolean }) => sent.push(s));
  await refused(owner);
  // The order goes out again, so none sent while the mark stood is the last one.
  await until(async () => sent.length > 0);
  expect(sent.length).toBeGreaterThan(0);
  expect(sent.at(-1)?.deathSaveRolled).toBeUndefined();
  expect(deathSaveRolledNow(campaignId)).toBe(false);
  const emptied = waitForEvent<Proposals>(owner, 'deathSave.proposals', 5000);
  owner.emit('deathSave.dismiss', { characterId, proposalId: id });
  await emptied;
  await roll(owner);
  expect(deathSaveRolledNow(campaignId)).toBe(true);
  await refused(owner, 'The death save for this turn is already made');
});

it('is not held up by the failure a hit proposed', async () => {
  const gm = await connect('gm');
  const sent = waitForEvent<Proposals>(gm, 'deathSave.proposals', 5000);
  gm.emit('character.hp.update', { characterId, delta: -3 });
  await sent;
  const both = waitForEvent<Proposals>(gm, 'deathSave.proposals', 5000);
  gm.emit('deathSave.roll', { characterId, result: 12 });
  expect((await both).proposals).toHaveLength(2);
});

describe('what closes the proposal frees the roll', () => {
  const hp = (change: object) => async (gm: ClientSocket) => { gm.emit('character.hp.update', { characterId, ...change }); };
  it.each<[string, (gm: ClientSocket, id: string) => Promise<unknown>]>([
    ['accepted', async (gm, proposalId) => { gm.emit('deathSave.accept', { characterId, proposalId }); }],
    ['declined', async (gm, proposalId) => { gm.emit('deathSave.dismiss', { characterId, proposalId }); }],
    ['healed', hp({ delta: 5 })],
    ['healed by a sheet save', async () => expect((await rest.put(`/api/characters/${characterId}`)
      .send({ data: { ...getBlankCharacterTemplate(GameSystem.FIFTH_EDITION), hp: { current: 5, maximum: 20, temporary: 0 } } })).status).toBe(200)],
    ['dead by the failure a hit proposed, accepted', async (gm) => {
      await setSheet(0, { successes: 0, failures: 2 });
      const sent = waitForEvent<Proposals>(gm, 'deathSave.proposals', 5000);
      gm.emit('character.hp.update', { characterId, delta: -3 });
      const hit = (await sent).proposals.find((p) => p.d20 === undefined);
      gm.emit('deathSave.accept', { characterId, proposalId: hit?.id });
    }],
    ['the rule changed', async () => expect((await rest.put(`/api/campaigns/${campaignId}`).send({ automation: { deathSaves: 'manual' } })).status).toBe(200)],
  ])('%s', async (_how, close) => {
    const [owner, gm] = [await connect('owner'), await connect('gm')];
    const id = await roll(owner);
    let last: Proposals | undefined;
    owner.on('deathSave.proposals', (p: Proposals) => { last = p; });
    await close(gm, id);
    await until(async () => last !== undefined && !last.proposals.some((p) => p.id === id));
    // The prompt went with it, for the player too.
    expect(last?.proposals.map((p) => p.id)).toEqual([]);
    // Down again (or back at 0 after a revival): the next save is a new one.
    await setSheet(0);
    await setRule('suggest');
    expect(await roll(owner)).not.toBe(id);
  });

  it('expired', async () => {
    const owner = await connect('owner');
    const id = await roll(owner);
    await prisma.deathSaveProposal.update({ where: { id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await roll(owner)).not.toBe(id);
  });

  it('but not by the same rule saved again, nor by another scene: it is answered from there', async () => {
    const owner = await connect('owner');
    const id = await roll(owner);
    expect((await rest.put(`/api/campaigns/${campaignId}`).send({ automation: { deathSaves: 'suggest' } })).status).toBe(200);
    expect((await rest.put(`/api/campaigns/${campaignId}/maps/${maps[1]}/set-current`)).status).toBe(200);
    await refused(owner);
    const applied = waitForEvent<{ deathSaves: Saves }>(owner, 'character.hp.updated', 5000);
    owner.emit('deathSave.accept', { characterId, proposalId: id });
    expect((await applied).deathSaves).toEqual({ successes: 1, failures: 0 });
  });
});

it('keeps the lock of an open proposal over a restart, and lets a roll the restart cut off lapse', async () => {
  let owner = await connect('owner');
  await roll(owner);
  for (const socket of open.splice(0)) socket.disconnect();
  await server.close();
  server = await createWsTestServer();
  cookies.gm = await server.loginAs(gmId);
  cookies.owner = await server.loginAs(ownerId);
  owner = await connect('owner');
  await refused(owner);

  await prisma.deathSaveProposal.deleteMany({ where: { campaignId } });
  const cut = await holdRoll(campaignId, characterId);
  if ('error' in cut) throw new Error(cut.error);
  await refused(owner);
  // Not listed, and gone within the minute.
  const listed = waitForEvent<Proposals>(owner, 'deathSave.proposals');
  owner.emit('deathSave.proposals.request', { characterId });
  expect((await listed).proposals).toEqual([]);
  const { expiresAt } = await prisma.deathSaveProposal.findUniqueOrThrow({ where: { id: cut.id } });
  expect(expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(60_000);
  await prisma.deathSaveProposal.update({ where: { id: cut.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
  await roll(owner);
});

it('proposes nothing for a roll closed while its d20 was in the air, nor under a rule that no longer proposes', async () => {
  const held = await holdRoll(campaignId, characterId);
  if ('error' in held) throw new Error(held.error);
  await closeRollProposals(campaignId);
  expect(await keepRoll(held.id, { kind: 'roll', d20: 12 }, {} as never)).toBe(false);
  await setRule('auto');
  expect(await holdRoll(campaignId, characterId)).toEqual({ error: expect.stringContaining('rule for death saves') });
  expect(await proposals()).toEqual([]);
});

describe('a rule changed away from "propose" gives the turn\'s save back', () => {
  const change = async () => expect((await rest.put(`/api/campaigns/${campaignId}`).send({ automation: { deathSaves: 'auto' } })).status).toBe(200);

  it('of a save that waited: rolled again in the same turn, under the new rule', async () => {
    fight();
    const owner = await connect('owner');
    await roll(owner);
    expect(deathSaveRolledNow(campaignId)).toBe(true);
    await change();
    expect(deathSaveRolledNow(campaignId)).toBe(false);
    const applied = waitForEvent<{ deathSaves: Saves }>(owner, 'character.hp.updated', 5000);
    owner.emit('deathSave.roll', { characterId, result: 12 });
    expect((await applied).deathSaves).toEqual({ successes: 1, failures: 0 });
  });

  it('not of a save an accept took first: it counts, and the turn stays used', async () => {
    fight();
    const owner = await connect('owner');
    await roll(owner);
    const spy = jest.spyOn(servicePrisma.deathSaveProposal, 'findMany').mockImplementationOnce((async (args: Parameters<typeof prisma.deathSaveProposal.findMany>[0]) => {
      const rows = await prisma.deathSaveProposal.findMany(args);
      await prisma.deathSaveProposal.deleteMany({ where: { campaignId } });
      return rows;
    }) as never);
    await closeRollProposals(campaignId, { again: true });
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
    expect(deathSaveRolledNow(campaignId)).toBe(true);
  });

  it('of one owed from a passed turn, which is owed again', async () => {
    fight('goblin');
    oweDeathSave(campaignId, characterId);
    await roll(await connect('owner'));
    expect(deathSavesOwedNow(campaignId)).toEqual([]);
    await change();
    expect(deathSavesOwedNow(campaignId)).toEqual([characterId]);
  });

  it('of one whose d20 is still in the air', async () => {
    fight();
    const owner = await connect('owner');
    // The rule changes once the d20 is rolled, before its proposal is kept.
    const kept = jest.spyOn(proposalStore, 'keepRoll').mockImplementationOnce(async () => { await change(); return false; });
    try {
      const error = waitForEvent<{ message: string }>(owner, 'error', 5000);
      owner.emit('deathSave.roll', { characterId, result: 12 });
      expect((await error).message).toMatch(/changes nothing/);
    } finally {
      kept.mockRestore();
    }
    expect(deathSaveRolledNow(campaignId)).toBe(false);
    expect(await proposals()).toEqual([]);
  });
});

it('holds no place for a character healed since the roll was asked for', async () => {
  await setSheet(3);
  expect(await holdRoll(campaignId, characterId)).toEqual({ error: expect.stringMatching(/^No death save/) });
  expect(await proposals()).toEqual([]);
});
