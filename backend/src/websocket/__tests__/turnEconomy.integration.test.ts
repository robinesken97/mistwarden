// Added for Mistwarden on 2026-12-14 (C-p07).
/**
 * The turn economy over the socket (services/turnEconomy.ts, services/reactions.ts):
 *
 * - the economy is cleared at the combatant's own turn start;
 * - Dodge sets Dodging until the next turn start, Disengage stops the
 *   opportunity attack card, Dash sets `dashed`; the automation decides
 *   whether the action is marked;
 * - Grapple and Shove as a contest: the winner's target gets Grappled (or
 *   Prone) from the attacker, and moving it out of reach ends a grapple;
 * - the opportunity attack card on leaving reach, answered or let pass.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { TEST_PASSWORD } from '../../__tests__/helpers/db';
import { hashPassword } from '../../services/auth';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma } from '../../config/database';
import { createWsTestServer, expectNoEvent, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { readTokens, toJson } from '../../utils/prisma-json';
import { afterTokenMoved } from '../../services/tokenMoved';
import { clearOffers, type ReactionOffer } from '../../services/reactions';
import { srdSpellEffect } from '../../utils/rules/effects/srdSpells';
import { clearContests, openContests, type Contest } from '../../services/turnEconomy';
import { clearState, getState, setState, type CombatState, type CombatantEntry, type TurnEconomy } from '../initiativeState';

jest.setTimeout(15000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string;
let playerId: string;
let campaignId: string;
let mapId: string;
let charId: string;
let gm: ClientSocket;
let player: ClientSocket;

type Answer = { ok: boolean; error?: string; economy?: TurnEconomy; contest?: Contest };
const call = (socket: ClientSocket, event: string, payload?: unknown) => new Promise<Answer>((resolve) => { socket.emit(event, payload, resolve); });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const combatant = (tokenId: string, type: 'player' | 'npc'): CombatantEntry => ({
  tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type, disposition: type === 'npc' ? 'hostile' : null, characterId: null,
});
const economy = (tokenId: string) => getState(campaignId).combatants.find((c) => c.tokenId === tokenId)?.economy;
/** The order: Brann (the player's), then the cultist. */
const order = (): CombatState => ({ active: false, round: 0, currentTokenId: null, combatants: [combatant('brann', 'player'), combatant('cultist', 'npc')] });
const start = async () => { gm.emit('initiative.start'); await sleep(250); };
/** The turn passes; answered once what its change does to the effects is done. */
const next = async () => { expect(await call(gm, 'initiative.next', {})).toMatchObject({ ok: true }); };
const tok = (id: string, x: number, extra: Record<string, unknown> = {}) => ({
  id, name: id === 'brann' ? 'Brann' : 'Cult Fanatic', imageUrl: '', position: { x, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
  conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', disposition: 'hostile', ...extra,
});
/** Brann at x 1, the cultist next to him at x 2. */
const placeTokens = () => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([
  tok('brann', 1, { controlledBy: playerId, type: 'player', disposition: null, characterId: charId }), tok('cultist', 2),
]) } });
/** Move a token as token.move.end does: stored, then the hook. */
async function move(tokenId: string, x: number): Promise<void> {
  const map = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
  const tokens = readTokens(map.tokens);
  const t = tokens.find((k) => k.id === tokenId)!;
  const from = { ...t.position };
  t.position = { x, y: 1 };
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens) } });
  await afterTokenMoved({ campaignId, mapId, tokenId, from, to: t.position, kind: 'move' });
}
const automation = (value: Record<string, string>) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: value } });
const effects = () => prisma.activeEffect.findMany({ where: { campaignId } });

beforeAll(async () => {
  const users = await Promise.all(['gm', 'p'].map((name) =>
    prisma.user.create({ data: { email: `econ-${name}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `Econ ${name}` } })));
  [gmId, playerId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Econ ${runId}`, ownerId: gmId, vibeSettings: {} } })).id;
  charId = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Brann', gameSystem: 'FIFTH_EDITION', data: toJson({ characterName: 'Brann', hp: { current: 10, maximum: 10, temporary: 0 } }) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: playerId, campaignId, role: 'PLAYER', characterIds: [charId] },
  ] });
  mapId = (await prisma.map.create({ data: {
    campaignId, name: 'Crypt', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 10, gridSize: 50, fogEnabled: false, annotations: [], tokens: toJson([]),
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
});

beforeEach(async () => {
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await automation({});
  await placeTokens();
  clearOffers();
  clearContests();
  clearState(campaignId);
  setState(campaignId, order());
});

afterAll(async () => {
  gm?.disconnect();
  player?.disconnect();
  await server?.close();
  clearOffers();
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId] } } });
});

describe('the turn economy', () => {
  it('is cleared at the combatant\'s own turn start, and sent with the order', async () => {
    await start();
    // The state of the start itself may still be on its way: wait for one with the Dash.
    const sent = new Promise<CombatState>((resolve) => {
      const take = (state: CombatState) => {
        if (!state.combatants.find((c) => c.tokenId === 'brann')?.economy?.dashed) return;
        player.off('initiative.state', take);
        resolve(state);
      };
      player.on('initiative.state', take);
    });
    expect((await call(player, 'economy.use', { tokenId: 'brann', action: 'dash' })).ok).toBe(true);
    expect((await sent).combatants.find((c) => c.tokenId === 'brann')?.economy).toMatchObject({ action: true, dashed: true });
    expect((await call(gm, 'economy.set', { tokenId: 'brann', patch: { reaction: true, movementFt: 30 } })).economy)
      .toEqual({ action: true, bonus: false, reaction: true, movementFt: 30, dashed: true, dashes: 1, taken: [{ action: 'dash', spent: true }] });
    await next(); // the cultist: Brann's is kept
    expect(economy('brann')).toMatchObject({ action: true, reaction: true });
    await next(); // Brann, round 2
    expect(economy('brann')).toEqual({ action: false, bonus: false, reaction: false, movementFt: 0 });
  });

  it('refuses a second action, a player acting for another token, and a token not in the fight', async () => {
    await start();
    expect((await call(player, 'economy.use', { tokenId: 'brann', action: 'help' })).ok).toBe(true);
    expect(await call(player, 'economy.use', { tokenId: 'brann', action: 'search' })).toEqual({ ok: false, error: 'The action is used this turn.' });
    // Cunning Action: Disengage as a bonus action.
    expect((await call(player, 'economy.use', { tokenId: 'brann', action: 'disengage', slot: 'bonus' })).economy).toMatchObject({ bonus: true, disengaged: true });
    expect((await call(player, 'economy.use', { tokenId: 'cultist', action: 'dodge' })).error).toBe('You can only act for your own token');
    expect((await call(gm, 'economy.use', { tokenId: 'nobody', action: 'dodge' })).error).toBe('Only a creature in the fight has a turn to spend');
    expect((await call(player, 'economy.use', { tokenId: 'brann', action: 'ready' })).error).toMatch(/trigger/);
  });

  it('marks the action in auto, in suggest unless told not to, and never by hand', async () => {
    await start();
    await automation({ standardActions: 'suggest' });
    expect((await call(player, 'economy.use', { tokenId: 'brann', action: 'dash', spend: false })).economy).toMatchObject({ action: false, dashed: true });
    await automation({ standardActions: 'manual' });
    expect((await call(player, 'economy.use', { tokenId: 'brann', action: 'disengage' })).economy).toMatchObject({ action: false, disengaged: true });
    await automation({ standardActions: 'auto' });
    expect((await call(player, 'economy.use', { tokenId: 'brann', action: 'search', spend: false })).economy).toMatchObject({ action: true });
  });

  it('sets Dodging on Dodge until the creature\'s next turn starts', async () => {
    await start();
    expect((await call(player, 'economy.use', { tokenId: 'brann', action: 'dodge' })).ok).toBe(true);
    const [row] = await effects();
    // Brann's token is his character's: the effect is on the character.
    expect(row).toMatchObject({ targetCharacterId: charId, clockTokenId: 'brann', remainingRounds: 1, appliedById: playerId });
    expect((row.effect as { name: string }).name).toBe('Dodging');
    await next(); // the cultist's turn: still dodging
    expect(await effects()).toHaveLength(1);
    await next(); // Brann's next turn
    expect(await effects()).toHaveLength(0);
  });
});

describe('taking a Dash or Disengage back', () => {
  const use = (extra: Record<string, unknown> = {}, action = 'dash') => call(player, 'economy.use', { tokenId: 'brann', action, ...extra });
  const undo = (of: number, action = 'dash') => call(player, 'economy.set', { tokenId: 'brann', patch: { undo: { action, of } } });

  it('takes the last Dash only and frees the slot it used', async () => {
    await start();
    expect((await use()).ok).toBe(true);
    expect((await use({ slot: 'bonus', ki: true })).economy)
      .toMatchObject({ action: true, bonus: true, dashes: 2, taken: [{ action: 'dash', spent: true }, { action: 'dash', bonus: true, spent: true, ki: true }] });
    expect((await undo(2)).economy).toMatchObject({ action: true, bonus: false, dashed: true, dashes: 1, taken: [{ action: 'dash', spent: true }] });
    const last = (await undo(1)).economy!;
    expect(last).toEqual({ action: false, bonus: false, reaction: false, movementFt: 0, dashed: false });
  });

  it('takes nothing back twice, nor where none was taken', async () => {
    await start();
    expect(await undo(1)).toEqual({ ok: false, error: 'Already taken back.' });
    await use();
    await use({ slot: 'bonus' });
    expect((await undo(2)).ok).toBe(true);
    // A second tap or a second device still counts two.
    expect(await undo(2)).toEqual({ ok: false, error: 'Already taken back.' });
    expect(economy('brann')).toMatchObject({ action: true, dashes: 1 });
  });

  it('frees no slot it did not spend: by hand, or already given back by hand', async () => {
    await start();
    await automation({ standardActions: 'manual' });
    await use({ slot: 'bonus' });
    await call(player, 'economy.set', { tokenId: 'brann', patch: { bonus: true } });
    expect((await undo(1)).economy).toMatchObject({ bonus: true, dashed: false });
    await automation({});
    await use({ slot: 'bonus' }, 'disengage').then((a) => expect(a.error).toBe('The bonus action is used this turn.'));
    await call(player, 'economy.set', { tokenId: 'brann', patch: { bonus: false } });
    await use({ slot: 'bonus' }, 'disengage');
    await call(player, 'economy.set', { tokenId: 'brann', patch: { bonus: false } });
    await call(player, 'economy.set', { tokenId: 'brann', patch: { bonus: true } }); // spent on something else
    expect((await undo(1, 'disengage')).economy).toMatchObject({ bonus: true, disengaged: false });
  });

  it('keeps the movement already made, and forgets the record where an old client drops the Dash', async () => {
    await prisma.character.update({ where: { id: charId }, data: { data: toJson({ characterName: 'Brann', speed: 30, hp: { current: 10, maximum: 10, temporary: 0 } }) } });
    await start();
    await use();
    await call(gm, 'economy.set', { tokenId: 'brann', patch: { movementFt: 45 } });
    expect(await undo(1)).toEqual({ ok: false, error: 'Already moved with it' });
    await call(gm, 'economy.set', { tokenId: 'brann', patch: { movementFt: 0 } });
    const dropped = (await call(player, 'economy.set', { tokenId: 'brann', patch: { dashed: false } })).economy!;
    expect(dropped).toMatchObject({ dashed: false });
    expect(dropped.taken).toBeUndefined();
    await prisma.character.update({ where: { id: charId }, data: { data: toJson({ characterName: 'Brann', hp: { current: 10, maximum: 10, temporary: 0 } }) } });
  });

  it.each([0, 45])('keeps the Dash and the %i feet walked where the action is freed by hand, and takes a second', async (feet) => {
    await start();
    await use();
    await call(gm, 'economy.set', { tokenId: 'brann', patch: { movementFt: feet } });
    expect((await call(player, 'economy.set', { tokenId: 'brann', patch: { action: false } })).economy)
      .toMatchObject({ action: false, dashed: true, dashes: 1, movementFt: feet });
    expect((await use()).economy).toMatchObject({ action: true, dashes: 2, movementFt: feet });
  });

  it('frees only the bonus action slot where the move was walked with, and no second time by Take back', async () => {
    await prisma.character.update({ where: { id: charId }, data: { data: toJson({ characterName: 'Brann', speed: 30, hp: { current: 10, maximum: 10, temporary: 0 } }) } });
    await start();
    const tap = (action: string) => call(player, 'economy.set', { tokenId: 'brann', patch: { undo: { action, of: 1, slot: 'bonus' } } });
    for (const action of ['dash', 'disengage']) {
      await use({ slot: 'bonus', ki: true }, action);
      await call(gm, 'economy.set', { tokenId: 'brann', patch: { movementFt: 45 } });
      // The square tells for a Disengage.
      if (action === 'disengage') await move('brann', 4);
      const freed = await tap(action);
      expect(freed).not.toHaveProperty('ki');
      expect(freed.economy).toMatchObject({ bonus: false, movementFt: 45 });
      expect(freed.economy!.taken!.at(-1)).toMatchObject({ action, bonus: true, ki: true });
      expect(freed.economy!.taken!.at(-1)).not.toHaveProperty('spent');
      expect((await undo(1, action)).ok).toBe(false);
      // Stale by then: nothing holds the slot any more.
      expect(await tap(action)).toEqual({ ok: false, error: 'Already taken back.' });
    }
    await prisma.character.update({ where: { id: charId }, data: { data: toJson({ characterName: 'Brann', hp: { current: 10, maximum: 10, temporary: 0 } }) } });
  });

  it('keeps a Disengage once it was walked with, not for steps taken before it', async () => {
    await start();
    await move('brann', 2);
    await use({ slot: 'bonus', ki: true }, 'disengage');
    expect(await undo(1, 'disengage')).toMatchObject({ ok: true, ki: true });
    await use({ slot: 'bonus', ki: true }, 'disengage');
    await move('brann', 4);
    expect(await undo(1, 'disengage')).toEqual({ ok: false, error: 'Already moved while disengaged.' });
    expect(economy('brann')).toMatchObject({ bonus: true, disengaged: true });
    // Put back on the square it was taken on (the DM's correction), it counts as not walked.
    await move('brann', 2);
    expect((await undo(1, 'disengage')).ok).toBe(true);
  });

  it('counts standing up as no walk, and by hand compares the feet', async () => {
    const sheet = (more: object) => prisma.character.update({ where: { id: charId }, data: { data: toJson({ characterName: 'Brann', hp: { current: 10, maximum: 10, temporary: 0 }, ...more }) } });
    await sheet({ speed: 30 });
    await start();
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([tok('brann', 1, { controlledBy: playerId, type: 'player', disposition: null, characterId: charId, conditions: ['prone'] })]) } });
    await use({ slot: 'bonus' }, 'disengage');
    expect((await call(player, 'economy.use', { tokenId: 'brann', action: 'standUp' })).economy!.movementFt).toBeGreaterThan(0);
    // This one cost no ki.
    const back = await undo(1, 'disengage');
    expect(back.ok).toBe(true);
    expect(back).not.toHaveProperty('ki');
    await automation({ movement: 'manual' });
    await use({ slot: 'bonus' }, 'disengage');
    await call(gm, 'economy.set', { tokenId: 'brann', patch: { movementFt: 45 } });
    expect(await undo(1, 'disengage')).toEqual({ ok: false, error: 'Already moved while disengaged.' });
    await sheet({});
  });

  it('gives back what a Dodge took and ends Dodging, ki with it', async () => {
    await start();
    await use({}, 'dodge');
    expect((await undo(1, 'dodge')).economy).toEqual({ action: false, bonus: false, reaction: false, movementFt: 0 });
    expect(await effects()).toHaveLength(0);
    expect(await undo(1, 'dodge')).toEqual({ ok: false, error: 'Already taken back.' });
    // Patient Defense: the bonus action and ki.
    await use({ slot: 'bonus', ki: true }, 'dodge');
    expect(await undo(1, 'dodge')).toMatchObject({ ok: true, ki: true, economy: { action: false, bonus: false } });
    // The slot it did not mark stays as the table set it.
    await use({ spend: false }, 'dodge');
    await call(player, 'economy.set', { tokenId: 'brann', patch: { action: true } });
    expect((await undo(1, 'dodge')).economy).toMatchObject({ action: true });
  });

  // With the slot named too: the player tapped the Bonus action field.
  it.each([undefined, 'bonus'])('ends only the Dodging when a Dodge is taken back on another turn (slot %s)', async (slot) => {
    await start();
    await use({ slot: 'bonus', ki: true }, 'dodge');
    await next();
    const back = await call(player, 'economy.set', { tokenId: 'brann', patch: { undo: { action: 'dodge', of: 1, slot } } });
    expect(back).toMatchObject({ ok: true, economy: { bonus: true } });
    expect(back).not.toHaveProperty('ki');
    expect(back.economy!.taken).toBeUndefined();
    expect(await effects()).toHaveLength(0);
  });

  it('is the player\'s own token only, and the record goes to nobody else', async () => {
    await start();
    expect((await call(player, 'economy.set', { tokenId: 'cultist', patch: { undo: { action: 'dash', of: 1 } } })).error).toBe('You can only act for your own token');
    const seen = waitForEvent<CombatState>(player, 'initiative.state');
    await call(gm, 'economy.use', { tokenId: 'cultist', action: 'dash' });
    expect((await seen).combatants.find((c) => c.tokenId === 'cultist')?.economy?.taken).toBeUndefined();
  });
});

describe('opportunity attacks', () => {
  it('offer the foe a card when a creature leaves its reach; using it spends the reaction', async () => {
    await start();
    const offered = waitForEvent<ReactionOffer>(gm, 'reaction.offer');
    await move('brann', 4);
    const offer = await offered;
    expect(offer).toMatchObject({ kind: 'opportunityAttack', reactorTokenId: 'cultist', triggerTokenId: 'brann', text: 'Brann leaves your reach.', mode: 'suggest', expiresAt: null });
    const resolved = waitForEvent(gm, 'reaction.resolved');
    // Not the player's creature to answer for.
    expect((await call(player, 'reaction.resolve', { id: offer.id, choice: 'use' })).ok).toBe(false);
    expect((await call(gm, 'reaction.resolve', { id: offer.id, choice: 'use' })).ok).toBe(true);
    expect(await resolved).toEqual({ id: offer.id, choice: 'use', by: 'dm' });
    expect(economy('cultist')?.reaction).toBe(true);
    // Spent: the next time Brann leaves its reach, nothing is offered.
    await move('brann', 3);
    const none = expectNoEvent(gm, 'reaction.offer');
    await move('brann', 6);
    await none;
  });

  it('offer nothing after Disengage, nor by hand, nor for a move that stays in reach', async () => {
    await start();
    const none = expectNoEvent(gm, 'reaction.offer', 600);
    await move('brann', 1); // stays next to it
    await automation({ opportunityAttacks: 'manual' });
    await move('brann', 5);
    await automation({});
    await move('brann', 1);
    expect((await call(player, 'economy.use', { tokenId: 'brann', action: 'disengage' })).ok).toBe(true);
    await move('brann', 5);
    await none;
  });

  it('go to the reacting token\'s player, and wait for the DM after a reload', async () => {
    // The player's Brann reacts as the cultist runs off.
    await start();
    const offered = waitForEvent<ReactionOffer>(player, 'reaction.offer');
    await move('cultist', 5);
    const offer = await offered;
    expect(offer.reactorTokenId).toBe('brann');
    const again = waitForEvent<ReactionOffer>(player, 'reaction.offer');
    player.emit('reactions.request_state');
    expect((await again).id).toBe(offer.id);
    expect((await call(player, 'reaction.resolve', { id: offer.id, choice: 'skip' })).ok).toBe(true);
    expect(economy('brann')?.reaction).toBe(false);
  });
});

describe('an opportunity attack card whose cause is gone', () => {
  /** Brann's player holds the card for the cultist that ran off, which the DM may have hidden since. */
  const offerPlayer = async (): Promise<ReactionOffer> => {
    await start();
    const offered = waitForEvent<ReactionOffer>(player, 'reaction.offer');
    await move('cultist', 5);
    return offered;
  };
  const patch = async (tokenId: string, change: Record<string, unknown>) => {
    const { tokens } = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(readTokens(tokens).map((t) => (t.id === tokenId ? { ...t, ...change } : t))) } });
  };

  it.each([true, false])('goes for the player and the DM as the mover drops to 0 hit points, in the same words where it is hidden (visible: %s)', async (visible) => {
    const offer = await offerPlayer();
    await patch('cultist', { hp: { current: 5, max: 5, temp: 0 }, visible });
    const closed = [player, gm].map((s) => waitForEvent(s, 'reaction.resolved'));
    expect((await call(gm, 'token.damage', { mapId, tokenId: 'cultist', parts: [{ amount: 9 }] })).ok).toBe(true);
    // As one the DM let pass: nothing says why.
    for (const told of closed) expect(await told).toEqual({ id: offer.id, choice: 'skip', by: 'dm' });
    expect(await call(player, 'reaction.resolve', { id: offer.id, choice: 'use' })).toEqual({ ok: false, error: 'That reaction is over' });
    expect(economy('brann')?.reaction).toBe(false);
  });

  it('stays while the mover is only hurt', async () => {
    const offer = await offerPlayer();
    await patch('cultist', { hp: { current: 9, max: 9, temp: 0 } });
    const none = expectNoEvent(player, 'reaction.resolved', 600);
    expect((await call(gm, 'token.damage', { mapId, tokenId: 'cultist', parts: [{ amount: 2 }] })).ok).toBe(true);
    await none;
    expect((await call(player, 'reaction.resolve', { id: offer.id, choice: 'use' })).ok).toBe(true);
  });

  it('goes as the mover\'s token is taken off the map', async () => {
    const offer = await offerPlayer();
    const closed = waitForEvent(player, 'reaction.resolved');
    await prisma.user.update({ where: { id: gmId }, data: { passwordHash: await hashPassword(TEST_PASSWORD) } });
    const agent = request.agent(createTestApp());
    await agent.post('/api/auth/login').send({ email: `econ-gm-${runId}@test.mistwarden.local`, password: TEST_PASSWORD }).expect(200);
    await agent.delete(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/cultist`).expect(200);
    expect(await closed).toEqual({ id: offer.id, choice: 'skip', by: 'dm' });
  });

  it('goes as the one who would react falls to 0 hit points', async () => {
    const offer = await offerPlayer();
    const closed = waitForEvent(player, 'reaction.resolved');
    const data = { characterName: 'Brann', hp: { current: 10, maximum: 10, temporary: 0 } };
    expect((await call(gm, 'character.hp.update', { characterId: charId, delta: -10 })).ok).not.toBe(false);
    expect(await closed).toEqual({ id: offer.id, choice: 'skip', by: 'dm' });
    await prisma.character.update({ where: { id: charId }, data: { data: toJson(data) } });
  });
});

describe('no reactions (Slow, Confusion: SRD 5.1)', () => {
  /** Put the SRD table's entry on a creature, as the Apply effect dialog does. */
  const putOn = async (name: string, target: Record<string, string>) =>
    expect((await call(gm, 'effect.apply', { targets: [target], sourceTokenId: 'cultist', effect: srdSpellEffect(name) })).ok).toBe(true);

  it('offer a slowed foe no opportunity attack, and refuse a card it took before the spell', async () => {
    await start();
    const offered = waitForEvent<ReactionOffer>(gm, 'reaction.offer');
    await move('brann', 4);
    const offer = await offered;
    await putOn('Slow', { tokenId: 'cultist' });
    expect(await call(gm, 'reaction.resolve', { id: offer.id, choice: 'use' })).toEqual({ ok: false, error: 'Slow: it cannot take reactions' });
    expect(economy('cultist')?.reaction).toBe(false);
    expect((await call(gm, 'reaction.resolve', { id: offer.id, choice: 'skip' })).ok).toBe(true);
    await move('brann', 1);
    const none = expectNoEvent(gm, 'reaction.offer', 600);
    await move('brann', 5);
    await none;
  });

  it('offer a confused character (its sheet) no card, and the DM fires no readied action for it', async () => {
    await start();
    expect((await call(player, 'economy.use', { tokenId: 'brann', action: 'ready', trigger: 'When it runs, attack' })).ok).toBe(true);
    await putOn('Confusion', { characterId: charId });
    const none = expectNoEvent(player, 'reaction.offer', 600);
    await move('cultist', 5);
    await none;
    expect(await call(gm, 'ready.fire', { tokenId: 'brann' })).toEqual({ ok: false, error: 'Confusion: it cannot take reactions' });
  });
});

describe('Ready', () => {
  it('stores the trigger, and the DM firing it offers the reaction card', async () => {
    await start();
    expect((await call(player, 'economy.use', { tokenId: 'brann', action: 'ready', trigger: 'When the door opens, attack' })).economy)
      .toMatchObject({ action: true, readied: { trigger: 'When the door opens, attack' } });
    expect((await call(player, 'ready.fire', { tokenId: 'brann' })).ok).toBe(false);
    const offered = waitForEvent<ReactionOffer>(player, 'reaction.offer');
    expect((await call(gm, 'ready.fire', { tokenId: 'brann' })).ok).toBe(true);
    const offer = await offered;
    expect(offer).toMatchObject({ kind: 'ready', text: 'When the door opens, attack' });
    expect((await call(player, 'reaction.resolve', { id: offer.id, choice: 'use' })).ok).toBe(true);
    expect(economy('brann')).toMatchObject({ reaction: true });
    expect(economy('brann')?.readied).toBeUndefined();
  });
});

describe('Grapple and Shove', () => {
  it('keeps what the bonus is made of on the roll, where it adds up to the page\'s', async () => {
    const data = (stats: object) => prisma.character.update({ where: { id: charId }, data: { data: toJson({ characterName: 'Brann', hp: { current: 10, maximum: 10, temporary: 0 }, ...stats }) } });
    await data({ stats: { strength: { score: 16 } } });
    try {
      for (const [expression, terms] of [['1d20+3', [{ label: 'Strength', amount: 3, kind: 'ability', key: 'strength' }]], ['1d20+9', undefined]] as const) {
        const id = (await call(player, 'contest.start', { tokenId: 'brann', targetTokenId: 'cultist', mapId, kind: 'grapple' })).contest!.id;
        await call(player, 'contest.roll', { contestId: id, side: 'attacker', skill: 'athletics', expression });
        const filed = await prisma.diceRoll.findFirstOrThrow({ where: { campaignId }, orderBy: { rolledAt: 'desc' } });
        expect((filed.breakdown as { terms?: unknown }).terms).toEqual(terms);
      }
    } finally { await data({}); }
  });

  it('takes the typed total of real dice, from whoever may roll that side', async () => {
    const id = (await call(player, 'contest.start', { tokenId: 'brann', targetTokenId: 'cultist', mapId, kind: 'grapple' })).contest!.id;
    const own = { contestId: id, side: 'attacker', skill: 'athletics' };
    for (const refused of [own, { ...own, expression: '1d20', typed: { total: 30 } }, { ...own, typed: { total: 100 } }]) expect((await call(player, 'contest.roll', refused)).ok).toBe(false);
    expect((await call(player, 'contest.roll', { contestId: id, side: 'target', skill: 'acrobatics', typed: { total: 30 } })).ok).toBe(false);
    expect((await call(player, 'contest.roll', { ...own, typed: { total: 30, natural: 20 } })).contest!.attacker.total).toBe(30);
  });

  it('tells each roller the d20 their own side needs, fear in sight included, and not the other side\'s to a player', async () => {
    await automation({ conditionsOnRolls: 'auto' });
    const data = (conditions: string[]) => prisma.character.update({ where: { id: charId }, data: { data: toJson({ characterName: 'Brann', hp: { current: 10, maximum: 10, temporary: 0 }, conditions }) } });
    await data(['frightened']);
    await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: charId, sourceTokenId: 'cultist', effect: toJson({
      name: 'Dread', source: { kind: 'spell', name: 'Dread' }, modifiers: [{ kind: 'condition', condition: 'frightened' }],
    }) } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([
      tok('brann', 1, { controlledBy: playerId, type: 'player', disposition: null, characterId: charId }), tok('cultist', 2, { conditions: ['Poisoned'] }),
    ]) } });
    try {
      const mine = waitForEvent<Contest>(player, 'contest.state', 3000);
      const dms = waitForEvent<Contest>(gm, 'contest.state', 3000);
      await call(player, 'contest.start', { tokenId: 'brann', targetTokenId: 'cultist', mapId, kind: 'grapple' });
      const [own, all] = await Promise.all([mine, dms]);
      expect(own.attacker.d20).toEqual({ athletics: { mode: 'disadvantage' } });
      expect(own.target.d20).toBeUndefined();
      // The DM sees the character's side; the cultist has no sheet, so no real-dice switch.
      expect(all.attacker.d20).toEqual(own.attacker.d20);
      expect(all.target.d20).toBeUndefined();
    } finally { await data([]); }
  });

  /** Brann grapples (or shoves) the cultist: a modifier no d20 can make up decides it. */
  async function contest(winner: 'attacker' | 'target', extra: Record<string, unknown> = { kind: 'grapple' }): Promise<Contest> {
    const started = await call(player, 'contest.start', { tokenId: 'brann', targetTokenId: 'cultist', mapId, ...extra });
    expect(started.ok).toBe(true);
    const id = started.contest!.id;
    expect((await call(player, 'contest.roll', { contestId: id, side: 'attacker', skill: 'athletics', expression: winner === 'attacker' ? '1d20+40' : '1d20' })).ok).toBe(true);
    // Not the player's side to roll; nor any dice but a check's.
    expect((await call(player, 'contest.roll', { contestId: id, side: 'target', skill: 'acrobatics', expression: '1d20' })).ok).toBe(false);
    expect((await call(gm, 'contest.roll', { contestId: id, side: 'target', skill: 'acrobatics', expression: '1d1+90' })).error).toMatch(/A check is 1d20/);
    const done = await call(gm, 'contest.roll', { contestId: id, side: 'target', skill: 'acrobatics', expression: winner === 'target' ? '2d20kh1+40' : '1d20' });
    expect(done.ok).toBe(true);
    return done.contest!;
  }

  it('grapples the target on a higher total: Grappled from Brann, and the action is spent', async () => {
    await automation({ effects: 'auto' });
    await start();
    const result = waitForEvent<Contest>(player, 'contest.state', 3000);
    const done = await contest('attacker');
    expect(done.result).toEqual({ winner: 'attacker', effect: 'applied', text: 'Brann grapples Cult Fanatic.' });
    expect((await result).id).toBe(done.id);
    const [row] = await effects();
    expect(row).toMatchObject({ targetTokenId: 'cultist', sourceCharacterId: charId, setConditions: ['grappled'] });
    expect(economy('brann')?.action).toBe(true);
    const cultist = readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === 'cultist');
    expect(cultist?.conditions).toContain('Grappled');
  });

  it('holds Grappled for the DM where effects on others are suggested, and sets nothing when the target wins', async () => {
    expect((await contest('attacker')).result).toMatchObject({ winner: 'attacker', effect: 'pending' });
    expect(await effects()).toMatchObject([{ pending: true }]);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    expect((await contest('target')).result).toMatchObject({ winner: 'target', effect: null, text: 'Cult Fanatic resists the grapple.' });
    expect(await effects()).toHaveLength(0);
  });

  it('rolls with the advantage, disadvantage and dice that apply, but tells nothing of an effect only the DM knows', async () => {
    const put = (target: Record<string, string>, modifiers: unknown[], hidden = false) => prisma.activeEffect.create({ data: {
      campaignId, ...target, hidden, effect: toJson({ name: 'Charm', source: { kind: 'spell', name: 'Charm' }, modifiers }),
    } });
    const poisoned = async () => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([
      tok('brann', 1, { controlledBy: playerId, type: 'player', disposition: null, characterId: charId }), tok('cultist', 2, { conditions: ['Poisoned'] }),
    ]) } });
    /** Both sides' dice as they are rolled. */
    const rolls = async (attacker = '1d20+5') => {
      const id = (await call(player, 'contest.start', { tokenId: 'brann', targetTokenId: 'cultist', mapId, kind: 'grapple' })).contest!.id;
      const first = waitForEvent<{ expression: string }>(player, 'dice.rolled');
      await call(player, 'contest.roll', { contestId: id, side: 'attacker', skill: 'athletics', expression: attacker });
      const one = (await first).expression;
      const second = waitForEvent<{ expression: string }>(gm, 'dice.rolled');
      await call(gm, 'contest.roll', { contestId: id, side: 'target', skill: 'acrobatics', expression: '1d20+2' });
      return [one, (await second).expression];
    };
    await poisoned();
    await put({ targetCharacterId: charId }, [{ kind: 'roll', on: { kind: 'check', ability: 'str' }, mode: 'adv' }, { kind: 'bonus', target: 'check.all', dice: { count: 1, sides: 4 } }]);
    await put({ targetTokenId: 'cultist' }, [{ kind: 'minusDice', target: 'check.all', dice: { count: 1, sides: 6 } }], true);
    expect(await rolls()).toEqual(['2d20kh1+1d4+5', '2d20kl1+2']);
    // Advantage from the table and disadvantage picked by hand cancel.
    expect((await rolls('2d20kl1+5'))[0]).toBe('1d20+1d4+5');
    await automation({ conditionsOnRolls: 'manual' });
    expect(await rolls()).toEqual(['1d20+1d4+5', '1d20+2']);
  });

  it('a spell on the sheet by hand that also runs on the table counts once, in a form too', async () => {
    const guidance = [{ kind: 'bonus', target: 'check.all', dice: { count: 1, sides: 4 } }];
    const { data } = await prisma.character.findUniqueOrThrow({ where: { id: charId } });
    const own = data as { hp?: object };
    await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: charId, effect: toJson({ name: 'Guidance', source: { kind: 'spell', name: 'Guidance' }, concentration: true, modifiers: guidance }) } });
    const form = { creatureId: 'gone', name: 'Wolf', current: 5, maximum: 11, source: { kind: 'spell', name: 'Polymorph' }, mind: 'form', looks: [] };
    try {
      for (const hp of [own.hp, { ...own.hp, form }]) {
        await prisma.character.update({ where: { id: charId }, data: { data: toJson({ ...own, hp, activeEffects: [{ id: 'a1', name: 'Guidance', modifiers: guidance }] }) } });
        const id = (await call(player, 'contest.start', { tokenId: 'brann', targetTokenId: 'cultist', mapId, kind: 'grapple' })).contest!.id;
        const rolled = waitForEvent<{ expression: string }>(player, 'dice.rolled');
        await call(player, 'contest.roll', { contestId: id, side: 'attacker', skill: 'athletics', expression: '1d20+5' });
        expect((await rolled).expression).toBe('1d20+1d4+5');
      }
    } finally {
      await prisma.character.update({ where: { id: charId }, data: { data: toJson(own) } });
    }
  });

  it('leaves a condition the DM keeps from the players out of the dice', async () => {
    const attack = async (extra: object) => {
      await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([tok('brann', 1, { controlledBy: playerId, type: 'player', disposition: null, conditions: ['Poisoned'], ...extra }), tok('cultist', 2)]) } });
      const id = (await call(player, 'contest.start', { tokenId: 'brann', targetTokenId: 'cultist', mapId, kind: 'grapple' })).contest!.id;
      const rolled = waitForEvent<{ expression: string }>(player, 'dice.rolled');
      await call(player, 'contest.roll', { contestId: id, side: 'attacker', skill: 'athletics', expression: '1d20+5' });
      return (await rolled).expression;
    };
    await automation({ conditionsOnRolls: 'auto' });
    expect(await attack({ hiddenConditions: ['Poisoned'] })).toBe('1d20+5');
    expect(await attack({})).toBe('2d20kl1+5');
  });

  it('counts a rogue\'s low d20 as 10 on Athletics it is proficient in (Reliable Talent), and says so', async () => {
    const { data } = await prisma.character.findUniqueOrThrow({ where: { id: charId } });
    const rogue = { ...(data as object), level: 11, class: 'Rogue', classes: [{ name: 'Rogue', level: 11 }], skills: { athletics: { proficient: true } } };
    await prisma.character.update({ where: { id: charId }, data: { data: toJson(rogue) } });
    // Every d20 shows 3.
    const random = jest.spyOn(Math, 'random').mockReturnValue(0.11);
    try {
      const id = (await call(player, 'contest.start', { tokenId: 'brann', targetTokenId: 'cultist', mapId, kind: 'grapple' })).contest!.id;
      const rolled = waitForEvent<{ result: number; purpose: string }>(player, 'dice.rolled');
      await call(player, 'contest.roll', { contestId: id, side: 'attacker', skill: 'athletics', expression: '1d20+5' });
      expect(await rolled).toMatchObject({ result: 15, purpose: 'Athletics (Grapple) (Reliable Talent: 3 → 10)' });
    } finally {
      random.mockRestore();
      await prisma.character.update({ where: { id: charId }, data: { data: toJson(data) } });
    }
  });

  it('ends when the grappled creature is out of reach after a move of either, not when the grappler takes it along', async () => {
    await automation({ effects: 'auto' });
    await contest('attacker');
    const along = async (x: number) => { gm.emit('token.move.end', { tokenId: 'brann', mapId, x, y: 1, drag: ['cultist'], placeAnyway: true }); await sleep(300); };
    await along(6);
    await along(1);
    expect(await effects()).toHaveLength(1);
    await move('cultist', 2); // still next to Brann
    expect(await effects()).toHaveLength(1);
    await move('cultist', 6);
    expect(await effects()).toHaveLength(0);
  });

  it('shoves prone with a Prone effect, or pushes the target 5 feet away (D2: forced movement)', async () => {
    await automation({ effects: 'auto' });
    expect((await contest('attacker', { kind: 'shove', shove: 'prone' })).result).toMatchObject({ effect: 'applied', text: 'Brann knocks Cult Fanatic prone.' });
    expect(await effects()).toMatchObject([{ targetTokenId: 'cultist', setConditions: ['prone'] }]);
    expect((await contest('attacker', { kind: 'shove', shove: 'push' })).result).toMatchObject({ effect: 'applied', text: 'Brann pushes Cult Fanatic 5 feet away.' });
    expect(readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === 'cultist')?.position).toEqual({ x: 3, y: 1 });
    expect(await effects()).toHaveLength(1);
  });

  it('drops a contest left unrolled for ten minutes', async () => {
    const started = await call(player, 'contest.start', { tokenId: 'brann', targetTokenId: 'cultist', mapId, kind: 'grapple' });
    expect(openContests(campaignId, 'GM', gmId).map((c) => c.id)).toEqual([started.contest!.id]);
    // Read eleven minutes on: dropped. The clock is moved only for this synchronous read, not under the sockets.
    const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 11 * 60 * 1000);
    try {
      expect(openContests(campaignId, 'GM', gmId)).toEqual([]);
    } finally {
      clock.mockRestore();
    }
    expect((await call(player, 'contest.roll', { contestId: started.contest!.id, side: 'attacker', skill: 'athletics', expression: '1d20' })).error).toBe('That contest is over');
  });

  it('is refused under the 2024 rules', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { rules: { grapple: '2024-save' } } });
    try {
      for (const extra of [{ kind: 'grapple' }, { kind: 'shove', shove: 'prone' }]) {
        expect((await call(player, 'contest.start', { tokenId: 'brann', targetTokenId: 'cultist', mapId, ...extra })).error).toMatch(/2024/);
      }
    } finally {
      await prisma.campaign.update({ where: { id: campaignId }, data: { rules: {} } });
    }
  });
});
