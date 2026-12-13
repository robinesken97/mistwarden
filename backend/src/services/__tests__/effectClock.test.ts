// Added for Mistwarden on 2026-12-12.
/**
 * The round clock of the table's effects (services/effectClock.ts), through
 * the initiative events and `time.pass`.
 *
 * - Rounds count down at the turn start of the clock token, and a row ends
 *   at 0. A row whose clock token is not in the order counts at the round's wrap.
 * - The turn hooks heal, damage and speak at the turn start or end of the creature.
 * - `time.pass` counts ten rounds a minute, and a rest ends what lasts until it.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { toJson } from '../../utils/prisma-json';
import { clearState, setState, type CombatantEntry } from '../../websocket/initiativeState';

jest.setTimeout(15000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string;
let playerId: string;
let campaignId: string;
let mapId: string;
let charA: string;
const open: ClientSocket[] = [];
let gm: ClientSocket;
let player: ClientSocket;

type Answer = { ok: boolean; error?: string; applied?: string[]; ended?: number };
const call = (socket: ClientSocket, event: string, payload?: unknown) => new Promise<Answer>((resolve) => { socket.emit(event, payload, resolve); });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const effect = (name: string, extra: Record<string, unknown> = {}) => ({ name, source: { kind: 'spell', name }, modifiers: [{ kind: 'bonus', target: 'ac', amount: 2 }], ...extra });
const rounds = async (id: string) => (await prisma.activeEffect.findUnique({ where: { id } }))?.remainingRounds;
const combatant = (tokenId: string, characterId: string | null): CombatantEntry => ({
  tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: characterId ? 'player' : 'npc', disposition: null, characterId,
});
/** The order: Aria's token, the goblin, the ogre. */
const order = () => setState(campaignId, { active: false, round: 0, currentTokenId: null, combatants: [combatant('tokA', charA), combatant('gob', null), combatant('ogre', null)] });
/** Passes the turn and waits until the clock has run (the initiative state is sent, then the clock). */
const next = async () => { gm.emit('initiative.next'); await sleep(250); };
const start = async () => { gm.emit('initiative.start'); await sleep(250); };
const apply = async (extra: Record<string, unknown>) => {
  const answer = await call(gm, 'effect.apply', { targets: [{ tokenId: 'gob' }], effect: effect('Hold Person'), ...extra });
  expect(answer.ok).toBe(true);
  return answer.applied![0];
};
const hp = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: charA } })).data as { hp: { current: number } }).hp.current;
const setHp = (current: number) => prisma.character.update({ where: { id: charA }, data: { data: toJson({ characterName: 'Aria', hp: { current, maximum: 10, temporary: 0 } }) } });

beforeAll(async () => {
  const users = await Promise.all(['gm', 'p'].map((name) =>
    prisma.user.create({ data: { email: `clock-${name}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `Clock ${name}` } })));
  [gmId, playerId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Clock ${runId}`, ownerId: gmId, vibeSettings: {} } })).id;
  // A mundane item (no rarity): its effect's damage is nonmagical.
  await prisma.itemTemplate.create({ data: { name: 'Thorn Snare', campaignId } });
  charA = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Aria', gameSystem: 'FIFTH_EDITION', data: toJson({ characterName: 'Aria', hp: { current: 10, maximum: 10, temporary: 0 } }) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: playerId, campaignId, role: 'PLAYER', characterIds: [charA] },
  ] });
  const tok = (id: string, extra: Record<string, unknown> = {}) => ({
    id, name: id, imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
    conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', ...extra,
  });
  mapId = (await prisma.map.create({ data: {
    campaignId, name: 'Crypt', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 10, height: 10, gridSize: 50, annotations: [],
    tokens: toJson([tok('tokA', { characterId: charA, controlledBy: playerId, type: 'player' }), tok('gob'), tok('ogre', { statBlock: { damageImmunities: 'poison', damageResistances: 'bludgeoning, piercing, and slashing from nonmagical attacks' } }), tok('bystander')]),
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
  open.push(gm, player);
});

beforeEach(async () => {
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await setHp(10);
  clearState(campaignId);
  order();
});

afterAll(async () => {
  for (const socket of open) socket.disconnect();
  await server?.close();
  clearState(campaignId);
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId] } } });
});

describe('the turn clock', () => {
  it('counts a round at each turn start of the clock token, and ends the effect at 0', async () => {
    // Aria casts it on the goblin: her token's turn start is the clock.
    const id = await apply({ effect: effect('Hold Person', { duration: { rounds: 3 } }), sourceCharacterId: charA });
    expect((await prisma.activeEffect.findUniqueOrThrow({ where: { id } })).clockTokenId).toBe('tokA');
    await start();
    expect(await rounds(id)).toBe(2);
    await next(); // the goblin
    await next(); // the ogre
    expect(await rounds(id)).toBe(2);
    await next(); // Aria again, round 2
    expect(await rounds(id)).toBe(1);
    await next(); await next();
    const gone = waitForEvent<{ effects: unknown[] }>(player, 'effects.state');
    await next(); // Aria, round 3: the third turn start
    expect(await rounds(id)).toBeUndefined();
    expect((await gone).effects).toEqual([]);
  });

  it('counts a row whose clock token is not in the order when the round wraps', async () => {
    const id = await apply({ effect: effect('Bane', { duration: { rounds: 2 } }), clockTokenId: 'bystander' });
    await start();
    await next(); await next();
    expect(await rounds(id)).toBe(2);
    await next(); // wrap: round 2
    expect(await rounds(id)).toBe(1);
    await next(); await next();
    await next(); // wrap: round 3
    expect(await rounds(id)).toBeUndefined();
  });

  it('does not count a row that has no round clock, or a proposal waiting for the DM', async () => {
    const manual = await apply({ effect: effect('Bless', { duration: { until: 'manual' } }), sourceCharacterId: charA });
    const held = await prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'gob', clockTokenId: 'tokA', remainingRounds: 2, pending: true, effect: effect('Bane', { duration: { rounds: 2 } }) } });
    await start();
    await next(); await next(); await next();
    expect(await prisma.activeEffect.findUnique({ where: { id: manual } })).not.toBeNull();
    expect(await rounds(held.id)).toBe(2);
  });
});

describe('turn hooks', () => {
  const hook = (at: 'turnStart' | 'turnEnd', action: object) => ({ at, of: 'target', action });

  it('heal and damage change the target\'s hit points as a hit point change does', async () => {
    await setHp(5);
    await call(gm, 'effect.apply', { targets: [{ characterId: charA }], effect: effect('Regeneration', { hooks: [hook('turnStart', { heal: 3 })] }) });
    const updated = waitForEvent<{ characterId: string; hp: { current: number } }>(gm, 'character.hp.updated');
    const told = waitForEvent<{ text: string; characterId: string }>(player, 'effect.hook');
    await start();
    expect((await updated).hp.current).toBe(8);
    expect(await hp()).toBe(8);
    expect((await told).text).toBe('Regeneration: heals 3');

    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await call(gm, 'effect.apply', { targets: [{ characterId: charA }], effect: effect('Burning', { hooks: [hook('turnEnd', { damage: { count: 1, sides: 4 }, type: 'fire' })] }) });
    await next(); // Aria's turn ends
    const left = await hp();
    expect(left).toBeGreaterThanOrEqual(4);
    expect(left).toBeLessThanOrEqual(7);
  });

  it('a prompt and a save are said to the DM and the target\'s owner, a hook on a token to the DM', async () => {
    await call(gm, 'effect.apply', { targets: [{ characterId: charA }], effect: effect('Dread', { hooks: [hook('turnStart', { save: { ability: 'wis', dc: 13 }, onSuccess: 'end' })] }) });
    await call(gm, 'effect.apply', { targets: [{ tokenId: 'gob' }], effect: effect('Poisoned Wound', { hooks: [{ at: 'turnStart', of: 'target', action: { damage: { count: 1, sides: 4 }, type: 'poison' } }] }) });
    const [toOwner, toGm] = [waitForEvent<{ text: string }>(player, 'effect.hook'), waitForEvent<{ text: string }>(gm, 'effect.hook')];
    await start();
    expect((await toOwner).text).toBe('Dread: make a Wisdom saving throw, DC 13. A success ends it.');
    expect((await toGm).text).toContain('Dread');
    const second = waitForEvent<{ text: string; tokenId: string }>(gm, 'effect.hook');
    await next(); // the goblin
    expect((await second).text).toMatch(/^Poisoned Wound: takes \d poison damage \(apply it by hand\)$/);
  });

  it.each([
    ['an immunity of its stat block takes it all', 'spell', 'poison', /^Wound: takes 0 poison damage \(Immune: poison ×0 \(\d → 0\)\) \(apply it by hand\)$/],
    ["a spell's damage gets through a resistance to nonmagical attacks", 'spell', 'slashing', /^Wound: takes \d slashing damage \(apply it by hand\)$/],
    ["a feature's does not", 'feature', 'slashing', /^Wound: takes [0-2] slashing damage \(Resisted: slashing ×½ \(\d → [0-2]\)\) \(apply it by hand\)$/],
    ["a mundane library item's does not", 'item:Thorn Snare', 'slashing', /^Wound: takes [0-2] slashing damage \(Resisted: slashing ×½ \(\d → [0-2]\)\) \(apply it by hand\)$/],
    ['an item the library does not hold counts as magical', 'item:Ember Charm', 'slashing', /^Wound: takes \d slashing damage \(apply it by hand\)$/],
  ] as const)('a damage hook on a token works out its stat block for the DM: %s', async (_name, from, type, text) => {
    const [kind, name = 'Wound'] = from.split(':');
    await call(gm, 'effect.apply', { targets: [{ tokenId: 'ogre' }], effect: { ...effect('Wound', { hooks: [hook('turnStart', { damage: { count: 1, sides: 4 }, type })] }), source: { kind, name } } });
    await start();
    await next(); // the goblin
    const told = waitForEvent<{ text: string }>(gm, 'effect.hook');
    await next(); // the ogre
    expect((await told).text).toMatch(text);
  });
});

describe('time.pass', () => {
  it('counts ten rounds a minute, for the DM alone', async () => {
    const id = await apply({ effect: effect('Longstrider', { duration: { rounds: 25 } }) });
    expect(await call(player, 'time.pass', { minutes: 1 })).toMatchObject({ ok: false, error: 'Only the DM can let time pass' });
    expect(await rounds(id)).toBe(25);
    expect(await call(gm, 'time.pass', { minutes: 1 })).toMatchObject({ ok: true, ended: 0 });
    expect(await rounds(id)).toBe(15);
    expect(await call(gm, 'time.pass', { minutes: 1 })).toMatchObject({ ok: true, ended: 0 });
    expect(await call(gm, 'time.pass', { minutes: 1 })).toMatchObject({ ok: true, ended: 1 });
    expect(await rounds(id)).toBeUndefined();
    expect((await call(gm, 'time.pass', { minutes: 0 })).ok).toBe(false);
    expect((await call(gm, 'time.pass', { minutes: 5000 })).ok).toBe(false);
    expect((await call(gm, 'time.pass', { rest: 'nap' })).ok).toBe(false);
  });

  it('a short rest is an hour and ends what lasts until it, a long rest eight and ends what lasts until it, dawn or a concentration', async () => {
    const [short, long, dawn, manual, minute, held] = [
      await apply({ effect: effect('Short', { duration: { until: 'short' } }) }),
      await apply({ effect: effect('Long', { duration: { until: 'long' } }) }),
      await apply({ effect: effect('Dawn', { duration: { until: 'dawn' } }) }),
      await apply({ effect: effect('Until ended', { duration: { until: 'manual' } }) }),
      await apply({ effect: effect('Hour', { duration: { rounds: 700 } }) }),
      await apply({ effect: effect('Held', { duration: { until: 'concentration' } }), sourceCharacterId: charA }),
    ];
    const alive = async () => (await prisma.activeEffect.findMany({ where: { campaignId } })).map((r) => r.id).sort();
    expect(await call(gm, 'time.pass', { rest: 'short' })).toMatchObject({ ok: true, ended: 1 });
    expect(await alive()).toEqual([long, dawn, manual, minute, held].sort());
    expect(await rounds(minute)).toBe(100);
    expect(await call(gm, 'time.pass', { rest: 'long' })).toMatchObject({ ok: true, ended: 4 });
    expect(await alive()).toEqual([manual]);
    expect(short).toBeDefined();
  });
});
