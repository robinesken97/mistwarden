// Added for Mistwarden on 2026-12-14.
/**
 * Spell riders and typed damage by hand over the socket: a GM, a ranger's
 * player and another player.
 *
 * - Hunter's Mark's mark: set at the apply (`markTarget`), moved by
 *   `effect.mark` by whoever may end the effect, onto a creature they may
 *   name, and sent to a player only where they are sent the marked creature.
 * - `token.damage` (GM only): a stat block's "nonmagical attacks that aren't
 *   silvered" resistance holds against a mundane weapon and not a magical one;
 *   the damage, and to a player the defense only where `playersSeeDefenses`
 *   allows it and no DM-only effect is among its sources, and nothing at all
 *   for a token they are not sent, nor for one whose hit points are kept back
 *   from them unless they may see its defenses (the amount would give a
 *   resistance away).
 * - `character.hp.update` with `itemId`: the item gives the type and traits.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, expectNoEvent, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { readTokens, toJson } from '../../utils/prisma-json';
import { srdSpellEffect } from '../../utils/rules/effects/srdSpells';
import type { EffectView } from '../../services/effects';

jest.setTimeout(30000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string;
let rangerId: string;
let otherId: string;
let campaignId: string;
let mapId: string;
let rangerChar: string;
let bowId: string;
let magicBowId: string;
let gm: ClientSocket;
let ranger: ClientSocket;
let other: ClientSocket;
const open: ClientSocket[] = [];
let rangerState: EffectView[] = [];

type Answer = { ok: boolean; error?: string; [key: string]: unknown };
type Damaged = { tokenId: string; amount: number; defense?: { lines: string[] } };

const WIGHT_BLOCK = { damageResistances: "necrotic; bludgeoning, piercing, and slashing from nonmagical attacks that aren't silvered" };
const tok = (id: string, extra: Record<string, unknown> = {}) => ({
  id, name: id, imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
  conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', ...extra,
});
const wight = `wight-${runId}`;
const bandit = `bandit-${runId}`;
const lurker = `lurker-${runId}`;
const pet = `pet-${runId}`;
const call = (socket: ClientSocket, event: string, payload: unknown) => new Promise<Answer>((resolve) => { socket.emit(event, payload, resolve); });
const setting = (on: boolean) => prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeDefenses: on } });
const resetHp = async () => {
  const map = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
  const tokens = readTokens(map.tokens).map((t) => (t.hp ? { ...t, hp: { current: 45, max: 45, temp: 0 }, showHpBar: false } : t));
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens) } });
};
/** Whether the table sees a token's hit points bar. */
const showBar = async (id: string, on: boolean) => {
  const map = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(readTokens(map.tokens).map((t) => (t.id === id ? { ...t, showHpBar: on } : t))) } });
};
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function eventually<T>(read: () => T, ok: (value: T) => boolean): Promise<T> {
  for (let i = 0; i < 60; i += 1) {
    if (ok(read())) return read();
    await sleep(50);
  }
  throw new Error(`never held: ${JSON.stringify(read())}`);
}
const applyMark = (socket: ClientSocket, markTarget: unknown) =>
  call(socket, 'effect.apply', { targets: [{ characterId: rangerChar }], sourceCharacterId: rangerChar, effect: srdSpellEffect("Hunter's Mark"), markTarget });

beforeAll(async () => {
  const users = await Promise.all(['gm', 'ranger', 'other'].map((name) =>
    prisma.user.create({ data: { email: `ride-${name}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `Ride ${name}` } })));
  [gmId, rangerId, otherId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Ride ${runId}`, ownerId: gmId, vibeSettings: {} } })).id;
  const sheet = { characterName: 'Tamsin', hp: { current: 30, maximum: 30, temporary: 0 }, activeEffects: [{ name: 'Stoneskin' }] };
  rangerChar = (await prisma.character.create({ data: { userId: rangerId, campaignId, name: 'Tamsin', gameSystem: 'FIFTH_EDITION', data: toJson(sheet) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: rangerId, campaignId, role: 'PLAYER', characterIds: [rangerChar] },
    { userId: otherId, campaignId, role: 'PLAYER', characterIds: [] },
  ] });
  const hp = { current: 45, max: 45, temp: 0 };
  mapId = (await prisma.map.create({ data: {
    campaignId, name: 'Crypt', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 10, height: 10, gridSize: 50, fogEnabled: false, annotations: [],
    tokens: toJson([
      tok(`tamsin-${runId}`, { characterId: rangerChar, controlledBy: rangerId, type: 'player' }),
      tok(wight, { hp, statBlock: WIGHT_BLOCK }),
      tok(bandit, { hp }),
      tok(pet, { hp, statBlock: WIGHT_BLOCK, controlledBy: rangerId }),
      tok(lurker, { hp, visible: false }),
    ]),
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  bowId = (await prisma.itemTemplate.create({ data: { name: 'Longbow', campaignId, kind: 'weapon', damage: '1d8 piercing', properties: ['Ammunition (range 150/600)'] } })).id;
  magicBowId = (await prisma.itemTemplate.create({ data: { name: '+1 Longbow', campaignId, kind: 'weapon', damage: '1d8 piercing', bonus: 1, rarity: 'uncommon' } })).id;
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  ranger = await server.connectAndAuth(await server.loginAs(rangerId), campaignId);
  other = await server.connectAndAuth(await server.loginAs(otherId), campaignId);
  open.push(gm, ranger, other);
  ranger.on('effects.state', (s: { effects: EffectView[] }) => { rangerState = s.effects; });
});

beforeEach(async () => {
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await setting(false);
  await resetHp();
});

afterAll(async () => {
  for (const socket of open) socket.disconnect();
  await server?.close();
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.itemTemplate.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, rangerId, otherId] } } });
});

describe("Hunter's Mark's mark", () => {
  it('is set at the apply from a creature the player is sent, and the player sees it', async () => {
    const answer = await applyMark(ranger, { tokenId: wight });
    expect(answer).toMatchObject({ ok: true });
    const row = await prisma.activeEffect.findFirstOrThrow({ where: { campaignId } });
    expect(row.effect).toMatchObject({ name: "Hunter's Mark", markTargetId: wight });
    await eventually(() => rangerState, (s) => s.some((e) => e.effect.markTargetId === wight));
  });

  it('a player cannot mark a token they are not sent, nor smuggle a mark in the effect', async () => {
    expect(await applyMark(ranger, { tokenId: lurker })).toMatchObject({ ok: false, error: 'You cannot see that token' });
    const sneaked = await call(ranger, 'effect.apply', { targets: [{ characterId: rangerChar }], sourceCharacterId: rangerChar, effect: { ...srdSpellEffect("Hunter's Mark"), markTargetId: lurker } });
    expect(sneaked).toMatchObject({ ok: true });
    expect((await prisma.activeEffect.findFirstOrThrow({ where: { campaignId } })).effect).not.toHaveProperty('markTargetId');
  });

  it('an effect with no marked rider takes no mark', async () => {
    const answer = await call(ranger, 'effect.apply', { targets: [{ characterId: rangerChar }], sourceCharacterId: rangerChar, effect: srdSpellEffect('Divine Favor'), markTarget: { tokenId: wight } });
    expect(answer).toMatchObject({ ok: false, error: 'That effect marks no target' });
  });

  it('Move: the caster moves it, another player may not', async () => {
    await applyMark(ranger, { tokenId: wight });
    const id = (await prisma.activeEffect.findFirstOrThrow({ where: { campaignId } })).id;
    expect(await call(other, 'effect.mark', { id, target: { tokenId: bandit } })).toMatchObject({ ok: false, error: 'You cannot move that mark' });
    expect(await call(ranger, 'effect.mark', { id, target: { tokenId: bandit } })).toMatchObject({ ok: true, markTargetId: bandit });
    await eventually(() => rangerState, (s) => s.some((e) => e.effect.markTargetId === bandit));
    expect(await call(ranger, 'effect.mark', { id, target: { tokenId: lurker } })).toMatchObject({ ok: false, error: 'You cannot see that token' });
  });

  it('a mark the GM moves onto a token the player is not sent is not sent to them', async () => {
    await applyMark(ranger, { tokenId: wight });
    const id = (await prisma.activeEffect.findFirstOrThrow({ where: { campaignId } })).id;
    expect(await call(gm, 'effect.mark', { id, target: { tokenId: lurker } })).toMatchObject({ ok: true, markTargetId: lurker });
    const state = await eventually(() => rangerState, (s) => s.some((e) => e.effect.name === "Hunter's Mark" && e.effect.markTargetId === undefined));
    expect(JSON.stringify(state)).not.toContain(lurker);
  });
});

describe('token.damage', () => {
  const hit = (itemId: string, extra: Record<string, unknown> = {}) => ({ mapId, tokenId: wight, parts: [{ amount: 11 }, { amount: 3, type: 'radiant' }], itemId, ...extra });
  const collect = async (payload: unknown) => {
    const waits = [ranger, other].map((s) => waitForEvent<Damaged>(s, 'token.damaged'));
    const gmTold = waitForEvent<Damaged>(gm, 'token.damaged');
    const answer = await call(gm, 'token.damage', payload);
    return { answer, gm: await gmTold, players: await Promise.all(waits) };
  };

  it('a mundane bow on a creature with its hit points kept back: the GM is told, no player is told anything', async () => {
    const silent = [ranger, other].map((p) => expectNoEvent(p, 'token.damaged', 500));
    const gmTold = waitForEvent<Damaged>(gm, 'token.damaged');
    const answer = await call(gm, 'token.damage', hit(bowId));
    expect(answer).toMatchObject({ ok: true, amount: 8, applied: true, hp: { current: 37, max: 45, temp: 0 } });
    expect((answer.defense as { lines: string[] }).lines).toEqual(['Resisted: piercing ×½ (11 → 5)']);
    expect((await gmTold).defense?.lines).toEqual(['Resisted: piercing ×½ (11 → 5)']);
    await Promise.all(silent);
    const stored = readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === wight);
    expect(stored?.hp).toEqual({ current: 37, max: 45, temp: 0 });
  });

  it('a hit no defense acted on is as silent for a creature with its hit points kept back', async () => {
    const silent = [ranger, other].map((p) => expectNoEvent(p, 'token.damaged', 500));
    expect(await call(gm, 'token.damage', { mapId, tokenId: bandit, parts: [{ amount: 6, type: 'fire' }] })).toMatchObject({ ok: true, amount: 6 });
    await Promise.all(silent);
  });

  it('with the hit points shown and the setting off: the damage taken, no defense', async () => {
    await showBar(wight, true);
    const seen = await collect(hit(bowId));
    for (const event of seen.players) {
      expect(event).toMatchObject({ tokenId: wight, amount: 8 });
      expect(event).not.toHaveProperty('defense');
      expect(JSON.stringify(event)).not.toMatch(/resist|Stat block|nonmagical/i);
    }
  });

  it('their own token: the controller is told the damage, another player nothing', async () => {
    const silent = expectNoEvent(other, 'token.damaged', 500);
    const told = waitForEvent<Damaged>(ranger, 'token.damaged');
    expect(await call(gm, 'token.damage', { mapId, tokenId: pet, parts: [{ amount: 11, type: 'piercing' }], itemId: bowId })).toMatchObject({ ok: true, amount: 5 });
    const event = await told;
    expect(event).toMatchObject({ tokenId: pet, amount: 5 });
    expect(event).not.toHaveProperty('defense');
    await silent;
  });

  it('a magical bow gets through: full damage', async () => {
    const answer = await call(gm, 'token.damage', hit(magicBowId));
    expect(answer).toMatchObject({ ok: true, amount: 14 });
  });

  it('with playersSeeDefenses on, players are told the damage and the defense, the hit points kept back or not', async () => {
    await setting(true);
    const seen = await collect(hit(bowId));
    for (const event of seen.players) expect(event).toMatchObject({ amount: 8, defense: { lines: ['Resisted: piercing ×½ (11 → 5)'] } });
  });

  it('a DM-only effect among the sources, hit points kept back: no player is told anything, even with the setting on', async () => {
    await setting(true);
    const secret = { name: 'Warding', source: { kind: 'spell', name: 'Warding' }, modifiers: [{ kind: 'resist', damage: ['fire'], level: 'resistance' }] };
    expect(await call(gm, 'effect.apply', { targets: [{ tokenId: bandit }], effect: secret, hidden: true })).toMatchObject({ ok: true });
    const silent = [ranger, other].map((s) => expectNoEvent(s, 'token.damaged', 500));
    expect(await call(gm, 'token.damage', { mapId, tokenId: bandit, parts: [{ amount: 10, type: 'fire' }] })).toMatchObject({ ok: true, amount: 5 });
    await Promise.all(silent);
  });

  it('a DM-only effect among the sources, hit points shown: the damage, no defense, even with the setting on', async () => {
    await setting(true);
    await showBar(bandit, true);
    const secret = { name: 'Warding', source: { kind: 'spell', name: 'Warding' }, modifiers: [{ kind: 'resist', damage: ['fire'], level: 'resistance' }] };
    expect(await call(gm, 'effect.apply', { targets: [{ tokenId: bandit }], effect: secret, hidden: true })).toMatchObject({ ok: true });
    const waits = [ranger, other].map((s) => waitForEvent<Damaged>(s, 'token.damaged'));
    const answer = await call(gm, 'token.damage', { mapId, tokenId: bandit, parts: [{ amount: 10, type: 'fire' }] });
    expect(answer).toMatchObject({ ok: true, amount: 5 });
    for (const event of await Promise.all(waits)) {
      expect(event).toMatchObject({ amount: 5 });
      expect(event).not.toHaveProperty('defense');
      expect(JSON.stringify(event)).not.toContain('Warding');
    }
  });

  it('a DM-only defense a magic weapon got through is not named to players either', async () => {
    await setting(true);
    const secret = { name: 'Veiled Hide', source: { kind: 'spell', name: 'Veiled Hide' }, modifiers: [{ kind: 'resist', damage: ['slashing'], level: 'resistance', nonmagical: true }] };
    await showBar(bandit, true);
    const shown = { name: 'Ember Ward', source: { kind: 'spell', name: 'Ember Ward' }, modifiers: [{ kind: 'resist', damage: ['fire'], level: 'resistance' }] };
    expect(await call(gm, 'effect.apply', { targets: [{ tokenId: bandit }], effect: secret, hidden: true })).toMatchObject({ ok: true });
    expect(await call(gm, 'effect.apply', { targets: [{ tokenId: bandit }], effect: shown })).toMatchObject({ ok: true });
    const waits = [ranger, other].map((s) => waitForEvent<Damaged>(s, 'token.damaged'));
    const answer = await call(gm, 'token.damage', { mapId, tokenId: bandit, parts: [{ amount: 6, type: 'slashing' }, { amount: 10, type: 'fire' }], magical: true });
    expect(answer).toMatchObject({ ok: true, amount: 11 });
    for (const event of await Promise.all(waits)) expect(JSON.stringify(event)).not.toContain('Veiled Hide');
  });

  it('a token a player is not sent: they hear nothing of it', async () => {
    await setting(true);
    const silent = [ranger, other].map((s) => expectNoEvent(s, 'token.damaged', 500));
    expect(await call(gm, 'token.damage', { mapId, tokenId: lurker, parts: [{ amount: 4, type: 'fire' }] })).toMatchObject({ ok: true, amount: 4 });
    await Promise.all(silent);
  });

  it('is the GM\'s alone, and refuses a character\'s token', async () => {
    expect(await call(ranger, 'token.damage', hit(bowId))).toMatchObject({ ok: false });
    expect(await call(gm, 'token.damage', { mapId, tokenId: `tamsin-${runId}`, parts: [{ amount: 3 }] })).toMatchObject({ ok: false, error: expect.stringMatching(/character\.hp\.update/) });
  });
});

describe('character.hp.update with a weapon', () => {
  const hpOf = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: rangerChar } })).data as { hp: { current: number } }).hp.current;
  beforeEach(() => prisma.character.update({ where: { id: rangerChar }, data: { data: toJson({ characterName: 'Tamsin', hp: { current: 30, maximum: 30, temporary: 0 }, activeEffects: [{ name: 'Stoneskin' }] }) } }));

  it('the item gives the type: Stoneskin halves a mundane bow\'s piercing, with the result line', async () => {
    const told = waitForEvent<{ defense?: { line: string } }>(gm, 'character.hp.updated');
    gm.emit('character.hp.update', { characterId: rangerChar, delta: -10, itemId: bowId });
    expect((await told).defense?.line).toBe('Resisted: piercing ×½ (10 → 5)');
    expect(await hpOf()).toBe(25);
  });

  it('a magical bow gets through Stoneskin', async () => {
    const told = waitForEvent(gm, 'character.hp.updated');
    gm.emit('character.hp.update', { characterId: rangerChar, delta: -10, itemId: magicBowId });
    await told;
    expect(await hpOf()).toBe(20);
  });
});
