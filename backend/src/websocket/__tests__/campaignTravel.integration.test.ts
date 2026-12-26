/**
 * A day of travel over the real routes and sockets (routes/campaignTravel.ts, services/travelDay.ts): the saves the server
 * rolls, what is written in each automation mode, a repeat, death, the token and the hit point maximum, the time, and a
 * save of the sheet by a client that does not know the new fields.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { cleanupCampaigns, cleanupUsers, createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { readTokens, toJson } from '../../utils/prisma-json';
import * as effectClock from '../../services/effectClock';
import { CheckRequestSchema } from '../../validators/rollRequests';

jest.setTimeout(60000);

const app = createTestApp();
type Who = 'gm' | 'alice' | 'bob';
const WHO: Who[] = ['gm', 'alice', 'bob'];
const ids = {} as Record<Who, string>;
const agents = {} as Record<Who, ReturnType<typeof request.agent>>;
const sockets = {} as Record<Who, ClientSocket>;
const heard: Record<Who, Array<[string, unknown]>> = { gm: [], alice: [], bob: [] };
let server: WsTestServer;
let campaignId: string, otherId: string, mapId: string, aldra: string, foreign: string, horror: string;

const sheet = (more: Record<string, unknown> = {}) => ({
  characterName: 'Aldra', class: 'Fighter', level: 3, race: 'Human', proficiencyBonus: 2, armorClass: 12,
  stats: Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((a) => [a, a === 'constitution' ? { score: 12, modifier: 1 } : { score: 10, modifier: 0 }])),
  hp: { maximum: 30, current: 30, temporary: 0 }, deathSaves: { successes: 0, failures: 0 }, ...more,
});
type Body = Record<string, unknown>;
const send = (route: string, body: Body, who: Who = 'gm') => agents[who].post(`/api/campaigns/${campaignId}/travel/${route}`).send(body);
const day = (more: Body = {}): Body => ({ characterIds: [aldra], pace: 'normal', hours: 8, perCharacter: { pounds: 1, gallons: 1 }, ...more });
const stored = async (id = aldra) => (await prisma.character.findUniqueOrThrow({ where: { id } })).data as Body;
const setSheet = (more: Body = {}) => prisma.character.update({ where: { id: aldra }, data: { data: toJson(sheet(more)) } });
const setMode = (effects: string) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects } } });
const rolls = (who: Who) => heard[who].filter(([e, p]) => e.startsWith('dice.rolled') && (p as { kind?: string }).kind === 'save').map(([, p]) => p as { expression: string; label: string; purpose: string; secret: boolean });
/** The d20s of the next saves show these. */
async function withDice<T>(faces: number[], work: () => Promise<T>): Promise<T> {
  const left = [...faces];
  const real = Math.random;
  // With coverage a frame's name stands one frame deeper (dev's own runs), past the ten that are kept.
  const depth = Error.stackTraceLimit;
  Error.stackTraceLimit = 40;
  // The rolls alone: the check of an expression, the HTTP client and the sockets draw random numbers of their own.
  const random = jest.spyOn(Math, 'random').mockImplementation(() => {
    const from = new Error().stack ?? '';
    return from.includes('rollForMember') && !from.includes('parseDiceExpression') ? ((left.shift() ?? 10) - 0.5) / 20 : real();
  });
  try { return await work(); } finally { random.mockRestore(); Error.stackTraceLimit = depth; }
}
/** Everything sent so far has arrived: a public roll made last reached every socket. */
async function barrier(): Promise<void> {
  const label = randomUUID();
  await sockets.gm.timeout(10000).emitWithAck('dice.roll', { expression: '1d1', label });
  for (let i = 0; i < 200; i++) {
    if (WHO.every((who) => heard[who].some(([, p]) => (p as { label?: string } | undefined)?.label === label))) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error('the barrier roll did not arrive');
}

beforeAll(async () => {
  const run = randomUUID().slice(0, 8);
  for (const who of WHO) ids[who] = (await createTestUser({ email: `travel-${who}-${run}@test.mistwarden.local`, displayName: `Travel ${who}` })).id;
  const campaign = async (name: string) => (await prisma.campaign.create({ data: { name, ownerId: ids.gm, vibeSettings: {}, status: 'ACTIVE', gameSystem: 'FIFTH_EDITION' } })).id;
  campaignId = await campaign(`Travel ${run}`);
  otherId = await campaign(`Elsewhere ${run}`);
  const character = async (userId: string, inCampaign: string, name: string, gameSystem: 'FIFTH_EDITION' | 'HORROR_D100', data: object) =>
    (await prisma.character.create({ data: { userId, campaignId: inCampaign, name, gameSystem, data: toJson(data) } })).id;
  aldra = await character(ids.alice, campaignId, 'Aldra', 'FIFTH_EDITION', sheet());
  foreign = await character(ids.gm, otherId, 'Far Away', 'FIFTH_EDITION', sheet());
  horror = await character(ids.gm, campaignId, 'Odd One', 'HORROR_D100', { characterName: 'Odd One' });
  await prisma.campaignMembership.createMany({ data: [
    { userId: ids.gm, campaignId, role: 'GM', characterIds: [] }, { userId: ids.gm, campaignId: otherId, role: 'GM', characterIds: [] },
    { userId: ids.alice, campaignId, role: 'PLAYER', characterIds: [aldra] }, { userId: ids.bob, campaignId, role: 'PLAYER', characterIds: [] },
  ] });
  const token = { id: 'pc', name: 'Aldra', imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0, conditions: [], metadata: {}, visible: true, controlledBy: ids.alice, characterId: aldra, type: 'player', hp: null };
  mapId = (await prisma.map.create({ data: { campaignId, name: 'Road', imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none', width: 10, height: 10, gridSize: 50, annotations: [], tokens: toJson([token]) } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  for (const who of WHO) {
    agents[who] = request.agent(app);
    expect((await agents[who].post('/api/auth/login').send({ email: (await prisma.user.findUniqueOrThrow({ where: { id: ids[who] } })).email, password: TEST_PASSWORD })).status).toBe(200);
    sockets[who] = await server.connectAndAuth(await server.loginAs(ids[who]), campaignId);
    sockets[who].onAny((event: string, payload: unknown) => heard[who].push([event, payload]));
  }
});

beforeEach(async () => {
  await setMode('auto');
  await setSheet();
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).map((t) => ({ ...t, conditions: [] }))) } });
  await barrier();
  for (const who of WHO) heard[who] = [];
});

afterAll(async () => {
  for (const s of Object.values(sockets)) s?.disconnect();
  await server?.close();
  await prisma.campaign.updateMany({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.character.deleteMany({ where: { campaignId: { in: [campaignId, otherId] } } });
  await cleanupCampaigns([campaignId, otherId]);
  await cleanupUsers(Object.values(ids));
});

describe('preview', () => {
  it('answers the day and writes and rolls nothing', async () => {
    await setSheet({ inventory: [{ name: 'Rations (1 day)', quantity: 6 }, { name: 'Trail rations', quantity: 2 }, { name: 'Rope', quantity: 1 }] });
    const before = await stored();
    const res = await send('preview', day({ hours: 10, characterIds: [aldra, foreign, 'nobody', horror], check: { purpose: 'navigate', dc: 17 } }));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ miles: 30, pace: { passivePerceptionModifier: 0, canUseStealth: false }, check: { purpose: 'navigate' } });
    expect(CheckRequestSchema.parse(res.body.check.request)).toEqual({ targets: [{ characterId: aldra }], check: { kind: 'skill', skill: 'survival' }, dc: 17 });
    const [mine, far, nobody, odd] = res.body.characters;
    expect(mine).toMatchObject({ status: 'ready', saves: [{ hour: 9, dc: 11 }, { hour: 10, dc: 12 }], best: { exhaustionLevel: 0 }, worst: { exhaustionLevel: 2 }, rations: [{ name: 'Rations (1 day)', quantity: 6 }, { name: 'Trail rations', quantity: 2 }] });
    // Another campaign's character answers as one that does not exist.
    expect(far).toEqual({ ...nobody, characterId: foreign });
    expect(odd).toMatchObject({ status: 'by-hand', name: 'Odd One' });
    expect(await stored()).toEqual(before);
    await barrier();
    for (const who of WHO) expect(heard[who].map(([e]) => e).filter((e) => e !== 'dice.rolled')).toEqual([]);
  });

  it('names what the most exhausted traveller does to the miles, and changes them only when asked', async () => {
    for (const [exhaustionLevel, slowed, reason] of [[1, 24, null], [2, 12, /exhaustion 2: speed halved.* 12 miles/], [5, 0, /exhaustion 5: speed 0.* 0 miles/]] as const) {
      await setSheet({ exhaustionLevel });
      const plain = (await send('preview', day())).body;
      expect(plain.miles).toBe(24);
      expect(plain.pace.reasons).toEqual(reason ? [expect.stringMatching(reason)] : []);
      expect((await send('preview', day({ slowedByExhaustion: true }))).body.miles).toBe(slowed);
    }
  });

  it('is the DM\'s alone, as the others are', async () => {
    for (const route of ['preview', 'apply', 'confirm']) expect((await send(route, day({ dayId: 'x' }), 'alice')).status).toBe(403);
  });
});

describe('apply', () => {
  it('rolls each hour and writes the level, on the token too, once', async () => {
    const body = day({ hours: 10, dayId: randomUUID() });
    const res = await withDice([12, 8], () => send('apply', body));
    expect(res.body).toMatchObject({ mode: 'auto', miles: 30, characters: [{ status: 'applied', saves: [{ hour: 9, total: 13, passed: true }, { hour: 10, total: 9, passed: false }], after: { exhaustionLevel: 1 } }] });
    expect(await stored()).toMatchObject({ exhaustionLevel: 1, needsExhaustion: 0, daysWithoutFood: 0, lastTravelDay: body.dayId });
    expect(readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens)[0].conditions).toEqual(['Exhausted']);
    await barrier();
    // The saves are Alice's and the DM's; the DC stands in none a player reads.
    expect([rolls('gm').length, rolls('alice').length, rolls('bob').length]).toEqual([2, 2, 0]);
    expect(rolls('alice').every((r) => r.secret && r.label === 'Forced march · the save DC')).toBe(true);
    // Every member reads a PC's sheet, the food count its owner and the DM.
    const sent = (who: Who) => heard[who].filter(([e]) => e === 'character.updated').map(([, p]) => (p as { character: { data: Body } }).character.data);
    expect(sent('alice')[0]).toMatchObject({ exhaustionLevel: 1, lastTravelDay: body.dayId });
    expect(sent('bob')[0]).toMatchObject({ exhaustionLevel: 1 });
    expect(JSON.stringify(sent('bob'))).not.toMatch(/daysWithoutFood|needsExhaustion|lastTravelDay/);

    const again = await send('apply', body);
    expect(again.body.characters).toMatchObject([{ status: 'already-applied' }]);
    await barrier();
    expect(rolls('gm')).toHaveLength(2);
    expect((await stored()).exhaustionLevel).toBe(1);
  });

  it('rolls once for a double press', async () => {
    const body = day({ hours: 9, dayId: randomUUID() });
    const both = await withDice([2, 2, 2, 2], () => Promise.all([send('apply', body), send('apply', body)]));
    expect(both.map((r) => r.body.characters[0].status).sort()).toEqual(['already-applied', 'applied']);
    expect((await stored()).exhaustionLevel).toBe(1);
  });

  it('gives disadvantage once the march has led to level 3', async () => {
    await setSheet({ exhaustionLevel: 2 });
    await withDice([1, 20, 20], () => send('apply', day({ hours: 10, dayId: randomUUID() })));
    await barrier();
    expect(rolls('gm').map((r) => r.expression)).toEqual([expect.stringMatching(/^1d20/), expect.stringMatching(/^2d20kl1/)]);
  });

  it('halves the hit points with the maximum at exhaustion 4', async () => {
    await setSheet({ exhaustionLevel: 3 });
    await withDice([1, 1], () => send('apply', day({ hours: 9, dayId: randomUUID() })));
    expect(await stored()).toMatchObject({ exhaustionLevel: 4, hp: { maximum: 30, current: 15 } });
    await barrier();
    expect(heard.alice.filter(([e]) => e === 'character.hp.updated').at(-1)?.[1]).toMatchObject({ hp: { current: 15, max: 15 } });
  });

  it('writes nothing in suggest, and confirm stores the DM\'s numbers', async () => {
    await setMode('suggest');
    const dayId = randomUUID();
    const res = await withDice([1], () => send('apply', day({ hours: 9, dayId, perCharacter: { [aldra]: { pounds: 0, gallons: 1 } }, passTime: true })));
    expect(res.body).toMatchObject({ mode: 'suggest', timePassed: false, characters: [{ status: 'waiting', after: { exhaustionLevel: 1, needsExhaustion: 0, daysWithoutFood: 1 } }] });
    expect(await stored()).not.toHaveProperty('lastTravelDay');
    const confirm = { dayId, characters: [{ characterId: aldra, exhaustionLevel: 2, needsExhaustion: 1, daysWithoutFood: 1 }, { characterId: foreign, exhaustionLevel: 6, needsExhaustion: 0, daysWithoutFood: 0 }] };
    expect((await send('confirm', confirm)).body.characters).toMatchObject([{ status: 'applied' }, { status: 'not-found' }]);
    expect(await stored()).toMatchObject({ exhaustionLevel: 2, needsExhaustion: 1, daysWithoutFood: 1, lastTravelDay: dayId });
    expect(await stored(foreign)).not.toHaveProperty('exhaustionLevel');
    expect((await send('confirm', confirm)).body.characters[0].status).toBe('already-applied');
  });

  it('rolls and writes nothing in manual', async () => {
    await setMode('manual');
    const res = await send('apply', day({ hours: 12, dayId: randomUUID() }));
    expect(res.body).toMatchObject({ mode: 'manual', miles: 36, characters: [{ status: 'by-hand' }] });
    expect(await stored()).not.toHaveProperty('lastTravelDay');
    await barrier();
    expect(rolls('gm')).toEqual([]);
  });

  it('leaves exhaustion 6 to the DM\'s confirm, in auto too', async () => {
    await setSheet({ exhaustionLevel: 5, hp: { maximum: 30, current: 10, temporary: 0 } });
    const dayId = randomUUID();
    const res = await withDice([1, 1], () => send('apply', day({ hours: 9, dayId })));
    expect(res.body.characters).toMatchObject([{ status: 'waiting', after: { exhaustionLevel: 6 } }]);
    expect((await stored()).exhaustionLevel).toBe(5);
    await send('confirm', { dayId, characters: [{ characterId: aldra, ...res.body.characters[0].after }] });
    expect((await stored()).exhaustionLevel).toBe(6);
    await barrier();
    // The hit points did not move, the word that it is dead goes with them.
    expect(heard.alice.filter(([e]) => e === 'character.hp.updated').at(-1)?.[1]).toMatchObject({ hp: { dead: true } });
    expect((await send('preview', day())).body.characters).toMatchObject([{ status: 'dead' }]);
  });

  describe('the same day sent again for a character left waiting', () => {
    const saves = (res: { body: { characters: Array<{ saves: unknown }> } }) => res.body.characters[0].saves;

    it('keeps the save that would kill, and writes nothing', async () => {
      await setSheet({ exhaustionLevel: 5 });
      const body = day({ hours: 9, dayId: randomUUID() });
      const first = await withDice([1, 1], () => send('apply', body));
      const again = await withDice([20, 20], () => send('apply', body));
      expect(again.body.characters).toMatchObject([{ status: 'waiting', after: { exhaustionLevel: 6 } }]);
      expect(saves(again)).toEqual(saves(first));
      expect(await stored()).not.toHaveProperty('lastTravelDay');
      await barrier();
      expect(rolls('gm')).toHaveLength(1);
      // Other hours are another day.
      expect((await send('apply', { ...body, hours: 8 })).status).toBe(409);
    });

    it('keeps the numbers of a suggestion, until the sheet holds others', async () => {
      await setMode('suggest');
      const body = day({ hours: 9, dayId: randomUUID() });
      const first = await withDice([1], () => send('apply', body));
      const again = await withDice([20], () => send('apply', body));
      expect(again.body.characters).toMatchObject([{ status: 'waiting', after: { exhaustionLevel: 1 } }]);
      expect(saves(again)).toEqual(saves(first));
      await setSheet({ exhaustionLevel: 1 });
      expect((await withDice([20], () => send('apply', body))).body.characters).toMatchObject([{ saves: [{ passed: true }], after: { exhaustionLevel: 1 } }]);
    });

    it('rolls anew where the sheet changed while they were rolled', async () => {
      const body = day({ hours: 9, dayId: randomUUID() });
      // The DM sets a level by hand between the roll and the write.
      const roll = jest.spyOn(effectClock, 'rollRowSave').mockImplementationOnce(async () => {
        await setSheet({ exhaustionLevel: 2 });
        return { total: 5, passed: false, named: [] };
      });
      const first = await send('apply', body);
      expect(first.body.characters).toMatchObject([{ status: 'waiting', before: { exhaustionLevel: 0 }, present: { exhaustionLevel: 2 } }]);
      roll.mockRestore();
      expect(await stored()).toMatchObject({ exhaustionLevel: 2 });

      // Confirmed by the old numbers it is refused with the present ones, by those it is written.
      const { after, before, present } = first.body.characters[0];
      const confirm = (from: Body) => send('confirm', { dayId: body.dayId, characters: [{ characterId: aldra, ...after, exhaustionLevel: 3, before: from }] });
      expect((await confirm(before)).body.characters).toMatchObject([{ status: 'changed', present: { exhaustionLevel: 2, needsExhaustion: 0, daysWithoutFood: 0 } }]);
      expect(await stored()).not.toHaveProperty('lastTravelDay');
      expect((await confirm(present)).body.characters).toMatchObject([{ status: 'applied' }]);
      expect((await stored()).exhaustionLevel).toBe(3);

      // Without a confirm, the same day rolls from the sheet as it is now.
      const other = { ...body, dayId: randomUUID() };
      const changing = jest.spyOn(effectClock, 'rollRowSave').mockImplementationOnce(async () => {
        await setSheet({ exhaustionLevel: 2 });
        return { total: 5, passed: false, named: [] };
      });
      await send('apply', other);
      changing.mockRestore();
      expect((await withDice([20], () => send('apply', other))).body.characters).toMatchObject([{ status: 'applied', saves: [{ passed: true }], before: { exhaustionLevel: 2 }, after: { exhaustionLevel: 2 } }]);
    });

    it('is the same day with and without a false switch', async () => {
      await setMode('suggest');
      const body = day({ hours: 9, dayId: randomUUID() });
      await withDice([1], () => send('apply', body));
      expect((await send('apply', { ...body, hotWeather: false })).status).toBe(200);
      expect((await send('apply', { ...body, hotWeather: true })).status).toBe(409);
    });
  });

  describe('the miles of a day begun', () => {
    it('stay as they were once the levels are written', async () => {
      await setSheet({ exhaustionLevel: 1 });
      const body = day({ hours: 9, dayId: randomUUID(), slowedByExhaustion: true });
      expect((await withDice([1], () => send('apply', body))).body).toMatchObject({ miles: 27, characters: [{ status: 'applied', after: { exhaustionLevel: 2 } }] });
      const again = (await send('apply', body)).body;
      expect(again).toMatchObject({ miles: 27, characters: [{ status: 'already-applied' }] });
      expect(again.pace.reasons).toEqual([]);
    });

    it('are said by a confirm that names part of the group', async () => {
      await setMode('suggest');
      const slow = (await prisma.character.create({ data: { userId: ids.alice, campaignId, name: 'Brin', gameSystem: 'FIFTH_EDITION', data: toJson(sheet({ exhaustionLevel: 2 })) } })).id;
      const dayId = randomUUID();
      expect((await send('apply', day({ dayId, characterIds: [aldra, slow], slowedByExhaustion: true }))).body.miles).toBe(12);
      const numbers = { exhaustionLevel: 0, needsExhaustion: 0, daysWithoutFood: 0 };
      await send('confirm', { dayId, characters: [{ characterId: aldra, ...numbers }], announce: true, pace: 'normal', hours: 8 });
      await barrier();
      expect(heard.bob.filter(([e]) => e === 'chat.system').map(([, p]) => (p as { content: string }).content)).toEqual(['The group travels 12 miles at a normal pace.']);
      await prisma.character.delete({ where: { id: slow } });
    });
  });

  it('lets the time pass once and says the miles without a DC', async () => {
    const row = await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: aldra, remainingRounds: 9000, effect: { name: 'Long Light', source: { kind: 'spell', name: 'Long Light' }, modifiers: [], duration: { rounds: 9000 } } } });
    const body = day({ hours: 9, dayId: randomUUID(), passTime: true, announce: true, check: { purpose: 'forage', dc: 17 } });
    expect((await withDice([20], () => send('apply', body))).body.timePassed).toBe(true);
    expect((await send('apply', body)).body.timePassed).toBe(false);
    // The day is on a sheet of the campaign already: a second request with its id lets no more time pass.
    expect((await prisma.activeEffect.findUniqueOrThrow({ where: { id: row.id } })).remainingRounds).toBe(9000 - 9 * 600);
    await barrier();
    const said = heard.bob.filter(([e]) => e === 'chat.system').map(([, p]) => (p as { content: string }).content);
    expect(said).toEqual(['The group travels 27 miles at a normal pace.']);
    await prisma.activeEffect.delete({ where: { id: row.id } });
  });
});

describe('a save of the sheet', () => {
  it('that does not name the fields keeps them, and one that does sets them', async () => {
    await setSheet({ exhaustionLevel: 2, needsExhaustion: 1, daysWithoutFood: 2.5, lastTravelDay: 'day-1' });
    const put = (data: Body, more: Body = {}) => agents.alice.put(`/api/characters/${aldra}`).send({ data, ...more });
    expect((await put(sheet({ exhaustionLevel: 2 }))).status).toBe(200);
    expect(await stored()).toMatchObject({ needsExhaustion: 1, daysWithoutFood: 2.5, lastTravelDay: 'day-1' });
    // Lowered by hand below what hunger gave: that goes down with it, and does not come back.
    expect((await put(sheet({ exhaustionLevel: 0 }))).status).toBe(200);
    expect(await stored()).toMatchObject({ exhaustionLevel: 0, needsExhaustion: 0 });
    await setSheet({ exhaustionLevel: 2, needsExhaustion: 1, daysWithoutFood: 2.5, lastTravelDay: 'day-1' });
    const { updatedAt } = await prisma.character.findUniqueOrThrow({ where: { id: aldra } });
    expect((await put(sheet({ exhaustionLevel: 2, daysWithoutFood: 0 }), { updatedAt: updatedAt.toISOString() })).status).toBe(200);
    expect(await stored()).toMatchObject({ needsExhaustion: 1, daysWithoutFood: 0, lastTravelDay: 'day-1' });
  });
});
