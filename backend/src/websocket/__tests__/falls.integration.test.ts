// Added for Mistwarden on 2027-01-02.
/**
 * What a fall does (services/landing.ts; SRD 5.1, Falling), over real sockets: a flyer knocked prone in the air by each
 * automation setting, a fall by hand, typed dice, Slow Fall and Feather Fall before the damage, and a fall taken back.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, type WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { createTestUser } from '../../__tests__/helpers/db';
import { backgroundWork } from '../../utils/backgroundWork';
import { readTokens, toJson } from '../../utils/prisma-json';
import { openCombatEvents } from '../../services/combatEvents';
import { clearFalls } from '../../services/landing';
import { forgetFlyers } from '../../services/falls';
import { resendInitiative } from '../../services/initiative';
import { onTurnChange } from '../../services/effectClock';
import { clearOffers, type ReactionOffer } from '../../services/reactions';
import { getSocketInstance } from '../utils';
import { clearState, getState, setState, type CombatantEntry } from '../initiativeState';

jest.setTimeout(30000);

const runId = randomUUID().slice(0, 8);
type Who = 'gm' | 'alice' | 'bob';
const WHO: Who[] = ['gm', 'alice', 'bob'];
type Told = { effect: string; text: string; tokenId?: string; fall?: { id?: string; expression?: string | null; types?: true; undo?: string } };
type Reply = { ok: boolean; error?: string; fallId?: string; waits?: true; taken?: number; prone?: boolean };
let server: WsTestServer;
const ids = {} as Record<Who, string>;
let campaignId: string, mapId: string, monkId: string, mageId: string;
const sockets = {} as Record<Who, ClientSocket>;
const heard: Record<Who, Array<[string, unknown]>> = { gm: [], alice: [], bob: [] };

const stat = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });
const sheet = (name: string, level: number, more: object = {}) => ({
  characterName: name, level, race: 'Human', proficiencyBonus: 3, baseSpeed: 30, speedMode: 'computed', acMode: 'manual', armorClass: 14, conditions: [],
  stats: { strength: stat(10), dexterity: stat(14), constitution: stat(12), intelligence: stat(16), wisdom: stat(14), charisma: stat(10) },
  hp: { maximum: 200, current: 200, temporary: 0 }, deathSaves: { successes: 0, failures: 0 }, ...more,
});
const monk = () => sheet('Kesh', 6, { classes: [{ name: 'Monk', level: 6 }], featuresAndTraits: [{ name: 'Slow Fall', origin: { kind: 'class', owner: 'Monk', level: 4 } }] });
const mage = () => sheet('Ilse', 5, {
  classes: [{ name: 'Wizard', level: 5 }],
  spellcasting: { ability: 'intelligence', slots: { 1: { total: 2, expended: 0 } }, spells: [{ name: 'Feather Fall', level: 1, prepared: true }] },
});
const tok = (id: string, x: number, more: Record<string, unknown> = {}) => ({
  id, name: id, imageUrl: '', position: { x, y: 1 }, size: { width: 1, height: 1 }, rotation: 0, metadata: {}, visible: true, layer: 'token', conditions: [] as string[], controlledBy: null, characterId: null, type: 'npc',
  disposition: 'hostile', hp: { current: 200, max: 200, temp: 0 }, statBlock: { ac: 12, speed: '10 ft., fly 60 ft.' }, ...more,
});
const kesh = (more: Record<string, unknown> = {}) => tok('kesh', 4, { characterId: monkId, controlledBy: ids.alice, type: 'player', disposition: null, hp: null, statBlock: null, ...more });
const ilse = (more: Record<string, unknown> = {}) => tok('ilse', 6, { characterId: mageId, controlledBy: ids.bob, type: 'player', disposition: null, hp: null, statBlock: null, ...more });
const harpy = (more: Record<string, unknown> = {}) => tok('harpy', 2, { elevation: 40, ...more });
const ally = (id: string, x: number, more: Record<string, unknown> = {}) => tok(id, x, { disposition: 'friendly', elevation: 40, ...more });

const tokenOf = async (id: string) => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === id)!;
const hpOf = async (id: string) => ((await prisma.character.findUniqueOrThrow({ where: { id } })).data as unknown as ReturnType<typeof sheet>).hp.current;
const slotsUsed = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: mageId } })).data as unknown as ReturnType<typeof mage> & { spellcasting: { slots: Record<string, { expended: number }> } }).spellcasting.slots['1'].expended;
const ask = (who: Who, event: string, payload: unknown) => sockets[who].timeout(10000).emitWithAck(event, payload) as Promise<Reply>;
const quiet = async () => { await backgroundWork.finished(); await new Promise((resolve) => setTimeout(resolve, 250)); };
const lines = (who: Who) => heard[who].filter(([e, p]) => e === 'effect.hook' && (p as Told).effect === 'Falling').map(([, p]) => p as Told);
const cards = (who: Who) => heard[who].filter(([e]) => e === 'reaction.offer').map(([, p]) => p as ReactionOffer);
const use = (who: Who, card: ReactionOffer, option = card.options![0].key) => ask(who, 'reaction.resolve', { id: card.id, choice: 'use', option });
const automation = (value: Record<string, string>) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: value } });

/** These tokens on the map and in a fight, each looked at once while it still flies. */
async function stage(list: Array<ReturnType<typeof tok>>): Promise<void> {
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(list) } });
  setState(campaignId, {
    active: true, round: 1, currentTokenId: list[0].id, turnId: randomUUID(),
    combatants: list.map((t): CombatantEntry => ({ tokenId: t.id, mapId, name: t.id, imageUrl: '', initiative: 10, hp: null, type: t.type as 'npc', disposition: null, characterId: t.characterId as string | null })),
  });
  await resendInitiative(campaignId);
  await quiet();
  for (const who of WHO) heard[who] = [];
}
/** Knock these prone by hand on the map, and let the server look. */
async function knock(...tokenIds: string[]): Promise<void> {
  const list = readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).map((t) => (tokenIds.includes(t.id) ? { ...t, conditions: ['Prone'] } : t));
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(list) } });
  await resendInitiative(campaignId);
  await quiet();
}

beforeAll(async () => {
  for (const who of WHO) ids[who] = (await createTestUser({ email: `falls-${who}-${runId}@test.mistwarden.local`, displayName: `Falls ${who}` })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Falls ${runId}`, ownerId: ids.gm, vibeSettings: {}, gameSystem: 'FIFTH_EDITION', status: 'ACTIVE' } })).id;
  const make = async (userId: string, name: string) => (await prisma.character.create({ data: { userId, campaignId, name, gameSystem: 'FIFTH_EDITION', data: {} } })).id;
  monkId = await make(ids.alice, 'Kesh');
  mageId = await make(ids.bob, 'Ilse');
  await prisma.campaignMembership.createMany({ data: [
    { userId: ids.gm, campaignId, role: 'GM', characterIds: [] }, { userId: ids.alice, campaignId, role: 'PLAYER', characterIds: [monkId] }, { userId: ids.bob, campaignId, role: 'PLAYER', characterIds: [mageId] },
  ] });
  mapId = (await prisma.map.create({ data: { campaignId, name: 'Cliff', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 40, height: 20, gridSize: 50, annotations: [], tokens: toJson([]), fogEnabled: false } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  for (const who of WHO) {
    sockets[who] = await server.connectAndAuth(await server.loginAs(ids[who]), campaignId);
    sockets[who].onAny((event: string, payload: unknown) => { heard[who].push([event, payload]); });
  }
});

beforeEach(async () => {
  clearOffers();
  clearFalls();
  clearState(campaignId);
  forgetFlyers(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.character.update({ where: { id: monkId }, data: { data: toJson(monk()) } });
  await prisma.character.update({ where: { id: mageId }, data: { data: toJson(mage()) } });
  await automation({ effects: 'auto' });
});

afterAll(async () => {
  for (const s of Object.values(sockets)) s?.disconnect();
  await server?.close();
  clearOffers();
  clearFalls();
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: Object.values(ids) } } });
});

describe('a flyer that cannot stay up', () => {
  it('auto: is on the ground with the damage of its height, and lies prone', async () => {
    await stage([harpy({ statBlock: { ac: 12, speed: '10 ft., fly 60 ft.' } })]);
    const list = readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens);
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(list.map((t) => ({ ...t, conditions: ['Grappled'] }))) } });
    await resendInitiative(campaignId);
    await quiet();
    const fallen = await tokenOf('harpy');
    const lost = 200 - fallen.hp!.current;
    expect([fallen.elevation, lost >= 4 && lost <= 24, fallen.conditions?.map((c) => c.toLowerCase()).includes('prone')]).toEqual([0, true, true]);
    expect(lines('gm')).toEqual([expect.objectContaining({ tokenId: 'harpy', text: `harpy fell 40 ft: ${lost} bludgeoning damage, prone.`, fall: { undo: expect.any(String) } })]);
    expect([lines('alice'), lines('bob')]).toEqual([[], []]);
  });

  it('suggest: nothing happens until the DM presses, once', async () => {
    await automation({ effects: 'suggest' });
    await stage([harpy()]);
    await knock('harpy');
    const [told] = lines('gm');
    expect(told.fall).toEqual({ id: expect.any(String), expression: '4d6' });
    expect(await tokenOf('harpy')).toMatchObject({ elevation: 40, hp: { current: 200 } });
    expect(await ask('alice', 'token.fall', { fallId: told.fall!.id })).toMatchObject({ ok: false });
    const landed = await ask('gm', 'token.fall', { fallId: told.fall!.id });
    expect(landed).toMatchObject({ ok: true, prone: true });
    expect(await tokenOf('harpy')).toMatchObject({ elevation: 0, hp: { current: 200 - landed.taken! } });
    expect(await ask('gm', 'token.fall', { fallId: told.fall!.id })).toMatchObject({ ok: false, error: 'That fall is over' });
  });

  it('manual: only says it', async () => {
    await automation({ effects: 'manual', movement: 'auto' });
    await stage([harpy()]);
    await knock('harpy');
    expect(lines('gm')).toEqual([{ effect: 'Falling', tokenId: 'harpy', text: 'harpy falls 40 ft: it is prone.' }]);
    expect(await tokenOf('harpy')).toMatchObject({ elevation: 40, hp: { current: 200 } });
  });

  it('in another game system only says it, whatever the setting, and the DM can still let it fall', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { gameSystem: 'FANTASY_D20' } });
    try {
      await stage([harpy(), ally('rider', 2, { elevation: 40, mountedOn: 'harpy' })]);
      await knock('harpy');
      expect(lines('gm')).toEqual([{ effect: 'Falling', tokenId: 'harpy', text: 'harpy falls 40 ft: it is prone.' }]);
      expect(await Promise.all(['harpy', 'rider'].map(tokenOf))).toMatchObject([{ elevation: 40, hp: { current: 200 } }, { elevation: 40, hp: { current: 200 }, mountedOn: 'harpy' }]);
      expect(await ask('gm', 'token.fall', { mapId, tokenId: 'harpy', typed: { total: 9 } })).toMatchObject({ ok: true, taken: 9 });
    } finally {
      await prisma.campaign.update({ where: { id: campaignId }, data: { gameSystem: 'FIFTH_EDITION' } });
    }
  });

  it('a creature killed in the air comes down', async () => {
    await stage([harpy({ hp: { current: 5, max: 200, temp: 0 } })]);
    expect(await ask('gm', 'token.damage', { mapId, tokenId: 'harpy', parts: [{ amount: 5 }] })).toMatchObject({ ok: true });
    await quiet();
    expect((await tokenOf('harpy')).elevation).toBe(0);
  });

  it('a mount takes its rider down with it', async () => {
    await stage([harpy(), ally('rider', 2, { elevation: 40, mountedOn: 'harpy', statBlock: { ac: 10, speed: '30 ft.' } })]);
    await knock('harpy');
    const [mount, rider] = [await tokenOf('harpy'), await tokenOf('rider')];
    expect([mount.elevation, rider.elevation]).toEqual([0, 0]);
    expect(rider.hp!.current).toBeLessThan(200);
  });
});

describe('a mount that falls with its rider', () => {
  const pair = () => [harpy(), ally('rider', 2, { elevation: 40, mountedOn: 'harpy', statBlock: { ac: 10, speed: '30 ft.' } })];
  const stop = async () => {
    const list = readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens);
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(list.map((t) => (t.id === 'harpy' ? { ...t, conditions: ['Grappled'] } : t))) } });
    await resendInitiative(campaignId);
    await quiet();
  };
  const asked = () => [heard.gm.filter(([e, p]) => e === 'effect.hook' && (p as Told).effect === 'Mount'), cards('gm')];

  it('suggest: the mount landed, its rider waits for its own fall and is not asked to come off', async () => {
    await automation({ effects: 'suggest' });
    await stage(pair());
    await stop();
    const [mount, rider] = ['harpy', 'rider'].map((id) => lines('gm').find((l) => l.tokenId === id)!.fall!.id!);
    expect(await ask('gm', 'token.fall', { fallId: mount })).toMatchObject({ ok: true, prone: true });
    await quiet();
    expect([asked(), (await tokenOf('rider')).mountedOn]).toEqual([[[], []], 'harpy']);
    expect(await ask('gm', 'token.fall', { fallId: rider })).toMatchObject({ ok: true, prone: true });
    await quiet();
    expect([asked(), (await tokenOf('rider')).mountedOn ?? null, (await tokenOf('rider')).elevation]).toEqual([[[], []], null, 0]);
  });

  it('taken back after the rider walked off, or the mount is gone, it is not on it again, and the DM is told', async () => {
    const change = async (how: (list: Awaited<ReturnType<typeof tokenOf>>[]) => object[]) => {
      const list = readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens);
      await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(how(list)) } });
    };
    for (const since of [
      (list: Awaited<ReturnType<typeof tokenOf>>[]) => list.map((t) => (t.id === 'rider' ? { ...t, position: { x: 9, y: 1 } } : t)),
      (list: Awaited<ReturnType<typeof tokenOf>>[]) => list.filter((t) => t.id !== 'harpy'),
    ]) {
      clearFalls();
      forgetFlyers(campaignId);
      await stage(pair());
      await stop();
      await change(since);
      expect(await ask('gm', 'token.fall', { undo: lines('gm').find((l) => l.tokenId === 'rider' && l.fall?.undo)!.fall!.undo })).toMatchObject({ ok: true });
      const rider = await tokenOf('rider');
      expect([rider.mountedOn ?? null, rider.elevation, lines('gm').at(-1)!.text]).toEqual([null, 0, expect.stringMatching(/rider is not on its mount again: the two are apart now\. It stays at a height of 0 ft\./)]);
    }
  });

  const stored = async (how: (t: Awaited<ReturnType<typeof tokenOf>>) => object) => {
    const list = readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens);
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(list.map(how)) } });
  };
  const fallOf = (id: string) => lines('gm').find((l) => l.tokenId === id && l.fall?.undo)!.fall!.undo;

  it('a rider that walked off and was given another height by hand: the fall\'s height is not offered', async () => {
    await stage(pair());
    await stop();
    await stored((t) => (t.id === 'rider' ? { ...t, position: { x: 9, y: 1 }, elevation: 10 } : t));
    expect(await ask('gm', 'token.fall', { undo: fallOf('rider') })).toMatchObject({ ok: true });
    const line = lines('gm').at(-1)!;
    expect([line.text, (await tokenOf('rider')).elevation]).toEqual([expect.stringContaining('It stays at a height of 10 ft.'), 10]);
    expect(line.text).not.toMatch(/elevation/);
    await ask('gm', 'token.fall', { undo: fallOf('rider') });
    expect((await tokenOf('rider')).elevation).toBe(10);
  });

  it('only the rider\'s fall taken back, it is on the mount at the mount\'s height, and goes up with that', async () => {
    await stage(pair());
    await stop();
    const heights = async () => (await Promise.all(['harpy', 'rider'].map(tokenOf))).map((t) => t.elevation ?? 0);
    expect(await ask('gm', 'token.fall', { undo: fallOf('rider') })).toMatchObject({ ok: true });
    expect([(await tokenOf('rider')).mountedOn, await heights()]).toEqual(['harpy', [0, 0]]);
    expect(await ask('gm', 'token.fall', { undo: fallOf('harpy') })).toMatchObject({ ok: true });
    expect([(await tokenOf('rider')).mountedOn, await heights()]).toEqual(['harpy', [40, 40]]);
  });

  it('a rider held up alone parts from its mount and lands on its feet', async () => {
    await stage([harpy(), ilse({ position: { x: 2, y: 1 }, elevation: 40, mountedOn: 'harpy' })]);
    await stop();
    expect(await use('bob', cards('bob')[0])).toMatchObject({ ok: true });
    await quiet();
    const rider = await tokenOf('ilse');
    expect([rider.mountedOn ?? null, rider.elevation, rider.conditions, await hpOf(mageId)]).toEqual([null, 0, [], 200]);
  });

  it('taken back, mount and rider are up again as they were', async () => {
    await stage(pair());
    await stop();
    for (const id of ['harpy', 'rider']) expect(await ask('gm', 'token.fall', { undo: lines('gm').find((l) => l.tokenId === id && l.fall?.undo)!.fall!.undo })).toMatchObject({ ok: true });
    await quiet();
    expect(await Promise.all(['harpy', 'rider'].map(tokenOf))).toMatchObject([{ elevation: 40, hp: { current: 200 } }, { elevation: 40, hp: { current: 200 }, mountedOn: 'harpy', position: { x: 2, y: 1 } }]);
  });

  it('auto: neither', async () => {
    await stage(pair());
    await stop();
    expect([asked(), (await tokenOf('rider')).mountedOn ?? null, (await tokenOf('rider')).elevation]).toEqual([[[], []], null, 0]);
  });
});

describe('by hand', () => {
  it('takes the feet and the total thrown, and no impossible one', async () => {
    await stage([harpy({ elevation: 0 })]);
    expect(await ask('gm', 'token.fall', { mapId, tokenId: 'harpy' })).toMatchObject({ ok: false });
    expect(await ask('gm', 'token.fall', { mapId, tokenId: 'harpy', feet: 30, typed: { total: 19 } })).toMatchObject({ ok: false, error: '3d6 shows 3 to 18' });
    expect(await ask('gm', 'token.fall', { mapId, tokenId: 'harpy', feet: 30, typed: { total: 11 } })).toMatchObject({ ok: true, taken: 11, prone: true });
    expect((await prisma.diceRoll.findFirst({ where: { campaignId, purpose: { contains: '(typed)' } }, orderBy: { rolledAt: 'desc' } }))?.purpose).toBe('Falling damage (bludgeoning, 30 ft) (typed)');
  });

  it('deals at most 20d6, nothing under 10 feet, and nothing leaves it standing', async () => {
    await stage([harpy({ elevation: 0 })]);
    expect(await ask('gm', 'token.fall', { mapId, tokenId: 'harpy', feet: 900, typed: { total: 121 } })).toMatchObject({ ok: false });
    expect(await ask('gm', 'token.fall', { mapId, tokenId: 'harpy', feet: 9 })).toMatchObject({ ok: true, taken: 0, prone: false });
    await stage([harpy({ statBlock: { ac: 12, speed: '10 ft., fly 60 ft.', damageImmunities: 'bludgeoning' } })]);
    expect(await ask('gm', 'token.fall', { mapId, tokenId: 'harpy' })).toMatchObject({ ok: true, taken: 0, prone: false });
    expect((await tokenOf('harpy')).conditions).toEqual([]);
  });

  it('is taken back: up again, unhurt, standing, and it does not fall at once again', async () => {
    await stage([harpy()]);
    await knock('harpy');
    const undo = lines('gm').at(-1)!.fall!.undo!;
    expect(await ask('bob', 'token.fall', { undo })).toMatchObject({ ok: false });
    expect(await ask('gm', 'token.fall', { undo })).toMatchObject({ ok: true });
    await quiet();
    expect(await tokenOf('harpy')).toMatchObject({ elevation: 40, hp: { current: 200 } });
    expect(await ask('gm', 'token.fall', { undo })).toMatchObject({ ok: false });
    // The Prone of the fall goes with it.
    await stage([harpy({ elevation: 0 })]);
    await ask('gm', 'token.fall', { mapId, tokenId: 'harpy', feet: 20 });
    expect((await tokenOf('harpy')).conditions).not.toEqual([]);
    await ask('gm', 'token.fall', { undo: lines('gm').at(-1)!.fall!.undo });
    expect((await tokenOf('harpy')).conditions).toEqual([]);
  });

  it('taken back gives what was lost: no more hit points than it had, and the temporary ones', async () => {
    const hurt = { current: 10, max: 40, temp: 5 };
    await stage([harpy({ elevation: 30, hp: hurt }), ilse()]);
    expect(await ask('gm', 'token.fall', { mapId, tokenId: 'harpy', feet: 60, typed: { total: 21 } })).toMatchObject({ ok: true, taken: 21 });
    expect((await tokenOf('harpy')).hp).toMatchObject({ current: 0, temp: 0 });
    await ask('gm', 'token.fall', { undo: lines('gm').at(-1)!.fall!.undo });
    expect((await tokenOf('harpy')).hp).toMatchObject(hurt);
  });

  it('taken back a character is as it was, one dead outright too, and keeps what it was healed meanwhile', async () => {
    const stored = async () => (await prisma.character.findUniqueOrThrow({ where: { id: mageId } })).data as unknown as ReturnType<typeof sheet>;
    const fallAndBack = async (hp: ReturnType<typeof sheet>['hp'], deathSaves: ReturnType<typeof sheet>['deathSaves'], total: number, between: () => Promise<unknown> = async () => undefined) => {
      await prisma.activeEffect.deleteMany({ where: { campaignId } });
      await prisma.character.update({ where: { id: mageId }, data: { data: toJson({ ...mage(), hp, deathSaves }) } });
      await stage([harpy({ elevation: 0 }), ilse()]);
      expect(await ask('gm', 'token.fall', { mapId, tokenId: 'ilse', feet: 200, typed: { total } })).toMatchObject({ ok: true });
      await quiet();
      const down = await stored();
      await between();
      await ask('gm', 'token.fall', { undo: lines('gm').at(-1)!.fall!.undo });
      await quiet();
      return { down, now: await stored() };
    };
    await automation({ effects: 'auto', reactions: 'manual', deathSaves: 'auto' });
    const none = { successes: 0, failures: 0 };
    const low = { maximum: 40, current: 10, temporary: 5 };
    const plain = await fallAndBack(low, none, 21);
    expect([plain.down.hp, plain.now.hp, plain.now.deathSaves, plain.now.conditions]).toEqual([{ ...low, current: 0, temporary: 0 }, low, none, []]);
    await prisma.campaign.update({ where: { id: campaignId }, data: { rules: { instantDeath: true } } });
    const dead = await fallAndBack(low, none, 80);
    expect([dead.down.deathSaves.failures, dead.now.hp, dead.now.deathSaves, dead.now.conditions]).toEqual([3, low, none, []]);
    await prisma.campaign.update({ where: { id: campaignId }, data: { rules: {} } });
    // Dying already: the failure the fall gave it goes.
    const dying = await fallAndBack({ ...low, current: 0, temporary: 0 }, { successes: 1, failures: 1 }, 21);
    expect([dying.down.deathSaves.failures, dying.now.deathSaves]).toEqual([2, { successes: 1, failures: 1 }]);
    const healed = await fallAndBack({ ...low, current: 30, temporary: 0 }, none, 21, () => ask('gm', 'character.hp.update', { characterId: mageId, delta: 4 }));
    // Left as it is and told, and back with a second press.
    const told = lines('gm').at(-1)!;
    expect([healed.down.hp.current, healed.now.hp.current, told.text]).toEqual([9, 13, 'The fall of ilse is taken back. ilse: hit points changed since: 13 stays, without the fall it would be 34.']);
    expect(await ask('gm', 'token.fall', { undo: told.fall!.undo })).toMatchObject({ ok: true });
    expect([(await stored()).hp.current, await ask('gm', 'token.fall', { undo: told.fall!.undo })]).toEqual([34, expect.objectContaining({ ok: false })]);
  });

  it('keeps its record to itself, after a restart too', async () => {
    await stage([harpy({ elevation: 30 })]);
    await ask('gm', 'token.fall', { mapId, tokenId: 'harpy', typed: { total: 9 } });
    const undo = lines('gm').at(-1)!.fall!.undo!;
    for (const who of WHO) expect(heard[who].filter(([e]) => e.startsWith('combat.event'))).toEqual([]);
    expect([await openCombatEvents(campaignId, 'GM', ids.gm), await openCombatEvents(campaignId, 'PLAYER', ids.bob)]).toEqual([[], []]);
    clearFalls();
    expect(await ask('gm', 'token.fall', { undo })).toMatchObject({ ok: true });
    await quiet();
    for (const who of WHO) expect(heard[who].filter(([e]) => e.startsWith('combat.event'))).toEqual([]);
    expect(await tokenOf('harpy')).toMatchObject({ elevation: 30, hp: { current: 200 }, conditions: [] });
  });

  it('with dice at the table a player\'s creature waits for the total in auto too', async () => {
    await automation({ effects: 'auto', dice: 'table', reactions: 'manual' });
    await stage([kesh({ elevation: 20 }), harpy()]);
    const fly = { name: 'Fly', source: { kind: 'feature', name: 'Wings' }, modifiers: [{ kind: 'set', target: 'speed.fly', value: 60 }], duration: { until: 'manual' }, tone: 'beneficial' };
    expect((await ask('gm', 'effect.apply', { targets: [{ characterId: monkId }], effect: fly })).ok).toBe(true);
    await quiet();
    await knock('kesh');
    const told = lines('gm').find((l) => l.fall?.id)!;
    expect(told.fall).toEqual({ id: expect.any(String), expression: '2d6', types: true });
    expect(await hpOf(monkId)).toBe(200);
    expect(await ask('gm', 'token.fall', { fallId: told.fall!.id, typed: { total: 9 } })).toMatchObject({ ok: true, taken: 9 });
    expect(await hpOf(monkId)).toBe(191);
  });
});

describe('before the damage', () => {
  it('Slow Fall takes five times the monk level off, for the reaction; nothing left is no prone', async () => {
    await stage([kesh({ elevation: 40 }), harpy({ elevation: 0 })]);
    expect(await ask('gm', 'token.fall', { mapId, tokenId: 'kesh', typed: { total: 24 } })).toMatchObject({ ok: true, waits: true });
    expect(await hpOf(monkId)).toBe(200);
    const [card] = cards('alice');
    expect([card.options!.map((o) => o.name), cards('bob')]).toEqual([['Slow Fall'], []]);
    expect(await use('alice', card)).toMatchObject({ ok: true });
    await quiet();
    expect([await hpOf(monkId), (await tokenOf('kesh')).elevation, (await tokenOf('kesh')).conditions]).toEqual([200, 0, []]);
    expect(getState(campaignId).combatants[0].economy?.reaction).toBe(true);
    // The reaction is used: the next fall asks nobody.
    expect(await ask('gm', 'token.fall', { mapId, tokenId: 'kesh', feet: 200, typed: { total: 50 } })).toMatchObject({ ok: true, taken: 50, prone: true });
  });

  it('a card let pass, or the DM landing it, takes the whole damage', async () => {
    await stage([kesh({ elevation: 40 })]);
    await ask('gm', 'token.fall', { mapId, tokenId: 'kesh', typed: { total: 10 } });
    expect(await ask('alice', 'reaction.resolve', { id: cards('alice')[0].id, choice: 'skip' })).toMatchObject({ ok: true });
    await quiet();
    expect(await hpOf(monkId)).toBe(190);
    await ask('gm', 'token.fall', { mapId, tokenId: 'kesh', feet: 40 });
    const waiting = lines('gm').filter((l) => l.fall?.id).at(-1)!;
    expect(await ask('gm', 'token.fall', { fallId: waiting.fall!.id, typed: { total: 20 } })).toMatchObject({ ok: true, taken: 20 });
    expect(heard.alice.filter(([e]) => e === 'reaction.resolved')).toHaveLength(2);
  });

  it('Feather Fall holds up to five within 60 feet for a slot and the reaction, no foe and none further off', async () => {
    const six = ['a', 'b', 'c', 'd', 'e', 'f'].map((id, i) => ally(id, 7 + i));
    await stage([ilse(), ...six, harpy(), ally('far', 30)]);
    await knock(...six.map((t) => t.id), 'harpy', 'far');
    const [card] = cards('bob');
    expect(card.options).toEqual([{ key: 'spell:feather fall', name: 'Feather Fall: a, b, c, d and e', slotLevels: [1] }]);
    // Those nobody can help are down already.
    expect([(await tokenOf('harpy')).elevation, (await tokenOf('far')).elevation, (await tokenOf('a')).elevation]).toEqual([0, 0, 40]);
    expect(await use('bob', card)).toMatchObject({ ok: true });
    await quiet();
    for (const id of ['a', 'b', 'c', 'd', 'e']) expect(await tokenOf(id)).toMatchObject({ elevation: 0, hp: { current: 200 } });
    expect((await tokenOf('f')).hp!.current).toBeLessThan(200);
    expect([await slotsUsed(), getState(campaignId).combatants[0].economy?.reaction]).toEqual([1, true]);
  });

  it('sinks 60 feet a round, and lands on its feet', async () => {
    await stage([ilse({ elevation: 130 }), harpy({ elevation: 0 })]);
    await ask('gm', 'token.fall', { mapId, tokenId: 'ilse' });
    expect(await use('bob', cards('bob')[0])).toMatchObject({ ok: true });
    await quiet();
    const heights = [(await tokenOf('ilse')).elevation];
    for (let i = 0; i < 2; i++) {
      await onTurnChange(getSocketInstance(), campaignId, { prev: 'harpy', next: 'ilse', roundWrapped: true });
      heights.push((await tokenOf('ilse')).elevation);
    }
    expect([heights, await hpOf(mageId), await prisma.activeEffect.count({ where: { campaignId } })]).toEqual([[70, 10, 0], 200, 0]);
  });

  it('a caster is not asked about a creature it does not see', async () => {
    await stage([ilse(), ally('shade', 7, { visible: false })]);
    await knock('shade');
    expect([cards('bob'), (await tokenOf('shade')).elevation]).toEqual([[], 0]);
    expect(JSON.stringify(heard.bob)).not.toContain('shade');
  });
});
