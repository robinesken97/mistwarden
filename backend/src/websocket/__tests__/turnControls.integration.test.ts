// Added for Mistwarden on 2026-12-18.
/**
 * The turn controls over the socket (services/initiative.ts passTurn):
 *
 * - `initiative.endTurn`: the acting token's player, or the GM, ends its turn, with the same turn hooks as the GM's
 *   Next; anyone else is refused; a repeated or stale `turnId` ends nothing.
 * - The last turn of a round starts the next one, from Next and End turn alike, and `initiative.nextRound` starts it
 *   from any turn.
 * - Next round passes each skipped turn as Next does (clocks, turn hooks), without its turn prompts.
 * - Surprise at the start (SRD 5.1, Surprise): `initiative.start` `surprised`; no move, no action and no reaction on
 *   the first turn, the mark gone when that turn ends, a hidden creature's never sent to a player; under the 2024
 *   rule every mark is taken off.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import { isDeepStrictEqual } from 'util';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, expectNoEvent, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { readTokens, toJson } from '../../utils/prisma-json';
import { afterTokenMoved } from '../../services/tokenMoved';
import { clearOffers, type ReactionOffer } from '../../services/reactions';
import { clearState, getState, setState, type CombatState, type CombatantEntry } from '../initiativeState';

jest.setTimeout(20000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string;
let playerId: string;
let otherId: string;
let spectatorId: string;
let campaignId: string;
let mapId: string;
let charId: string;
let gm: ClientSocket;
let player: ClientSocket;
let other: ClientSocket;
let spectator: ClientSocket;

type Answer = { ok: boolean; error?: string; advanced?: boolean };
type Hook = { effect: string; text: string; tokenId?: string };
const call = (socket: ClientSocket, event: string, payload?: unknown) => new Promise<Answer>((resolve) => { socket.emit(event, payload, resolve); });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async <T>(read: () => Promise<T> | T, want: T, ms = 5000): Promise<T> => {
  const end = Date.now() + ms;
  let got = await read();
  while (!isDeepStrictEqual(got, want) && Date.now() < end) { await sleep(50); got = await read(); }
  return got;
};
const combatant = (tokenId: string, characterId: string | null = null): CombatantEntry => ({
  tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: characterId ? 'player' : 'npc', disposition: null, characterId,
});
/** The order: Brann (the player's), the goblin, the ogre. */
const order = (): CombatState => ({ active: false, round: 0, currentTokenId: null, combatants: [combatant('brann', charId), combatant('gob'), combatant('ogre')] });
const now = () => getState(campaignId);
const turn = () => now().turnId!;
const entry = (id: string) => now().combatants.find((c) => c.tokenId === id);
const rounds = async (id: string) => (await prisma.activeEffect.findUnique({ where: { id } }))?.remainingRounds;
const tok = (id: string, x: number, extra: Record<string, unknown> = {}) => ({
  id, name: id, imageUrl: '', position: { x, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0, conditions: [], metadata: {},
  visible: true, controlledBy: null, characterId: null, type: 'npc', disposition: 'hostile', ...extra,
});
const rules = (value: Record<string, string>) => prisma.campaign.update({ where: { id: campaignId }, data: { rules: value } });
/** Every `effect.hook` the socket hears while `run` runs, and a little after. */
async function hooksDuring(socket: ClientSocket, run: () => Promise<unknown>): Promise<Hook[]> {
  const heard: Hook[] = [];
  const listen = (h: Hook) => heard.push(h);
  socket.on('effect.hook', listen);
  await run();
  await sleep(300);
  socket.off('effect.hook', listen);
  return heard;
}
/** Move a token as token.move.end does, stored and then the hook, whoever's turn it is. */
async function move(tokenId: string, x: number): Promise<void> {
  const map = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
  const tokens = readTokens(map.tokens);
  const t = tokens.find((k) => k.id === tokenId)!;
  const from = { ...t.position };
  t.position = { x, y: 1 };
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens) } });
  await afterTokenMoved({ campaignId, mapId, tokenId, from, to: t.position, kind: 'move' });
}
const hide = async (tokenId: string) => {
  const map = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(readTokens(map.tokens).map((t) => (t.id === tokenId ? { ...t, visible: false } : t))) } });
};
/** Drop a token over the socket: the refusal the sender reads, or null once the move is confirmed. */
async function drop(socket: ClientSocket, tokenId: string, x: number): Promise<string | null> {
  const answer = new Promise<string | null>((resolve) => {
    const done = (reason: string | null) => {
      socket.off('token.moved', confirmed); socket.off('token.move.refused', asked); socket.off('error', told);
      resolve(reason);
    };
    const confirmed = (e: { tokenId: string }) => { if (e.tokenId === tokenId) done(null); };
    const asked = (e: { reason: string }) => done(`card: ${e.reason}`);
    const told = (e: { message: string }) => done(e.message);
    socket.on('token.moved', confirmed); socket.on('token.move.refused', asked); socket.on('error', told);
  });
  socket.emit('token.move.end', { tokenId, mapId, x, y: 1 });
  return answer;
}

beforeAll(async () => {
  const users = await Promise.all(['gm', 'p', 'o', 's'].map((name) =>
    prisma.user.create({ data: { email: `turns-${name}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `Turns ${name}` } })));
  [gmId, playerId, otherId, spectatorId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Turns ${runId}`, ownerId: gmId, vibeSettings: {} } })).id;
  charId = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Brann', gameSystem: 'FIFTH_EDITION', data: toJson({ characterName: 'Brann', hp: { current: 10, maximum: 10, temporary: 0 } }) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: playerId, campaignId, role: 'PLAYER', characterIds: [charId] },
    { userId: otherId, campaignId, role: 'PLAYER', characterIds: [] },
    { userId: spectatorId, campaignId, role: 'SPECTATOR', characterIds: [] },
  ] });
  mapId = (await prisma.map.create({ data: {
    campaignId, name: 'Crypt', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 10, gridSize: 50, annotations: [],
    tokens: toJson([tok('brann', 1, { controlledBy: playerId, characterId: charId, type: 'player', disposition: null }), tok('gob', 2), tok('ogre', 6)]),
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
  other = await server.connectAndAuth(await server.loginAs(otherId), campaignId);
  spectator = await server.connectAndAuth(await server.loginAs(spectatorId), campaignId);
});

beforeEach(async () => {
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { automation: {}, rules: {} } });
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([
    tok('brann', 1, { controlledBy: playerId, characterId: charId, type: 'player', disposition: null }), tok('gob', 2), tok('ogre', 6),
  ]) } });
  clearOffers();
  clearState(campaignId);
  setState(campaignId, order());
});

afterAll(async () => {
  for (const s of [gm, player, other, spectator]) s?.disconnect();
  await server?.close();
  clearOffers();
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId, otherId, spectatorId] } } });
});

describe('initiative.endTurn', () => {
  it('lets the acting token\'s player end the turn, with a new turn id sent to the table', async () => {
    expect(await call(gm, 'initiative.start', {})).toEqual({ ok: true });
    const first = turn();
    expect(now().currentTokenId).toBe('brann');
    const sent = waitForEvent<CombatState>(player, 'initiative.state');
    expect(await call(player, 'initiative.endTurn', { tokenId: 'brann', turnId: first })).toEqual({ ok: true, advanced: true });
    const state = await sent;
    expect(state.currentTokenId).toBe('gob');
    expect(state.turnId).toBe(turn());
    expect(state.turnId).not.toBe(first);
  });

  it('refuses another player, a spectator, and a player on a creature\'s turn; the GM may end any', async () => {
    await call(gm, 'initiative.start', {});
    expect(await call(other, 'initiative.endTurn', { tokenId: 'brann', turnId: turn() })).toEqual({ ok: false, error: 'You can only end your own turn' });
    expect(await call(spectator, 'initiative.endTurn', { tokenId: 'brann', turnId: turn() })).toEqual({ ok: false, error: 'Spectators cannot end a turn' });
    expect(now().currentTokenId).toBe('brann');
    expect((await call(gm, 'initiative.endTurn', { tokenId: 'brann', turnId: turn() })).advanced).toBe(true);
    expect(await call(player, 'initiative.endTurn', { tokenId: 'gob', turnId: turn() })).toEqual({ ok: false, error: 'You can only end your own turn' });
    expect((await call(gm, 'initiative.endTurn', { tokenId: 'gob', turnId: turn() })).advanced).toBe(true);
    expect(now().currentTokenId).toBe('ogre');
  });

  it('passes one turn for a request sent twice at once, and none for a stale one', async () => {
    await call(gm, 'initiative.start', {});
    const first = turn();
    const answers = await Promise.all([
      call(player, 'initiative.endTurn', { tokenId: 'brann', turnId: first }),
      call(player, 'initiative.endTurn', { tokenId: 'brann', turnId: first }),
    ]);
    expect(answers.map((a) => a.advanced).sort()).toEqual([false, true]);
    expect(now().currentTokenId).toBe('gob');
    // A late request for Brann's ended turn, after the round came back round to him: his new turn stands.
    await call(gm, 'initiative.next', {});
    await call(gm, 'initiative.next', {});
    expect([now().currentTokenId, now().round]).toEqual(['brann', 2]);
    expect(await call(player, 'initiative.endTurn', { tokenId: 'brann', turnId: first })).toEqual({ ok: true, advanced: false });
    expect([now().currentTokenId, now().round]).toEqual(['brann', 2]);
    // Nor does a turn id that names the turn now with another token.
    expect(await call(gm, 'initiative.endTurn', { tokenId: 'ogre', turnId: turn() })).toEqual({ ok: true, advanced: false });
    expect(now().currentTokenId).toBe('brann');
  });

  it('refuses a malformed request and one outside a fight', async () => {
    expect((await call(player, 'initiative.endTurn', { tokenId: 'brann' })).ok).toBe(false);
    expect(await call(player, 'initiative.endTurn', { tokenId: 'brann', turnId: 'x' })).toEqual({ ok: false, error: 'Combat is not active' });
  });

  it('runs the turn hooks the GM\'s Next runs, and clears the next combatant\'s reaction', async () => {
    // A turn-end hook on Brann, as Hold Person's repeat save is said.
    const applied = await call(gm, 'effect.apply', {
      targets: [{ tokenId: 'brann' }],
      effect: { name: 'Hold Person', source: { kind: 'spell', name: 'Hold Person' }, modifiers: [], hooks: [{ at: 'turnEnd', of: 'target', action: { prompt: 'Save again' } }] },
    });
    expect(applied.ok).toBe(true);
    await call(gm, 'initiative.start', {});
    await call(gm, 'economy.set', { tokenId: 'gob', patch: { reaction: true } });
    const byPlayer = await hooksDuring(player, () => call(player, 'initiative.endTurn', { tokenId: 'brann', turnId: turn() }));
    expect(byPlayer.filter((h) => h.effect === 'Hold Person')).toEqual([expect.objectContaining({ text: expect.stringContaining('Save again') })]);
    expect(entry('gob')?.economy).toEqual({ action: false, bonus: false, reaction: false, movementFt: 0 });

    // The same turn ended by the GM's Next says the same.
    clearState(campaignId);
    setState(campaignId, order());
    await call(gm, 'initiative.start', {});
    const byGm = await hooksDuring(player, () => call(gm, 'initiative.next', {}));
    expect(byGm.filter((h) => h.effect === 'Hold Person').map((h) => h.text)).toEqual(byPlayer.filter((h) => h.effect === 'Hold Person').map((h) => h.text));
  });
});

describe('the round', () => {
  it('starts the next one after the last turn, from End turn as from Next, and ticks the round clocks', async () => {
    // Brann's own effect: his turn start is the clock.
    const applied = await call(gm, 'effect.apply', {
      targets: [{ tokenId: 'gob' }], sourceCharacterId: charId,
      effect: { name: 'Bane', source: { kind: 'spell', name: 'Bane' }, modifiers: [], duration: { rounds: 5 } },
    });
    const id = (applied as Answer & { applied: string[] }).applied[0];
    await call(gm, 'initiative.start', {});
    expect(await until(() => rounds(id), 4)).toBe(4);
    await call(player, 'initiative.endTurn', { tokenId: 'brann', turnId: turn() });
    await call(gm, 'initiative.next', {});
    // The ogre's turn, the last: the GM's End turn on it wraps the round.
    expect(await call(gm, 'initiative.endTurn', { tokenId: 'ogre', turnId: turn() })).toEqual({ ok: true, advanced: true });
    expect([now().round, now().currentTokenId]).toEqual([2, 'brann']);
    expect(await until(() => rounds(id), 3)).toBe(3);
    // And Next on the last wraps it the same.
    await call(player, 'initiative.endTurn', { tokenId: 'brann', turnId: turn() });
    await call(gm, 'initiative.next', {});
    await call(gm, 'initiative.next', {});
    expect([now().round, now().currentTokenId]).toEqual([3, 'brann']);
    expect(await until(() => rounds(id), 2)).toBe(2);
  });

  it('starts at the top with the GM\'s Next round, from any turn; a player may not', async () => {
    await call(gm, 'initiative.start', {});
    await call(player, 'initiative.endTurn', { tokenId: 'brann', turnId: turn() });
    expect(await call(player, 'initiative.nextRound', {})).toEqual({ ok: false, error: 'Only the DM can start the next round' });
    expect(await call(gm, 'initiative.nextRound', { turnId: turn() })).toEqual({ ok: true, advanced: true });
    expect([now().round, now().currentTokenId]).toEqual([2, 'brann']);
    // A stale turn id starts no round.
    expect(await call(gm, 'initiative.nextRound', { turnId: 'gone' })).toEqual({ ok: true, advanced: false });
    expect(now().round).toBe(2);
  });

  it('passes each turn it skips as Next does: their clocks count and their turn-end hooks are said', async () => {
    // Clocked to the ogre's turn start, and a turn-end hook on the goblin: both creatures Next round passes over.
    const clocked = await call(gm, 'effect.apply', {
      targets: [{ tokenId: 'brann' }], clockTokenId: 'ogre',
      effect: { name: 'Bless', source: { kind: 'spell', name: 'Bless' }, modifiers: [], duration: { rounds: 5 } },
    });
    const id = (clocked as Answer & { applied: string[] }).applied[0];
    expect((await call(gm, 'effect.apply', {
      targets: [{ tokenId: 'gob' }],
      effect: { name: 'Hold Person', source: { kind: 'spell', name: 'Hold Person' }, modifiers: [], hooks: [{ at: 'turnEnd', of: 'target', action: { prompt: 'Save again' } }] },
    })).ok).toBe(true);
    await call(gm, 'initiative.start', {});
    const heard = await hooksDuring(gm, () => call(gm, 'initiative.nextRound', { turnId: turn() }));
    expect([now().round, now().currentTokenId]).toEqual([2, 'brann']);
    expect(heard.filter((h) => h.effect === 'Hold Person').map((h) => h.text)).toEqual([expect.stringContaining('Save again')]);
    expect(await until(() => rounds(id), 4)).toBe(4);
  });

  it('passes one turn for the GM\'s Next clicked twice with the same turn id', async () => {
    await call(gm, 'initiative.start', {});
    const first = turn();
    const answers = await Promise.all([call(gm, 'initiative.next', { turnId: first }), call(gm, 'initiative.next', { turnId: first })]);
    expect(answers.map((a) => a.advanced).sort()).toEqual([false, true]);
    expect(now().currentTokenId).toBe('gob');
    // An older client sends nothing: the turn passes as before.
    gm.emit('initiative.next');
    expect(await until(() => now().currentTokenId, 'ogre')).toBe('ogre');
  });
});

describe('surprise at the start', () => {
  it('marks exactly those named; they may not move, act or react until their first turn ends', async () => {
    await call(gm, 'economy.set', { tokenId: 'ogre', patch: { surprised: true } });
    expect(await call(player, 'initiative.start', { surprised: ['gob'] })).toEqual({ ok: false, error: 'Only the DM can start combat' });
    const told = await hooksDuring(gm, async () => {
      expect(await call(gm, 'initiative.start', { surprised: ['gob', 'nobody'] })).toEqual({ ok: true });
      await call(player, 'initiative.endTurn', { tokenId: 'brann', turnId: turn() });
    });
    // The list is the whole of it: the ogre's earlier mark is gone, and an id not in the order marks nothing.
    expect(now().combatants.filter((c) => c.surprised).map((c) => c.tokenId)).toEqual(['gob']);
    expect(told.filter((h) => h.effect === 'Surprised').map((h) => h.tokenId)).toEqual(['gob']);
    expect(now().currentTokenId).toBe('gob');
    expect(await drop(gm, 'gob', 4)).toBe('card: Surprised: no move and no action on its first turn');
    expect((await call(gm, 'economy.use', { tokenId: 'gob', action: 'dodge' })).error).toBe('Surprised: no move and no action on its first turn');
    // Its turn ends: it moves and acts again.
    await call(gm, 'initiative.endTurn', { tokenId: 'gob', turnId: turn() });
    expect(entry('gob')?.surprised).toBeUndefined();
    await call(gm, 'initiative.nextRound', {});
    await call(player, 'initiative.endTurn', { tokenId: 'brann', turnId: turn() });
    expect(await drop(gm, 'gob', 4)).toBeNull();
  });

  it('surprises the first in the order on the fight\'s first turn, its player told, until that turn ends', async () => {
    const told = await hooksDuring(player, () => call(gm, 'initiative.start', { surprised: ['brann'] }));
    expect(told.filter((h) => h.effect === 'Surprised').map((h) => h.tokenId)).toEqual(['brann']);
    expect(now().currentTokenId).toBe('brann');
    expect(await drop(player, 'brann', 4)).toBe('Surprised: no move and no action on its first turn');
    expect((await call(player, 'economy.use', { tokenId: 'brann', action: 'dash' })).error).toBe('Surprised: no move and no action on its first turn');
    expect((await call(player, 'initiative.endTurn', { tokenId: 'brann', turnId: turn() })).advanced).toBe(true);
    expect(entry('brann')?.surprised).toBeUndefined();
  });

  it('offers a surprised creature no reaction until its first turn ends, then offers it again', async () => {
    await call(gm, 'initiative.start', { surprised: ['gob'] });
    // Brann leaves the goblin's reach on his turn: no opportunity attack card for it.
    const none = expectNoEvent(gm, 'reaction.offer', 600);
    await move('brann', 5);
    await none;
    await call(player, 'initiative.endTurn', { tokenId: 'brann', turnId: turn() });
    await call(gm, 'initiative.endTurn', { tokenId: 'gob', turnId: turn() });
    await call(gm, 'initiative.next', {});
    // Round 2: the goblin's surprise is over, and Brann walking past it now draws the card.
    await move('brann', 3);
    const offered = waitForEvent<ReactionOffer>(gm, 'reaction.offer');
    await move('brann', 6);
    expect(await offered).toMatchObject({ kind: 'opportunityAttack', reactorTokenId: 'gob', triggerTokenId: 'brann' });
  });

  it('never tells a player of a hidden creature\'s surprise', async () => {
    await hide('gob');
    const playerCopy = waitForEvent<CombatState>(player, 'initiative.state');
    const gmCopy = waitForEvent<CombatState>(gm, 'initiative.state');
    await call(gm, 'initiative.start', { surprised: ['gob'] });
    expect((await gmCopy).combatants.find((c) => c.tokenId === 'gob')?.surprised).toBe(true);
    const seen = await playerCopy;
    expect(seen.combatants.map((c) => c.tokenId)).toEqual(['brann', 'ogre']);
    expect(JSON.stringify(seen)).not.toContain('gob');
    // Nor its turn prompt.
    const told = await hooksDuring(player, () => call(player, 'initiative.endTurn', { tokenId: 'brann', turnId: turn() }));
    expect(told.filter((h) => h.effect === 'Surprised')).toEqual([]);
  });

  it('takes the mark off those Next round passes over, whose surprised turn is gone', async () => {
    await call(gm, 'initiative.start', { surprised: ['ogre'] });
    await call(gm, 'initiative.nextRound', {});
    expect(entry('ogre')?.surprised).toBeUndefined();
  });

  it('keeps the marks set before when no list is sent', async () => {
    await call(gm, 'economy.set', { tokenId: 'ogre', patch: { surprised: true } });
    await call(gm, 'initiative.start', {});
    expect(entry('ogre')?.surprised).toBe(true);
  });

  it('marks nobody under the 2024 surprise rule, and takes off a mark set before the rule changed', async () => {
    await call(gm, 'economy.set', { tokenId: 'ogre', patch: { surprised: true } });
    await rules({ surprise: '2024-disadvantage-initiative' });
    await call(gm, 'initiative.start', { surprised: ['gob'] });
    expect(now().combatants.filter((c) => c.surprised)).toEqual([]);
    // With no list sent too.
    clearState(campaignId);
    setState(campaignId, order());
    await call(gm, 'economy.set', { tokenId: 'ogre', patch: { surprised: true } });
    await call(gm, 'initiative.start', {});
    expect(entry('ogre')?.surprised).toBeUndefined();
    await call(player, 'initiative.endTurn', { tokenId: 'brann', turnId: turn() });
    expect(await drop(gm, 'gob', 4)).toBeNull();
  });
});
