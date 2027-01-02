// Added for Mistwarden on 2027-01-01.
/**
 * A hostile creature and the party in each other's sight (services/encounters.ts), the fight opened in one step, and the players
 * asked for initiative (services/initiativeAsks.ts), over the socket. That players are sent nothing of a look stands in
 * roleLeakSweep.integration.test.ts too.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Prisma } from '@prisma/client';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { backgroundWork } from '../../utils/backgroundWork';
import { withMapsLocked, writersWaitingFor } from '../../utils/mapTokens';
import { readTokens, toJson } from '../../utils/prisma-json';
import { sendEffectsState } from '../../services/effects';
import { clearEncounters, closeStaleEncounter, lookForEncounters, resetEncounters, type AttackOutsideFight, type EncounterClosed, type EncounterNear, type EncounterSpotted, type EncounterStarted, type SpottedPair } from '../../services/encounters';
import { addCombatants, endCombat, forgetSentOrders, removeCombatant, startCombat } from '../../services/initiative';
import type { InitiativeAsk, InitiativeMissing } from '../../services/initiativeAsks';
import * as rolls from '../../services/initiative';
import { clearStealth, rollStealth } from '../../services/stealth';
import { clearState, getState, loadCombatStates, setState } from '../initiativeState';

jest.setTimeout(20000);

const runId = randomUUID().slice(0, 8);
const email = (name: string) => `encounters-${name}-${runId}@test.mistwarden.local`;
let server: WsTestServer;
let gmId: string, playerId: string, otherId: string, specId: string, campaignId: string, mapId: string, otherMapId: string, charId: string, otherCharId: string;
let gm: ClientSocket, player: ClientSocket, other: ClientSocket, spec: ClientSocket;
const heard = new Map<ClientSocket, Array<[string, unknown]>>();

type Answer = { ok: boolean; error?: string } & Partial<EncounterStarted> & { dismissed?: boolean; unasked?: string[] };
const call = (socket: ClientSocket, event: string, ...payload: unknown[]) => socket.timeout(5000).emitWithAck(event, ...payload) as Promise<Answer>;
const of = <T>(socket: ClientSocket, event: string) => heard.get(socket)!.filter(([e]) => e === event).map(([, p]) => p as T);
const spotted = () => of<EncounterSpotted>(gm, 'encounter.spotted');
const closed = () => of<EncounterClosed>(gm, 'encounter.closed').map((c) => c.reason);
const asks = (socket: ClientSocket) => of<InitiativeAsk>(socket, 'initiative.ask').map((a) => a.tokens.map((t) => t.tokenId));
const missing = () => of<InitiativeMissing>(gm, 'initiative.missing').map((m) => m.tokens.map((t) => t.tokenId));
async function until(what: string, holds: () => boolean) {
  const end = Date.now() + 5000;
  while (!holds()) {
    if (Date.now() > end) throw new Error(`never: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}
/** Everything sent before this has come: an answer follows what the same socket was sent. */
const settled = async () => {
  await backgroundWork.finished();
  await Promise.all([gm, player, other, spec].filter((s) => s.connected).map((s) => call(s, 'encounter.dismiss', { encounterId: 'none' })));
};

const tok = (id: string, x: number, extra: Record<string, unknown> = {}) => ({
  id, name: id, imageUrl: '', position: { x, y: 5 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
  conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', disposition: 'hostile', ...extra,
});
const brann = (extra: object = {}) => tok('brann', 2, { controlledBy: playerId, characterId: charId, type: 'player', disposition: null, ...extra });
const isra = (extra: object = {}) => tok('isra', 3, { controlledBy: otherId, characterId: otherCharId, type: 'player', disposition: null, ...extra });
const goblin = (extra: object = {}) => tok('goblin', 6, { hp: { current: 7, max: 7, temp: 0 }, statBlock: { senses: 'passive Perception 9', abilities: { dex: 14 } }, ...extra });
const DOOR = randomUUID();
/** A wall or door across the map between x 9 and 10. */
const across = (type: string) => [{ id: DOOR, x1: 500, y1: 0, x2: 500, y2: 500, type }];
const BEHIND = { position: { x: 12, y: 5 } };
const data = (extra: object = {}) => ({
  proficiencyBonus: 2, hp: { current: 10, maximum: 10, temporary: 0 }, conditions: [], stats: { dexterity: { score: 14 }, wisdom: { score: 14 } }, skills: { perception: { proficient: true } }, ...extra,
});

const set = (change: Prisma.MapUpdateInput) => prisma.map.update({ where: { id: mapId }, data: change });
const place = (...list: object[]) => set({ tokens: toJson(list) });
const campaign = (change: Prisma.CampaignUncheckedUpdateInput) => prisma.campaign.update({ where: { id: campaignId }, data: change });
const sheet = (extra: object) => prisma.character.update({ where: { id: charId }, data: { data: toJson(data(extra)) } });
/** One look now, and what it told: the new pairs as "creature>character" (the creature sees), "<" (it is seen) or "<>". */
async function look(): Promise<string[]> {
  const before = spotted().length;
  await lookForEncounters(server.io, mapId);
  await settled();
  const sent = spotted().slice(before);
  expect(sent.length).toBeLessThanOrEqual(1);
  const arrow = (p: SpottedPair) => `${p.characterSees ? '<' : ''}${p.creatureSees ? '>' : ''}`;
  return sent.flatMap((e) => e.pairs.filter((p) => p.isNew).map((p) => `${p.creature.tokenId}${arrow(p)}${p.character.tokenId}`));
}
/** Keep every write to the map waiting, until the function returned is called, or the test is over. */
let letGo = () => {};
afterEach(() => letGo());
async function holdMap(): Promise<() => void> {
  let release = () => {};
  const until = new Promise<void>((resolve) => { letGo = release = resolve; });
  await new Promise<void>((taken) => { void withMapsLocked([mapId], async () => { taken(); await until; }); });
  return release;
}
let began = new Date();
const dm = () => ({ campaignId, userId: gmId, role: 'GM' });

async function join(userId: string): Promise<ClientSocket> {
  const socket = await server.connectAndAuth(await server.loginAs(userId), campaignId);
  const list: Array<[string, unknown]> = [];
  heard.set(socket, list);
  socket.onAny((event, payload) => { list.push([event, payload]); });
  return socket;
}

beforeAll(async () => {
  const users = await Promise.all(['gm', 'p', 'q', 's'].map((name) =>
    createTestUser({ email: email(name), displayName: `Encounters ${name}` })));
  [gmId, playerId, otherId, specId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Encounters ${runId}`, ownerId: gmId, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
  const character = async (userId: string, name: string) => (await prisma.character.create({ data: { userId, campaignId, name, gameSystem: 'FIFTH_EDITION', npc: false, data: toJson(data()) } })).id;
  [charId, otherCharId] = [await character(playerId, 'Brann'), await character(otherId, 'Isra')];
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: playerId, campaignId, role: 'PLAYER', characterIds: [charId] },
    { userId: otherId, campaignId, role: 'PLAYER', characterIds: [otherCharId] },
    { userId: specId, campaignId, role: 'SPECTATOR', characterIds: [] },
  ] });
  const map = (name: string) => prisma.map.create({ data: { campaignId, name, imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 10, gridSize: 50, annotations: [], tokens: toJson([]) } });
  mapId = (await map('Crypt')).id;
  otherMapId = (await map('Road')).id;
  server = await createWsTestServer();
  [gm, player, other, spec] = [await join(gmId), await join(playerId), await join(otherId), await join(specId)];
});

beforeEach(async () => {
  await settled();
  await campaign({ currentMapId: mapId, rules: {}, automation: {}, status: 'ACTIVE', gameSystem: 'FIFTH_EDITION' });
  await sheet({});
  await set({ tokens: toJson([brann(), goblin()]), lightingEnabled: true, globalIllumination: true, wallSegments: toJson([]), lights: toJson([]), fogEnabled: false });
  clearStealth(campaignId);
  clearState(campaignId);
  clearEncounters(campaignId);
  forgetSentOrders();
  began = new Date();
  for (const list of heard.values()) list.length = 0;
});

afterAll(async () => {
  for (const s of [gm, player, other, spec]) s?.disconnect();
  await server?.close();
  clearStealth(campaignId);
  clearState(campaignId);
  clearEncounters(campaignId);
  await backgroundWork.finished();
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await campaign({ currentMapId: null });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaignMembership.deleteMany({ where: { campaignId } });
  await prisma.campaign.delete({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId, otherId, specId] } } });
});

describe('who meets whom', () => {
  it('tells the DM of both sides\' sight, the distance and who is surprised', async () => {
    expect(await look()).toEqual(['goblin<>brann']);
    expect(spotted()[0]).toEqual({
      encounterId: expect.any(String), mapId,
      pairs: [{ creature: { tokenId: 'goblin', name: 'goblin', hidden: false }, character: { tokenId: 'brann', name: 'brann' }, creatureSees: true, characterSees: true, distanceFt: 20, isNew: true }],
      surprise: { surprised: [], unknown: [] },
      surpriseWhy: [
        { tokenId: 'goblin', surprised: false, reason: 'nobodySneaks', opponents: [{ tokenId: 'brann', total: null, passive: 9, notices: true }] },
        { tokenId: 'brann', surprised: false, reason: 'nobodySneaks', opponents: [{ tokenId: 'goblin', total: null, passive: 14, notices: true }] },
      ],
    });
  });

  it('puts all of one moment into one event', async () => {
    await place(brann(), isra(), goblin(), { ...goblin(), id: 'second', position: { x: 7, y: 5 } });
    expect(await look()).toHaveLength(4);
  });

  it.each([
    ['an object', { type: 'object' }], ['a neutral creature', { disposition: 'neutral' }], ['a friendly one', { disposition: 'friendly' }],
    ['one at 0 hit points', { hp: { current: 0, max: 7, temp: 0 } }], ['one on the other plane', { layer: 'spirit' }],
  ])('leaves out %s', async (_what, extra) => {
    await place(brann(), goblin(extra));
    expect(await look()).toEqual([]);
  });

  it('does not take a friendly creature for a character, but one a player controls', async () => {
    await place(tok('guard', 2, { disposition: 'friendly' }), goblin());
    expect(await look()).toEqual([]);
    await place(tok('hound', 2, { disposition: 'friendly', controlledBy: playerId }), goblin());
    expect(await look()).toEqual(['goblin<>hound']);
  });

  it.each([['unconscious'], ['petrified'], ['blinded']])('counts a creature that is %s as seen and not as seeing', async (condition) => {
    await place(brann(), goblin({ conditions: [condition] }));
    expect(await look()).toEqual(['goblin<brann']);
  });

  it('has a character at 0 hit points see nobody and be seen, a dead one neither', async () => {
    await sheet({ hp: { current: 0, maximum: 10, temporary: 0 } });
    expect(await look()).toEqual(['goblin>brann']);
    clearEncounters(campaignId);
    await sheet({ hp: { current: 0, maximum: 10, temporary: 0 }, deathSaves: { successes: 0, failures: 3 } });
    expect(await look()).toEqual([]);
  });

  it('counts a token the DM hides, and says so', async () => {
    await place(brann(), goblin({ visible: false }));
    expect(await look()).toEqual(['goblin<>brann']);
    expect(spotted()[0].pairs[0].creature).toEqual({ tokenId: 'goblin', name: 'goblin', hidden: true });
  });

  it('says of one under the painted fog that the players do not have it', async () => {
    await set({ fogEnabled: true, fogData: toJson({ fogCols: 20, fogRows: 10, cellPx: 50, revealed: new Array(200).fill(false) }) });
    expect(await look()).toEqual(['goblin<>brann']);
    expect(spotted()[0].pairs[0].creature).toEqual({ tokenId: 'goblin', name: 'goblin', hidden: false, underFog: true });
  });

  it('stops at a wall', async () => {
    await place(brann(), goblin(BEHIND));
    await set({ wallSegments: toJson(across('wall')) });
    expect(await look()).toEqual([]);
  });

  it('goes by each side\'s own eyes in the dark', async () => {
    await set({ globalIllumination: false });
    expect(await look()).toEqual([]);
    await place(brann(), goblin({ statBlock: { senses: 'darkvision 60 ft., passive Perception 9' } }));
    expect(await look()).toEqual(['goblin>brann']);
    // A torch in the creature's own hand, hidden or not, shows it.
    clearEncounters(campaignId);
    await place(brann(), goblin({ visible: false, light: { enabled: true, brightRadius: 4, dimRadius: 8, color: '#ffffff', intensity: 1 } }));
    expect(await look()).toEqual(['goblin<>brann']);
  });

  it('stops at magical darkness, which darkvision does not pierce', async () => {
    await place(brann(), goblin({ statBlock: { senses: 'darkvision 60 ft., passive Perception 9' } }));
    const area = await prisma.mapArea.create({ data: { mapId, kind: 'area', shape: 'sphere', anchorX: 225, anchorY: 225, sizeFt: 10, effect: 'magicalDarkness', label: 'Darkness', authorId: gmId } as never });
    const told = await look();
    await prisma.mapArea.delete({ where: { id: area.id } });
    expect(told).toEqual([]);
    expect(await look()).toEqual(['goblin<>brann']);
  });

  it('has an invisible creature seen only by who perceives it', async () => {
    await place(brann(), goblin({ conditions: ['invisible'] }));
    expect(await look()).toEqual(['goblin>brann']);
    clearEncounters(campaignId);
    await place(brann({ seesInvisible: true }), goblin({ conditions: ['invisible'] }));
    expect(await look()).toEqual(['goblin<>brann']);
  });

  it('has a hiding creature noticed only by a passive Perception above its total, and suggests who is surprised', async () => {
    await place(brann(), goblin({ visible: false }));
    // Brann's passive Perception is 14.
    const hide = (total: number) => rollStealth(server.io, dm(), { tokenId: 'goblin', typed: { total } });
    expect(await hide(14)).toMatchObject({ ok: true, total: 14 });
    expect(await look()).toEqual(['goblin>brann']);
    expect(spotted()[0].surprise).toEqual({ surprised: ['brann'], unknown: [] });
    const why = (at: number) => spotted()[at].surpriseWhy.find((w) => w.tokenId === 'brann');
    expect(why(0)).toEqual({ tokenId: 'brann', surprised: true, reason: 'noneNoticed', opponents: [{ tokenId: 'goblin', total: 14, passive: 14, notices: false }] });
    clearEncounters(campaignId);
    await hide(13);
    expect(await look()).toEqual(['goblin<>brann']);
    expect(spotted()[1].surprise).toEqual({ surprised: [], unknown: [] });
    expect(why(1)).toEqual({ tokenId: 'brann', surprised: false, reason: 'noticed', opponents: [{ tokenId: 'goblin', total: 13, passive: 14, notices: true }] });
    // Nobody skips a turn under the other rule, so there is nothing to explain.
    clearEncounters(campaignId);
    await campaign({ rules: { surprise: '2024-disadvantage-initiative' } });
    await look();
    expect(spotted()[2].surpriseWhy).toEqual([]);
  });
});

describe('the hint that hostile creatures are near', () => {
  const near = () => of<EncounterNear>(gm, 'encounter.near');
  const camp = (id: string, x: number, extra: object = {}) => ({ ...goblin(extra), id, name: id, position: { x, y: 5 } });
  const shut = () => set({ wallSegments: toJson(across('door-closed')) });
  const quiet = () => { for (const socket of [player, other, spec]) expect(heard.get(socket)!.filter(([e]) => /^(encounter|check|stealth)/.test(e))).toEqual([]); };
  beforeEach(async () => { await place(brann(), isra(), camp('second', 13, { visible: false }), goblin(BEHIND)); await shut(); });

  it('names the group once, with the nearest distance, to the DM alone', async () => {
    expect(await look()).toEqual([]);
    expect(near()).toEqual([{ encounterId: expect.any(String), mapId, groups: [{
      creatures: [{ tokenId: 'second', name: 'second', hidden: true }, { tokenId: 'goblin', name: 'goblin', hidden: false }], nearestFt: 45, isNew: true,
    }] }]);
    await look();
    expect(near()).toHaveLength(1);
    quiet();
  });

  it('sends the open hint again as its group changes, and not once it is dismissed', async () => {
    await look();
    const groups = () => near().map((n) => [n.encounterId === near()[0].encounterId, n.groups.map((g) => [g.creatures.map((c) => c.tokenId), g.isNew])]);
    await place(brann(), isra(), camp('second', 13), goblin(BEHIND), camp('third', 14));
    await look();
    expect(groups()).toEqual([[true, [[['second', 'goblin'], true]]], [true, [[['second', 'goblin', 'third'], true]]]]);
    await place(brann(), isra(), camp('second', 13), camp('third', 14));
    await look();
    expect(groups()[2]).toEqual([true, [[['second', 'third'], false]]]);
    await call(gm, 'encounter.dismiss', { encounterId: near()[0].encounterId });
    await place(brann(), isra(), camp('second', 13), camp('third', 14), camp('fourth', 15));
    await look();
    expect(near()).toHaveLength(3);
  });

  it('tells of another group by itself, in the same open hint, and of one beyond 60 feet not at all', async () => {
    await place(brann(), goblin({ position: { x: 10, y: 5 } }), camp('far', 19));
    await look();
    expect(near().at(-1)!.groups.map((g) => g.creatures.map((c) => c.tokenId))).toEqual([['goblin']]);
    await place(brann({ position: { x: 8, y: 5 } }), goblin({ position: { x: 10, y: 5 } }), camp('far', 19));
    await look();
    expect(near().map((n) => n.encounterId)).toEqual([near()[0].encounterId, near()[0].encounterId]);
    expect(near()[1].groups.map((g) => [g.creatures.map((c) => c.tokenId), g.isNew])).toEqual([[['far'], true], [['goblin'], false]]);
  });

  it('leaves out the dead, the neutral, and who is near to no character but a creature a player controls', async () => {
    await place(brann(), camp('dead', 12, { hp: { current: 0, max: 7, temp: 0 } }), camp('merchant', 13, { disposition: 'neutral' }));
    await look();
    await place(tok('owl', 8, { controlledBy: playerId, disposition: null }), goblin(BEHIND));
    await look();
    expect(near()).toEqual([]);
  });

  it('gives way to the encounter once the sides see each other', async () => {
    await look();
    await set({ wallSegments: toJson(across('door-open')) });
    expect((await look()).length).toBeGreaterThan(0);
    expect(closed()).toEqual(['spotted']);
    // Out of sight again it is no news that they are there.
    await call(gm, 'encounter.dismiss', { encounterId: spotted()[0].encounterId });
    await shut();
    await look();
    expect(near()).toHaveLength(1);
  });

  it('still comes for a group nobody was told of or saw, after another was met', async () => {
    await place(brann(), goblin({ position: { x: 4, y: 5 } }), camp('second', 12));
    expect(await look()).toEqual(['goblin<>brann']);
    await call(gm, 'encounter.dismiss', { encounterId: spotted()[0].encounterId });
    await place(brann(), camp('second', 12));
    await look();
    expect(near().map((n) => n.groups.map((g) => g.creatures.map((c) => c.tokenId)))).toEqual([[['second']]]);
  });

  it('drops who is deleted or dead, and closes with the last of them', async () => {
    await look();
    await place(brann(), isra(), goblin(BEHIND));
    await look();
    expect(near()).toHaveLength(2);
    expect(near()[1]).toMatchObject({ encounterId: near()[0].encounterId, groups: [{ creatures: [{ tokenId: 'goblin' }], isNew: false }] });
    await place(brann(), isra(), goblin({ ...BEHIND, hp: { current: 0, max: 7, temp: 0 } }));
    await look();
    expect(near()).toHaveLength(2);
    expect(closed()).toEqual(['gone']);
  });

  it('stands until the group is farther than 90 feet, and is told again only after that', async () => {
    const at = async (x: number) => { await place(brann({ position: { x, y: 5 } }), goblin({ position: { x: 19, y: 5 } })); await look(); };
    await at(8);
    expect(near()).toHaveLength(1);
    await at(2);
    await at(8);
    expect([near().length, closed()]).toEqual([1, []]);
    await at(0);
    expect(closed()).toEqual(['gone']);
    await at(2);
    expect(near()).toHaveLength(1);
    await at(8);
    expect(near()).toHaveLength(2);
  });

  it('goes as one of the party sneaks, and is not given while one does', async () => {
    await look();
    await call(player, 'stealth.roll', { tokenId: 'brann' });
    // Closed after the roll is answered, which waits for nothing of it.
    await until('the hint closes', () => closed().length > 0);
    expect(closed()).toEqual(['sneaking']);
    clearEncounters(campaignId);
    await look();
    expect(near()).toHaveLength(1);
    await call(player, 'stealth.clear', { tokenId: 'brann' });
    // A creature that hides is no reason.
    await rollStealth(server.io, dm(), { tokenId: 'goblin', typed: { total: 20 } });
    await look();
    expect(near()).toHaveLength(2);
  });

  it('is dismissed for good while the group stays near, and told again after a reset', async () => {
    await look();
    expect(await call(gm, 'encounter.dismiss', { encounterId: near()[0].encounterId })).toEqual({ ok: true, dismissed: true });
    await look();
    expect(near()).toHaveLength(1);
    await call(gm, 'encounter.reset', {});
    await until('it is told again', () => near().length === 2);
  });

  it('is none in a fight, and one open as a fight starts closes', async () => {
    await look();
    await addCombatants(server.io, dm(), { tokenIds: ['brann', 'isra'], mapId });
    await startCombat(server.io, dm());
    expect(closed()).toEqual(['started']);
    await look();
    expect(near()).toHaveLength(1);
  });

  it('has a switch of its own, and goes with that of the encounters', async () => {
    for (const automation of [{ encountersNear: 'off' }, { encounters: 'off' }, { encounters: 'off', encountersNear: 'suggest' }]) {
      await campaign({ automation });
      await look();
    }
    expect(near()).toEqual([]);
    await campaign({ automation: { encounters: 'suggest' } });
    await look();
    expect(near()).toHaveLength(1);
    await campaign({ automation: { encountersNear: 'off' } });
    await closeStaleEncounter(server.io, campaignId);
    await settled();
    expect(closed()).toEqual(['off']);
    // The encounters themselves go on.
    await set({ wallSegments: toJson([]) });
    expect((await look()).length).toBeGreaterThan(0);
  });

  it('comes again to a DM who comes back, and to nobody else', async () => {
    await look();
    for (const socket of [gm, player, spec]) socket.emit('initiative.request_state');
    await until('the DM has it again', () => near().length === 2);
    await settled();
    expect(near()[1]).toEqual({ ...near()[0], groups: near()[0].groups.map((g) => ({ ...g, isNew: false })) });
    quiet();
  });
});

describe('an attack out of hiding before the fight', () => {
  const strike = (socket = player, actorTokenId = 'brann', targetTokenId = 'goblin') => call(socket, 'combat.request', { mapId, kind: 'attack', actorTokenId, targetTokenId, roll: { expression: '1d20-30' } });
  const hide = (tokenId: string, total: number) => rollStealth(server.io, dm(), { tokenId, typed: { total } });
  const inOrder = (...tokenIds: string[]) => addCombatants(server.io, dm(), { tokenIds, mapId });
  const suggested = async () => { const { surprised } = await call(gm, 'surprise.suggest', {}); return surprised; };
  const attacks = () => of<AttackOutsideFight>(gm, 'encounter.attack');

  it('of one ambusher still surprises those who had not noticed them, and the DM is told who attacked whom', async () => {
    await hide('brann', 20);
    expect(await strike()).toMatchObject({ ok: true });
    await settled();
    expect(attacks()).toMatchObject([{ mapId, attacker: { tokenId: 'brann', name: 'brann' }, target: { tokenId: 'goblin', name: 'goblin' }, surprise: { surprised: ['goblin'], unknown: [] }, surpriseWhy: expect.arrayContaining([expect.objectContaining({ tokenId: 'goblin', surprised: true })]) }]);
    for (const socket of [player, other, spec]) expect(heard.get(socket)!.filter(([e]) => e.startsWith('encounter'))).toEqual([]);
    // It hides no longer.
    expect(await call(gm, 'stealth.compare', {})).toEqual({ ok: true, hidden: [] });
    await inOrder('brann', 'goblin');
    expect(await suggested()).toEqual(['goblin']);
    // Asking changes nothing.
    expect(await suggested()).toEqual(['goblin']);
  });

  it('of a party where another was noticed surprises nobody', async () => {
    await place(brann(), isra(), goblin());
    await hide('brann', 20);
    await hide('isra', 5);
    await strike();
    await inOrder('brann', 'isra', 'goblin');
    expect(await suggested()).toEqual([]);
    await hide('isra', 15);
    expect(await suggested()).toEqual(['goblin']);
  });

  it('counts after a second attack too, which the DM is told of as well, and a new Hide takes its place', async () => {
    await hide('brann', 20);
    await strike();
    await strike();
    await settled();
    expect(attacks()).toHaveLength(2);
    await inOrder('brann', 'goblin');
    expect(await suggested()).toEqual(['goblin']);
    await hide('brann', 3);
    expect(await suggested()).toEqual([]);
    await strike();
    expect(await suggested()).toEqual([]);
  });

  it('is over with the start of the fight, and an attack in one is told nobody', async () => {
    await hide('brann', 20);
    await strike();
    await settled();
    await inOrder('brann', 'goblin');
    await startCombat(server.io, dm());
    expect(await suggested()).toEqual([]);
    await strike();
    await settled();
    expect(attacks()).toHaveLength(1);
    await hide('brann', 20);
    await strike();
    expect(await suggested()).toEqual([]);
  });

  it('with no fight started goes as the DM clears it, for the one, the party or all, and with the map', async () => {
    await inOrder('brann', 'goblin');
    const agent = request.agent(createTestApp());
    expect((await agent.post('/api/auth/login').send({ email: email('gm'), password: TEST_PASSWORD })).status).toBe(200);
    const show = (id: string) => agent.put(`/api/campaigns/${campaignId}/maps/${id}/set-current`).expect(200);
    for (const end of [() => call(gm, 'stealth.clear', { tokenId: 'brann' }), () => call(gm, 'stealth.clear', { party: true }), () => call(gm, 'stealth.clear', {}), async () => { await show(otherMapId); await show(mapId); }]) {
      await hide('brann', 20);
      await strike();
      expect(await suggested()).toEqual(['goblin']);
      await end();
      expect(await suggested()).toEqual([]);
    }
  });

  it('counts for those alone who were there and did not notice: not for a room behind a wall, nor for who comes later', async () => {
    const later = { ...goblin(), id: 'later', name: 'later', position: { x: 15, y: 5 } };
    await place(brann(), goblin(), later);
    await set({ wallSegments: toJson(across('wall')) });
    await hide('brann', 20);
    await strike();
    await inOrder('brann', 'goblin', 'later');
    expect(await suggested()).toEqual(['goblin']);
    clearState(campaignId);
    // In the open it was there.
    await set({ wallSegments: toJson([]) });
    await hide('brann', 20);
    await strike();
    await place(brann(), goblin(), later, { ...later, id: 'new', name: 'new', position: { x: 7, y: 5 } });
    await inOrder('brann', 'goblin', 'later', 'new');
    expect(await suggested()).toEqual(['goblin', 'later']);
    clearEncounters(campaignId);
    clearState(campaignId);
    await look();
    expect(spotted().at(-1)!.surprise.surprised.sort()).toEqual(['goblin', 'later']);
    expect(spotted().at(-1)!.surpriseWhy.find((w) => w.tokenId === 'new')).toMatchObject({ surprised: false, reason: 'nobodySneaks' });
  });

  it('goes by what each noticed as the attack was made, whatever it would notice later', async () => {
    await place(brann(), goblin(), { ...goblin({ statBlock: { senses: 'passive Perception 21', abilities: { dex: 14 } } }), id: 'keen', name: 'keen', position: { x: 7, y: 5 } });
    await hide('brann', 20);
    await strike();
    // Sharper now than the total: it was not as the attack came.
    await place(brann(), goblin({ statBlock: { senses: 'passive Perception 25', abilities: { dex: 14 } } }), { ...goblin(), id: 'keen', name: 'keen', position: { x: 7, y: 5 } });
    await inOrder('brann', 'goblin', 'keen');
    expect(await suggested()).toEqual(['goblin']);
  });

  it('a grapple is one too', async () => {
    await place(brann(), goblin({ position: { x: 3, y: 5 } }));
    await hide('brann', 20);
    expect(await call(player, 'contest.start', { tokenId: 'brann', targetTokenId: 'goblin', mapId, kind: 'grapple' })).toMatchObject({ ok: true });
    await settled();
    expect(attacks()).toHaveLength(1);
    await inOrder('brann', 'goblin');
    expect(await suggested()).toEqual(['goblin']);
  });
});

describe('when it looks', () => {
  it.each<[string, () => Promise<unknown>]>([
    ['the setting is off', () => campaign({ automation: { encounters: 'off' } })],
    ['no session runs', () => campaign({ status: 'PAUSED' })],
    ['the campaign is of another system', () => campaign({ gameSystem: null })],
    ['the map has no dynamic lighting', () => set({ lightingEnabled: false })],
    ['the table is on another map', () => campaign({ currentMapId: otherMapId })],
  ])('tells nothing while %s', async (_what, change) => {
    await change();
    expect(await look()).toEqual([]);
  });

  it('tells nothing while a fight is active, and anew once it ended', async () => {
    expect(await look()).toHaveLength(1);
    await addCombatants(server.io, dm(), { tokenIds: ['brann', 'goblin'], mapId });
    await startCombat(server.io, dm());
    expect(await look()).toEqual([]);
    await endCombat(server.io, dm());
    expect(closed()).toEqual(['started']);
    expect(await look()).toEqual(['goblin<>brann']);
  });

  it.each([
    ['its last combatant is removed', async () => { await removeCombatant(server.io, dm(), { tokenId: 'goblin' }); }],
    ['its last combatant\'s token is deleted', async () => {
      const agent = request.agent(createTestApp());
      await agent.post('/api/auth/login').send({ email: email('gm'), password: TEST_PASSWORD }).expect(200);
      await agent.delete(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/goblin`).expect(200);
    }],
  ])('tells anew of who is in sight once a fight is over as %s', async (_what, empty) => {
    expect(await look()).toHaveLength(1);
    await addCombatants(server.io, dm(), { tokenIds: ['goblin'], mapId });
    await startCombat(server.io, dm());
    expect(await look()).toEqual([]);
    await empty();
    await settled();
    expect(getState(campaignId).active).toBe(false);
    await place(brann(), goblin());
    expect(await look()).toEqual(['goblin<>brann']);
  });

  it('looks by itself after a token was put down, shown or hidden, and a door opened', async () => {
    await place(brann(), goblin({ position: { x: 15, y: 5 } }));
    await set({ wallSegments: toJson(across('door-closed')) });
    gm.emit('token.move.start', { tokenId: 'goblin', mapId });
    gm.emit('token.move.end', { tokenId: 'goblin', mapId, x: 12, y: 5 });
    await until('the move is stored', () => of(player, 'token.moved').length > 0 || of(gm, 'token.moved').length > 0);
    await settled();
    expect(spotted()).toHaveLength(0);
    gm.emit('wall:update', { mapId, segment: across('door-open')[0] });
    await until('the DM is told', () => spotted().length === 1);
    expect(spotted()[0].pairs[0]).toMatchObject({ creature: { tokenId: 'goblin' }, creatureSees: true, characterSees: true });
    for (const socket of [player, other, spec]) expect(heard.get(socket)!.filter(([e]) => e.startsWith('encounter'))).toEqual([]);
  });

  it('judges what comes quickly together', async () => {
    await place(brann(), goblin({ position: { x: 15, y: 5 } }), { ...goblin(), id: 'second', position: { x: 16, y: 5 } });
    await set({ wallSegments: toJson(across('wall')) });
    for (const [tokenId, x] of [['goblin', 6], ['second', 7]] as const) {
      gm.emit('token.move.start', { tokenId, mapId });
      gm.emit('token.move.end', { tokenId, mapId, x, y: 5 });
    }
    await until('the DM is told', () => spotted().length > 0);
    await settled();
    expect(spotted().map((e) => e.pairs.length)).toEqual([2]);
  });
});

describe('told once', () => {
  const apart = () => set({ wallSegments: toJson(across('wall')), tokens: toJson([brann(), goblin(BEHIND)]) });

  it('tells a pair again only after neither saw the other', async () => {
    expect(await look()).toHaveLength(1);
    await place(brann(), goblin({ position: { x: 8, y: 5 } }));
    expect(await look()).toEqual([]);
    await place(brann(), goblin({ conditions: ['blinded'] }));
    expect(await look()).toEqual([]);
    await apart();
    expect(await look()).toEqual([]);
    await place(brann(), goblin());
    expect(await look()).toHaveLength(1);
  });

  it('adds who comes later to the open encounter, the others marked as told', async () => {
    await look();
    await place(brann(), goblin(), { ...goblin(), id: 'second', position: { x: 7, y: 5 } });
    expect(await look()).toEqual(['second<>brann']);
    const [first, second] = spotted();
    expect(second.encounterId).toBe(first.encounterId);
    expect(second.pairs.map((p) => [p.creature.tokenId, p.isNew])).toEqual([['second', true], ['goblin', false]]);
  });

  it('drops a creature deleted or moved to another scene from the open encounter, and closes with the last', async () => {
    await place(brann(), goblin(), goblin({ id: 'second', position: { x: 7, y: 5 } }));
    await look();
    await place(brann(), goblin());
    expect(await look()).toEqual([]);
    const [first, second] = spotted();
    expect(second).toMatchObject({ encounterId: first.encounterId, pairs: [{ creature: { tokenId: 'goblin' }, isNew: false }] });
    expect(second.surpriseWhy.map((w) => w.tokenId).sort()).toEqual(['brann', 'goblin']);
    await place(brann());
    expect(await look()).toEqual([]);
    expect(closed()).toEqual(['gone']);
  });

  it('closes by encounter.dismiss and stays away, until encounter.reset', async () => {
    await look();
    const { encounterId } = spotted()[0];
    expect(await call(gm, 'encounter.dismiss', { encounterId })).toEqual({ ok: true, dismissed: true });
    expect(await call(gm, 'encounter.dismiss', { encounterId })).toEqual({ ok: true, dismissed: false });
    expect(closed()).toEqual(['dismissed']);
    expect(await look()).toEqual([]);
    expect(await call(gm, 'encounter.reset')).toEqual({ ok: true });
    await until('told anew', () => spotted().length === 2);
    expect(spotted()[1].encounterId).not.toBe(encounterId);
  });

  it('closes as the table goes to another map', async () => {
    await look();
    await campaign({ currentMapId: otherMapId });
    await prisma.map.update({ where: { id: otherMapId }, data: { lightingEnabled: true } });
    await lookForEncounters(server.io, otherMapId);
    await settled();
    expect(closed()).toEqual(['map']);
  });

  it.each<[string, string, () => Promise<unknown>]>([
    ['map', 'the table is on another map', () => campaign({ currentMapId: otherMapId })],
    ['session', 'the session ended', () => campaign({ status: 'INACTIVE' })],
    ['off', 'the setting is off', () => campaign({ automation: { encounters: 'off' } })],
  ])('closes (%s) in place of coming back where %s', async (reason, _what, change) => {
    await look();
    await change();
    gm.emit('initiative.request_state');
    await until('closed', () => closed().length === 1);
    await settled();
    expect(closed()).toEqual([reason]);
    expect(spotted()).toHaveLength(1);
  });

  it('closes as the setting is saved and as the map is switched, and stays through a pause', async () => {
    const agent = request.agent(createTestApp());
    expect((await agent.post('/api/auth/login').send({ email: email('gm'), password: TEST_PASSWORD })).status).toBe(200);
    const put = (path: string, body: object) => agent.put(`/api/campaigns/${campaignId}${path}`).send(body);
    await look();
    await campaign({ status: 'PAUSED' });
    await closeStaleEncounter(server.io, campaignId);
    expect(closed()).toEqual([]);
    await campaign({ status: 'ACTIVE' });
    expect((await put('', { automation: { encounters: 'off' } })).status).toBe(200);
    await settled();
    expect(closed()).toEqual(['off']);
    await campaign({ automation: {} });
    expect(await look()).toHaveLength(1);
    expect((await put(`/maps/${otherMapId}/set-current`, {})).status).toBe(200);
    await settled();
    expect(closed()).toEqual(['off', 'map']);
  });

  it('says nothing of a pair the DM has put in the order already', async () => {
    await addCombatants(server.io, dm(), { tokenIds: ['brann', 'goblin'], mapId });
    expect(await look()).toEqual([]);
  });

  it('sends the open encounter again to a DM who comes back, and to nobody else', async () => {
    await look();
    for (const socket of [gm, player, spec]) { heard.get(socket)!.length = 0; socket.emit('initiative.request_state'); }
    await until('the DM has it again', () => spotted().length === 1);
    expect(spotted()[0].pairs.map((p) => p.isNew)).toEqual([false]);
    await until('the others were answered', () => [player, spec].every((s) => of(s, 'initiative.state').length === 1));
    for (const socket of [player, spec]) expect(heard.get(socket)!.filter(([e]) => e.startsWith('encounter'))).toEqual([]);
  });
});

describe('encounter.start', () => {
  const pack = () => [1, 2].map((n) => goblin({ id: `wolf-${n}`, name: 'Wolf', position: { x: 5 + n, y: 5 }, visible: false, creatureTemplateId: 'wolf' }));
  const everyone = ['brann', 'isra', 'wolf-1', 'wolf-2'];

  it('shows, adds, marks, rolls and asks in one step', async () => {
    await place(brann(), isra(), ...pack());
    await look();
    const started = await call(gm, 'encounter.start', { mapId, tokenIds: everyone, show: ['wolf-1', 'wolf-2'], surprised: ['isra'] });
    await settled();
    expect(started).toEqual({
      ok: true, mapId, shown: ['wolf-1', 'wolf-2'], added: everyone, surprised: ['isra'],
      rolls: [{ tokenIds: ['wolf-1', 'wolf-2'], value: expect.any(Number) }], asked: ['brann', 'isra'], failed: [],
    });
    expect(closed()).toEqual(['started']);
    expect(readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).map((t) => t.visible)).toEqual([true, true, true, true]);
    expect(getState(campaignId).active).toBe(false);
    expect(asks(player)).toEqual([['brann']]);
    expect(asks(other)).toEqual([['isra']]);
    expect(asks(spec)).toEqual([]);
    expect(of<InitiativeMissing>(gm, 'initiative.missing')).toEqual([{ tokens: [{ tokenId: 'brann', mapId, name: 'brann', userIds: [playerId] }, { tokenId: 'isra', mapId, name: 'isra', userIds: [otherId] }] }]);
    await startCombat(server.io, dm());
    expect(getState(campaignId).combatants.filter((c) => c.surprised).map((c) => c.tokenId)).toEqual(['isra']);
  });

  it('rolls in the DM\'s log for those that stay hidden, and players read nothing of them', async () => {
    await place(brann(), ...pack());
    expect(await call(gm, 'encounter.start', { mapId, tokenIds: ['brann', 'wolf-1', 'wolf-2'] })).toMatchObject({ ok: true, shown: [], failed: [] });
    await settled();
    expect(of<{ secret: boolean }>(gm, 'dice.rolled').map((r) => r.secret)).toEqual([true]);
    expect(JSON.stringify(heard.get(player))).not.toMatch(/wolf/i);
  });

  it('names what failed, and does the rest', async () => {
    await campaign({ rules: { surprise: '2024-disadvantage-initiative' } });
    await place(brann(), goblin());
    const broken = jest.spyOn(rolls, 'rollInitiativeGroup').mockRejectedValue(new Error('down'));
    const started = await call(gm, 'encounter.start', { mapId, tokenIds: ['brann', 'goblin', 'gone'], surprised: ['brann'] }).finally(() => broken.mockRestore());
    expect(started).toMatchObject({ ok: true, added: ['brann', 'goblin'], surprised: [], rolls: [], asked: ['brann'] });
    expect(started.failed!.map((f) => [f.step, f.tokenIds])).toEqual([['add', ['gone']], ['surprise', ['brann']], ['roll', ['goblin']]]);
  });

  it('makes no fight ready whose opponents are all gone', async () => {
    await place(brann());
    expect(await call(gm, 'encounter.start', { mapId, tokenIds: ['brann', 'goblin'] })).toEqual({ ok: false, error: 'None of the opponents is on the map any more' });
    expect(getState(campaignId).combatants).toEqual([]);
    expect(asks(player)).toEqual([]);
    // One that is in the order already is an opponent.
    await place(brann(), goblin());
    await addCombatants(server.io, dm(), { tokenIds: ['goblin'], mapId });
    expect(await call(gm, 'encounter.start', { mapId, tokenIds: ['brann', 'second'] })).toMatchObject({ ok: true, added: ['brann'] });
  });

  it('calls off an order that waits, not a fight another DM has started', async () => {
    await call(gm, 'encounter.start', { mapId, tokenIds: ['brann', 'goblin'] });
    await startCombat(server.io, dm());
    expect(await call(gm, 'initiative.end', { beforeStart: true })).toEqual({ ok: false, error: 'Combat has started already' });
    expect(getState(campaignId).active).toBe(true);
    expect(await call(gm, 'initiative.end')).toEqual({ ok: true });
    await call(gm, 'encounter.start', { mapId, tokenIds: ['brann', 'goblin'] });
    expect(await call(gm, 'initiative.end', { beforeStart: true })).toEqual({ ok: true });
    expect(getState(campaignId).combatants).toEqual([]);
  });

  it('starts an order that waits, not a fight another DM has started', async () => {
    await call(gm, 'encounter.start', { mapId, tokenIds: ['brann', 'goblin'] });
    expect(await call(gm, 'initiative.start', { beforeStart: true })).toEqual({ ok: true });
    setState(campaignId, { ...getState(campaignId), round: 3 });
    expect(await call(gm, 'initiative.start', { beforeStart: true })).toEqual({ ok: false, error: 'Combat has started already' });
    expect(getState(campaignId)).toMatchObject({ active: true, round: 3 });
    expect(await call(gm, 'initiative.start')).toEqual({ ok: true });
    expect(getState(campaignId).round).toBe(1);
  });

  it('leaves the encounter open where nobody came into the order', async () => {
    await look();
    const broken = jest.spyOn(rolls, 'addCombatants').mockRejectedValue(new Error('down'));
    const started = await call(gm, 'encounter.start', { mapId, tokenIds: ['brann', 'goblin'] }).finally(() => broken.mockRestore());
    await settled();
    expect(started).toMatchObject({ ok: true, added: [], rolls: [], asked: [], failed: [{ step: 'add', tokenIds: ['brann', 'goblin'] }] });
    expect(closed()).toEqual([]);
    expect(asks(player)).toEqual([]);
    expect(await call(gm, 'encounter.start', { mapId, tokenIds: ['brann', 'goblin'] })).toMatchObject({ added: ['brann', 'goblin'], failed: [] });
    expect(closed()).toEqual(['started']);
  });

  it('adds nobody to a fight that began while the creatures were shown', async () => {
    await place(brann(), isra(), goblin({ visible: false }));
    await addCombatants(server.io, dm(), { tokenIds: ['isra'], mapId });
    const held = await holdMap();
    const starting = call(gm, 'encounter.start', { mapId, tokenIds: ['goblin'], show: ['goblin'] });
    await until('the token waits to be shown', () => writersWaitingFor(mapId) > 0);
    // As Start combat leaves it: the start itself may write to the map held here.
    setState(campaignId, { ...getState(campaignId), active: true, round: 1, currentTokenId: 'isra' });
    held();
    expect(await starting).toMatchObject({ ok: true, shown: ['goblin'], added: [], rolls: [], failed: [{ step: 'add', tokenIds: ['goblin'], error: 'Combat has started already' }] });
    expect(getState(campaignId).combatants.map((c) => c.tokenId)).toEqual(['isra']);
  });

  it('lets a value stand that the DM gave while the group was rolled', async () => {
    await place(brann(), goblin(), goblin({ id: 'second', position: { x: 7, y: 5 } }));
    const held = await holdMap();
    const starting = call(gm, 'encounter.start', { mapId, tokenIds: ['goblin', 'second'] });
    await until('the dice wait to be stored', () => writersWaitingFor(mapId) > 0);
    const state = getState(campaignId);
    state.combatants.find((c) => c.tokenId === 'goblin')!.initiative = 99;
    setState(campaignId, state);
    held();
    expect((await starting).rolls!.map((r) => r.tokenIds)).toEqual([['second']]);
    expect(getState(campaignId).combatants.find((c) => c.tokenId === 'goblin')!.initiative).toBe(99);
    expect(readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === 'goblin')!.initiative).toBe(99);
  });

  it('says so where a creature stays under the fog', async () => {
    await place(brann(), goblin({ visible: false }));
    await set({ fogEnabled: true, fogData: toJson({ fogCols: 20, fogRows: 10, cellPx: 50, revealed: new Array(200).fill(false) }) });
    expect((await call(gm, 'encounter.start', { mapId, tokenIds: ['goblin'], show: ['goblin'] })).failed).toEqual([{ step: 'show', tokenIds: ['goblin'], error: expect.stringContaining('fog') }]);
  });

  it('rolls nobody a second time', async () => {
    await call(gm, 'encounter.start', { mapId, tokenIds: ['goblin'] });
    const value = getState(campaignId).combatants[0].initiative;
    expect(await call(gm, 'encounter.start', { mapId, tokenIds: ['goblin', 'brann'] })).toMatchObject({ added: ['brann'], rolls: [], asked: ['brann'] });
    expect(getState(campaignId).combatants.find((c) => c.tokenId === 'goblin')!.initiative).toBe(value);
  });

  it('refuses before anything is done', async () => {
    const start = (payload: object) => call(gm, 'encounter.start', payload);
    expect(await start({ mapId: otherMapId, tokenIds: ['goblin'] })).toMatchObject({ ok: false });
    expect(await start({ mapId, tokenIds: ['gone'] })).toMatchObject({ ok: false });
    expect(await start({ mapId, tokenIds: [] })).toMatchObject({ ok: false });
    expect(await start({ mapId, tokenIds: ['brann'], show: ['goblin'] })).toEqual({ ok: false, error: 'show names a creature that does not join' });
    expect(getState(campaignId).combatants).toEqual([]);
    await addCombatants(server.io, dm(), { tokenIds: ['brann'], mapId });
    await startCombat(server.io, dm());
    expect(await start({ mapId, tokenIds: ['goblin'] })).toEqual({ ok: false, error: 'Combat has started already' });
  });

  it('refuses a player and a spectator with one answer, and sends them nothing', async () => {
    await look();
    for (const socket of [player, spec]) {
      const no = { ok: false, error: 'Only the DM can do that with an encounter' };
      expect(await call(socket, 'encounter.start', { mapId, tokenIds: ['goblin'] })).toEqual(no);
      expect(await call(socket, 'encounter.start', 'nonsense')).toEqual(no);
      expect(await call(socket, 'encounter.dismiss', { encounterId: spotted()[0].encounterId })).toEqual(no);
      expect(await call(socket, 'encounter.reset')).toEqual(no);
      expect(await call(socket, 'initiative.ask.all')).toEqual(no);
      expect(heard.get(socket)).toEqual([]);
    }
    expect(closed()).toEqual([]);
    expect(await resetEncounters(server.io, { ...dm(), role: 'PLAYER' })).toMatchObject({ ok: false });
  });
});

describe('initiative asked of the players', () => {
  const roll = (socket: ClientSocket, tokenId: string, extra: object = {}) => socket.emit('initiative.roll', { tokenId, mapId, ...extra });
  beforeEach(async () => {
    await place(brann(), isra(), goblin());
    await addCombatants(server.io, dm(), { tokenIds: ['brann', 'isra', 'goblin'], mapId });
    await settled();
  });

  it('asks each for their own alone, without an encounter, and names who nobody rolls for', async () => {
    expect(await call(gm, 'initiative.ask.all')).toEqual({ ok: true, asked: ['brann', 'isra'], unasked: ['goblin'] });
    await settled();
    expect(asks(player)).toEqual([['brann']]);
    expect(asks(other)).toEqual([['isra']]);
    expect(asks(spec)).toEqual([]);
    expect(of(spec, 'initiative.missing')).toEqual([]);
    expect(of(player, 'initiative.missing')).toEqual([]);
  });

  it('says to its player alone what each adds to the d20, the one from a stat block too, and nothing else of it', async () => {
    const of1 = (socket: ClientSocket) => of<InitiativeAsk>(socket, 'initiative.ask').map((a) => a.tokens);
    // Exhausted in secret: the die of a player's roll does not tell, and neither does this.
    await place(brann(), isra(), goblin({ controlledBy: playerId, statBlock: { senses: 'passive Perception 9', abilities: { dex: 13 } }, conditions: ['Exhaustion 1'], hiddenConditions: ['Exhaustion 1'] }));
    await call(gm, 'initiative.ask.all');
    await settled();
    expect(of1(player)).toEqual([[{ tokenId: 'brann', mapId, bonus: 2 }, { tokenId: 'goblin', mapId, bonus: 1 }]]);
    expect(of1(other)).toEqual([[{ tokenId: 'isra', mapId, bonus: 2 }]]);
    expect(of1(spec)).toEqual([]);
    // A typed total is taken as it is.
    roll(player, 'goblin', { typed: { total: 9 } });
    await until('rolled', () => getState(campaignId).combatants.some((c) => c.tokenId === 'goblin' && c.initiative === 9));
  });

  it('says it anew as an aura that adds to it starts and ends while they are asked', async () => {
    await call(gm, 'initiative.ask.all');
    await settled();
    const bonuses = (socket: ClientSocket) => of<InitiativeAsk>(socket, 'initiative.ask').map((a) => a.tokens.map((t) => t.bonus));
    const { id } = await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: otherCharId, effect: toJson({
      name: 'Quick company', source: { kind: 'area', name: 'Quick company', id: `aura:${mapId}:brann:0` }, modifiers: [{ kind: 'bonus', target: 'initiative', amount: 3 }],
    }) } });
    await sendEffectsState(server.io, campaignId);
    await settled();
    expect(bonuses(other)).toEqual([[2], [5]]);
    await prisma.activeEffect.delete({ where: { id } });
    await sendEffectsState(server.io, campaignId);
    await settled();
    expect(bonuses(other)).toEqual([[2], [5], [2]]);
    // Nobody else's card changed.
    expect(bonuses(player)).toEqual([[2]]);
  });

  it('closes with their own roll, real dice included, and with the DM\'s', async () => {
    await call(gm, 'initiative.ask.all');
    roll(player, 'brann', { typed: { total: 17 } });
    await until('the first has rolled', () => asks(player).length === 2);
    expect(asks(player)).toEqual([['brann'], []]);
    gm.emit('initiative.set', { tokenId: 'isra', mapId, value: 12 });
    await until('the second has a value', () => asks(other).length === 2);
    expect(asks(other)).toEqual([['isra'], []]);
    await settled();
    expect(missing()).toEqual([['brann', 'isra'], ['isra'], []]);
    expect(getState(campaignId).combatants.find((c) => c.tokenId === 'brann')!.initiative).toBe(17);
  });

  it.each<[string, () => Promise<unknown>]>([['the fight starts', () => startCombat(server.io, dm())], ['it is called off', () => endCombat(server.io, dm())]])('closes when %s', async (_when, act) => {
    await call(gm, 'initiative.ask.all');
    await act();
    await settled();
    expect(asks(player)).toEqual([['brann'], []]);
    expect(missing()).toEqual([['brann', 'isra'], []]);
  });

  it('comes again after a reconnect and a restart, while it is open', async () => {
    await call(gm, 'initiative.ask.all');
    await settled();
    // The stored fight, read as at a start.
    expect(await loadCombatStates()).toBeGreaterThan(0);
    const back = await join(playerId);
    back.emit('initiative.request_state');
    await until('asked again', () => asks(back).length === 1);
    expect(asks(back)).toEqual([['brann']]);
    roll(back, 'brann');
    await until('closed', () => asks(back).length === 2);
    back.emit('initiative.request_state');
    await until('answered', () => of(back, 'initiative.state').length >= 3);
    expect(asks(back)).toHaveLength(2);
    back.disconnect();
  });

  it('asks once more where the DM took a rolled value away', async () => {
    roll(player, 'brann');
    await until('rolled', () => getState(campaignId).combatants.some((c) => c.tokenId === 'brann' && c.initiative !== null));
    gm.emit('initiative.set', { tokenId: 'brann', mapId, value: null });
    await until('cleared', () => getState(campaignId).combatants.some((c) => c.tokenId === 'brann' && c.initiative === null));
    await settled();
    await call(gm, 'initiative.ask.all');
    await settled();
    expect(asks(player)).toEqual([['brann']]);
    roll(player, 'brann');
    await until('rolled again', () => asks(player).length === 2);
  });

  it('leaves a roll under way its one throw, asked for meanwhile or not', async () => {
    const held = await holdMap();
    roll(player, 'brann');
    await until('the roll waits to be stored', () => writersWaitingFor(mapId) > 0);
    await call(gm, 'initiative.ask.all');
    roll(player, 'brann');
    await until('the second is refused', () => of(player, 'error').length === 1);
    held();
    await until('the first has landed', () => getState(campaignId).combatants.some((c) => c.tokenId === 'brann' && c.initiative !== null));
    await settled();
    expect(of<{ message: string }>(player, 'error')[0].message).toMatch(/^You have rolled initiative for this fight already/);
    expect(await prisma.diceRoll.count({ where: { campaignId, kind: 'initiative', userId: playerId, rolledAt: { gte: began } } })).toBe(1);
    expect(asks(player)).toEqual([]);
  });

  it.each([['on screen', {}], ['with real dice', { typed: { total: 12 } }]])('refuses a roll %s over a value the DM gave', async (_how, extra) => {
    gm.emit('initiative.set', { tokenId: 'brann', mapId, value: 5 });
    await until('it has a value', () => getState(campaignId).combatants.some((c) => c.initiative === 5));
    roll(player, 'brann', extra);
    await until('refused', () => of(player, 'error').length === 1);
    expect(getState(campaignId).combatants.find((c) => c.tokenId === 'brann')!.initiative).toBe(5);
  });

  it('does not name to a player their own creature the DM hides', async () => {
    await place(brann({ visible: false }), isra(), goblin());
    expect(await call(gm, 'initiative.ask.all')).toEqual({ ok: true, asked: ['isra'], unasked: ['brann', 'goblin'] });
    await settled();
    expect(asks(player)).toEqual([]);
  });

  it('refuses once the fight runs, and with nobody in the order', async () => {
    await startCombat(server.io, dm());
    expect(await call(gm, 'initiative.ask.all')).toEqual({ ok: false, error: 'Combat has started already' });
    await endCombat(server.io, dm());
    expect(await call(gm, 'initiative.ask.all')).toMatchObject({ ok: false });
  });
});
