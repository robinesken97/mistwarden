// Added for Mistwarden on 2026-12-13.
/**
 * Conditions from effects, and condition immunity (services/effectConditions.ts,
 * utils/sheetConditions.ts), over the socket: a GM and a player.
 *
 * - An effect with `condition: paralyzed` puts it on a character's sheet (and
 *   its token) or on a token without a sheet; its end takes it off, only where
 *   this effect set it, and a second effect giving the same keeps it.
 * - Mind Blank (a table effect, or a hand effect on the sheet) makes a
 *   character immune to charmed: an effect does not set it, and a token write
 *   adding it is refused with the reason; a stat block's Condition Immunities
 *   do the same for an NPC.
 * - A player is never told the hidden reason.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { toJson } from '../../utils/prisma-json';
import { conditionsThroughSheet, coupledCharacter } from '../../utils/sheetConditions';
import { changeInventory } from '../../services/itemGive';
import { srdSpellEffect } from '../../utils/rules/effects/srdSpells';
import { collectModifiers, deriveAttacks, readEffects, stateEffect, switchableStates, type Effect } from '../../utils/rules/effects';
import { clearState } from '../initiativeState';

jest.setTimeout(30000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string;
let pId: string;
let campaignId: string;
let mapId: string;
let charA: string;
let gm: ClientSocket;
let player: ClientSocket;

type Answer = { ok: boolean; error?: string; applied?: string[] };
const call = (socket: ClientSocket, event: string, payload: unknown) => new Promise<Answer>((resolve) => { socket.emit(event, payload, resolve); });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const tok = (id: string, extra: Record<string, unknown> = {}) => ({
  id, name: id, imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
  conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', ...extra,
});
const gives = (name: string, condition: string, extra: Record<string, unknown> = {}) => ({
  name, source: { kind: 'spell', name }, modifiers: [{ kind: 'condition', condition }], ...extra,
});
const sheetOf = async () => (await prisma.character.findUniqueOrThrow({ where: { id: charA } })).data as { conditions?: string[]; activeEffects?: unknown[] };
const tokenConditions = async (id: string) => {
  const tokens = (await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens as Array<{ id: string; conditions: string[] }>;
  return tokens.find((t) => t.id === id)!.conditions;
};
const setSheet = (extra: Record<string, unknown> = {}) =>
  prisma.character.update({ where: { id: charA }, data: { data: toJson({ characterName: 'Aria', hp: { current: 10, maximum: 10, temporary: 0 }, conditions: [], ...extra }) } });
/** Applies as the GM and waits for the condition to be written. */
const apply = async (targets: unknown[], effect: unknown, extra: Record<string, unknown> = {}) => {
  const answer = await call(gm, 'effect.apply', { targets, effect, ...extra });
  expect(answer).toMatchObject({ ok: true });
  await sleep(250);
  return answer.applied!;
};
const end = async (id: string) => {
  expect(await call(gm, 'effect.end', { id })).toMatchObject({ ok: true });
  await sleep(250);
};
const collect = <T>(socket: ClientSocket, event: string) => {
  const got: T[] = [];
  const on = (payload: T) => { got.push(payload); };
  socket.on(event, on);
  return { got, stop: () => socket.off(event, on) };
};

beforeAll(async () => {
  const users = await Promise.all(['gm', 'p'].map((name) =>
    prisma.user.create({ data: { email: `fxcond-${name}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `Cond ${name}` } })));
  [gmId, pId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Conditions ${runId}`, ownerId: gmId, vibeSettings: {} } })).id;
  charA = (await prisma.character.create({ data: { userId: pId, campaignId, name: 'Aria', gameSystem: 'FIFTH_EDITION', data: toJson({ characterName: 'Aria' }) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: pId, campaignId, role: 'PLAYER', characterIds: [charA] },
  ] });
  mapId = (await prisma.map.create({ data: {
    campaignId, name: 'Keep', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 10, height: 10, gridSize: 50, fogEnabled: false, annotations: [],
    tokens: toJson([
      tok('tokA', { characterId: charA, controlledBy: pId, type: 'player' }),
      tok('gob'),
      tok('golem', { statBlock: { conditionImmunities: 'charmed, exhaustion, frightened, paralyzed, petrified, poisoned' } }),
    ]),
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(pId), campaignId);
});

beforeEach(async () => {
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await setSheet();
  const map = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson((map.tokens as Array<Record<string, unknown>>).map((t) => ({ ...t, conditions: [] }))) } });
});

afterAll(async () => {
  gm?.disconnect();
  player?.disconnect();
  await server?.close();
  clearState(campaignId);
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, pId] } } });
});

describe('an effect with a condition', () => {
  it('sets paralyzed on a character\'s sheet and its token, and its end clears it', async () => {
    const [id] = await apply([{ characterId: charA }], gives('Hold Person', 'paralyzed'));
    expect((await sheetOf()).conditions).toEqual(['paralyzed']);
    expect(await tokenConditions('tokA')).toEqual(['Paralyzed']);
    expect((await prisma.activeEffect.findUniqueOrThrow({ where: { id } })).setConditions).toEqual(['paralyzed']);
    await end(id);
    expect((await sheetOf()).conditions).toEqual([]);
    expect(await tokenConditions('tokA')).toEqual([]);
  });

  it('sets it on a token without a sheet, and clears it', async () => {
    const [id] = await apply([{ tokenId: 'gob' }], gives('Hold Monster', 'paralyzed'));
    expect(await tokenConditions('gob')).toEqual(['Paralyzed']);
    await end(id);
    expect(await tokenConditions('gob')).toEqual([]);
  });

  it('leaves a condition the creature already had when it ends: this effect did not set it', async () => {
    await setSheet({ conditions: ['paralyzed'] });
    const [id] = await apply([{ characterId: charA }], gives('Hold Person', 'paralyzed'));
    expect((await prisma.activeEffect.findUniqueOrThrow({ where: { id } })).setConditions).toEqual([]);
    await end(id);
    expect((await sheetOf()).conditions).toEqual(['paralyzed']);
  });

  it('keeps it while a second effect giving it is in force, and clears it when that one ends', async () => {
    const [first] = await apply([{ tokenId: 'gob' }], gives('Hold Monster', 'paralyzed'));
    const [second] = await apply([{ tokenId: 'gob' }], gives('Hold Person', 'paralyzed'));
    await end(first);
    expect(await tokenConditions('gob')).toEqual(['Paralyzed']);
    expect((await prisma.activeEffect.findUniqueOrThrow({ where: { id: second } })).setConditions).toEqual(['paralyzed']);
    await end(second);
    expect(await tokenConditions('gob')).toEqual([]);
  });

  it('is the DM\'s alone while hidden effects alone give it, on a sheet and on a token', async () => {
    const marks = async (id: string) => ((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens as Array<{ id: string; hiddenConditions?: string[] }>).find((t) => t.id === id)!.hiddenConditions ?? [];
    for (const [target, id] of [[{ characterId: charA }, 'tokA'], [{ tokenId: 'gob' }, 'gob']] as const) {
      const [hidden] = await apply([target], gives('Drow Poison', 'poisoned'), { hidden: true });
      expect(await marks(id)).toEqual(['Poisoned']);
      const [open] = await apply([target], gives('Stench', 'poisoned'));
      expect(await marks(id)).toEqual([]);
      await end(open);
      expect(await marks(id)).toEqual(['Poisoned']);
      const [second] = await apply([target], gives('Stench', 'poisoned'));
      // The open one takes the condition over from the one that ends.
      await end(hidden);
      expect([await tokenConditions(id), await marks(id)]).toEqual([['Poisoned'], []]);
      await end(second);
      expect([await tokenConditions(id), await marks(id)]).toEqual([[], []]);
    }
  });

  it('stays the DM\'s alone when the character is given an item', async () => {
    const score = { score: 10, modifier: 0 };
    await setSheet({ class: 'Fighter', level: 1, race: 'Human', proficiencyBonus: 2, stats: { strength: score, dexterity: score, constitution: score, intelligence: score, wisdom: score, charisma: score } });
    const [id] = await apply([{ characterId: charA }], gives('Drow Poison', 'poisoned'), { hidden: true });
    expect(await changeInventory(campaignId, charA, (inventory) => { inventory.push({ id: randomUUID(), name: 'Rope', quantity: 1 }); return { body: {} }; })).toMatchObject({ status: 200 });
    expect(await sheetOf()).toMatchObject({ inventory: [{ name: 'Rope' }], conditions: ['poisoned'], hiddenConditions: ['poisoned'] });
    await end(id);
  });

  it('is not taken from view by a hidden effect where it was there before', async () => {
    await setSheet({ conditions: ['poisoned'] });
    const [id] = await apply([{ characterId: charA }], gives('Drow Poison', 'poisoned'), { hidden: true });
    expect(await sheetOf()).not.toHaveProperty('hiddenConditions');
    await end(id);
    expect((await sheetOf()).conditions).toEqual(['poisoned']);
  });

  it('a proposal sets nothing until the DM accepts it', async () => {
    const answer = await call(player, 'effect.apply', { targets: [{ tokenId: 'gob' }], effect: gives('Hold Person', 'paralyzed'), sourceCharacterId: charA });
    expect(answer).toMatchObject({ ok: true, applied: [] });
    await sleep(200);
    expect(await tokenConditions('gob')).toEqual([]);
    const row = await prisma.activeEffect.findFirstOrThrow({ where: { campaignId, pending: true } });
    expect(await call(gm, 'effect.accept', { id: row.id })).toMatchObject({ ok: true });
    await sleep(250);
    expect(await tokenConditions('gob')).toEqual(['Paralyzed']);
  });

  it('a validator refuses a condition the rules do not know', async () => {
    const answer = await call(gm, 'effect.apply', { targets: [{ tokenId: 'gob' }], effect: gives('Odd', 'sleepy') });
    expect(answer.ok).toBe(false);
  });
});

describe('condition immunity', () => {
  it('Mind Blank on the table blocks charmed: the effect does not set it, and the DM alone is told why', async () => {
    await apply([{ characterId: charA }], srdSpellEffect('mind blank'));
    const toGm = collect<{ text: string }>(gm, 'effect.hook');
    const toPlayer = collect<{ text: string }>(player, 'effect.hook');
    const [id] = await apply([{ characterId: charA }], gives('Charm Person', 'charmed'));
    toGm.stop(); toPlayer.stop();
    expect((await sheetOf()).conditions).toEqual([]);
    expect((await prisma.activeEffect.findUniqueOrThrow({ where: { id } })).setConditions).toEqual([]);
    expect(toGm.got.map((t) => t.text)).toContain('Charm Person: Immune to Charmed (Mind Blank): the condition was not set');
    expect(toPlayer.got).toEqual([]);
  });

  it('Mind Blank refuses charmed written through the token, with the reason', async () => {
    await apply([{ characterId: charA }], srdSpellEffect('mind blank'));
    const coupled = (await coupledCharacter(charA, campaignId))!;
    const through = await prisma.$transaction((tx) => conditionsThroughSheet(tx, coupled, ['Charmed'], { maySetSheet: true, isGm: false }));
    expect(through).toEqual({ refused: true, reason: 'Immune to Charmed (Mind Blank): the condition was not set' });
    expect((await sheetOf()).conditions).toEqual([]);
    // A condition it is not immune to still goes through.
    const ok = await prisma.$transaction((tx) => conditionsThroughSheet(tx, coupled, ['Prone'], { maySetSheet: true }));
    expect('refused' in ok).toBe(false);
  });

  it('a hidden Mind Blank is not named to a player', async () => {
    await apply([{ characterId: charA }], srdSpellEffect('mind blank'), { hidden: true });
    const coupled = (await coupledCharacter(charA, campaignId))!;
    const asPlayer = await prisma.$transaction((tx) => conditionsThroughSheet(tx, coupled, ['Charmed'], { maySetSheet: true, isGm: false }));
    expect(asPlayer).toEqual({ refused: true, reason: 'Immune to Charmed: the condition was not set' });
    const asGm = await prisma.$transaction((tx) => conditionsThroughSheet(tx, coupled, ['Charmed'], { maySetSheet: true, isGm: true }));
    expect(asGm).toEqual({ refused: true, reason: 'Immune to Charmed (Mind Blank): the condition was not set' });
  });

  it('Mind Blank as a hand effect on the sheet blocks charmed too', async () => {
    await setSheet({ activeEffects: [{ name: 'Mind Blank' }] });
    await apply([{ characterId: charA }], gives('Charm Person', 'charmed'));
    expect((await sheetOf()).conditions).toEqual([]);
  });

  it('a stat block\'s Condition Immunities block an effect\'s condition on an NPC', async () => {
    await apply([{ tokenId: 'golem' }], gives('Hold Monster', 'paralyzed'));
    expect(await tokenConditions('golem')).toEqual([]);
    await apply([{ tokenId: 'golem' }], gives('Web', 'restrained'));
    expect(await tokenConditions('golem')).toEqual(['Restrained']);
  });
});

describe('Sleep on a creature with Fey Ancestry', () => {
  const fey = { featuresAndTraits: ['Fey Ancestry'], race: 'Elf' };
  const said = 'Sleep: Immune to magical sleep (Fey Ancestry): the condition was not set';
  const setTrait = async () => {
    const map = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson((map.tokens as Array<Record<string, unknown>>).map((t) => (t.id === 'gob' ? { ...t, controlledBy: pId, statBlock: { traits: [{ name: 'Fey Ancestry', description: '' }] } } : t))) } });
  };
  afterEach(async () => {
    const map = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson((map.tokens as Array<Record<string, unknown>>).map((t) => (t.id === 'gob' ? { ...t, controlledBy: null, statBlock: undefined } : t))) } });
  });

  it.each(['a character', 'a creature'])('sets no condition on %s, and the DM alone is told why', async (which) => {
    if (which === 'a character') await setSheet(fey);
    else await setTrait();
    const toGm = collect<{ text: string }>(gm, 'effect.hook');
    const toPlayer = collect<{ text: string }>(player, 'effect.hook');
    const [id] = await apply([which === 'a character' ? { characterId: charA } : { tokenId: 'gob' }], srdSpellEffect('sleep'));
    toGm.stop(); toPlayer.stop();
    expect([(await sheetOf()).conditions, await tokenConditions('tokA'), await tokenConditions('gob')]).toEqual([[], [], []]);
    expect((await prisma.activeEffect.findUniqueOrThrow({ where: { id } })).setConditions).toEqual([]);
    expect(toGm.got.map((t) => t.text)).toEqual([said]);
    expect(toPlayer.got).toEqual([]);
  });

  it('puts one without it to sleep, and knocks one with it out by any other means', async () => {
    await apply([{ characterId: charA }, { tokenId: 'gob' }], srdSpellEffect('sleep'));
    expect([(await sheetOf()).conditions, await tokenConditions('gob')]).toEqual([['unconscious'], ['Unconscious']]);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await setSheet(fey);
    await apply([{ characterId: charA }], gives('Heavy Blow', 'unconscious'));
    expect((await sheetOf()).conditions).toEqual(['unconscious']);
  });

  it('does not take over a knock-out that ends while the spell still runs', async () => {
    await setSheet(fey);
    await apply([{ characterId: charA }], srdSpellEffect('sleep'));
    const [blow] = await apply([{ characterId: charA }], gives('Heavy Blow', 'unconscious'));
    expect((await sheetOf()).conditions).toEqual(['unconscious']);
    await end(blow);
    expect((await sheetOf()).conditions).toEqual([]);
  });
});

// Mistwarden (2026-12-25): a feature's timed state (utils/rules/effects/states.ts), switched on by the player with effect.apply.
describe('a feature\'s state', () => {
  const features = [{ name: 'Mindless Rage', description: '' }, { name: 'Channel Divinity: Sacred Weapon', description: '' }];
  type Sent = { effects: Array<{ id: string; remainingRounds: number | null; canEnd: boolean; effect: Effect }> };
  const attackTerms = async () => {
    const sheet = { ...(await sheetOf()), inventory: [{ name: 'Mace', equipped: true }], stats: { charisma: { score: 16 } } };
    const applied = (await prisma.activeEffect.findMany({ where: { campaignId, targetCharacterId: charA, pending: false } })).flatMap((r) => readEffects([r.effect]) ?? []);
    return deriveAttacks(sheet, collectModifiers({ sheet, applied }))[0].toHit.terms.filter((t) => t.label === 'Sacred Weapon').map((t) => t.amount);
  };

  it('Mindless Rage: frightened is not set while a Rage is on the sheet, and is without one', async () => {
    await setSheet({ featuresAndTraits: features, activeEffects: [{ id: 'r', name: 'Rage' }] });
    const [id] = await apply([{ characterId: charA }], gives('Fear', 'frightened'));
    expect((await sheetOf()).conditions).toEqual([]);
    await end(id);
    await setSheet({ featuresAndTraits: features });
    await apply([{ characterId: charA }], gives('Fear', 'frightened', { duration: { rounds: 5 } }));
    expect((await sheetOf()).conditions).toEqual(['frightened']);
  });

  const rage: Effect = { name: 'Rage', source: { kind: 'feature', name: 'Rage' }, modifiers: [], duration: { rounds: 10 }, inState: { key: 'rage', ends: ['unconscious'] } };

  it('Mindless Rage: a fright already there is suspended by the rage and goes on after it', async () => {
    await setSheet({ featuresAndTraits: features });
    const [fear] = await apply([{ characterId: charA }], gives('Fear', 'frightened', { duration: { rounds: 50 } }));
    const [blind] = await apply([{ characterId: charA }], gives('Blindness', 'blinded', { duration: { rounds: 50 } }));
    const states = collect<Sent>(player, 'effects.state');
    const [raging] = await apply([{ characterId: charA }], rage);
    expect((await sheetOf()).conditions).toEqual(['blinded']);
    expect(await tokenConditions('tokA')).toEqual(['Blinded']);
    const held = readEffects([(await prisma.activeEffect.findUniqueOrThrow({ where: { id: fear } })).effect])![0];
    expect([held.modifiers, held.suspended]).toEqual([[], [{ kind: 'condition', condition: 'frightened' }]]);
    // The player is not told of the bookkeeping.
    expect(JSON.stringify(states.got)).not.toContain('suspended');
    // One that comes during the rage does not take hold, and is not there after it either.
    const [late] = await apply([{ characterId: charA }], gives('Dragon Fear', 'charmed', { duration: { rounds: 50 } }));
    await end(raging);
    states.stop();
    expect((await sheetOf()).conditions).toEqual(['blinded', 'frightened']);
    await end(late);
    await end(fear);
    await end(blind);
    expect((await sheetOf()).conditions).toEqual([]);
  });

  it('a fright that ends during the rage does not come back, and a rage without the feature suspends nothing', async () => {
    await setSheet({ featuresAndTraits: features });
    const [fear] = await apply([{ characterId: charA }], gives('Fear', 'frightened', { duration: { rounds: 50 } }));
    const [raging] = await apply([{ characterId: charA }], rage);
    await end(fear);
    await end(raging);
    expect((await sheetOf()).conditions).toEqual([]);
    await setSheet();
    await apply([{ characterId: charA }], gives('Fear', 'frightened', { duration: { rounds: 50 } }));
    await apply([{ characterId: charA }], rage);
    expect((await sheetOf()).conditions).toEqual(['frightened']);
  });

  it('a fright ticked by hand stays, and the DM alone is told', async () => {
    await setSheet({ featuresAndTraits: features, conditions: ['frightened'] });
    const [toGm, toPlayer] = [collect<{ text: string }>(gm, 'effect.hook'), collect<{ text: string }>(player, 'effect.hook')];
    await apply([{ characterId: charA }], rage);
    toGm.stop(); toPlayer.stop();
    expect((await sheetOf()).conditions).toEqual(['frightened']);
    expect(toGm.got.map((h) => h.text)).toEqual(['Rage: Frightened was set by hand and is suspended while this lasts. Take it off and set it again afterwards.']);
    expect(toPlayer.got).toEqual([]);
  });

  it('Sacred Weapon: put on by its player, counted on the clock, gone after its minute or by hand', async () => {
    await setSheet({ featuresAndTraits: features });
    const [{ effect }] = switchableStates(await sheetOf());
    const states = collect<Sent>(player, 'effects.state');
    const switchOn = async () => {
      const answer = await call(player, 'effect.apply', { targets: [{ characterId: charA }], sourceCharacterId: charA, effect });
      expect(answer).toMatchObject({ ok: true, applied: [expect.any(String)] });
      await sleep(250);
      return answer.applied![0];
    };
    expect(await attackTerms()).toEqual([]);
    const id = await switchOn();
    expect(states.got.at(-1)!.effects).toEqual([expect.objectContaining({ id, remainingRounds: 10, canEnd: true, effect: expect.objectContaining({ name: 'Sacred Weapon', inState: { key: 'sacred-weapon', ends: ['unconscious'] } }) })]);
    expect(await attackTerms()).toEqual([3]);
    expect(await call(gm, 'time.pass', { minutes: 1 })).toMatchObject({ ok: true });
    await sleep(250);
    expect(await prisma.activeEffect.count({ where: { id } })).toBe(0);
    expect(await attackTerms()).toEqual([]);
    const again = await switchOn();
    expect(await call(player, 'effect.end', { id: again })).toMatchObject({ ok: true });
    await sleep(250);
    states.stop();
    expect(await attackTerms()).toEqual([]);
  });

  it('a player may not switch one on on a creature they do not control beyond a proposal, and a state with a stray key is refused', async () => {
    await setSheet({ featuresAndTraits: features });
    const [{ effect }] = switchableStates(await sheetOf());
    const answer = await call(player, 'effect.apply', { targets: [{ tokenId: 'gob' }], sourceCharacterId: charA, effect });
    expect(answer.applied ?? []).toEqual([]);
    expect(await prisma.activeEffect.count({ where: { campaignId, pending: false } })).toBe(0);
    const stray = { ...effect, inState: { key: 'sacred-weapon', rounds: 5 } };
    expect(await call(player, 'effect.apply', { targets: [{ characterId: charA }], sourceCharacterId: charA, effect: stray })).toMatchObject({ ok: false, error: expect.stringContaining('rounds') });
  });
});

describe('a state that changes its creature\'s size', () => {
  const giant = (extra: Record<string, unknown> = {}) => stateEffect({ name: 'Test Growth', source: { kind: 'feature', name: 'Test Growth' }, modifiers: [], state: { key: 'test-growth', duration: { rounds: 10 }, size: 1, ...extra } } as Effect);
  const tokensNow = async () => (await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens as Array<{ id: string; size: { width: number; height: number } }>;
  const sideOf = async (id: string) => (await tokensNow()).find((t) => t.id === id)!.size.width;
  const resize = async (id: string, side: number) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson((await tokensNow()).map((t) => (t.id === id ? { ...t, size: { width: side, height: side } } : t))) } });

  it('gives the token the next footprint and its own again at the end, and players no word of the bookkeeping', async () => {
    const states = collect<unknown>(player, 'effects.state');
    const [id] = await apply([{ characterId: charA }], giant());
    expect([await sideOf('tokA'), await sideOf('gob')]).toEqual([2, 1]);
    await end(id);
    states.stop();
    expect(await sideOf('tokA')).toBe(1);
    expect(JSON.stringify(states.got)).not.toContain('sized');
  });

  it('two together are two sizes, whichever ends first', async () => {
    const [grown] = await apply([{ tokenId: 'gob' }], giant());
    const [more] = await apply([{ tokenId: 'gob' }], { ...giant(), name: 'Test Swelling', inState: { key: 'test-swelling' } });
    expect(await sideOf('gob')).toBe(3);
    await end(grown);
    expect(await sideOf('gob')).toBe(2);
    await end(more);
    expect(await sideOf('gob')).toBe(1);
  });

  it('leaves a size the DM gave meanwhile, and a Small creature that grows to Medium on its square', async () => {
    const [id] = await apply([{ tokenId: 'gob' }], giant());
    await resize('gob', 4);
    await end(id);
    expect(await sideOf('gob')).toBe(4);
    await resize('gob', 1);
    await setSheet({ race: 'Halfling' });
    const [small] = await apply([{ characterId: charA }], giant());
    expect(await sideOf('tokA')).toBe(1);
    await end(small);
    expect(await sideOf('tokA')).toBe(1);
  });
});
