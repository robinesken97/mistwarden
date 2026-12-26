// Added for Mistwarden on 2026-12-25.
/**
 * Traps that attack, deal two kinds of damage and give a condition no save prevents, over the socket
 * (services/trapAttacks.ts, areaZones.ts zoneDamage): the SRD's Poison Darts, Poison Needle and Falling Net with fixed
 * dice, a 1 and a 20, an unknown Armor Class, every automation mode, and what a stored trigger or card from before keeps.
 * That no player learns of any of it is roleLeakSweep's.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { readTokens, toJson } from '../../utils/prisma-json';
import { tokenCentre } from '../../utils/tokenCentre';
import type { AreaDamageEvent } from '../../services/areaZones';
import type { TriggerFiredEvent, TriggerResolvedEvent } from '../../services/areaTriggers';
import { areaForArchive } from '../../services/mapAreas';
import { NewAreaSchema } from '../../validators/areas';

jest.setTimeout(30000);

const runId = randomUUID().slice(0, 8);
const FRAME = { width: 20, height: 20, gridSize: 50, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0 };
let server: WsTestServer;
let gmId: string;
let gmEmail: string;
let playerId: string;
let campaignId: string;
let mapId: string;
let heroId: string;
let gm: ClientSocket;
let player: ClientSocket;
let heardGm: Array<[string, unknown]> = [];
let heard: Array<[string, unknown]> = [];

type Answer = { ok: boolean; error?: string; id?: string };
const call = (socket: ClientSocket, event: string, payload: unknown) => new Promise<Answer>((resolve) => { socket.emit(event, payload, resolve); });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const of = <T>(event: string, list = heardGm) => list.filter(([e]) => e === event).map(([, p]) => p as T);
async function until(check: () => boolean | Promise<boolean>, what: string): Promise<void> {
  for (let i = 0; i < 120; i++) { if (await check()) return; await sleep(40); }
  throw new Error(`timed out waiting for ${what}; heard ${JSON.stringify(heardGm).slice(-1500)}`);
}
const tok = (id: string, x: number, y: number, extra: Record<string, unknown> = {}) => ({
  id, name: id, imageUrl: '', position: { x, y }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
  conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', disposition: 'hostile',
  hp: { current: 60, max: 60, temp: 0 }, statBlock: { ac: 15, abilities: { str: 10, dex: 10, con: 10 } }, ...extra,
});
const setTokens = (tokens: object[]) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens) } });
const tokenNow = async (id: string) => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === id)!;
const hpOf = async (id: string) => (await tokenNow(id)).hp?.current;
const setMode = (attackDamage: 'auto' | 'suggest' | 'manual') => prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto', attackDamage } } });

// The dice, in the order they are rolled: a face of a die, or `pick` for which creature is picked.
const real = Math.random;
let queue: number[] = [];
const d = (sides: number, ...faces: number[]) => faces.map((f) => (f - 0.5) / sides);
const pick = (nth: number, among: number) => [(nth + 0.5) / among];
const dice = (...rolls: number[][]) => { queue = rolls.flat(); };

/** A trap on the square (10, 10). */
const trap = async (over: Record<string, unknown>) => {
  const { x, y } = tokenCentre({ position: { x: 10, y: 10 }, size: { width: 1, height: 1 } }, FRAME);
  const placed = await call(gm, 'area:add', { mapId, area: { kind: 'trigger', shape: 'cube', sizeFt: 5, anchorX: x, anchorY: y, label: 'Trap', onceOnly: false, ...over } });
  expect(placed.error).toBeUndefined();
  return placed.id!;
};
const DARTS = {
  attack: { bonus: 8, count: 4, targets: 'random', rangeFt: 10 }, damage: '1d4', damageType: 'piercing', damageOnSave: 'full', extraDamage: '2d10', extraDamageType: 'poison', extraDamageOnSave: 'half',
  saveAbility: 'con', saveDc: 15, magical: false, label: 'Darts',
};
/** Set it off at a creature, and the card. */
const fire = async (areaId: string, tokenId: string | null) => {
  const before = of('trigger.fired').length;
  expect(await call(gm, 'trigger.fire', { mapId, areaId, tokenId })).toMatchObject({ ok: true });
  await until(() => of('trigger.fired').length > before, 'the card');
  return of<TriggerFiredEvent>('trigger.fired').at(-1)!;
};
const resolve = (card: { id: string }) => call(gm, 'trigger.resolve', { id: card.id, choice: 'resolve' });
const attacks = () => of<TriggerResolvedEvent>('trigger.resolved').at(-1)!.attacks;
const dealt = () => of<AreaDamageEvent>('area.damage');
const said = () => of<{ text: string }>('effect.hook').map((h) => h.text);

beforeAll(async () => {
  // Only for the dice and the pick: the socket client draws numbers of its own, and an expression is tried out once before it is rolled.
  jest.spyOn(Math, 'random').mockImplementation(() => {
    const stack = new Error().stack ?? '';
    const caller = stack.includes('parseDiceExpression') ? '' : stack.split('\n').slice(1).find((line) => !/jest-mock|integration\.test/.test(line)) ?? '';
    return (/dice-parser|trapAttacks\.ts/.test(caller) ? queue.shift() : undefined) ?? real();
  });
  const users = await Promise.all(['gm', 'p'].map((name) =>
    createTestUser({ email: `strike-${name}-${runId}@test.mistwarden.local`, displayName: `Strike ${name}` })));
  gmEmail = users[0].email;
  [gmId, playerId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Strike ${runId}`, ownerId: gmId, vibeSettings: {}, status: 'ACTIVE', gameSystem: 'FIFTH_EDITION' } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] }, { userId: playerId, campaignId, role: 'PLAYER', characterIds: [] },
  ] });
  heroId = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Hero', gameSystem: 'FIFTH_EDITION', npc: false, data: {} } })).id;
  mapId = (await prisma.map.create({ data: { campaignId, name: 'Hall', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 20, gridSize: 50, annotations: [], tokens: [], fogEnabled: false } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
  gm.onAny((e: string, p: unknown) => { heardGm.push([e, p]); });
  player.onAny((e: string, p: unknown) => { heard.push([e, p]); });
});

beforeEach(async () => {
  queue = [];
  await prisma.mapArea.deleteMany({ where: { mapId } });
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.triggerCard.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.character.update({ where: { id: heroId }, data: { data: toJson({ characterName: 'Hero', level: 5, armorClass: 15, stats: { constitution: { score: 10 } }, hp: { current: 60, maximum: 60, temporary: 0 } }) } });
  await setMode('auto');
  await setTokens([tok('goblin', 10, 10), tok('far', 2, 2)]);
  heardGm = [];
  heard = [];
});

afterAll(async () => {
  jest.restoreAllMocks();
  gm?.disconnect();
  player?.disconnect();
  await server?.close();
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId] } } });
  await prisma.$disconnect();
});

describe('Poison Darts', () => {
  it('makes four attacks on random creatures near it, and deals each hit with its save', async () => {
    const card = await fire(await trap(DARTS), 'goblin');
    expect(of('trigger.fired')).toHaveLength(1);
    expect(card).toMatchObject({ tokenId: 'goblin', attack: DARTS.attack, extra: { dice: '2d10', damageType: 'poison' }, damageOnSave: 'full' });
    // 9, 17, 3 and 15 against AC 15. Then each hit: 1d4, 2d10, and its save, failed (5), made (18), failed (2).
    const swing = (face: number) => [...pick(0, 1), ...d(20, face)];
    dice(swing(9), swing(17), swing(3), swing(15), d(4, 3), d(10, 6, 5), d(20, 5), d(4, 2), d(10, 6, 5), d(20, 18), d(4, 1), d(10, 1, 2), d(20, 2));
    expect(await resolve(card)).toMatchObject({ ok: true });
    await until(() => dealt().length === 3, 'three hits');
    expect(attacks()).toEqual([[9, 17, 'hit'], [17, 25, 'hit'], [3, 11, 'miss'], [15, 23, 'hit']].map(([face, total, outcome]) => ({ tokenId: 'goblin', name: 'goblin', face, total, ac: 15, outcome })));
    // 3 + 11; 2 + half of 11, the piercing whole; 1 + 3.
    expect(dealt().map((e) => [e.amount, e.applied, e.save!.passed])).toEqual([[14, true, false], [7, true, true], [4, true, false]]);
    expect(dealt()[1].parts).toEqual([{ dice: '1d4', type: 'piercing', onSave: 'full', amount: 2 }, { dice: '2d10', type: 'poison', onSave: 'half', amount: 5 }]);
    expect(await hpOf('goblin')).toBe(60 - 25);
  });

  it('picks among the creatures in range, the same one again if it falls so, none farther off and no object', async () => {
    await setTokens([tok('goblin', 10, 10), tok('orc', 11, 10), tok('crate', 9, 10, { type: 'object' }), tok('far', 10, 14)]);
    const card = await fire(await trap(DARTS), 'far');
    dice(pick(1, 2), d(20, 2), pick(0, 2), d(20, 2), pick(1, 2), d(20, 2), pick(1, 2), d(20, 2));
    await resolve(card);
    await until(() => of('trigger.resolved').length === 1, 'the answer');
    expect(attacks()!.map((a) => a.tokenId)).toEqual(['orc', 'goblin', 'orc', 'orc']);
  });

  it('rolls nothing with nobody in range, and tells the DM', async () => {
    await setTokens([tok('far', 2, 2)]);
    await resolve(await fire(await trap(DARTS), null));
    await until(() => said().length === 1, 'the line');
    expect(said()[0]).toBe('Darts: 4 attack rolls at +8, and nobody within 10 feet to hit.');
    expect(attacks()).toBeUndefined();
    expect(await prisma.diceRoll.count({ where: { campaignId } })).toBe(0);
  });
});

describe('an attack roll', () => {
  const blade = (over: Record<string, unknown> = {}) => trap({ attack: { bonus: 5, count: 1, targets: 'trigger' }, damage: '1d8+2', damageType: 'slashing', extraDamage: '3', extraDamageType: 'fire', label: 'Blade', ...over });

  it('misses on a 1 whatever the Armor Class, and a 20 hits with the dice of both parts doubled', async () => {
    await setTokens([tok('goblin', 10, 10, { statBlock: { ac: 1 } }), tok('wall', 10, 11, { statBlock: { ac: 40 } })]);
    const id = await blade({ extraDamage: '1d6' });
    const first = await fire(id, 'goblin');
    dice(pick(0, 1), d(20, 1));
    await resolve(first);
    await until(() => of('trigger.resolved').length === 1, 'the miss');
    expect(attacks()![0]).toMatchObject({ total: 6, outcome: 'miss' });
    const second = await fire(id, 'wall');
    dice(pick(0, 1), d(20, 20), d(8, 4, 5), d(6, 1, 2));
    await resolve(second);
    await until(() => dealt().length === 1, 'the critical hit');
    expect(attacks()![0]).toMatchObject({ total: 25, ac: 40, outcome: 'hit' });
    // Said to the DM who applies it by hand: at 0 hit points it is two failed death saves.
    expect(dealt()[0]).toMatchObject({ dice: '2d8+2+2d6', amount: 14, tokenId: 'wall', critical: true });
  });

  it('makes its rolls at each creature of a burst', async () => {
    await setTokens([tok('goblin', 10, 10), tok('orc', 11, 10), tok('far', 2, 2)]);
    const id = await blade({ attack: { bonus: 5, count: 2, targets: 'trigger' }, burstFt: 10 });
    await fire(id, 'goblin');
    await until(() => of('trigger.fired').length === 2, 'both cards');
    for (const card of of<TriggerFiredEvent>('trigger.fired')) {
      dice(pick(0, 1), d(20, 2), pick(0, 1), d(20, 3));
      await resolve(card);
    }
    await until(() => of('trigger.resolved').length === 2, 'both answers');
    expect(of<TriggerResolvedEvent>('trigger.resolved').map((r) => r.attacks!.map((a) => a.tokenId)).sort()).toEqual([['goblin', 'goblin'], ['orc', 'orc']]);
  });

  it('applies nothing without a known Armor Class, and tells the DM the total', async () => {
    await setTokens([tok('goblin', 10, 10, { statBlock: undefined })]);
    const card = await fire(await blade(), 'goblin');
    dice(pick(0, 1), d(20, 12));
    await resolve(card);
    await until(() => said().length === 1, 'the line');
    expect(said()[0]).toBe('Blade: 17 to hit goblin, whose Armor Class is not known. Compare it by hand; a hit: 1d8+2 slashing damage; 3 fire damage.');
    expect(attacks()![0]).toMatchObject({ total: 17, ac: null, outcome: null });
    expect(dealt()).toEqual([]);
    expect(await hpOf('goblin')).toBe(60);
  });

  it('proposes in suggest, and rolls nothing in manual', async () => {
    const id = await blade({ magical: false });
    await setMode('suggest');
    const card = await fire(id, 'goblin');
    dice(pick(0, 1), d(20, 15), d(8, 4));
    await resolve(card);
    await until(() => dealt().length === 1, 'the proposal');
    expect(dealt()[0]).toMatchObject({ mode: 'suggest', amount: 9, applied: false, damageType: null, magical: false });
    expect(dealt()[0]).not.toHaveProperty('critical');
    expect(await hpOf('goblin')).toBe(60);
    await setMode('manual');
    const rolls = await prisma.diceRoll.count({ where: { campaignId } });
    await resolve(await fire(id, 'goblin'));
    await until(() => said().length === 1, 'what is owed');
    expect(said()[0]).toBe('Blade: make 1 attack roll at +5, at goblin. A hit: 1d8+2 slashing damage; 3 fire damage.');
    expect(await prisma.diceRoll.count({ where: { campaignId } })).toBe(rolls);
    expect(dealt()).toHaveLength(1);
  });

  it('is made and dealt once for two answers at once', async () => {
    const card = await fire(await blade({ attack: { bonus: 20, count: 1, targets: 'trigger' }, damage: '7' }), 'goblin');
    dice(pick(0, 1), d(20, 10));
    const answers = await Promise.all([resolve(card), resolve(card)]);
    expect(answers.map((a) => a.ok).sort()).toEqual([false, true]);
    await until(() => dealt().length === 1, 'the hit');
    await sleep(300);
    expect(await hpOf('goblin')).toBe(50);
    expect(await prisma.diceRoll.count({ where: { campaignId, kind: 'attack' } })).toBe(1);
  });
});

describe('Poison Needle', () => {
  const needle = (over: Record<string, unknown> = {}) => trap({
    damage: '1', damageType: 'piercing', damageOnSave: 'full', extraDamage: '2d10', extraDamageType: 'poison', extraDamageOnSave: 'full',
    saveAbility: 'con', saveDc: 15, condition: 'poisoned', conditionLasts: 'rounds', conditionRounds: 600, magical: false, label: 'Needle', ...over,
  });

  it('deals 1 and 2d10 whatever the save, and poisons for an hour on a failure', async () => {
    const id = await needle();
    const first = await fire(id, 'goblin');
    dice(d(10, 6, 5), d(20, 3));
    await resolve(first);
    await until(async () => (await tokenNow('goblin')).conditions?.includes('Poisoned') ?? false, 'poisoned');
    expect(dealt()[0]).toMatchObject({ dice: '1+2d10', amount: 12, applied: true });
    expect(await prisma.activeEffect.findFirst({ where: { campaignId, targetTokenId: 'goblin' } })).toMatchObject({ remainingRounds: 600 });
    const second = await fire(id, 'far');
    dice(d(10, 6, 5), d(20, 19));
    await resolve(second);
    await until(() => dealt().length === 2, 'the second');
    expect(dealt()[1]).toMatchObject({ amount: 12, save: { passed: true } });
    await sleep(200);
    expect((await tokenNow('far')).conditions).toEqual([]);
  });

  it('is one hit on a character, each kind meeting its own defense; and its damage is not magical', async () => {
    const sheet = { characterName: 'Hero', level: 5, armorClass: 15, stats: { constitution: { score: 10 } }, hp: { current: 60, maximum: 60, temporary: 0 },
      activeEffects: [{ name: 'Ward', source: { kind: 'feature', name: 'Ward' }, modifiers: [{ kind: 'resist', level: 'immunity', damage: ['piercing'], nonmagical: true }, { kind: 'resist', level: 'resistance', damage: ['poison'] }] }] };
    await prisma.character.update({ where: { id: heroId }, data: { data: toJson(sheet) } });
    await setTokens([tok('hero', 10, 10, { type: 'player', controlledBy: playerId, characterId: heroId, statBlock: undefined, hp: null })]);
    const card = await fire(await needle({ damage: '9' }), 'hero');
    dice(d(10, 6, 5), d(20, 3));
    await resolve(card);
    await until(() => dealt().length === 1, 'the hit');
    const { data } = await prisma.character.findUniqueOrThrow({ where: { id: heroId } });
    // 9 piercing meets the immunity to what is not magical; 11 poison is halved to 5.
    expect((data as { hp: { current: number } }).hp.current).toBe(55);
    expect(of('character.hp.updated', heard)).toHaveLength(1);
  });
});

describe('Falling Net', () => {
  const net = { conditionAlways: 'restrained', condition: 'prone', conditionLasts: 'removed', saveAbility: 'str', saveDc: 10, escapeDc: 13, escapeAbility: 'str', label: 'Net' };
  const conditions = async () => ((await tokenNow('goblin')).conditions ?? []).map((c) => c.toLowerCase()).sort();

  it('restrains whatever the save, and knocks prone on a failure', async () => {
    const passed = await fire(await trap(net), 'goblin');
    dice(d(20, 15));
    await resolve(passed);
    await until(async () => (await conditions()).includes('restrained'), 'restrained');
    await until(() => said().some((t) => t.includes('success')), 'the save');
    expect(await conditions()).toEqual(['restrained']);
    expect(said()).toContain('Net: goblin, restrained. To get free: a Strength check, DC 13.');

    const failed = await fire((await prisma.mapArea.findFirstOrThrow({ where: { mapId } })).id, 'goblin');
    dice(d(20, 4));
    await resolve(failed);
    await until(async () => (await conditions()).length === 2, 'both');
    expect(await conditions()).toEqual(['prone', 'restrained']);
    // One row each, and the reminder on the net's own names the check without its DC.
    const effects = (await prisma.activeEffect.findMany({ where: { campaignId, targetTokenId: 'goblin' } })).map((r) => r.effect as { hooks?: unknown; escape?: unknown });
    const rows = effects.map((e) => JSON.stringify(e));
    expect(rows).toHaveLength(2);
    expect(rows.filter((r) => r.includes('Strength check to get free'))).toHaveLength(1);
    expect(rows.find((r) => r.includes('Strength check'))).toContain('"condition":"restrained"');
    expect(JSON.stringify(effects.map((e) => e.hooks))).not.toMatch(/\bDC\b|\b13\b/);
    // The one the check is for carries it, so the creature can try (`effect.escape`); the fall has none.
    expect(effects.flatMap((e) => (e.escape ? [e.escape] : []))).toEqual([{ dc: 13, ability: 'str' }]);
    expect(rows.find((r) => r.includes('"escape"'))).toContain('"condition":"restrained"');
  });

  it('tells the DC to who controls the creature it holds, and lets them try to get free', async () => {
    await setTokens([tok('goblin', 10, 10, { controlledBy: playerId, statBlock: { abilities: { str: 30 } } }), tok('far', 2, 2)]);
    const card = await fire(await trap({ ...net, condition: null, conditionLasts: null, saveAbility: null, saveDc: null, escapeDc: 10 }), 'goblin');
    await resolve(card);
    await until(async () => (await conditions()).includes('restrained'), 'restrained');
    const row = await prisma.activeEffect.findFirstOrThrow({ where: { campaignId, targetTokenId: 'goblin' } });
    await until(() => of<{ effects: Array<{ id: string; effect: { escape?: unknown } }> }>('effects.state', heard).some((s) => s.effects.some((e) => e.id === row.id && JSON.stringify(e.effect.escape) === '{"dc":10,"ability":"str"}')), 'the DC');
    expect(await call(player, 'effect.escape', { effectId: row.id, tokenId: 'goblin', requestId: 'try-1' })).toMatchObject({ ok: true, free: true, dc: 10 });
    expect(await conditions()).toEqual([]);
  });

  it('restrains whoever an attack hits, and nobody it misses', async () => {
    const id = await trap({ conditionAlways: 'restrained', attack: { bonus: 0, count: 1, targets: 'trigger' }, label: 'Snare' });
    const miss = await fire(id, 'goblin');
    dice(pick(0, 1), d(20, 14));
    await resolve(miss);
    await until(() => of('trigger.resolved').length === 1, 'the miss');
    await sleep(200);
    expect(await conditions()).toEqual([]);
    const hit = await fire(id, 'goblin');
    dice(pick(0, 1), d(20, 15));
    await resolve(hit);
    await until(async () => (await conditions()).includes('restrained'), 'restrained');
    expect(dealt()).toEqual([]);
  });

  it.each([
    ['whatever the save', { conditionAlways: 'restrained' }, [] as number[]],
    ['on two failed saves', { condition: 'restrained', conditionLasts: 'removed', saveAbility: 'str', saveDc: 10 }, d(20, 2)],
  ])('given twice by two hits, %s, is gone as its effect ends', async (_how, gives, save) => {
    const card = await fire(await trap({ attack: { bonus: 20, count: 2, targets: 'trigger' }, label: 'Snare', ...gives }), 'goblin');
    dice(pick(0, 1), d(20, 10), pick(0, 1), d(20, 10), save, save);
    await resolve(card);
    await until(() => said().filter((t) => t.includes('restrained')).length >= 2 || of('area.damage').length >= 2, 'both hits');
    await sleep(300);
    expect(await conditions()).toEqual(['restrained']);
    const rows = await prisma.activeEffect.findMany({ where: { campaignId } });
    expect(rows).toHaveLength(1);
    expect(await call(gm, 'effect.end', { id: rows[0].id })).toMatchObject({ ok: true });
    await until(async () => (await conditions()).length === 0, 'free');
  });

  it('waits for the DM in suggest, and is only said in manual', async () => {
    const id = await trap({ conditionAlways: 'restrained', label: 'Net' });
    await setMode('suggest');
    await resolve(await fire(id, 'goblin'));
    await until(() => said().length === 1, 'the proposal');
    expect(await prisma.activeEffect.findMany({ where: { campaignId }, select: { pending: true } })).toEqual([{ pending: true }]);
    expect(await conditions()).toEqual([]);
    await setMode('manual');
    await resolve(await fire(id, 'far'));
    await until(() => said().length === 2, 'the line');
    expect(said()[1]).toBe('Net: far, restrained, whatever the save says.');
  });
});

describe('a pit', () => {
  const pit = (over: Record<string, unknown> = {}) => trap({ fallFt: 20, magical: false, label: 'Pit', ...over });
  const conditions = async (id = 'goblin') => ((await tokenNow(id)).conditions ?? []).map((c) => c.toLowerCase());
  const immune = (what: Record<string, unknown>) => tok('goblin', 10, 10, { statBlock: { ac: 15, abilities: { str: 10, dex: 10, con: 10 }, ...what } });

  it('deals the fall beside its spikes, and leaves the creature prone', async () => {
    const card = await fire(await pit({ extraDamage: '2d10', extraDamageType: 'piercing' }), 'goblin');
    expect(card).toMatchObject({ fallFt: 20, extra: { dice: '2d10', damageType: 'piercing' } });
    dice(d(10, 6, 5), d(6, 3, 4));
    await resolve(card);
    await until(async () => (await conditions()).includes('prone'), 'prone');
    expect(dealt()).toEqual([expect.objectContaining({ dice: '2d10+2d6', damageType: null, rolled: 18, amount: 18, applied: true, parts: [
      { dice: '2d10', type: 'piercing', amount: 11 }, { dice: '2d6', type: 'bludgeoning', onSave: 'full', amount: 7 },
    ] })]);
    expect(await hpOf('goblin')).toBe(60 - 18);
    expect((await tokenNow('goblin')).position).toEqual({ x: 10, y: 10 });
    // Prone from the fall lasts until it stands up, and ends with its effect.
    const [row] = await prisma.activeEffect.findMany({ where: { campaignId } });
    expect(await call(gm, 'effect.end', { id: row.id })).toMatchObject({ ok: true });
    await until(async () => (await conditions()).length === 0, 'standing');
  });

  it('is one hit on a character too, prone with it', async () => {
    await setTokens([tok('hero', 10, 10, { type: 'player', controlledBy: playerId, characterId: heroId, statBlock: undefined, hp: null })]);
    const card = await fire(await pit({ damage: '2d10', damageType: 'piercing' }), 'hero');
    dice(d(10, 6, 5), d(6, 3, 4));
    await resolve(card);
    await until(() => said().some((t) => t.includes('prone')), 'prone');
    const { data } = await prisma.character.findUniqueOrThrow({ where: { id: heroId } });
    expect((data as { hp: { current: number } }).hp.current).toBe(60 - 18);
    expect(JSON.stringify(data).toLowerCase()).toContain('prone');
    expect(of('character.hp.updated', heard)).toHaveLength(1);
  });

  it('has a passed save lessen the poison alone: the fall and the spikes stay whole', async () => {
    const card = await fire(await pit({ fallFt: 10, damage: '2d10', damageType: 'piercing', damageOnSave: 'full', extraDamage: '4d10', extraDamageType: 'poison', extraDamageOnSave: 'half', saveAbility: 'con', saveDc: 13 }), 'goblin');
    dice(d(10, 6, 5), d(10, 5, 5, 5, 6), d(6, 5), d(20, 18));
    await resolve(card);
    await until(() => dealt().length === 1, 'the hit');
    expect(dealt()[0]).toMatchObject({ rolled: 37, amount: 11 + 10 + 5, save: { passed: true } });
    expect(dealt()[0].parts!.map((p) => p.amount)).toEqual([11, 10, 5]);
  });

  it('with nothing but a fall resolves; a save that leaves nothing of the rest leaves the fall', async () => {
    const card = await fire(await pit({ fallFt: 200, saveAbility: 'dex', saveDc: 10 }), 'goblin');
    dice(Array.from({ length: 20 }, () => d(6, 1)).flat(), d(20, 20));
    await resolve(card);
    await until(async () => (await conditions()).includes('prone'), 'prone');
    expect(dealt()[0]).toMatchObject({ dice: '20d6', damageType: 'bludgeoning', amount: 20, save: { passed: true } });
  });

  it.each([
    ['an immunity', { damageImmunities: 'bludgeoning' }, 4, 60 - 11],
    ['half of 1', { damageResistances: 'bludgeoning' }, 1, 60 - 11],
  ])('leaves a creature standing that takes nothing from the fall by %s, whatever the spikes do', async (_why, defense, face, left) => {
    await setTokens([immune(defense)]);
    const card = await fire(await pit({ fallFt: 10, extraDamage: '2d10', extraDamageType: 'piercing' }), 'goblin');
    dice(d(10, 6, 5), d(6, face));
    await resolve(card);
    await until(() => dealt().length === 1, 'the hit');
    await sleep(300);
    expect(await hpOf('goblin')).toBe(left);
    expect(await conditions()).toEqual([]);
  });

  // A werewolf's immunity and a gargoyle's resistance, and Stoneskin's words in a stat block.
  const FROM_ATTACKS = 'bludgeoning, piercing, and slashing from nonmagical attacks';
  const STONESKIN = 'nonmagical bludgeoning, piercing, and slashing (from stoneskin)';
  it.each([
    ['an immunity to nonmagical attacks', { damageImmunities: `${FROM_ATTACKS} not made with silvered weapons` }, 4 + 11, true],
    ['a resistance to nonmagical attacks', { damageResistances: FROM_ATTACKS }, 4 + 11, true],
    ['a plain resistance to bludgeoning', { damageResistances: 'bludgeoning' }, 2 + 11, true],
    ['a resistance to nonmagical damage', { damageResistances: STONESKIN }, 2 + 5, true],
  ])('meets %s as damage no attack deals', async (_what, defense, lost, falls) => {
    await setTokens([immune(defense)]);
    const card = await fire(await pit({ fallFt: 10, extraDamage: '2d10', extraDamageType: 'piercing' }), 'goblin');
    dice(d(10, 6, 5), d(6, 4));
    await resolve(card);
    await until(() => dealt().length === 1, 'the hit');
    await until(async () => (await conditions()).includes('prone') === falls, 'prone');
    expect(await hpOf('goblin')).toBe(60 - lost);
    expect(dealt()[0]).toMatchObject({ magical: false, attack: false });
  });

  it('the save of a trap is no attack either, its attack roll is one', async () => {
    await setTokens([immune({ damageImmunities: FROM_ATTACKS })]);
    const roof = await fire(await trap({ damage: '2d10', damageType: 'bludgeoning', saveAbility: 'dex', saveDc: 15, magical: false }), 'goblin');
    dice(d(10, 6, 5), d(20, 2));
    await resolve(roof);
    await until(() => dealt().length === 1, 'the roof');
    expect(await hpOf('goblin')).toBe(60 - 11);
    const blade = await fire(await trap({ attack: { bonus: 5, count: 1, targets: 'trigger' }, damage: '9', damageType: 'slashing', magical: false }), 'goblin');
    dice(pick(0, 1), d(20, 15));
    await resolve(blade);
    await until(() => dealt().length === 2, 'the blade');
    expect(await hpOf('goblin')).toBe(60 - 11);
    expect(dealt()[1]).not.toHaveProperty('attack');
  });

  it('meets a feature against traps: advantage on the save and half the damage, a hit of anything else is whole', async () => {
    const wary = { characterName: 'Hero', level: 5, armorClass: 15, stats: { dexterity: { score: 10 } }, hp: { current: 60, maximum: 60, temporary: 0 },
      activeEffects: [{ name: 'Test Delver', source: { kind: 'feature', name: 'Test Delver' }, modifiers: [{ kind: 'resist', level: 'resistance', damage: ['bludgeoning', 'fire'], fromTraps: true }, { kind: 'roll', on: { kind: 'save' }, mode: 'adv', when: ['vsTrap'] }] }] };
    await prisma.character.update({ where: { id: heroId }, data: { data: toJson(wary) } });
    await setTokens([tok('hero', 10, 10, { type: 'player', controlledBy: playerId, characterId: heroId, statBlock: undefined, hp: null })]);
    const left = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: heroId } })).data as { hp: { current: number } }).hp.current;
    const card = await fire(await trap({ damage: '2d10', damageType: 'bludgeoning', saveAbility: 'dex', saveDc: 15, damageOnSave: 'half', magical: false }), 'hero');
    // 12, the save's second d20 makes it: 6, halved again to 3.
    dice(d(10, 6, 6), d(20, 2, 18));
    await resolve(card);
    await until(() => dealt().length === 1, 'the roof');
    expect(await left()).toBe(57);
    const hit = (extra: object) => call(gm, 'character.hp.update', { characterId: heroId, delta: -10, damageType: 'fire', ...extra });
    expect(await hit({})).toMatchObject({ ok: true });
    expect(await left()).toBe(47);
    expect(await hit({ trap: true })).toMatchObject({ ok: true });
    expect(await left()).toBe(42);
  });

  it('applied by hand, is told as no attack', async () => {
    await setTokens([immune({ damageImmunities: FROM_ATTACKS })]);
    const hit = (extra: object) => call(gm, 'token.damage', { mapId, tokenId: 'goblin', parts: [{ amount: 6, type: 'bludgeoning' }], magical: false, ...extra });
    expect(await hit({})).toMatchObject({ ok: true, amount: 0 });
    expect(await hit({ attack: false })).toMatchObject({ ok: true, amount: 6 });
  });

  it('takes a proposed hit once, however many DM windows apply it', async () => {
    await setMode('suggest');
    dice(d(6, 3));
    await resolve(await fire(await pit({ fallFt: 10 }), 'goblin'));
    await until(() => dealt().length === 1, 'the proposal');
    const { shareId } = dealt()[0];
    const apply = () => call(gm, 'token.damage', { mapId, tokenId: 'goblin', parts: [{ amount: 3, type: 'bludgeoning' }], magical: false, shareId });
    expect((await Promise.all([apply(), apply()])).map((a) => a.ok).sort()).toEqual([false, true]);
    expect(await hpOf('goblin')).toBe(57);
    // On a character's sheet too, over its own event.
    const onSheet = () => call(gm, 'character.hp.update', { characterId: heroId, delta: -3, shareId: `${shareId}-hero` });
    expect((await Promise.all([onSheet(), onSheet()])).map((a) => a.ok).sort()).toEqual([false, true]);
    expect((await prisma.character.findUniqueOrThrow({ where: { id: heroId } })).data).toMatchObject({ hp: { current: 57 } });
  });

  it('stays on offer where its write failed', async () => {
    const apply = () => call(gm, 'token.damage', { mapId, tokenId: 'goblin', parts: [{ amount: 3, type: 'bludgeoning' }], magical: false, shareId: 'write-fails-once' });
    const failing = jest.spyOn(prisma, '$transaction').mockRejectedValueOnce(new Error('the database is away'));
    try {
      expect(await apply()).toMatchObject({ ok: false });
    } finally { failing.mockRestore(); }
    expect(await hpOf('goblin')).toBe(60);
    expect(await apply()).toMatchObject({ ok: true });
    expect(await hpOf('goblin')).toBe(57);
    expect(await apply()).toMatchObject({ ok: false });
  });

  it('knocks prone once where a failed save would too', async () => {
    const card = await fire(await pit({ fallFt: 10, condition: 'prone', conditionLasts: 'removed', saveAbility: 'dex', saveDc: 15 }), 'goblin');
    dice(d(6, 3), d(20, 2));
    await resolve(card);
    await until(async () => (await conditions()).includes('prone'), 'prone');
    await sleep(300);
    const rows = await prisma.activeEffect.findMany({ where: { campaignId } });
    expect(rows).toHaveLength(1);
    expect(await call(gm, 'effect.end', { id: rows[0].id })).toMatchObject({ ok: true });
    await until(async () => (await conditions()).length === 0, 'standing');
  });

  it('proposes in suggest, and only says in manual', async () => {
    const id = await pit({ fallFt: 10 });
    await setMode('suggest');
    const card = await fire(id, 'goblin');
    dice(d(6, 3));
    await resolve(card);
    await until(() => said().length === 1, 'the proposal');
    expect(said()[0]).toBe('Pit: goblin, accept to make it prone.');
    expect(dealt()[0]).toMatchObject({ mode: 'suggest', amount: 3, applied: false, magical: false, attack: false });
    expect(await prisma.activeEffect.findMany({ where: { campaignId }, select: { pending: true } })).toEqual([{ pending: true }]);
    await setMode('manual');
    await resolve(await fire(id, 'far'));
    await until(() => said().length === 2, 'the line');
    expect(said()[1]).toBe('Pit: far, falls 10 feet: prone, unless it takes no damage from the fall.');
    expect(dealt()[1]).toMatchObject({ mode: 'manual', dice: '1d6', damageType: 'bludgeoning' });
    expect(await hpOf('far')).toBe(60);
  });
});

describe('what is stored', () => {
  it('a card from before these fields resolves as it did', async () => {
    const card = await fire(await trap({ damage: '4', damageType: 'fire', label: 'Old' }), 'goblin');
    const row = await prisma.triggerCard.findUniqueOrThrow({ where: { id: card.id } });
    const { attack: _a, extraDamage: _e, extraDamageType: _t, damageOnSave: _d, extraDamageOnSave: _x, conditionAlways: _c, escapeDc: _s, escapeAbility: _b, fallFt: _f, magical: _m, ...old } = row.area as Record<string, unknown>;
    await prisma.triggerCard.update({ where: { id: card.id }, data: { area: toJson(old) } });
    await resolve(card);
    await until(() => dealt().length === 1, 'the damage');
    expect(dealt()[0]).toEqual({ areaId: card.areaId, mapId, tokenId: 'goblin', name: 'Old', when: 'trigger', mode: 'auto', dice: '4', damageType: 'fire', rolled: 4, amount: 4, applied: true });
    expect(await hpOf('goblin')).toBe(56);
  });

  it('an archive gives every field back, and one from before has none of them', async () => {
    const id = await trap({ ...DARTS, conditionAlways: 'restrained', escapeDc: 12, escapeAbility: 'dex' });
    const row = await prisma.mapArea.findUniqueOrThrow({ where: { id } });
    const back = NewAreaSchema.parse(JSON.parse(JSON.stringify(areaForArchive(row, gmId))));
    expect(back).toMatchObject({ ...DARTS, conditionAlways: 'restrained', escapeDc: 12, escapeAbility: 'dex' });
    const pit = await prisma.mapArea.findUniqueOrThrow({ where: { id: await trap({ fallFt: 30 }) } });
    expect(NewAreaSchema.parse(JSON.parse(JSON.stringify(areaForArchive(pit, gmId)))).fallFt).toBe(30);
    const { attack, extraDamage, conditionAlways, escapeDc, fallFt } = NewAreaSchema.parse({ kind: 'trigger', shape: 'cube', sizeFt: 5, anchorX: 1, anchorY: 1, damage: '2d6' });
    expect([attack, extraDamage, conditionAlways, escapeDc, fallFt]).toEqual([null, null, null, null, null]);
  });

  it('a copy of the map keeps them, and a trap without them has none', async () => {
    await trap({ ...DARTS, conditionAlways: 'restrained', escapeDc: 12, escapeAbility: 'dex' });
    await trap({ damage: '2d6', label: 'Plain' });
    await trap({ fallFt: 40, label: 'Shaft' });
    const agent = request.agent(createTestApp());
    expect((await agent.post('/api/auth/login').send({ email: gmEmail, password: TEST_PASSWORD })).status).toBe(200);
    const copy = await agent.post(`/api/campaigns/${campaignId}/maps/${mapId}/duplicate`).send({});
    expect(copy.status).toBeLessThan(300);
    const areas = await prisma.mapArea.findMany({ where: { map: { campaignId }, mapId: { not: mapId } }, orderBy: { label: 'asc' } });
    expect(areas).toMatchObject([{ ...DARTS, conditionAlways: 'restrained', escapeDc: 12, escapeAbility: 'dex' }, { label: 'Plain', damage: '2d6', attack: null, extraDamage: null, conditionAlways: null, fallFt: null }, { label: 'Shaft', fallFt: 40 }]);
  });

  it('a player\'s glyph has none of them', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersMayDraw: true } });
    const glyph = { kind: 'trigger', shape: 'cube', sizeFt: 5, anchorX: 500, anchorY: 500, hiddenFromPlayers: true, onceOnly: true, damage: '2d6' };
    expect((await call(player, 'area:add', { mapId, area: glyph })).ok).toBe(true);
    for (const extra of [{ attack: { bonus: 1, count: 1, targets: 'trigger' } }, { extraDamage: '1d6' }, { damageOnSave: 'full' }, { conditionAlways: 'prone' }, { fallFt: 10 }]) {
      expect(await call(player, 'area:add', { mapId, area: { ...glyph, ...extra } })).toEqual({ ok: false, error: 'Only the DM can give a trigger attacks, a fall, a second kind of damage, or a condition no save prevents' });
    }
  });
});

describe('a trap as area:add takes it', () => {
  const ok = (over: object, kind = 'trigger') => NewAreaSchema.safeParse({ kind, shape: 'cube', sizeFt: 5, anchorX: 1, anchorY: 1, ...over }).success;
  const attack = { bonus: 8, count: 4, targets: 'random', rangeFt: 10 };

  it('holds its fields within their limits and to a trigger', () => {
    for (const right of [{ attack }, { attack: { bonus: -5, count: 1, targets: 'trigger' }, burstFt: 10 }, { damage: '99' }, { extraDamage: '1' }, { fallFt: 10 }, { fallFt: 200, burstFt: 10 }, { condition: 'prone', saveAbility: 'str', escapeDc: 10, escapeAbility: 'str' }]) expect({ right, ok: ok(right) }).toEqual({ right, ok: true });
    for (const wrong of [
      { attack: { ...attack, bonus: 21 } }, { attack: { ...attack, count: 11 } }, { attack: { ...attack, rangeFt: undefined } }, { attack, burstFt: 10 }, { attack: { bonus: 1, count: 1, targets: 'trigger', rangeFt: 5 } }, { attack: { ...attack, other: 1 } },
      { fallFt: 5 }, { fallFt: 201 }, { fallFt: 12.5 }, { fallFt: 10, attack }, { damage: '0' }, { damage: '100' }, { extraDamageType: 'fire' }, { extraDamageOnSave: 'full' }, { damageOnSave: 'full' }, { escapeDc: 10, conditionAlways: 'prone' }, { conditionAlways: 'prone', condition: 'prone', saveAbility: 'str' }, { escapeDc: 10, escapeAbility: 'str' },
    ]) expect({ wrong, ok: ok(wrong) }).toEqual({ wrong, ok: false });
    for (const onArea of [{ attack }, { damage: '5' }, { extraDamage: '1d6' }, { conditionAlways: 'prone' }, { fallFt: 10 }]) expect({ onArea, ok: ok(onArea, 'area') }).toEqual({ onArea, ok: false });
  });
});
