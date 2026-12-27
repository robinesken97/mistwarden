// Added for Mistwarden on 2026-12-21.
/**
 * Lasting changes on a character (services/lastingChanges.ts), over the socket
 * and the sheet's own save: only the DM gives or ends one, a player's save
 * keeps them, the hit points stay under the lowered maximum, a maximum of 0 is
 * said to the DM alone, a long rest and the two spells end those that say so,
 * and a copy, an export and an import keep them. A sheet from before them
 * loads and saves as it did.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupCampaigns, cleanupUsers, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { createWsTestServer, waitForEvent, type WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { GameSystem } from '../../game-systems';
import { toJson } from '../../utils/prisma-json';
import * as shared from '../../websocket/shared';
import { sheetAbilityScore } from '../../utils/rules/fifthEdition';
import type { LastingEntry } from '../../utils/rules/effects/lasting';
import { srdSpellEffect } from '../../utils/rules/effects/srdSpells';
import { getBlankCharacterTemplate } from '../../validators/game-systems';

jest.setTimeout(60000);

type Hp = { current: number; max: number };
type Answer = { ok: boolean; error?: string; id?: string; dies?: boolean; hp?: Hp | null; ended?: string[] | number };
type Sheet = Record<string, unknown> & { hp: { current: number; maximum: number; temporary: number }; activeEffects?: LastingEntry[] };

const app = createTestApp();
let server: WsTestServer;
let gmId: string;
let playerId: string;
let otherId: string;
let campaignId: string;
let aria: string;
let bram: string;
let gm: ReturnType<typeof request.agent>;
let player: ReturnType<typeof request.agent>;
const sockets = {} as Record<'gm' | 'player' | 'other' | 'spectator', ClientSocket>;
const spare: string[] = [];

const blank = (over: Record<string, unknown> = {}): Sheet => ({ ...(getBlankCharacterTemplate(GameSystem.FIFTH_EDITION) as Record<string, unknown>), characterName: 'Aria', hp: { current: 20, maximum: 20, temporary: 0 }, ...over } as Sheet);
const call = (who: keyof typeof sockets, event: string, payload: unknown) => new Promise<Answer>((resolve) => { sockets[who].emit(event, payload, resolve); });
const give = (change: object, ends = 'manual', source = 'Vampire bite', characterId = aria) => call('gm', 'character.lasting.give', { characterId, change, source, ends });
const drain = (reduceBy: number, ends?: string, source?: string) => give({ kind: 'hpMax', reduceBy }, ends, source);
const end = (payload: object, characterId = aria) => call('gm', 'character.lasting.end', { characterId, ...payload });
type Offer = { eventId: string; changes: unknown[] };
const stored = async (id = aria): Promise<Sheet> => (await prisma.character.findUniqueOrThrow({ where: { id } })).data as unknown as Sheet;
const held = async (id = aria) => ((await stored(id)).activeEffects ?? []).map((e) => e.id);
const put = (agent: typeof gm, data: unknown, extra: object = {}, id = aria) => agent.put(`/api/characters/${id}`).send({ data, ...extra });
/** Once a socket has had what was sent to it before now: a round trip of its own. Not a state request: past five a second those go unanswered. */
async function settled(who: keyof typeof sockets): Promise<void> {
  const done = waitForEvent(sockets[who], 'pong');
  sockets[who].emit('ping');
  await done;
}
/** The hit points the player is sent for what their own socket sends. */
async function hpAfter(event: string, payload: object): Promise<Hp> {
  await settled('player');
  const sent = waitForEvent<{ hp: Hp }>(sockets.player, 'character.hp.updated');
  sockets.player.emit(event, { characterId: aria, ...payload });
  return (await sent).hp;
}
/** What a socket is sent under these events during `during` and until it has settled. */
async function heard(who: keyof typeof sockets, events: string[], during: () => Promise<unknown>): Promise<Array<[string, unknown]>> {
  const got: Array<[string, unknown]> = [];
  const listen = (event: string, payload: unknown) => { if (events.includes(event)) got.push([event, payload]); };
  sockets[who].onAny(listen);
  await during();
  await settled(who);
  sockets[who].offAny(listen);
  return got;
}

beforeAll(async () => {
  // `settled` pings more than ten times a second on a quick run: the ceiling refused one, and the wait for its pong timed out.
  jest.spyOn(shared, 'withinCeiling').mockReturnValue(true);
  const stamp = randomUUID().slice(0, 8);
  const users = await Promise.all(['gm', 'player', 'other', 'spectator'].map((name) => createTestUser({ email: `lasting-${name}-${stamp}@test.mistwarden.local`, displayName: `Lasting ${name}` })));
  [gmId, playerId, otherId] = users.map((u) => u.id);
  campaignId = (await createTestCampaign(gmId, { name: `Lasting ${stamp}`, gameSystem: GameSystem.FIFTH_EDITION })).id;
  spare.push(users[3].id);
  aria = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Aria', gameSystem: 'FIFTH_EDITION', data: toJson(blank()) } })).id;
  bram = (await prisma.character.create({ data: { userId: otherId, campaignId, name: 'Bram', gameSystem: 'FIFTH_EDITION', data: toJson(blank()) } })).id;
  await prisma.campaignMembership.deleteMany({ where: { campaignId } });
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: playerId, campaignId, role: 'PLAYER', characterIds: [aria] },
    { userId: otherId, campaignId, role: 'PLAYER', characterIds: [bram] },
    { userId: users[3].id, campaignId, role: 'SPECTATOR', characterIds: [] },
  ] });
  gm = request.agent(app);
  player = request.agent(app);
  expect((await gm.post('/api/auth/login').send({ email: users[0].email, password: TEST_PASSWORD })).status).toBe(200);
  expect((await player.post('/api/auth/login').send({ email: users[1].email, password: TEST_PASSWORD })).status).toBe(200);
  server = await createWsTestServer();
  for (const [i, who] of (['gm', 'player', 'other', 'spectator'] as const).entries()) sockets[who] = await server.connectAndAuth(await server.loginAs(users[i].id), campaignId);
});

beforeEach(async () => {
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.character.update({ where: { id: aria }, data: { data: toJson(blank()) } });
  await prisma.character.update({ where: { id: bram }, data: { data: toJson(blank()) } });
});

afterAll(async () => {
  for (const s of Object.values(sockets)) s.disconnect();
  await server?.close();
  await prisma.character.deleteMany({ where: { userId: { in: [gmId, playerId, otherId] } } });
  await cleanupCampaigns([campaignId]);
  await cleanupUsers([gmId, playerId, otherId, ...spare]);
});

describe('who may give and end one', () => {
  it('the DM gives it; its owner sees it on the sheet, with the source, how it ends and when it was given', async () => {
    const got = await heard('player', ['character.updated', 'character.hp.updated'], async () => { expect(await drain(7, 'greaterRestoration')).toMatchObject({ ok: true, dies: false, hp: { current: 13, max: 13 } }); });
    const entry = { name: 'Hit point maximum reduced by 7', source: 'Vampire bite', until: 'manual', lasting: { ends: 'greaterRestoration', givenAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT.*Z$/) } };
    expect(got).toContainEqual(['character.updated', expect.objectContaining({ character: expect.objectContaining({ data: expect.objectContaining({ activeEffects: [expect.objectContaining(entry)] }) }) })]);
    expect(got).toContainEqual(['character.hp.updated', { characterId: aria, hp: { current: 13, max: 13, temp: 0 } }]);
    const read = await player.get(`/api/characters/${aria}`);
    expect(read.body.character.data.activeEffects).toEqual([expect.objectContaining(entry)]);
  });

  it.each(['player', 'other', 'spectator'] as const)('%s may do neither', async (who) => {
    const { id } = await drain(3);
    const before = await stored();
    expect(await call(who, 'character.lasting.give', { characterId: aria, change: { kind: 'hpMax', reduceBy: 1 }, source: 'Me', ends: 'manual' })).toEqual({ ok: false, error: 'Only the DM can give a lasting change' });
    expect(await call(who, 'character.lasting.end', { characterId: aria, id })).toEqual({ ok: false, error: 'Only the DM can end a lasting change' });
    expect(await stored()).toEqual(before);
  });

  it('a player\'s own save neither removes, changes nor adds one', async () => {
    await drain(7);
    const now = await stored();
    const [entry] = now.activeEffects!;
    for (const activeEffects of [[], undefined, [{ ...entry, modifiers: [] }], [{ ...entry, lasting: undefined }], [entry, { ...entry, id: 'mine' }]]) {
      expect((await put(player, { ...now, activeEffects })).status).toBe(200);
      expect((await stored()).activeEffects).toEqual([entry]);
    }
    const mine = { id: 'own', name: 'Mage Armor', until: 'long' };
    expect((await put(player, { ...now, activeEffects: [mine] })).status).toBe(200);
    expect((await stored()).activeEffects).toEqual([mine, entry]);
  });

  it('nor with the version it was loaded at; on a character in no campaign it does', async () => {
    await drain(7);
    const { body } = await player.get(`/api/characters/${aria}`);
    expect((await put(player, { ...body.character.data, activeEffects: [] }, { updatedAt: body.character.updatedAt })).status).toBe(200);
    expect(await held()).toHaveLength(1);
    const alone = await prisma.character.create({ data: { userId: playerId, name: 'Alone', gameSystem: 'FIFTH_EDITION', data: toJson(await stored()) } });
    expect((await put(player, blank(), {}, alone.id)).status).toBe(200);
    expect(await held(alone.id)).toEqual([]);
  });

  it('the DM\'s save of the sheet may remove one', async () => {
    await drain(7);
    expect((await put(gm, { ...(await stored()), activeEffects: [] })).status).toBe(200);
    expect(await held()).toEqual([]);
  });

  it('refuses what is no lasting change, another campaign\'s character and one of another system', async () => {
    for (const change of [{ kind: 'hpMax', reduceBy: 0 }, { kind: 'score', ability: 'str' }, { kind: 'score', ability: 'str', reduceBy: 1, setTo: 3 }, { kind: 'damage', level: 'vulnerability', damage: 'fire' }, { kind: 'condition', immuneTo: 'hungry' }]) {
      expect(await give(change)).toMatchObject({ ok: false });
    }
    expect(await drain(1, 'manual', '  ')).toMatchObject({ ok: false });
    expect(await drain(1, 'dawn')).toMatchObject({ ok: false });
    const elsewhere = await prisma.character.create({ data: { userId: playerId, name: 'Elsewhere', gameSystem: 'FIFTH_EDITION', data: toJson(blank()) } });
    expect(await give({ kind: 'hpMax', reduceBy: 1 }, 'manual', 'Bite', elsewhere.id)).toEqual({ ok: false, error: 'Character not found' });
    const d20 = await prisma.character.create({ data: { userId: playerId, campaignId, name: 'D20', gameSystem: 'FANTASY_D20', data: {} } });
    expect(await give({ kind: 'hpMax', reduceBy: 1 }, 'manual', 'Bite', d20.id)).toEqual({ ok: false, error: 'Lasting changes are for 5E characters' });
    await prisma.character.delete({ where: { id: d20.id } });
    expect((await stored()).activeEffects ?? []).toEqual([]);
  });
});

describe('the hit points under a lowered maximum', () => {
  it('two drains from the same source add up, given at once too', async () => {
    const answers = await Promise.all([drain(3), drain(3)]);
    expect(answers.every((a) => a.ok)).toBe(true);
    expect((await stored()).activeEffects).toHaveLength(2);
    expect((await stored()).hp).toMatchObject({ current: 14, maximum: 20 });
  });

  it('no healing, no typed number and no save lifts them over it; ending it gives the maximum back, not the hit points', async () => {
    const { id } = await drain(7);
    expect(await hpAfter('character.hp.update', { delta: -3 })).toMatchObject({ current: 10, max: 13 });
    expect(await hpAfter('character.hp.update', { delta: 10 })).toMatchObject({ current: 13, max: 13 });
    expect(await hpAfter('character.hp.update', { current: 20 })).toMatchObject({ current: 13, max: 13 });
    for (const agent of [player, gm]) {
      expect((await put(agent, { ...(await stored()), hp: { current: 20, maximum: 20, temporary: 0 } })).status).toBe(200);
      expect((await stored()).hp).toMatchObject({ current: 13, maximum: 20 });
    }
    expect(await end({ id })).toEqual({ ok: true, ended: [id], hp: { current: 13, max: 20, temp: 0 } });
    expect((await stored()).hp).toMatchObject({ current: 13, maximum: 20 });
  });

  it('counts the table\'s effects: Aid makes room, and its end caps them again', async () => {
    const aid = await call('gm', 'effect.apply', { targets: [{ characterId: aria }], effect: srdSpellEffect('aid') }) as Answer & { applied: string[] };
    expect(await drain(7)).toMatchObject({ hp: { current: 18, max: 18 } });
    expect(await call('gm', 'effect.end', { id: aid.applied[0] })).toMatchObject({ ok: true });
    expect((await stored()).hp.current).toBe(13);
  });

  it('temporary hit points and the roster are sent with the lowered maximum', async () => {
    await drain(7);
    expect(await hpAfter('character.hp.temporary', { temporary: 5 })).toEqual({ current: 13, max: 13, temp: 5 });
    const { body } = await gm.get(`/api/campaigns/${campaignId}/characters`);
    const row = body.roster.flatMap((m: { characters: Array<{ id: string; hp: Hp }> }) => m.characters).find((c: { id: string }) => c.id === aria);
    expect(row.hp).toMatchObject({ current: 13, max: 13 });
  });

  it('at a maximum of 0 the DM is told it dies, no one else, and nothing is carried out', async () => {
    const listening = (['player', 'other', 'spectator'] as const).map((who) => heard(who, ['effect.hook'], () => new Promise((resolve) => { setTimeout(resolve, 400); })));
    const hook = waitForEvent(sockets.gm, 'effect.hook');
    expect(await drain(20)).toMatchObject({ ok: true, dies: true, hp: { current: 0, max: 0 } });
    expect(await hook).toEqual({ effect: 'Vampire bite', text: 'The hit point maximum of Aria is 0: Aria dies. That is yours to carry out.' });
    expect(await Promise.all(listening)).toEqual([[], [], []]);
    const sheet = await stored();
    expect(sheet.hp).toMatchObject({ current: 0, maximum: 20 });
    expect(sheet.deathSaves).toEqual(blank().deathSaves);
  });

  it('and is told as well where an effect that held the maximum up ends', async () => {
    const aid = await call('gm', 'effect.apply', { targets: [{ characterId: aria }], effect: srdSpellEffect('aid') }) as Answer & { applied: string[] };
    expect(await drain(20)).toMatchObject({ dies: false, hp: { current: 5, max: 5 } });
    const hook = waitForEvent(sockets.gm, 'effect.hook');
    await call('gm', 'effect.end', { id: aid.applied[0] });
    expect(await hook).toMatchObject({ text: expect.stringContaining('maximum of Aria is 0') });
  });
});

it('an ability score is lowered, set, and never below 0', async () => {
  const strength = async () => { const s = await stored(); return sheetAbilityScore(s, 'strength', (s.stats as { strength: { score: number } }).strength.score); };
  const base = await strength();
  await give({ kind: 'score', ability: 'str', reduceBy: 3 }, 'longRest', 'Shadow');
  await give({ kind: 'score', ability: 'str', reduceBy: 3 }, 'longRest', 'Shadow');
  expect(await strength()).toBe(base - 6);
  await give({ kind: 'score', ability: 'str', reduceBy: 30 }, 'longRest', 'Shadow');
  expect(await strength()).toBe(0);
});

describe('what ends them', () => {
  const four = async () => {
    const ids: Record<string, string> = {};
    for (const ends of ['shortRest', 'longRest', 'greaterRestoration', 'removeCurse', 'manual']) ids[ends] = (await drain(1, ends)).id!;
    return ids;
  };

  it('a spell ends what it can end, those offered of them, or the one named', async () => {
    const ids = await four();
    const second = (await drain(1, 'longRest')).id!;
    // A drain is no curse: Remove Curse ends the one marked for it alone. Greater Restoration ends any lowered maximum.
    expect(await end({ by: 'removeCurse' })).toMatchObject({ ok: true, ended: [ids.removeCurse] });
    expect(await end({ by: 'removeCurse', id: ids.manual })).toEqual({ ok: false, error: 'That spell does not end that change' });
    expect(await end({ by: 'greaterRestoration', id: second })).toMatchObject({ ok: true, ended: [second] });
    expect(await end({ by: 'greaterRestoration', ids: [ids.manual] })).toMatchObject({ ok: true, ended: [ids.manual] });
    expect(await held()).toEqual([ids.shortRest, ids.longRest, ids.greaterRestoration]);
    expect(await end({ by: 'greaterRestoration' })).toMatchObject({ ok: true, ended: [ids.shortRest, ids.longRest, ids.greaterRestoration] });
    expect(await end({ by: 'greaterRestoration' })).toMatchObject({ ok: true, ended: [] });
    expect(await end({ id: 'gone' })).toEqual({ ok: false, error: 'Lasting change not found' });
    expect(await end({})).toMatchObject({ ok: false });
  });

  it('an ending that changes no number sends the sheet alone', async () => {
    const { id } = await give({ kind: 'curse', name: 'Mummy rot' }, 'removeCurse', 'Mummy');
    const events = ['character.updated', 'character.hp.updated', 'initiative.state'];
    expect((await heard('player', events, () => end({ id }))).map(([e]) => e)).toEqual(['character.updated']);
    const drained = (await drain(3)).id!;
    expect((await heard('player', events, () => end({ id: drained }))).map(([e]) => e)).toEqual(['character.updated', 'character.hp.updated']);
  });

  it('so does giving a curse, or one borne already, and time that lowers nothing', async () => {
    const events = ['character.updated', 'character.hp.updated', 'initiative.state'];
    const sent = async (during: () => Promise<unknown>) => (await heard('player', events, during)).map(([e]) => e);
    expect(await sent(() => give({ kind: 'curse', name: 'Mummy rot', daily: '1d4' }, 'longRest', 'Mummy'))).toEqual(['character.updated']);
    expect(await sent(() => give({ kind: 'curse', name: 'Mummy rot', daily: '1d4' }, 'longRest', 'Mummy'))).toEqual(['character.updated']);
    expect(await sent(() => call('gm', 'time.pass', { minutes: 60 }))).toEqual(['character.updated']);
    expect(await sent(() => call('gm', 'time.pass', { minutes: 1380 }))).toEqual(['character.updated', 'character.hp.updated']);
    await prisma.character.update({ where: { id: aria }, data: { data: toJson(blank()) } });
    await give({ kind: 'curse', name: 'Hex' }, 'longRest', 'Hag');
    expect(await sent(() => call('gm', 'time.pass', { rest: 'long' }))).toEqual(['character.updated']);
    await drain(3, 'longRest');
    expect(await sent(() => call('gm', 'time.pass', { rest: 'long' }))).toEqual(['character.updated', 'character.hp.updated']);
  });

  it('a rest from the sheet takes what it ended off the DM\'s open card, and tells no player; a plain save says nothing', async () => {
    const ids = await four();
    const events = ['character.lasting.closed'];
    const rested = { ...(await stored()), activeEffects: [] };
    expect(await heard('gm', events, () => put(player, rested))).toEqual([]);
    const closed = waitForEvent(sockets.gm, 'character.lasting.closed');
    expect(await heard('player', events, () => put(player, rested, { rest: 'long' }))).toEqual([]);
    expect(await closed).toEqual({ characterId: aria, ids: expect.arrayContaining([ids.shortRest, ids.longRest]) });
  });

  it('a long rest on the player\'s own sheet ends exactly those, whatever the save sent, and a plain save none', async () => {
    const ids = await four();
    const others = [ids.greaterRestoration, ids.removeCurse, ids.manual];
    const all = [ids.shortRest, ids.longRest, ...others];
    const rested = { ...(await stored()), hp: { current: 20, maximum: 20, temporary: 0 }, activeEffects: [] };
    expect((await put(player, rested)).status).toBe(200);
    expect(await held()).toEqual(all);
    expect((await put(player, rested, { rest: 'dawn' })).status).toBe(400);
    // A save during the rest that still holds them ends none.
    expect((await put(player, await stored(), { rest: 'long' })).status).toBe(200);
    expect(await held()).toEqual(all);
    expect((await put(player, rested, { rest: 'short' })).status).toBe(200);
    expect(await held()).toEqual([ids.longRest, ...others]);
    expect((await put(player, rested, { rest: 'long' })).status).toBe(200);
    expect(await held()).toEqual(others);
    expect((await stored()).hp).toMatchObject({ current: 17, maximum: 20 });
  });

  it('a rest the DM lets pass ends them on every character, a short one those that end with one, an hour none', async () => {
    const ids = await four();
    const brams = (await give({ kind: 'score', ability: 'wis', setTo: 3 }, 'longRest', 'Curse', bram)).id!;
    expect(await call('gm', 'time.pass', { minutes: 60 })).toMatchObject({ ended: 0 });
    expect(await call('gm', 'time.pass', { rest: 'short' })).toMatchObject({ ended: 1 });
    expect(await held()).toEqual([ids.longRest, ids.greaterRestoration, ids.removeCurse, ids.manual]);
    expect(await held(bram)).toEqual([brams]);
    expect(await call('gm', 'time.pass', { rest: 'long' })).toMatchObject({ ok: true, ended: 2 });
    expect(await held()).toEqual([ids.greaterRestoration, ids.removeCurse, ids.manual]);
    expect(await held(bram)).toEqual([]);
  });

  it('with the clock by hand a rest ends none: the DM is told, no one else', async () => {
    const { automation } = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { automation: true } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { ...(automation as object), effectClock: 'manual' } } });
    try {
      const { id } = await drain(2, 'longRest');
      const hook = waitForEvent(sockets.gm, 'effect.hook');
      expect(await heard('player', ['effect.hook'], async () => { expect(await call('gm', 'time.pass', { rest: 'long' })).toMatchObject({ ok: true, ended: 0 }); })).toEqual([]);
      expect(await hook).toEqual({ effect: 'Vampire bite', text: 'Aria, Hit point maximum reduced by 2: a long rest ends it. End it by hand.' });
      expect(await held()).toEqual([id]);
    } finally {
      await prisma.campaign.update({ where: { id: campaignId }, data: { automation: automation ?? undefined } });
    }
  });

  it('a Constitution lowered until the maximum is 0 is told to the DM as a drain is', async () => {
    const stats = { ...(blank().stats as object), constitution: { score: 10, modifier: 0 } };
    await prisma.character.update({ where: { id: aria }, data: { data: toJson(blank({ level: 4, classes: [{ name: 'Wizard', level: 4 }], stats, hp: { current: 8, maximum: 8, temporary: 0 } })) } });
    const told = waitForEvent<{ text: string }>(sockets.gm, 'effect.hook');
    expect(await give({ kind: 'score', ability: 'con', setTo: 1 }, 'greaterRestoration', 'Withering')).toMatchObject({ ok: true, dies: true, hp: { current: 0, max: 0 } });
    expect((await told).text).toBe('The hit point maximum of Aria is 0: Aria dies. That is yours to carry out.');
  });

  it('a curse with a daily loss lowers the maximum for each 24 hours, in one entry, until it is 0', async () => {
    const { id } = await give({ kind: 'curse', name: 'Mummy rot', daily: '1d4' }, 'removeCurse', 'Rotting Fist');
    expect(await give({ kind: 'curse', name: 'Mummy rot', daily: '1d4' }, 'removeCurse', 'Rotting Fist')).toMatchObject({ ok: true, id });
    const lost = async () => 20 - (await stored()).hp.current;
    await call('gm', 'time.pass', { rest: 'long' });
    await call('gm', 'time.pass', { minutes: 900 });
    expect(await lost()).toBe(0);
    const told = waitForEvent<{ text: string }>(sockets.gm, 'effect.hook');
    await call('gm', 'time.pass', { minutes: 60 });
    expect((await told).text).toMatch(/^24 hours of Mummy rot on Aria: its hit point maximum falls by [1-4] \(1d4\)\.$/);
    expect(await lost()).toBeGreaterThanOrEqual(1);
    expect(await held()).toEqual([id]);
    const hooks = await heard('gm', ['effect.hook'], async () => { for (let i = 0; i < 20; i++) await call('gm', 'time.pass', { minutes: 1440 }); });
    // The death is said once, not each day after.
    expect(hooks.filter(([, p]) => (p as { text: string }).text.includes('is 0'))).toHaveLength(1);
    expect((await stored()).hp).toMatchObject({ current: 0, maximum: 20 });
    // A long downtime stops at what a sheet may store, so the sheet still saves.
    const worn = await stored();
    await prisma.character.update({ where: { id: aria }, data: { data: toJson({ ...worn, activeEffects: [{ ...worn.activeEffects![0], modifiers: [{ kind: 'bonus', target: 'hpMax', amount: -998 }] }] }) } });
    for (let i = 0; i < 3; i++) await call('gm', 'time.pass', { minutes: 1440 });
    expect((await stored()).activeEffects![0].modifiers).toEqual([{ kind: 'bonus', target: 'hpMax', amount: -999 }]);
    expect((await put(player, await stored())).status).toBe(200);
    expect(await end({ by: 'removeCurse' })).toMatchObject({ ended: [id], hp: { max: 20 } });
  });
});

describe('Greater Restoration and Remove Curse cast at its bearer', () => {
  let mapId: string;
  const tok = (id: string, characterId: string, controlledBy: string, x: number) => ({
    id, name: id, imageUrl: '', position: { x, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
    conditions: [], metadata: {}, visible: true, controlledBy, characterId, type: 'player', hp: null,
  });
  const cast = (name: string) => call('player', 'combat.request', { kind: 'cast', mapId, actorTokenId: 'aria-t', targetTokenIds: ['bram-t'], spell: { name, slotLevel: 5 } });
  const mode = (effects: string) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: toJson({ effects }) } });
  const curse = (name: string) => give({ kind: 'curse', name }, 'removeCurse', 'Mummy', bram);

  beforeAll(async () => {
    mapId = (await prisma.map.create({ data: {
      campaignId, name: 'Hall', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 1000, height: 1000, gridSize: 50, annotations: [], fogEnabled: false,
      tokens: toJson([tok('aria-t', aria, playerId, 1), tok('bram-t', bram, otherId, 2)]),
    } })).id;
    await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  });
  afterAll(async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null, automation: toJson({}) } });
    await prisma.combatEvent.deleteMany({ where: { campaignId } });
    await prisma.map.deleteMany({ where: { campaignId } });
  });

  it('asks the DM alone which one ends, and tells the caster nothing', async () => {
    await mode('suggest');
    const { id } = await curse('Mummy rot');
    let answer: Answer | undefined;
    const got = await heard('player', ['character.lasting.offer', 'effect.hook'], async () => {
      const offered = waitForEvent(sockets.gm, 'character.lasting.offer');
      answer = await cast('Remove Curse');
      expect(await offered).toEqual({ characterId: bram, eventId: expect.any(String), name: 'Bram', by: 'removeCurse', changes: [{ id, ids: [id], name: 'Mummy rot', source: 'Mummy', kind: 'curse' }] });
    });
    expect(got).toEqual([]);
    expect(answer).toEqual({ ok: true, eventId: expect.any(String), groupId: null });
    expect(await held(bram)).toEqual([id]);
    // Where the spell ends none of what is borne, nothing is asked.
    await prisma.character.update({ where: { id: bram }, data: { data: toJson(blank()) } });
    await give({ kind: 'damage', level: 'resistance', damage: 'fire' }, 'manual', 'Blessing', bram);
    expect(await heard('gm', ['character.lasting.offer'], () => cast('Remove Curse'))).toEqual([]);
  });

  // The DM's own cast, of a token of no character of theirs.
  const dmCast = (name: string, targetTokenIds = ['bram-t']) => call('gm', 'combat.request', { kind: 'cast', mapId, actorTokenId: 'aria-t', targetTokenIds, spell: { name, slotLevel: 5 } });
  const offer = () => waitForEvent<Offer>(sockets.gm, 'character.lasting.offer');

  it('on automatic ends the one that fits the DM\'s cast, and asks where two do', async () => {
    await mode('auto');
    await curse('Mummy rot');
    const told = waitForEvent<{ text: string }>(sockets.gm, 'effect.hook');
    await dmCast('Remove Curse');
    expect((await told).text).toBe('Remove Curse ends Mummy rot on Bram.');
    expect(await held(bram)).toEqual([]);
    await curse('Mummy rot');
    await curse('Lycanthropy');
    const offered = offer();
    await dmCast('Remove Curse');
    expect((await offered).changes).toHaveLength(2);
    expect(await held(bram)).toHaveLength(2);
  });

  it('asks the DM for a player\'s cast on automatic too, the one fit included', async () => {
    await mode('auto');
    await curse('Mummy rot');
    const offered = offer();
    await cast('Remove Curse');
    expect((await offered).changes).toHaveLength(1);
    expect(await held(bram)).toHaveLength(1);
  });

  it('offers one choice for all reductions of one score, and a lowered maximum whatever ends it', async () => {
    await mode('suggest');
    const str = async (reduceBy: number, source: string) => (await give({ kind: 'score', ability: 'str', reduceBy }, 'longRest', source, bram)).id!;
    const ids = [await str(2, 'Shadow'), await str(3, 'Ray')];
    const hp = (await give({ kind: 'hpMax', reduceBy: 4 }, 'longRest', 'Vampire bite', bram)).id!;
    await give({ kind: 'score', ability: 'int', setTo: 3 }, 'manual', 'Feeblemind', bram);
    const offered = offer();
    await cast('Greater Restoration');
    expect((await offered).changes).toEqual([
      { id: ids[0], ids, name: 'Strength reduced by 5', source: 'Shadow, Ray', kind: 'scoreLower', ability: 'str', amount: 5 },
      { id: hp, ids: [hp], name: 'Hit point maximum reduced by 4', source: 'Vampire bite', kind: 'hpMax' },
    ]);
  });

  it('keeps two casts apart, and one answer closes a cast\'s card for every DM', async () => {
    await mode('suggest');
    const rot = (await curse('Mummy rot')).id!;
    const second = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
    try {
      const both = Promise.all([offer(), waitForEvent<Offer>(second, 'character.lasting.offer')]);
      await cast('Remove Curse');
      const [one, other] = await both;
      expect(other).toEqual(one);
      const next = offer();
      await cast('Remove Curse');
      const two = await next;
      expect(two.eventId).not.toBe(one.eventId);

      const answer = (socket: ClientSocket, payload: object) => new Promise<Answer>((resolve) => { socket.emit('character.lasting.end', { characterId: bram, by: 'removeCurse', ...payload }, resolve); });
      const closed = waitForEvent(second, 'character.lasting.closed');
      // The first DM skips: nothing ends, and the second DM's answer to the same card does nothing either.
      expect(await answer(sockets.gm, { eventId: one.eventId, ids: [] })).toMatchObject({ ok: true, ended: [] });
      expect(await closed).toEqual({ characterId: bram, ids: [], eventId: one.eventId });
      expect(await answer(second, { eventId: one.eventId, ids: [rot] })).toMatchObject({ ok: true, ended: [], repeated: true });
      expect(await held(bram)).toEqual([rot]);
      expect(await answer(second, { eventId: two.eventId, ids: [rot] })).toMatchObject({ ok: true, ended: [rot] });
    } finally {
      second.disconnect();
    }
  });

  it('asks nothing of a creature that is no character, and names at most one, two with Twinned Spell', async () => {
    await mode('auto');
    await curse('Mummy rot');
    expect(await dmCast('Remove Curse', ['bram-t', 'aria-t'])).toEqual({ ok: false, error: 'Remove Curse names at most 1 creature' });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([tok('aria-t', aria, playerId, 1), { ...tok('npc-t', bram, otherId, 2), characterId: null, controlledBy: null, type: 'npc' }]) } });
    try {
      expect(await heard('gm', ['character.lasting.offer', 'effect.hook'], async () => { expect(await dmCast('Remove Curse', ['npc-t'])).toMatchObject({ ok: true }); await new Promise((r) => setTimeout(r, 300)); })).toEqual([]);
      expect(await held(bram)).toHaveLength(1);
    } finally {
      await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([tok('aria-t', aria, playerId, 1), tok('bram-t', bram, otherId, 2)]) } });
    }
  });

  it('leaves the hit points of a form alone', async () => {
    const hp = { current: 20, maximum: 20, temporary: 0, form: { name: 'Wolf', current: 11, maximum: 11 } };
    await prisma.character.update({ where: { id: bram }, data: { data: toJson(blank({ hp })) } });
    const { id } = await give({ kind: 'hpMax', reduceBy: 4 }, 'longRest', 'Vampire bite', bram);
    expect((await stored(bram)).hp).toMatchObject({ current: 16, form: { current: 11, maximum: 11 } });
    expect(await end({ by: 'greaterRestoration', ids: [id!] }, bram)).toMatchObject({ ok: true, ended: [id] });
    expect((await stored(bram)).hp).toMatchObject({ current: 16, form: { current: 11, maximum: 11 } });
  });

  it('by hand does nothing', async () => {
    await mode('manual');
    await curse('Mummy rot');
    expect(await heard('gm', ['character.lasting.offer', 'effect.hook'], async () => { await cast('Remove Curse'); await new Promise((r) => setTimeout(r, 300)); })).toEqual([]);
    expect(await held(bram)).toHaveLength(1);
  });
});

describe('they go with the sheet', () => {
  it('into a copy, an exported file imported again, and out of the campaign and back', async () => {
    await drain(7, 'removeCurse');
    await give({ kind: 'condition', immuneTo: 'poisoned' }, 'manual', 'Blessing');
    const entries = (await stored()).activeEffects;
    const copy = await player.post(`/api/characters/${aria}/copy`).send({});
    expect(copy.status).toBe(201);
    expect(copy.body.character.data.activeEffects).toEqual(entries);
    // The app's export is the character's sheet as it is read (frontend utils/character-export.ts).
    const file = (await player.get(`/api/characters/${aria}`)).body.character;
    const made = await player.post('/api/characters').send({ name: 'Aria again', gameSystem: file.gameSystem, data: { ...file.data, hp: { ...file.data.hp, current: 20 } } });
    expect(made.status).toBe(201);
    expect(made.body.character.data).toMatchObject({ activeEffects: entries, hp: { current: 13, maximum: 20 } });
    expect((await player.post(`/api/characters/${aria}/assign`).send({ campaignId: null })).status).toBe(200);
    expect((await stored()).activeEffects).toEqual(entries);
    await prisma.character.update({ where: { id: aria }, data: { campaignId } });
  });
});

it('a character stored before them loads and saves unchanged', async () => {
  const old = blank({
    hp: { current: 15, maximum: 20, temporary: 3 },
    activeEffects: [{ id: 'a', name: 'Bless', until: 'long' }, { id: 'b', name: 'Old set', modifiers: [{ kind: 'set', target: 'score.str', value: 19 }] }],
  });
  for (const data of [old, blank()]) {
    await prisma.character.update({ where: { id: aria }, data: { data: toJson(data) } });
    const before = await stored();
    const read = (await player.get(`/api/characters/${aria}`)).body.character.data;
    expect(read).toEqual(before);
    expect((await put(player, read)).status).toBe(200);
    expect(await stored()).toEqual(before);
    expect(sheetAbilityScore(before, 'strength', 10)).toBe(data === old ? 19 : 10);
  }
});
