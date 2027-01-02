// Added for Mistwarden on 2027-01-02.
/**
 * What happened before a fight and counts in it, over the socket: who is on watch in a long rest (services/nightWatch.ts), the pace of
 * the last travel (services/travelPace.ts), and hostile creatures that come into sight while a fight runs (services/encounters.ts).
 * Two players sit at the table: what the DM is told of any of it reaches neither. So does roleLeakSweep.integration.test.ts.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Prisma } from '@prisma/client';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { cleanupCampaigns, cleanupUsers, createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { clearEncounters, lookForEncounters, type EncounterNear, type EncounterSpotted, type EncounterStarted } from '../../services/encounters';
import { addCombatants, endCombat, removeCombatant, startCombat } from '../../services/initiative';
import { passTime } from '../../services/effectClock';
import { ASLEEP } from '../../services/nightWatch';
import { potionDrunk } from '../../services/potions';
import { forgetTakenRests, offerRests } from '../../services/restOffers';
import { clearStealth } from '../../services/stealth';
import * as timePassing from '../../services/timePassing';
import * as dice from '../../utils/dice-parser';
import * as bindingConditions from '../../services/bindingConditions';
import { passReleased, releaseClock } from '../../services/calendar';
import * as travelDay from '../../services/travelDay';
import { applyTravel } from '../../services/travelDay';
import { backgroundWork } from '../../utils/backgroundWork';
import { toJson } from '../../utils/prisma-json';
import { clearState, getState, setState } from '../initiativeState';
import { changeCharacterHitPoints } from '../handlers/characters';

jest.setTimeout(30000);

interface Named { characterId: string; name: string }
interface NightView { restMinutes: number; restedMinutes: number; brokenMinutes: number; fought?: true; by?: { text: string; creatures?: Array<{ count: number; name: string }> }; awake: Named[]; asleep: Named[] }
type Answer = Record<string, unknown> & { ok: boolean; error?: string; night?: NightView; offered?: number } & Partial<EncounterStarted>;

const runId = randomUUID().slice(0, 8);
const app = createTestApp();
let server: WsTestServer;
let gmId: string, playerId: string, otherId: string, campaignId: string, mapId: string, roadId: string, brannId: string, israId: string;
let gm: ClientSocket, player: ClientSocket, other: ClientSocket;
const heard = new Map<ClientSocket, Array<[string, unknown]>>();

const call = (socket: ClientSocket, event: string, payload: unknown = {}) => socket.timeout(15000).emitWithAck(event, payload) as Promise<Answer>;
const of = <T>(socket: ClientSocket, event: string) => heard.get(socket)!.filter(([e]) => e === event).map(([, p]) => p as T);
const lines = (socket = gm) => of<{ text: string }>(socket, 'effect.hook').map((l) => l.text);
const dm = () => ({ campaignId, userId: gmId, role: 'GM' });
/** Everything sent before this has come: an answer follows what the same socket was sent. */
const settled = async () => {
  await backgroundWork.finished();
  await Promise.all([gm, player, other].map((s) => call(s, 'encounter.dismiss', { encounterId: 'none' })));
};
/** An event without an answer has done its work. */
async function until(holds: () => boolean) {
  const end = Date.now() + 5000;
  while (!holds() && Date.now() < end) await new Promise((resolve) => setTimeout(resolve, 10));
}
const SECRET = /^(encounter|rest\.(night|offer)|travel|effect\.hook|stealth|dice)/;
/** Neither player was sent a word of what the DM was told. */
const quiet = async () => { await settled(); for (const s of [player, other]) expect(heard.get(s)!.filter(([e]) => SECRET.test(e))).toEqual([]); };

const tok = (id: string, x: number, extra: Record<string, unknown> = {}) => ({
  id, name: id, imageUrl: '', position: { x, y: 5 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
  conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', disposition: 'hostile', ...extra,
});
const brann = (x = 2) => tok('brann', x, { controlledBy: playerId, characterId: brannId, type: 'player', disposition: null });
const isra = (x = 3) => tok('isra', x, { controlledBy: otherId, characterId: israId, type: 'player', disposition: null });
const goblin = (id = 'goblin', x = 6, extra: object = {}) => tok(id, x, { hp: { current: 7, max: 7, temp: 0 }, statBlock: { senses: 'passive Perception 9', abilities: { dexterity: 14, dex: 14 }, skills: { stealth: 6 } }, ...extra });
const DOOR = randomUUID();
const door = (type: string) => toJson([{ id: DOOR, x1: 500, y1: 0, x2: 500, y2: 500, type }]);
// Passive Perception 14.
const data = (name: string) => ({
  characterName: name, race: 'Human', class: 'Fighter', level: 1, armorClass: 12, proficiencyBonus: 2, hp: { current: 10, maximum: 10, temporary: 0 }, deathSaves: { successes: 0, failures: 0 }, conditions: [],
  stats: Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((a) => [a, a === 'wisdom' ? { score: 18, modifier: 4 } : { score: 10, modifier: 0 }])),
});
const set = (change: Prisma.MapUpdateInput) => prisma.map.update({ where: { id: mapId }, data: change });
const place = (...list: object[]) => set({ tokens: toJson(list) });
const campaign = (change: Prisma.CampaignUncheckedUpdateInput) => prisma.campaign.update({ where: { id: campaignId }, data: change });
const conditions = async (id: string) => ((await prisma.character.findUniqueOrThrow({ where: { id } })).data as { conditions?: string[] }).conditions ?? [];
const asleepOnSheet = async (id: string) => (await conditions(id)).includes('unconscious');
/** A user's own session over HTTP. */
async function signedIn(userId: string) {
  const agent = request.agent(app);
  await agent.post('/api/auth/login').send({ email: (await prisma.user.findUniqueOrThrow({ where: { id: userId } })).email, password: TEST_PASSWORD }).expect(200);
  return agent;
}
const kept = async () => (await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { beforeFight: true } })).beforeFight as { night?: { asleep: string[]; broken: number }; pace?: object } | null;
async function look(): Promise<EncounterSpotted | undefined> {
  const before = of(gm, 'encounter.spotted').length;
  await lookForEncounters(server.io, mapId);
  await settled();
  return of<EncounterSpotted>(gm, 'encounter.spotted').slice(before).at(-1);
}
async function fight(...tokenIds: string[]): Promise<void> {
  await addCombatants(server.io, dm(), { tokenIds, mapId });
  await startCombat(server.io, dm());
  await settled();
}

beforeAll(async () => {
  [gmId, playerId, otherId] = (await Promise.all(['gm', 'p', 'q'].map((n) => createTestUser({ email: `before-${n}-${runId}@test.mistwarden.local`, displayName: `Before ${n}` })))).map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Before ${runId}`, ownerId: gmId, vibeSettings: {}, gameSystem: 'FIFTH_EDITION', status: 'ACTIVE' } })).id;
  const character = async (userId: string, name: string) => (await prisma.character.create({ data: { userId, campaignId, name, gameSystem: 'FIFTH_EDITION', npc: false, data: toJson(data(name)) } })).id;
  [brannId, israId] = [await character(playerId, 'Brann'), await character(otherId, 'Isra')];
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: playerId, campaignId, role: 'PLAYER', characterIds: [brannId] },
    { userId: otherId, campaignId, role: 'PLAYER', characterIds: [israId] },
  ] });
  const map = async (name: string) => (await prisma.map.create({ data: { campaignId, name, imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 10, gridSize: 50, annotations: [], tokens: toJson([]) } })).id;
  [mapId, roadId] = [await map('Camp'), await map('Road')];
  server = await createWsTestServer();
  for (const [userId, keep] of [[gmId, (s: ClientSocket) => { gm = s; }], [playerId, (s: ClientSocket) => { player = s; }], [otherId, (s: ClientSocket) => { other = s; }]] as const) {
    const socket = await server.connectAndAuth(await server.loginAs(userId), campaignId);
    heard.set(socket, []);
    socket.onAny((event, payload) => { heard.get(socket)!.push([event, payload]); });
    keep(socket);
  }
});

beforeEach(async () => {
  await settled();
  clearState(campaignId);
  clearStealth(campaignId);
  clearEncounters(campaignId);
  forgetTakenRests(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.campaignTable.deleteMany({ where: { campaignId } });
  for (const [id, name] of [[brannId, 'Brann'], [israId, 'Isra']]) await prisma.character.update({ where: { id }, data: { data: toJson(data(name)) } });
  await prisma.$executeRaw`UPDATE "Campaign" SET "beforeFight" = NULL WHERE id = ${campaignId}`.catch(() => undefined);
  await campaign({ currentMapId: mapId, rules: {}, automation: {}, calendar: { day: 1, minute: 0 } });
  await set({ tokens: toJson([brann(), isra()]), lightingEnabled: true, globalIllumination: true, wallSegments: toJson([]), fogEnabled: false });
  await settled();
  for (const list of heard.values()) list.length = 0;
});

afterAll(async () => {
  for (const s of [gm, player, other]) s?.disconnect();
  await server?.close();
  clearState(campaignId);
  clearEncounters(campaignId);
  await backgroundWork.finished();
  await campaign({ currentMapId: null });
  await prisma.character.deleteMany({ where: { campaignId } });
  await cleanupCampaigns([campaignId]);
  await cleanupUsers([gmId, playerId, otherId]);
});

describe('the night watch', () => {
  const table = (text: string, gives?: object) => prisma.campaignTable.create({ data: { campaignId, name: 'Random encounters', die: 'd6', rows: toJson([{ from: 1, to: 6, text, ...(gives && { gives }) }]) } });
  const rest = (more: object = {}) => call(gm, 'time.pass', { rest: 'long', ...more });
  const names = (list: Named[] | undefined) => list?.map((c) => c.name);
  const minutesPassed = async () => { const { calendar } = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } }); const { day, minute } = calendar as { day: number; minute: number }; return (day - 1) * 1440 + minute; };
  /** A night broken off by wolves, with only these on watch. */
  const broken = async (...watch: string[]) => { await table('Wolves'); const answer = await rest({ watch: watch.length ? [watch] : [] }); expect(answer).toMatchObject({ ok: true, night: expect.anything() }); return answer.night!; };

  it('stops the rest as an encounter comes up, and says who is awake, to the DM alone', async () => {
    const night = await broken(brannId);
    expect(night).toMatchObject({ restMinutes: 480, brokenMinutes: 0 });
    expect(night.restedMinutes).toBeLessThan(240);
    expect([names(night.awake), names(night.asleep)]).toEqual([['Brann'], ['Isra']]);
    expect(lines().filter((l) => l.startsWith('Random encounters'))).toEqual([expect.stringMatching(/Wolves.*Awake: Brann\. Asleep: Isra\./)]);
    expect(of(gm, 'rest.night').at(-1)).toMatchObject({ night });
    expect(await minutesPassed()).toBe(night.restedMinutes);
    expect(await asleepOnSheet(israId)).toBe(false);
    await quiet();
  });

  it('says what broke it: the creatures its row rolled, else the row in words', async () => {
    expect((await broken(brannId)).by).toEqual({ text: 'Wolves' });
    await prisma.campaignTable.deleteMany({ where: { campaignId } });
    await table('Something hunts', { creatures: [{ name: 'Wolf', count: 3 }] });
    const { night } = await rest({ watch: [], anyway: true });
    expect(night!.by).toMatchObject({ creatures: [{ count: 3, name: 'Wolf' }] });
  });

  describe('met by what broke it', () => {
    interface Met { start: { mapId: string; tokenIds: string[]; show: string[]; surprised: string[] }; met: Array<{ tokenId: string; name: string }> }
    type Placed = { id: string; name: string; visible: boolean; position: { x: number; y: number } };
    const press = async (userId = gmId, at = mapId) => (await signedIn(userId)).post(`/api/campaigns/${campaignId}/maps/${at}/travel/night`).send({});
    const wolves = async (id = mapId) => ((await prisma.map.findUniqueOrThrow({ where: { id } })).tokens as unknown as Placed[]).filter((t) => t.name.startsWith('Wolf'));
    const byWolves = async () => { await table('Something hunts', { creatures: [{ name: 'Wolf', count: 3 }] }); expect((await rest({ watch: [[brannId]] })).night).toBeTruthy(); await settled(); heard.get(player)!.length = heard.get(other)!.length = 0; };

    it('puts the creatures hidden beside the party, once, and names who fights, who is shown and who is surprised', async () => {
      await byWolves();
      const first = (await press()).body as Met;
      await settled();
      const placed = await wolves();
      expect(placed.map((t) => [t.name, t.visible])).toEqual([['Wolf 1', false], ['Wolf 2', false], ['Wolf 3', false]]);
      expect(new Set(placed.map((t) => JSON.stringify(t.position))).size).toBe(3);
      const ids = placed.map((t) => t.id);
      expect(first.start).toEqual({ mapId, tokenIds: expect.arrayContaining(['brann', 'isra', ...ids]), show: expect.arrayContaining(ids), surprised: ['isra'] });
      expect([first.start.tokenIds.length, first.start.show.length]).toEqual([5, 3]);
      expect(first.met.map((c) => c.name).sort()).toEqual(['Wolf 1', 'Wolf 2', 'Wolf 3', 'brann', 'isra']);

      const second = (await press()).body as Met;
      expect([(await wolves()).length, [...second.start.tokenIds].sort()]).toEqual([3, [...first.start.tokenIds].sort()]);
      // Nothing of it reaches a player before the DM's fight shows it.
      await quiet();
      expect(JSON.stringify([heard.get(player), heard.get(other)])).not.toMatch(/Wolf/);

      expect(await call(gm, 'encounter.start', second.start)).toMatchObject({ ok: true, failed: [], shown: expect.arrayContaining(ids), surprised: ['isra'] });
      await settled();
      // The creatures are seen now, so the hour may be too.
      expect(of(player, 'calendar.updated')).toHaveLength(1);
    });

    describe('with the party in a closed room', () => {
      /** Walls round the cells from `x1`, `y1` up to `x2`, `y2`, counted from the foot of the map. */
      const room = (x1: number, y1: number, x2: number, y2: number) => {
        const [l, r, t, b] = [x1 * 50, x2 * 50, (10 - y2) * 50, (10 - y1) * 50];
        return set({ wallSegments: toJson([[l, t, r, t], [r, t, r, b], [r, b, l, b], [l, b, l, t]].map(([a, c, d, e]) => ({ id: randomUUID(), x1: a, y1: c, x2: d, y2: e, type: 'wall' }))) });
      };
      const inside = (x1: number, y1: number, x2: number, y2: number) => (t: Placed) => t.position.x >= x1 && t.position.x < x2 && t.position.y >= y1 && t.position.y < y2;

      it('puts them into it, not behind its walls', async () => {
        await room(1, 3, 5, 7);
        await byWolves();
        await press();
        const placed = await wolves();
        expect([placed.length, placed.filter(inside(1, 3, 5, 7)).length]).toEqual([3, 3]);
      });

      it('puts them outside where the room is full', async () => {
        await room(2, 5, 4, 6);
        await byWolves();
        await press();
        const placed = await wolves();
        expect([placed.length, placed.filter(inside(2, 5, 4, 6)).length]).toEqual([3, 0]);
      });
    });

    it('puts none down a second time that the DM has renamed or moved since', async () => {
      await byWolves();
      const first = (await press()).body as Met;
      const { tokens } = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
      await set({ tokens: toJson((tokens as unknown as Placed[]).map((t) => (t.name === 'Wolf 1' ? { ...t, name: 'Greyfang' } : t.name === 'Wolf 2' ? { ...t, position: { x: 19, y: 9 } } : t))) });
      const second = (await press()).body as Met;
      expect([((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens as unknown as Placed[]).length, [...second.start.tokenIds].sort()]).toEqual([5, [...first.start.tokenIds].sort()]);
      expect([...second.start.show].sort()).toEqual([...first.start.show].sort());
      // Who was taken off the map stays off it, while another of them is there.
      await set({ tokens: toJson(((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens as unknown as Placed[]).filter((t) => t.name !== 'Wolf 3')) });
      expect(((await press()).body as Met).start.show).toHaveLength(2);
      expect(await wolves()).toHaveLength(1);
      await quiet();
    });

    it('puts at most a hundred down, and tells the DM of the rest', async () => {
      await table('A great pack', { creatures: [{ name: 'Wolf', count: 70 }, { name: 'Bat', count: 50 }] });
      await rest({ watch: [[brannId]] });
      await settled();
      const all = async () => ((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens as unknown as Placed[]).filter((t) => /^(Wolf|Bat)/.test(t.name));
      expect((await press()).status).toBe(200);
      const put = await all();
      expect([put.length, put.filter((t) => t.name.startsWith('Bat')).length]).toEqual([100, 30]);
      await settled();
      expect(lines().filter((l) => l.includes('100'))).toEqual([
        '120 creatures came up: the first 100 are put on the map.',
        'A fight starts with 100 creatures at most, the party included: 2 that came in the night stay on the map, out of the order. Add them to the initiative by hand.',
      ]);
      await press();
      expect(await all()).toHaveLength(100);
    });

    it('takes the one the DM has placed, and leaves the dead lying', async () => {
      await set({ tokens: toJson([brann(), isra(), goblin('Wolf', 6), goblin('Wolf 9', 7, { hp: { current: 0, max: 7, temp: 0 } })]) });
      await byWolves();
      const { start } = (await press()).body as Met;
      expect([(await wolves()).length, start.tokenIds.includes('Wolf'), start.tokenIds.includes('Wolf 9'), start.show.length]).toEqual([4, true, false, 2]);
    });

    it('is the DM\'s alone, on the group\'s map, before the fight it leads to', async () => {
      const refused = async (at = mapId) => { const { status, body } = await press(gmId, at); return [status, body.message]; };
      const NONE = [409, 'No creatures wait to be fought'];
      expect(await refused()).toEqual(NONE);
      await broken(brannId);
      expect(await refused()).toEqual(NONE);
      await call(gm, 'rest.wake', { end: true });
      await prisma.campaignTable.deleteMany({ where: { campaignId } });
      await byWolves();
      expect((await press(playerId)).status).toBe(403);
      expect(await refused(roadId)).toEqual([409, 'An encounter starts on the map the table is on']);
      await prisma.map.update({ where: { id: mapId }, data: { feetPerSquare: 1320 } });
      expect(await refused()).toEqual([409, 'A fight needs a scene, not a travel map']);
      await prisma.map.update({ where: { id: mapId }, data: { feetPerSquare: 5 } });
      await place(goblin());
      expect(await refused()).toEqual([409, 'None of the characters is on this map']);
      expect(await wolves()).toEqual([]);
      await place(brann(), isra());
      expect(of<{ night: { fought?: true } }>(gm, 'rest.night').at(-1)!.night.fought).toBeUndefined();
      await fight('brann', 'isra');
      expect((await refused())[0]).toBe(409);
      await endCombat(server.io, dm());
      await settled();
      expect(of<{ night: { fought?: true } }>(gm, 'rest.night').at(-1)!.night.fought).toBe(true);
      expect(await refused()).toEqual(NONE);
      await quiet();
    });
  });

  describe('the hour of a broken night', () => {
    const dates = (socket = player) => of<{ calendar: unknown }>(socket, 'calendar.updated').map((d) => d.calendar);
    const now = async () => (await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } })).calendar;
    /** The date in both answers a page loads with. */
    const loaded = async (userId: string) => {
      const agent = await signedIn(userId);
      const [list, one] = [await agent.get('/api/campaigns'), await agent.get(`/api/campaigns/${campaignId}`)];
      return [(list.body.campaigns as Array<{ id: string; calendar: unknown }>).find((c) => c.id === campaignId)?.calendar, one.body.campaign.calendar];
    };
    const evening = { day: 1, minute: 0 };
    /** A night broken at some minute after the first. */
    const brokenLate = async (...watch: string[]) => { for (;;) { const night = await broken(...watch); if (night.restedMinutes > 0) return night; await call(gm, 'rest.wake', { end: true }); await prisma.campaignTable.deleteMany({ where: { campaignId } }); await campaign({ calendar: evening }); await settled(); for (const l of heard.values()) l.length = 0; } };

    it('is the DM\'s until the night is over', async () => {
      const night = await brokenLate(brannId);
      await settled();
      const real = { day: 1, minute: night.restedMinutes };
      expect([await now(), dates(gm), dates(), await loaded(gmId), await loaded(playerId)]).toEqual([real, [real], [], [real, real], [evening, evening]]);
      // Time that passes beside it is not told either.
      await call(gm, 'time.pass', { minutes: 10 });
      await settled();
      expect([dates(gm).length, dates(), (await loaded(playerId))[0]]).toEqual([2, [], evening]);
      await call(gm, 'rest.wake', { end: true });
      await settled();
      expect([dates(), await loaded(playerId)]).toEqual([[await now()], [await now(), await now()]]);
    });

    it('is told as the night goes on, as combat begins and as the DM sets a date', async () => {
      await brokenLate(brannId);
      await prisma.campaignTable.deleteMany({ where: { campaignId } });
      await rest({ resume: true });
      await settled();
      expect(dates().at(-1)).toEqual({ day: 1, minute: 480 });
      await campaign({ calendar: evening });

      await brokenLate(brannId);
      heard.get(player)!.length = 0;
      await fight('brann', 'goblin');
      expect(dates()).toEqual([await now()]);
      await endCombat(server.io, dm());
      await call(gm, 'rest.wake', { end: true });
      await prisma.campaignTable.deleteMany({ where: { campaignId } });
      await campaign({ calendar: evening });

      await brokenLate(brannId);
      heard.get(player)!.length = 0;
      await (await signedIn(gmId)).put(`/api/campaigns/${campaignId}`).send({ calendar: { day: 3, minute: 5 } }).expect(200);
      await settled();
      expect([dates().at(-1), (await loaded(playerId))[0]]).toEqual([{ day: 3, minute: 5 }, { day: 3, minute: 5 }]);
    });

    it('is told as the DM shows a creature', async () => {
      await set({ tokens: toJson([brann(), isra(), goblin('goblin', 6, { visible: false })]) });
      await brokenLate(brannId);
      heard.get(player)!.length = 0;
      await (await signedIn(gmId)).put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/goblin`).send({ visible: true }).expect(200);
      await settled();
      expect(dates()).toEqual([await now()]);
    });

    it('is not told as the DM shows an object, or a creature on a map the group is not on', async () => {
      await set({ tokens: toJson([brann(), isra(), tok('chest', 8, { type: 'object', disposition: null, visible: false })]) });
      await prisma.map.update({ where: { id: roadId }, data: { tokens: toJson([goblin('far', 6, { visible: false })]) } });
      await brokenLate(brannId);
      heard.get(player)!.length = 0;
      const agent = await signedIn(gmId);
      await agent.put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/chest`).send({ visible: true }).expect(200);
      await agent.put(`/api/campaigns/${campaignId}/maps/${roadId}/tokens/far`).send({ visible: true }).expect(200);
      await settled();
      expect([dates(), await loaded(playerId)]).toEqual([[], [evening, evening]]);
      await prisma.map.update({ where: { id: roadId }, data: { tokens: toJson([]) } });
    });

    describe('with painted fog', () => {
      const dark = () => set({ fogEnabled: true, fogData: toJson({ fogCols: 20, fogRows: 10, cellPx: 50, revealed: Array.from({ length: 200 }, () => false) }) });
      const show = async () => (await signedIn(gmId)).put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/goblin`).send({ visible: true }).expect(200);
      const lift = async () => (await signedIn(gmId)).post(`/api/campaigns/${campaignId}/maps/${mapId}/fog/operation`).send({ op: 'reveal_all' }).expect(200);
      const told = async () => { await settled(); return [dates().length, (await kept() as { night?: { held?: object } } | null)?.night?.held === undefined]; };
      const WAITS = [0, false];
      const TOLD = [1, true];
      beforeEach(async () => {
        await set({ tokens: toJson([brann(), isra(), goblin('goblin', 6, { visible: false })]) });
        await dark();
        await brokenLate(brannId);
        for (const list of heard.values()) list.length = 0;
      });
      afterAll(async () => { await set({ fogEnabled: false, fogData: toJson(null) }); });

      it('is not told as the DM shows a creature that still stands under it, and is as the fog is lifted', async () => {
        await show();
        expect(await told()).toEqual(WAITS);
        await lift();
        expect(await told()).toEqual(TOLD);
      });

      it('is not told as an encounter shows one under it', async () => {
        expect(await call(gm, 'encounter.start', { mapId, tokenIds: ['goblin'], show: ['goblin'], surprised: [] })).toMatchObject({ ok: true, shown: ['goblin'] });
        expect(await told()).toEqual(WAITS);
      });

      it('is not told as the fog is lifted over the party and a creature hidden by hand', async () => {
        await lift();
        expect(await told()).toEqual(WAITS);
        await show();
        expect(await told()).toEqual(TOLD);
      });

      it('is told as a creature is put down in sight, and not for one under the fog, a hidden one or a player\'s own', async () => {
        const agent = await signedIn(gmId);
        const add = (extra: object = {}) => agent.post(`/api/campaigns/${campaignId}/maps/${mapId}/tokens`).send({ name: 'Ogre', type: 'npc', position: { x: 9, y: 5 }, size: { width: 1, height: 1 }, visible: true, ...extra }).expect(201);
        await add();
        expect(await told()).toEqual(WAITS);
        await set({ fogEnabled: false });
        await add({ visible: false });
        await add({ type: 'object' });
        await add({ controlledBy: playerId });
        expect(await told()).toEqual(WAITS);
        await add();
        expect(await told()).toEqual(TOLD);
      });
    });

    describe('on a lit map', () => {
      const waits = async () => { await settled(); return [dates().length, (await kept() as { night?: { held?: object } } | null)?.night?.held !== undefined]; };
      const move = async (id: string, change: object) => (await signedIn(gmId)).put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/${id}`).send(change).expect(200);
      const stands = async (change: Prisma.MapUpdateInput = {}, extra: object = {}) => {
        await set({ tokens: toJson([brann(), isra(), goblin('goblin', 12, { visible: false, ...extra })]), ...change });
        await brokenLate(brannId);
        for (const list of heard.values()) list.length = 0;
      };
      const WALL = { wallSegments: door('wall') };

      it.each([['behind a wall', WALL, {}], ['in the dark', { globalIllumination: false }, {}], ['Invisible', {}, { conditions: ['invisible'] }]])('is not told as the DM shows a creature %s', async (_where, change, extra) => {
        await stands(change, extra);
        await move('goblin', { visible: true });
        expect(await waits()).toEqual([0, true]);
      });

      it('is told as the DM shows one a player sees', async () => {
        await stands();
        await move('goblin', { visible: true });
        expect(await waits()).toEqual([1, false]);
      });

      it('is not told as an encounter shows one behind a wall, or one is put down there', async () => {
        await stands(WALL);
        expect(await call(gm, 'encounter.start', { mapId, tokenIds: ['goblin'], show: ['goblin'], surprised: [] })).toMatchObject({ ok: true, shown: ['goblin'] });
        await (await signedIn(gmId)).post(`/api/campaigns/${campaignId}/maps/${mapId}/tokens`).send({ name: 'Ogre', type: 'npc', position: { x: 14, y: 5 }, size: { width: 1, height: 1 }, visible: true }).expect(201);
        expect(await waits()).toEqual([0, true]);
      });

      it('waits on as a character walks into sight of it, until the fight starts', async () => {
        await stands(WALL);
        await move('goblin', { visible: true });
        await move('brann', { position: { x: 11, y: 5 } });
        expect(await waits()).toEqual([0, true]);
        await fight('brann', 'goblin');
        expect(await waits()).toEqual([1, false]);
      });
    });

    describe('with all that runs down', () => {
      const ward = (name: string, remainingRounds: number, duration: object = { rounds: remainingRounds }) => prisma.activeEffect.create({ data: { campaignId, targetCharacterId: brannId, appliedById: gmId, remainingRounds, effect: toJson({ name, source: { kind: 'spell', name }, modifiers: [], duration }) } });
      const area = (label: string, remainingRounds: number) => prisma.mapArea.create({ data: { mapId, authorId: gmId, shape: 'sphere', anchorX: 900, anchorY: 50, sizeFt: 5, label, remainingRounds } });
      const LAMP = { enabled: true, brightRadius: 3, dimRadius: 6, color: '#ffcc66' };
      const lit = (light: object, gearLight: string) => ({ light, metadata: { lantern: JSON.stringify([3, 6, '#ffcc66']), gearLight } });
      /** What runs out within minutes and what lasts longer than the night, on the sheet of Brann and on the map. */
      const stage = async () => {
        await prisma.activeEffect.deleteMany({ where: { campaignId } });
        await prisma.timeClock.deleteMany({ where: { campaignId } });
        await prisma.mapArea.deleteMany({ where: { mapId } });
        await prisma.character.update({ where: { id: brannId }, data: { data: toJson({ ...data('Brann'), inventory: [{ id: 'torch', name: 'Torch', quantity: 5 }], longRest: { minutes: 960, passed: true } }) } });
        await set({ tokens: toJson([{ ...brann(), ...lit(LAMP, 'Torch') }, isra()]) });
        for (const [name, rounds] of [['Short', 5], ['Long', 6000]] as const) { await ward(name, rounds); await area(name, rounds); }
        await prisma.timeClock.create({ data: { campaignId, key: `potion:${brannId}`, minutes: 1, source: 'Potion of Growth' } });
        await settled();
        for (const list of heard.values()) list.length = 0;
      };
      /** Every clock of theirs, as stored. */
      const clocks = async () => ({
        effects: (await prisma.activeEffect.findMany({ where: { campaignId, effect: { path: ['name'], not: 'Asleep' } }, orderBy: { remainingRounds: 'asc' } })).map((r) => r.remainingRounds),
        areas: (await prisma.mapArea.findMany({ where: { mapId }, orderBy: { remainingRounds: 'asc' } })).map((r) => r.remainingRounds),
        potion: (await prisma.timeClock.findFirst({ where: { campaignId, key: { startsWith: 'potion:' } } }))?.minutes,
        burned: (await prisma.timeClock.findFirst({ where: { campaignId, key: { startsWith: 'light:' } } }))?.minutes,
        rest: ((await prisma.character.findUniqueOrThrow({ where: { id: brannId } })).data as { longRest?: { minutes: number } }).longRest?.minutes,
      });
      const UNTOUCHED = { effects: [5, 6000], areas: [5, 3000 * 2], potion: 1, burned: undefined, rest: 960 };
      const after = (minutes: number) => ({ effects: [6000 - minutes * 10], areas: [6000 - minutes * 10], potion: undefined, burned: Math.min(60, minutes), rest: 960 + minutes });
      const silent = async () => { await settled(); for (const s of [player, other]) expect(heard.get(s)).toEqual([]); };

      afterAll(async () => { await prisma.mapArea.deleteMany({ where: { mapId } }); await prisma.timeClock.deleteMany({ where: { campaignId } }); });

      it('moves nothing but the DM\'s date while it waits, and says nothing to a player', async () => {
        await stage();
        const night = await brokenLate(brannId);
        await silent();
        expect([await now(), await clocks()]).toEqual([{ day: 1, minute: night.restedMinutes }, UNTOUCHED]);
        await call(gm, 'time.pass', { minutes: 10 });
        await silent();
        expect([await now(), await clocks()]).toEqual([{ day: 1, minute: night.restedMinutes + 10 }, UNTOUCHED]);
        await call(gm, 'rest.wake', { end: true });
        await settled();
        expect([await now(), await clocks(), dates()]).toEqual([{ day: 1, minute: night.restedMinutes + 10 }, after(night.restedMinutes + 10), [await now()]]);
      });

      it('has its dawn wait with them', async () => {
        const mind = await prisma.itemSecret.create({ data: { campaignId, characterId: brannId, kind: 'lore', visibleName: 'Sword', trueRow: toJson({ mind: { controlUsed: true } }) } });
        const tried = async () => (await prisma.itemSecret.findUniqueOrThrow({ where: { id: mind.id } })).trueRow;
        await brokenLate(brannId);
        await campaign({ calendar: { day: 1, minute: 1435 } });
        await call(gm, 'time.pass', { minutes: 10 });
        await settled();
        expect([await now(), await tried()]).toEqual([{ day: 2, minute: 5 }, { mind: { controlUsed: true } }]);
        await call(gm, 'rest.wake', { end: true });
        await settled();
        expect(await tried()).toEqual({ mind: {} });
        await prisma.itemSecret.delete({ where: { id: mind.id } });
      });

      it('passes them once as the fight starts, before anybody is laid down asleep', async () => {
        await stage();
        await set({ tokens: toJson([{ ...brann(), ...lit(LAMP, 'Torch') }, isra(), goblin()]) });
        const { restedMinutes } = await brokenLate(brannId);
        heard.get(other)!.length = 0;
        await addCombatants(server.io, dm(), { tokenIds: ['brann', 'isra', 'goblin'], mapId });
        await Promise.all([startCombat(server.io, dm()), startCombat(server.io, dm())]);
        await settled();
        expect([await clocks(), await asleepOnSheet(israId), await now()]).toEqual([after(restedMinutes), true, { day: 1, minute: restedMinutes }]);
        const states = of<{ effects: Array<{ name?: string; effect?: { name: string } }> }>(other, 'effects.state').map((s) => JSON.stringify(s));
        expect(states.find((s) => s.includes('Asleep'))).not.toContain('Short');
      });

      it('passes them as the DM shows a creature, and as the DM sets a date, which stands', async () => {
        await stage();
        await set({ tokens: toJson([{ ...brann(), ...lit(LAMP, 'Torch') }, isra(), goblin('goblin', 6, { visible: false })]) });
        const first = await brokenLate(brannId);
        const agent = await signedIn(gmId);
        await agent.put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/goblin`).send({ visible: true }).expect(200);
        await settled();
        expect(await clocks()).toEqual(after(first.restedMinutes));
        await call(gm, 'rest.wake', { end: true });
        await settled();
        expect(await clocks()).toEqual(after(first.restedMinutes));

        await prisma.campaignTable.deleteMany({ where: { campaignId } });
        await campaign({ calendar: evening });
        await stage();
        const second = await brokenLate(brannId);
        await agent.put(`/api/campaigns/${campaignId}`).send({ calendar: { day: 3, minute: 5 } }).expect(200);
        await settled();
        expect([await now(), await clocks()]).toEqual([{ day: 3, minute: 5 }, after(second.restedMinutes)]);
      });

      it('takes none of them off what began while it waited', async () => {
        await stage();
        const { restedMinutes } = await brokenLate(brannId);
        await ward('Bless', 10);
        await area('Fog', 10);
        // A torch lit at the noise, and a potion.
        await set({ tokens: toJson([{ ...brann(), ...lit({ ...LAMP, enabled: true }, 'Torch') }, { ...isra(), ...lit(LAMP, 'Torch') }, goblin()]) });
        await campaign({ rules: { potionMixing: true } });
        await potionDrunk(server.io, { ...dm(), role: 'PLAYER' } as never, await prisma.character.findUniqueOrThrow({ where: { id: israId } }), { itemName: 'Potion of Speed' } as never);
        await call(gm, 'time.pass', { minutes: 2 });
        await ward('Haste', 10);
        // Two minutes more wear Bless down, and the hours before it do not.
        await prisma.activeEffect.updateMany({ where: { campaignId, effect: { path: ['name'], equals: 'Bless' } }, data: { remainingRounds: 100 } });
        await fight('brann', 'isra', 'goblin');
        const left = Object.fromEntries((await prisma.activeEffect.findMany({ where: { campaignId } })).map((r) => [(r.effect as { name: string }).name, r.remainingRounds]));
        expect(left).toMatchObject({ Bless: 80, Haste: 10, Long: 6000 - (restedMinutes + 2) * 10 });
        const burned = Object.fromEntries((await prisma.timeClock.findMany({ where: { campaignId } })).map((c) => [c.key, c.minutes]));
        expect(burned).toMatchObject({ [`light:${israId}:Torch`]: 2, [`potion:${israId}`]: 58 });
      });

      it('tells the players of a night broken twice what an unbroken one tells them, and nothing before its end', async () => {
        await stage();
        await rest({ watch: [[brannId]] });
        await settled();
        const events = (socket: ClientSocket) => heard.get(socket)!.map(([e]) => e).sort();
        const [calm, calmOther, passed] = [events(player), events(other), await clocks()];

        await campaign({ calendar: evening });
        await stage();
        const first = await brokenLate(brannId);
        const second = (await rest({ resume: true })).night!;
        expect(second.restedMinutes).toBeGreaterThan(first.restedMinutes);
        await silent();
        expect([await now(), await clocks(), await loaded(playerId)]).toEqual([{ day: 1, minute: second.restedMinutes }, UNTOUCHED, [evening, evening]]);
        await prisma.campaignTable.deleteMany({ where: { campaignId } });
        expect(await rest({ resume: true })).toMatchObject({ ok: true, offered: 2 });
        await settled();
        expect([events(player), events(other), await clocks()]).toEqual([calm, calmOther, passed]);
        expect(dates()).toEqual([{ day: 1, minute: 480 }]);
      });

      it('holds the clock again where the night is broken a second time after a fight', async () => {
        await stage();
        // Early, so that the torch still burns at the second break.
        const real = dice.rollDice;
        jest.spyOn(dice, 'rollDice').mockImplementationOnce((...args) => ({ ...real(...args), total: 10 }));
        const first = await brokenLate(brannId);
        expect(first.restedMinutes).toBe(9);
        await fight('brann', 'isra');
        await endCombat(server.io, dm());
        await settled();
        const known = await now();
        for (const list of heard.values()) list.length = 0;
        const second = (await rest({ resume: true })).night!;
        await silent();
        expect([await clocks(), await loaded(playerId)]).toEqual([after(first.restedMinutes), [known, known]]);
        await call(gm, 'rest.wake', { end: true });
        await settled();
        expect([await clocks(), dates()]).toEqual([after(second.restedMinutes), [{ day: 1, minute: second.restedMinutes }]]);
      });

      it('burns down a light that was put out before they pass, for the hours it burned', async () => {
        await stage();
        const TORCH = { enabled: true, brightRadius: 4, dimRadius: 8, color: '#ffcc66' };
        const guard = (enabled: boolean) => tok('guard', 9, { disposition: 'friendly', light: { ...TORCH, enabled } });
        await set({ tokens: toJson([{ ...brann(), ...lit(LAMP, 'Torch') }, isra(), guard(true)]) });
        const { restedMinutes } = await brokenLate(brannId);
        await set({ tokens: toJson([{ ...brann(), ...lit({ ...LAMP, enabled: false }, 'Torch') }, isra(), guard(false)]) });
        await call(gm, 'time.pass', { minutes: 10 });
        heard.get(gm)!.length = 0;
        await call(gm, 'rest.wake', { end: true });
        await settled();
        const hour = Math.min(60, restedMinutes);
        const burned = Object.fromEntries((await prisma.timeClock.findMany({ where: { campaignId, key: { startsWith: 'light:' } } })).map((c) => [c.key, c.minutes]));
        expect(burned).toEqual({ [`light:${brannId}:Torch`]: hour, 'light:guard': hour });
        const { data: sheet } = await prisma.character.findUniqueOrThrow({ where: { id: brannId } });
        expect((sheet as { inventory: Array<{ quantity: number }> }).inventory[0].quantity).toBe(hour === 60 ? 4 : 5);
      });

      it('counts none of them after a long rest a sheet took while they waited', async () => {
        await stage();
        await brokenLate(brannId);
        const sheet = await signedIn(playerId);
        const { character } = (await sheet.get(`/api/characters/${brannId}`)).body;
        await sheet.put(`/api/characters/${brannId}`).send({ data: { ...character.data, longRest: { minutes: 0 } }, rest: 'long' }).expect(200);
        await call(gm, 'time.pass', { minutes: 10 });
        await call(gm, 'rest.wake', { end: true });
        await settled();
        expect((await clocks()).rest).toBe(10);
      });

      it('passes them at the next start where the server stopped before they had passed, once', async () => {
        await stage();
        const { restedMinutes } = await brokenLate(brannId);
        // The server stops here: the night is let go, and nothing of its time has passed.
        const stopped = jest.spyOn(travelDay, 'passHours').mockImplementationOnce(() => new Promise(() => undefined));
        void releaseClock(campaignId);
        const end = Date.now() + 5000;
        while (stopped.mock.calls.length === 0 && Date.now() < end) await new Promise((resolve) => setTimeout(resolve, 10));
        stopped.mockRestore();
        expect(await clocks()).toEqual(UNTOUCHED);
        await passReleased();
        await settled();
        expect([await clocks(), dates()]).toEqual([after(restedMinutes), [await now()]]);
        await passReleased();
        await settled();
        expect([await clocks(), dates().length]).toEqual([after(restedMinutes), 1]);
      });

      it('leaves nothing to pass again where the hours of a night that goes on fail', async () => {
        await stage();
        await brokenLate(brannId);
        await prisma.campaignTable.deleteMany({ where: { campaignId } });
        const failing = jest.spyOn(travelDay, 'passHours').mockRejectedValueOnce(new Error('no'));
        await rest({ resume: true }).catch(() => undefined);
        failing.mockRestore();
        await settled();
        expect(await kept()).toBeNull();
      });

      it('leaves nothing to pass again after a night that ran to its end, or was ended', async () => {
        await stage();
        await brokenLate(brannId);
        await prisma.campaignTable.deleteMany({ where: { campaignId } });
        expect(await rest({ resume: true })).toMatchObject({ ok: true });
        await settled();
        expect(await kept()).toBeNull();
        await broken(brannId);
        await call(gm, 'rest.wake', { end: true });
        await settled();
        expect(await kept()).toBeNull();
      });

      it('does not go on by one DM while another ends it', async () => {
        await stage();
        await brokenLate(brannId);
        const real = bindingConditions.endUnconsciousBy;
        let going: Answer | undefined;
        const waking = jest.spyOn(bindingConditions, 'endUnconsciousBy').mockImplementationOnce(async (...args) => { going = await rest({ resume: true }); return real(...args); });
        const answer = await call(gm, 'rest.wake', { end: true }).finally(() => waking.mockRestore());
        expect([answer.ok, going]).toEqual([true, { ok: false, error: 'The night is passing already' }]);
        expect(await kept()).toBeNull();
      });

      it('is not ended by another DM while it goes on', async () => {
        await stage();
        await brokenLate(brannId);
        const real = timePassing.rollCheck;
        let ending: Answer | undefined;
        const roll = jest.spyOn(timePassing, 'rollCheck').mockImplementationOnce(async (...args) => { ending = await call(gm, 'rest.wake', { end: true }); return real(...args); });
        const answer = await rest({ resume: true }).finally(() => roll.mockRestore());
        expect([ending, answer.night]).toEqual([{ ok: false, error: 'The night is passing already' }, expect.anything()]);
        expect((await kept())?.night).toBeDefined();
      });
    });
  });

  it('has everybody asleep with nobody on watch', async () => {
    const night = await broken();
    expect([names(night.awake), names(night.asleep)]).toEqual([[], ['Brann', 'Isra']]);
    expect(lines().join()).toContain('Nobody is on watch');
  });

  it('goes by turns of equal length', async () => {
    await table('No encounter');
    await rest({ watch: [[brannId], [israId]] });
    const told = lines().filter((l) => l.startsWith('Random encounters'));
    // The first check falls into the first half of the night, the second into the second.
    expect(told).toEqual([expect.stringContaining('Awake: Brann. Asleep: Isra.'), expect.stringContaining('Awake: Isra. Asleep: Brann.')]);
  });

  it('lets the whole night pass where nothing comes up, and as before without a watch', async () => {
    await table('No encounter');
    expect(await rest({ watch: [] })).toMatchObject({ ok: true, offered: 2 });
    expect(await minutesPassed()).toBe(480);
    await prisma.campaignTable.deleteMany({ where: { campaignId } });
    await table('Wolves');
    heard.get(gm)!.length = 0;
    const answer = await rest({ anyway: true });
    expect(answer).toMatchObject({ ok: true, offered: 2 });
    expect(answer).not.toHaveProperty('night');
    expect(lines().filter((l) => l.startsWith('Random encounters'))).toEqual([expect.stringMatching(/^Random encounters: 1\. \d: Wolves, 2\. \d: Wolves$/)]);
  });

  it('refuses a watch of somebody who does not rest there, and a rest to go on with where none waits', async () => {
    expect(await rest({ watch: [[randomUUID()]] })).toMatchObject({ ok: false });
    expect(await rest({ resume: true })).toMatchObject({ ok: false });
    expect(await call(player, 'time.pass', { rest: 'long', watch: [] })).toMatchObject({ ok: false });
  });

  it('counts a sleeper as unaware for surprise, and not who is on watch', async () => {
    await broken(brannId);
    await place(brann(), isra(), goblin());
    const told = await look();
    expect(told!.pairs.map((p) => [p.character.tokenId, p.characterSees])).toEqual([['brann', true], ['isra', false]]);
    expect(told!.surprise.surprised).toEqual(['isra']);
    expect(told!.surpriseWhy.find((w) => w.tokenId === 'isra')).toMatchObject({ surprised: true, reason: 'unaware' });
  });

  it('puts the sleepers to sleep as the fight starts, and wakes one that takes damage', async () => {
    await broken(brannId);
    await place(brann(), isra(), goblin());
    await fight('brann', 'isra', 'goblin');
    expect([await asleepOnSheet(brannId), await asleepOnSheet(israId)]).toEqual([false, true]);
    await changeCharacterHitPoints(server.io, campaignId, israId, -3);
    expect(await asleepOnSheet(israId)).toBe(false);
    expect(await prisma.activeEffect.count({ where: { campaignId } })).toBe(0);
  });

  it('leaves one whom the damage brings to 0 hit points unconscious, until it is healed', async () => {
    await broken();
    await fight('brann', 'isra');
    await changeCharacterHitPoints(server.io, campaignId, israId, -10);
    expect(await asleepOnSheet(israId)).toBe(true);
    await changeCharacterHitPoints(server.io, campaignId, israId, 5);
    expect(await asleepOnSheet(israId)).toBe(false);
  });

  it('wakes one by another creature\'s action, next to it', async () => {
    await broken(brannId);
    const wake = (socket: ClientSocket, tokenId?: string) => call(socket, 'rest.wake', { characterId: israId, ...(tokenId && { tokenId }) });
    // Before the fight a player is not told who sleeps.
    expect(await wake(player, 'brann')).toEqual({ ok: false, error: 'That creature is not asleep' });
    await place(brann(8), isra(), goblin('goblin', 12));
    await fight('brann', 'isra', 'goblin');
    expect(await wake(player, 'brann')).toMatchObject({ ok: false, error: expect.stringContaining('5 feet') });
    await place(brann(), isra(), goblin('goblin', 12));
    expect(await wake(player)).toMatchObject({ ok: false });
    expect(await wake(player, 'goblin')).toMatchObject({ ok: false });
    expect(await wake(other, 'isra')).toMatchObject({ ok: false });
    expect(await asleepOnSheet(israId)).toBe(true);
    expect(await wake(player, 'brann')).toMatchObject({ ok: true });
    expect(await asleepOnSheet(israId)).toBe(false);
    expect(getState(campaignId).combatants.find((c) => c.tokenId === 'brann')?.economy?.action).toBe(true);
    expect(await wake(player, 'brann')).toEqual({ ok: false, error: 'That creature is not asleep' });
  });

  it('wakes one or all by the DM\'s word, without an action', async () => {
    await broken();
    expect(await call(gm, 'rest.wake', { characterId: israId })).toEqual({ ok: true, woken: [israId] });
    expect(names(of<{ night: NightView }>(gm, 'rest.night').at(-1)!.night.asleep)).toEqual(['Brann']);
    await fight('brann', 'isra');
    expect([await asleepOnSheet(brannId), await asleepOnSheet(israId)]).toEqual([true, false]);
    expect(await call(gm, 'rest.wake', {})).toEqual({ ok: true, woken: [brannId] });
    expect(await asleepOnSheet(brannId)).toBe(false);
  });

  it('still names who sleeps in the fight as asleep, until they wake', async () => {
    await broken(brannId);
    await fight('brann', 'isra');
    const told = async () => { const before = of(gm, 'rest.night').length; gm.emit('initiative.request_state'); await until(() => of(gm, 'rest.night').length > before); return names(of<{ night: NightView }>(gm, 'rest.night').at(-1)!.night.asleep); };
    expect(await told()).toEqual(['Isra']);
    await changeCharacterHitPoints(server.io, campaignId, israId, -1);
    await settled();
    expect(names(of<{ night: NightView }>(gm, 'rest.night').at(-1)!.night.asleep)).toEqual([]);
  });

  it('goes on after a shorter fight, for what was left of it', async () => {
    const night = await broken(brannId);
    await fight('brann', 'isra');
    setState(campaignId, { ...getState(campaignId), round: 30 });
    expect(await rest({ resume: true })).toMatchObject({ ok: false });
    await endCombat(server.io, dm());
    expect(await asleepOnSheet(israId)).toBe(false);
    await settled();
    expect(of<{ night: NightView }>(gm, 'rest.night').at(-1)!.night).toMatchObject({ restedMinutes: night.restedMinutes, brokenMinutes: 3, asleep: [] });
    await prisma.campaignTable.deleteMany({ where: { campaignId } });
    expect(await rest({ resume: true })).toMatchObject({ ok: true, offered: 2 });
    expect(await minutesPassed()).toBe(480);
    expect(of(gm, 'rest.night').at(-1)).toMatchObject({ night: null });
  });

  it.each([
    ['a fight of an hour', async () => { await fight('brann', 'isra'); setState(campaignId, { ...getState(campaignId), round: 600 }); await endCombat(server.io, dm()); }],
    ['an hour the DM lets pass', async () => { await call(gm, 'time.pass', { minutes: 30 }); await call(gm, 'time.pass', { minutes: 30 }); }],
  ])('starts over after %s', async (_what, strain) => {
    await broken(brannId);
    await strain();
    await settled();
    expect(of(gm, 'rest.night').at(-1)).toMatchObject({ night: null });
    expect(lines().join()).toContain('starts over');
    expect(await rest({ resume: true })).toMatchObject({ ok: false });
  });

  it('is over with a stored day of travel that lets no time pass, and with a long rest on a sheet', async () => {
    await broken(brannId);
    await campaign({ automation: { effects: 'auto' } });
    await applyTravel(campaignId, gmId, { dayId: randomUUID(), characterIds: [brannId], pace: 'normal', hours: 4, perCharacter: { pounds: 1, gallons: 1 } } as never);
    expect((await kept())?.night).toBeUndefined();
    await prisma.campaignTable.deleteMany({ where: { campaignId } });
    await broken(brannId);
    const sheet = await signedIn(otherId);
    const { character } = (await sheet.get(`/api/characters/${israId}`)).body;
    const onSheet = async () => { await sheet.put(`/api/characters/${israId}`).send({ data: character.data, rest: 'long' }).expect(200); return (await kept())?.night; };
    // Not before the players know of it: their date would jump.
    expect(await onSheet()).toBeDefined();
    await fight('brann', 'isra');
    await endCombat(server.io, dm());
    expect(await onSheet()).toBeUndefined();
  });

  it('goes on waiting where a player takes the card of an earlier night', async () => {
    await offerRests(server.io, campaignId, 'long');
    await until(() => of(other, 'rest.offer').length > 0);
    const { offerId } = of<{ offerId: string }>(other, 'rest.offer')[0];
    await broken(brannId);
    const sheet = await signedIn(otherId);
    const { character } = (await sheet.get(`/api/characters/${israId}`)).body;
    await sheet.put(`/api/characters/${israId}`).send({ data: character.data, rest: 'long', restOffer: offerId, updatedAt: character.updatedAt }).expect(200);
    expect((await kept())?.night).toMatchObject({ asleep: [israId] });
  });

  it('has everybody awake once time passes outside a fight, and the rest still waiting', async () => {
    await broken(brannId);
    await call(gm, 'time.pass', { minutes: 10 });
    expect((await kept())?.night).toMatchObject({ asleep: [], broken: 10 });
    await fight('brann', 'isra');
    expect(await asleepOnSheet(israId)).toBe(false);
  });

  it('is not begun a second time by the same request, unless the DM says so', async () => {
    const night = await broken(brannId);
    const again = await rest({ watch: [[brannId]] });
    expect(again).toEqual({ ok: false, anyway: true, error: expect.any(String) });
    expect(await minutesPassed()).toBe(night.restedMinutes);
    expect(await rest({ watch: [[brannId]], anyway: true })).toMatchObject({ ok: true, night: expect.anything() });
  });

  it('puts the sleepers down in a fight that started while the night was worked out', async () => {
    await addCombatants(server.io, dm(), { tokenIds: ['brann', 'isra'], mapId });
    const real = timePassing.rollCheck;
    const roll = jest.spyOn(timePassing, 'rollCheck').mockImplementationOnce(async (...args) => { await startCombat(server.io, dm()); return real(...args); });
    await broken(brannId).finally(() => roll.mockRestore());
    expect([await asleepOnSheet(brannId), await asleepOnSheet(israId)]).toEqual([false, true]);
  });

  it('wakes a sleeper whose hit points are typed or saved lower', async () => {
    await broken();
    await fight('brann', 'isra');
    await call(gm, 'character.hp.update', { characterId: israId, current: 6 });
    expect([await asleepOnSheet(brannId), await asleepOnSheet(israId)]).toEqual([true, false]);
    const sheet = await signedIn(playerId);
    const { character } = (await sheet.get(`/api/characters/${brannId}`)).body;
    const saved = await sheet.put(`/api/characters/${brannId}`).send({ data: { ...character.data, hp: { current: 4, maximum: 10, temporary: 0 } } });
    expect(saved.status).toBe(200);
    expect(await asleepOnSheet(brannId)).toBe(false);
    expect(JSON.stringify(saved.body.character?.data?.conditions ?? [])).not.toMatch(/unconscious/i);
  });

  it('is given up by the DM\'s word alone, and not in a fight', async () => {
    await broken(brannId);
    expect(await call(player, 'rest.wake', { end: true })).toMatchObject({ ok: false });
    await fight('brann', 'isra');
    expect(await call(gm, 'rest.wake', { end: true })).toMatchObject({ ok: false });
    await endCombat(server.io, dm());
    expect((await kept())?.night).toBeDefined();
    expect(await call(gm, 'rest.wake', { end: true })).toMatchObject({ ok: true });
    expect((await kept())?.night).toBeUndefined();
    expect(of(gm, 'rest.night').at(-1)).toMatchObject({ night: null });
  });

  it('counts the rounds once where two DMs end the fight together', async () => {
    await broken(brannId);
    await fight('brann', 'isra');
    setState(campaignId, { ...getState(campaignId), round: 30 });
    await Promise.all([endCombat(server.io, dm()), endCombat(server.io, dm())]);
    expect((await kept())?.night?.broken).toBe(3);
  });

  it('wakes the sleepers as the last combatant\'s token is deleted', async () => {
    await broken();
    await place(brann(), isra());
    await fight('isra');
    expect(await asleepOnSheet(israId)).toBe(true);
    await (await signedIn(gmId)).delete(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/isra`).expect(200);
    await settled();
    expect(await asleepOnSheet(israId)).toBe(false);
  });

  it('leaves nobody asleep whose campaign is deleted', async () => {
    const gone = (await prisma.campaign.create({ data: { name: `Gone ${runId}`, ownerId: gmId, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
    await prisma.campaignMembership.create({ data: { userId: gmId, campaignId: gone, role: 'GM', characterIds: [] } });
    const { id } = await prisma.character.create({ data: { userId: playerId, campaignId: gone, name: 'Nod', gameSystem: 'FIFTH_EDITION', npc: false, data: toJson({ ...data('Nod'), conditions: ['prone', 'unconscious'] }) } });
    await prisma.activeEffect.create({ data: { campaignId: gone, targetCharacterId: id, effect: toJson(ASLEEP), setConditions: ['unconscious'] } });
    await (await signedIn(gmId)).delete(`/api/campaigns/${gone}`).expect(200);
    const after = await conditions(id);
    await prisma.character.delete({ where: { id } });
    expect(after).toEqual(['prone']);
  });

  it('names who can stand watch before any rest, one the players do not see marked for the DM', async () => {
    await place(brann(), { ...isra(), visible: false });
    for (const s of [gm, player, other]) s.emit('initiative.request_state');
    await until(() => of(gm, 'rest.night').length > 0);
    await quiet();
    expect(of(gm, 'rest.night')).toEqual([{ night: null, canWatch: [{ characterId: brannId, name: 'Brann' }, { characterId: israId, name: 'Isra', hidden: true }] }]);
  });

  it('sets no condition where the campaign keeps effects by hand, and tells the DM', async () => {
    await campaign({ automation: { effects: 'manual' } });
    await broken(brannId);
    await place(brann(), isra(), goblin());
    expect((await look())!.surprise.surprised).toEqual(['isra']);
    await fight('brann', 'isra', 'goblin');
    expect(await asleepOnSheet(israId)).toBe(false);
    expect(lines().join()).toContain('Isra is asleep');
  });

  it('sends the night again to a DM\'s page that comes back, and to no player\'s', async () => {
    const night = await broken(brannId);
    for (const list of heard.values()) list.length = 0;
    for (const s of [gm, player, other]) s.emit('initiative.request_state');
    await until(() => of(gm, 'rest.night').length > 0);
    await quiet();
    expect(of(gm, 'rest.night')).toMatchObject([{ night }]);
  });
});

describe('the pace of the last travel', () => {
  const travel = (pace: string, more: object = {}) => applyTravel(campaignId, gmId, { dayId: randomUUID(), characterIds: [brannId, israId], pace, hours: 4, perCharacter: { pounds: 1, gallons: 1 }, ...more } as never);
  const hide = (tokenId: string, total: number) => call(gm, 'stealth.roll', { tokenId, typed: { total } });
  type Hidden = { tokenId: string; pace?: string; opponents: Array<{ tokenId: string; passive: number; notices: boolean; reasons?: string[] }> };
  const compare = async () => (await call(gm, 'stealth.compare')).hidden as Hidden[];
  const toMap = async (id: string) => {
    await (await signedIn(gmId)).put(`/api/campaigns/${campaignId}/maps/${id}/set-current`).expect(200);
  };
  const paces = () => of<{ pace: { pace: string } | null }>(gm, 'travel.pace').map((p) => p.pace?.pace ?? null);
  beforeEach(async () => { await campaign({ automation: { effects: 'auto' } }); await place(brann(), isra(), goblin()); });

  it('takes 5 off every passive Perception of the party at a fast pace, by name', async () => {
    await hide('goblin', 12);
    expect((await compare())[0].opponents.find((o) => o.tokenId === 'brann')).toMatchObject({ passive: 14, notices: true });
    await travel('fast');
    expect((await compare())[0].opponents.find((o) => o.tokenId === 'brann')).toMatchObject({ passive: 9, notices: false, reasons: ['Fast pace (-5)'] });
    const told = await look();
    expect(told!.pairs.every((p) => !p.characterSees)).toBe(true);
    expect(told!.surprise).toMatchObject({ surprised: ['brann', 'isra'], reasons: ['Fast pace (-5)'] });
    expect(of(gm, 'travel.pace')).toEqual([{ pace: { pace: 'fast', passivePerceptionModifier: -5, canUseStealth: false } }]);
    for (const s of [player, other]) expect(heard.get(s)!.filter(([e]) => /^(travel|encounter|effect\.hook)/.test(e))).toEqual([]);
  });

  it('counts for traps and secret doors, and not for the creatures of the place', async () => {
    const secret = randomUUID();
    await set({ wallSegments: toJson([{ id: secret, x1: 500, y1: 0, x2: 500, y2: 500, type: 'door-closed', secret: true, findDc: 12 }]) });
    await travel('fast');
    expect((await call(gm, 'door.notice', { mapId, wallId: secret })).characters).toEqual([
      expect.objectContaining({ tokenId: 'brann', passive: 9, notices: false, reasons: ['Fast pace (-5)'] }), expect.objectContaining({ tokenId: 'isra', passive: 9 }),
    ]);
    await call(gm, 'travel.pace.clear');
    await travel('slow');
    await hide('brann', 8);
    expect((await compare())[0].opponents).toEqual([expect.objectContaining({ tokenId: 'goblin', passive: 9 })]);
  });

  it.each([['fast', false], ['normal', false], ['slow', true]])('at a %s pace the party sneaks: %s', async (pace, sneaks) => {
    await travel(pace);
    for (const id of ['brann', 'isra']) await hide(id, 20);
    // A look of the server's own may have told of them already.
    await settled();
    clearEncounters(campaignId);
    const told = await look();
    expect(told!.pairs.some((p) => p.creatureSees)).toBe(!sneaks);
    expect(told!.surprise.surprised).toEqual(sneaks ? ['goblin'] : []);
    const hidden = await compare();
    expect(hidden.map((h) => [h.tokenId, h.pace, h.opponents[0].notices])).toEqual(['brann', 'isra'].map((id) => [id, sneaks ? undefined : pace, !sneaks]));
    expect(lines().filter((l) => l.includes('does not sneak'))).toHaveLength(sneaks ? 0 : 2);
    if (sneaks) return;
    // Nothing is lost: with the pace cleared the totals count.
    expect(await call(gm, 'travel.pace.clear')).toEqual({ ok: true, cleared: true });
    clearEncounters(campaignId);
    expect((await look())!.surprise.surprised).toEqual(['goblin']);
  });

  it('is kept on the scene the travel led to, and goes with the next one', async () => {
    await travel('fast');
    await toMap(roadId);
    await toMap(roadId);
    expect(paces()).toEqual(['fast']);
    await toMap(mapId);
    await settled();
    expect(paces()).toEqual(['fast', null]);
  });

  it('goes with a rest, by sea, and by the DM\'s word, and a slower day takes its place', async () => {
    await travel('fast');
    await call(gm, 'time.pass', { rest: 'short' });
    await travel('fast');
    await travel('slow');
    await travel('normal', { by: 'ship', vessel: 'sailingShip' });
    await settled();
    expect(paces()).toEqual(['fast', null, 'fast', 'slow', null]);
    expect(await call(gm, 'travel.pace.clear')).toEqual({ ok: true, cleared: false });
    expect(await call(player, 'travel.pace.clear')).toMatchObject({ ok: false });
  });

  it('goes as a fight starts, once surprise is judged, and with the days between adventures', async () => {
    await travel('fast');
    await hide('goblin', 12);
    expect((await look())!.surprise.surprised).toEqual(['brann', 'isra']);
    await fight('brann', 'isra', 'goblin');
    await endCombat(server.io, dm());
    expect((await kept())?.pace).toBeUndefined();
    await travel('fast');
    // As downtime lets its days pass.
    await passTime(server.io, campaignId, { rest: 'long' });
    expect((await kept())?.pace).toBeUndefined();
  });

  it('does not count while a fight runs, nor where the campaign keeps these rules by hand', async () => {
    await travel('fast');
    await hide('goblin', 12);
    await campaign({ automation: { conditionsOnRolls: 'manual', standardActions: 'manual' } });
    expect((await compare())[0].opponents[0]).toMatchObject({ passive: 14 });
    await campaign({ automation: { effects: 'auto' } });
    await fight('brann', 'isra', 'goblin');
    expect((await compare())[0].opponents[0]).toMatchObject({ passive: 14 });
  });

  it('is sent again to a DM\'s page that comes back, and to no player\'s', async () => {
    await travel('slow');
    await settled();
    for (const list of heard.values()) list.length = 0;
    for (const s of [gm, player, other]) s.emit('initiative.request_state');
    await until(() => paces().length > 0);
    await quiet();
    expect(paces()).toEqual(['slow']);
  });
});

describe('a second group during a running fight', () => {
  const open = () => set({ wallSegments: door('door-open') });
  beforeEach(async () => {
    await set({ wallSegments: door('door-closed') });
    await place(brann(), isra(), goblin(), goblin('left out', 7), goblin('second', 12, { visible: false }), goblin('third', 13));
    await fight('brann', 'isra', 'goblin');
    await look();
    for (const list of heard.values()) list.length = 0;
  });

  it('is told as it comes into sight, without those left out as the fight began, to the DM alone', async () => {
    expect(await look()).toBeUndefined();
    await open();
    const told = await look();
    expect(told).toMatchObject({ mapId, duringFight: true });
    expect([...new Set(told!.pairs.map((p) => p.creature.tokenId))]).toEqual(['second', 'third']);
    expect(told!.pairs[0].creature.hidden).toBe(true);
    expect(told!.surpriseWhy.map((w) => w.tokenId)).toEqual(['second', 'third']);
    expect(await look()).toBeUndefined();
    await quiet();
  });

  it('is not told of one the DM takes out of the order while it stands in sight', async () => {
    await look();
    await removeCombatant(server.io, dm(), { tokenId: 'goblin' });
    expect(await look()).toBeUndefined();
  });

  it('has no hint before, and nothing where the notice is off', async () => {
    await look();
    expect(of<EncounterNear>(gm, 'encounter.near')).toEqual([]);
    await campaign({ automation: { encounters: 'off' } });
    await open();
    expect(await look()).toBeUndefined();
  });

  it('suggests surprise for the newcomers alone, against all who fight', async () => {
    for (const tokenId of ['brann', 'isra']) await call(gm, 'stealth.roll', { tokenId, typed: { total: 20 } });
    await open();
    expect((await look())!.surprise).toMatchObject({ surprised: ['second', 'third'], unknown: [] });
  });

  it('joins in one step with its initiative, and nobody who fights already is marked', async () => {
    await open();
    const { encounterId } = (await look())!;
    const answer = await call(gm, 'encounter.join', { mapId, tokenIds: ['goblin', 'second', 'third'], surprised: ['goblin', 'third'], show: ['third'] });
    expect(answer).toMatchObject({ ok: true, added: ['second', 'third'], surprised: ['third'], failed: [{ step: 'add', tokenIds: ['goblin'] }] });
    expect(answer.rolls!.flatMap((r) => r.tokenIds).sort()).toEqual(['second', 'third']);
    const { active, combatants } = getState(campaignId);
    expect(active).toBe(true);
    expect(combatants.filter((c) => c.surprised).map((c) => c.tokenId)).toEqual(['third']);
    expect(combatants.filter((c) => c.tokenId === 'second' || c.tokenId === 'third').every((c) => c.initiative !== null)).toBe(true);
    await settled();
    expect(of(gm, 'encounter.closed')).toEqual([{ encounterId, reason: 'joined' }]);
    // The hidden one stays the DM's.
    for (const s of [player, other]) expect(JSON.stringify(heard.get(s))).not.toContain('second');
  });

  it('is refused to a player, outside a fight, and for who fights already', async () => {
    expect(await call(player, 'encounter.join', { mapId, tokenIds: ['second'] })).toEqual({ ok: false, error: 'Only the DM can do that with an encounter' });
    expect(await call(gm, 'encounter.join', { mapId, tokenIds: ['goblin'] })).toMatchObject({ ok: false });
    await endCombat(server.io, dm());
    expect(await call(gm, 'encounter.join', { mapId, tokenIds: ['second'] })).toMatchObject({ ok: false });
  });
});
