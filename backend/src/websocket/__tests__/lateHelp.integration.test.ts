// Added for Mistwarden on 2026-12-27.
/**
 * What a feature adds to an attack once it is seen, and the disadvantage it takes off it (services/lateHelp.ts), over real
 * sockets with real rolls: on the attack's own card, by its attacker or by who helps, on both settings of "Player results",
 * spent only where it can count, and telling no player what their card does not.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { cleanupUsers, createTestUser } from '../../__tests__/helpers/db';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { getBlankCharacterTemplate } from '../../validators/game-systems';
import { toJson } from '../../utils/prisma-json';
import type { CombatEvent } from '../../utils/rules/effects/combatEvent';
import { clearState, setState } from '../initiativeState';

jest.setTimeout(40000);

type Extra = Record<string, unknown>;
type Answer = { ok: boolean; error?: string; eventId?: string };
const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string, playerId: string, otherId: string, campaignId: string, mapId: string, heroId: string, friendId: string;
let gm: ClientSocket, player: ClientSocket, other: ClientSocket;
const events: CombatEvent[] = [];

const blank = getBlankCharacterTemplate('FIFTH_EDITION' as never) as Extra;
const FEATURES = [
  { name: 'Reserve', description: '', pool: { max: 6, used: 0, recharge: 'short' } },
  { name: 'Sure Strike', description: '', die: { do: 'add', on: ['attack'], flat: 10, whose: 'own', from: 'Reserve' } },
  { name: 'Aim', description: '', die: { do: 'add', on: ['attack'], flat: 2, picks: 3, whose: 'own', from: 'Reserve' } },
  { name: 'Calm', description: '', die: { do: 'straight', on: ['attack', 'check'], whose: 'own', from: 'Reserve' } },
  { name: 'Blessing', description: '', die: { do: 'add', on: ['attack'], flat: 10, whose: 'other', feet: 30, from: 'Reserve' } },
  { name: 'Balance', description: '', die: { do: 'straight', on: ['attack'], whose: 'any', feet: 60, from: 'Reserve' } },
  { name: 'Hint', description: '', die: { do: 'add', on: ['attack', 'check'], flat: 1, whose: 'other', from: 'Reserve' } },
  { name: 'Steady', description: '', die: { do: 'straight', on: ['check', 'save'], whose: 'any', from: 'Reserve' } },
];
const sheet = (name: string, features: unknown[] = []) => ({ ...blank, characterName: name, class: 'Fighter', level: 5, classes: [{ name: 'Fighter', level: 5 }], hp: { current: 40, maximum: 40, temporary: 0 }, conditions: [], activeEffects: [], featuresAndTraits: features });
const store = (id: string, data: unknown) => prisma.character.update({ where: { id }, data: { data: toJson(data) } });
const spent = async (id = heroId) => ((await prisma.character.findUniqueOrThrow({ where: { id } })).data as unknown as { featuresAndTraits: Array<{ pool?: { used: number } }> }).featuresAndTraits[0].pool!.used;
const call = async (socket: ClientSocket, event: string, payload: unknown): Promise<Answer> => {
  const answer = await socket.timeout(10000).emitWithAck(event, payload) as Answer;
  if (!answer.error?.startsWith('Too many')) return answer;
  await new Promise((r) => setTimeout(r, 1000));
  return call(socket, event, payload);
};
async function eventually<T>(read: () => T, ok: (value: T) => boolean): Promise<T> {
  for (let i = 0; i < 100; i += 1) {
    if (ok(read())) return read();
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`never held: ${JSON.stringify(read())}`);
}
const last = (id: string) => events.filter((e) => e.id === id).at(-1);
const tok = (id: string, x: number, extra: Extra = {}) => ({ id, name: id, imageUrl: '', position: { x, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0, conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', ...extra });
const place = (friendX = 3, friend: Extra = {}) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([
  tok('hero', 1, { characterId: heroId, controlledBy: playerId, type: 'player' }),
  tok('friend', friendX, { characterId: friendId, controlledBy: otherId, type: 'player', ...friend }),
  tok('orc', 2, { disposition: 'hostile', hp: { current: 60, max: 60, temp: 0 }, statBlock: { ac: 15 } }),
]) } });
/** Rolls the d20s `faces`, in their order. */
const d20s = (...faces: number[]) => { const spy = jest.spyOn(Math, 'random'); faces.forEach((f) => spy.mockReturnValueOnce((f - 0.5) / 20)); };
const attack = async (roll: string, { by = 'hero', to = 'orc', who, faces = [] }: { by?: string; to?: string; who?: ClientSocket; faces?: number[] } = {}) => {
  d20s(...faces);
  const asked = await call(who ?? ({ hero: player, friend: other }[by] ?? gm), 'combat.request', { kind: 'attack', mapId, actorTokenId: by, targetTokenId: to, roll: { expression: roll }, damage: { expression: '1d1+6', parts: [{ expression: '1d1+6', type: 'piercing' }] }, weapon: { name: 'Rapier' } });
  jest.restoreAllMocks();
  expect(asked).toMatchObject({ ok: true });
  return eventually(() => last(asked.eventId!), (e) => e?.stage === 'resolved' || e?.stage === 'applied') as Promise<CombatEvent>;
};
const use = (name: string, extra: Extra = {}, kind = 'attack', socket = player, characterId = heroId) => call(socket, 'dice.roll', { expression: '1d20', kind, purpose: 'Rapier Attack', dieAction: { characterId, featureIndex: FEATURES.findIndex((f) => f.name === name), featureName: name, ...extra } });

beforeAll(async () => {
  const [g, p, o] = [await createTestUser({ email: `late-gm-${runId}@test.mistwarden.local` }), await createTestUser({ email: `late-p-${runId}@test.mistwarden.local` }), await createTestUser({ email: `late-o-${runId}@test.mistwarden.local` })];
  [gmId, playerId, otherId] = [g.id, p.id, o.id];
  campaignId = (await prisma.campaign.create({ data: { name: `Late ${runId}`, ownerId: gmId, vibeSettings: {}, gameSystem: 'FIFTH_EDITION', status: 'ACTIVE' } })).id;
  const make = async (userId: string, name: string) => (await prisma.character.create({ data: { userId, campaignId, name, gameSystem: 'FIFTH_EDITION', data: toJson(sheet(name)) } })).id;
  [heroId, friendId] = [await make(playerId, 'Vela'), await make(otherId, 'Tam')];
  await prisma.campaignMembership.createMany({ data: [{ userId: gmId, campaignId, role: 'GM', characterIds: [] }, { userId: playerId, campaignId, role: 'PLAYER', characterIds: [heroId] }, { userId: otherId, campaignId, role: 'PLAYER', characterIds: [friendId] }] });
  mapId = (await prisma.map.create({ data: { campaignId, name: 'Yard', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 30, height: 10, gridSize: 50, fogEnabled: false, annotations: [], tokens: [] } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
  other = await server.connectAndAuth(await server.loginAs(otherId), campaignId);
  gm.on('combat.event', (e: CombatEvent) => { events.push(e); });
});

const settle = (playerResults: 'wait' | 'apply') => prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto', attackDamage: 'suggest', playerResults } } });

beforeEach(async () => {
  clearState(campaignId);
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await settle('wait');
  await store(heroId, sheet('Vela', FEATURES));
  await store(friendId, sheet('Tam'));
  await place();
  events.length = 0;
});

afterEach(() => { jest.restoreAllMocks(); });

afterAll(async () => {
  for (const s of [gm, player, other]) s?.disconnect();
  await server?.close();
  clearState(campaignId);
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.delete({ where: { id: campaignId } });
  await cleanupUsers([gmId, playerId, otherId]);
});

describe('added to one\'s own attack', () => {
  it.each(['wait', 'apply'] as const)('a number lifts a miss to the Armor Class, once, with its damage (Player results: %s)', async (results) => {
    await settle(results);
    const missed = await attack('1d1+5');
    expect(missed.targets[0].outcome).toBe('miss');
    expect(await use('Sure Strike')).toMatchObject({ ok: true });
    const hit = (await eventually(() => last(missed.id), (e) => !!e?.damage))!;
    expect(hit.roll).toMatchObject({ total: 16, dice: [{ name: 'Sure Strike', dice: '10', total: 10 }] });
    expect(hit.targets[0]).toMatchObject({ outcome: 'hit', damage: { amount: 7 } });
    expect(await prisma.diceRoll.findFirst({ where: { campaignId, purpose: { contains: 'Sure Strike' } } })).toMatchObject({ result: 10, purpose: 'Rapier Attack (+10 Sure Strike)' });
    expect(await use('Sure Strike')).toMatchObject({ ok: false });
    expect(await spent()).toBe(1);
  });

  it('two at once count one after the other, and the second spends nothing on what is a hit by then', async () => {
    const missed = await attack('1d1+5');
    const answers = await Promise.all([use('Sure Strike'), use('Sure Strike')]);
    expect(answers.map((a) => a.ok).sort()).toEqual([false, true]);
    expect((await eventually(() => last(missed.id), (e) => e?.targets[0].outcome === 'hit'))!.roll!.total).toBe(16);
    expect(await spent()).toBe(1);
  });

  it('as many picks as asked for, each at its price, and none more than there are', async () => {
    const missed = await attack('1d1+9');
    expect(await use('Aim', { picks: 4 })).toMatchObject({ ok: false });
    expect(await use('Aim', { picks: 2 })).toMatchObject({ ok: true });
    const now = (await eventually(() => last(missed.id), (e) => e?.roll?.total === 14))!;
    expect(now.targets[0].outcome).toBe('miss');
    expect(await use('Aim', { picks: 1 })).toMatchObject({ ok: false, error: 'Aim counts on that attack already' });
    expect(await spent()).toBe(2);
  });

  it('spends nothing on a hit, on a natural 1, or on an attack of an earlier turn', async () => {
    await attack('1d1+30');
    expect(await use('Sure Strike')).toMatchObject({ ok: false, error: 'That attack did not miss' });
    await attack('1d20+5', { faces: [1] });
    expect(await use('Sure Strike')).toMatchObject({ ok: false, error: 'A Natural 1 misses whatever is added' });
    const turn = (turnId: string, currentTokenId: string) => setState(campaignId, { active: true, round: 1, currentTokenId, turnId, combatants: ['hero', 'orc'].map((tokenId) => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: 'npc' as const, disposition: null, characterId: tokenId === 'hero' ? heroId : null })) } as never);
    turn('t1', 'hero');
    await attack('1d1+5');
    turn('t2', 'orc');
    expect(await use('Sure Strike')).toMatchObject({ ok: false, error: 'That attack is over' });
    expect(await spent()).toBe(0);
  });
});

describe('the disadvantage taken off', () => {
  it('the first d20 counts: a miss becomes a hit, a critical one on a 20', async () => {
    const missed = await attack('2d20kl1+5', { faces: [20, 3] });
    expect(missed).toMatchObject({ roll: { total: 8, mode: 'disadvantage' }, targets: [{ outcome: 'miss' }] });
    expect(await use('Calm')).toMatchObject({ ok: true });
    const hit = (await eventually(() => last(missed.id), (e) => !!e?.damage))!;
    expect(hit).toMatchObject({ roll: { total: 25, face: 20 }, targets: [{ outcome: 'hit', critical: true }] });
    expect(hit.roll!.mode).toBeUndefined();
    expect(await use('Calm')).toMatchObject({ ok: false });
    expect(await spent()).toBe(1);
  });

  it.each(['orc', 'friend'])('a wider critical range against one named creature counts then against it alone (named: %s)', async (named) => {
    await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: heroId, appliedById: gmId, effect: toJson({
      name: 'Test Vow', source: { kind: 'feature', name: 'Test Vow' }, inState: { key: 'test-vow', foe: true }, duration: { rounds: 10 }, markTargetId: named,
      modifiers: [{ kind: 'critRange', min: 19, when: ['vsMarked'] }],
    }) } });
    const missed = await attack('2d20kl1+5', { faces: [19, 3] });
    expect(missed.targets[0].outcome).toBe('miss');
    expect(await use('Calm')).toMatchObject({ ok: true });
    const hit = (await eventually(() => last(missed.id), (e) => !!e?.damage))!;
    expect([hit.roll!.face, hit.targets[0].outcome, hit.targets[0].critical === true]).toEqual([19, 'hit', named === 'orc']);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
  });

  it.each(['lifted', 'rolled again'] as const)('a wider critical range stays out where the attacker is not sent the creature it names: the DM alone is told (%s)', async (how) => {
    const told: string[] = [];
    const listen = (p: { text: string }) => { told.push(p.text); };
    gm.on('effect.hook', listen);
    // A hit on Tam is rolled again by their own feature.
    await store(friendId, { ...sheet('Tam'), featuresAndTraits: [{ name: 'Test Turn', effects: [{ name: 'Test Turn', source: { kind: 'feature', name: 'Test Turn' }, modifiers: [{ kind: 'reaction', reaction: { on: 'hit', do: 'reroll' } }] }] }] });
    const critical = async (seen: boolean) => {
      told.length = 0;
      await prisma.activeEffect.deleteMany({ where: { campaignId } });
      await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: heroId, appliedById: gmId, effect: toJson({
        name: 'Test Vow', source: { kind: 'feature', name: 'Test Vow' }, inState: { key: 'test-vow', foe: true }, duration: { rounds: 10 }, markTargetId: 'friend',
        modifiers: [{ kind: 'critRange', min: 19, when: ['vsMarked'] }],
      }) } });
      await place(2, { obscured: !seen });
      // Whoever takes a reaction has a turn.
      setState(campaignId, { active: true, round: 1, currentTokenId: 'hero', turnId: `t-${seen}`, combatants: ['hero', 'friend'].map((tokenId) => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: 'player' as const, disposition: null, characterId: tokenId === 'hero' ? heroId : friendId })) } as never);
      const offered = how === 'lifted' ? undefined : new Promise<{ id: string }>((resolve) => { other.once('reaction.offer', resolve); });
      d20s(...(how === 'lifted' ? [19, 3] : [15]));
      const { eventId } = await call(player, 'combat.request', { kind: 'attack', mapId, actorTokenId: 'hero', targetTokenId: 'friend', roll: { expression: how === 'lifted' ? '2d20kl1+5' : '1d20+5' }, damage: { expression: '1d1+6', parts: [{ expression: '1d1+6', type: 'piercing' }] }, weapon: { name: 'Rapier' } });
      if (offered) {
        const { id } = await offered;
        d20s(19);
        expect(await call(other, 'reaction.resolve', { id, choice: 'use' })).toMatchObject({ ok: true });
      } else {
        await eventually(() => last(eventId!), (e) => e?.targets[0].outcome === 'miss');
        expect(await use('Calm')).toMatchObject({ ok: true });
      }
      const hit = (await eventually(() => last(eventId!), (e) => e?.roll?.face === 19 && !!e.damage))!;
      jest.restoreAllMocks();
      return hit.targets[0].critical === true;
    };
    expect(await critical(true)).toBe(true);
    expect(told.join('\n')).not.toContain('Test Vow');
    expect(await critical(false)).toBe(false);
    await eventually(() => told.join('\n'), (t) => t.includes('Test Vow: the 19 on the d20 of'));
    gm.off('effect.hook', listen);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
  });

  it('a first 20 makes a hit a critical one, whose dice the DM is told to add; a hit it changes nothing of costs nothing', async () => {
    const told: string[] = [];
    gm.on('effect.hook', (p: { text: string }) => { told.push(p.text); });
    await attack('2d20kl1+20', { faces: [15, 12] });
    expect(await use('Calm')).toMatchObject({ ok: false, error: 'That attack did not miss' });
    expect(await spent()).toBe(0);
    const hit = await attack('2d20kl1+20', { faces: [20, 12] });
    expect(hit.targets[0]).toMatchObject({ outcome: 'hit' });
    expect(await use('Calm')).toMatchObject({ ok: true });
    await eventually(() => last(hit.id), (e) => e?.targets[0].critical === true && e.roll?.total === 40);
    await eventually(() => told, (list) => list.some((text) => /^Calm: The attack is a critical hit now/.test(text)));
    expect(await use('Calm')).toMatchObject({ ok: false });
    expect(await spent()).toBe(1);
  });

  it('is refused, and free, for a roll that had none; a check\'s is a line of its own', async () => {
    await attack('1d1+5');
    expect(await use('Calm')).toMatchObject({ ok: false, error: 'That roll had no disadvantage' });
    expect(await use('Calm', {}, 'check')).toMatchObject({ ok: false, error: 'That roll had no disadvantage' });
    expect(await spent()).toBe(0);
    d20s(15, 4);
    expect(await call(player, 'dice.roll', { expression: '2d20kl1+2', kind: 'check', purpose: 'Stealth Check' })).toMatchObject({ ok: true });
    jest.restoreAllMocks();
    expect(await use('Calm', {}, 'check')).toMatchObject({ ok: true });
    expect((await prisma.diceRoll.findFirst({ where: { campaignId, purpose: { contains: 'Calm' } } }))!.result).toBe(17);
  });
});

describe('another creature\'s attack', () => {
  it('is lifted by who helps, on the card, and costs them', async () => {
    const missed = await attack('1d1+5', { by: 'friend' });
    expect(await use('Blessing')).toMatchObject({ ok: true });
    const hit = (await eventually(() => last(missed.id), (e) => !!e?.damage))!;
    expect(hit).toMatchObject({ roll: { total: 16 }, targets: [{ outcome: 'hit', damage: { amount: 7 } }] });
    expect(await spent()).toBe(1);
    expect((await attack('2d20kl1+5', { by: 'friend', faces: [18, 2] })).targets[0].outcome).toBe('miss');
    expect(await use('Balance', { other: true })).toMatchObject({ ok: true });
    await eventually(() => events.at(-1), (e) => e?.targets[0].outcome === 'hit' && e.roll?.total === 23);
    expect(await spent()).toBe(2);
  });

  it('is not reached from too far away, nor is one\'s own roll helped so, or an own feature used on it', async () => {
    await place(20);
    await attack('1d1+5', { by: 'friend', to: 'orc' });
    expect(await use('Blessing')).toMatchObject({ ok: false, error: expect.stringMatching(/reaches 30 feet/) });
    expect(await use('Sure Strike', { other: true })).toMatchObject({ ok: false, error: 'Sure Strike is for a roll of its own user' });
    expect(await spent()).toBe(0);
  });

  it('passes over an enemy\'s attack, and one whose attacker the player is not sent: for them there is none', async () => {
    const enemy = await attack('1d1+5', { by: 'orc', to: 'hero' });
    await place(3, { visible: false, controlledBy: null });
    const unseen = await attack('1d1+5', { by: 'friend', who: gm });
    expect(await use('Balance', { other: true })).toMatchObject({ ok: false, error: 'That roll had no disadvantage' });
    // Nothing on the table to add it to: a feature for attacks alone is not spent. One that is for checks too is rolled for the DM.
    expect(await use('Blessing')).toMatchObject({ ok: false, error: 'There is no attack to help' });
    expect(await use('Sure Strike')).toMatchObject({ ok: false, error: expect.stringMatching(/no attack of yours/) });
    expect(await spent()).toBe(0);
    expect(await use('Hint')).toMatchObject({ ok: true });
    expect(await spent()).toBe(1);
    await new Promise((r) => setTimeout(r, 200));
    expect([last(enemy.id)!.roll!.total, last(unseen.id)!.roll!.total]).toEqual([6, 6]);
  });

  it('takes no disadvantage off another\'s check here, and says so for free', async () => {
    expect(await use('Steady', { other: true }, 'check')).toMatchObject({ ok: false, error: 'Another creature\'s check or save is counted by hand' });
    expect(await spent()).toBe(0);
  });
});
