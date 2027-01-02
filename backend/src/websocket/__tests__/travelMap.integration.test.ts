// Added for Mistwarden on 2027-01-01.
/**
 * The journey on a travel map over the real routes and sockets (routes/mapTravel.ts, services/travelMap.ts): the route checked, what comes
 * on the way, the day's march and its food, the night, the fog round hidden places, the fight's scene and the way back, and the last walk taken
 * back. What a player may hear of it is checked in roleLeakSweep.integration.test.ts.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import { Client } from 'pg';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { cleanupCampaigns, cleanupUsers, createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import * as effectClock from '../../services/effectClock';
import * as libraryTables from '../../services/libraryTables';
import { readTokens, toJson } from '../../utils/prisma-json';
import { afflictionById, afflictionEffect, startState } from '../../utils/afflictions';
import { WalkWrites } from '../../services/travelUndo';
import { litFromGear, withGearLight } from '../../utils/tokenSenses';
import type { MapTravel } from '../../utils/travelMap';
import type { FogState } from '../../types/walls';
import type { Token } from '../shared';

jest.setTimeout(60000);

const app = createTestApp();
type Who = 'gm' | 'alice';
const WHO: Who[] = ['gm', 'alice'];
const ids = {} as Record<Who, string>;
const agents = {} as Record<Who, ReturnType<typeof request.agent>>;
let server: WsTestServer, socket: ClientSocket;
let campaignId: string, otherId: string, valley: string, pond: string, template: string, foreign: string, aldra: string, brin: string, mira: string;
/** Somebody else at the table: writes of its own connection, which no walk can take for its own. */
let other: Client;
const heard: Array<[string, unknown]> = [];

type Body = Record<string, unknown>;
const sheet = (more: Body = {}) => ({
  characterName: 'Aldra', class: 'Fighter', level: 3, race: 'Human', proficiencyBonus: 2, armorClass: 12,
  stats: Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((a) => [a, { score: 10, modifier: 0 }])),
  hp: { maximum: 30, current: 30, temporary: 0 }, deathSaves: { successes: 0, failures: 0 }, ...more,
});
const MORNING = { day: 100, minute: 480 };
const SIDE = 60;
const START = { x: 5, y: 30 };
const token = (id: string, more: Partial<Token>): Token => ({ id, name: id, imageUrl: '', position: START, size: { width: 1, height: 1 }, layer: 'token', rotation: 0, conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'object', hp: null, ...more });
/** A quarter mile to the square: 12 squares an hour, 96 a day. */
const PLACE = { x: 29, y: 30 };
const valleyTokens = () => [token('party', { party: true, type: 'player' }), token('castle', { position: PLACE, visible: false, sceneId: pond }), token('stones', { position: { x: 15, y: 33 }, visible: false, hiddenGround: 2 })];
const fogState = (): FogState => ({ fogCols: SIDE, fogRows: SIDE, cellPx: 50, revealed: new Array(SIDE * SIDE).fill(false) });

/** East along the row from where they stand, or back and forth where it must be longer than the map. */
const east = (cells: number, from = START, hard = false) => Array.from({ length: cells + 1 }, (_, i) => ({ x: from.x + i, y: from.y, ...(hard && { hard: true }) }));
const winding = (cells: number) => Array.from({ length: cells + 1 }, (_, i) => { const row = Math.floor(i / 50), at = i % 50; return { x: START.x + (row % 2 ? 49 - at : at), y: START.y + row }; });
const url = (rest = '', map = valley) => `/api/campaigns/${campaignId}/maps/${map}/travel${rest}`;
const day = (more: Body = {}): Body => ({ characterIds: [aldra], pace: 'normal', hours: 8, perCharacter: { pounds: 1, gallons: 1 }, passTime: true, dayId: randomUUID(), ...more });
const walk = (route: unknown, more: Body = {}) => agents.gm.post(url()).send(day({ route, ...more }));
const undo = () => agents.gm.post(url('/undo')).send({});
const scene = (body: Body) => agents.gm.post(url('/scene')).send({ characterIds: [aldra], ...body });
const setCurrent = (id: string) => agents.gm.put(`/api/campaigns/${campaignId}/maps/${id}/set-current`).send({});

const mapRow = (id = valley) => prisma.map.findUniqueOrThrow({ where: { id } });
const travel = async () => (await mapRow()).travel as unknown as MapTravel;
const partyAt = async () => readTokens((await mapRow()).tokens).find((t) => t.party)!.position;
const calendar = async () => (await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } })).calendar;
const stored = async (id = aldra) => (await prisma.character.findUniqueOrThrow({ where: { id } })).data as Body;
const sentTo = async (who: Who, id = valley) => (await agents[who].get(`/api/campaigns/${campaignId}/maps/${id}`)).body.map;
const openAt = async (x: number, y: number) => ((await mapRow()).fogData as unknown as FogState).revealed[(SIDE - 1 - y) * SIDE + x];
const table = (rows: object[], die = 'd6') => prisma.campaignTable.create({ data: { campaignId, name: 'Random encounters', die, rows: toJson(rows) } });
const WOLVES = { from: 1, to: 6, text: 'Wolves', gives: { creatures: [{ name: 'Wolf', count: 2 }] } };

/** All of it, as the database holds it: for what must stay untouched. */
const everything = async () => JSON.stringify([
  await prisma.map.findMany({ where: { campaignId }, orderBy: { id: 'asc' }, select: { id: true, tokens: true, fogData: true, travel: true, travelFrom: true } }),
  await prisma.character.findMany({ where: { campaignId }, orderBy: { id: 'asc' }, select: { id: true, data: true } }), await calendar(),
  await prisma.$queryRaw`SELECT to_jsonb(t) AS row FROM "ActiveEffect" t WHERE "campaignId" = ${campaignId} ORDER BY id`,
  await prisma.timeClock.findMany({ where: { campaignId }, orderBy: { key: 'asc' } }),
]);

beforeAll(async () => {
  const run = randomUUID().slice(0, 8);
  for (const who of WHO) ids[who] = (await createTestUser({ email: `travelmap-${who}-${run}@test.mistwarden.local`, displayName: `Valley ${who}` })).id;
  const campaign = async (name: string) => (await prisma.campaign.create({ data: { name, ownerId: ids.gm, vibeSettings: {}, status: 'ACTIVE', gameSystem: 'FIFTH_EDITION' } })).id;
  campaignId = await campaign(`Valley ${run}`);
  otherId = await campaign(`Elsewhere ${run}`);
  const character = async (name: string) => (await prisma.character.create({ data: { userId: ids.alice, campaignId, name, gameSystem: 'FIFTH_EDITION', data: toJson(sheet()) } })).id;
  aldra = await character('Aldra');
  brin = await character('Brin');
  // The DM's own sheet: an NPC's.
  mira = (await prisma.character.create({ data: { userId: ids.gm, campaignId, name: 'Mira Vane', npc: true, gameSystem: 'FIFTH_EDITION', data: toJson(sheet({ characterName: 'Mira Vane' })) } })).id;
  other = new Client({ connectionString: process.env.DATABASE_URL });
  await other.connect();
  await prisma.campaignMembership.createMany({ data: [
    { userId: ids.gm, campaignId, role: 'GM', characterIds: [mira] }, { userId: ids.gm, campaignId: otherId, role: 'GM', characterIds: [] },
    { userId: ids.alice, campaignId, role: 'PLAYER', characterIds: [aldra, brin] },
  ] });
  const map = async (name: string, more: object = {}, inside = campaignId) => (await prisma.map.create({ data: { campaignId: inside, name, imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none', width: 20, height: 20, gridSize: 50, annotations: [], tokens: [], ...more } })).id;
  pond = await map('Pond');
  template = await map('Clearing', { isTemplate: true });
  foreign = await map('Far scene', {}, otherId);
  valley = await map('Valley', { width: SIDE, height: SIDE, feetPerSquare: 1320 });
  server = await createWsTestServer();
  for (const who of WHO) {
    agents[who] = request.agent(app);
    expect((await agents[who].post('/api/auth/login').send({ email: (await prisma.user.findUniqueOrThrow({ where: { id: ids[who] } })).email, password: TEST_PASSWORD })).status).toBe(200);
  }
  socket = await server.connectAndAuth(await server.loginAs(ids.gm), campaignId);
  socket.onAny((event: string, payload: unknown) => heard.push([event, payload]));
});

beforeEach(async () => {
  await prisma.travelWalk.deleteMany({ where: { campaignId } });
  await prisma.campaignTable.deleteMany({ where: { campaignId } });
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.timeClock.deleteMany({ where: { campaignId } });
  await prisma.map.deleteMany({ where: { campaignId, id: { notIn: [valley, pond, template] }, isTemplate: false } });
  heard.length = 0;
  for (const id of [aldra, brin, mira]) await prisma.character.update({ where: { id }, data: { data: toJson(sheet()) } });
  await prisma.map.update({ where: { id: valley }, data: { tokens: toJson(valleyTokens()), travel: Prisma.DbNull, fogEnabled: true, fogData: toJson(fogState()) } });
  await prisma.map.update({ where: { id: pond }, data: { tokens: [], travelFrom: Prisma.DbNull } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: valley, calendar: toJson(MORNING), automation: { effects: 'auto' } } });
});

afterAll(async () => {
  socket?.disconnect();
  await other?.end();
  await server?.close();
  await prisma.campaign.updateMany({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await cleanupCampaigns([campaignId, otherId]);
  await cleanupUsers(Object.values(ids));
});

describe('who may', () => {
  it('is the DM alone, on every route', async () => {
    const before = await everything();
    for (const [path, body] of [['', day({ route: east(4) })], ['/undo', {}], ['/scene', { sceneId: pond, characterIds: [aldra] }]] as const) {
      const res = await agents.alice.post(url(path)).send(body);
      expect([path, res.status]).toEqual([path, 403]);
    }
    expect(await everything()).toBe(before);
  });
});

describe('the route', () => {
  it.each([
    ['a gap', [START, { x: 7, y: 30 }]], ['another start', east(4, { x: 6, y: 30 })], ['a way off the map', [{ x: 5, y: 30 }, { x: 4, y: 30 }, { x: 3, y: 30 }, { x: 2, y: 30 }, { x: 1, y: 30 }, { x: 0, y: 30 }, { x: -1, y: 30 }]], ['a single cell', [START]],
  ])('with %s is refused and nothing moves', async (_what, route) => {
    const before = await everything();
    expect((await walk(route)).status).toBe(400);
    expect(await everything()).toBe(before);
  });
  it('needs a travel map with a party on it, of this campaign', async () => {
    expect((await agents.gm.post(url('', pond)).send(day({ route: east(2) }))).status).toBe(400);
    expect((await agents.gm.post(url('', foreign)).send(day({ route: east(2) }))).status).toBe(404);
    await prisma.map.update({ where: { id: valley }, data: { tokens: [] } });
    expect((await walk(east(2))).status).toBe(400);
  });
});

describe('a walk', () => {
  it('moves the party, writes trail, day and time, and arrives at the place', async () => {
    const res = await walk(east(24));
    expect(res.body).toMatchObject({ miles: 6, timePassed: true, mode: 'auto', characters: [{ characterId: aldra, status: 'applied', food: { daysWithoutFood: 0 } }] });
    expect(await partyAt()).toEqual(PLACE);
    expect(await calendar()).toEqual({ day: 100, minute: 600 });
    expect(await sentTo('gm')).toMatchObject({ travel: { trail: east(24), stop: { placeTokenId: 'castle' }, today: { hours: 2, miles: 6, began: MORNING }, canTakeBack: true } });
    expect((await travel()).route).toBeUndefined();
  });
  it('takes twice as long over difficult ground', async () => {
    await walk(east(12, START, true));
    expect(await calendar()).toEqual({ day: 100, minute: 600 });
  });
  it('ends with the day\'s march, the way ahead kept', async () => {
    const route = winding(120);
    await walk(route);
    expect(await partyAt()).toEqual(route[96]);
    expect(await travel()).toMatchObject({ stop: { night: true, why: 'day' }, route: route.slice(96), today: { hours: 8, miles: 24 } });
    expect(await calendar()).toEqual({ day: 100, minute: 960 });
  });
  it('lets no time pass where the DM does not ask for it', async () => {
    expect((await walk(east(12), { passTime: false })).body.timePassed).toBe(false);
    expect(await calendar()).toEqual(MORNING);
    expect((await travel()).today!.hours).toBeCloseTo(1);
  });
  it('sent twice under one dayId is one day, at once or later', async () => {
    const body = day({ route: east(12) });
    const both = await Promise.all([agents.gm.post(url()).send(body), agents.gm.post(url()).send(body)]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    const after = await everything();
    const third = await agents.gm.post(url()).send(body);
    expect(third.body).toMatchObject({ miles: 3, timePassed: true, characters: [{ status: 'already-applied' }] });
    expect(await everything()).toBe(after);
    expect(await partyAt()).toEqual({ x: 17, y: 30 });
  });
  it('is one at a time: the second of two sets out from where the party no longer is', async () => {
    const both = await Promise.all([walk(east(12)), walk(east(12))]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 400]);
    expect((await travel()).trail).toHaveLength(13);
  });
  it('passes its time in every mode of the effects, and a later confirm passes none', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'suggest' } } });
    const body = day({ route: east(12), perCharacter: { pounds: 0, gallons: 0 } });
    const res = await agents.gm.post(url()).send(body);
    expect(res.body).toMatchObject({ timePassed: true, characters: [{ status: 'waiting' }] });
    expect(await calendar()).toEqual({ day: 100, minute: 540 });
    const { after } = res.body.characters[0];
    const confirmed = await agents.gm.post(`/api/campaigns/${campaignId}/travel/confirm`).send({ dayId: body.dayId, characters: [{ characterId: aldra, ...after }], passTime: true, hours: 1, pace: 'normal' });
    expect(confirmed.body).toMatchObject({ timePassed: true, characters: [{ status: 'applied' }] });
    expect(await calendar()).toEqual({ day: 100, minute: 540 });
    expect((await undo()).status).toBe(409);
  });
});

describe('the day', () => {
  it('has its food and water once, however often they set out', async () => {
    await walk(east(12), { perCharacter: { pounds: 0, gallons: 1 } });
    expect((await stored()).daysWithoutFood).toBe(1);
    const second = await walk(east(12, { x: 17, y: 30 }), { characterIds: [aldra, brin], perCharacter: { pounds: 0, gallons: 1 } });
    expect((await stored()).daysWithoutFood).toBe(1);
    // Who joined them on the way has not eaten yet.
    expect((await stored(brin)).daysWithoutFood).toBe(1);
    expect(second.body.characters[0]).toMatchObject({ food: null, water: null });
    await prisma.campaign.update({ where: { id: campaignId }, data: { calendar: toJson({ day: 101, minute: 480 }) } });
    await walk(east(5, { x: 29, y: 30 }), { perCharacter: { pounds: 0, gallons: 1 } });
    expect((await stored()).daysWithoutFood).toBe(2);
    expect((await travel()).today).toMatchObject({ miles: 1.25, began: { day: 101, minute: 480 } });
  });
  it('asks the saves of a forced march for the hours of the whole day, each once', async () => {
    const route = winding(130);
    await walk(route);
    const on = await walk(route.slice(96), { hours: 2 });
    expect(on.body.characters[0].saves).toMatchObject([{ for: 'march', hour: 9, dc: 11 }, { for: 'march', hour: 10, dc: 12 }]);
    expect(await travel()).toMatchObject({ stop: { night: true, why: 'forced' } });
    expect((await travel()).today!.hours).toBeCloseTo(10);
  });
  it('goes on with what is left of it', async () => {
    await walk(east(24));
    // Three hours named with two behind them: the three are walked, as the day window says of the way ahead.
    const north = Array.from({ length: 30 }, (_, i) => ({ x: PLACE.x, y: PLACE.y + i }));
    await walk(north, { hours: 3 });
    expect((await travel()).today!.hours).toBeCloseTo(2 + 29 / 12);
    const south = Array.from({ length: 59 }, (_, i) => ({ x: PLACE.x, y: PLACE.y + 29 - i }));
    await walk([...south, ...Array.from({ length: 20 }, (_, i) => ({ x: PLACE.x + 1 + i, y: PLACE.y - 29 }))]);
    expect((await travel()).today!.hours).toBeCloseTo(8);
  });
  it('is over at eight hours: nobody walks, and night falls', async () => {
    const route = winding(120);
    await walk(route.slice(0, 97));
    const res = await walk(route.slice(96));
    expect(res.body).toMatchObject({ miles: 0, characters: [] });
    expect(await partyAt()).toEqual(route[96]);
    expect(await travel()).toMatchObject({ stop: { night: true, why: 'day' }, route: route.slice(96) });
  });
  it('marks the nights on the trail, for the players too, and takes one back with its walk', async () => {
    const route = winding(200);
    await walk(route);
    expect((await travel()).nights).toBeUndefined();
    await walk(route.slice(96), { rest: 'long' });
    const first = { ...route[96], day: 100 };
    for (const who of WHO) expect((await sentTo(who)).travel.nights).toEqual([first]);
    await undo();
    expect((await travel()).nights).toBeUndefined();
    await walk(route.slice(96), { rest: 'long' });
    // The second night through the rest window: the day is a new one, and no walk was asked to rest.
    await prisma.campaign.update({ where: { id: campaignId }, data: { calendar: toJson({ day: 102, minute: 480 }) } });
    await walk(route.slice(192));
    expect((await travel()).nights).toEqual([first, { ...route[192], day: 101 }]);
  });
  it('counts the night they stopped for only where they stopped: dragged on by hand the day is still over', async () => {
    const route = winding(150);
    await walk(route);
    const moved = { x: route[96]!.x, y: route[96]!.y + 3 };
    await agents.gm.put(`/api/campaigns/${campaignId}/maps/${valley}/tokens/party`).send({ position: moved });
    expect((await sentTo('gm')).travel.stop).toBeNull();
    const on = east(5, moved);
    expect((await walk(on)).body).toMatchObject({ miles: 0 });
    expect(await partyAt()).toEqual(moved);
    // The night has fallen where they stand now, and the DM's card is told.
    expect((await sentTo('gm')).travel).toMatchObject({ stop: { night: true }, route: on });
    expect((await travel()).trail.at(-1)).toEqual(moved);
  });
  it('begins anew after a long rest, at eight the next morning', async () => {
    const route = winding(120);
    await walk(route);
    const res = await walk(route.slice(96), { rest: 'long', perCharacter: { pounds: 0, gallons: 1 } });
    expect(res.body.characters[0].saves).toEqual([]);
    expect((await stored()).daysWithoutFood).toBe(1);
    expect(await travel()).toMatchObject({ today: { miles: 6, began: { day: 101, minute: 480 } }, stop: null });
    expect(await calendar()).toEqual({ day: 101, minute: 600 });
  });
});

describe('an encounter', () => {
  it('is rolled before they walk and stops them on the way, hidden creatures and all', async () => {
    await table([WOLVES]);
    await walk(winding(96));
    const now = await travel();
    expect(now.stop).toMatchObject({ encounter: { name: 'Wolves', table: 'Random encounters', creatures: [{ name: 'Wolf', count: 2 }] } });
    expect(now.trail.length).toBeGreaterThan(1);
    expect(now.trail.length).toBeLessThanOrEqual(49);
    expect(now.route![0]).toEqual(now.trail.at(-1));
    expect(await calendar()).toEqual({ day: 100, minute: 480 + Math.round(now.today!.hours * 12) * 5 });
  });
  it('lets them walk on where the row says nothing comes, one roll for each four hours', async () => {
    const roll = jest.spyOn(libraryTables, 'rollForGm');
    await table([{ from: 1, to: 6, text: 'No encounter' }]);
    await walk(winding(96));
    expect((await travel()).stop).toBeNull();
    expect(roll).toHaveBeenCalledTimes(2);
    roll.mockRestore();
  });
  it('comes once in four hours begun, not again on going on', async () => {
    await table([WOLVES]);
    await walk(winding(40));
    const { route, today } = await travel();
    await walk(route);
    expect((await travel()).stop).toBeNull();
    expect((await travel()).today!.hours).toBeGreaterThan(today!.hours);
  });
});

describe('the fog', () => {
  it('opens round the trail and stays shut round a hidden place until it is shown', async () => {
    await walk(east(12));
    // The strip draws in toward the stones, a square for three of the way.
    expect([await openAt(10, 30), await openAt(6, 27), await openAt(10, 27), await openAt(10, 40)]).toEqual([true, true, false, false]);
    // Two squares round the stones at (15, 33).
    for (const [x, y] of [[15, 33], [14, 32], [15, 31], [17, 33]]) expect([x, y, await openAt(x!, y!)]).toEqual([x, y, false]);
    await agents.gm.put(`/api/campaigns/${campaignId}/maps/${valley}/tokens/stones`).send({ visible: true });
    for (const [x, y] of [[15, 33], [14, 32], [15, 31], [17, 33]]) expect([x, y, await openAt(x!, y!)]).toEqual([x, y, true]);
  });
  it('opens the ground of a place on the way that is shown after a night before it', async () => {
    const mill = token('mill', { position: { x: 20, y: 30 }, visible: false, hiddenGround: 2 });
    await prisma.map.update({ where: { id: valley }, data: { tokens: toJson([token('party', { party: true, type: 'player' }), mill]) } });
    await walk(east(24), { hours: 1 });
    expect(await partyAt()).toEqual({ x: 17, y: 30 });
    expect([await openAt(19, 30), await openAt(17, 32)]).toEqual([false, false]);
    await agents.gm.put(`/api/campaigns/${campaignId}/maps/${valley}/tokens/mill`).send({ visible: true });
    expect([await openAt(19, 30), await openAt(17, 32), await openAt(40, 30)]).toEqual([true, true, false]);
  });
  it('leaves no notch before a place they turned away from', async () => {
    const mill = token('mill', { position: { x: 24, y: 30 }, visible: false, hiddenGround: 1 });
    await prisma.map.update({ where: { id: valley }, data: { tokens: toJson([token('party', { party: true, type: 'player' }), mill]) } });
    await walk(east(24), { hours: 1 });
    expect(await openAt(17, 33)).toBe(false);
    await walk(Array.from({ length: 13 }, (_, i) => ({ x: 17, y: 30 - i })));
    await agents.gm.put(`/api/campaigns/${campaignId}/maps/${valley}/tokens/mill`).send({ visible: true });
    expect(await openAt(17, 33)).toBe(true);
  });
  it('never covers the party', async () => {
    await prisma.map.update({ where: { id: valley }, data: { tokens: toJson([...valleyTokens(), token('hut', { position: { x: 50, y: 50 } })]) } });
    expect((await sentTo('alice')).tokens.map((t: Token) => t.id)).toEqual(['party']);
  });
});

describe('the scene', () => {
  const creatures = [{ name: 'Wolf', count: 2 }];

  it('takes the characters in once and the creatures hidden; the table stays', async () => {
    await table([WOLVES]);
    await walk(east(24));
    const res = await scene({ sceneId: pond, characterIds: [aldra, brin], creatures });
    expect(res.status).toBe(200);
    expect(res.body.map).toMatchObject({ id: pond, travelFrom: { mapId: valley, name: 'Valley' } });
    const tokens = res.body.map.tokens as Token[];
    expect(tokens.filter((t) => t.characterId).map((t) => [t.characterId, t.visible, t.controlledBy])).toEqual([[aldra, true, ids.alice], [brin, true, ids.alice]]);
    expect(tokens.filter((t) => !t.characterId).map((t) => [t.name, t.visible])).toEqual([['Wolf 1', false], ['Wolf 2', false]]);
    expect(new Set(tokens.map((t) => `${t.position.x},${t.position.y}`)).size).toBe(4);
    expect((await travel()).lastSceneId).toBe(pond);
    expect((await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } })).currentMapId).toBe(valley);
    expect((await undo()).status).toBe(409);

    const again = await scene({ sceneId: pond, characterIds: [aldra, brin], creatures });
    expect(again.body.map.tokens).toHaveLength(4);
  });

  it('keeps a torch lit from the inventory the character\'s own', async () => {
    const lit = withGearLight({ ...token('aldra', { characterId: aldra, type: 'player', position: { x: 1, y: 1 } }), metadata: {} }, { brightRadius: 4, dimRadius: 8, color: '#ffcc88', enabled: true }, 'torch');
    await prisma.map.create({ data: { campaignId, name: 'Gate', imageUrl: '', baseLayerUrl: '', width: 9, height: 9, gridSize: 50, annotations: [], tokens: toJson([lit]) } });
    const res = await scene({ sceneId: pond });
    const there = readTokens((await mapRow(pond)).tokens).find((t) => t.characterId === aldra)!;
    expect(res.status).toBe(200);
    expect(litFromGear(there)).toBe(true);
    expect(there.metadata?.gearLight).toBe('torch');
  });
  it('made from a template is one scene, pressed twice at once', async () => {
    await walk(east(4));
    const both = await Promise.all([scene({ templateId: template, creatures }), scene({ templateId: template, creatures })]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    expect(both[0]!.body.map.id).toBe(both[1]!.body.map.id);
    expect(both[1]!.body.map).toMatchObject({ isTemplate: false });
    expect(both[1]!.body.map.tokens).toHaveLength(3);
    expect(readTokens((await mapRow(template)).tokens)).toEqual([]);
    // At the next stop a new one is made.
    await walk(east(4, { x: 9, y: 30 }));
    expect((await scene({ templateId: template, creatures })).body.map.id).not.toBe(both[0]!.body.map.id);
  });
  it('offers no town they only walked into for the next fight', async () => {
    await scene({ sceneId: pond });
    expect((await travel()).lastSceneId).toBeUndefined();
  });
  it('of another campaign is not found, and nothing is made where one is refused', async () => {
    const before = await everything();
    expect((await scene({ sceneId: foreign })).status).toBe(404);
    expect((await scene({ templateId: foreign })).status).toBe(404);
    expect((await scene({ templateId: pond })).status).toBe(409);
    expect((await scene({ sceneId: pond, templateId: template })).status).toBe(400);
    expect((await scene({ sceneId: pond, characterIds: [randomUUID()] })).status).toBe(400);
    expect((await scene({ sceneId: valley })).status).toBe(400);
    expect(await everything()).toBe(before);
  });
  it('marks the encounter fought once the table is back', async () => {
    await table([WOLVES]);
    const elsewhere = (await prisma.map.create({ data: { campaignId, name: 'Inn', imageUrl: '', baseLayerUrl: '', width: 9, height: 9, gridSize: 50, annotations: [], tokens: [] } })).id;
    await walk(east(24));
    await setCurrent(valley);
    expect((await travel()).stop!.encounter!.fought).toBeUndefined();
    await scene({ sceneId: pond, creatures });
    await setCurrent(pond);
    expect((await travel()).stop!.encounter!.fought).toBeUndefined();
    // From a map that is not the fight's, nothing was fought.
    await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: elsewhere } });
    await setCurrent(valley);
    expect((await travel()).stop!.encounter!.fought).toBeUndefined();
    await setCurrent(pond);
    await setCurrent(valley);
    expect((await travel()).stop).toMatchObject({ encounter: { name: 'Wolves', fought: true }, at: expect.objectContaining({ day: expect.any(Number) }) });
    expect((await sentTo('gm')).travel.canTakeBack).toBe(false);
  });
  it('deleted, is the place\'s no more and is offered no more', async () => {
    const made = (await scene({ templateId: template, creatures })).body.map.id as string;
    await prisma.map.update({ where: { id: valley }, data: { tokens: toJson(valleyTokens().map((t) => (t.id === 'castle' ? { ...t, sceneId: made } : t))) } });
    expect((await agents.gm.delete(`/api/campaigns/${campaignId}/maps/${made}`)).status).toBe(200);
    expect(readTokens((await mapRow()).tokens).find((t) => t.id === 'castle')!.sceneId).toBeNull();
    expect((await travel()).lastSceneId).toBeUndefined();
  });
});

describe('taking back', () => {
  const effect = (more: object = {}) => prisma.activeEffect.create({ data: { campaignId, targetCharacterId: aldra, remainingRounds: 100, effect: { name: 'Bless', duration: {}, modifiers: [] }, ...more } });

  it('puts all of it back: the party, the fog, the sheets, the clock and what the time ended', async () => {
    await effect();
    // A potion that still works, and one whose time is over on the way.
    await prisma.timeClock.createMany({ data: [{ campaignId, key: `potion:${aldra}`, minutes: 600, source: 'Potion' }, { campaignId, key: `potion:${brin}`, minutes: 30, source: 'Potion' }] });
    const before = await everything();
    await walk(east(24), { perCharacter: { pounds: 0, gallons: 0 }, announce: true });
    expect(await prisma.timeClock.findMany({ where: { campaignId } })).toMatchObject([{ key: `potion:${aldra}`, minutes: 480 }]);
    expect(await prisma.activeEffect.count({ where: { campaignId } })).toBe(0);
    expect((await undo()).status).toBe(200);
    const was = JSON.parse(before), is = JSON.parse(await everything());
    expect(is).toEqual(was);
    expect((await undo()).status).toBe(409);
  });
  it.each([1, 2])('gives every other effect its rounds back where the time passed %s of them by', async (spared) => {
    // A poison waits while its bearer is stone (services/afflictions.ts suspendedRows): the count names it, to leave it out.
    await prisma.character.update({ where: { id: brin }, data: { data: toJson(sheet({ conditions: ['Petrified'] })) } });
    const blood = afflictionById('assassins-blood')!;
    const poison = { remainingRounds: 7000, targetCharacterId: brin, effect: toJson(afflictionEffect(blood, startState(blood)).effect) };
    for (let i = 0; i < spared; i++) await effect(poison);
    await effect({ remainingRounds: 9000 });
    await effect({ remainingRounds: 8000 });
    const rounds = async () => (await prisma.activeEffect.findMany({ where: { campaignId }, orderBy: { remainingRounds: 'desc' } })).map((r) => r.remainingRounds);
    const before = JSON.parse(await everything());
    await walk(east(24));
    expect(await rounds()).toEqual([7800, 6800].flatMap((n, i) => (i === 0 ? [n, ...Array<number>(spared).fill(7000)] : [n])));
    expect((await undo()).status).toBe(200);
    expect(JSON.parse(await everything())).toEqual(before);
  });
  it('keeps the pace for the scene the walk leads to, and forgets it with the walk', async () => {
    const pace = async () => (await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { beforeFight: true } })).beforeFight;
    await walk(east(24), { pace: 'fast' });
    expect(await pace()).toMatchObject({ pace: { pace: 'fast' } });
    expect((await undo()).status).toBe(200);
    expect(await pace()).toBeNull();
  });
  it('takes the night before it back too', async () => {
    await walk(winding(120));
    await effect({ remainingRounds: null, effect: { name: 'Ward', duration: { until: 'long' }, modifiers: [] } });
    const before = JSON.parse(await everything());
    await walk(winding(120).slice(96), { rest: 'long' });
    expect((await undo()).status).toBe(200);
    const is = JSON.parse(await everything());
    const valleyOf = (all: typeof is) => all[0].find((m: { id: string }) => m.id === valley);
    // The walk before it is no longer kept, so that one cannot be taken back after it.
    expect(valleyOf(is).travel).toMatchObject({ canTakeBack: false });
    valleyOf(before).travel.canTakeBack = false;
    expect(is).toEqual(before);
    expect((await undo()).status).toBe(409);
  });
  it.each<[string, () => Promise<unknown>]>([
    ['a sheet was changed', () => prisma.character.update({ where: { id: aldra }, data: { data: toJson(sheet({ hp: { maximum: 30, current: 7, temporary: 0 } })) } })],
    ['time has passed', () => prisma.campaign.update({ where: { id: campaignId }, data: { calendar: toJson({ day: 100, minute: 700 }) } })],
    ['an effect was put on', () => effect()],
    ['the party was moved', () => prisma.map.update({ where: { id: valley }, data: { tokens: toJson(valleyTokens()) } })],
    ['the fog was painted', () => prisma.map.update({ where: { id: valley }, data: { fogData: toJson(fogState()) } })],
  ])('is refused where %s since, and changes nothing', async (_what, since) => {
    await walk(east(12));
    await since();
    const before = JSON.parse(await everything());
    expect((await undo()).status).toBe(409);
    const is = JSON.parse(await everything());
    const valleyOf = (all: typeof is) => all[0].find((m: { id: string }) => m.id === valley);
    expect(valleyOf(is).travel.canTakeBack).toBe(false);
    valleyOf(before).travel.canTakeBack = true;
    valleyOf(is).travel.canTakeBack = true;
    expect(is).toEqual(before);
  });
});

describe('the map itself', () => {
  const BASE = `/api/campaigns/`;
  const put = (path: string, body: object, who: Who = 'gm') => agents[who].put(`${BASE}${campaignId}/maps/${valley}${path}`).send(body);

  it('has one party at most, and only the DM says what a place opens', async () => {
    const at = `${BASE}${campaignId}/maps/${valley}/tokens`;
    expect((await agents.gm.post(at).send({ name: 'Second', position: { x: 1, y: 1 }, party: true })).status).toBe(400);
    expect((await put('/tokens/castle', { party: true })).status).toBe(400);
    expect((await put('/tokens/party', { party: true })).status).toBe(200);
    expect((await put('/tokens/castle', { sceneId: foreign })).status).toBe(400);
    expect((await put('/tokens/castle', { sceneId: template })).status).toBe(400);
    expect((await put('/tokens/castle', { hiddenGround: 4 })).status).toBe(400);
    expect((await put('/tokens/castle', { sceneId: null, hiddenGround: 3 })).status).toBe(200);
    expect(readTokens((await mapRow()).tokens).find((t) => t.id === 'castle')).toMatchObject({ sceneId: null, hiddenGround: 3 });
    await prisma.map.update({ where: { id: valley }, data: { tokens: toJson([...valleyTokens(), token('own', { type: 'player', controlledBy: ids.alice })]), fogEnabled: false } });
    for (const body of [{ party: true }, { sceneId: pond }, { hiddenGround: 1 }]) expect((await put('/tokens/own', body, 'alice')).status).toBe(403);
  });
  it('gets its party as it becomes a travel map, and the trail stays on the picture with the grid', async () => {
    await prisma.map.update({ where: { id: pond }, data: { tokens: toJson([token('hut', { size: { width: 2, height: 2 } })]), feetPerSquare: 5 } });
    const res = await agents.gm.put(`${BASE}${campaignId}/maps/${pond}`).send({ feetPerSquare: 1320 });
    expect((res.body.map.tokens as Token[]).map((t) => [t.name, t.party === true, t.size.width])).toEqual([['hut', false, 2], ['The party', true, 1]]);
    await agents.gm.put(`${BASE}${campaignId}/maps/${pond}`).send({ feetPerSquare: 5 });

    await walk(east(12));
    await prisma.map.update({ where: { id: valley }, data: { travel: toJson({ ...(await travel()), nights: [{ x: 17, y: 30, day: 100 }] }) } });
    await put('', { gridSize: 25, width: 2 * SIDE, height: 2 * SIDE, pictureWidth: SIDE * 50, pictureHeight: SIDE * 50 });
    const { trail, nights } = await travel();
    expect(trail).toHaveLength(13);
    expect(nights).toEqual([{ ...trail.at(-1), day: 100 }]);
    expect(Math.abs(trail[0]!.x - 2 * START.x)).toBeLessThanOrEqual(1);
    await put('', { gridSize: 50, width: SIDE, height: SIDE, pictureWidth: null, pictureHeight: null });
  });
});

describe('the DM\'s own sheets', () => {
  const placed = async (map: string) => readTokens((await mapRow(map)).tokens).find((t) => t.characterId === mira)!;
  const playersSee = async () => JSON.stringify([await sentTo('alice', pond), (await agents.alice.get(`/api/campaigns/${campaignId}`)).body, (await agents.alice.get(`/api/campaigns/${campaignId}/characters`)).body]);

  it('are named as an NPC\'s in the roster, to the DM alone', async () => {
    const marks = async (who: Who) => (await agents[who].get(`/api/campaigns/${campaignId}/characters`)).body.roster.flatMap((m: { characters: Array<{ name: string; npc?: boolean }> }) => m.characters.map((c) => [c.name, c.npc]));
    expect(await marks('gm')).toEqual(expect.arrayContaining([['Aldra', false], ['Brin', false], ['Mira Vane', true]]));
    expect((await marks('alice')).every(([, npc]: [string, unknown]) => npc === undefined)).toBe(true);
  });
  it('come into a scene hidden where they stood nowhere, so no player gets the token or the name', async () => {
    expect((await scene({ sceneId: pond, characterIds: [aldra, mira] })).status).toBe(200);
    expect(await placed(pond)).toMatchObject({ visible: false, type: 'npc' });
    await setCurrent(pond);
    const seen = await playersSee();
    for (const secret of ['Mira Vane', mira, (await placed(pond)).id]) expect(seen).not.toContain(secret);
  });
  it.each([[{ visible: false }], [{ nameHidden: true }], [{ obscured: true }]])('keep what the DM hid of a token that stood elsewhere: %j', async (hid) => {
    const yard = (await prisma.map.create({ data: { campaignId, name: 'Yard', imageUrl: '', baseLayerUrl: '', width: 9, height: 9, gridSize: 50, annotations: [], tokens: toJson([token('mira', { characterId: mira, type: 'npc', name: 'Mira Vane', position: { x: 1, y: 1 }, ...hid })]) } })).id;
    await scene({ sceneId: pond, characterIds: [mira] });
    expect(await placed(pond)).toMatchObject({ visible: true, type: 'npc', ...hid });
    await setCurrent(pond);
    expect(await playersSee()).not.toContain('Mira Vane');
    await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: valley } });
    await prisma.map.delete({ where: { id: yard } });
  });
});

describe('somebody else writes while they walk', () => {
  /** Runs once as the walk's hours pass: after its map and its sheets are written, before it is over. */
  const meanwhile = (work: () => Promise<unknown>) => {
    const real = effectClock.passTime;
    return jest.spyOn(effectClock, 'passTime').mockImplementationOnce(async (...args) => { await work(); return real(...args); });
  };
  const hp = async (id: string) => ((await stored(id)).hp as { current: number }).current;
  const hurt = (id: string) => other.query(`UPDATE "Character" SET data = jsonb_set(data, '{hp,current}', '7') WHERE id = $1`, [id]);

  it('to a sheet the walk wrote: it is not taken back, and the DM is told', async () => {
    const spy = meanwhile(() => hurt(aldra));
    await walk(east(12), { perCharacter: { pounds: 0, gallons: 0 } });
    spy.mockRestore();
    expect((await travel()).canTakeBack).toBe(false);
    expect((await undo()).status).toBe(409);
    expect(await hp(aldra)).toBe(7);
    expect(JSON.stringify(heard.filter(([e]) => e === 'effect.hook'))).toMatch(/cannot be taken back/);
  });
  it('an effect gone, or one the walk\'s hours ran on: neither is taken for the walk\'s', async () => {
    for (const sql of [`DELETE FROM "ActiveEffect" WHERE "campaignId" = $1`, `UPDATE "ActiveEffect" SET "remainingRounds" = 9000 WHERE "campaignId" = $1`]) {
      await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: aldra, remainingRounds: 5000, effect: { name: 'Ward', duration: {}, modifiers: [] } } });
      const real = effectClock.passTime;
      const spy = jest.spyOn(effectClock, 'passTime').mockImplementationOnce(async (...args) => { const ended = await real(...args); await other.query(sql, [campaignId]); return ended; });
      const at = await partyAt();
      await walk(east(4, at));
      spy.mockRestore();
      expect((await travel()).canTakeBack).toBe(false);
      await prisma.activeEffect.deleteMany({ where: { campaignId } });
    }
  });
  it('to a sheet the walk left alone: that change stays when the walk is taken back', async () => {
    const spy = meanwhile(() => hurt(brin));
    await walk(east(12));
    spy.mockRestore();
    expect((await undo()).status).toBe(200);
    expect(await hp(brin)).toBe(7);
    expect(await partyAt()).toEqual(START);
  });
  it('in the moment the walk is closed: that is not taken for the walk\'s either', async () => {
    await walk(east(4));
    const writes = new WalkWrites(campaignId, valley);
    await writes.run(async () => {
      await prisma.map.update({ where: { id: valley }, data: { travel: toJson(await travel()) } });
      await prisma.character.update({ where: { id: aldra }, data: { data: toJson(sheet({ level: 4 })) } });
    });
    const { calendar: now } = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { calendar: true } });
    const kept = await prisma.$transaction(async (tx) => {
      let meant = false;
      // Another's change lands just before the sheets are read for the hash of what the walk left.
      const late = new Proxy(tx, { get: (of, name) => (name !== '$queryRaw' ? Reflect.get(of, name) as unknown : async (sql: TemplateStringsArray, ...values: unknown[]) => {
        if (!meant && sql.join('').includes('FROM "Character"')) { meant = true; await hurt(aldra); }
        return of.$queryRaw(sql, ...values);
      }) });
      const undoing = await writes.undo(late, { was: now, left: now });
      expect(meant).toBe(true);
      return undoing;
    });
    expect(kept).toBeNull();
  });
  it('takes no lock in the other order than an effect does: the sheet, then its campaign', async () => {
    await walk(east(12));
    await other.query('BEGIN');
    await other.query(`SELECT id FROM "Character" WHERE id = $1 FOR UPDATE`, [aldra]);
    const taking = undo();
    const waits = taking.then((r) => r.status);
    await new Promise((r) => setTimeout(r, 400));
    // Its row names the campaign, whose key it locks.
    await other.query(`SELECT id FROM "Campaign" WHERE id = $1 FOR KEY SHARE`, [campaignId]);
    await other.query('COMMIT');
    expect(await waits).toBe(200);
  });
});

describe('a campaign of many maps', () => {
  /** What a walk asks of the database, and how much it is answered. */
  const costOfWalk = async () => {
    const from = await partyAt();
    const real = Client.prototype.query as unknown as (...args: unknown[]) => unknown;
    const answers: Array<Promise<string>> = [];
    const text = (r: { rows?: unknown } | undefined) => JSON.stringify(r?.rows ?? []);
    const spy = jest.spyOn(Client.prototype, 'query').mockImplementation(function (this: Client, ...args: unknown[]) {
      // The pool asks with a callback, a transaction's own client is awaited.
      const last = args[args.length - 1];
      if (typeof last === 'function') {
        answers.push(new Promise((resolve) => { args[args.length - 1] = (err: unknown, r: { rows?: unknown } | undefined) => { resolve(text(r)); (last as (...of: unknown[]) => void)(err, r); }; }));
        return real.apply(this, args);
      }
      const asked = real.apply(this, args);
      if (asked instanceof Promise) answers.push(asked.then((r: { rows?: unknown }) => text(r), () => ''));
      return asked;
    } as never);
    try {
      expect((await walk(east(4, from))).status).toBe(200);
    } finally { spy.mockRestore(); }
    const texts = (await Promise.all(answers)).join('');
    return { queries: answers.length, bytes: texts.length, texts };
  };

  it('is not read whole for a walk: only what the walk writes is kept', async () => {
    await costOfWalk();
    const few = await costOfWalk();
    expect(few.queries).toBeGreaterThan(20);
    const wall = Array.from({ length: 1400 }, (_, i) => ({ id: `w${i}`, x1: i, y1: 0, x2: i, y2: 40, type: 'wall' }));
    const crowd = Array.from({ length: 48 }, (_, i) => token(`t${i}`, { type: 'npc', position: { x: i % 20, y: 1 }, statBlock: { description: 'x'.repeat(1500) } }));
    await prisma.$executeRaw`INSERT INTO "Map" (id, "campaignId", name, "imageUrl", "baseLayerUrl", width, height, tokens, annotations, "wallSegments", "updatedAt")
      SELECT gen_random_uuid()::text, ${campaignId}, 'Scene ' || n, '', '', 20, 20, ${JSON.stringify(crowd)}::jsonb, '[]'::jsonb, ${JSON.stringify(wall)}::jsonb, now() FROM generate_series(1, 333) n`;
    const many = await costOfWalk();
    // Counted, not timed: about as many questions as in a campaign of three maps (work in the background may ask a few), and what comes back grows by a short line a map, no token and no wall of it.
    expect(many.queries - few.queries).toBeLessThan(50);
    expect(many.bytes - few.bytes).toBeLessThan(333 * 2000);
    expect(many.texts).not.toMatch(/xxxxxxxxxx|"w1399"/);
    const { undo: kept } = await prisma.travelWalk.findFirstOrThrow({ where: { campaignId, undo: { not: Prisma.DbNull } } });
    expect(Object.keys((kept as { after: object }).after).filter((key) => key.startsWith('map:')).every((key) => key.startsWith(`map:${valley}:`))).toBe(true);
  });
});

describe('what hangs on the scale and on a hidden place', () => {
  const edit = (body: object, map = pond) => agents.gm.put(`/api/campaigns/${campaignId}/maps/${map}`).send(body);

  it('back from miles to feet the party\'s token is gone, and sizes and lights are as they were', async () => {
    const light = { brightRadius: 4, dimRadius: 8, color: '#ffcc66', enabled: true };
    const ogre = token('ogre', { type: 'npc', size: { width: 2, height: 2 }, sightRadius: 12, light });
    await prisma.map.update({ where: { id: pond }, data: { tokens: toJson([ogre]), feetPerSquare: 5 } });
    await edit({ feetPerSquare: 1320 });
    await edit({ feetPerSquare: 2640 });
    expect(readTokens((await mapRow(pond)).tokens).filter((t) => t.party)).toHaveLength(1);
    await edit({ feetPerSquare: 5 });
    expect(readTokens((await mapRow(pond)).tokens)).toEqual([expect.objectContaining({ id: 'ogre', size: ogre.size, sightRadius: 12, light })]);
    expect((await mapRow(pond)).travel).toBeNull();
    // To another scale of feet they keep their feet.
    await edit({ feetPerSquare: 1320 });
    await edit({ feetPerSquare: 10 });
    expect(readTokens((await mapRow(pond)).tokens)[0]).toMatchObject({ size: { width: 1, height: 1 }, sightRadius: 6, light: { brightRadius: 2, dimRadius: 4 } });
    await edit({ feetPerSquare: 5 });
  });
  it('a character on a map turned from feet to miles keeps its sight and its light in a scene it is put into or taken to', async () => {
    const light = { brightRadius: 4, dimRadius: 8, color: '#ffcc66', enabled: true };
    const own = token('aldra', { type: 'player', characterId: aldra, sightRadius: 12, light });
    const { id: gate } = await prisma.map.create({ data: { campaignId, name: 'Gate', imageUrl: '', baseLayerUrl: '', width: 60, height: 60, gridSize: 50, annotations: [], tokens: toJson([own]) } });
    await edit({ feetPerSquare: 1320 }, gate);
    const there = async () => readTokens((await mapRow(pond)).tokens).find((t) => t.characterId === aldra);
    expect((await scene({ sceneId: pond })).status).toBe(200);
    expect(await there()).toMatchObject({ sightRadius: 12, light });
    await prisma.map.update({ where: { id: pond }, data: { tokens: [] } });
    expect((await agents.gm.post(`/api/campaigns/${campaignId}/maps/${gate}/tokens/move`).send({ tokenIds: ['aldra'], targetMapId: pond })).status).toBe(200);
    expect(await there()).toMatchObject({ sightRadius: 12, light });
  });
  it.each<[string, () => Promise<unknown>]>([
    ['deleted', () => agents.gm.delete(`/api/campaigns/${campaignId}/maps/${valley}/tokens/stones`)],
    ['moved away', () => agents.gm.put(`/api/campaigns/${campaignId}/maps/${valley}/tokens/stones`).send({ position: { x: 50, y: 50 } })],
    ['dragged away', async () => { const ack = { tokenId: 'stones', mapId: valley, x: 50, y: 50 }; socket.emit('token.move.start', ack); socket.emit('token.move.end', ack); await new Promise((r) => setTimeout(r, 500)); }],
    ['taken to another map', () => agents.gm.post(`/api/campaigns/${campaignId}/maps/${valley}/tokens/move`).send({ tokenIds: ['stones'], targetMapId: pond })],
  ])('a hidden place %s opens the ground it kept covered', async (_how, change) => {
    await walk(east(12));
    expect(await openAt(15, 32)).toBe(false);
    await change();
    expect(await openAt(15, 32)).toBe(true);
    expect(await openAt(10, 45)).toBe(false);
  });
});
