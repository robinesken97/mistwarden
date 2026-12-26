// Added for Mistwarden on 2026-12-12.
/**
 * The round clock of the table's effects (services/effectClock.ts), through
 * the initiative events and `time.pass`.
 *
 * - Rounds count down at the turn start of the clock token, and a row ends
 *   at 0. A row whose clock token is not in the order counts at the round's wrap.
 * - The turn hooks heal, damage and speak at the turn start or end of the creature.
 * - A save hook is said in the `effects` automation's `manual`, rolled in
 *   `suggest` and `auto`, and a success ends the effect in `auto` alone, its
 *   condition with it.
 * - `time.pass` counts ten rounds a minute, and a rest ends what lasts until it.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import { isDeepStrictEqual } from 'util';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { toJson } from '../../utils/prisma-json';
import { bestSaveAbility } from '../effectClock';
import { clearState, setState, type CombatantEntry } from '../../websocket/initiativeState';
import { srdSpellEffect } from '../../utils/rules/effects/srdSpells';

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
/** Polls `read` until it gives `want` (or `ms` pass) and returns the last value: the clock runs after the initiative state is sent, so a fixed sleep races it on a slow runner. */
const until = async <T>(read: () => Promise<T> | T, want: T, ms = 5000): Promise<T> => {
  const end = Date.now() + ms;
  let got = await read();
  while (!isDeepStrictEqual(got, want) && Date.now() < end) { await sleep(50); got = await read(); }
  return got;
};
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
    campaignId, name: 'Crypt', fogEnabled: false, imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 10, height: 10, gridSize: 50, annotations: [],
    tokens: toJson([tok('tokA', { characterId: charA, controlledBy: playerId, type: 'player' }), tok('gob'), tok('ogre', { statBlock: { damageImmunities: 'poison', damageResistances: 'bludgeoning, piercing, and slashing from nonmagical attacks' } }), tok('bystander'),
      // Saves that cannot miss DC 13, or make DC 30.
      tok('webbed', { statBlock: { savingThrows: { dex: 2, str: 0 } } }), tok('free', { statBlock: { savingThrows: { dex: 2, str: 0 } } }),
      tok('sage', { statBlock: { savingThrows: { wis: 30 } } }), tok('dolt', { statBlock: { savingThrows: { wis: -10 } } })]),
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
  open.push(gm, player);
});

beforeEach(async () => {
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { automation: {} } });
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
    expect(await until(() => rounds(id), 2)).toBe(2);
    await next(); // the goblin
    await next(); // the ogre
    expect(await until(() => rounds(id), 2)).toBe(2);
    await next(); // Aria again, round 2
    expect(await until(() => rounds(id), 1)).toBe(1);
    await next(); await next();
    const gone = waitForEvent<{ effects: unknown[] }>(player, 'effects.state');
    await next(); // Aria, round 3: the third turn start
    expect(await until(() => rounds(id), undefined)).toBeUndefined();
    expect((await gone).effects).toEqual([]);
  });

  it('counts a row whose clock token is not in the order when the round wraps', async () => {
    const id = await apply({ effect: effect('Bane', { duration: { rounds: 2 } }), clockTokenId: 'bystander' });
    await start();
    await next(); await next();
    expect(await until(() => rounds(id), 2)).toBe(2);
    await next(); // wrap: round 2
    expect(await until(() => rounds(id), 1)).toBe(1);
    await next(); await next();
    await next(); // wrap: round 3
    expect(await until(() => rounds(id), undefined)).toBeUndefined();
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
    const toldGm = waitForEvent(gm, 'effect.hook', 5000);
    await start();
    expect((await updated).hp.current).toBe(8);
    expect(await hp()).toBe(8);
    expect((await told).text).toBe('Regeneration: heals 3');
    await toldGm;

    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await call(gm, 'effect.apply', { targets: [{ characterId: charA }], effect: effect('Burning', { hooks: [hook('turnEnd', { damage: { count: 1, sides: 4 }, type: 'fire' })] }) });
    // The line comes after the change: wait for it, or it leaks into the next test.
    const burned = [waitForEvent(gm, 'effect.hook', 5000), waitForEvent(player, 'effect.hook', 5000)];
    await next(); // Aria's turn ends
    await Promise.all(burned);
    const left = await hp();
    expect(left).toBeGreaterThanOrEqual(4);
    expect(left).toBeLessThanOrEqual(7);
  });

  it('a prompt and a save are said to the DM and the target\'s owner, a hook on a token to the DM', async () => {
    // `manual`: a save is only said.
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'manual' } } });
    await call(gm, 'effect.apply', { targets: [{ characterId: charA }], effect: effect('Dread', { hooks: [hook('turnStart', { save: { ability: 'wis', dc: 13 }, onSuccess: 'end' })] }) });
    await call(gm, 'effect.apply', { targets: [{ tokenId: 'gob' }], effect: effect('Poisoned Wound', { hooks: [{ at: 'turnStart', of: 'target', action: { damage: { count: 1, sides: 4 }, type: 'poison' } }] }) });
    const [toOwner, toGm] = [waitForEvent<{ text: string }>(player, 'effect.hook'), waitForEvent<{ text: string }>(gm, 'effect.hook')];
    await start();
    // The DC is the DM's while the target numbers are off.
    expect((await toOwner).text).toBe('Dread: make a Wisdom saving throw. A success ends it.');
    expect((await toGm).text).toBe('Dread: make a Wisdom saving throw, DC 13. A success ends it.');
    const second = waitForEvent<{ text: string; tokenId: string }>(gm, 'effect.hook');
    await next(); // the goblin
    expect((await second).text).toMatch(/^Poisoned Wound: takes \d poison damage \(apply it by hand\)$/);
  });

  it('a prompt that already starts with the effect\'s name is not named twice', async () => {
    await call(gm, 'effect.apply', { targets: [{ tokenId: 'gob' }], effect: effect('Web', { hooks: [hook('turnStart', { prompt: 'Web: break free' })] }) });
    const told = waitForEvent<{ text: string }>(gm, 'effect.hook');
    await start();
    await next(); // the goblin
    expect((await told).text).toBe('Web: break free');
  });

  it('a rolled save tells the owner its result, and the DC only with the target numbers on', async () => {
    try {
      for (const numbers of [false, true]) {
        await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto' }, playersSeeTargetNumbers: numbers } });
        await prisma.activeEffect.deleteMany({ where: { campaignId } });
        clearState(campaignId);
        order();
        await call(gm, 'effect.apply', { targets: [{ characterId: charA }], effect: effect('Dread', { hooks: [hook('turnStart', { save: { ability: 'wis', dc: 41 }, onSuccess: 'end' })] }) });
        const [toOwner, toGm] = [waitForEvent<{ text: string }>(player, 'effect.hook'), waitForEvent<{ text: string }>(gm, 'effect.hook')];
        await start();
        expect((await toGm).text).toMatch(/^Dread: Wisdom saving throw, DC 41: -?\d+, a failure\.$/);
        expect((await toOwner).text).toMatch(numbers ? /^Dread: Wisdom saving throw, DC 41: -?\d+, a failure\.$/ : /^Dread: Wisdom saving throw: -?\d+, a failure\.$/);
      }
    } finally {
      await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: false } });
    }
  });

  // A heavy load (encumbrance variant, utils/rules/tableRules.ts) gives disadvantage on a Dexterity save, but not to a creature in a form: its gear merges or falls.
  it('auto: a character heavily loaded saves with disadvantage on Dexterity, and not while in a form', async () => {
    const wolf = await prisma.creatureTemplate.create({ data: { name: `Wolf ${runId}`, gameSystem: 'FIFTH_EDITION', source: 'srd', challengeRating: '1/4', creatureType: 'Medium beast', size: { width: 1, height: 1 },
      statBlock: { ac: 13, hpMax: 11, speed: '40 ft.', abilities: { str: 12, dex: 15, con: 12, int: 3, wis: 12, cha: 6 }, actions: [] } } });
    const sheet = (form?: Record<string, unknown>) => toJson({
      characterName: 'Aria', hp: { current: 10, maximum: 10, temporary: 0, ...(form && { form }) }, stats: { strength: { score: 10, modifier: 0 }, dexterity: { score: 10, modifier: 0 } },
      inventory: [{ name: 'Anvil', weight: 101, quantity: 1 }],
    });
    const form = { creatureId: wolf.id, name: wolf.name, current: 11, maximum: 11, source: { kind: 'feature', name: 'Wild Shape' }, mind: 'own', looks: [] };
    const saveExpression = async () => {
      clearState(campaignId);
      order();
      const got: Array<{ expression: string }> = [];
      const onRolled = (payload: { expression: string }) => { got.push(payload); };
      gm.on('dice.rolled', onRolled);
      await call(gm, 'effect.apply', { targets: [{ characterId: charA }], effect: effect('Snare', { duration: { rounds: 5 }, hooks: [hook('turnStart', { save: { ability: 'dex', dc: 5 }, onSuccess: 'end' })] }) });
      await start();
      await until(() => got.length > 0, true);
      gm.off('dice.rolled', onRolled);
      return got[0].expression;
    };
    try {
      await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto' }, rules: { encumbrance: 'variant' }, trackEncumbrance: true } });
      await prisma.character.update({ where: { id: charA }, data: { data: sheet() } });
      expect(await saveExpression()).toMatch(/^2d20kl1/);
      await prisma.activeEffect.deleteMany({ where: { campaignId } });
      await prisma.character.update({ where: { id: charA }, data: { data: sheet(form) } });
      expect(await saveExpression()).toMatch(/^1d20/);
    } finally {
      await prisma.activeEffect.deleteMany({ where: { campaignId } });
      await prisma.campaign.update({ where: { id: campaignId }, data: { automation: {}, rules: {}, trackEncumbrance: false } });
      await setHp(10);
      await prisma.creatureTemplate.delete({ where: { id: wolf.id } });
    }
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

  // The rest variant (Campaign.rules.restVariant, utils/rules/tableRules.ts): epic is five minutes and an hour, gritty eight hours and seven days.
  it('a rest takes the time the campaign\'s rest variant gives', async () => {
    const setVariant = (restVariant: string) => prisma.campaign.update({ where: { id: campaignId }, data: { rules: { restVariant } } });
    try {
      await setVariant('epic');
      const quick = await apply({ effect: effect('Quick', { duration: { rounds: 700 } }) });
      expect(await call(gm, 'time.pass', { rest: 'short' })).toMatchObject({ ok: true, ended: 0 });
      expect(await rounds(quick)).toBe(650);
      expect(await call(gm, 'time.pass', { rest: 'long' })).toMatchObject({ ok: true, ended: 0 });
      expect(await rounds(quick)).toBe(50);
      await setVariant('gritty');
      const slow = await apply({ effect: effect('Slow', { duration: { rounds: 4700 } }) });
      // Eight hours: both the 50 rounds left of the quick one and the 4700 of the slow one are over.
      expect(await call(gm, 'time.pass', { rest: 'short' })).toMatchObject({ ok: true, ended: 2 });
      expect(await prisma.activeEffect.findMany({ where: { id: { in: [quick, slow] } } })).toEqual([]);
    } finally {
      await prisma.campaign.update({ where: { id: campaignId }, data: { rules: {} } });
    }
  });
});

// "Durations and round clock" by hand: the rounds count and are shown, and the DM ends what ran out.
describe('the round clock by hand', () => {
  type Notice = { effectId: string; ends?: string; text: string };
  const heard = (socket: ClientSocket) => {
    const got: Notice[] = [];
    const on = (payload: Notice) => { got.push(payload); };
    socket.on('effect.hook', on);
    return { got, stop: () => socket.off('effect.hook', on) };
  };
  const byHand = () => prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effectClock: 'manual' } } });
  const over = (id: string, name: string) => ({ effectId: id, effect: name, ends: id, text: `${name}: its time is over.`, tokenId: 'gob' });

  it('counts to 0 by turns, names the effect to the DM once, and neither ends it nor runs its turn hooks', async () => {
    await byHand();
    const prompt = { at: 'turnStart', of: 'target', action: { prompt: 'Still held' } };
    const id = await apply({ effect: effect('Hold Person', { duration: { rounds: 1 }, hooks: [prompt] }), sourceCharacterId: charA });
    const [toGm, toPlayer] = [heard(gm), heard(player)];
    await start(); // Aria's turn starts: the last round is over
    expect(await until(() => rounds(id), 0)).toBe(0);
    await until(() => toGm.got.length, 1);
    await next(); await next(); await next(); // the goblin, the ogre, Aria again
    await sleep(200);
    toGm.stop(); toPlayer.stop();
    expect(await rounds(id)).toBe(0);
    expect(toGm.got).toEqual([over(id, 'Hold Person')]);
    expect(toPlayer.got).toEqual([]);
  });

  it('time that passes and a rest leave the effect, and name it to the DM', async () => {
    await byHand();
    const timed = await apply({ effect: effect('Longstrider', { duration: { rounds: 5 } }) });
    const rest = await apply({ effect: effect('Mage Armor', { duration: { until: 'short' } }) });
    const told = heard(gm);
    expect(await call(gm, 'time.pass', { minutes: 1 })).toMatchObject({ ok: true, ended: 0 });
    await until(() => told.got.length, 1);
    expect(await call(gm, 'time.pass', { minutes: 1 })).toMatchObject({ ok: true, ended: 0 });
    await sleep(200);
    expect(told.got).toEqual([over(timed, 'Longstrider')]);
    expect(await call(gm, 'time.pass', { rest: 'short' })).toMatchObject({ ok: true, ended: 0 });
    await until(() => told.got.length, 2);
    told.stop();
    expect(told.got[1]).toEqual(over(rest, 'Mage Armor'));
    expect(await rounds(timed)).toBe(0);
    expect(await prisma.activeEffect.findUnique({ where: { id: rest } })).not.toBeNull();
  });

  it('ends what ran out by hand at the next turn once it is back on auto, though nothing else ticks', async () => {
    await byHand();
    const id = await apply({ effect: effect('Longstrider', { duration: { rounds: 1 } }), sourceCharacterId: charA });
    await start(); // Aria's turn starts: the last round is over
    expect(await until(() => rounds(id), 0)).toBe(0);
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: {} } });
    await next(); // the goblin's turn: no clock of this row, no wrap
    expect(await until(() => prisma.activeEffect.count({ where: { id } }), 0)).toBe(0);
  });

  it('an effect that ends with its creature\'s turn stays, at 0 rounds', async () => {
    await byHand();
    await start(); await next(); // the goblin's turn
    const id = await apply({ effect: effect('Dash of Speed', { duration: { rounds: 1 }, hooks: [{ at: 'turnEnd', of: 'target', action: { end: true } }] }) });
    const told = heard(gm);
    await next(); // it ends
    await until(() => told.got.length, 1);
    await sleep(200);
    told.stop();
    expect(await rounds(id)).toBe(0);
    expect(told.got).toEqual([over(id, 'Dash of Speed')]);
  });
});

describe('save hooks follow the effects automation', () => {
  const holdPerson = (dc: number, extra: Record<string, unknown> = {}) => ({
    name: 'Hold Person', source: { kind: 'spell', name: 'Hold Person' }, duration: { rounds: 10 },
    modifiers: [{ kind: 'condition', condition: 'paralyzed' }],
    hooks: [{ at: 'turnStart', of: 'target', action: { save: { ability: 'wis', dc }, onSuccess: 'end' } }],
    ...extra,
  });
  const setMode = (effects: 'auto' | 'suggest' | 'manual') => prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects } } });
  const seats = () => setState(campaignId, { active: false, round: 0, currentTokenId: null, combatants: [combatant('sage', null), combatant('dolt', null)] });
  const tokenConditions = async (id: string) => {
    const tokens = (await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens as Array<{ id: string; conditions: string[] }>;
    return tokens.find((t) => t.id === id)!.conditions;
  };
  /** Collects what a socket is sent of one event until read. */
  const collect = <T>(socket: ClientSocket, event: string) => {
    const got: T[] = [];
    const on = (payload: T) => { got.push(payload); };
    socket.on(event, on);
    return { got, stop: () => socket.off(event, on) };
  };
  const applyTo = async (tokenId: string, dc: number, extra: Record<string, unknown> = {}) => {
    const answer = await call(gm, 'effect.apply', { targets: [{ tokenId }], effect: holdPerson(dc), ...extra });
    expect(answer.ok).toBe(true);
    await sleep(200);
    return answer.applied![0];
  };

  beforeEach(async () => {
    clearState(campaignId);
    seats();
    const map = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson((map.tokens as Array<Record<string, unknown>>).map((t) => ({ ...t, conditions: [] }))) } });
  });

  it('auto: rolled from the stat block and posted to the GM alone; a success ends the effect and its condition', async () => {
    await setMode('auto');
    const id = await applyTo('sage', 13);
    expect(await tokenConditions('sage')).toEqual(['Paralyzed']);
    // The roll tells the stat block's save bonus and the DC: the GM's (and a controlling player's), never the table's.
    const rolls = collect<{ purpose: string; label: string; expression: string; result: number; characterName: string; secret: boolean }>(gm, 'dice.rolled');
    const toPlayer = collect<unknown>(player, 'dice.rolled');
    const told = collect<{ text: string }>(gm, 'effect.hook');
    await start(); // the sage's turn starts
    await until(() => told.got.some((t) => /a success\. It ends\.$/.test(t.text)), true);
    await sleep(300); // a settle window for the negative check: nothing may reach the player
    rolls.stop(); toPlayer.stop(); told.stop();
    expect(toPlayer.got).toHaveLength(0);
    expect(rolls.got).toHaveLength(1);
    expect(rolls.got[0]).toMatchObject({ purpose: 'Wisdom Save (Hold Person)', label: 'Hold Person · DC 13', characterName: 'sage', secret: true });
    expect(rolls.got[0].expression).toBe('1d20+30');
    expect(told.got.map((t) => t.text)).toContainEqual(expect.stringMatching(/^Hold Person: Wisdom saving throw, DC 13: \d+, a success\. It ends\.$/));
    expect(await until(async () => (await prisma.activeEffect.findUnique({ where: { id } })) === null, true)).toBe(true);
    expect(await until(() => tokenConditions('sage'), [])).toEqual([]);
  });

  it('auto: a failure keeps the effect; a hidden effect\'s roll is secret, never sent to a player', async () => {
    await setMode('auto');
    const id = await applyTo('dolt', 30, { hidden: true });
    const toPlayer = collect<unknown>(player, 'dice.rolled');
    const toGm = collect<{ secret: boolean; result: number }>(gm, 'dice.rolled');
    const told = collect<{ text: string }>(gm, 'effect.hook');
    await start(); // the sage
    await next(); // the dolt
    await until(() => told.got.some((t) => /a failure\.$/.test(t.text)), true);
    await sleep(300); // a settle window for the negative check: nothing may reach the player
    toPlayer.stop(); toGm.stop(); told.stop();
    expect(toPlayer.got).toHaveLength(0);
    expect(toGm.got).toHaveLength(1);
    expect(toGm.got[0].secret).toBe(true);
    expect(told.got.map((t) => t.text)).toContainEqual(expect.stringMatching(/^Hold Person: Wisdom saving throw, DC 30: -?\d+, a failure\.$/));
    expect(await prisma.activeEffect.findUnique({ where: { id } })).not.toBeNull();
    expect(await tokenConditions('dolt')).toEqual(['Paralyzed']);
  });

  it('suggest: rolled and posted, and a success is left to the DM', async () => {
    await setMode('suggest');
    const id = await applyTo('sage', 13);
    const rolls = collect<unknown>(gm, 'dice.rolled');
    const told = collect<{ text: string }>(gm, 'effect.hook');
    await start();
    await until(() => told.got.some((t) => /the DM may end it\.$/.test(t.text)), true);
    rolls.stop(); told.stop();
    expect(rolls.got).toHaveLength(1);
    expect(told.got.map((t) => t.text)).toContainEqual(expect.stringMatching(/^Hold Person: Wisdom saving throw, DC 13: \d+, a success: the DM may end it\.$/));
    expect(await prisma.activeEffect.findUnique({ where: { id } })).not.toBeNull();
    expect(await tokenConditions('sage')).toEqual(['Paralyzed']);
  });

  it('manual: only said, never rolled', async () => {
    await setMode('manual');
    const id = await applyTo('sage', 13);
    const rolls = collect<unknown>(gm, 'dice.rolled');
    const told = collect<{ text: string }>(gm, 'effect.hook');
    await start();
    await until(() => told.got.some((t) => /A success ends it\.$/.test(t.text)), true);
    rolls.stop(); told.stop();
    expect(rolls.got).toHaveLength(0);
    expect(told.got.map((t) => t.text)).toContain('Hold Person: make a Wisdom saving throw, DC 13. A success ends it.');
    expect(await prisma.activeEffect.findUnique({ where: { id } })).not.toBeNull();
  });

  it('a creature with no save to read is told to roll by hand', async () => {
    await setMode('auto');
    setState(campaignId, { active: false, round: 0, currentTokenId: null, combatants: [combatant('gob', null)] });
    await applyTo('gob', 13);
    const told = collect<{ text: string }>(gm, 'effect.hook');
    await start();
    await until(() => told.got.some((t) => /\(roll it by hand\)$/.test(t.text)), true);
    told.stop();
    expect(told.got.map((t) => t.text)).toContain('Hold Person: make a Wisdom saving throw, DC 13. A success ends it. (roll it by hand)');
  });

  it('the round clock\'s end clears the condition the effect set', async () => {
    await setMode('manual');
    const id = await applyTo('sage', 13, { clockTokenId: 'sage' });
    await prisma.activeEffect.update({ where: { id }, data: { remainingRounds: 1 } });
    expect(await tokenConditions('sage')).toEqual(['Paralyzed']);
    await start(); // the sage's turn starts: its last round
    expect(await until(async () => (await prisma.activeEffect.findUnique({ where: { id } })) === null, true)).toBe(true);
    expect(await until(() => tokenConditions('sage'), [])).toEqual([]);
  });

  // The SRD spell table's entries (utils/rules/effects/srdSpells.ts) as the GM puts them on: the condition is set,
  // and the repeat save comes at the end of the target's own turn, through the hook runner. A token caster keeps no spell save DC: the GM's.
  it.each([
    ['Hold Person', 'Paralyzed', 'Wisdom'],
    ['Blindness/Deafness (blinded)', 'Blinded', 'Constitution'],
    ['Blindness/Deafness (deafened)', 'Deafened', 'Constitution'],
    ['Sunburst', 'Blinded', 'Constitution'],
    ['Power Word Stun', 'Stunned', 'Constitution'],
  ])('%s from the SRD table: %s, and a %s save at the end of its turn', async (name, condition, ability) => {
    await setMode('manual');
    const table = srdSpellEffect(name)!;
    // Cast by the dolt's token, which holds the concentration; a token keeps no spell save DC.
    const answer = await call(gm, 'effect.apply', { targets: [{ tokenId: 'sage' }], effect: table, sourceTokenId: 'dolt', ...(table.concentration && { concentration: true }) });
    expect(answer.error).toBeUndefined();
    const id = answer.applied![0];
    expect(await until(() => tokenConditions('sage'), [condition])).toEqual([condition]);
    const told = collect<{ text: string }>(gm, 'effect.hook');
    await start(); // the sage's turn starts: nothing is owed yet
    await sleep(200);
    expect(told.got).toEqual([]);
    await next(); // the sage's turn ends
    await until(() => told.got.length, 1);
    told.stop();
    expect(told.got.map((t) => t.text)).toEqual([`${table.name}: make a ${ability} saving throw, the spell save DC. A success ends it.`]);
    expect(await prisma.activeEffect.findUnique({ where: { id } })).not.toBeNull();
  });
});

describe('bestSaveAbility', () => {
  const pick = (tokenId: string, disadvantage?: string) => bestSaveAbility(campaignId, { targetCharacterId: null, targetTokenId: tokenId }, ['dex', 'str'], disadvantage);
  const webbed = () => apply({ targets: [{ tokenId: 'webbed' }], effect: { name: 'Webbed', source: { kind: 'spell', name: 'Web' }, modifiers: [{ kind: 'roll', on: { kind: 'save', ability: 'dex' }, mode: 'dis' }] } });

  it('takes the higher bonus, and weighs the disadvantage an effect gives against it', async () => {
    expect(await pick('free')).toBe('dex');
    // Disadvantage on Dexterity saves is worth about 3.3: Dexterity +2 falls below Strength +0.
    await webbed();
    expect(await pick('webbed')).toBe('str');
  });

  it('counts the disadvantage it is told of: Heightened Spell lowers Strength, not the Dexterity that has it already', async () => {
    await webbed();
    expect(await pick('webbed', 'Heightened Spell')).toBe('dex');
    expect(await pick('free', 'Heightened Spell')).toBe('dex');
  });
});
