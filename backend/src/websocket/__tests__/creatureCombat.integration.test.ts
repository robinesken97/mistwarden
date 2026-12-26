// Added for Mistwarden on 2026-12-18.
/**
 * A stat block creature in combat (services/creatureCombat.ts), over the
 * initiative and token events, on SRD 5.1 creatures word for word
 * (__tests__/helpers/srdCreatures.ts): the Adult Red Dragon's Fire Breath
 * rolled for at the start of its turn as a secret roll, its legendary actions
 * spent at their cost and back at its turn, Legendary Resistance; the Troll's
 * Regeneration as a turn hook, stopped by fire or acid damage taken through
 * token.damage; the rests time.pass gives; the spell slots and uses a day of
 * the Mage and the Couatl (utils/creatureSpells.ts). None of it ever reaches a player,
 * not even the one who controls the creature.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { readTokens, toJson } from '../../utils/prisma-json';
import { clearState, setState, type CombatantEntry } from '../initiativeState';
import { ADULT_RED_DRAGON, COUATL, MAGE, TROLL } from '../../__tests__/helpers/srdCreatures';

jest.setTimeout(30000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string;
let playerId: string;
let campaignId: string;
let mapId: string;
let gm: ClientSocket;
let player: ClientSocket;

type Hook = { text: string; tokenId?: string };
let toGm: Hook[] = [];
const toPlayer: Array<{ event: string; payload: unknown }> = [];
const gmStates: Array<{ tokenId: string; creature: { legendary: { used: number; left: number } | null; recharge: Array<{ key: string; ready: boolean }> } }> = [];
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async (ok: () => boolean | Promise<boolean>, ms = 5000) => {
  const end = Date.now() + ms;
  while (!(await ok()) && Date.now() < end) await sleep(50);
};
const call = <T = { ok: boolean; error?: string }>(socket: ClientSocket, event: string, payload?: unknown) =>
  new Promise<T>((resolve) => { socket.emit(event, payload, resolve); });
const combatant = (tokenId: string, initiative: number): CombatantEntry => ({
  tokenId, mapId, name: tokenId, imageUrl: '', initiative, hp: null, type: 'npc', disposition: 'hostile', characterId: null,
});
const statBlock = (creature: object) => ({ ac: 17, speed: '30 ft.', abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, gameSystem: 'FIFTH_EDITION', ...creature });
const tok = (id: string, extra: Record<string, unknown> = {}) => ({
  id, name: id, imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
  conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', ...extra,
});
/** The dragon, the troll (its player's to control, as a summon would be) and a goblin with no stat block. */
const setTokens = (troll: Record<string, unknown> = {}, dragon: Record<string, unknown> = {}) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([
  tok('dragon', { statBlock: statBlock(ADULT_RED_DRAGON), hp: { current: 256, max: 256, temp: 0 }, ...dragon }),
  tok('troll', { statBlock: statBlock(TROLL), hp: { current: 40, max: 84, temp: 0 }, controlledBy: playerId, ...troll }),
  tok('gob', { hp: { current: 7, max: 7, temp: 0 } }),
]) } });
const tokenOf = async (id: string) => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === id)!;
const setMode = (mode: 'manual' | null) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: mode ? { effectClock: mode } : {} } });
/** The order: the dragon, the troll, the goblin. */
const order = () => setState(campaignId, { active: false, round: 0, currentTokenId: null, combatants: [combatant('dragon', 20), combatant('troll', 15), combatant('gob', 10)] });
const start = async () => { gm.emit('initiative.start'); await sleep(400); };
const next = async () => { gm.emit('initiative.next'); await sleep(400); };
const saidOf = (start: string) => toGm.find((h) => h.text.startsWith(start))?.text;

beforeAll(async () => {
  const users = await Promise.all(['gm', 'p'].map((name) =>
    prisma.user.create({ data: { email: `crc-${name}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `Crc ${name}` } })));
  [gmId, playerId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Crc ${runId}`, ownerId: gmId, vibeSettings: {} } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: playerId, campaignId, role: 'PLAYER', characterIds: [] },
  ] });
  mapId = (await prisma.map.create({ data: {
    fogEnabled: false,
    campaignId, name: 'Cave', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 10, height: 10, gridSize: 50, annotations: [], tokens: toJson([]),
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
  gm.on('effect.hook', (h: Hook) => toGm.push(h));
  gm.on('token.creature.state', (s: (typeof gmStates)[number]) => gmStates.push(s));
  player.onAny((event: string, payload: unknown) => toPlayer.push({ event, payload }));
});

beforeEach(async () => {
  toGm = [];
  toPlayer.length = 0;
  gmStates.length = 0;
  await setMode(null);
  await setTokens();
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  clearState(campaignId);
  order();
});

afterEach(() => {
  // Whatever the player heard, it never named a creature's state, its stat block, or a trait's line.
  const heard = JSON.stringify(toPlayer);
  expect(heard).not.toMatch(/creatureState|statBlock|legendary|Regeneration|Fire Breath|Recharge/i);
  expect(toPlayer.map((p) => p.event)).not.toContain('token.creature.state');
  expect(toPlayer.map((p) => p.event)).not.toContain('effect.hook');
});

afterAll(async () => {
  gm?.disconnect();
  player?.disconnect();
  await server?.close();
  clearState(campaignId);
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId] } } });
});

describe('Recharge 5–6, at the start of the creature\'s turn', () => {
  it('rolls a d6 for a spent Fire Breath as a secret roll, and brings it back on a 5 or 6', async () => {
    await setTokens({}, { creatureState: { spent: ['Fire Breath'], legendaryUsed: 3 } });
    await start();
    await until(() => !!saidOf('Fire Breath:'));
    const roll = await prisma.diceRoll.findFirstOrThrow({ where: { campaignId } });
    expect(roll).toMatchObject({ expression: '1d6', secret: true, purpose: 'Recharge: Fire Breath (Recharge 5-6)' });
    const back = roll.result >= 5;
    expect(saidOf('Fire Breath:')).toBe(back ? `Fire Breath: recharges (rolled ${roll.result})` : `Fire Breath: not recharged (rolled ${roll.result})`);
    // Its legendary actions are all back too.
    expect((await tokenOf('dragon')).creatureState ?? null).toEqual(back ? null : { spent: ['Fire Breath'], rechargeRolled: { 'Fire Breath': roll.result } });
    await until(() => gmStates.length > 0);
    expect(gmStates.at(-1)).toMatchObject({ tokenId: 'dragon', creature: { legendary: { used: 0, left: 3 }, recharge: [{ key: 'Fire Breath', ready: back }] } });
  });

  it('is rolled by the seated GM, not by an owner who handed the seat over and is a player now', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { ownerId: playerId } });
    try {
      await setTokens({}, { creatureState: { spent: ['Fire Breath'], legendaryUsed: 3 } });
      await start();
      await until(() => !!saidOf('Fire Breath:'));
      const roll = await prisma.diceRoll.findFirstOrThrow({ where: { campaignId } });
      expect(roll).toMatchObject({ purpose: 'Recharge: Fire Breath (Recharge 5-6)', secret: true, userId: gmId });
      // Nothing of it reached the old owner live (the afterEach checks the rest).
      expect(toPlayer.filter((p) => p.event.startsWith('dice.rolled'))).toEqual([]);
    } finally {
      await prisma.campaign.update({ where: { id: campaignId }, data: { ownerId: gmId } });
    }
  });

  it('rolls nothing for an entry that is ready', async () => {
    await start();
    await sleep(300);
    expect(await prisma.diceRoll.count({ where: { campaignId } })).toBe(0);
  });
});

describe('Regeneration, the Troll\'s turn-start hook', () => {
  it('heals 10 at the start of its turn, and tells the DM alone', async () => {
    await start();
    await next();
    await until(async () => (await tokenOf('troll')).hp?.current === 50);
    expect((await tokenOf('troll')).hp).toEqual({ current: 50, max: 84, temp: 0 });
    expect(toGm.filter((h) => h.tokenId === 'troll').map((h) => h.text)).toEqual(['Regeneration: heals 10']);
  });

  it('does not function at the start of its next turn after it took fire damage, and works again after', async () => {
    await start();
    expect(await call(gm, 'token.damage', { mapId, tokenId: 'troll', parts: [{ amount: 5, type: 'fire' }] })).toMatchObject({ ok: true });
    expect((await tokenOf('troll')).creatureState).toEqual({ damagedBy: ['fire'] });
    await next();
    await until(() => !!saidOf('Regeneration:'));
    expect(saidOf('Regeneration:')).toBe("Regeneration: doesn't function this turn (it took fire damage since its last turn)");
    expect((await tokenOf('troll')).hp?.current).toBe(35);
    expect((await tokenOf('troll')).creatureState).toBeUndefined();
    toGm = [];
    await next(); await next(); await next();
    await until(async () => (await tokenOf('troll')).hp?.current === 45);
    await until(() => !!saidOf('Regeneration:'));
    expect(saidOf('Regeneration:')).toBe('Regeneration: heals 10');
  });

  it('does not stop for damage of another type', async () => {
    await start();
    await call(gm, 'token.damage', { mapId, tokenId: 'troll', parts: [{ amount: 5, type: 'slashing' }] });
    await next();
    await until(async () => (await tokenOf('troll')).hp?.current === 45);
  });

  it('at 0 hit points after acid damage: it dies, said to the DM', async () => {
    await setTokens({ hp: { current: 3, max: 84, temp: 0 } });
    await start();
    await call(gm, 'token.damage', { mapId, tokenId: 'troll', parts: [{ amount: 9, type: 'acid' }] });
    await next();
    await until(() => !!saidOf('Regeneration:'));
    expect(saidOf('Regeneration:')).toBe("Regeneration: it starts its turn at 0 hit points and doesn't regenerate (it took acid damage): it dies");
    expect((await tokenOf('troll')).hp?.current).toBe(0);
  });

  it('only says it where the campaign keeps the clock by hand', async () => {
    await setMode('manual');
    await start();
    await next();
    await until(() => !!saidOf('Regeneration:'));
    expect(saidOf('Regeneration:')).toBe('Regeneration: heals 10 (apply it by hand)');
    expect((await tokenOf('troll')).hp?.current).toBe(40);
  });
});

describe('token.creature.update and token.creature.get, the DM\'s', () => {
  it('spends legendary actions at their cost, and refuses what is not left', async () => {
    await start();
    await next();
    const spent = await call<{ ok: boolean; creature: { legendary: { used: number; left: number } } }>(gm, 'token.creature.update', { mapId, tokenId: 'dragon', legendary: { spend: 'Wing Attack' } });
    expect(spent).toMatchObject({ ok: true, creature: { legendary: { used: 2, left: 1 } } });
    expect(await call(gm, 'token.creature.update', { mapId, tokenId: 'dragon', legendary: { spend: 'Wing Attack' } })).toEqual({ ok: false, error: 'Wing Attack costs 2 and 1 is left' });
    expect((await tokenOf('dragon')).creatureState).toEqual({ legendaryUsed: 2 });
    // Back at the start of its turn.
    await next(); await next();
    await until(async () => (await tokenOf('dragon')).creatureState === undefined);
  });

  it('starts a fight with every legendary action back, for the creature that does not act first too', async () => {
    await setTokens({}, { creatureState: { legendaryUsed: 2 } });
    setState(campaignId, { active: false, round: 0, currentTokenId: null, combatants: [combatant('troll', 20), combatant('dragon', 15)] });
    await start();
    await until(async () => (await tokenOf('dragon')).creatureState === undefined);
    expect((await tokenOf('dragon')).creatureState).toBeUndefined();
  });

  it('refuses a legendary action on the creature\'s own turn', async () => {
    await start();
    expect(await call(gm, 'token.creature.update', { mapId, tokenId: 'dragon', legendary: { spend: 'Detect' } }))
      .toEqual({ ok: false, error: "Legendary actions are taken at the end of another creature's turn, not on its own" });
  });

  it('marks Fire Breath used and ready, uses Legendary Resistance, and a long rest gives both back', async () => {
    expect(await call(gm, 'token.creature.update', { mapId, tokenId: 'dragon', recharge: { key: 'Fire Breath', ready: false }, resistance: { spend: true } })).toMatchObject({ ok: true });
    expect((await tokenOf('dragon')).creatureState).toEqual({ spent: ['Fire Breath'], resistanceUsed: 1 });
    expect(await call(gm, 'time.pass', { rest: 'long' })).toMatchObject({ ok: true });
    await until(async () => (await tokenOf('dragon')).creatureState === undefined && !!saidOf('dragon:'));
    expect(saidOf('dragon:')).toBe('dragon: Fire Breath, Legendary Resistance back after the long rest');
  });

  it('counts the uses a day, tells a second DM window, refuses the player, and a long rest gives them back', async () => {
    const actions = [...ADULT_RED_DRAGON.actions, { name: 'Healing Touch (3/Day)', description: 'The unicorn touches another creature.' }];
    await setTokens({}, { statBlock: statBlock({ ...ADULT_RED_DRAGON, actions }) });
    const other = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
    const otherStates: Array<{ tokenId: string; creature: { daily: unknown[] } }> = [];
    other.on('token.creature.state', (s: (typeof otherStates)[number]) => otherStates.push(s));
    const update = { mapId, tokenId: 'dragon', daily: { key: 'Healing Touch', used: 1 } };
    expect(await call(player, 'token.creature.update', update)).toMatchObject({ ok: false });
    expect(await call(gm, 'token.creature.update', update)).toMatchObject({ ok: true, creature: { daily: [{ key: 'Healing Touch', used: 1, left: 2 }] } });
    expect((await tokenOf('dragon')).creatureState).toEqual({ dailyUsed: { 'Healing Touch': 1 } });
    await until(() => otherStates.length > 0);
    expect(otherStates.at(-1)).toMatchObject({ tokenId: 'dragon', creature: { daily: [{ left: 2 }] } });
    other.disconnect();
    expect(await call(gm, 'time.pass', { rest: 'long' })).toMatchObject({ ok: true });
    await until(async () => (await tokenOf('dragon')).creatureState === undefined && !!saidOf('dragon:'));
    expect(saidOf('dragon:')).toBe('dragon: Healing Touch back after the long rest');
  });

  it('counts a caster\'s spell slots and uses a day for the DM alone, and a long rest gives them back', async () => {
    // The player controls the Mage, as a summon would be, and is told nothing of it (afterEach).
    await setTokens({ statBlock: statBlock(MAGE) }, { statBlock: statBlock(COUATL) });
    const slot = { mapId, tokenId: 'troll', slot: { level: 3, step: 1 } };
    const spell = { mapId, tokenId: 'dragon', spell: { key: 'bless', used: 2 } };
    for (const update of [slot, spell]) expect(await call(player, 'token.creature.update', update)).toMatchObject({ ok: false });
    expect(await call(player, 'token.creature.get', { mapId, tokenId: 'troll' })).toMatchObject({ ok: false });
    expect(await call(gm, 'token.creature.update', slot)).toMatchObject({ ok: true, creature: { spellcasting: [{ saveDc: 14, attackBonus: 6, casterLevel: 9 }], spellsUnread: [] } });
    expect(await call(gm, 'token.creature.update', spell)).toMatchObject({ ok: true });
    expect((await tokenOf('troll')).creatureState).toEqual({ slotsUsed: { 3: 1 } });
    expect((await tokenOf('dragon')).creatureState).toEqual({ spellsUsed: { bless: 2 } });
    expect(await call(gm, 'token.creature.update', { ...spell, spell: { key: 'bless', used: 4 } })).toEqual({ ok: false, error: 'bless is used up (3/Day)' });
    expect(await call(gm, 'token.creature.update', { ...slot, slot: { level: 10, step: 1 } })).toMatchObject({ ok: false });

    expect(await call(gm, 'time.pass', { rest: 'short' })).toMatchObject({ ok: true });
    await sleep(400);
    expect((await tokenOf('troll')).creatureState).toEqual({ slotsUsed: { 3: 1 } });
    expect(await call(gm, 'time.pass', { rest: 'long' })).toMatchObject({ ok: true });
    await until(async () => (await tokenOf('troll')).creatureState === undefined && (await tokenOf('dragon')).creatureState === undefined && !!saidOf('troll:') && !!saidOf('dragon:'));
    expect(saidOf('troll:')).toBe('troll: Spell slots back after the long rest');
    expect(saidOf('dragon:')).toBe('dragon: bless back after the long rest');
  });

  it('shows the DM the Multiattack as a list, and the player nothing', async () => {
    const got = await call<{ ok: boolean; creature: { multiattack: { steps: Array<{ action: string; count: number }> } } }>(gm, 'token.creature.get', { mapId, tokenId: 'dragon' });
    expect(got.creature.multiattack.steps.map((s) => [s.action, s.count])).toEqual([['Frightful Presence', 1], ['Bite', 1], ['Claw', 2]]);
    expect(await call(player, 'token.creature.get', { mapId, tokenId: 'troll' })).toMatchObject({ ok: false });
    expect(await call(player, 'token.creature.update', { mapId, tokenId: 'troll', clearDamage: true })).toMatchObject({ ok: false });
    expect(await call(gm, 'token.creature.get', { mapId, tokenId: 'gob' })).toEqual({ ok: false, error: 'That token has no stat block of its own' });
  });

  it('never sends a player the state, though the map they are sent carries the creature', async () => {
    await setTokens({ creatureState: { damagedBy: ['fire'] } }, { creatureState: { legendaryUsed: 1 } });
    const map = new Promise<{ mapData: { tokens: Array<Record<string, unknown>> } }>((resolve) => player.once('map.changed', resolve));
    gm.emit('map.change', { mapId });
    const tokens = (await map).mapData.tokens;
    expect(tokens.map((t) => t.id).sort()).toEqual(['dragon', 'gob', 'troll']);
    for (const t of tokens) expect(t).not.toHaveProperty('creatureState');
  });
});
