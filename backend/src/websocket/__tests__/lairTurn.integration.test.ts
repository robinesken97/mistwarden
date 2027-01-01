// Added for Mistwarden on 2026-12-25.
/**
 * A lair's turn at initiative count 20 and the notice of legendary actions left (services/lairTurn.ts), over real sockets:
 * where the stop falls, that the last actor's turn goes on until the DM's next press, that only the DMs are told, and
 * that it is stored with the fight. The creatures are invented.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { readTokens, toJson } from '../../utils/prisma-json';
import { forgetSentOrders, initiativeForGM, sendInitiativeState } from '../../services/initiative';
import type { LairNotice, LegendaryNotice } from '../../services/lairTurn';
import { getSocketInstance } from '../utils';
import { clearAllState, clearState, flushCombatStates, getState, getVersion, loadCombatStates, setState as putState, type CombatState, type CombatantEntry } from '../initiativeState';

/** A fight put in place without a send: what each was sent before says nothing of it. */
const setState: typeof putState = (...of) => { forgetSentOrders(); putState(...of); };

jest.setTimeout(30000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string;
let playerId: string;
let campaignId: string;
let mapId: string;
let charId: string;
let gm: ClientSocket;
let gmEmail: string;
const app = createTestApp();
let player: ClientSocket;
const toGm: Array<[string, unknown]> = [];
const toPlayer: Array<[string, unknown]> = [];

type Answer = { ok: boolean; error?: string; advanced?: boolean; warning?: string; inLair?: boolean };
const call = (socket: ClientSocket, event: string, payload: unknown = {}) => new Promise<Answer>((resolve) => { socket.emit(event, payload, resolve); });
const now = () => getState(campaignId);
const heard = <T>(list: Array<[string, unknown]>, event: string) => list.filter(([e]) => e === event).map(([, p]) => p as T);
const lairNotices = () => heard<LairNotice>(toGm, 'initiative.lair');
const legendaryNotices = () => heard<LegendaryNotice>(toGm, 'initiative.legendary');
/** What the server sent both sockets so far has arrived: a public roll made last has. */
async function settle(): Promise<void> {
  const label = randomUUID();
  await call(gm, 'dice.roll', { expression: '1d1', label });
  const has = (list: Array<[string, unknown]>) => heard<{ label?: string }>(list, 'dice.rolled').some((r) => r.label === label);
  for (let i = 0; i < 200 && !(has(toGm) && has(toPlayer)); i++) await new Promise((r) => setTimeout(r, 25));
  expect([has(toGm), has(toPlayer)]).toEqual([true, true]);
}
/** The id the DM's page names: that of its own copy of the order. */
const gmTurn = async () => (await initiativeForGM(campaignId)).turnId;
/** The DM's Next, as the page sends it. */
const next = async () => call(gm, 'initiative.next', { turnId: await gmTurn() });
/** Where the fight stands: round and actor, with "+20" while it is held. */
const at = () => `${now().round} ${now().currentTokenId}${now().lairStop ? ' +20' : ''}`;
/** The stops and turns of the next `presses` presses. */
async function walk(presses: number): Promise<string[]> {
  const seen: string[] = [];
  for (let i = 0; i < presses; i++) {
    await next();
    seen.push(at());
  }
  return seen;
}

const LAIR = [{ name: 'Lair Actions', description: 'One of these:\n- Soot falls.\n- The floor hums.' }];
const block = (extra: object = {}) => ({ ac: 14, speed: '30 ft.', abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, lairActions: LAIR, ...extra });
const LEGENDARY = { legendaryDescription: 'The creature can take 3 legendary actions, choosing from the options below.', legendaryActions: [{ name: 'Glide', description: 'It moves.' }] };
const tok = (id: string, extra: Record<string, unknown> = {}) => ({
  id, name: id, imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0, conditions: [], metadata: {},
  visible: true, controlledBy: null, characterId: null, type: 'npc', disposition: 'hostile', hp: { current: 30, max: 30, temp: 0 }, ...extra,
});
const wyrm = (extra: Record<string, unknown> = {}) => tok('wyrm', { statBlock: block(), ...extra });
const place = async (...tokens: object[]) => {
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([tok('brann', { controlledBy: playerId, characterId: charId, type: 'player', hp: null }), tok('gob'), tok('ogre'), ...tokens]) } });
};
const change = async (id: string, patch: object) => {
  const map = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(readTokens(map.tokens).map((t) => (t.id === id ? { ...t, ...patch } : t))) } });
};
const combatant = (tokenId: string, initiative: number | null): CombatantEntry => ({
  tokenId, mapId, name: tokenId, imageUrl: '', initiative, hp: null, type: tokenId === 'brann' ? 'player' : 'npc', disposition: null, characterId: tokenId === 'brann' ? charId : null,
});
/** The order given, the creatures named in their lair, the fight begun. */
async function fight(order: Array<[string, number | null]>, lairs: string[] = ['wyrm'], surprised: string[] = []): Promise<void> {
  clearState(campaignId);
  setState(campaignId, { active: false, round: 0, currentTokenId: null, combatants: order.map(([id, n]) => combatant(id, n)) });
  for (const tokenId of lairs) expect(await call(gm, 'initiative.lair.set', { tokenId, inLair: true })).toEqual({ ok: true });
  expect(await call(gm, 'initiative.start', { surprised })).toEqual({ ok: true });
  await settle();
  toGm.length = 0;
  toPlayer.length = 0;
}
const MIXED: Array<[string, number | null]> = [['brann', 25], ['gob', 20], ['wyrm', 15], ['ogre', 10]];

beforeAll(async () => {
  const dm = await createTestUser({ displayName: 'Belfry gm' });
  [gmId, gmEmail] = [dm.id, dm.email];
  playerId = (await prisma.user.create({ data: { email: `belfry-p-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: 'Belfry p' } })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Belfry ${runId}`, ownerId: gmId, vibeSettings: {} } })).id;
  charId = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Brann', gameSystem: 'FIFTH_EDITION', data: toJson({ characterName: 'Brann', hp: { current: 10, maximum: 10, temporary: 0 } }) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: playerId, campaignId, role: 'PLAYER', characterIds: [charId] },
  ] });
  mapId = (await prisma.map.create({ data: {
    campaignId, name: 'Belfry', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 10, gridSize: 50, annotations: [], tokens: [],
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
  gm.onAny((event: string, payload: unknown) => toGm.push([event, payload]));
  player.onAny((event: string, payload: unknown) => toPlayer.push([event, payload]));
});

beforeEach(async () => {
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { automation: {}, rules: {} } });
  await place(wyrm());
});

afterAll(async () => {
  for (const s of [gm, player]) s?.disconnect();
  await server?.close();
  clearState(campaignId);
  await flushCombatStates();
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId] } } });
});

describe('where the stop falls', () => {
  it('comes once a round after everyone at 20 or higher, ties included, and before the next', async () => {
    await fight(MIXED);
    expect(at()).toBe('1 brann');
    expect(await walk(10)).toEqual(['1 gob', '1 gob +20', '1 wyrm', '1 ogre', '2 brann', '2 gob', '2 gob +20', '2 wyrm', '2 ogre', '3 brann']);
  });

  it('comes at the end of the round where everyone is above 20', async () => {
    await fight([['brann', 25], ['wyrm', 22]]);
    expect(await walk(6)).toEqual(['1 wyrm', '1 wyrm +20', '2 brann', '2 wyrm', '2 wyrm +20', '3 brann']);
  });

  it('comes before the first turn of each round where everyone is below 20 or not rolled; the start tells of it and is not held', async () => {
    clearState(campaignId);
    setState(campaignId, { active: false, round: 0, currentTokenId: null, combatants: [combatant('brann', 19), combatant('wyrm', null)] });
    await call(gm, 'initiative.lair.set', { tokenId: 'wyrm', inLair: true });
    toGm.length = 0;
    await call(gm, 'initiative.start');
    await settle();
    expect(at()).toBe('1 brann');
    expect(lairNotices()).toEqual([expect.objectContaining({ round: 1, held: false })]);
    expect(await walk(4)).toEqual(['1 wyrm', '1 wyrm +20', '2 brann', '2 wyrm']);
    expect(now().lairRound).toBe(2);
  });

  it('is none without a creature marked as in its lair', async () => {
    await fight(MIXED, []);
    expect(await walk(4)).toEqual(['1 gob', '1 wyrm', '1 ogre', '2 brann']);
    expect(lairNotices()).toEqual([]);
  });

  it.each<[string, object]>([
    ['dead', { hp: { current: 0, max: 30, temp: 0 } }],
    ['stunned', { conditions: ['Stunned'] }],
    ['incapacitated', { conditions: ['incapacitated'] }],
  ])('is none while the only one is %s, and is not made up for later in the round', async (_why, patch) => {
    await fight(MIXED);
    await change('wyrm', patch);
    expect(await walk(2)).toEqual(['1 gob', '1 wyrm']);
    await change('wyrm', { hp: { current: 30, max: 30, temp: 0 }, conditions: [] });
    expect(await walk(4)).toEqual(['1 ogre', '2 brann', '2 gob', '2 gob +20']);
  });

  it('is none for a surprised creature until its first turn ends, that turn\'s own end included', async () => {
    await fight(MIXED, ['wyrm'], ['wyrm']);
    expect(await walk(6)).toEqual(['1 gob', '1 wyrm', '1 ogre', '2 brann', '2 gob', '2 gob +20']);
    // Its first turn is the one that ends as count 20 comes: it acts.
    await fight([['wyrm', 22], ['gob', 10]], ['wyrm'], ['wyrm']);
    expect(await walk(1)).toEqual(['1 wyrm +20']);
    // Surprised and first below 20: count 20 came before its turn.
    clearState(campaignId);
    setState(campaignId, { active: false, round: 0, currentTokenId: null, combatants: [combatant('wyrm', 15), combatant('gob', 10)] });
    await call(gm, 'initiative.lair.set', { tokenId: 'wyrm', inLair: true });
    toGm.length = 0;
    await call(gm, 'initiative.start', { surprised: ['wyrm'] });
    await settle();
    expect(lairNotices()).toEqual([]);
  });

  it('is neither skipped nor repeated by a joining creature, a changed initiative or a removed one', async () => {
    await fight(MIXED);
    expect(await walk(2)).toEqual(['1 gob', '1 gob +20']);
    // Joins below, and a creature that has acted falls behind it: the stop of the round is past.
    await change('wyrm', { position: { x: 3, y: 1 } });
    gm.emit('initiative.set', { tokenId: 'brann', mapId, value: 12 });
    await settle();
    expect(at()).toBe('1 gob +20');
    expect(await walk(5)).toEqual(['1 wyrm', '1 brann', '1 ogre', '2 gob', '2 gob +20']);
    // The acting creature is removed as the stop comes up: the stop still comes, at the next pass.
    await fight(MIXED);
    await next();
    gm.emit('initiative.remove', { tokenId: 'gob' });
    await settle();
    expect(at()).toBe('1 wyrm');
    expect(await walk(3)).toEqual(['1 wyrm +20', '1 ogre', '2 brann']);
    // Removed while the turn is held on it: the stop is over with it and does not come again.
    await fight(MIXED);
    await walk(2);
    gm.emit('initiative.remove', { tokenId: 'gob' });
    await settle();
    expect(await walk(2)).toEqual(['1 ogre', '2 brann']);
  });

  it.each<[string, () => Promise<unknown>]>([
    ['the order', async () => { gm.emit('initiative.remove', { tokenId: 'gob' }); }],
    ['the map', async () => {
      const agent = request.agent(app);
      await agent.post('/api/auth/login').send({ email: gmEmail, password: TEST_PASSWORD }).expect(200);
      await agent.delete(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/gob`).expect(200);
    }],
  ])('is told of unheld where the last creature leaves %s on its own turn before count 20, once', async (_from, remove) => {
    await fight([['brann', 25], ['wyrm', 22], ['gob', 21]]);
    await walk(2);
    expect(at()).toBe('1 gob');
    toGm.length = 0;
    await remove();
    for (let i = 0; i < 100 && now().round === 1; i++) await new Promise((r) => setTimeout(r, 25));
    await settle();
    expect(at()).toBe('2 brann');
    expect(lairNotices()).toEqual([expect.objectContaining({ round: 1, held: false, lairs: [expect.objectContaining({ tokenId: 'wyrm' })] })]);
    expect(JSON.stringify(toPlayer)).not.toMatch(/lair/i);
    expect(await walk(2)).toEqual(['2 wyrm', '2 wyrm +20']);
    // Removed while it is held: told already.
    toGm.length = 0;
    gm.emit('initiative.add', { tokenId: 'ogre', mapId });
    await settle();
    gm.emit('initiative.remove', { tokenId: 'ogre' });
    await settle();
    expect(lairNotices()).toEqual([]);
  });

  it('is one stop for several lairs, all of them named, and those that cannot act left out', async () => {
    await place(wyrm(), tok('moth', { statBlock: block({ lairActions: [{ name: 'Lair Actions', description: '- Dust.' }] }) }), tok('hag', { statBlock: block(), conditions: ['paralyzed'] }));
    await fight([['brann', 25], ['wyrm', 15], ['moth', 12], ['hag', 5]], ['wyrm', 'moth', 'hag']);
    expect(await walk(2)).toEqual(['1 brann +20', '1 wyrm']);
    await settle();
    expect(lairNotices()).toEqual([{ round: 1, held: true, lairs: [
      { tokenId: 'wyrm', mapId, name: 'wyrm', lairActions: LAIR, usedLast: null, used: null },
      { tokenId: 'moth', mapId, name: 'moth', lairActions: [{ name: 'Lair Actions', description: '- Dust.' }], usedLast: null, used: null },
    ] }]);
  });

  it('is told of and not held by Next round, which a stop held already does not stop', async () => {
    await fight(MIXED);
    expect(await call(gm, 'initiative.nextRound', { turnId: await gmTurn() })).toEqual({ ok: true, advanced: true });
    await settle();
    expect(at()).toBe('2 brann');
    expect(lairNotices().map((n) => [n.round, n.held])).toEqual([[1, false]]);
    await walk(2);
    expect(at()).toBe('2 gob +20');
    toGm.length = 0;
    expect(await call(gm, 'initiative.nextRound', { turnId: await gmTurn() })).toEqual({ ok: true, advanced: true });
    await settle();
    expect([at(), lairNotices()]).toEqual(['3 brann', []]);
  });
});

describe('at a round\'s end, by the order of the round to come', () => {
  /** Dexterity so high or low that no d20 takes it to the other side of 20. */
  const SWIFT = { abilities: { dex: 100 } };
  const SLOW = { abilities: { dex: 1 } };
  const speedFactor = () => prisma.campaign.update({ where: { id: campaignId }, data: { gameSystem: 'FIFTH_EDITION', rules: { initiativeVariant: 'speedFactor' } } });

  it('comes after a creature that goes back to its first turn at 20 or higher', async () => {
    const data = (extra: object) => prisma.character.update({ where: { id: charId }, data: { data: toJson({ characterName: 'Brann', hp: { current: 10, maximum: 10, temporary: 0 }, ...extra }) } });
    await data({ classes: [{ name: 'Rogue', level: 17 }], featuresAndTraits: [{ name: "Thief's Reflexes" }] });
    await fight([['brann', 25], ['wyrm', 18]]);
    expect(await walk(6)).toEqual(['1 brann +20', '1 wyrm', '1 brann', '2 brann', '2 brann +20', '2 wyrm']);
    await data({});
  });

  it('waits under speed factor for one whose new roll is 20 or higher', async () => {
    await speedFactor();
    await place(wyrm({ statBlock: block(SLOW) }), tok('imp', { statBlock: block(SWIFT) }));
    await fight([['wyrm', 15], ['imp', 10]]);
    expect(await walk(4)).toEqual(['1 imp', '2 imp', '2 imp +20', '2 wyrm']);
  });

  it('comes before the new round where nobody\'s new roll is 20, whose order the dice that held it make, and after the old round\'s own', async () => {
    await speedFactor();
    await place(wyrm({ statBlock: block(SLOW) }), tok('imp', { statBlock: block(SLOW) }));
    await fight([['wyrm', 25], ['imp', 22]]);
    expect(await walk(3)).toEqual(['1 imp', '1 imp +20', '1 imp +20']);
    expect(lairNotices().map((n) => n.round)).toEqual([1, 2]);
    const { rolls } = now().lairStop!;
    expect(Object.keys(rolls!).sort()).toEqual(['imp', 'wyrm']);
    // The dice are the server's until the round begins.
    expect((await initiativeForGM(campaignId)).lairStop).not.toHaveProperty('rolls');
    await next();
    expect(now()).toMatchObject({ round: 2, currentTokenId: now().combatants[0].tokenId });
    expect(Object.fromEntries(now().combatants.map((c) => [c.tokenId, c.initiative]))).toEqual(rolls);
    await next();
    expect(at()).toBe(`2 ${now().combatants[1].tokenId}`);
  });
});

describe('while the turn is held', () => {
  it('changes nothing of the turn: actor, round, turn id, order, version, and no clock runs until the next press', async () => {
    const applied = async (clockTokenId: string) => (await call(gm, 'effect.apply', {
      targets: [{ tokenId: 'brann' }], clockTokenId, effect: { name: `Clock ${clockTokenId}`, source: { kind: 'spell', name: 'Bless' }, modifiers: [], duration: { rounds: 5 } },
    }) as Answer & { applied: string[] }).applied[0];
    await fight(MIXED);
    const [above, below] = [await applied('gob'), await applied('wyrm')];
    expect((await call(gm, 'effect.apply', { targets: [{ tokenId: 'gob' }], effect: { name: 'Hold', source: { kind: 'spell', name: 'Hold' }, modifiers: [], hooks: [{ at: 'turnEnd', of: 'target', action: { prompt: 'Save again' } }] } })).ok).toBe(true);
    const rounds = async () => Promise.all([above, below].map(async (id) => (await prisma.activeEffect.findUnique({ where: { id } }))?.remainingRounds));
    await next();
    expect(await rounds()).toEqual([4, 5]);
    await settle();
    const before = structuredClone(now());
    const version = getVersion(campaignId);
    toGm.length = 0;
    toPlayer.length = 0;
    await next();
    await settle();
    const { lairStop, lairRound, ...rest } = now();
    const { lairRound: _none, ...was } = before;
    expect(rest).toEqual(was);
    expect([lairStop?.round, lairRound]).toEqual([1, 1]);
    expect(getVersion(campaignId)).toBe(version);
    expect(await rounds()).toEqual([4, 5]);
    expect(heard(toGm, 'effect.hook')).toEqual([]);
    expect(toPlayer.map(([e]) => e).filter((e) => e !== 'dice.rolled')).toEqual([]);
    await next();
    await settle();
    expect(await rounds()).toEqual([4, 4]);
    expect(heard<{ effect: string }>(toGm, 'effect.hook').filter((h) => h.effect === 'Hold')).toHaveLength(1);
  });

  it('is passed by the stop\'s id alone: a double press holds once, a stale id passes nothing', async () => {
    await fight([['brann', 25], ['wyrm', 15], ['ogre', 10]]);
    const old = now().turnId!;
    const pressed = await Promise.all([call(gm, 'initiative.next', { turnId: old }), call(gm, 'initiative.next', { turnId: old })]);
    expect(pressed.map((a) => a.advanced).sort()).toEqual([false, true]);
    expect(at()).toBe('1 brann +20');
    const stop = now().lairStop!.turnId;
    expect(stop).not.toBe(old);
    for (const event of ['initiative.next', 'initiative.nextRound']) expect(await call(gm, event, { turnId: old })).toEqual({ ok: true, advanced: false });
    // The acting player sees their own turn still, and is answered as on any turn: it passes with the DM's next press.
    expect(await call(player, 'initiative.endTurn', { tokenId: 'brann', turnId: old })).toEqual({ ok: true, advanced: true });
    expect(await call(player, 'initiative.endTurn', { tokenId: 'brann', turnId: 'gone' })).toEqual({ ok: true, advanced: false });
    expect(at()).toBe('1 brann +20');
    // The DM's End turn names the stop too.
    expect(await call(gm, 'initiative.endTurn', { tokenId: 'brann', turnId: stop })).toEqual({ ok: true, advanced: true });
    expect(at()).toBe('1 wyrm');
    expect(await call(gm, 'initiative.next', { turnId: stop })).toEqual({ ok: true, advanced: false });
  });

  it('is lifted by Previous turn: the turn goes on, and the round\'s count 20 does not hold again', async () => {
    await fight([['brann', 25], ['wyrm', 15], ['ogre', 10]]);
    const old = now().turnId!;
    await next();
    expect(at()).toBe('1 brann +20');
    expect(await call(gm, 'initiative.previous', { turnId: old })).toEqual({ ok: true, advanced: false });
    expect(await call(gm, 'initiative.previous', { turnId: await gmTurn() })).toEqual({ ok: true, advanced: true });
    expect([at(), now().turnId]).toEqual(['1 brann', old]);
    expect(await walk(4)).toEqual(['1 wyrm', '1 ogre', '2 brann', '2 brann +20']);
  });

  it('answers a player whose End turn is held as always, and leaves their copy as it was', async () => {
    await fight([['brann', 25], ['wyrm', 15]]);
    const old = now().turnId!;
    expect(await call(player, 'initiative.endTurn', { tokenId: 'brann', turnId: old })).toEqual({ ok: true, advanced: true });
    expect(at()).toBe('1 brann +20');
    await settle();
    expect(heard(toPlayer, 'initiative.state')).toEqual([]);
    player.emit('initiative.request_state');
    await settle();
    const [copy] = heard<CombatState>(toPlayer, 'initiative.state');
    expect(copy).toMatchObject({ currentTokenId: 'brann', turnId: old });
    expect(JSON.stringify(copy)).not.toMatch(/lair/i);
    expect(heard<CombatState>(toGm, 'initiative.state').at(-1)).toMatchObject({ currentTokenId: 'brann', turnId: now().lairStop!.turnId, lairStop: { round: 1, ofTurn: old }, lairs: { wyrm: {} } });
  });

  it('does not lose a send to the table that was on its way', async () => {
    await fight([['brann', 25], ['wyrm', 15]]);
    // News for everyone, as the first order after a start would be.
    forgetSentOrders();
    const sending = sendInitiativeState(getSocketInstance(), campaignId);
    await Promise.all([sending, next()]);
    await settle();
    expect(at()).toBe('1 brann +20');
    expect(heard(toPlayer, 'initiative.state')).toHaveLength(1);
  });

  it('is over where the DM takes the last lair back, and the old id passes the turn again', async () => {
    await fight([['brann', 25], ['wyrm', 15]]);
    const old = now().turnId!;
    await next();
    expect(await call(gm, 'initiative.lair.set', { tokenId: 'wyrm', inLair: false })).toEqual({ ok: true });
    expect(at()).toBe('1 brann');
    expect(await call(player, 'initiative.endTurn', { tokenId: 'brann', turnId: old })).toEqual({ ok: true, advanced: true });
    expect(at()).toBe('1 wyrm');
  });

  it('survives a restart, and an older stored fight loads without lairs', async () => {
    await fight(MIXED);
    await walk(2);
    const before = structuredClone(now());
    await flushCombatStates();
    clearAllState();
    await loadCombatStates();
    expect(now()).toEqual(before);
    expect(at()).toBe('1 gob +20');
    expect(await initiativeForGM(campaignId)).toMatchObject({ turnId: before.lairStop!.turnId, lairStop: { round: 1 } });
    expect(await walk(3)).toEqual(['1 wyrm', '1 ogre', '2 brann']);

    const { lairs: _l, lairStop: _s, lairRound: _r, ...older } = before;
    clearState(campaignId);
    setState(campaignId, older);
    await flushCombatStates();
    clearAllState();
    await loadCombatStates();
    expect(await walk(3)).toEqual(['1 wyrm', '1 ogre', '2 brann']);
  });
});

describe('initiative.lair.set', () => {
  it('takes a stat block token of the order only, is told with the creature, and is forgotten with its place or the fight', async () => {
    await fight(MIXED, []);
    expect(await call(gm, 'initiative.lair.set', { tokenId: 'moth', inLair: true })).toEqual({ ok: false, error: 'That token is not in the initiative order' });
    expect(await call(gm, 'initiative.lair.set', { tokenId: 'brann', inLair: true })).toEqual({ ok: false, error: 'That token has no stat block of its own' });
    expect(await call(gm, 'token.creature.get', { mapId, tokenId: 'wyrm' })).toMatchObject({ ok: true, inLair: false });
    const version = getVersion(campaignId);
    expect(await call(gm, 'initiative.lair.set', { tokenId: 'wyrm', inLair: true })).toEqual({ ok: true });
    expect(await call(gm, 'token.creature.get', { mapId, tokenId: 'wyrm' })).toMatchObject({ ok: true, inLair: true, creature: { lair: { lairActions: LAIR } } });
    await settle();
    expect(getVersion(campaignId)).toBe(version);
    expect(heard(toPlayer, 'initiative.state')).toEqual([]);
    expect(heard<CombatState>(toGm, 'initiative.state').at(-1)?.lairs).toEqual({ wyrm: {} });
    gm.emit('initiative.remove', { tokenId: 'wyrm' });
    await settle();
    expect(now().lairs).toBeUndefined();
    await fight(MIXED);
    gm.emit('initiative.end');
    await settle();
    expect(now().lairs).toBeUndefined();
  });
});

describe('initiative.lair.use', () => {
  const use = (action: string) => call(gm, 'initiative.lair.use', { tokenId: 'wyrm', action });

  it('marks the action, warns of the one used the round before, refuses neither, and tells the DMs alone', async () => {
    await fight([['brann', 25], ['wyrm', 15]]);
    await next();
    expect(await use(' Soot falls ')).toEqual({ ok: true });
    await next();
    await next();
    await next();
    await settle();
    expect(at()).toBe('2 brann +20');
    expect(lairNotices().at(-1)?.lairs[0]).toMatchObject({ usedLast: 'Soot falls', used: null });
    expect(await use('soot falls')).toEqual({ ok: true, warning: expect.stringContaining('two rounds in a row') });
    // Another one instead: the mark of the round is replaced, and the first one is free again two rounds on.
    expect(await use('The floor hums')).toEqual({ ok: true });
    expect(now().lairs?.wyrm.used).toEqual([{ round: 1, action: 'Soot falls' }, { round: 2, action: 'The floor hums' }]);
    await walk(3);
    expect(at()).toBe('3 brann +20');
    expect(await use('Soot falls')).toEqual({ ok: true });
    await settle();
    expect(JSON.stringify(toPlayer)).not.toMatch(/soot|hums|lair/i);
    expect(await prisma.diceRoll.count({ where: { campaignId, label: { contains: 'Soot' } } })).toBe(0);
  });

  it('refuses a creature not in its lair, an empty or too long text, and one outside a fight', async () => {
    await fight(MIXED, []);
    expect((await use('Soot')).error).toBe('That creature is not marked as in its lair');
    await call(gm, 'initiative.lair.set', { tokenId: 'wyrm', inLair: true });
    for (const action of ['  ', 'x'.repeat(201)]) expect((await use(action)).ok).toBe(false);
    gm.emit('initiative.end');
    await settle();
    expect((await use('Soot')).error).toBe('Combat is not active');
  });
});

describe('initiative.legendary', () => {
  const names = () => legendaryNotices().map((n) => n.creatures.map((c) => `${c.tokenId} ${c.left}`));

  it('names after each pass who has some left, without the one whose turn ended or begins, once also around a stop', async () => {
    await place(wyrm({ statBlock: block(LEGENDARY), creatureState: { legendaryUsed: 1 } }));
    await fight(MIXED);
    await change('wyrm', { creatureState: { legendaryUsed: 1 } });
    const told: string[][][] = [];
    for (let i = 0; i < 5; i++) {
      toGm.length = 0;
      await next();
      await settle();
      told.push(names());
    }
    // gob's turn; the stop; the wyrm's own turn; ogre's, as the wyrm's ended; the new round, all three back.
    expect(told).toEqual([[['wyrm 2']], [['wyrm 2']], [], [], [['wyrm 3']]]);
    expect(JSON.stringify(toPlayer)).not.toMatch(/legendary/i);
  });

  it('is not sent again on the press that leaves the stop, also where another creature acts next', async () => {
    await place(wyrm({ statBlock: block(LEGENDARY) }));
    await fight([['brann', 25], ['gob', 15], ['ogre', 10], ['wyrm', 5]]);
    const told: Array<[string, number]> = [];
    for (let i = 0; i < 3; i++) {
      toGm.length = 0;
      await next();
      await settle();
      told.push([at(), legendaryNotices().length]);
    }
    expect(told).toEqual([['1 brann +20', 1], ['1 gob', 0], ['1 ogre', 1]]);
  });

  it.each<[string, object, string[]]>([
    ['none left', { creatureState: { legendaryUsed: 3 } }, []],
    ['stunned', { conditions: ['stunned'] }, []],
    ['dead', { hp: { current: 0, max: 30, temp: 0 } }, []],
    ['surprised', {}, ['wyrm']],
  ])('is not sent for a creature that cannot: %s', async (_why, patch, surprised) => {
    await place(wyrm({ statBlock: block(LEGENDARY) }));
    await fight(MIXED, [], surprised);
    await change('wyrm', patch);
    await next();
    await settle();
    expect(names()).toEqual([]);
  });
});
