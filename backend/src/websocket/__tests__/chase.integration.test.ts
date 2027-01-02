// Added for Mistwarden on 2027-01-02.
/**
 * A chase over the socket (services/chase.ts): who starts it with what, the turns and the distances, what sprinting costs, what is in the
 * way, getting away, the automation levels, taking steps back, the fight beside it, and what each at the table is sent of it.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import { randomUUID } from 'crypto';
import type { Prisma } from '@prisma/client';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { cleanupCampaigns, cleanupUsers, createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { createWsTestServer, type WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { prepareCampaignExport } from '../../services/campaignExporter';
import { importCampaign } from '../../services/campaignImporter';
import type { HeldChase } from '../../services/chaseState';
import { CHASE_TABLES } from '../../services/chaseTables';
import type { ChaseForGm, ChaseForPlayer } from '../../services/chaseView';
import { addCombatants, endCombat, nextTurn, previousTurn, removeCombatant, reorderCombatants, setInitiative, startCombat } from '../../services/initiative';
import { openPracticeCampaign, resetPracticeCampaign } from '../../services/practiceCampaign';
import { prepareRows } from '../../services/randomTables';
import { clearOffers } from '../../services/reactions';
import { clearRollRequests } from '../../services/rollRequests';
import { clearStealth } from '../../services/stealth';
import { backgroundWork } from '../../utils/backgroundWork';
import { withMapsLocked } from '../../utils/mapTokens';
import { toJson } from '../../utils/prisma-json';
import { RowGivesSchema, TableSchema } from '../../validators/randomTables';
import { clearState, getState } from '../initiativeState';

jest.setTimeout(30000);

type Answer = Record<string, unknown> & { ok: boolean; error?: string };
interface Prompt { text?: string; requestId: string; creatureId: string; label: string; dc?: number; d20?: { mode?: string } }

const runId = randomUUID().slice(0, 8);
const app = createTestApp();
let server: WsTestServer;
let gmId: string, playerId: string, otherId: string, campaignId: string, mapId: string, brannId: string, israId: string, spyId: string;
let gm: ClientSocket, player: ClientSocket, other: ClientSocket;
const campaigns: string[] = [];
const heard = new Map<ClientSocket, Array<[string, unknown]>>();

const call = (socket: ClientSocket, event: string, payload: unknown = {}) => socket.timeout(15000).emitWithAck(event, payload) as Promise<Answer>;
const of = <T>(socket: ClientSocket, event: string) => heard.get(socket)!.filter(([e]) => e === event).map(([, p]) => p as T);
const dm = () => ({ campaignId, userId: gmId, role: 'GM' });
/** Everything sent before this has come: an answer follows what the same socket was sent. */
const settled = async () => {
  await backgroundWork.finished();
  await Promise.all([gm, player, other].map((s) => call(s, 'encounter.dismiss', { encounterId: 'none' })));
};
/** What each of them has on the page. */
async function sent<T>(socket: ClientSocket): Promise<T | null> {
  await settled();
  return of<{ chase: T | null }>(socket, 'chase.state').at(-1)?.chase ?? null;
}
const seenByGm = async () => (await sent<ChaseForGm>(gm))!;
const seenBy = async (socket: ClientSocket) => (await sent<ChaseForPlayer>(socket))!;
const ok = async (socket: ClientSocket, event: string, payload: unknown = {}) => { const answer = await call(socket, event, payload); expect(answer).toMatchObject({ ok: true }); return answer; };
/** What every die shows from now on, as a share of its sides. */
const dice = (share: number) => jest.spyOn(Math, 'random').mockReturnValue(share);
const d20 = (face: number) => dice((face - 0.5) / 20);

const tok = (id: string, x: number, extra: Record<string, unknown> = {}) => ({
  id, name: id, imageUrl: '', position: { x, y: 5 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
  conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', disposition: 'hostile', ...extra,
});
const brann = (x = 2) => tok('brann', x, { controlledBy: playerId, characterId: brannId, type: 'player', disposition: null });
const isra = (x = 3) => tok('isra', x, { controlledBy: otherId, characterId: israId, type: 'player', disposition: null });
const wolf = (id = 'wolf', x = 10, extra: object = {}) => tok(id, x, {
  hp: { current: 11, max: 11, temp: 0 }, statBlock: { speed: '40 ft., swim 20 ft.', senses: 'passive Perception 13', abilities: { str: 12, dex: 15, con: 12, int: 3, wis: 12, cha: 6 }, skills: { perception: 3, stealth: 4 } }, ...extra,
});
// Constitution 14: five free sprints. Passive Perception 10.
const data = (name: string, more: object = {}) => ({
  characterName: name, race: 'Human', class: 'Fighter', level: 1, armorClass: 12, proficiencyBonus: 2, speed: 30, hp: { current: 20, maximum: 20, temporary: 0 }, deathSaves: { successes: 0, failures: 0 }, conditions: [],
  stats: Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((a) => [a, a === 'constitution' ? { score: 14, modifier: 2 } : { score: 10, modifier: 0 }])), ...more,
});
const sheet = async (id: string) => (await prisma.character.findUniqueOrThrow({ where: { id } })).data as { exhaustionLevel?: number; chaseExhaustion?: number; conditions: string[]; hp: { current: number } };
const place = (...list: object[]) => withMapsLocked([mapId], (tx) => tx.map.update({ where: { id: mapId }, data: { tokens: toJson(list) } }));
const campaign = (change: Prisma.CampaignUncheckedUpdateInput) => prisma.campaign.update({ where: { id: campaignId }, data: change });
const auto = (more: object = {}) => campaign({ automation: { standardActions: 'auto', ...more } });
const kept = async () => (await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { chase: true } })).chase as unknown as HeldChase | null;
/** A table whose every row is this one. */
const always = async (gives: object | undefined, text = 'A wall of thorns.') => (await prisma.campaignTable.create({ data: { campaignId, name: 'Thorns', die: 'd20', rows: toJson([{ from: 1, to: 20, text, ...(gives && { gives }) }]) } })).id;

const BRANN = { tokenId: 'brann', side: 'flees', initiative: 20 };
const WOLF = { tokenId: 'wolf', side: 'follows', initiative: 10 };
const ISRA = { tokenId: 'isra', side: 'flees', initiative: 15 };
const start = (more: object = {}) => ok(gm, 'chase.start', { participants: [BRANN, WOLF], ...more });
const named = (chase: { participants: Array<{ id: string; name: string }> }, name: string) => chase.participants.find((p) => p.name === name)!.id;
const byName = <P extends { name: string }>(chase: { participants: P[] }, name: string): P => chase.participants.find((p) => p.name === name)!;
/** The distances by the names of each pair. */
const gaps = (chase: { participants: Array<{ id: string; name: string }>; distances: Array<{ flees: string; follows: string; feet: number }> }) => {
  const name = (id: string) => chase.participants.find((p) => p.id === id)?.name;
  return Object.fromEntries(chase.distances.map((d) => [`${name(d.flees)} ${name(d.follows)}`, d.feet]));
};
/** The one whose turn it is goes, by the DM or `who`. */
async function move(more: object = {}, who = gm): Promise<Answer> {
  const chase = await seenByGm();
  return call(who, 'chase.move', { participantId: chase.currentId, turnId: chase.turnId, ...more });
}
async function endTurn(more: object = {}, who = gm): Promise<Answer> {
  return call(who, 'chase.endTurn', { turnId: (await seenByGm()).turnId, ...more });
}
async function signedIn(userId: string) {
  const agent = request.agent(app);
  await agent.post('/api/auth/login').send({ email: (await prisma.user.findUniqueOrThrow({ where: { id: userId } })).email, password: TEST_PASSWORD }).expect(200);
  return agent;
}

beforeAll(async () => {
  [gmId, playerId, otherId] = (await Promise.all(['gm', 'p', 'q'].map((n) => createTestUser({ email: `chase-${n}-${runId}@test.mistwarden.local`, displayName: `Chase ${n}` })))).map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Chase ${runId}`, ownerId: gmId, vibeSettings: {}, gameSystem: 'FIFTH_EDITION', status: 'ACTIVE' } })).id;
  campaigns.push(campaignId);
  const character = async (userId: string, name: string, npc = false) => (await prisma.character.create({ data: { userId, campaignId, name, gameSystem: 'FIFTH_EDITION', npc, data: toJson(data(name)) } })).id;
  [brannId, israId, spyId] = [await character(playerId, 'Brann'), await character(otherId, 'Isra'), await character(gmId, 'Spy', true)];
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: playerId, campaignId, role: 'PLAYER', characterIds: [brannId] },
    { userId: otherId, campaignId, role: 'PLAYER', characterIds: [israId] },
  ] });
  mapId = (await prisma.map.create({ data: { campaignId, name: 'Woods', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 10, gridSize: 50, annotations: [], tokens: toJson([]) } })).id;
  server = await createWsTestServer();
  const sockets: ClientSocket[] = [];
  for (const userId of [gmId, playerId, otherId]) {
    const socket = await server.connectAndAuth(await server.loginAs(userId), campaignId);
    heard.set(socket, []);
    socket.onAny((event, payload) => { heard.get(socket)!.push([event, payload]); });
    sockets.push(socket);
  }
  [gm, player, other] = sockets;
});

beforeEach(async () => {
  await call(gm, 'chase.end');
  await settled();
  clearState(campaignId);
  clearStealth(campaignId);
  clearRollRequests(campaignId);
  clearOffers();
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.campaignTable.deleteMany({ where: { campaignId } });
  for (const [id, name] of [[brannId, 'Brann'], [israId, 'Isra'], [spyId, 'Spy']]) await prisma.character.update({ where: { id }, data: { data: toJson(data(name)) } });
  await campaign({ currentMapId: mapId, rules: {}, automation: {}, status: 'ACTIVE' });
  await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: false, globalIllumination: true, wallSegments: toJson([]), fogEnabled: false } });
  await place(brann(), isra(), wolf());
  await settled();
  for (const list of heard.values()) list.length = 0;
});

afterEach(() => { jest.restoreAllMocks(); });

afterAll(async () => {
  for (const s of [gm, player, other]) s?.disconnect();
  await server?.close();
  clearState(campaignId);
  clearRollRequests();
  await prisma.diceRoll.deleteMany({ where: { campaignId: { in: campaigns } } });
  await cleanupCampaigns(campaigns);
  await cleanupUsers([gmId, playerId, otherId]);
  await prisma.$disconnect();
});

describe('a chase starts', () => {
  it('from tokens, with the distance off the map, the speeds and the sprints of sheet and stat block', async () => {
    await start();
    const chase = await seenByGm();
    expect(gaps(chase)).toEqual({ 'brann wolf': 40 });
    expect(byName(chase, 'brann')).toMatchObject({ side: 'flees', characterId: brannId, speed: { kind: 'walk', feet: 30 }, freeSprints: 5, sprints: 0, state: 'in' });
    expect(byName(chase, 'wolf')).toMatchObject({ side: 'follows', speed: { kind: 'walk', feet: 40 }, speeds: { walk: 40, swim: 20 }, freeSprints: 4 });
    expect(chase).toMatchObject({ round: 1, currentId: named(chase, 'brann'), over: false, undo: null });
  });

  it('from sheets alone, as a list without a map, where each distance is typed', async () => {
    await campaign({ currentMapId: null });
    const participants = [{ characterId: brannId, side: 'flees' }, { characterId: spyId, side: 'follows', speed: { feet: 45 } }];
    expect(await call(gm, 'chase.start', { participants })).toEqual({ ok: false, error: 'Type how far Brann is from Spy: they do not stand on one map' });
    await ok(gm, 'chase.start', { participants, distances: [{ flees: brannId, follows: spyId, feet: 75 }] });
    const chase = await seenByGm();
    expect(gaps(chase)).toEqual({ 'Brann Spy': 75 });
    expect(byName(chase, 'Spy').speed).toEqual({ kind: 'walk', feet: 45, byHand: true });
    // A turn of it: nothing in it asks for a map.
    await ok(gm, 'chase.move', { participantId: chase.currentId, turnId: chase.turnId });
    expect(gaps(await seenByGm())).toEqual({ 'Brann Spy': 105 });
  });

  it('at the speed chosen: the kind by the sheet, a mount, or the DM\'s number', async () => {
    await place(brann(), isra(), wolf('wolf', 10, { mountedOn: 'horse' }), wolf('horse', 10, { statBlock: { speed: '60 ft.' } }));
    await start({ participants: [BRANN, WOLF] });
    let chase = await seenByGm();
    expect(byName(chase, 'wolf')).toMatchObject({ speed: { kind: 'mount', feet: 60 } });
    await ok(gm, 'chase.edit', { participantId: named(chase, 'wolf'), patch: { speed: { kind: 'swim' } } });
    await ok(gm, 'chase.edit', { participantId: named(chase, 'brann'), patch: { speed: { feet: 50 } } });
    chase = await seenByGm();
    expect([byName(chase, 'wolf').speed, byName(chase, 'brann').speed]).toEqual([{ kind: 'swim', feet: 20 }, { kind: 'walk', feet: 50, byHand: true }]);
    await ok(gm, 'chase.edit', { participantId: named(chase, 'brann'), patch: { speed: null } });
    expect(byName(await seenByGm(), 'brann').speed).toEqual({ kind: 'walk', feet: 30 });
  });

  it('once at a time, with somebody on each side, by the DM, in a 5E campaign', async () => {
    expect(await call(gm, 'chase.start', { participants: [BRANN, ISRA] })).toMatchObject({ ok: false });
    expect(await call(gm, 'chase.start', { participants: [BRANN, WOLF, { characterId: brannId, side: 'flees' }] })).toMatchObject({ ok: false, error: 'brann takes part already' });
    expect(await call(player, 'chase.start', { participants: [BRANN, WOLF] })).toEqual({ ok: false, error: 'Only the DM can do that in a chase' });
    await start();
    expect(await call(gm, 'chase.start', { participants: [BRANN, WOLF] })).toMatchObject({ ok: false, error: 'A chase is running already: end it first' });
  });
});

describe('a turn', () => {
  it('moves each pair apart or together, and no farther than the speed and the sprint go', async () => {
    await start({ participants: [BRANN, ISRA, WOLF] });
    expect(await move({ feet: 35 }, player)).toMatchObject({ ok: false, error: 'brann has 30 feet left this turn' });
    expect(await move({ feet: 20 }, player)).toMatchObject({ ok: true, feet: 20, feetLeft: 10 });
    expect(await move({ sprint: true }, player)).toMatchObject({ ok: true, feet: 40, feetLeft: 0 });
    expect(gaps(await seenByGm())).toEqual({ 'brann wolf': 100, 'isra wolf': 35 });
    // The action is used.
    expect(await move({ sprint: true }, player)).toMatchObject({ ok: false, error: 'The action is used this turn.' });
    expect(await move({ sprint: true, bonus: true }, player)).toMatchObject({ ok: true, feet: 30 });
    await ok(player, 'chase.endTurn', { turnId: (await seenByGm()).turnId });
    await move({}, other);
    await endTurn({}, other);
    // One that follows comes nearer to everybody, and runs past nobody.
    expect(await move({ sprint: true })).toMatchObject({ ok: true, feet: 80 });
    const chase = await seenByGm();
    expect(gaps(chase)).toEqual({ 'brann wolf': 50, 'isra wolf': 0 });
    await endTurn();
    expect(await seenByGm()).toMatchObject({ round: 2, currentId: named(chase, 'brann') });
  });

  it('is its player\'s alone, and not while the session is paused', async () => {
    await start({ participants: [BRANN, ISRA, WOLF] });
    const chase = await seenByGm();
    const mine = { participantId: chase.currentId, turnId: chase.turnId };
    const no = { ok: false, error: 'That is not yours to do in a chase now' };
    expect(await call(other, 'chase.move', mine)).toEqual(no);
    expect(await call(other, 'chase.move', { ...mine, participantId: named(chase, 'isra') })).toEqual(no);
    expect(await call(other, 'chase.move', { ...mine, participantId: randomUUID() })).toEqual(no);
    expect(await call(other, 'chase.endTurn', { turnId: chase.turnId })).toEqual(no);
    await campaign({ status: 'PAUSED' });
    expect(await call(player, 'chase.move', mine)).toMatchObject({ ok: false });
    await campaign({ status: 'ACTIVE' });
    await ok(player, 'chase.endTurn', { turnId: chase.turnId });
    expect(await call(player, 'chase.endTurn', { turnId: chase.turnId })).toEqual(no);
    expect(await call(gm, 'chase.endTurn', { turnId: chase.turnId })).toEqual({ ok: true, advanced: false });
    expect((await seenByGm()).currentId).toBe(named(chase, 'isra'));
  });

  it('goes by initiative, rolled in the app or typed, before the first turn has passed', async () => {
    await start({ participants: [{ ...BRANN, initiative: undefined }, { ...WOLF, initiative: 12 }] });
    let chase = await seenByGm();
    expect(chase.currentId).toBe(named(chase, 'wolf'));
    expect(await call(other, 'chase.initiative', { participantId: named(chase, 'brann'), typed: { total: 17 } })).toMatchObject({ ok: false });
    expect(await ok(player, 'chase.initiative', { participantId: named(chase, 'brann'), typed: { total: 17 } })).toMatchObject({ total: 17 });
    expect(await call(player, 'chase.initiative', { participantId: named(chase, 'brann') })).toMatchObject({ ok: false });
    chase = await seenByGm();
    expect([chase.currentId, byName(chase, 'brann').initiative]).toEqual([named(chase, 'brann'), 17]);
    d20(3);
    expect(await ok(gm, 'chase.initiative', { participantId: named(chase, 'wolf') })).toMatchObject({ total: 5 });
  });
});

describe('sprinting', () => {
  /** Brann at the last of his free sprints, alone with the wolf. */
  async function tired(more: object = {}): Promise<ChaseForGm> {
    await start(more);
    const chase = await seenByGm();
    await ok(gm, 'chase.edit', { participantId: named(chase, 'brann'), patch: { sprints: 5 } });
    return seenByGm();
  }

  it('is free 3 + the Constitution modifier times, then asks for a check as the turn ends, and a failure is a level of exhaustion', async () => {
    await auto();
    await tired();
    await move({ sprint: true }, player);
    expect(await seenByGm()).toMatchObject({ owed: 1 });
    expect(byName(await seenBy(player), 'brann')).toMatchObject({ owed: 1, sprints: 6, freeSprints: 5 });
    d20(7);
    await endTurn({}, player);
    expect(await sheet(brannId)).toMatchObject({ exhaustionLevel: 1, chaseExhaustion: 1 });
    expect(byName(await seenByGm(), 'brann')).toMatchObject({ exhaustion: 1, state: 'in' });
    // 8 and 2 are enough.
    await endTurn();
    await move({ sprint: true }, player);
    d20(8);
    await endTurn({}, player);
    expect(await sheet(brannId)).toMatchObject({ exhaustionLevel: 1 });
  });

  it('takes the total of real dice with the end of the turn', async () => {
    await auto();
    await tired();
    await move({ sprint: true }, player);
    await endTurn({ typed: { total: 9 } }, player);
    expect(await sheet(brannId)).toMatchObject({ exhaustionLevel: 1 });
    expect((await prisma.diceRoll.findFirst({ where: { campaignId }, orderBy: { rolledAt: 'desc' } }))).toMatchObject({ result: 9, purpose: 'Constitution Check (typed)' });
  });

  it('halves the speed at level 2 and at level 5 the chase is over for it', async () => {
    await auto();
    await prisma.character.update({ where: { id: brannId }, data: { data: toJson(data('Brann', { exhaustionLevel: 1 })) } });
    await tired();
    await move({ sprint: true }, player);
    d20(1);
    await endTurn({}, player);
    expect(byName(await seenByGm(), 'brann').speed.feet).toBe(15);
    await prisma.character.update({ where: { id: brannId }, data: { data: toJson(data('Brann', { exhaustionLevel: 4, chaseExhaustion: 1 })) } });
    await endTurn();
    await move({ sprint: true });
    await endTurn();
    const chase = await seenByGm();
    expect(await sheet(brannId)).toMatchObject({ exhaustionLevel: 5, chaseExhaustion: 2 });
    expect([byName(chase, 'brann').state, chase.over]).toEqual(['out', true]);
  });

  it('asks the player under suggest, and the DM before the level is written', async () => {
    await tired();
    await move({ sprint: true }, player);
    await endTurn({}, player);
    await settled();
    const [prompt] = of<Prompt>(player, 'check.prompt');
    expect(prompt).toMatchObject({ label: 'Constitution Check', dc: 10 });
    expect(prompt).not.toHaveProperty('text');
    expect(of(other, 'check.prompt')).toEqual([]);
    await ok(player, 'check.answer', { requestId: prompt.requestId, creatureId: prompt.creatureId, typed: { total: 4 } });
    const { steps } = await seenByGm();
    expect(steps).toMatchObject([{ kind: 'outcome', cost: { exhaustion: 1 }, total: 4, text: 'Dash' }]);
    expect((await sheet(brannId)).exhaustionLevel ?? 0).toBe(0);
    await ok(gm, 'chase.settle', { stepId: steps[0].id, apply: {} });
    expect(await sheet(brannId)).toMatchObject({ exhaustionLevel: 1, chaseExhaustion: 1 });
    expect((await seenByGm()).steps).toEqual([]);
  });

  it('costs nothing by hand, and a creature that cannot tire makes no check', async () => {
    await campaign({ automation: { standardActions: 'manual' } });
    await tired();
    await move({ sprint: true }, player);
    await endTurn({}, player);
    expect(await seenByGm()).toMatchObject({ steps: [] });
    expect(byName(await seenByGm(), 'brann').sprints).toBe(6);
    await call(gm, 'chase.end');
    await auto();
    await place(brann(), wolf('wolf', 10, { statBlock: { speed: '40 ft.', abilities: { con: 12 }, conditionImmunities: 'exhaustion' } }));
    await start({ participants: [{ ...WOLF, initiative: 30 }, BRANN] });
    await ok(gm, 'chase.edit', { participantId: named(await seenByGm(), 'wolf'), patch: { sprints: 4 } });
    await move({ sprint: true });
    dice(0);
    await endTurn();
    expect(byName(await seenByGm(), 'wolf').exhaustion).toBe(0);
  });

  it('a short or long rest ends the exhaustion of the chase and no other', async () => {
    const agent = await signedIn(playerId);
    const rest = (kind: 'short' | 'long', level: number) => agent.put(`/api/characters/${brannId}`).send({ data: data('Brann', { exhaustionLevel: level }), rest: kind }).expect(200);
    const tiredBy = (exhaustionLevel: number, chaseExhaustion: number, more: object = {}) => prisma.character.update({ where: { id: brannId }, data: { data: toJson(data('Brann', { exhaustionLevel, chaseExhaustion, ...more })) } });
    await tiredBy(3, 2);
    await rest('short', 3);
    expect(await sheet(brannId)).toMatchObject({ exhaustionLevel: 1, chaseExhaustion: 0 });
    // The long rest's own level is the client's to take off.
    await tiredBy(3, 2);
    await rest('long', 2);
    expect(await sheet(brannId)).toMatchObject({ exhaustionLevel: 0, chaseExhaustion: 0 });
    // Hunger stays.
    await tiredBy(3, 2, { needsExhaustion: 1 });
    await rest('long', 2);
    expect(await sheet(brannId)).toMatchObject({ exhaustionLevel: 1 });
    // A save that is no rest leaves them, whatever it says of them.
    await tiredBy(3, 2);
    await agent.put(`/api/characters/${brannId}`).send({ data: data('Brann', { exhaustionLevel: 3 }) }).expect(200);
    expect(await sheet(brannId)).toMatchObject({ exhaustionLevel: 3, chaseExhaustion: 2 });
    await campaign({ rules: { chaseExhaustionRest: 'long' } });
    await rest('short', 3);
    expect(await sheet(brannId)).toMatchObject({ exhaustionLevel: 3, chaseExhaustion: 2 });
  });
});

describe('something in the way', () => {
  it('two tables of the app\'s are ones a DM could have made, and are added to the campaign once', async () => {
    for (const { name, die, rows } of Object.values(CHASE_TABLES)) {
      expect(TableSchema.safeParse({ name, die, rows }).error).toBeUndefined();
      expect(prepareRows(die, rows)).toMatchObject({ ok: true });
      const events = rows.filter((r) => r.gives);
      expect(events).toHaveLength(10);
      for (const { gives } of events) expect(RowGivesSchema.parse(gives).hindrance?.check?.dc).toBeGreaterThan(0);
      // Most of the die has something on it, its upper half all of it.
      expect(rows.filter((r) => r.to > 10).every((r) => r.gives)).toBe(true);
    }
    await start({ table: 'town' });
    const { tableId } = await seenByGm();
    expect(await prisma.campaignTable.findMany({ where: { campaignId } })).toMatchObject([{ id: tableId, name: 'Chase: town' }]);
    await call(gm, 'chase.end');
    await prisma.campaignTable.update({ where: { id: tableId! }, data: { die: 'd12', rows: toJson([{ from: 1, to: 12, text: 'Mine.' }]) } });
    await start({ table: 'town' });
    expect(await prisma.campaignTable.findMany({ where: { campaignId } })).toMatchObject([{ id: tableId, die: 'd12' }]);
    await ok(gm, 'chase.edit', { table: 'wild' });
    expect(await prisma.campaignTable.count({ where: { campaignId } })).toBe(2);
  });

  it('hits the next in order on auto: a failure costs feet, damage and the footing', async () => {
    await auto();
    const table = await always({ hindrance: { check: { kind: 'save', ability: 'dex', dc: 15 }, feet: 10 }, damage: [{ dice: 3, type: 'slashing' }], effects: [{ name: 'Fallen', conditions: ['prone'] }] });
    await start({ participants: [{ ...WOLF, initiative: 30 }, BRANN], table });
    d20(5);
    await endTurn();
    const chase = await seenByGm();
    expect(byName(chase, 'brann')).toMatchObject({ complication: 'A wall of thorns.', turn: { lost: 10 } });
    expect((await sheet(brannId)).hp.current).toBe(17);
    expect((await sheet(brannId)).conditions).toContain('prone');
    expect(byName(await seenBy(player), 'brann')).toMatchObject({ complication: 'A wall of thorns.', feetLeft: 20 });
    // The next one's: the wolf passes.
    d20(20);
    await endTurn({}, player);
    expect(byName(await seenByGm(), 'wolf')).toMatchObject({ complication: 'A wall of thorns.', turn: { lost: 0 } });
    expect(byName(await seenByGm(), 'brann')).toMatchObject({ turn: { lost: 0 } });
    expect(byName(await seenByGm(), 'brann').complication).toBeUndefined();
  });

  it('on auto asks a player who rolls real dice, and nothing of it happens before the number is in', async () => {
    await auto();
    const table = await always({ hindrance: { check: { kind: 'save', ability: 'dex', dc: 15 }, feet: 10 }, damage: [{ dice: 3, type: 'slashing' }] });
    await start({ participants: [{ ...WOLF, initiative: 30 }, BRANN], table });
    await ok(player, 'dice.hand', { characterIds: [brannId] });
    d20(5);
    await endTurn();
    await settled();
    const prompt = of<{ requestId: string; creatureId: string }>(player, 'check.prompt').at(-1)!;
    expect(prompt).toMatchObject({ creatureId: brannId });
    expect((await sheet(brannId)).hp.current).toBe(20);
    await ok(player, 'check.answer', { requestId: prompt.requestId, creatureId: brannId, typed: { total: 4 } });
    await settled();
    expect((await sheet(brannId)).hp.current).toBeLessThan(20);
    await ok(player, 'dice.hand', { characterIds: [] });
  });

  it('under suggest the DM rolls or types it, sees it first, and has the say on each part', async () => {
    const table = await always({ hindrance: { check: { kind: 'skill', skill: 'acrobatics', dc: 12 }, feet: 15 }, damage: [{ dice: 4 }] });
    await start({ participants: [{ ...WOLF, initiative: 30 }, BRANN], table });
    await endTurn();
    expect((await seenByGm()).steps).toMatchObject([{ kind: 'complication', for: named(await seenByGm(), 'brann') }]);
    expect(await call(gm, 'chase.complication', { total: 40 })).toMatchObject({ ok: false });
    const { stepId } = await ok(gm, 'chase.complication', { total: 11 });
    expect((await seenByGm()).steps).toMatchObject([{ id: stepId, kind: 'hazard', coming: true, roll: 11, text: 'A wall of thorns.', dc: 12 }]);
    await settled();
    expect(JSON.stringify([...heard.get(player)!, ...heard.get(other)!])).not.toContain('thorns');
    await ok(gm, 'chase.settle', { stepId, ask: true });
    await settled();
    const [prompt] = of<Prompt>(player, 'check.prompt');
    // What is in the way goes with the check, to the creature's own player.
    expect(prompt).toMatchObject({ label: 'Dexterity (Acrobatics) Check', text: 'A wall of thorns.' });
    expect(prompt.dc).toBeUndefined();
    expect(of<{ text?: string }>(gm, 'check.state').at(-1)).toMatchObject({ status: 'open', text: 'A wall of thorns.' });
    expect(of(other, 'check.prompt')).toEqual([]);
    await ok(player, 'check.answer', { requestId: prompt.requestId, creatureId: prompt.creatureId, typed: { total: 11 } });
    const [outcome] = (await seenByGm()).steps;
    expect(outcome).toMatchObject({ kind: 'outcome', cost: { feet: 15, damage: [{ amount: 4, type: null }] } });
    // The DM's own dice for the damage.
    await ok(gm, 'chase.settle', { stepId: outcome.id, apply: { damage: [{ amount: 1, type: 'piercing' }] } });
    expect((await sheet(brannId)).hp.current).toBe(19);
    expect(byName(await seenByGm(), 'brann').turn.lost).toBe(15);
  });

  it('can be dropped or decided by the DM\'s word, and comes each round or never by the rules', async () => {
    const table = await always({ hindrance: { feet: 10 } });
    await campaign({ rules: { chaseComplications: 'round' } });
    await start({ table });
    await endTurn();
    expect((await seenByGm()).steps).toEqual([]);
    await endTurn();
    expect((await seenByGm()).steps).toMatchObject([{ kind: 'complication' }]);
    const { stepId } = await ok(gm, 'chase.complication');
    await ok(gm, 'chase.settle', { stepId, skip: true });
    expect((await seenByGm()).steps).toEqual([]);
    await campaign({ rules: { chaseComplications: 'off' } });
    await endTurn();
    await endTurn();
    expect((await seenByGm()).steps).toEqual([]);
  });

  it('a row that says nothing is in the way puts nothing there', async () => {
    await auto();
    await start({ table: 'wild' });
    d20(3);
    await endTurn();
    expect(byName(await seenByGm(), 'wolf').complication).toBeUndefined();
    expect((await seenByGm()).steps).toEqual([]);
  });
});

describe('getting away', () => {
  const unseen = async (more: object = {}) => { const chase = await seenByGm(); await ok(gm, 'chase.edit', { participantId: named(chase, 'brann'), patch: { sight: 'unseen', ...more } }); };
  const round = async () => { await endTurn(); await endTurn(); };
  const stateOf = async (name = 'brann') => byName(await seenByGm(), name).state;

  it('at the round\'s end one that is out of sight needs more than the hunters\' passive Perception', async () => {
    await auto();
    await start();
    d20(20);
    await round();
    expect(await stateOf()).toBe('in');
    await unseen();
    d20(13);
    await round();
    expect(await stateOf()).toBe('in');
    d20(14);
    await round();
    const chase = await seenByGm();
    expect([await stateOf(), chase.over]).toEqual(['escaped', true]);
    // The roll stays with the DM.
    await settled();
    expect(of<{ purpose?: string }>(player, 'dice.rolled').filter((r) => /Stealth/.test(r.purpose ?? ''))).toEqual([]);
  });

  it('is judged by the check of a hunter that searched, and by what the DM says helps', async () => {
    await auto();
    await start();
    await unseen({ edge: { mode: 'disadvantage', why: 'A ranger on the trail' } });
    await endTurn();
    const chase = await seenByGm();
    expect(await call(gm, 'chase.search', { participantId: chase.currentId, turnId: chase.turnId, typed: { total: 5 } })).toMatchObject({ ok: true, total: 5 });
    expect(await move({ sprint: true }, player)).toMatchObject({ ok: false });
    d20(6);
    await endTurn();
    expect(await stateOf()).toBe('escaped');
    expect(await prisma.diceRoll.findFirst({ where: { campaignId, purpose: { contains: 'Stealth' } }, orderBy: { rolledAt: 'desc' } })).toMatchObject({ purpose: 'Dexterity (Stealth) Check (Disadvantage)' });
  });

  it('under suggest the player is asked, told no DC, and the DM confirms', async () => {
    await start();
    await unseen({ edge: { mode: 'advantage' } });
    await round();
    await settled();
    const [prompt] = of<Prompt>(player, 'check.prompt');
    expect(prompt).toMatchObject({ label: 'Dexterity (Stealth) Check', d20: { mode: 'advantage' } });
    expect(prompt.dc).toBeUndefined();
    expect((await seenByGm()).steps).toMatchObject([{ kind: 'escape', dc: 14, against: [{ name: 'wolf', score: 13, by: 'passive' }] }]);
    await ok(player, 'check.answer', { requestId: prompt.requestId, creatureId: prompt.creatureId, typed: { total: 19 } });
    const [outcome] = (await seenByGm()).steps;
    expect(outcome).toMatchObject({ kind: 'outcome', cost: { end: 'escaped' } });
    await ok(gm, 'chase.settle', { stepId: outcome.id, apply: {} });
    expect(await stateOf()).toBe('escaped');
  });

  it('goes by the map where it says who is in sight', async () => {
    await auto();
    await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: true, wallSegments: toJson([{ id: randomUUID(), x1: 300, y1: 0, x2: 300, y2: 500, type: 'wall' }]) } });
    await start();
    d20(19);
    await round();
    expect(await stateOf()).toBe('escaped');
  });

  it('every other end is the DM\'s to set, and to take back', async () => {
    await start({ participants: [BRANN, ISRA, WOLF] });
    const chase = await seenByGm();
    for (const state of ['caught', 'gaveUp', 'split', 'escaped', 'out', 'in']) {
      await ok(gm, 'chase.edit', { participantId: named(chase, 'isra'), patch: { state } });
      expect(byName(await seenBy(other), 'isra').state).toBe(state);
    }
    await ok(gm, 'chase.edit', { participantId: named(chase, 'isra'), patch: { state: 'caught' } });
    // One that is out of it has no turn.
    await endTurn();
    expect((await seenByGm()).currentId).toBe(named(chase, 'wolf'));
    await ok(gm, 'chase.remove', { participantId: named(chase, 'isra') });
    expect((await seenByGm()).participants.map((p) => p.name)).toEqual(['brann', 'wolf']);
    await ok(gm, 'chase.add', { participants: [ISRA] });
    expect(gaps(await seenByGm())).toMatchObject({ 'isra wolf': 35 });
  });
});

describe('every step can be taken back', () => {
  it('with the exhaustion, the damage and the effects it brought', async () => {
    await auto();
    const table = await always({ hindrance: { feet: 10 }, damage: [{ dice: 3, type: 'fire' }], effects: [{ name: 'Fallen', conditions: ['prone'] }] });
    await start({ participants: [BRANN, WOLF], table });
    await ok(gm, 'chase.edit', { participantId: named(await seenByGm(), 'brann'), patch: { sprints: 5 } });
    await move({ sprint: true }, player);
    dice(0);
    await endTurn();
    await endTurn();
    expect(await sheet(brannId)).toMatchObject({ exhaustionLevel: 1, hp: { current: 17 } });
    const wolfHp = async () => ((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens as unknown as Array<{ id: string; hp?: { current: number } }>).find((t) => t.id === 'wolf')!.hp!.current;
    expect(await wolfHp()).toBe(8);

    expect((await seenByGm()).undo).toEqual({ what: 'turn', stepsLeft: 4 });
    expect(await call(gm, 'chase.undo', { stepsLeft: 3 })).toMatchObject({ ok: false });
    expect(await call(gm, 'chase.undo', { stepsLeft: 4 })).toEqual({ ok: true, undone: 'turn' });
    expect(await sheet(brannId)).toMatchObject({ exhaustionLevel: 1, hp: { current: 20 }, conditions: [] });
    expect(await call(gm, 'chase.undo')).toEqual({ ok: true, undone: 'turn' });
    expect(await sheet(brannId)).toMatchObject({ exhaustionLevel: 0, chaseExhaustion: 0 });
    expect(await wolfHp()).toBe(11);
    expect(await call(gm, 'chase.undo')).toEqual({ ok: true, undone: 'move' });
    expect(gaps(await seenByGm())).toEqual({ 'brann wolf': 40 });
    await ok(gm, 'chase.undo');
    expect(await seenByGm()).toMatchObject({ undo: null, round: 1 });
    expect(await call(gm, 'chase.undo')).toEqual({ ok: false, error: 'There is nothing to take back' });
  });

  it('a check asked since is withdrawn, and one answered since is asked anew', async () => {
    await start();
    await ok(gm, 'chase.edit', { participantId: named(await seenByGm(), 'brann'), patch: { sprints: 5 } });
    await move({ sprint: true }, player);
    await endTurn({}, player);
    await settled();
    const [first] = of<Prompt>(player, 'check.prompt');
    await ok(player, 'check.answer', { requestId: first.requestId, creatureId: first.creatureId, typed: { total: 15 } });
    expect((await seenByGm()).steps).toEqual([]);
    await ok(gm, 'chase.undo');
    await settled();
    const prompts = of<Prompt>(player, 'check.prompt');
    expect(prompts).toHaveLength(2);
    await ok(gm, 'chase.undo');
    expect(of<{ requestId: string; withdrawn?: boolean }>(player, 'check.over').at(-1)).toEqual({ requestId: prompts[1].requestId, withdrawn: true });
  });

  it('by a player their own move, while nothing has come after it', async () => {
    await start();
    await move({ feet: 30 }, player);
    expect((await seenBy(player)).undo).toBe(true);
    expect((await seenBy(other)).undo).toBeUndefined();
    expect(await call(other, 'chase.undo')).toMatchObject({ ok: false });
    await ok(player, 'chase.undo');
    expect(gaps(await seenByGm())).toEqual({ 'brann wolf': 40 });
    await move({ feet: 30 }, player);
    await ok(gm, 'chase.edit', { note: 'They head for the bridge' });
    expect(await call(player, 'chase.undo')).toEqual({ ok: false, error: 'That is not yours to do in a chase now' });
  });
});

describe('beside a fight', () => {
  async function fight(): Promise<void> {
    await addCombatants(server.io, dm(), { tokenIds: ['brann', 'isra', 'wolf'], mapId });
    for (const [tokenId, value] of [['wolf', 18], ['brann', 12], ['isra', 7]] as const) await setInitiative(server.io, dm(), { tokenId, mapId, value });
    await startCombat(server.io, dm());
  }

  it('it takes the order, and each turn passed there is one here', async () => {
    await fight();
    await start({ participants: [{ tokenId: 'brann', side: 'flees' }, { tokenId: 'wolf', side: 'follows' }] });
    let chase = await seenByGm();
    expect(chase).toMatchObject({ linked: true, turnId: getState(campaignId).turnId, currentId: named(chase, 'wolf') });
    expect(chase.participants.map((p) => [p.name, p.initiative])).toEqual([['wolf', 18], ['brann', 12]]);
    await move({ sprint: true });
    expect(getState(campaignId).combatants[0].economy).toMatchObject({ action: true, dashed: true });
    // Passed in the chase, and in the tracker.
    await endTurn();
    expect(getState(campaignId).currentTokenId).toBe('brann');
    await ok(player, 'chase.move', { participantId: named(chase, 'brann'), turnId: getState(campaignId).turnId });
    expect(gaps(await seenByGm())).toEqual({ 'brann wolf': 30 });
    await nextTurn(server.io, dm());
    // Somebody acts who has no part in it.
    chase = await seenByGm();
    expect([chase.currentId, chase.round]).toEqual([null, 1]);
    await nextTurn(server.io, dm());
    chase = await seenByGm();
    expect([chase.currentId, chase.round, getState(campaignId).round]).toEqual([named(chase, 'wolf'), 2, 2]);
  });

  it('a turn gone back to there takes back what came after it here, and the other way round', async () => {
    await fight();
    await start({ participants: [{ tokenId: 'brann', side: 'flees' }, { tokenId: 'wolf', side: 'follows' }] });
    await move({ feet: 40 });
    await endTurn();
    await ok(player, 'chase.move', { participantId: named(await seenByGm(), 'brann'), turnId: getState(campaignId).turnId });
    await previousTurn(server.io, dm());
    const chase = await seenByGm();
    expect([gaps(chase), chase.currentId, chase.turnId]).toEqual([{ 'brann wolf': 0 }, named(chase, 'wolf'), getState(campaignId).turnId]);
    await endTurn();
    expect(await call(gm, 'chase.undo')).toMatchObject({ ok: true, undone: 'turn' });
    expect(getState(campaignId).currentTokenId).toBe('wolf');
    await ok(gm, 'chase.undo');
    expect(gaps(await seenByGm())).toEqual({ 'brann wolf': 40 });
    expect(await call(gm, 'chase.initiative', { participantId: chase.currentId })).toMatchObject({ ok: false });
  });

  it('the fight over, the chase goes on in the same order; nobody from outside its order takes part while it runs', async () => {
    await addCombatants(server.io, dm(), { tokenIds: ['brann'], mapId });
    await startCombat(server.io, dm());
    expect(await call(gm, 'chase.start', { participants: [BRANN, WOLF] })).toMatchObject({ ok: false, error: 'A fight is running and wolf is not in its order: add it first, or end the fight' });
    await endCombat(server.io, dm());
    await fight();
    await start({ participants: [BRANN, WOLF] });
    await endCombat(server.io, dm());
    const chase = await seenByGm();
    expect(chase.linked).toBeUndefined();
    await endTurn();
    expect((await seenByGm()).currentId).toBe(named(chase, 'brann'));
  });

  it('ends in a fight with the order it had', async () => {
    await start({ participants: [{ ...BRANN, initiative: 9 }, { ...WOLF, initiative: 14 }] });
    expect(await ok(gm, 'chase.end', { fight: true })).toMatchObject({ started: true });
    expect(getState(campaignId)).toMatchObject({ active: true, currentTokenId: 'wolf', combatants: [{ tokenId: 'wolf', initiative: 14 }, { tokenId: 'brann', initiative: 9 }] });
    expect([await sent(gm), await sent(player), await kept()]).toEqual([null, null, null]);
  });

  it('nobody in it makes an opportunity attack on another in it, but by the campaign\'s rules', async () => {
    await place(brann(9), isra(11), wolf());
    await campaign({ automation: { opportunityAttacks: 'auto', movement: 'manual' } });
    await fight();
    const flee = async () => {
      for (const list of heard.values()) list.length = 0;
      player.emit('token.move.end', { tokenId: 'brann', mapId, x: 4, y: 5 });
      await new Promise((r) => setTimeout(r, 400));
      await settled();
      const offered = of<{ reactorTokenId: string }>(gm, 'reaction.offer').map((o) => o.reactorTokenId);
      clearOffers();
      await place(brann(9), isra(11), wolf());
      return offered;
    };
    await nextTurn(server.io, dm());
    expect(await flee()).toEqual(['wolf']);
    await start({ participants: [BRANN, WOLF] });
    expect(await flee()).toEqual([]);
    await campaign({ rules: { chaseOpportunityAttacks: true } });
    expect(await flee()).toEqual(['wolf']);
  });
});

describe('who is sent what', () => {
  it('players who they know of and the distances they see; the DM\'s notes, hidden creatures and what is coming stay with the DM', async () => {
    await place(brann(), isra(), wolf(), wolf('lurker', 14, { visible: false }));
    const table = await always({ hindrance: { feet: 10 } });
    await start({ participants: [BRANN, ISRA, WOLF, { tokenId: 'lurker', side: 'follows', initiative: 5 }, { characterId: spyId, side: 'follows', initiative: 1 }], distance: 200, table, note: 'The lurker waits at the ford' });
    await seenBy(player);
    const before = of(player, 'chase.state').length;
    await ok(gm, 'chase.edit', { participantId: named(await seenByGm(), 'lurker'), patch: { note: 'Poisoned fangs', edge: { mode: 'advantage' } } });
    const mine = await seenBy(player);
    expect(mine.participants.map((p) => p.name)).toEqual(['brann', 'isra', 'wolf']);
    expect(gaps(mine)).toEqual({ 'brann wolf': 40, 'isra wolf': 35 });
    // Of their own creature the numbers, of another's none.
    expect(byName(mine, 'brann')).toMatchObject({ mine: true, feetLeft: 30 });
    expect(Object.keys(byName(mine, 'wolf')).sort()).toEqual(['id', 'name', 'side', 'state', 'tokenId']);
    // A change they do not know of sends them nothing.
    expect(of(player, 'chase.state').slice(before)).toEqual([]);
    expect(JSON.stringify([...heard.get(player)!, ...heard.get(other)!])).not.toMatch(/lurker|Spy|ford|fangs/);
    // The turn of one they do not know is nobody's.
    for (let n = 0; n < 3; n++) await endTurn();
    expect((await seenBy(player)).currentId).toBeNull();
  });

  it('a creature is known from when its token is sent, until the DM hides it, and by the DM\'s word', async () => {
    await place(brann(), isra(), wolf('wolf', 10, { visible: false }));
    await start();
    expect((await seenBy(player)).participants.map((p) => p.name)).toEqual(['brann']);
    const seen = async () => { await new Promise((r) => setTimeout(r, 350)); return (await seenBy(player)).participants.map((p) => p.name); };
    await place(brann(), isra(), wolf());
    expect(await seen()).toEqual(['brann', 'wolf']);
    // Out of sight it is known still, and nobody sees how far it is.
    await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: true, wallSegments: toJson([{ id: randomUUID(), x1: 300, y1: 0, x2: 300, y2: 500, type: 'wall' }]) } });
    await place(brann(), isra(), wolf());
    expect(await seen()).toEqual(['brann', 'wolf']);
    expect((await seenBy(player)).distances).toEqual([]);
    await place(brann(), isra(), wolf('wolf', 10, { visible: false }));
    expect(await seen()).toEqual(['brann']);
    await ok(gm, 'chase.edit', { participantId: named(await seenByGm(), 'wolf'), patch: { shown: true } });
    expect((await seenBy(player)).participants.map((p) => p.name)).toEqual(['brann', 'wolf']);
    expect((await seenBy(player)).distances).toEqual([]);
    await ok(gm, 'chase.edit', { participantId: named(await seenByGm(), 'wolf'), patch: { shown: false } });
    expect((await seenBy(player)).participants.map((p) => p.name)).toEqual(['brann']);
  });

  it('a name the DM keeps is not told, and who knows of nobody in it knows of no chase', async () => {
    await place(brann(), isra(), wolf('wolf', 10, { nameHidden: true }), wolf('rat', 12, { visible: false }));
    await start();
    expect((await seenBy(player)).participants.map((p) => p.name)).toEqual(['brann', 'Unknown creature']);
    await call(gm, 'chase.end');
    await place(brann(), isra(), wolf('wolf', 10, { visible: false }), wolf('rat', 12, { visible: false }));
    await settled();
    for (const list of heard.values()) list.length = 0;
    await start({ participants: [{ tokenId: 'rat', side: 'flees' }, WOLF] });
    await endTurn();
    await settled();
    expect(of(player, 'chase.state')).toEqual([]);
  });
});

describe('what the coordinator\'s read found', () => {
  const PAIR = [{ tokenId: 'brann', side: 'flees' }, { tokenId: 'wolf', side: 'follows' }];
  async function fight(): Promise<void> {
    await addCombatants(server.io, dm(), { tokenIds: ['brann', 'isra', 'wolf'], mapId });
    for (const [tokenId, value] of [['wolf', 18], ['brann', 12], ['isra', 7]] as const) await setInitiative(server.io, dm(), { tokenId, mapId, value });
    await startCombat(server.io, dm());
  }

  it('the fight over, steps from beside it are taken back, and the turn and the order work after that', async () => {
    await fight();
    await start({ participants: PAIR });
    await move({ feet: 10 });
    await endTurn();
    await endCombat(server.io, dm());
    for (const undone of ['fightOver', 'turn', 'move']) expect(await call(gm, 'chase.undo')).toMatchObject({ ok: true, undone });
    const chase = await seenByGm();
    expect([chase.linked, gaps(chase)]).toEqual([undefined, { 'brann wolf': 40 }]);
    expect(await endTurn()).toEqual({ ok: true, advanced: true });
    expect((await seenByGm()).currentId).toBe(named(chase, 'brann'));
    await ok(gm, 'chase.edit', { participantId: named(chase, 'brann'), patch: { initiative: 3 } });
    expect(await ok(gm, 'chase.initiative', { participantId: named(chase, 'brann'), typed: { total: 21 } })).toMatchObject({ total: 21 });
  });

  it('a failed sprint taken back gives back the hit points the lower maximum took', async () => {
    await auto();
    await prisma.character.update({ where: { id: brannId }, data: { data: toJson(data('Brann', { exhaustionLevel: 3 })) } });
    await start();
    await ok(gm, 'chase.edit', { participantId: named(await seenByGm(), 'brann'), patch: { sprints: 5 } });
    await move({ sprint: true }, player);
    d20(1);
    await endTurn();
    expect(await sheet(brannId)).toMatchObject({ exhaustionLevel: 4, hp: { current: 10 } });
    expect(await call(gm, 'chase.undo')).toEqual({ ok: true, undone: 'turn' });
    expect(await sheet(brannId)).toMatchObject({ exhaustionLevel: 3, hp: { current: 20 } });
  });

  it('one whose token is gone is known by the DM\'s word alone, and a masked name stays masked', async () => {
    await place(brann(), isra(), wolf('wolf', 10, { nameHidden: true }), wolf('rat', 11));
    await start({ participants: [BRANN, WOLF, { tokenId: 'rat', side: 'follows', initiative: 2 }] });
    expect((await seenBy(player)).participants.map((p) => p.name)).toEqual(['brann', 'Unknown creature', 'rat']);
    await place(brann(), isra());
    await new Promise((r) => setTimeout(r, 350));
    expect((await seenBy(player)).participants.map((p) => p.name)).toEqual(['brann']);
    await ok(gm, 'chase.edit', { participantId: named(await seenByGm(), 'wolf'), patch: { shown: true } });
    expect((await seenBy(player)).participants.map((p) => p.name)).toEqual(['brann', 'Unknown creature']);
    // By its sheet, which a token with a hidden name is bound to.
    await call(gm, 'chase.end');
    await place(brann(), isra(), wolf('mask', 10, { nameHidden: true, characterId: spyId }));
    await start({ participants: [BRANN, { characterId: spyId, side: 'follows', shown: true }], distance: 50 });
    expect((await seenBy(player)).participants.map((p) => p.name)).toEqual(['brann', 'Unknown creature']);
  });

  it('a fight gone back to before the chase only moves the marker, and nothing comes a second time on the way forward', async () => {
    await auto();
    await fight();
    await nextTurn(server.io, dm());
    const table = await always({ hindrance: { feet: 10 } });
    await start({ participants: PAIR, table });
    const before = await seenByGm();
    await ok(gm, 'chase.edit', { participantId: named(before, 'brann'), patch: { sprints: 7 } });
    await move({ sprint: true, feet: 20 });
    dice(0);
    await previousTurn(server.io, dm());
    let chase = await seenByGm();
    expect(chase).toMatchObject({ currentId: named(chase, 'wolf'), turnId: getState(campaignId).turnId, steps: [] });
    expect(byName(chase, 'brann').turn).toMatchObject({ sprints: 1, moved: 20 });
    expect((await sheet(brannId)).exhaustionLevel ?? 0).toBe(0);
    await nextTurn(server.io, dm());
    chase = await seenByGm();
    expect(chase).toMatchObject({ currentId: named(chase, 'brann'), turnId: getState(campaignId).turnId });
    expect(byName(chase, 'brann')).toMatchObject({ turn: { sprints: 1, moved: 20, lost: 0 } });
    // Now its turn ends, for the first time.
    await nextTurn(server.io, dm());
    expect(await sheet(brannId)).toMatchObject({ exhaustionLevel: 1 });
  });

  it('two presses of Undo at once on a turn of the fight take one turn back', async () => {
    await fight();
    await start({ participants: PAIR });
    await endTurn();
    await nextTurn(server.io, dm());
    await settled();
    const answers = await Promise.all([call(gm, 'chase.undo'), call(gm, 'chase.undo')]);
    expect(answers.filter((a) => a.ok)).toHaveLength(1);
    expect(answers.find((a) => !a.ok)).toEqual({ ok: false, error: 'Something else has happened since: look again' });
    expect(getState(campaignId).currentTokenId).toBe('brann');
  });

  it('a campaign without a chase asks the database for none as maps are written and turns pass', async () => {
    await fight();
    await start({ participants: PAIR });
    await call(gm, 'chase.end');
    await new Promise((r) => setTimeout(r, 300));
    await settled();
    const [campaigns, maps] = [jest.spyOn(prisma.campaign, 'findUnique'), jest.spyOn(prisma.map, 'findUnique')];
    await place(brann(), isra(), wolf());
    await nextTurn(server.io, dm());
    await new Promise((r) => setTimeout(r, 300));
    await settled();
    const asked = (spy: { mock: { calls: unknown[][] } }, select: object) => spy.mock.calls.filter(([q]) => JSON.stringify((q as { select?: object }).select) === JSON.stringify(select));
    expect([asked(campaigns, { chase: true }), asked(maps, { campaignId: true })]).toEqual([[], []]);
  });

  it('a turn has one sprint as a bonus action, and a second press of the DM\'s does nothing', async () => {
    await start();
    await move({ sprint: true, bonus: true }, player);
    expect(await move({ sprint: true, bonus: true }, player)).toMatchObject({ ok: false, error: 'The bonus action is used this turn.' });
    const { stepsLeft, turnId, currentId } = await seenByGm() as ChaseForGm & { stepsLeft: number };
    expect(stepsLeft).toBe(1);
    const no = { ok: false, error: 'Something else has happened since: look again' };
    expect(await call(gm, 'chase.move', { participantId: currentId, turnId, feet: 10, stepsLeft })).toMatchObject({ ok: true });
    expect(await call(gm, 'chase.move', { participantId: currentId, turnId, feet: 10, stepsLeft })).toEqual(no);
    for (const [event, payload] of [
      ['chase.edit', { note: 'x' }], ['chase.add', { participants: [ISRA] }], ['chase.remove', { participantId: currentId }], ['chase.escape', { participantId: currentId }], ['chase.complication', {}],
      ['chase.settle', { stepId: 'x', skip: true }], ['chase.search', { participantId: currentId, turnId }], ['chase.initiative', { participantId: currentId }], ['chase.undo', {}], ['chase.end', {}],
    ] as const) expect([event, await call(gm, event, { ...payload, stepsLeft })]).toEqual([event, no]);
    // Still told apart once the oldest steps are forgotten.
    for (let n = 0; n < 32; n++) await ok(gm, 'chase.edit', { note: `${n}` });
    const many = (await seenByGm() as ChaseForGm & { stepsLeft: number }).stepsLeft;
    await ok(gm, 'chase.edit', { note: 'once', stepsLeft: many });
    expect(await call(gm, 'chase.edit', { note: 'twice', stepsLeft: many })).toEqual(no);
  });

  it('everyone but a DM has one answer, whether a chase runs or not', async () => {
    const asks = (id: string, turnId: string): Array<[string, object]> => [
      ['chase.move', { participantId: id, turnId }], ['chase.search', { participantId: id, turnId }], ['chase.endTurn', { turnId }], ['chase.initiative', { participantId: id }], ['chase.undo', {}],
    ];
    const said = new Set<string>();
    for (const [event, payload] of asks('x', 'y')) said.add(JSON.stringify(await call(other, event, payload)));
    await start();
    const chase = await seenByGm();
    for (const [id, turnId] of [['x', 'y'], [chase.currentId!, chase.turnId], [named(chase, 'wolf'), 'y']]) for (const [event, payload] of asks(id, turnId)) said.add(JSON.stringify(await call(other, event, payload)));
    await call(gm, 'chase.end');
    await fight();
    await start({ participants: PAIR });
    for (const [event, payload] of asks('x', 'y')) said.add(JSON.stringify(await call(other, event, payload)));
    for (const [event, payload] of asks('x', getState(campaignId).turnId!)) said.add(JSON.stringify(await call(other, event, payload)));
    expect([...said]).toHaveLength(1);
  });

  it('a chase without the fight leaves its opportunity attacks alone', async () => {
    await place(brann(9), isra(11), wolf());
    await campaign({ automation: { opportunityAttacks: 'auto', movement: 'manual' } });
    await start();
    await fight();
    expect((await seenByGm()).linked).toBeUndefined();
    await nextTurn(server.io, dm());
    player.emit('token.move.end', { tokenId: 'brann', mapId, x: 4, y: 5 });
    await new Promise((r) => setTimeout(r, 400));
    await settled();
    expect(of<{ reactorTokenId: string }>(gm, 'reaction.offer').map((o) => o.reactorTokenId)).toEqual(['wolf']);
  });

  it('how far one is that a player does not see stays with the DM, and so does what is in its way', async () => {
    await start({ participants: [BRANN, WOLF, { ...ISRA, side: 'flees' }], table: await always({ hindrance: { feet: 10 } }) });
    const wall = toJson([{ id: randomUUID(), x1: 300, y1: 0, x2: 300, y2: 500, type: 'wall' }]);
    const wolfId = named(await seenByGm(), 'wolf');
    await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: true, wallSegments: wall } });
    await ok(gm, 'chase.edit', { participantId: wolfId, patch: { shown: true } });
    const { stepId } = await ok(gm, 'chase.complication', { participantId: wolfId });
    await ok(gm, 'chase.settle', { stepId, ask: true });
    let mine = await seenBy(player);
    expect([mine.distances, byName(mine, 'wolf').complication]).toEqual([[], undefined]);
    expect(byName(await seenByGm(), 'wolf').complication).toBe('A wall of thorns.');
    await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: false, wallSegments: toJson([]) } });
    await ok(gm, 'chase.edit', { note: 'in sight again' });
    mine = await seenBy(player);
    expect([gaps(mine)['brann wolf'], byName(mine, 'wolf').complication]).toEqual([40, 'A wall of thorns.']);
    // Another scene is shown: the wolf stands on none they see.
    await campaign({ currentMapId: null });
    await ok(gm, 'chase.edit', { note: 'another scene' });
    expect((await seenBy(player)).distances.map((d) => d.follows)).toEqual([]);
  });

  it.each([
    ['taken out', () => removeCombatant(server.io, dm(), { tokenId: 'wolf' })],
    ['moved before it', () => reorderCombatants(server.io, dm(), { orderedTokenIds: ['isra', 'wolf', 'brann', 'rat'] })],
  ])('the one whose turn the chase had come to is %s while the fight is gone back: the turns go on', async (_how, change) => {
    await place(brann(), isra(), wolf(), wolf('rat', 12));
    await addCombatants(server.io, dm(), { tokenIds: ['brann', 'isra', 'wolf', 'rat'], mapId });
    for (const [tokenId, value] of [['isra', 18], ['brann', 12], ['wolf', 9], ['rat', 7]] as const) await setInitiative(server.io, dm(), { tokenId, mapId, value });
    await startCombat(server.io, dm());
    await nextTurn(server.io, dm());
    await nextTurn(server.io, dm());
    await start({ participants: [...PAIR, { tokenId: 'rat', side: 'follows' }], table: await always({ hindrance: { feet: 10 } }) });
    await previousTurn(server.io, dm());
    await change();
    // Gone back once more, nothing passes either.
    await previousTurn(server.io, dm());
    expect(await seenByGm()).toMatchObject({ turnId: getState(campaignId).turnId, steps: [], undo: null });
    await nextTurn(server.io, dm());
    await nextTurn(server.io, dm());
    if (getState(campaignId).currentTokenId !== 'rat') await nextTurn(server.io, dm());
    let chase = await seenByGm();
    expect(chase).toMatchObject({ currentId: named(chase, 'rat'), turnId: getState(campaignId).turnId, undo: { what: 'turn' } });
    expect(chase.steps).toMatchObject([{ kind: 'complication', for: named(chase, 'rat') }]);
    expect(await move({ feet: 40 })).toMatchObject({ ok: true });
    do await nextTurn(server.io, dm()); while (getState(campaignId).currentTokenId !== 'brann');
    chase = await seenByGm();
    expect([chase.round, chase.turnId]).toEqual([2, getState(campaignId).turnId]);
    expect(byName(chase, 'brann').turn.moved).toBe(0);
  });

  it('a round gone back over is still the one the chase had come to', async () => {
    await fight();
    for (let n = 0; n < 3; n++) await nextTurn(server.io, dm());
    await start({ participants: PAIR, table: await always({ hindrance: { feet: 10 } }) });
    await move({ feet: 20 });
    await previousTurn(server.io, dm());
    await nextTurn(server.io, dm());
    const chase = await seenByGm();
    expect(chase).toMatchObject({ round: 2, currentId: named(chase, 'wolf'), steps: [], undo: { what: 'move' } });
    expect(byName(chase, 'wolf').turn.moved).toBe(20);
  });

  it('a fight gone back asks again for a check whose answer that took back', async () => {
    await fight();
    await start({ participants: PAIR });
    await endTurn();
    await ok(gm, 'chase.edit', { participantId: named(await seenByGm(), 'brann'), patch: { sprints: 5 } });
    await move({ sprint: true }, player);
    await endTurn({}, player);
    await nextTurn(server.io, dm());
    await settled();
    const [first] = of<Prompt>(player, 'check.prompt');
    await ok(player, 'check.answer', { requestId: first.requestId, creatureId: first.creatureId, typed: { total: 15 } });
    expect((await seenByGm()).steps).toEqual([]);
    await previousTurn(server.io, dm());
    await settled();
    const prompts = of<Prompt>(player, 'check.prompt');
    expect(prompts).toHaveLength(2);
    expect((await seenByGm()).steps).toMatchObject([{ kind: 'sprint', requestId: prompts[1].requestId }]);
    await ok(player, 'check.answer', { requestId: prompts[1].requestId, creatureId: prompts[1].creatureId, typed: { total: 15 } });
    expect((await seenByGm()).steps).toEqual([]);
  });

  it('what a fight gone back could not take back is told to the DM alone', async () => {
    await auto();
    await fight();
    await start({ participants: PAIR });
    await endTurn();
    await ok(gm, 'chase.edit', { participantId: named(await seenByGm(), 'brann'), patch: { sprints: 5 } });
    await move({ sprint: true }, player);
    d20(1);
    await endTurn({}, player);
    expect(await sheet(brannId)).toMatchObject({ exhaustionLevel: 1 });
    await prisma.character.update({ where: { id: brannId }, data: { data: toJson(data('Brann')) } });
    await previousTurn(server.io, dm());
    await settled();
    const told = (socket: ClientSocket) => of<{ effect: string; text: string }>(socket, 'effect.hook').filter((h) => h.effect === 'Chase').map((h) => h.text);
    expect([gm, player, other].map(told)).toEqual([['Chase: The exhaustion is gone already.'], [], []]);
  });

  it('a practice campaign that is reset takes the chase off the open pages', async () => {
    const practice = (await openPracticeCampaign(gmId)).campaignId;
    campaigns.push(practice);
    const page = await server.connectAndAuth(await server.loginAs(gmId), practice);
    try {
      const states: Array<{ chase: unknown }> = [];
      page.on('chase.state', (state) => states.push(state));
      const { currentMapId } = await prisma.campaign.findUniqueOrThrow({ where: { id: practice }, select: { currentMapId: true } });
      const tokens = (await prisma.map.findUniqueOrThrow({ where: { id: currentMapId! } })).tokens as unknown as Array<{ id: string; name: string }>;
      const [scout, hunter] = ['Scout', 'Wolf'].map((name) => tokens.find((t) => t.name === name)!.id);
      await ok(page, 'chase.start', { participants: [{ tokenId: scout, side: 'flees' }, { tokenId: hunter, side: 'follows' }] });
      expect(states.at(-1)?.chase).toMatchObject({ round: 1 });
      expect(await resetPracticeCampaign(practice, gmId)).toMatchObject({ reset: true });
      await call(page, 'encounter.dismiss', { encounterId: 'none' });
      expect(states.at(-1)).toEqual({ chase: null });
      expect(await call(page, 'chase.undo')).toMatchObject({ ok: false });
    } finally {
      page.disconnect();
      clearState(practice);
    }
  });
});

describe('it is kept', () => {
  it('over a reload and a restart, with what was asked asked again', async () => {
    await start();
    await ok(gm, 'chase.edit', { participantId: named(await seenByGm(), 'brann'), patch: { sprints: 5 } });
    await move({ sprint: true }, player);
    await endTurn({}, player);
    const before = await seenByGm();
    // What a restart forgets.
    clearRollRequests();
    for (const list of heard.values()) list.length = 0;
    player.emit('chase.request_state');
    for (let n = 0; n < 50 && of(player, 'check.prompt').length === 0; n++) await new Promise((r) => setTimeout(r, 50));
    const [prompt] = of<Prompt>(player, 'check.prompt');
    gm.emit('chase.request_state');
    for (let n = 0; n < 50 && of(gm, 'chase.state').length === 0; n++) await new Promise((r) => setTimeout(r, 50));
    const after = await seenByGm();
    expect({ ...after, steps: [] }).toEqual({ ...before, steps: [] });
    expect(after.steps).toMatchObject([{ id: before.steps[0].id, requestId: prompt.requestId }]);
    expect((await seenBy(player)).participants).toHaveLength(2);
  });

  it('is in no answer of the campaign, and stays behind in an archive', async () => {
    await start({ note: 'To the bridge' });
    for (const userId of [gmId, playerId]) {
      const answer = await (await signedIn(userId)).get(`/api/campaigns/${campaignId}`).expect(200);
      expect(JSON.stringify(answer.body)).not.toContain('To the bridge');
    }
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mistwarden-chase-')), 'chase.mistwarden');
    await (await prepareCampaignExport(campaignId, { userId: gmId, isAdmin: false }, {})).writeTo(fs.createWriteStream(file));
    const result = await importCampaign(file, gmId);
    campaigns.push(result.campaignId);
    fs.rmSync(path.dirname(file), { recursive: true, force: true });
    expect(result.warnings).toEqual([]);
    expect(await prisma.campaign.findUniqueOrThrow({ where: { id: result.campaignId }, select: { chase: true } })).toEqual({ chase: null });
  });
});
