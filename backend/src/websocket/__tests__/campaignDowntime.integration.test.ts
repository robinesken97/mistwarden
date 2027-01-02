// Added for Mistwarden on 2026-12-25.
/**
 * The days between adventures and one long rest in 24 hours over the real routes and sockets (routes/campaignDowntime.ts,
 * services/downtime.ts, services/longRest.ts): who may, what is taken from a purse and when nothing is, a repeat, the time.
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
import { toJson } from '../../utils/prisma-json';

jest.setTimeout(30000);

const app = createTestApp();
type Who = 'gm' | 'alice' | 'bob';
const WHO: Who[] = ['gm', 'alice', 'bob'];
const ids = {} as Record<Who, string>;
const agents = {} as Record<Who, ReturnType<typeof request.agent>>;
const sockets = {} as Record<Who, ClientSocket>;
const heard: Record<Who, Array<[string, unknown]>> = { gm: [], alice: [], bob: [] };
let server: WsTestServer;
let campaignId: string, otherId: string, aldra: string, foreign: string, horror: string;

type Body = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const sheet = (more: Body = {}): Body => ({
  characterName: 'Aldra', class: 'Fighter', level: 3, race: 'Human', proficiencyBonus: 2, armorClass: 12,
  stats: Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((a) => [a, { score: 10, modifier: 0 }])),
  hp: { maximum: 30, current: 30, temporary: 0 }, deathSaves: { successes: 0, failures: 0 }, currency: { cp: 0, sp: 0, ep: 0, gp: 50, pp: 0 }, ...more,
});
const send = (route: string, body: Body, who: Who = 'gm') => agents[who].post(`/api/campaigns/${campaignId}/downtime/${route}`).send(body);
const days = (more: Body = {}, plan: Body = {}): Body => ({ days: 10, characters: [{ characterId: aldra, lifestyle: 'modest', activity: { kind: 'none' }, ...plan }], ...more });
const stored = async (id = aldra) => (await prisma.character.findUniqueOrThrow({ where: { id } })).data as Body;
const setSheet = (more: Body = {}) => prisma.character.update({ where: { id: aldra }, data: { data: toJson(sheet(more)) } });
const pass = (payload: Body) => sockets.gm.timeout(10000).emitWithAck('time.pass', payload) as Promise<{ ok: boolean; error?: string; anyway?: true }>;
const settle = () => new Promise((r) => setTimeout(r, 250));

beforeAll(async () => {
  const run = randomUUID().slice(0, 8);
  for (const who of WHO) ids[who] = (await createTestUser({ email: `downtime-${who}-${run}@test.mistwarden.local`, displayName: `Downtime ${who}` })).id;
  const campaign = async (name: string) => (await prisma.campaign.create({ data: { name, ownerId: ids.gm, vibeSettings: {}, status: 'ACTIVE', gameSystem: 'FIFTH_EDITION' } })).id;
  campaignId = await campaign(`Downtime ${run}`);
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
  server = await createWsTestServer();
  for (const who of WHO) {
    agents[who] = request.agent(app);
    expect((await agents[who].post('/api/auth/login').send({ email: (await prisma.user.findUniqueOrThrow({ where: { id: ids[who] } })).email, password: TEST_PASSWORD })).status).toBe(200);
    sockets[who] = await server.connectAndAuth(await server.loginAs(ids[who]), campaignId);
    sockets[who].onAny((event: string, payload: unknown) => heard[who].push([event, payload]));
  }
});

beforeEach(async () => {
  await prisma.campaign.update({ where: { id: campaignId }, data: { rules: { longRestLimit: true } } });
  await setSheet();
  for (const who of WHO) heard[who] = [];
});

afterAll(async () => {
  for (const s of Object.values(sockets)) s?.disconnect();
  await server?.close();
  await prisma.character.deleteMany({ where: { campaignId: { in: [campaignId, otherId] } } });
  await cleanupCampaigns([campaignId, otherId]);
  await cleanupUsers(Object.values(ids));
});

describe('the days between adventures', () => {
  it('are the DM\'s alone, and a body that does not fit is refused', async () => {
    expect((await send('preview', days(), 'alice')).status).toBe(403);
    expect((await send('apply', days({ downtimeId: 'x' }), 'bob')).status).toBe(403);
    for (const bad of [days({ days: 0 }), days({ days: 400 }), days({}, { lifestyle: 'royal' }), days({}, { activity: { kind: 'crafting', name: 'Axe' } }), days({ characters: [] })]) {
      expect((await send('preview', bad)).status).toBe(400);
    }
    expect((await send('apply', days())).status).toBe(400);
  });

  it('are worked out first with nothing written', async () => {
    const before = await stored();
    const { body } = await send('preview', days({ characters: [...days().characters, ...[foreign, horror].map((characterId) => ({ characterId, lifestyle: 'poor', activity: { kind: 'none' } }))] }));
    expect(body.characters).toMatchObject([{ name: 'Aldra', status: 'ready', totalCp: 1000, purseCp: 5000 }, { characterId: foreign, status: 'not-found' }, { status: 'by-hand' }]);
    expect(JSON.stringify(body)).not.toContain('Far Away');
    expect(await stored()).toEqual(before);
  });

  it('are taken from the purse once, however often they are sent', async () => {
    const body = days({ downtimeId: randomUUID() }, { activity: { kind: 'training', name: 'Elvish' } });
    const answers = await Promise.all([send('apply', body), send('apply', body)]);
    expect(answers.map((a) => a.body.characters[0].status).sort()).toEqual(['already-applied', 'applied']);
    expect(await stored()).toMatchObject({ currency: { gp: 30 }, downtime: { applied: [body.downtimeId], projects: [{ kind: 'training', name: 'Elvish', days: 10, of: 250 }] } });
  });

  it('are not taken again by a request sent late, after others were applied', async () => {
    const [first, ...later] = [1, 2, 3].map(() => days({ downtimeId: randomUUID() }));
    for (const body of [first, ...later]) expect((await send('apply', body)).body.characters[0].status).toBe('applied');
    const { currency } = await stored();
    expect((await send('apply', first)).body.characters[0].status).toBe('already-applied');
    expect((await stored()).currency).toEqual(currency);
  });

  it('write nothing where the purse holds too little', async () => {
    const { body } = await send('apply', days({ downtimeId: randomUUID(), passTime: true }, { lifestyle: 'aristocratic' }));
    expect(body).toMatchObject({ timePassed: false, characters: [{ status: 'short', shortCp: 5000 }] });
    expect((await stored()).currency.gp).toBe(50);
  });

  it('let the time pass once: what lasts minutes or until a long rest is over', async () => {
    const effect = (name: string, duration: object) => prisma.activeEffect.create({ data: { campaignId, targetCharacterId: aldra, remainingRounds: 'rounds' in duration ? 600 : null, effect: { name, source: { kind: 'manual', name }, modifiers: [], duration } as never } });
    await effect('Hour', { rounds: 600 });
    await effect('Rested', { until: 'long' });
    await effect('Curse', { until: 'manual' });
    const { body } = await send('apply', days({ downtimeId: randomUUID(), days: 1, passTime: true }));
    expect(body.timePassed).toBe(true);
    expect((await prisma.activeEffect.findMany({ where: { campaignId } })).map((r) => (r.effect as { name: string }).name)).toEqual(['Curse']);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
  });

  it.each(['normal', 'gritty'])('end the pace of the travel before them, with %s rests', async (restVariant) => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { rules: { restVariant }, beforeFight: { pace: { pace: 'fast' } } } });
    const { body } = await send('apply', days({ downtimeId: randomUUID(), days: 1, passTime: true }));
    const { beforeFight } = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { beforeFight: true } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { rules: {} } });
    expect([body.timePassed, beforeFight]).toEqual([true, null]);
  });

  it('tell a request sent again whether the time passed with the first, from the sheet too', async () => {
    const body = days({ downtimeId: randomUUID(), days: 1, passTime: true });
    const both = await Promise.all([send('apply', body), send('apply', body)]);
    expect(both.map((a) => a.body.timePassed)).toEqual([true, true]);
    expect((await stored()).downtime).toMatchObject({ applied: [body.downtimeId], passed: [body.downtimeId] });
    // Applied before a restart: nothing but the sheet knows of it.
    const [passed, stood, older] = [randomUUID(), randomUUID(), randomUUID()];
    await setSheet({ downtime: { applied: [stood, passed, older], passed: [passed], stood: [stood] } });
    const again = async (downtimeId: string) => (await send('apply', { ...body, downtimeId })).body;
    expect(await again(passed)).toMatchObject({ timePassed: true, characters: [{ status: 'already-applied' }] });
    expect(await again(stood)).toMatchObject({ timePassed: false, characters: [{ status: 'already-applied' }] });
    // Applied by a version that kept nothing of it: not known, and not said to have failed.
    expect(await again(older)).toMatchObject({ timePassed: null, characters: [{ status: 'already-applied' }] });
    // The next days keep it beside the id.
    const last = days({ downtimeId: randomUUID() });
    await send('apply', last);
    expect((await stored()).downtime).toMatchObject({ passed: [passed], stood: [last.downtimeId, stood] });
    expect(await again(last.downtimeId)).toMatchObject({ timePassed: false });
  });

  it('roll an activity\'s checks for the player and the DM, pay what they bring once, and tell the DM alone of a complication', async () => {
    await prisma.campaignTable.create({ data: { campaignId, name: 'Downtime complications', die: 'd4', rows: [{ from: 1, to: 4, text: 'A rival takes note' }] } });
    await setSheet({ skills: { athletics: { bonus: 20 }, insight: { bonus: -20 } } });
    const work = { kind: 'work', checks: [{ skill: 'athletics', dc: 15 }, { skill: 'insight', dc: 15 }], costCp: 0, daysNeeded: 5, gainCp: 1250, complication: 100 };
    const body = days({ downtimeId: randomUUID() }, { activity: work });
    expect((await send('preview', body, 'gm')).status).toBe(400);
    expect((await send('preview', days({}, { activity: work }))).body.characters[0]).not.toHaveProperty('ventured');
    const first = (await send('apply', body)).body.characters[0];
    expect(first).toMatchObject({ status: 'applied', ventured: { checks: [{ skill: 'athletics', passed: true }, { skill: 'insight', passed: false }], gainCp: 1250, complication: { text: 'A rival takes note' } } });
    expect((await stored()).currency).toMatchObject({ gp: 52, sp: 5 });
    // The answer was lost: the repeat does nothing more, and says what came of it.
    expect((await send('apply', body)).body.characters[0]).toMatchObject({ status: 'already-applied', ventured: first.ventured });
    expect((await stored()).currency).toMatchObject({ gp: 52, sp: 5 });
    await settle();
    const rolls = (who: Who) => heard[who].filter(([e, p]) => e.startsWith('dice.rolled') && / Check$/.test((p as { label?: string }).label ?? '')).length;
    expect([rolls('gm'), rolls('alice'), rolls('bob')]).toEqual([2, 2, 0]);
    for (const who of ['alice', 'bob'] as const) expect(JSON.stringify(heard[who])).not.toMatch(/rival|omplication/);
    // A short purse rolls nothing.
    expect((await send('apply', days({ downtimeId: randomUUID() }, { activity: { ...work, costCp: 900000 } }))).body.characters[0]).not.toHaveProperty('ventured');
    await prisma.campaignTable.deleteMany({ where: { campaignId } });
  });

  it('roll the save after recuperating for the player and the DM', async () => {
    const { body } = await send('apply', days({ downtimeId: randomUUID(), days: 3 }, { activity: { kind: 'recuperating' } }));
    expect(body.characters[0]).toMatchObject({ status: 'applied', saved: { total: expect.any(Number), passed: expect.any(Boolean) } });
    await settle();
    const rolls = (who: Who) => heard[who].filter(([e, p]) => e.startsWith('dice.rolled') && (p as { label?: string }).label?.startsWith('Recuperating')).length;
    expect([rolls('gm') > 0, rolls('alice') > 0, rolls('bob')]).toEqual([true, true, 0]);
  });
});

describe('one long rest in 24 hours', () => {
  const rest = async (who: Who = 'alice') => {
    const { character } = (await agents[who].get(`/api/characters/${aldra}`)).body;
    return agents[who].put(`/api/characters/${aldra}`).send({ data: { ...character.data, longRest: { minutes: 0 } }, updatedAt: character.updatedAt });
  };
  const told = () => heard.gm.filter(([e]) => e === 'effect.hook').map(([, p]) => (p as { text: string }).text);

  it('is counted by the campaign\'s time, and dropped after a day', async () => {
    expect((await rest()).status).toBe(200);
    expect((await pass({ rest: 'long' })).ok).toBe(true);
    expect((await stored()).longRest).toEqual({ minutes: 0, passed: true });
    await pass({ minutes: 600 });
    expect((await stored()).longRest).toEqual({ minutes: 600, passed: true });
    await pass({ minutes: 840 });
    expect((await stored()).longRest).toBeUndefined();
  });

  it('asks the DM who passes a second one, who may do it anyway', async () => {
    await setSheet({ longRest: { minutes: 540, passed: true } });
    expect(await pass({ rest: 'long' })).toEqual({ ok: false, anyway: true, error: 'One long rest in 24 hours. Aldra: the last one ended 9 hours ago' });
    expect((await stored()).longRest).toEqual({ minutes: 540, passed: true });
    expect((await pass({ rest: 'short' })).ok).toBe(true);
    expect((await pass({ rest: 'long', anyway: true })).ok).toBe(true);
    expect((await stored()).longRest).toEqual({ minutes: 1080, passed: true });
  });

  it('tells the DM alone of a second one a player takes, and lets it stand', async () => {
    await setSheet({ longRest: { minutes: 540, passed: true } });
    expect((await rest()).status).toBe(200);
    await settle();
    expect(told()).toEqual(['Aldra takes a second long rest within 24 hours: the last one ended 9 hours ago.']);
    expect(heard.alice.concat(heard.bob).filter(([e]) => e === 'effect.hook')).toEqual([]);
    expect((await stored()).longRest).toEqual({ minutes: 0 });
  });

  it('says nothing with the rule off, under another rest length, or where no time was passed', async () => {
    for (const rules of [{ longRestLimit: false }, { longRestLimit: true, restVariant: 'gritty' }]) {
      await prisma.campaign.update({ where: { id: campaignId }, data: { rules } });
      await setSheet({ longRest: { minutes: 540, passed: true } });
      expect((await pass({ rest: 'long' })).ok).toBe(true);
      await rest();
    }
    await prisma.campaign.update({ where: { id: campaignId }, data: { rules: { longRestLimit: true } } });
    await setSheet({ longRest: { minutes: 0 } });
    await rest();
    await settle();
    expect(told()).toEqual([]);
  });

  it('is the owner\'s and the DM\'s to read, and stays where a save leaves it out', async () => {
    await setSheet({ longRest: { minutes: 540, passed: true }, downtime: { projects: [{ kind: 'training', name: 'Elvish', days: 3, of: 250 }] } });
    const read = async (who: Who) => (await agents[who].get(`/api/characters/${aldra}`)).body.character;
    expect((await read('alice')).data.longRest).toEqual({ minutes: 540, passed: true });
    const { longRest: _rest, downtime: _downtime, ...older } = (await read('alice')).data;
    const saved = await agents.alice.put(`/api/characters/${aldra}`).send({ data: older });
    expect(saved.status).toBe(200);
    expect(await stored()).toMatchObject({ longRest: { minutes: 540, passed: true }, downtime: { projects: [{ name: 'Elvish' }] } });
    expect(JSON.stringify((await read('bob')).data)).not.toMatch(/longRest|Elvish/);
  });
});

describe('the table rule that a level-up needs training with a price', () => {
  const levelUp = (more: Body = {}) => agents.alice.put(`/api/characters/${aldra}`).send({ data: sheet({ level: 4, ...more }) });
  const row = () => prisma.character.findUniqueOrThrow({ where: { id: aldra }, select: { trainedForLevel: true } });
  const train = (id: string) => send('apply', days({ downtimeId: id }, { activity: { kind: 'levelTraining', costCp: 1000, daysNeeded: 10 } }));

  afterEach(async () => { await prisma.character.update({ where: { id: aldra }, data: { trainedForLevel: null } }); });

  it('is off to begin with', async () => {
    expect((await levelUp()).status).toBe(200);
  });

  it('refuses the player until the training is done, which a sheet cannot claim itself', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { rules: { levelUpTraining: true } } });
    const refused = await levelUp({ trainedForLevel: 4 });
    expect(refused.status).toBe(403);
    expect(refused.body.code).toBe('LEVEL_UP_TRAINING_REQUIRED');
    expect((await row()).trainedForLevel).toBeNull();
    expect((await train(randomUUID())).status).toBe(200);
    expect((await row()).trainedForLevel).toBe(4);
    expect((await levelUp()).status).toBe(200);
    // One level was trained for, not the next.
    expect((await levelUp({ level: 5 })).status).toBe(403);
  });

  it('charges finished training once', async () => {
    await train(randomUUID());
    const after = (await stored()).currency;
    expect((await train(randomUUID())).status).toBe(200);
    // The lifestyle alone, ten days of modest.
    expect((await stored()).currency.gp).toBe(after.gp - 10);
    expect((await row()).trainedForLevel).toBe(4);
  });

  it('lets no player move the character out, and forgets the training on a move or a removal', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { rules: { levelUpTraining: true } } });
    const assign = (who: Who, to: string | null) => agents[who].post(`/api/characters/${aldra}/assign`).send({ campaignId: to });
    const refused = await assign('alice', null);
    expect(refused.status).toBe(403);
    expect(refused.body).toMatchObject({ code: 'LEVEL_UP_TRAINING_LOCKED', message: 'Only the DM can take this character out of a campaign where level-ups need training' });
    const back = async () => {
      expect((await assign('alice', campaignId)).status).toBe(200);
      expect((await row()).trainedForLevel).toBeNull();
      await prisma.character.update({ where: { id: aldra }, data: { trainedForLevel: 4 } });
    };
    await prisma.character.update({ where: { id: aldra }, data: { trainedForLevel: 4 } });
    expect((await assign('gm', null)).status).toBe(200);
    expect((await row()).trainedForLevel).toBeNull();
    // Coming from none, as from another campaign, it brings no training along.
    await prisma.character.update({ where: { id: aldra }, data: { trainedForLevel: 4 } });
    await back();
    expect((await agents.gm.delete(`/api/campaigns/${campaignId}/members/${ids.alice}`)).status).toBe(200);
    expect((await row()).trainedForLevel).toBeNull();
    await prisma.campaignMembership.create({ data: { userId: ids.alice, campaignId, role: 'PLAYER', characterIds: [aldra] } });
    await prisma.character.update({ where: { id: aldra }, data: { campaignId } });
  });


  it('keeps the progress of the days against a player\'s save, and drops unfinished level training on leaving', async () => {
    const level = { kind: 'level', name: 'Level 4 training', days: 2, of: 10 };
    const craft = { kind: 'crafting', name: 'Chain shirt', days: 2, of: 10 };
    await setSheet({ downtime: { projects: [level, craft] } });
    const saved = await agents.alice.put(`/api/characters/${aldra}`).send({ data: sheet({ downtime: { projects: [{ ...craft, days: 9 }] } }) });
    expect(saved.status).toBe(200);
    expect((await stored()).downtime.projects).toEqual([level, craft]);
    expect((await agents.gm.post(`/api/characters/${aldra}/assign`).send({ campaignId: null })).status).toBe(200);
    expect((await stored()).downtime.projects).toEqual([craft]);
    expect((await agents.alice.post(`/api/characters/${aldra}/assign`).send({ campaignId })).status).toBe(200);
    await setSheet({ downtime: { projects: [level] } });
    expect((await agents.gm.delete(`/api/campaigns/${campaignId}/members/${ids.alice}`)).status).toBe(200);
    expect((await stored()).downtime.projects).toBeUndefined();
    await prisma.campaignMembership.create({ data: { userId: ids.alice, campaignId, role: 'PLAYER', characterIds: [aldra] } });
    await prisma.character.update({ where: { id: aldra }, data: { campaignId } });
  });

  it('writes nothing for a copy that does not fit the days', async () => {
    const copy = days({ days: 1, downtimeId: randomUUID() }, { activity: { kind: 'copying', name: 'Wish', level: 9, school: 'conjuration' } });
    const res = await send('apply', copy);
    expect(res.body.characters[0]).toMatchObject({ status: 'refused', reason: 'Copying takes 18 hours: choose at least 3 days' });
    expect((await stored()).currency.gp).toBe(50);
  });

});
