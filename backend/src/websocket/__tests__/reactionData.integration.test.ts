// Added for Mistwarden on 2026-12-25.
/**
 * Reactions a feature written as data can give (rules/effects/model.ts ReactionHook, OpportunityRule), over real sockets, in a
 * fight, each with the feature and without it. The feature is invented ("Test Ward"), but for the SRD's Retaliation.
 * - Opportunity attacks: Disengage does not protect, one on entering a reach, a hit that stops the target, none from a creature
 *   attacked in melee this turn, a spell in the attack's place.
 * - A finesse weapon wielded; a melee attack in answer to an attack on another or to a spell; no damage on a save that halves;
 *   one more d20 against an attack, the higher or the lower.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import * as dice from '../../services/dice';
import * as sheets from '../handlers/characters';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { createTestUser } from '../../__tests__/helpers/db';
import logger from '../../utils/logger';
import { backgroundWork } from '../../utils/backgroundWork';
import { toJson } from '../../utils/prisma-json';
import { clearState, getState, setState, type CombatantEntry } from '../initiativeState';
import { changeEconomy } from '../../services/turnEconomy';
import * as effects from '../../services/effects';
import { combatRollsKeptFrom } from '../../services/combatEvents';
import { clearOffers, type ReactionOffer } from '../../services/reactions';
import type { CombatEventSent } from '../../utils/rules/effects/combatEvent';

jest.setTimeout(40000);

const runId = randomUUID().slice(0, 8);
type Who = 'gm' | 'alice' | 'bob';
const WHO: Who[] = ['gm', 'alice', 'bob'];
let server: WsTestServer;
const ids = {} as Record<Who, string>;
let campaignId: string, mapId: string, aliceId: string, bobId: string;
const sockets = {} as Record<Who, ClientSocket>;
const heard: Record<Who, Array<[string, unknown]>> = { gm: [], alice: [], bob: [] };

const stats = {
  strength: { score: 10, modifier: 0 }, dexterity: { score: 16, modifier: 3 }, constitution: { score: 14, modifier: 2 },
  intelligence: { score: 16, modifier: 3 }, wisdom: { score: 12, modifier: 1 }, charisma: { score: 16, modifier: 3 },
};
const base5e = { level: 5, race: 'Human', proficiencyBonus: 3, acMode: 'manual', armorClass: 14, stats, hp: { maximum: 300, current: 300, temporary: 0 }, deathSaves: { successes: 0, failures: 0 } };
const guard = () => ({
  ...base5e, classes: [{ name: 'Fighter', level: 5 }], featuresAndTraits: [{ name: 'Fighting Style: Protection' }],
  inventory: [{ id: 'shield', name: 'Shield', quantity: 1, equipped: true, armor: { kind: 'shield', base: 2 } }],
});
const plain = () => ({ ...base5e, classes: [{ name: 'Fighter', level: 5 }] });

const base = { imageUrl: '', size: { width: 1, height: 1 }, rotation: 0, metadata: {}, visible: true, layer: 'token', conditions: [] as string[], showHpBar: false };
const KNIGHT = {
  ac: 18, actions: [{ name: 'Greatsword', description: 'Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 10 (2d6 + 3) slashing damage.' }],
  reactions: [{ name: 'Parry', description: 'The knight adds 2 to its AC against one melee attack that would hit it. To do so, the knight must see the attacker and be wielding a melee weapon.' }],
};
type Tok = Record<string, unknown> & { id: string };
/** The guard dog stands next to both characters; the orc 10 to 20 feet away; the knight beside the orc. */
const tokens = (): Tok[] => [
  { ...base, id: 'pc', name: 'Aldra', position: { x: 1, y: 1 }, characterId: aliceId, controlledBy: ids.alice, type: 'player', hp: null },
  { ...base, id: 'bob', name: 'Brannoc', position: { x: 3, y: 1 }, characterId: bobId, controlledBy: ids.bob, type: 'player', hp: null },
  { ...base, id: 'dog', name: 'Mastiff', position: { x: 2, y: 1 }, controlledBy: null, type: 'npc', disposition: 'friendly', hp: { current: 200, max: 200, temp: 0 }, statBlock: { ac: 12, savingThrows: { dex: 0, wis: 0 } } },
  { ...base, id: 'orc', name: 'Orc', position: { x: 5, y: 1 }, controlledBy: null, type: 'npc', disposition: 'hostile', hp: { current: 200, max: 200, temp: 0 }, statBlock: { ac: 13, savingThrows: { dex: 0 } } },
  { ...base, id: 'knight', name: 'Knight', position: { x: 4, y: 1 }, controlledBy: null, type: 'npc', disposition: 'hostile', hp: { current: 200, max: 200, temp: 0 }, statBlock: KNIGHT },
];
const combatant = (tokenId: string, type: 'player' | 'npc', onMap = mapId): CombatantEntry => ({
  tokenId, mapId: onMap, name: tokenId, imageUrl: '', initiative: 10, hp: null, type, disposition: type === 'npc' ? 'hostile' : null, characterId: null,
});
/** The orc's turn in round 1; the order bob, then pc. */
const fight = (currentTokenId = 'orc') => setState(campaignId, {
  active: true, round: 1, currentTokenId, turnId: randomUUID(), combatants: [combatant('orc', 'npc'), combatant('bob', 'player'), combatant('pc', 'player'), combatant('dog', 'npc'), combatant('knight', 'npc')],
});
const economy = (tokenId: string) => getState(campaignId).combatants.find((c) => c.tokenId === tokenId)?.economy;

const ask = (who: Who, event: string, payload: unknown) => sockets[who].timeout(10000).emitWithAck(event, payload) as Promise<{ ok: boolean; error?: string; eventId?: string; groupId?: string }>;
const copies = (who: Who, id?: string) => heard[who].filter(([e, p]) => e === 'combat.event' && (!id || (p as CombatEventSent).id === id)).map(([, p]) => p as CombatEventSent);
const last = (who: Who, id: string) => copies(who, id).at(-1);
const offersTo = (who: Who) => heard[who].filter(([e]) => e === 'reaction.offer').map(([, p]) => p as ReactionOffer);
async function until(check: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 200; i++) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`timed out waiting for ${what}`);
}
/** The DM's moves the server is still at: nothing answers one, its last line in the log says that all of it is told. */
let moving = 0;
/** What was asked for is over: a move still under way went on into the next step, or the next test, on a slow machine. */
const quiet = async () => {
  await until(() => moving === 0, 'the end of each move');
  await backgroundWork.finished();
  await new Promise((resolve) => setTimeout(resolve, 300));
};
const hpOf = async (id: string) => ((await prisma.character.findUniqueOrThrow({ where: { id } })).data as typeof base5e).hp.current;
const setSheet = (id: string, data: object) => prisma.character.update({ where: { id }, data: { data: toJson(data) } });
const setTokens = (change: (t: Tok) => Tok) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map(change)) } });
const automation = (value: Record<string, string>) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: value } });

/** The orc casts Fireball (3rd level unless `slotLevel`) on the dog: 28 fire damage. */
const fireball = (extra: Record<string, unknown> = {}, slotLevel = 3, name = 'Fireball') => ask('gm', 'combat.request', {
  kind: 'save', mapId, actorTokenId: 'orc', targetTokenIds: ['dog'], ability: 'dex', dc: 30, onSuccess: 'half', damage: { expression: '1d1+27', parts: [{ expression: '1d1+27', type: 'fire' }] }, spell: { name, slotLevel }, ...extra,
});
/** The orc attacks `targetTokenId`: `total` without a d20, 20 damage. */
const orcAttack = (targetTokenId: string, extra: Record<string, unknown> = {}, expression = '1d1+29') => ask('gm', 'combat.request', {
  kind: 'attack', mapId, actorTokenId: 'orc', targetTokenId, roll: { expression }, damage: { expression: '1d1+19', parts: [{ expression: '1d1+19', type: 'slashing' }] }, ...extra,
});
const dogHp = async () => ((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens as unknown as Array<{ id: string; hp: { current: number } | null }>).find((t) => t.id === 'dog')!.hp!.current;

beforeAll(async () => {
  for (const who of WHO) ids[who] = (await createTestUser({ email: `reaction-data-${who}-${runId}@test.mistwarden.local`, displayName: `More ${who}` })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Reaction data ${runId}`, ownerId: ids.gm, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
  const make = async (userId: string, name: string) => (await prisma.character.create({ data: { userId, campaignId, name, gameSystem: 'FIFTH_EDITION', npc: false, data: toJson(plain()) } })).id;
  aliceId = await make(ids.alice, 'Aldra');
  bobId = await make(ids.bob, 'Brannoc');
  await prisma.campaignMembership.createMany({
    data: [
      { userId: ids.gm, campaignId, role: 'GM', characterIds: [] },
      { userId: ids.alice, campaignId, role: 'PLAYER', characterIds: [aliceId] },
      { userId: ids.bob, campaignId, role: 'PLAYER', characterIds: [bobId] },
    ],
  });
  const map = (name: string, toks: unknown) => prisma.map.create({
    data: { campaignId, name, imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none', width: 20, height: 20, gridSize: 50, fogEnabled: false, annotations: [], tokens: toJson(toks) },
  });
  mapId = (await map('Hall', tokens())).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  for (const who of WHO) {
    sockets[who] = await server.connectAndAuth(await server.loginAs(ids[who]), campaignId);
    sockets[who].onAny((event: string, payload: unknown) => { heard[who].push([event, payload]); });
  }
  const over = () => { moving = Math.max(0, moving - 1); };
  sockets.gm.on('token.move.refused', over);
  const debug = logger.debug.bind(logger) as (...of: unknown[]) => typeof logger;
  jest.spyOn(logger, 'debug').mockImplementation(((...of: unknown[]) => { if (of[0] === 'token.move.end') over(); return debug(...of); }) as never);
});

afterAll(async () => {
  for (const s of Object.values(sockets)) s?.disconnect();
  await server?.close();
  clearOffers();
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: Object.values(ids) } } });
});

beforeEach(async () => {
  clearOffers();
  clearState(campaignId);
  fight();
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await setTokens((t) => t);
  await setSheet(aliceId, plain());
  await setSheet(bobId, plain());
  await prisma.campaign.update({ where: { id: campaignId }, data: { playersSeeTargetNumbers: false, automation: { effects: 'auto' } } });
  await quiet();
  for (const who of WHO) heard[who] = [];
});

const NAME = 'Test Ward';
/** A sheet with the invented feature: these modifiers, and what else its effect and its entry hold. */
const ward = (modifiers: unknown[], sheet: object = plain(), more: { effect?: object; entry?: object } = {}) => ({
  ...sheet, featuresAndTraits: [{ name: NAME, effects: [{ name: NAME, source: { kind: 'feature', name: NAME }, modifiers, ...more.effect }], ...more.entry }],
});
const reaction = (hook: object) => ({ kind: 'reaction', reaction: hook });
const opportunity = (rule: object) => ({ kind: 'opportunity', rule });
const armed = (name: string, more: object = {}) => ({ id: name, name, quantity: 1, equipped: true, ...more });
const at = (id: string, x: number, y = 1, more: object = {}) => (t: Tok): Tok => (t.id === id ? { ...t, position: { x, y }, ...more } : t);
const move = (tokenId: string, x: number, y = 1) => { moving += 1; sockets.gm.emit('token.move.end', { tokenId, mapId, x, y }); };
const cardsOf = (who: Who) => offersTo(who).map((o) => [o.reactorTokenId, o.text]);
const use = (who: Who, option?: string, choice = 'use') => ask(who, 'reaction.resolve', { id: offersTo(who).at(-1)!.id, choice, ...(option && { option }) });
const mark = (tokenId: string, change: object) => {
  const state = getState(campaignId);
  const entry = state.combatants.find((c) => c.tokenId === tokenId)!;
  entry.economy = { action: false, bonus: false, reaction: false, movementFt: 0, ...entry.economy, ...change };
  setState(campaignId, state);
};
const clear = () => { clearOffers(); for (const who of WHO) heard[who] = []; };
const settled = async (id: string) => { await until(() => ['resolved', 'applied'].includes(last('gm', id)?.stage ?? ''), 'the event'); await quiet(); };

describe('an opportunity attack against a creature that disengaged', () => {
  it('is offered by the one whose feature says so, not by the other beside it', async () => {
    await setSheet(aliceId, ward([opportunity({ do: 'ignoreDisengage' })]));
    // The orc stands between both characters and walks away from both.
    await setTokens((t) => at('orc', 2, 2)(at('dog', 9, 9)(t)));
    mark('orc', { disengaged: true });
    move('orc', 2, 6);
    await until(() => offersTo('alice').length === 1, "Aldra's card");
    await quiet();
    expect(cardsOf('gm')).toEqual([['pc', 'Orc leaves your reach.']]);
    expect(offersTo('alice')[0]).not.toHaveProperty('options');
  });

  it('is offered by nobody without it', async () => {
    await setTokens((t) => at('orc', 2, 2)(at('dog', 9, 9)(t)));
    mark('orc', { disengaged: true });
    move('orc', 2, 6);
    await quiet();
    expect(offersTo('gm')).toEqual([]);
  });
});

describe('an opportunity attack on a creature that moves inside the reach', () => {
  it('is offered once a move, from the first square it came to, and only by the one whose feature says so', async () => {
    await setSheet(aliceId, ward([opportunity({ do: 'onMove' })]));
    await setTokens((t) => at('orc', 2, 1)(at('dog', 9, 9)(at('bob', 9, 1)(t))));
    move('orc', 2, 6);
    await until(() => offersTo('alice').length === 1, "Aldra's card");
    await quiet();
    expect(cardsOf('gm')).toEqual([['pc', 'Orc moves within your reach.']]);
    clear();
    fight();
    await setTokens((t) => at('orc', 1, 4)(at('dog', 9, 9)(t)));
    move('orc', 1, 6);
    await quiet();
    expect(offersTo('gm')).toEqual([]);
  });

  it('waits for a state where the rule names one', async () => {
    await setSheet(aliceId, ward([{ ...opportunity({ do: 'onMove' }), when: ['state:test-stance'] }]));
    await setTokens((t) => at('orc', 2, 1)(at('dog', 9, 9)(at('bob', 9, 1)(t))));
    move('orc', 2, 2);
    await quiet();
    expect(offersTo('alice')).toEqual([]);
    fight();
    await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: aliceId, appliedById: null, effect: { name: NAME, source: { kind: 'feature', name: NAME }, modifiers: [], inState: { key: 'test-stance' } } } });
    await setTokens((t) => at('orc', 2, 1)(at('dog', 9, 9)(t)));
    move('orc', 2, 2);
    await until(() => offersTo('alice').length === 1, "Aldra's card");
  });
});

describe('a longer melee reach', () => {
  /** The orc walks from 10 feet off to 15: out of a longer reach, and never in one of 5 feet. */
  const leaves = async (modifiers: unknown[]) => {
    clear();
    fight();
    await setSheet(aliceId, ward(modifiers));
    await setTokens((t) => at('orc', 1, 3)(at('dog', 9, 9)(at('bob', 9, 1)(t))));
    move('orc', 1, 4);
  };

  it('is that of an opportunity attack, but for one that is for the own turn alone', async () => {
    for (const modifiers of [[], [{ kind: 'reach', feet: 5, ownTurn: true }]]) {
      await leaves(modifiers);
      await quiet();
      expect(offersTo('gm')).toEqual([]);
    }
    await leaves([{ kind: 'reach', feet: 5 }]);
    await until(() => offersTo('alice').length === 1, "Aldra's card");
    expect(offersTo('alice')[0].text).toBe('Orc leaves your reach.');
  });
});

describe('an opportunity attack on a creature that comes into reach', () => {
  const guardian = (weapon = 'Glaive', more: object = {}) => ward([opportunity({ do: 'onEnter', wields: 'reach' })], { ...plain(), inventory: [armed(weapon, more)] });

  it('is offered with a weapon of the property in use, at its reach of 10 feet, once a round', async () => {
    await setSheet(aliceId, guardian());
    await setTokens(at('orc', 1, 5));
    move('orc', 1, 3);
    await until(() => offersTo('alice').length === 1, 'the card');
    expect(offersTo('alice')[0]).toMatchObject({ text: 'Orc enters your reach.', options: [{ key: 'attack', name: 'Attack with Glaive', weapons: ['Glaive'] }] });
    expect(await use('alice')).toEqual({ ok: true });
    expect(economy('pc')).toMatchObject({ reaction: true });
    clear();
    await setTokens(at('orc', 1, 5));
    move('orc', 1, 3);
    await quiet();
    expect(offersTo('gm')).toEqual([]);
  });

  it('is not offered without the feature, the weapon in use, or the property, inside the reach already, to a foe that disengaged, or for one it does not see', async () => {
    const nobody = async (sheet: object, from = 5, more: object = {}) => {
      clear();
      await setSheet(aliceId, sheet);
      await setTokens((t) => at('orc', 1, from, more)(at('dog', 9, 9)(t)));
      move('orc', 1, 3);
      await quiet();
      expect(offersTo('gm')).toEqual([]);
    };
    await nobody({ ...plain(), inventory: [armed('Glaive')] });
    await nobody(guardian('Glaive', { equipped: false }));
    await nobody(guardian('Longsword'));
    await nobody(guardian(), 2);
    await nobody(guardian(), 5, { conditions: ['invisible'] });
    await nobody(guardian(), 5, { visible: false });
    mark('orc', { disengaged: true });
    await nobody(guardian());
  });
});

describe('the hit of an opportunity attack that stops its target', () => {
  const stopper = () => ward([], plain(), { effect: { trigger: { on: 'hit', opportunity: true, action: { modifiers: [{ kind: 'speedScale', factor: 0 }] }, duration: { rounds: 1 }, hooks: [{ at: 'turnEnd', of: 'target', action: { end: true } }] } } });
  const strike = (total = 30) => ask('gm', 'combat.request', { kind: 'attack', mapId, actorTokenId: 'pc', targetTokenId: 'orc', roll: { expression: `1d1+${total - 1}` }, damage: { expression: '1d1' }, weapon: { name: 'Longsword' }, weaponAttack: { range: 5 } });
  const rows = () => prisma.activeEffect.count({ where: { campaignId, targetTokenId: 'orc' } });

  it('leaves its speed at 0 until the end of the turn, and no longer', async () => {
    await setSheet(aliceId, stopper());
    await automation({ effects: 'auto', movement: 'auto' });
    await setTokens(at('orc', 1, 2, { statBlock: { ac: 13, speed: '30 ft.' } }));
    move('orc', 1, 4);
    await until(() => offersTo('alice').length === 1, 'the card');
    expect(await use('alice')).toEqual({ ok: true });
    await settled((await strike()).eventId!);
    expect(await rows()).toBe(1);
    move('orc', 1, 6);
    await quiet();
    const where = async () => ((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens as unknown as Array<{ id: string; position: { y: number } }>).find((t) => t.id === 'orc')!.position.y;
    expect(await where()).toBe(4);
    sockets.gm.emit('initiative.next', { skipCards: true });
    await until(() => getState(campaignId).currentTokenId !== 'orc', 'the turn passed');
    await quiet();
    expect(await rows()).toBe(0);
  });

  it('does nothing on a miss, on an attack that is none, nor for one without the feature', async () => {
    const opened = async () => {
      clear();
      fight();
      await setTokens(at('orc', 1, 2));
      move('orc', 1, 4);
      await until(() => offersTo('alice').length === 1, 'the card');
      expect(await use('alice')).toEqual({ ok: true });
    };
    await setSheet(aliceId, stopper());
    await opened();
    await settled((await strike(2)).eventId!);
    // The chance went with the miss: this is an attack as any other.
    await settled((await strike()).eventId!);
    expect(await rows()).toBe(0);
    await setSheet(aliceId, plain());
    await opened();
    await settled((await strike()).eventId!);
    expect(await rows()).toBe(0);
  });
});

describe('no opportunity attack from a creature attacked in melee this turn', () => {
  const swing = (range: number) => ask('bob', 'combat.request', { kind: 'attack', mapId, actorTokenId: 'bob', targetTokenId: 'orc', roll: { expression: '1d1+1' }, weapon: { name: range > 10 ? 'Longbow' : 'Longsword' }, weaponAttack: { range } });
  // Between the orc and the knight; walks away from both.
  const place = (t: Tok) => at('bob', 5, 5)(at('orc', 4, 5)(at('knight', 6, 5)(t)));

  it('holds for that creature alone, hit or miss, is never sent, and is over with the turn', async () => {
    await setSheet(bobId, ward([opportunity({ do: 'notFromAttacked' })]));
    fight('bob');
    await setTokens(place);
    await settled((await swing(5)).eventId!);
    expect(economy('bob')).toMatchObject({ struck: ['orc'] });
    move('bob', 5, 9);
    await until(() => offersTo('gm').length > 0, "the knight's card");
    await quiet();
    expect(cardsOf('gm')).toEqual([['knight', 'Brannoc leaves your reach.']]);
    for (const who of WHO) expect(JSON.stringify(heard[who])).not.toContain('struck');
    sockets.gm.emit('initiative.next', { skipCards: true });
    await until(() => getState(campaignId).currentTokenId !== 'bob', 'the turn passed');
    expect(economy('bob')).not.toHaveProperty('struck');
  });

  it('asks for a melee attack and the feature', async () => {
    for (const [sheet, range] of [[ward([opportunity({ do: 'notFromAttacked' })]), 150], [plain(), 5]] as const) {
      clear();
      await setSheet(bobId, sheet);
      fight('bob');
      await setTokens(place);
      await settled((await swing(range)).eventId!);
      expect(economy('bob')).not.toHaveProperty('struck');
      move('bob', 5, 9);
      await until(() => offersTo('gm').length === 2, 'both cards');
    }
  });
});

describe('a spell in place of an opportunity attack', () => {
  const caster = () => ward([opportunity({ do: 'spell' })], { ...plain(), classes: [{ name: 'Wizard', level: 5 }], spellcasting: { ability: 'intelligence', slots: { 2: { total: 2, expended: 0 } }, spells: [] } });
  const spell = (name: string, targetTokenIds = ['orc'], extra: object = {}) => ask('alice', 'combat.request', { kind: 'save', mapId, actorTokenId: 'pc', targetTokenIds, ability: 'wis', spell: { name, slotLevel: 2 }, ...extra });
  const opened = async () => {
    clear();
    fight();
    await setTokens(at('orc', 1, 2));
    move('orc', 1, 4);
    await until(() => offersTo('alice').length === 1, 'the card');
  };
  beforeAll(async () => {
    const row = { source: 'homebrew', campaignId, level: 2, school: 'evocation', description: 'Test', classes: ['Wizard'], components: 'V', duration: 'Instantaneous', range: '60 feet' };
    await prisma.spellTemplate.createMany({ data: [{ ...row, name: 'Test Bolt', castingTime: '1 action' }, { ...row, name: 'Test Word', castingTime: '1 bonus action' }] });
  });
  afterAll(async () => { await prisma.spellTemplate.deleteMany({ where: { campaignId } }); });

  it('is one of the card\'s two options, and may be cast at the mover alone, with 1 action', async () => {
    await setSheet(aliceId, caster());
    await opened();
    expect(offersTo('alice')[0].options?.map((o) => o.key)).toEqual(['attack', 'spell']);
    expect(await use('alice', 'dance')).toEqual({ ok: false, error: 'Pick one of the reactions offered' });
    expect(await use('alice', 'spell')).toEqual({ ok: true });
    expect(await spell('Test Word')).toEqual({ ok: false, error: 'In place of an opportunity attack a spell needs a casting time of 1 action' });
    const alone = { ok: false, error: 'In place of an opportunity attack a spell targets that creature alone' };
    expect(await spell('Test Bolt', ['knight'])).toEqual(alone);
    expect(await spell('Test Bolt', ['orc', 'knight'])).toEqual(alone);
    expect(await spell('Test Bolt', ['orc'], { area: { shape: 'sphere', anchorX: 75, anchorY: 225, sizeFt: 5 } })).toEqual(alone);
    expect(await spell('Test Bolt')).toMatchObject({ ok: true });
    // Its one cast is made: the next is judged as any cast is.
    expect(await spell('Test Bolt', ['knight'])).toMatchObject({ ok: true });
    expect(economy('pc')).toMatchObject({ reaction: true });
  });

  it('is not on the card without the feature', async () => {
    await opened();
    expect(offersTo('alice')[0]).not.toHaveProperty('options');
    expect(await use('alice')).toEqual({ ok: true });
  });
});

describe('a finesse weapon wielded', () => {
  const parry = (inventory: object[]) => ward([reaction({ on: 'hit', do: 'ac', amount: { proficiency: true }, attack: 'melee', wields: 'finesse' })], { ...plain(), inventory });
  const hit = (weaponAttack = { range: 5 }) => orcAttack('pc', { weapon: { name: 'Longsword' }, weaponAttack }, '1d1+15');

  it('adds the proficiency bonus, 3, to AC 14 against one attack of 16', async () => {
    await setSheet(aliceId, parry([armed('Rapier')]));
    const { eventId } = await hit();
    await until(() => offersTo('alice').length === 1, 'the card');
    expect(await use('alice')).toEqual({ ok: true });
    await settled(eventId!);
    expect(last('gm', eventId!)?.targets[0]).toMatchObject({ outcome: 'miss', ac: 17 });
    expect(await prisma.activeEffect.count({ where: { campaignId } })).toBe(0);
  });

  it('with `onMiss` its use is gone only where the attack misses by it', async () => {
    const used = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: aliceId } })).data as unknown as { featuresAndTraits: Array<{ uses: { used: number } }> }).featuresAndTraits[0].uses.used;
    const howl = ward([reaction({ on: 'hit', do: 'ac', amount: { proficiency: true }, costs: NAME, onMiss: true })], plain(), { entry: { uses: { max: 1, used: 0, recharge: 'long' } } });
    for (const [expression, outcome, spent] of [['1d1+17', 'hit', 0], ['1d1+15', 'miss', 1]] as const) {
      clear();
      fight();
      await setSheet(aliceId, howl);
      const { eventId } = await orcAttack('pc', {}, expression);
      await until(() => offersTo('alice').length === 1, 'the card');
      expect(await use('alice')).toEqual({ ok: true });
      await settled(eventId!);
      expect(last('gm', eventId!)?.targets[0]).toMatchObject({ outcome });
      expect(await used()).toBe(spent);
    }
  });

  it('is asked for: none in hand, or another weapon, offers nothing', async () => {
    for (const inventory of [[], [armed('Rapier', { equipped: false })], [armed('Greatsword')]]) {
      await setSheet(aliceId, parry(inventory));
      await settled((await hit()).eventId!);
    }
    expect(offersTo('gm')).toEqual([]);
  });
});

describe('a melee attack in answer', () => {
  const sentinel = (hook: object = {}) => ward([reaction({ on: 'allyAttacked', do: 'attack', feet: 5, unlessShared: true, ...hook })]);
  // The orc next to Aldra; the dog, its target, 15 feet away.
  const place = (t: Tok) => at('orc', 1, 2)(at('dog', 4, 2)(t));

  it('to an attack on another: the reaction is spent, the attack goes on, the answer is an attack of its own', async () => {
    await setSheet(aliceId, sentinel());
    await setTokens(place);
    const { eventId } = await orcAttack('dog');
    await until(() => offersTo('alice').length === 1, 'the card');
    expect(offersTo('alice')[0]).toMatchObject({ text: 'Orc attacks Mastiff near you.', options: [{ key: 'feature:test ward', name: NAME }] });
    expect(await use('alice')).toEqual({ ok: true });
    await settled(eventId!);
    expect(last('gm', eventId!)?.targets[0]).toMatchObject({ outcome: 'hit' });
    expect(economy('pc')).toMatchObject({ reaction: true });
    expect(await ask('alice', 'combat.request', { kind: 'attack', mapId, actorTokenId: 'pc', targetTokenId: 'orc', roll: { expression: '1d1+29' }, weapon: { name: 'Longsword' }, weaponAttack: { range: 5 } })).toMatchObject({ ok: true });
    clear();
    await settled((await orcAttack('dog')).eventId!);
    expect(offersTo('gm')).toEqual([]);
  });

  it('is not offered against an attacker farther than 5 feet, nor where the creature attacked has the same feature', async () => {
    await setSheet(aliceId, sentinel());
    await setTokens((t) => at('orc', 1, 4)(t));
    await settled((await orcAttack('dog')).eventId!);
    await setTokens((t) => at('orc', 1, 2)(at('bob', 2, 2)(t)));
    await setSheet(bobId, sentinel());
    await settled((await orcAttack('bob')).eventId!);
    expect(offersTo('gm')).toEqual([]);
    await setSheet(bobId, plain());
    await orcAttack('bob');
    await until(() => offersTo('alice').length === 1, 'the card once it lacks it');
  });

  it('stands on one card with disadvantage, and either is taken', async () => {
    await setSheet(aliceId, ward([reaction({ on: 'allyAttacked', do: 'attack', feet: 5 })], guard()));
    const sheet = await prisma.character.findUniqueOrThrow({ where: { id: aliceId } });
    const data = sheet.data as unknown as { featuresAndTraits: object[] };
    await setSheet(aliceId, { ...data, featuresAndTraits: [...data.featuresAndTraits, { name: 'Fighting Style: Protection' }] });
    await setTokens((t) => at('orc', 1, 2)(t));
    const { eventId } = await orcAttack('dog', {}, '1d20+40');
    await until(() => offersTo('alice').length === 1, 'the card');
    expect(offersTo('alice')[0].options?.map((o) => o.key).sort()).toEqual(['feature:protection', 'feature:test ward']);
    expect(await use('alice', 'feature:protection')).toEqual({ ok: true });
    await settled(eventId!);
    expect(last('gm', eventId!)?.roll?.mode).toBe('disadvantage');
  });

  it('to a spell cast within 5 feet, which goes on; not farther, not without the feature', async () => {
    const mageSlayer = ward([reaction({ on: 'castSpell', do: 'attack', feet: 5 })]);
    await setSheet(aliceId, mageSlayer);
    await setTokens(place);
    const { eventId } = await fireball();
    await until(() => offersTo('alice').length === 1, 'the card');
    expect(offersTo('alice')[0].text).toBe('Orc casts a spell.');
    expect(await use('alice')).toEqual({ ok: true });
    await settled(eventId!);
    expect(last('gm', eventId!)).not.toHaveProperty('reactions');
    expect(await dogHp()).toBe(172);
    clear();
    fight();
    await setTokens((t) => at('orc', 1, 4)(t));
    await settled((await fireball()).eventId!);
    await setSheet(aliceId, plain());
    await setTokens(place);
    await settled((await fireball()).eventId!);
    expect(offersTo('gm')).toEqual([]);
  });
});

describe('Retaliation (Path of the Berserker, SRD 5.1)', () => {
  const berserker = () => ({ ...plain(), featuresAndTraits: [{ name: 'Retaliation', description: '' }] });
  const swing = { kind: 'attack', actorTokenId: 'pc', targetTokenId: 'orc', roll: { expression: '1d1+29' }, weapon: { name: 'Longsword' }, weaponAttack: { range: 5 } };

  it('answers damage from a creature within 5 feet with a melee attack, for the reaction', async () => {
    await automation({ effects: 'auto', reactions: 'auto', attackDamage: 'auto' });
    await setSheet(aliceId, berserker());
    await setTokens(at('orc', 1, 2));
    const { eventId } = await orcAttack('pc');
    await until(() => offersTo('alice').length === 1, 'the card');
    // The hit stands already: the card waits for nothing.
    expect(last('gm', eventId!)).toMatchObject({ stage: 'applied' });
    expect(offersTo('alice')[0]).toMatchObject({ text: 'Orc damages you.', options: [{ key: 'feature:retaliation', name: 'Retaliation' }] });
    expect(offersTo('bob')).toEqual([]);
    expect(await use('alice')).toEqual({ ok: true });
    expect(economy('pc')).toMatchObject({ reaction: true, action: false });
    // Answered once: the same card again is over.
    expect(await use('alice')).toMatchObject({ ok: false });
    expect(await ask('alice', 'combat.request', { mapId, ...swing })).toMatchObject({ ok: true });
    clear();
    await orcAttack('pc');
    await quiet();
    expect(offersTo('gm')).toEqual([]);
  });

  it('is not offered for a miss, a creature farther than 5 feet, or without the feature', async () => {
    await automation({ effects: 'auto', reactions: 'auto', attackDamage: 'auto' });
    await setSheet(aliceId, berserker());
    await setTokens(at('orc', 1, 2));
    await orcAttack('pc', {}, '1d1');
    await setTokens(at('orc', 1, 4));
    await orcAttack('pc');
    await setTokens(at('orc', 1, 2));
    await setSheet(aliceId, plain());
    await orcAttack('pc');
    await quiet();
    expect(offersTo('gm')).toEqual([]);
  });
});

describe('no damage on a Dexterity save that halves', () => {
  const shielded = (equipped = true) => ward([reaction({ on: 'saved', do: 'evade', shield: true })], { ...plain(), inventory: [armed('Shield', { equipped, armor: { kind: 'shield', base: 2 } })] });
  const blast = async (outcome: 'success' | 'fail', ability = 'dex') => {
    const { eventId } = await fireball({ targetTokenIds: ['pc'], dc: outcome === 'success' ? 1 : 40, ability });
    await until(() => heard.gm.some(([e]) => e === 'combat.save.prompt'), 'the prompt');
    expect(await ask('alice', 'combat.save', { eventId, tokenId: 'pc', choice: 'roll' })).toEqual({ ok: true });
    return eventId!;
  };

  it('is taken with the reaction: 28 fire damage, half of it 14, becomes 0', async () => {
    await setSheet(aliceId, shielded());
    const eventId = await blast('success');
    await until(() => offersTo('alice').length === 1, 'the card');
    expect(offersTo('alice')[0]).toMatchObject({ text: "You made the save against Orc's Fireball: half the damage.", triggerTokenId: 'orc' });
    expect(offersTo('gm')[0].text).toBe("Aldra made the save against Orc's Fireball: half the damage.");
    // The others read no more than that the event is not over.
    expect(last('bob', eventId)?.stage).toBe('rolled');
    expect(await hpOf(aliceId)).toBe(300);
    expect(await use('alice')).toEqual({ ok: true });
    await settled(eventId);
    expect(last('gm', eventId)?.targets[0]).toMatchObject({ outcome: 'success', damage: { amount: 0 }, reactions: [{ name: NAME, damage: 'none' }] });
    expect(await hpOf(aliceId)).toBe(300);
    expect(economy('pc')).toMatchObject({ reaction: true });
  });

  it('is left at half where it is skipped, and spends nothing', async () => {
    await setSheet(aliceId, shielded());
    const eventId = await blast('success');
    await until(() => offersTo('alice').length === 1, 'the card');
    expect(await use('alice', undefined, 'skip')).toEqual({ ok: true });
    await settled(eventId);
    expect(await hpOf(aliceId)).toBe(286);
    expect(economy('pc')?.reaction ?? false).toBe(false);
  });

  it('is not offered on a failed save, another ability\'s, without the shield or the feature, or where the DM resolves at once', async () => {
    const nobody = async (sheet: object, outcome: 'success' | 'fail', ability?: string) => {
      clear();
      await setSheet(aliceId, sheet);
      await settled(await blast(outcome, ability));
      expect(offersTo('gm')).toEqual([]);
    };
    await nobody(shielded(), 'fail');
    await nobody(shielded(), 'success', 'con');
    await nobody(shielded(false), 'success');
    await nobody(plain(), 'success');
    clear();
    await setSheet(aliceId, shielded());
    const { eventId } = await fireball({ targetTokenIds: ['pc'], dc: 1 });
    await until(() => heard.gm.some(([e]) => e === 'combat.save.prompt'), 'the prompt');
    expect(await ask('gm', 'combat.resolve', { eventId })).toEqual({ ok: true });
    await settled(eventId!);
    expect(offersTo('gm')).toEqual([]);
  });
});

describe('one more d20 against an attack', () => {
  const lucky = (used = 0) => ward([reaction({ on: 'attacked', do: 'd20' })], plain(), { entry: { uses: { max: 3, used, recharge: 'long' } } });
  const usedNow = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: aliceId } })).data as unknown as { featuresAndTraits: Array<{ uses: { used: number } }> }).featuresAndTraits[0].uses.used;
  // The orc's 1d20+5 against AC 14.
  it.each(['lower', 'higher'] as const)('chosen before the roll: the %s of the two dice counts, with the attack\'s own bonus', async (pick) => {
    await setSheet(aliceId, lucky());
    const { eventId } = await orcAttack('pc', {}, '1d20+5');
    await until(() => offersTo('alice').length === 1, 'the card');
    const card = offersTo('alice')[0];
    expect(card).toMatchObject({ text: 'Orc attacks you.', options: [{ key: 'feature:test ward:higher', name: `${NAME}: the higher d20` }, { key: 'feature:test ward:lower', name: `${NAME}: the lower d20` }] });
    // Nothing is rolled yet, so there is no number to tell.
    expect(await prisma.diceRoll.count({ where: { combatEventId: eventId } })).toBe(0);
    expect(copies('alice')).toEqual([]);
    expect(await use('alice')).toEqual({ ok: false, error: 'Pick one of the reactions offered' });
    expect(await use('alice', `feature:test ward:${pick}`)).toEqual({ ok: true });
    await until(() => last('gm', eventId!)?.stage === 'applied', 'the attack');
    const event = last('gm', eventId!)!;
    const rolled = async (id: string | null | undefined) => (await prisma.diceRoll.findUniqueOrThrow({ where: { id: id! } })).result;
    const [own, extra] = [await rolled(event.roll!.rollId) - 5, await rolled(event.targets[0].reactions![0].rollId)];
    const face = pick === 'higher' ? Math.max(own, extra) : Math.min(own, extra);
    expect(event).toMatchObject({ roll: { face, total: face + 5 }, targets: [{ outcome: face !== 1 && (face === 20 || face + 5 >= 14) ? 'hit' : 'miss', reactions: [{ name: NAME, d20: pick }] }] });
    expect(await usedNow()).toBe(1);
    expect(economy('pc')).toMatchObject({ reaction: true });
  });

  it('costs nothing where it is skipped, and is not offered with no use left, without the feature, or of an attacker not seen', async () => {
    await setSheet(aliceId, lucky());
    const { eventId } = await orcAttack('pc');
    await until(() => offersTo('alice').length === 1, 'the card');
    expect(await use('alice', undefined, 'skip')).toEqual({ ok: true });
    await settled(eventId!);
    expect(await usedNow()).toBe(0);
    clear();
    await setTokens(at('orc', 5, 1, { conditions: ['invisible'] }));
    await settled((await orcAttack('pc')).eventId!);
    await setTokens((t) => t);
    await settled((await orcAttack('pc', { secret: true })).eventId!);
    await setSheet(aliceId, lucky(3));
    await settled((await orcAttack('pc')).eventId!);
    await setSheet(aliceId, plain());
    await settled((await orcAttack('pc')).eventId!);
    expect(offersTo('gm')).toEqual([]);
  });
});

it('one more d20 that is no reaction costs its use alone, and is offered with the reaction used', async () => {
  const free = ward([reaction({ on: 'attacked', do: 'd20', free: true })], plain(), { entry: { uses: { max: 3, used: 0, recharge: 'long' } } });
  await setSheet(aliceId, free);
  for (const reaction of [false, true]) {
    changeEconomy(campaignId, 'pc', (e) => ({ ...e, reaction }));
    clear();
    const { eventId } = await orcAttack('pc', {}, '1d20+5');
    await until(() => offersTo('alice').length === 1, 'the card');
    expect(await use('alice', 'feature:test ward:lower')).toEqual({ ok: true });
    await until(() => last('gm', eventId!)?.stage === 'applied', 'the attack');
    expect(economy('pc')?.reaction ?? false).toBe(reaction);
  }
  const sheet = (await prisma.character.findUniqueOrThrow({ where: { id: aliceId } })).data as unknown as { featuresAndTraits: Array<{ uses: { used: number } }> };
  expect(sheet.featuresAndTraits[0].uses.used).toBe(2);
});

it('one more d20 that is no reaction leaves the reaction for the hit, and for its damage', async () => {
  for (const [on, how] of [['hit', { do: 'halve' }], ['damaged', { do: 'attack' }]] as const) {
    await setSheet(aliceId, ward([reaction({ on: 'attacked', do: 'd20', free: true }), reaction({ on, ...how })], { ...plain(), inventory: [armed('Shortsword')] }, { entry: { uses: { max: 3, used: 0, recharge: 'long' } } }));
    fight();
    await setTokens(at('orc', 2, 2));
    clear();
    await orcAttack('pc', {}, '1d20+40');
    await until(() => offersTo('alice').length === 1, 'the d20');
    expect(await use('alice', 'feature:test ward:higher')).toEqual({ ok: true });
    await until(() => offersTo('alice').length === 2, `the reaction on ${on}`);
    expect(economy('pc')?.reaction ?? false).toBe(false);
    expect(await use('alice')).toMatchObject({ ok: true });
  }
});

describe('a hit whose d20 is rolled again', () => {
  const again = () => ward([reaction({ on: 'hit', do: 'reroll', costs: NAME })], plain(), { entry: { uses: { max: 1, used: 0, recharge: 'short' } } });
  /** An orc's attack that hit: a natural 1 is made anew. */
  const hit = async (expression: string, extra: object = {}) => {
    for (;;) {
      const { eventId } = await orcAttack('pc', { ...extra }, expression);
      await until(() => offersTo('alice').length === 1 || last('gm', eventId!)?.targets[0].outcome === 'miss', 'the card or a miss');
      if (offersTo('alice').length === 1) return eventId!;
    }
  };

  it.each(['1d20+13', '2d20kh1+13', '2d20kl1+13'])('of %s: asked before the damage, and the new die decides', async (expression) => {
    await setSheet(aliceId, again());
    const id = await hit(expression);
    expect(await prisma.diceRoll.count({ where: { combatEventId: id } })).toBe(1);
    const before = last('gm', id)!.roll!;
    const dice = ((await prisma.diceRoll.findUniqueOrThrow({ where: { id: before.rollId! } })).breakdown as unknown as { rolls: Array<{ results: number[] }> }).rolls[0].results;
    expect(await use('alice')).toEqual({ ok: true });
    await settled(id);
    const event = last('gm', id)!;
    const extra = (await prisma.diceRoll.findUniqueOrThrow({ where: { id: event.targets[0].reactions![0].rollId! } })).result;
    const kept = [...dice.filter((_, i) => i !== dice.indexOf(before.face!)), extra];
    const face = expression.includes('kl') ? Math.min(...kept) : Math.max(...kept);
    expect(event.roll).toMatchObject({ face, total: face + 13 });
    expect(event.targets[0]).toMatchObject({ outcome: face === 1 ? 'miss' : 'hit', reactions: [{ name: NAME }] });
    expect(event.targets[0].critical === true).toBe(face === 20);
    // A hit goes on to its damage, by the die that stands.
    expect(event.awaitsDamage).toBeUndefined();
    expect(event.damage !== undefined).toBe(face !== 1);
    expect(economy('pc')).toMatchObject({ reaction: true });
    clear();
    changeEconomy(campaignId, 'pc', (e) => ({ ...e, reaction: false }));
    // Its one use is gone: the next hit rolls its damage at once.
    const next = await orcAttack('pc', {}, '1d1+29');
    await settled(next.eventId!);
    expect(offersTo('alice')).toEqual([]);
  });

  it('is critical by the new die alone: the attacker\'s extra die for a critical hit is rolled with it', async () => {
    const pierce = { kind: 'critDice', count: 1, on: 'any', damageType: 'piercing' };
    // A first die that crits by itself, or a new one that is a 1, is made anew.
    for (;;) {
      clear();
      changeEconomy(campaignId, 'bob', (e) => ({ ...e, reaction: false }));
      await setSheet(bobId, again());
      await setSheet(aliceId, ward([pierce]));
      const id = (await ask('gm', 'combat.request', { kind: 'attack', mapId, actorTokenId: 'pc', targetTokenId: 'bob', roll: { expression: '1d20+13' }, damage: { expression: '1d6', parts: [{ expression: '1d6', type: 'piercing' }] }, weapon: { name: 'Shortbow' }, weaponAttack: { range: 80 } })).eventId!;
      await until(() => offersTo('bob').length === 1 || last('gm', id)?.targets[0].outcome === 'miss', 'the card or a miss');
      if (offersTo('bob').length === 0 || last('gm', id)!.targets[0].critical) continue;
      // From here every die but a 1 is a critical hit.
      await setSheet(aliceId, ward([pierce, { kind: 'critRange', min: 2 }]));
      expect(await use('bob')).toEqual({ ok: true });
      await settled(id);
      if (last('gm', id)!.roll!.face === 1) continue;
      expect(last('gm', id)!.targets[0].critical).toBe(true);
      const { breakdown } = await prisma.diceRoll.findFirstOrThrow({ where: { combatEventId: id, kind: 'damage' } });
      expect((breakdown as unknown as { rolls: Array<{ results?: number[] }> }).rolls.flatMap((t) => t.results ?? [])).toHaveLength(3);
      return;
    }
  });

  it('is left as it is on a no: the damage follows, unless the attacker stops after the hit', async () => {
    for (const stopAfterHit of [undefined, true] as const) {
      await setSheet(aliceId, again());
      const id = await hit('1d20+13', { stopAfterHit });
      expect(await use('alice', undefined, 'skip')).toEqual({ ok: true });
      await until(() => !!last('gm', id)!.damage || !!last('gm', id)!.awaitsDamage, 'the damage or its wait');
      expect(last('gm', id)!.awaitsDamage).toBe(stopAfterHit);
      expect(last('gm', id)!.damage !== undefined).toBe(!stopAfterHit);
      clear();
      fight();
    }
  });

  it('is not offered of an attack whose die is not known', async () => {
    await setSheet(aliceId, again());
    await settled((await orcAttack('pc')).eventId!);
    expect(offersTo('gm')).toEqual([]);
  });
});

it('an attack with advantage rolls a third d20 for the feature that says so, but not with Strength', async () => {
  await setSheet(aliceId, ward([{ kind: 'knack', does: 'bestOfThree' }]));
  await automation({ effects: 'auto', conditionsOnRolls: 'auto' });
  const strike = async (ability: string, expression: string) => {
    const { eventId } = await ask('alice', 'combat.request', { kind: 'attack', mapId, actorTokenId: 'pc', targetTokenId: 'orc', roll: { expression }, weapon: { name: 'Shortsword' }, weaponAttack: { range: 5, properties: [], ability } });
    await until(() => !!last('gm', eventId!)?.roll, 'the roll');
    const { roll } = last('gm', eventId!)!;
    return [((await prisma.diceRoll.findUniqueOrThrow({ where: { id: roll!.rollId! } })).breakdown as unknown as { rolls: Array<{ count: number }> }).rolls[0].count, roll!.mode];
  };
  expect(await strike('dex', '2d20kh1+5')).toEqual([3, 'advantage']);
  expect(await strike('str', '2d20kh1+5')).toEqual([2, 'advantage']);
  expect(await strike('dex', '1d20+5')).toEqual([1, undefined]);
});

describe('several cards at once', () => {
  const answers = (on: string) => ward([reaction({ on, do: 'attack' })]);
  const cardOf = (who: Who) => offersTo(who).at(-1)!.id;
  const both = () => until(() => offersTo('alice').length === 1 && offersTo('bob').length === 1 && offersTo('gm').length === 2, 'both cards');

  it('a disadvantage taken first leaves the other\'s attack in answer open, and the attack waits for it', async () => {
    await setSheet(aliceId, guard());
    await setSheet(bobId, answers('allyAttacked'));
    const { eventId } = await orcAttack('dog', {}, '1d20+40');
    await both();
    expect(await ask('alice', 'reaction.resolve', { id: cardOf('alice'), choice: 'use' })).toEqual({ ok: true });
    await quiet();
    expect(heard.bob.filter(([e]) => e === 'reaction.resolved')).toEqual([]);
    expect(last('gm', eventId!)?.roll).toBeUndefined();
    expect(await ask('bob', 'reaction.resolve', { id: cardOf('bob'), choice: 'use' })).toEqual({ ok: true });
    await settled(eventId!);
    expect(last('gm', eventId!)?.roll?.mode).toBe('disadvantage');
    expect([economy('pc')?.reaction, economy('bob')?.reaction]).toEqual([true, true]);
  });

  it('of a card with both, only the attack is left then', async () => {
    await setSheet(aliceId, guard());
    await setSheet(bobId, { ...guard(), featuresAndTraits: [...guard().featuresAndTraits, ...answers('allyAttacked').featuresAndTraits] });
    const { eventId } = await orcAttack('dog');
    await both();
    expect(await ask('alice', 'reaction.resolve', { id: cardOf('alice'), choice: 'use' })).toEqual({ ok: true });
    expect(await ask('bob', 'reaction.resolve', { id: cardOf('bob'), choice: 'use', option: 'feature:protection' })).toEqual({ ok: false, error: 'That is settled already: only the attack is left' });
    expect(economy('bob')?.reaction ?? false).toBe(false);
    expect(await ask('bob', 'reaction.resolve', { id: cardOf('bob'), choice: 'skip' })).toEqual({ ok: true });
    await settled(eventId!);
  });

  it('a spell countered leaves the other\'s attack in answer open; the spell has failed all the same', async () => {
    await setSheet(aliceId, ward([reaction({ on: 'castSpell', do: 'counter', level: 9 })], { ...plain(), classes: [{ name: 'Wizard', level: 5 }], spellcasting: { ability: 'intelligence' } }));
    await setSheet(bobId, answers('castSpell'));
    const { eventId } = await fireball();
    await both();
    expect(await ask('alice', 'reaction.resolve', { id: cardOf('alice'), choice: 'use' })).toEqual({ ok: true });
    await quiet();
    expect(heard.bob.filter(([e]) => e === 'reaction.resolved')).toEqual([]);
    expect(copies('bob')).toEqual([]);
    expect(await ask('bob', 'reaction.resolve', { id: cardOf('bob'), choice: 'use' })).toEqual({ ok: true });
    await settled(eventId!);
    expect(last('gm', eventId!)?.reactions).toEqual([expect.objectContaining({ cancels: true })]);
    expect(await dogHp()).toBe(200);
  });

  it('two creatures a foe comes near to, and two that made one save, answer each for itself', async () => {
    const guardian = ward([opportunity({ do: 'onEnter', wields: 'reach' })], { ...plain(), inventory: [armed('Glaive')] });
    await setSheet(aliceId, guardian);
    await setSheet(bobId, guardian);
    await setTokens((t) => at('orc', 2, 6)(at('dog', 9, 9)(t)));
    move('orc', 2, 3);
    await both();
    expect(await ask('alice', 'reaction.resolve', { id: cardOf('alice'), choice: 'use' })).toEqual({ ok: true });
    await quiet();
    expect(heard.bob.filter(([e]) => e === 'reaction.resolved')).toEqual([]);

    clear();
    fight();
    const evader = ward([reaction({ on: 'saved', do: 'evade' })]);
    await setSheet(aliceId, evader);
    await setSheet(bobId, evader);
    const { eventId } = await fireball({ targetTokenIds: ['pc', 'bob'], dc: 1 });
    await until(() => heard.gm.filter(([e]) => e === 'combat.save.prompt').length === 2, 'the prompts');
    for (const [who, tokenId] of [['alice', 'pc'], ['bob', 'bob']] as const) expect(await ask(who, 'combat.save', { eventId, tokenId, choice: 'roll' })).toEqual({ ok: true });
    await both();
    expect(await ask('alice', 'reaction.resolve', { id: cardOf('alice'), choice: 'use' })).toEqual({ ok: true });
    expect(await ask('bob', 'reaction.resolve', { id: cardOf('bob'), choice: 'skip' })).toEqual({ ok: true });
    await settled(eventId!);
    expect([await hpOf(aliceId), await hpOf(bobId)]).toEqual([300, 286]);
  });
});

describe('the time over, a restart, and by hand', () => {
  const all = () => ward([
    reaction({ on: 'castSpell', do: 'counter', level: 9 }), reaction({ on: 'attacked', do: 'd20' }), reaction({ on: 'hit', do: 'halve' }),
    reaction({ on: 'damaged', do: 'save', ability: 'dex', dice: { count: 1, sides: 6 }, type: 'fire' }),
  ], { ...plain(), classes: [{ name: 'Wizard', level: 5 }], spellcasting: { ability: 'intelligence' } }, { entry: { uses: { max: 3, used: 0, recharge: 'long' } } });
  const usesSpent = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: aliceId } })).data as unknown as { featuresAndTraits: Array<{ uses: { used: number } }> }).featuresAndTraits[0].uses.used;

  it('a card whose time is over spends neither the use nor the reaction, and the attack goes on', async () => {
    await setSheet(aliceId, ward([reaction({ on: 'attacked', do: 'd20' })], plain(), { entry: { uses: { max: 3, used: 0, recharge: 'long' } } }));
    await automation({ effects: 'auto', reactionTimeout: '30s' });
    const timers = jest.spyOn(global, 'setTimeout');
    try {
      const { eventId } = await orcAttack('pc');
      await until(() => offersTo('alice').length === 1, 'the card');
      (timers.mock.calls.find(([, ms]) => ms === 30_000)?.[0] as () => void)();
      await settled(eventId!);
      expect(last('gm', eventId!)?.targets[0]).toMatchObject({ outcome: 'hit' });
    } finally {
      timers.mockRestore();
    }
    expect(await usesSpent()).toBe(0);
    expect(economy('pc')?.reaction ?? false).toBe(false);
  });

  it('after a restart an attack that waited goes on without the d20, and spends nothing', async () => {
    await setSheet(aliceId, ward([reaction({ on: 'attacked', do: 'd20' })], plain(), { entry: { uses: { max: 3, used: 0, recharge: 'long' } } }));
    const { eventId } = await orcAttack('pc');
    await until(() => offersTo('alice').length === 1, 'the card');
    clearOffers();
    sockets.alice.emit('reactions.request_state');
    await settled(eventId!);
    expect(last('gm', eventId!)?.targets[0]).not.toHaveProperty('reactions');
    expect(await usesSpent()).toBe(0);
  });

  it('opens none of them where reactions are by hand, and no card on entering where opportunity attacks are', async () => {
    await automation({ effects: 'auto', reactions: 'manual', opportunityAttacks: 'manual' });
    await setSheet(aliceId, all());
    await settled((await orcAttack('pc', { spell: { name: 'Fire Bolt' } })).eventId!);
    await setSheet(aliceId, ward([opportunity({ do: 'onEnter', wields: 'reach' })], { ...plain(), inventory: [armed('Glaive')] }));
    await setTokens((t) => at('orc', 1, 5)(at('dog', 9, 9)(t)));
    move('orc', 1, 3);
    await quiet();
    expect(offersTo('gm')).toEqual([]);
  });

  it('skips five windows of one attack for the DM who passes the turn', async () => {
    await setSheet(aliceId, all());
    await setSheet(bobId, guard());
    // Aldra is the one attacked, Brannoc beside her.
    await setTokens((t) => at('bob', 1, 2)(t));
    const { eventId } = await orcAttack('pc', { spell: { name: 'Fire Bolt' } });
    await until(() => offersTo('gm').length === 1, 'the first card');
    sockets.gm.emit('initiative.next', { skipCards: true });
    await until(() => getState(campaignId).currentTokenId !== 'orc', 'the turn passed');
    await until(() => offersTo('gm').length === 5, 'five cards');
    expect(offersTo('gm').map((o) => o.reactorTokenId)).toEqual(['pc', 'bob', 'pc', 'pc', 'pc']);
    // The last card, of an attack that is over, comes once the event is applied; its answer is told after it.
    const answers = () => heard.gm.filter(([e]) => e === 'reaction.resolved');
    await until(() => answers().length === 5, 'five answers');
    expect(answers()).toHaveLength(5);
    expect(last('gm', eventId!)?.stage).toBe('applied');
    expect(await hpOf(aliceId)).toBe(280);
  });
});

describe('the mark of an opportunity attack', () => {
  const stops = { trigger: { on: 'hit', opportunity: true, action: { modifiers: [{ kind: 'speedScale', factor: 0 }] }, duration: { rounds: 1 } } };
  const strike = (extra: object = {}) => ask('gm', 'combat.request', { kind: 'attack', mapId, actorTokenId: 'pc', targetTokenId: 'orc', roll: { expression: '1d1+29' }, damage: { expression: '1d1' }, weapon: { name: 'Longsword' }, weaponAttack: { range: 5 }, ...extra });
  const stopped = () => prisma.activeEffect.count({ where: { campaignId, targetTokenId: 'orc' } });
  const opened = async () => {
    await setSheet(aliceId, ward([], plain(), { effect: stops }));
    await setTokens((t) => at('orc', 1, 2)(at('dog', 9, 9)(t)));
    move('orc', 1, 4);
    await until(() => offersTo('alice').length === 1, 'the card');
    expect(await use('alice')).toEqual({ ok: true });
  };

  it('is rolled with disadvantage against a creature whose feature says so, and says why to the GM alone', async () => {
    await automation({ effects: 'auto', opportunityAttacks: 'manual' });
    await setTokens((t) => at('orc', 1, 2)(at('dog', 9, 9)(t)));
    const strikeAlice = (extra: object = {}) => ask('gm', 'combat.request', { kind: 'attack', mapId, actorTokenId: 'orc', targetTokenId: 'pc', roll: { expression: '1d20+29' }, damage: { expression: '1d1' }, weapon: { name: 'Greataxe' }, weaponAttack: { range: 5 }, ...extra });
    const rolled = async (extra: object = {}) => { const { eventId } = await strikeAlice(extra); await until(() => !!last('gm', eventId!)?.roll, 'the roll'); return last('gm', eventId!)!; };
    await setSheet(aliceId, ward([opportunity({ do: 'hindered' })]));
    expect((await rolled({ reaction: true })).roll).toMatchObject({ mode: 'disadvantage' });
    for (const who of ['alice', 'bob'] as const) expect(JSON.stringify(heard[who])).not.toContain("disadvantage on opportunity attacks");
    // The attack of its own turn is not hindered.
    expect((await rolled()).roll?.mode).toBeUndefined();
    await setSheet(aliceId, plain());
    expect((await rolled({ reaction: true })).roll?.mode).toBeUndefined();
  });

  it('is kept where the attack could not be rolled', async () => {
    await opened();
    const roll = jest.spyOn(dice, 'rollForMember').mockResolvedValueOnce({ ok: false, status: 400, error: 'No dice' });
    try { expect(await strike()).toEqual({ ok: false, error: 'The attack could not be rolled' }); } finally { roll.mockRestore(); }
    await settled((await strike()).eventId!);
    expect(await stopped()).toBe(1);
  });

  it('is not taken by a legendary action on the same creature', async () => {
    await opened();
    await setTokens((t) => at('orc', 1, 4)(t.id === 'pc' ? { ...t, characterId: null, statBlock: { legendaryActions: [{ name: 'Tail Attack', description: 'It makes a tail attack.' }] } } : t));
    await settled((await strike({ weapon: { name: 'Tail Attack' } })).eventId!);
    await setTokens((t) => at('orc', 1, 4)(t));
    await settled((await strike()).eventId!);
    expect(await stopped()).toBe(1);
  });

  it('follows an attack asked for as a reaction by hand, and stands in no player\'s copy', async () => {
    await automation({ effects: 'auto', opportunityAttacks: 'manual' });
    await setSheet(aliceId, ward([], plain(), { effect: stops }));
    const { eventId } = await strike({ reaction: true });
    await settled(eventId!);
    expect(await stopped()).toBe(1);
    expect(last('gm', eventId!)).toMatchObject({ opportunity: true });
    for (const who of ['alice', 'bob'] as const) {
      expect(last(who, eventId!)).toBeDefined();
      expect(JSON.stringify(copies(who))).not.toContain('"opportunity"');
    }
  });
});

describe('disadvantage on an attack, for a use of the feature', () => {
  const glare = (used = 0, more: object[] = []) => ward([reaction({ on: 'attacked', do: 'disadvantage', feet: 30, sees: true, costs: NAME }), ...more], plain(), { entry: { uses: { max: 2, used, recharge: 'long' } } });
  const forOthers = reaction({ on: 'allyAttacked', do: 'disadvantage', feet: 30, sees: true, toAttacker: true, costs: NAME });
  const usedNow = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: aliceId } })).data as unknown as { featuresAndTraits: Array<{ uses: { used: number } }> }).featuresAndTraits[0].uses.used;

  it('on oneself: asked before anything is rolled, then the lower of two d20', async () => {
    await setSheet(aliceId, glare());
    const { eventId } = await orcAttack('pc', {}, '1d20+5');
    await until(() => offersTo('alice').length === 1, 'the card');
    expect(await prisma.diceRoll.count({ where: { combatEventId: eventId } })).toBe(0);
    expect(await use('alice')).toEqual({ ok: true });
    await settled(eventId!);
    expect(last('gm', eventId!)).toMatchObject({ roll: { mode: 'disadvantage' }, targets: [{ reactions: [{ name: NAME, disadvantage: true }] }] });
    expect(await usedNow()).toBe(1);
    expect(economy('pc')).toMatchObject({ reaction: true });
  });

  it('spends another feature\'s use, and the log names this one', async () => {
    const other = (hook: object) => { const s = ward([reaction({ on: 'attacked', ...hook, costs: 'Test Pool' })]); return { ...s, featuresAndTraits: [{ name: 'Test Pool', uses: { max: 3, used: 0, recharge: 'long' } }, ...s.featuresAndTraits] }; };
    for (const [hook, option] of [[{ do: 'disadvantage', feet: 30, sees: true }, undefined], [{ do: 'd20' }, 'feature:test ward:lower']] as const) {
      clear();
      mark('pc', { reaction: false });
      await setSheet(aliceId, other(hook));
      const { eventId } = await orcAttack('pc', {}, '1d20+5');
      await until(() => offersTo('alice').length === 1, 'the card');
      expect(await use('alice', option)).toEqual({ ok: true });
      await settled(eventId!);
      expect(last('gm', eventId!)?.targets[0].reactions).toEqual([expect.objectContaining({ name: NAME })]);
      expect(await usedNow()).toBe(1);
    }
  });

  it('is not offered with none left, nor against an attacker too far or not seen', async () => {
    const nobody = async (sheet: object, change: (t: Tok) => Tok = (t) => t) => {
      clear();
      await setSheet(aliceId, sheet);
      await setTokens(change);
      await settled((await orcAttack('pc')).eventId!);
      expect(offersTo('gm')).toEqual([]);
    };
    await nobody(glare(2));
    await nobody(glare(), at('orc', 9, 1));
    await nobody(glare(), at('orc', 2, 1, { conditions: ['invisible'] }));
  });

  it('for another creature it counts the feet to the attacker, and spends the same uses', async () => {
    await setSheet(aliceId, glare(0, [forOthers]));
    // The dog is 40 feet away from her, the orc 30.
    await setTokens((t) => at('orc', 7, 1)(at('dog', 9, 1)(t)));
    const { eventId } = await orcAttack('dog', {}, '1d20+5');
    await until(() => offersTo('alice').length === 1, 'the card');
    expect(await use('alice')).toEqual({ ok: true });
    await settled(eventId!);
    expect(last('gm', eventId!)).toMatchObject({ roll: { mode: 'disadvantage' } });
    expect(await usedNow()).toBe(1);
  });
});

const tokenHp = async (id: string) => ((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens as unknown as Array<{ id: string; hp: { current: number } | null }>).find((t) => t.id === id)!.hp!.current;
/** `who`'s one card, answered yes, and the event over. */
async function react(who: Who, eventId: string, option?: string): Promise<ReactionOffer> {
  await until(() => offersTo(who).length === 1, `the card of ${who}`);
  expect(await use(who, option)).toEqual({ ok: true });
  await settled(eventId);
  return offersTo(who)[0];
}
async function save(eventId: string): Promise<void> {
  await until(() => heard.gm.some(([e]) => e === 'combat.save.prompt'), 'the prompt');
  expect(await ask('alice', 'combat.save', { eventId, tokenId: 'pc', choice: 'roll' })).toEqual({ ok: true });
}
const noCard = async (eventId: string) => { await settled(eventId); expect(offersTo('gm')).toEqual([]); };
const twoTypes = { damage: { expression: '1d1+9+1d1+9', parts: [{ expression: '1d1+9', type: 'slashing' }, { expression: '1d1+9', type: 'fire' }] } };

describe('damage of a type cut by a reaction', () => {
  it('halves what the hit deals of it alone, and is not offered without any', async () => {
    await setSheet(aliceId, ward([reaction({ on: 'hit', do: 'halve', types: ['fire', 'cold'] })]));
    await react('alice', (await orcAttack('pc', twoTypes)).eventId!);
    expect(await hpOf(aliceId)).toBe(300 - 15);
    clear();
    mark('pc', { reaction: false });
    await noCard((await orcAttack('pc')).eventId!);
  });

  it('takes a number of points off it, never off the rest', async () => {
    await setSheet(aliceId, ward([reaction({ on: 'hit', do: 'reduce', amount: 30, types: ['fire'] })]));
    const { eventId } = await orcAttack('pc', twoTypes);
    await react('alice', eventId!);
    expect(await hpOf(aliceId)).toBe(300 - 10);
    // How many is the DM's alone.
    expect(last('gm', eventId!)!.targets[0].reactions![0]).toMatchObject({ reduced: 30 });
    expect(last('alice', eventId!)!.targets[0].reactions![0]).not.toHaveProperty('reduced');
  });

  it('with `saves`, counts a save as well: after the half of a success, once', async () => {
    const cut = (more: object) => ward([reaction({ on: 'hit', do: 'reduce', amount: 4, types: ['fire'], ...more })]);
    await setSheet(aliceId, cut({ saves: true }));
    const { eventId } = await fireball({ targetTokenIds: ['pc'], dc: 1 });
    await save(eventId!);
    expect((await react('alice', eventId!)).text).toBe("Orc's Fireball damages you.");
    expect(await hpOf(aliceId)).toBe(300 - (14 - 4));
    clear();
    mark('pc', { reaction: false });
    await setSheet(aliceId, cut({}));
    const other = (await fireball({ targetTokenIds: ['pc'] })).eventId!;
    await save(other);
    await noCard(other);
  });
});

describe('a reduction for a spell slot', () => {
  const caster = () => ward([reaction({ on: 'hit', do: 'reduce', perSlotLevel: 5 })], { ...plain(), spellcasting: { slots: { 1: { total: 4, expended: 0 }, 3: { total: 2, expended: 0 } }, spells: [] } });
  it('takes the slot picked and five points a level', async () => {
    await setSheet(aliceId, caster());
    const { eventId } = await orcAttack('pc');
    await until(() => offersTo('alice').length === 1, 'the card');
    expect(offersTo('alice')[0].options).toEqual([{ key: 'feature:test ward', name: NAME, slotLevels: [1, 3] }]);
    expect(await ask('alice', 'reaction.resolve', { id: offersTo('alice')[0].id, choice: 'use', slotLevel: 2 })).toMatchObject({ ok: false });
    expect(await ask('alice', 'reaction.resolve', { id: offersTo('alice')[0].id, choice: 'use', slotLevel: 3 })).toEqual({ ok: true });
    await settled(eventId!);
    expect(await hpOf(aliceId)).toBe(300 - 5);
  });
});

describe('an attack a reaction makes miss', () => {
  it('misses, a critical hit too, and nothing of it lands', async () => {
    await setSheet(aliceId, ward([reaction({ on: 'hit', do: 'miss' })]));
    const { eventId } = await orcAttack('pc', { autoCrit: true });
    await react('alice', eventId!);
    expect(last('alice', eventId!)!.targets[0]).toMatchObject({ outcome: 'miss', reactions: [{ name: NAME }] });
    expect(await hpOf(aliceId)).toBe(300);
  });

  it('stays a miss with a number added to it later, whatever its total, and the attacker is not told why', async () => {
    await setSheet(aliceId, ward([reaction({ on: 'hit', do: 'miss' })]));
    await setSheet(bobId, { ...plain(), featuresAndTraits: [{ name: 'Late Aim', description: '', die: { do: 'add', on: ['attack'], flat: 1, whose: 'own' } }] });
    const { eventId } = await ask('bob', 'combat.request', { kind: 'attack', mapId, actorTokenId: 'bob', targetTokenId: 'pc', roll: { expression: '1d1+29' }, damage: { expression: '1d1+19', parts: [{ expression: '1d1+19', type: 'slashing' }] } });
    await react('alice', eventId!);
    expect(await ask('bob', 'dice.roll', { expression: '1d20', kind: 'attack', dieAction: { characterId: bobId, featureIndex: 0, featureName: 'Late Aim' } })).toMatchObject({ ok: true });
    await until(() => last('gm', eventId!)?.roll?.total === 31, 'the number on the card');
    expect(last('gm', eventId!)).toMatchObject({ targets: [{ outcome: 'miss' }] });
    expect(await hpOf(aliceId)).toBe(300);
    expect(last('bob', eventId!)).not.toHaveProperty('denied');
  });

  it('misses on a die high enough, and hits all the same below that', async () => {
    await setSheet(aliceId, ward([reaction({ on: 'hit', do: 'miss', die: { sides: 6, min: 4 } })]));
    for (const [face, hp] of [[3, 280], [4, 280]] as const) {
      const real = dice.rollForMember;
      const asked: string[] = [];
      const roll = jest.spyOn(dice, 'rollForMember').mockImplementation(async (...args) => {
        const done = await real(...args);
        const { purpose, expression } = args[2] as { purpose?: string; expression: string };
        if (purpose === NAME) asked.push(expression);
        return done.ok && purpose === NAME ? { ...done, roll: { ...done.roll, result: face } } : done;
      });
      const { eventId } = await orcAttack('pc');
      await react('alice', eventId!);
      roll.mockRestore();
      expect(asked).toEqual(['1d6']);
      expect(last('gm', eventId!)!.targets[0].reactions![0].failed).toBe(face < 4 ? true : undefined);
      expect(await hpOf(aliceId)).toBe(hp);
      clear();
      mark('pc', { reaction: false });
    }
  });
});

describe('damage back as a reaction', () => {
  it('deals a flat amount without a save, once, on the damage taken', async () => {
    await setSheet(aliceId, ward([reaction({ on: 'damaged', do: 'damage', amount: { sum: [5, { ability: 'wis' }] }, type: 'radiant', attack: 'melee' })]));
    await react('alice', (await orcAttack('pc', { weaponAttack: { range: 5 } })).eventId!);
    await quiet();
    expect(await tokenHp('orc')).toBe(200 - 6);
    expect(economy('pc')).toMatchObject({ reaction: true });
    expect(await hpOf(aliceId)).toBe(280);
  });

  it('deals as much as was taken, after the resistance of who took it', async () => {
    await setSheet(aliceId, ward([reaction({ on: 'damaged', do: 'damage', amount: 'same', type: 'force' }), { kind: 'resist', damage: ['slashing'], level: 'resistance' }]));
    await react('alice', (await orcAttack('pc')).eventId!);
    await quiet();
    expect(await tokenHp('orc')).toBe(200 - 10);
  });

  it('asks for a save against the DC of an ability, of a sheet that casts nothing, with damage of its choice', async () => {
    const bolt = (type: string) => reaction({ on: 'damaged', do: 'save', ability: 'dex', dc: 'wis', dice: { count: 2, sides: 8 }, type, half: true, feet: 30 });
    await setSheet(aliceId, ward([bolt('lightning'), bolt('thunder')]));
    const { eventId } = await orcAttack('pc');
    await until(() => offersTo('alice').length === 1, 'the card');
    expect(offersTo('alice')[0].options).toEqual([{ key: 'feature:test ward', name: `${NAME}: lightning` }, { key: 'feature:test ward:2', name: `${NAME}: thunder` }]);
    expect(await use('alice', 'feature:test ward:2')).toEqual({ ok: true });
    await until(() => copies('gm').some((c) => c.id !== eventId && c.against?.kind === 'dc' && !!c.damage), 'the save');
    const save = copies('gm').filter((c) => c.id !== eventId).at(-1)!;
    expect(save).toMatchObject({ against: { kind: 'dc', dc: 12, ability: 'dex' }, damage: { parts: [{ type: 'thunder' }] } });
  });

  it('written once for melee and once for ranged answers either with one card of one choice, and no damage of a save', async () => {
    const bolt = (attack: string) => reaction({ on: 'damaged', do: 'save', ability: 'dex', dc: 'wis', amount: 7, type: 'fire', attack, feet: 30 });
    await setSheet(aliceId, ward([bolt('melee'), bolt('ranged')]));
    for (const [range, key] of [[5, 'feature:test ward'], [60, 'feature:test ward:2']] as const) {
      clear();
      await orcAttack('pc', { weaponAttack: { range } });
      await until(() => offersTo('alice').length > 0, 'the card');
      await quiet();
      expect(offersTo('alice').map((o) => o.options)).toEqual([[{ key, name: NAME }]]);
      expect(await use('alice', key, 'skip')).toEqual({ ok: true });
    }
    clear();
    await save((await fireball({ targetTokenIds: ['pc'] })).eventId!);
    await quiet();
    expect(await hpOf(aliceId)).toBeLessThan(240);
    expect(offersTo('alice')).toEqual([]);
  });

  it('waits for the state it asks for', async () => {
    const lit = { ...reaction({ on: 'damaged', do: 'damage', amount: 5, type: 'radiant' }), when: ['state:test-light'] };
    await setSheet(aliceId, ward([lit]));
    await noCard((await orcAttack('pc')).eventId!);
    await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: aliceId, effect: { name: 'Test Light', source: { kind: 'feature', name: 'Test Light' }, inState: { key: 'test-light' }, duration: { rounds: 10 }, modifiers: [] } } });
    clear();
    await react('alice', (await orcAttack('pc')).eventId!);
    await quiet();
    expect(await tokenHp('orc')).toBe(195);
  });
});

describe('an attack before the save a foe asks for', () => {
  const asked = async () => {
    const { eventId } = await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: 'orc', targetTokenIds: ['pc', 'dog'], ability: 'wis', dc: 30, damage: { expression: '1d1+9', parts: [{ expression: '1d1+9', type: 'psychic' }] } });
    await quiet();
    return eventId!;
  };
  const strike = async (bonus: number) => {
    const { eventId } = await ask('alice', 'combat.request', { kind: 'attack', mapId, actorTokenId: 'pc', targetTokenId: 'orc', roll: { expression: `1d1+${bonus}` }, damage: { expression: '1d1', parts: [{ expression: '1d1', type: 'slashing' }] } });
    await settled(eventId!);
  };
  const saver = (id: string) => last('gm', id)!.targets[0];
  beforeEach(async () => {
    await setSheet(aliceId, ward([reaction({ on: 'saveAsked', do: 'attack', marked: true })]));
    await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: aliceId, effect: { name: 'Test Vow', source: { kind: 'feature', name: 'Test Vow' }, inState: { key: 'test-vow' }, duration: { rounds: 10 }, markTargetId: 'orc', modifiers: [{ kind: 'roll', on: { kind: 'attack' }, mode: 'adv', when: ['vsMarked'] }] } } });
  });

  it('makes the save where it hits, for its holder alone, at a reaction', async () => {
    const eventId = await asked();
    expect(cardsOf('alice')).toEqual([['pc', 'Orc makes you save. Attack it first: on a hit you succeed.']]);
    expect(offersTo('bob')).toEqual([]);
    expect(await use('alice')).toEqual({ ok: true });
    expect(economy('pc')).toMatchObject({ reaction: true });
    expect(saver(eventId)).toMatchObject({ pending: true });
    await strike(29);
    await until(() => saver(eventId).outcome === 'success', 'the save');
    await settled(eventId);
    expect(saver(eventId)).toMatchObject({ reactions: [{ name: NAME }], damage: { half: true } });
    expect(saver(eventId).roll).toBeUndefined();
    expect(JSON.stringify(heard.alice)).not.toContain('"counter"');
  });

  it('leaves the save to the dice where it misses, where it is not used, and where it is answered first', async () => {
    const missed = await asked();
    expect(await use('alice')).toEqual({ ok: true });
    await strike(0);
    // A later hit is no answer to it any more.
    await strike(29);
    expect(saver(missed)).toMatchObject({ pending: true });
    expect(await ask('alice', 'combat.save', { eventId: missed, tokenId: 'pc', choice: 'roll' })).toEqual({ ok: true });
    await settled(missed);
    expect(saver(missed).outcome).toBe('fail');
    clear();
    mark('pc', { reaction: false });
    const late = await asked();
    await strike(29);
    expect(saver(late)).toMatchObject({ pending: true });
    expect(await ask('alice', 'combat.save', { eventId: late, tokenId: 'pc', choice: 'roll' })).toEqual({ ok: true });
    expect(await use('alice')).toMatchObject({ ok: false });
    expect(economy('pc')).toMatchObject({ reaction: false });
  });

  it('is not offered against another creature, nor against one its player is not sent', async () => {
    await setTokens(at('orc', 5, 1, { visible: false }));
    await asked();
    expect(offersTo('gm')).toEqual([]);
    await setTokens(at('orc', 5, 1));
    await prisma.activeEffect.deleteMany({ where: { targetCharacterId: aliceId } });
    await asked();
    expect(offersTo('gm')).toEqual([]);
  });
});

describe('a reaction only against the creature a state names', () => {
  it('is offered as that one attacks, hit or miss, and not for another', async () => {
    await setSheet(aliceId, ward([{ ...reaction({ on: 'attacked', do: 'attack', marked: true, feet: 30 }) }]));
    await setSheet(bobId, ward([{ ...reaction({ on: 'allyAttacked', do: 'attack', marked: true, feet: 30 }) }]));
    const named = (who: string, foe: string) => prisma.activeEffect.create({ data: { campaignId, targetCharacterId: who, effect: { name: 'Test Vow', source: { kind: 'feature', name: 'Test Vow' }, inState: { key: 'test-vow' }, duration: { rounds: 10 }, markTargetId: foe, modifiers: [{ kind: 'roll', on: { kind: 'attack' }, mode: 'adv', when: ['vsMarked'] }] } } });
    await named(aliceId, 'knight');
    await named(bobId, 'orc');
    const { eventId } = await orcAttack('pc', {}, '1d1+1');
    await react('bob', eventId!);
    expect(offersTo('alice')).toEqual([]);
    expect(economy('bob')).toMatchObject({ reaction: true });
  });
});

describe('a reaction to a hit on another creature', () => {
  const shield = (hook: object, sheet: object = plain(), more: object = {}) => ward([reaction({ on: 'allyHit', feet: 5, ...hook })], sheet, more);

  it('takes dice off its damage before it lands; the card names that creature, and who is out of reach gets none', async () => {
    await setSheet(aliceId, shield({ do: 'reduce', amount: 8 }));
    // Brannoc is 10 feet from the dog.
    await setSheet(bobId, shield({ do: 'reduce', amount: 8 }));
    await setTokens(at('bob', 4, 4));
    const { eventId } = await orcAttack('dog');
    const card = await react('alice', eventId!);
    expect(card).toMatchObject({ reactorTokenId: 'pc', reactorName: 'Aldra', text: "Orc's attack hits Mastiff near you.", options: [{ key: 'feature:test ward>dog', name: NAME }] });
    expect(offersTo('bob')).toEqual([]);
    expect(await tokenHp('dog')).toBe(200 - 12);
    expect(economy('pc')).toMatchObject({ reaction: true });
    // Nobody but the holder and the DM is told that one was asked.
    expect(copies('bob', eventId!).some((c) => c.stage === 'awaitingReaction')).toBe(false);
  });

  it('one skip, and the hit lands as it was; nothing is spent', async () => {
    await setSheet(aliceId, shield({ do: 'halve', costs: NAME }, plain(), { entry: { uses: { max: 1, used: 0, recharge: 'long' } } }));
    const { eventId } = await orcAttack('dog');
    await until(() => offersTo('alice').length === 1, 'the card');
    expect(await use('alice', undefined, 'skip')).toEqual({ ok: true });
    await settled(eventId!);
    expect(await tokenHp('dog')).toBe(180);
    expect(economy('pc')?.reaction ?? false).toBe(false);
  });

  it('raises its Armor Class by a die, and halves what hits all the same', async () => {
    await setSheet(aliceId, shield({ do: 'ac', dice: { count: 1, sides: 4 }, orHalve: true }));
    // 12 and at most 4 more: 13 may miss, 30 hits.
    const hit = (await orcAttack('dog')).eventId!;
    await react('alice', hit);
    expect(await tokenHp('dog')).toBe(190);
    expect(last('gm', hit)!.targets[0].reactions![0]).toMatchObject({ damage: 'half', ac: expect.any(Number) });
    expect(last('alice', hit)!.targets[0].reactions![0]).not.toHaveProperty('ac');
    clear();
    mark('pc', { reaction: false });
    const near = (await orcAttack('dog', {}, '1d1+11')).eventId!;
    await react('alice', near);
    expect(last('gm', near)!.targets[0].outcome).toBe('miss');
    expect(await tokenHp('dog')).toBe(190);
  });

  it('takes the damage in its place: by its own defenses, all of it, or half', async () => {
    const own = { kind: 'resist', damage: ['slashing'], level: 'resistance' };
    const guardOf = (hook: object) => { const s = shield({ do: 'instead', ...hook }) as { featuresAndTraits: Array<{ effects: Array<{ modifiers: unknown[] }> }> }; s.featuresAndTraits[0].effects[0].modifiers.push(own); return s; };
    for (const [hook, taken] of [[{}, 10], [{ whole: true }, 20], [{ half: true }, 5]] as const) {
      clear();
      mark('pc', { reaction: false });
      await setSheet(aliceId, guardOf(hook));
      const { eventId } = await orcAttack('dog');
      await react('alice', eventId!);
      expect(await tokenHp('dog')).toBe(200);
      expect(await hpOf(aliceId)).toBe(300 - taken);
      expect(last('bob', eventId!)!.targets[0].reactions).toEqual([{ name: NAME, by: expect.objectContaining({ tokenId: 'pc' }), damage: 'none' }]);
    }
  });

  it('waits with "Player results" on the DM: the damage in its place lands with the rest', async () => {
    await setSheet(aliceId, shield({ do: 'instead' }));
    await automation({ effects: 'suggest' });
    const { eventId } = await orcAttack('dog');
    await until(() => offersTo('alice').length === 1, 'the card');
    expect(await use('alice')).toEqual({ ok: true });
    await until(() => last('gm', eventId!)?.stage === 'resolved', 'the result');
    await quiet();
    expect(await hpOf(aliceId)).toBe(300);
    expect(await ask('gm', 'combat.apply', { eventId })).toMatchObject({ ok: true });
    await quiet();
    expect(await hpOf(aliceId)).toBe(280);
    expect(await tokenHp('dog')).toBe(200);
  });

  it('answers a save that lets damage through: one card for all it can protect, the one picked spared', async () => {
    await setSheet(aliceId, shield({ do: 'halve', saves: true, self: true }));
    const { eventId } = await fireball({ targetTokenIds: ['dog', 'pc'] });
    await save(eventId!);
    await until(() => offersTo('alice').length === 1, 'the card');
    expect(offersTo('alice')[0]).toMatchObject({ text: "Orc's Fireball damages creatures near you.", options: [{ key: 'feature:test ward', name: `${NAME}: Aldra` }, { key: 'feature:test ward>dog', name: `${NAME}: Mastiff` }] });
    expect(await use('alice', 'feature:test ward>dog')).toEqual({ ok: true });
    await settled(eventId!);
    expect(await tokenHp('dog')).toBe(200 - 14);
    expect(await hpOf(aliceId)).toBe(300 - 28);
  });

  it('gives back what it took off, with the feature that says so', async () => {
    const s = shield({ do: 'reduce', amount: 8, back: { type: 'force', with: 'Test Echo' } }) as { featuresAndTraits: object[] };
    await setSheet(aliceId, s);
    await react('alice', (await orcAttack('dog')).eventId!);
    await quiet();
    expect(await tokenHp('orc')).toBe(200);
    clear();
    mark('pc', { reaction: false });
    await setTokens((t) => t);
    await setSheet(aliceId, { ...s, featuresAndTraits: [...s.featuresAndTraits, { name: 'Test Echo' }] });
    await react('alice', (await orcAttack('dog')).eventId!);
    await quiet();
    expect(await tokenHp('orc')).toBe(192);
    expect(await tokenHp('dog')).toBe(188);
  });

  it('gives nothing back while the hit waits for the DM, nor once another card turned it into a miss', async () => {
    const echo = (() => { const s = shield({ do: 'reduce', amount: 8, back: { type: 'force', with: 'Test Echo' } }) as { featuresAndTraits: object[] }; return { ...s, featuresAndTraits: [...s.featuresAndTraits, { name: 'Test Echo' }] }; })();
    await setSheet(aliceId, echo);
    await setSheet(bobId, shield({ do: 'ac', amount: 10 }));
    const missed = (await orcAttack('dog', {}, '1d1+15')).eventId!;
    await until(() => offersTo('alice').length === 1 && offersTo('bob').length === 1, 'both cards');
    expect(await use('alice')).toEqual({ ok: true });
    expect(await use('bob')).toEqual({ ok: true });
    await settled(missed);
    expect(last('gm', missed)!.targets[0].outcome).toBe('miss');
    expect(await tokenHp('orc')).toBe(200);
    clear();
    mark('pc', { reaction: false });
    await setSheet(bobId, plain());
    await automation({ effects: 'suggest' });
    const waiting = (await orcAttack('dog')).eventId!;
    await react('alice', waiting);
    expect(last('gm', waiting)!.stage).toBe('resolved');
    const told = () => heard.gm.filter(([e, p]) => e === 'effect.hook' && JSON.stringify(p).includes('Test Echo'));
    expect(told()).toEqual([]);
    expect(last('alice', waiting)!.targets[0].reactions![0]).not.toHaveProperty('back');
    // Applied, it is said: with "Suggest" the DM puts it on by hand.
    expect(await ask('gm', 'combat.apply', { eventId: waiting })).toMatchObject({ ok: true });
    await quiet();
    expect(told()).toEqual([['effect.hook', expect.objectContaining({ text: 'Test Echo: the attacker takes 8 force damage (apply it by hand)' })]]);
  });

  it.each([['whose token is gone by then', '8 force damage'], ['that cannot be read', 'force damage']])('leaves what a protector gives back %s to the DM, and applies the rest', async (which, amount) => {
    const s = shield({ do: 'reduce', amount: 8, back: { type: 'force', with: 'Test Echo' } }) as { featuresAndTraits: object[] };
    await setSheet(aliceId, { ...s, featuresAndTraits: [...s.featuresAndTraits, { name: 'Test Echo' }] });
    await automation({ effects: 'suggest' });
    const eventId = (await orcAttack('dog')).eventId!;
    await react('alice', eventId);
    const gone = which.startsWith('whose');
    if (gone) {
      const map = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
      await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson((map.tokens as Array<{ id: string }>).filter((t) => t.id !== 'pc')) } });
    }
    const read = gone ? null : jest.spyOn(effects, 'sentToItsPlayers').mockRejectedValue(new Error('no connection'));
    try {
      expect(await ask('gm', 'combat.apply', { eventId })).toMatchObject({ ok: true });
      await quiet();
    } finally {
      read?.mockRestore();
    }
    expect(last('gm', eventId)!.stage).toBe('applied');
    expect(await tokenHp('dog')).toBe(188);
    const told = (who: 'gm' | 'alice') => heard[who].flatMap(([e, p]) => (e === 'effect.hook' ? [(p as { text: string }).text] : []));
    expect([told('gm'), told('alice')]).toEqual([[`Test Echo: Orc takes ${amount} back. Apply it by hand.`], []]);
  });

  it('leaves the damage in its place to the DM where the sheet took none, and says no number of it', async () => {
    await setSheet(aliceId, shield({ do: 'instead' }));
    const change = jest.spyOn(sheets, 'changeCharacterHitPoints').mockResolvedValueOnce(false);
    await react('alice', (await orcAttack('dog')).eventId!);
    change.mockRestore();
    expect(await hpOf(aliceId)).toBe(300);
    expect(JSON.stringify(heard.gm)).toContain('takes 20 damage in another creature\'s place. Apply it by hand.');
    expect(JSON.stringify([heard.gm, heard.alice])).not.toContain('damage taken in another creature');
  });

  it('tells the owner of the damage in its place what their hit points show of it, and of all of it (`whole`) no number', async () => {
    // Ten hit points above the maximum its owner knows.
    await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: aliceId, hidden: true, effect: { name: 'Hidden Boon', source: { kind: 'manual', name: 'Hidden Boon' }, modifiers: [{ kind: 'bonus', target: 'hpMax', amount: 10 }] } } });
    const lines = () => heard.alice.flatMap(([e, p]) => (e === 'effect.hook' ? [(p as { text: string }).text] : []));
    for (const [hook, text] of [[{}, `${NAME}: 10 damage taken in another creature's place`], [{ whole: true }, `${NAME}: damage taken in another creature's place`]] as const) {
      clear();
      mark('pc', { reaction: false });
      const sheet = shield({ do: 'instead', ...hook });
      await setSheet(aliceId, { ...sheet, hp: { ...base5e.hp, current: 310 } });
      await react('alice', (await orcAttack('dog')).eventId!);
      expect(await hpOf(aliceId)).toBe(290);
      expect(lines()).toEqual([text]);
    }
  });

  it('closes the open cards of one the damage in its place felled', async () => {
    await setSheet(aliceId, shield({ do: 'instead' }, { ...plain(), hp: { ...base5e.hp, current: 15 } }));
    await automation({ effects: 'suggest' });
    const first = (await orcAttack('dog')).eventId!;
    await react('alice', first);
    // It waits for the DM meanwhile, and she has a new reaction.
    clear();
    mark('pc', { reaction: false });
    const second = (await orcAttack('dog')).eventId!;
    await until(() => offersTo('alice').length === 1, 'the second card');
    expect(await ask('gm', 'combat.apply', { eventId: first })).toMatchObject({ ok: true });
    await settled(second);
    expect(await hpOf(aliceId)).toBe(0);
    expect(await use('alice')).toMatchObject({ ok: false });
  });

  it('counts by the turns the protector has begun, not those of the creature hit: one reaction a round', async () => {
    await setSheet(aliceId, shield({ do: 'reduce', amount: 8 }));
    for (const turnsBegun of [{ pc: 1 }, { dog: 1 }, { pc: 2, dog: 1 }] as Array<Record<string, number>>) {
      clear();
      mark('pc', { reaction: false });
      setState(campaignId, { ...getState(campaignId), turnsBegun });
      await react('alice', (await orcAttack('dog')).eventId!);
      expect(economy('pc')).toMatchObject({ reaction: true });
      clear();
      await noCard((await orcAttack('dog')).eventId!);
    }
    // Its next turn began while the card was open: the reaction of that turn stays.
    clear();
    mark('pc', { reaction: false });
    const { eventId } = await orcAttack('dog');
    await until(() => offersTo('alice').length === 1, 'the card');
    setState(campaignId, { ...getState(campaignId), turnsBegun: { pc: 3, dog: 1 } });
    expect(await use('alice')).toEqual({ ok: true });
    await settled(eventId!);
    expect(economy('pc')?.reaction).toBe(false);
  });

  it('counts so too where the card comes after the hit\'s damage was asked for', async () => {
    await setSheet(aliceId, shield({ do: 'reduce', amount: 8 }));
    setState(campaignId, { ...getState(campaignId), turnsBegun: { pc: 1 } });
    const { eventId } = await orcAttack('dog', { stopAfterHit: true });
    await until(() => last('gm', eventId!)?.awaitsDamage === true, 'the hit');
    expect(await ask('gm', 'combat.damage', { eventId, additions: [] })).toMatchObject({ ok: true });
    await react('alice', eventId!);
    expect(economy('pc')).toMatchObject({ reaction: true });
  });

  it('gives no card for a creature its player is not sent, an enemy, a friend\'s own target, a secret attack or damage by hand', async () => {
    await setSheet(aliceId, shield({ do: 'reduce', amount: 8, feet: 60 }));
    const nobody = async (target: string, change: (t: Tok) => Tok, extra: Record<string, unknown> = {}) => {
      clear();
      await setTokens(change);
      await noCard((await orcAttack(target, extra)).eventId!);
    };
    await nobody('dog', at('dog', 2, 1, { visible: false }));
    await nobody('dog', at('dog', 2, 1, { conditions: ['invisible'] }));
    await nobody('dog', (t) => t, { secret: true });
    await nobody('knight', (t) => t);
    await automation({ effects: 'auto', attackDamage: 'manual' });
    await nobody('dog', (t) => t);
    await automation({ effects: 'auto', reactions: 'manual' });
    await nobody('dog', (t) => t);
  });

  it('names an attacker its player is not sent by no name, and says nothing of it back', async () => {
    await setSheet(aliceId, shield({ do: 'reduce', amount: 8 }));
    await setTokens(at('orc', 5, 1, { visible: false }));
    const { eventId } = await orcAttack('dog', { secret: false });
    const card = await react('alice', eventId!);
    expect(card).toMatchObject({ triggerTokenId: null });
    expect(JSON.stringify(heard.alice)).not.toMatch(/Orc|"orc"/);
    expect(offersTo('gm')[0].text).toBe("Orc's attack hits Mastiff near you.");
  });

  it('one hit, two protectors: once it misses, the other card is gone and nothing of it is spent', async () => {
    await setSheet(aliceId, shield({ do: 'ac', amount: 10 }));
    await setSheet(bobId, shield({ do: 'halve' }));
    const { eventId } = await orcAttack('dog', {}, '1d1+15');
    await until(() => offersTo('alice').length === 1 && offersTo('bob').length === 1, 'both cards');
    expect(await use('alice')).toEqual({ ok: true });
    await settled(eventId!);
    expect(last('gm', eventId!)!.targets[0].outcome).toBe('miss');
    expect(await use('bob')).toMatchObject({ ok: false });
    expect(economy('bob')?.reaction ?? false).toBe(false);
  });

  it('two that cut the damage at once: each counts, each spends its own', async () => {
    await setSheet(aliceId, shield({ do: 'reduce', amount: 6 }));
    await setSheet(bobId, shield({ do: 'halve' }));
    const { eventId } = await orcAttack('dog');
    await until(() => offersTo('alice').length === 1 && offersTo('bob').length === 1, 'both cards');
    expect(await Promise.all([use('alice'), use('bob')])).toEqual([{ ok: true }, { ok: true }]);
    await settled(eventId!);
    expect(await tokenHp('dog')).toBe(200 - 7);
  });
});

describe('a save asked of who damaged another creature', () => {
  const rebuke = () => ward([reaction({ on: 'allyDamaged', do: 'save', ability: 'wis', dc: 'cha', amount: 'same', type: 'radiant', half: true, feet: 30, sees: true })]);
  it('deals as much as that creature took', async () => {
    await setSheet(aliceId, rebuke());
    const { eventId } = await orcAttack('dog');
    await until(() => offersTo('alice').length === 1, 'the card');
    expect(offersTo('alice')[0]).toMatchObject({ text: 'Orc damages Mastiff near you.', triggerTokenId: 'orc' });
    expect(await tokenHp('dog')).toBe(180);
    expect(await use('alice')).toEqual({ ok: true });
    await until(() => copies('gm').some((c) => c.id !== eventId && c.damage), 'the save');
    expect(copies('gm').filter((c) => c.id !== eventId).at(-1)).toMatchObject({ against: { dc: 14, ability: 'wis' }, damage: { total: 20, parts: [{ amount: 20, type: 'radiant' }] } });
  });

  it('tells its amount to those alone who may read that creature\'s hit points, live and from the past', async () => {
    for (const shown of [false, true]) {
      clear();
      mark('pc', { reaction: false });
      await setSheet(aliceId, rebuke());
      await setTokens(at('dog', 2, 1, { showHpBar: shown }));
      const { eventId } = await orcAttack('dog');
      await until(() => offersTo('alice').length === 1, 'the card');
      const since = Object.fromEntries(WHO.map((who) => [who, heard[who].length])) as Record<Who, number>;
      expect(await use('alice')).toEqual({ ok: true });
      await until(() => copies('gm').some((c) => c.id !== eventId && c.damage), 'the save');
      const saveId = copies('gm').find((c) => c.id !== eventId && c.damage)!.id;
      await settled(saveId);
      const rolled = (who: Who) => heard[who].slice(since[who]).filter(([e, p]) => e.startsWith('dice.rolled') && (p as { result: number }).result === 20);
      expect(rolled('gm')).toHaveLength(1);
      expect(last('gm', saveId)!.damage).toMatchObject({ total: 20 });
      for (const who of ['alice', 'bob'] as const) {
        expect(rolled(who)).toHaveLength(shown ? 1 : 0);
        expect(last(who, saveId)).toBeDefined();
        expect(last(who, saveId)!.damage?.total).toBe(shown ? 20 : undefined);
        const rollId = last('gm', saveId)!.damage!.rollId!;
        expect((await combatRollsKeptFrom(campaignId, ids[who], 'PLAYER', [saveId])).kept.has(rollId)).toBe(!shown);
      }
      expect(JSON.stringify(heard.alice)).not.toContain('damageFor');
    }
  });

  it('dealt with no save, says that amount to the DM alone where its owner may not read it', async () => {
    await setSheet(aliceId, ward([reaction({ on: 'allyDamaged', do: 'damage', amount: 'same', type: 'radiant', feet: 30 })]));
    await react('alice', (await orcAttack('dog')).eventId!);
    expect(await tokenHp('orc')).toBe(180);
    const said = (who: Who) => heard[who].some(([e, p]) => e === 'effect.hook' && /20 radiant damage/.test(JSON.stringify(p)));
    expect([said('gm'), said('alice')]).toEqual([true, false]);
  });

  it('is not asked for a creature hurt by a save, nor by an attacker it does not see', async () => {
    await setSheet(aliceId, rebuke());
    await noCard((await fireball()).eventId!);
    clear();
    await setTokens(at('orc', 5, 1, { conditions: ['invisible'] }));
    await noCard((await orcAttack('dog')).eventId!);
  });
});

describe('an attack in answer to an attack that is over', () => {
  const answer = (more: object = {}) => ward([reaction({ on: 'attackOver', do: 'attack', feet: 5, sees: true, ...more })]);
  /** The orc beside Aldra attacks her: the event, once it is over. */
  const attacked = async (expression?: string, extra?: Record<string, unknown>) => {
    const { eventId } = await orcAttack('pc', extra, expression);
    await settled(eventId!);
    return eventId!;
  };
  beforeEach(async () => {
    await setSheet(aliceId, answer());
    await setTokens(at('orc', 1, 2));
  });

  it('comes hit or miss, to its holder and the GM alone, once, and spends the reaction', async () => {
    const missed = await attacked('1d1+1');
    expect(last('gm', missed)!.targets[0].outcome).toBe('miss');
    expect(cardsOf('alice')).toEqual([['pc', 'Orc attacked you.']]);
    expect(cardsOf('gm')).toHaveLength(1);
    expect(offersTo('bob')).toEqual([]);
    expect(await use('alice', undefined, 'skip')).toEqual({ ok: true });
    expect(economy('pc')?.reaction ?? false).toBe(false);
    clear();
    await attacked();
    expect(cardsOf('alice')).toHaveLength(1);
    expect(await use('alice')).toEqual({ ok: true });
    expect(economy('pc')).toMatchObject({ reaction: true });
    clear();
    await attacked();
    expect(offersTo('gm')).toEqual([]);
  });

  it('asks for the feature, the feet, the size, sight, a creature able to act and the setting', async () => {
    const none = async (what: string) => {
      await attacked();
      expect([what, offersTo('gm')]).toEqual([what, []]);
    };
    await setTokens(at('orc', 1, 3));
    await none('10 feet away');
    await setTokens(at('orc', 1, 2, { visible: false }));
    await none('a hidden attacker');
    await setTokens((t) => at('orc', 1, 2)(t.id === 'pc' ? { ...t, conditions: ['incapacitated'] } : t));
    await none('incapacitated');
    await setTokens((t) => at('orc', 1, 2)(t.id === 'pc' ? { ...t, conditions: ['unconscious'] } : t));
    await none('unconscious');
    await setTokens(at('orc', 1, 2));
    await setSheet(aliceId, answer({ minSize: 'Large' }));
    await none('Medium');
    await automation({ effects: 'auto', reactions: 'manual' });
    await setSheet(aliceId, answer());
    await none('by hand');
    await automation({ effects: 'auto' });
    await setSheet(aliceId, plain());
    await none('without the feature');
    await setSheet(aliceId, answer({ minSize: 'Large' }));
    await setTokens(at('orc', 1, 2, { statBlock: { ac: 13, creatureType: 'Large humanoid (orc), chaotic evil' } }));
    await attacked();
    expect(cardsOf('alice')).toHaveLength(1);
  });

  it('is asked once, also where a number added later makes the miss a hit', async () => {
    // The orc, by a sheet of the GM's, answers Brannoc's attack.
    const orcSheet = await prisma.character.create({ data: { userId: ids.gm, campaignId, name: 'Orc', gameSystem: 'FIFTH_EDITION', npc: true, data: toJson(answer({ sees: undefined })) } });
    await setTokens(at('orc', 3, 2, { characterId: orcSheet.id }));
    await setSheet(bobId, { ...plain(), featuresAndTraits: [{ name: 'Late Aim', description: '', die: { do: 'add', on: ['attack'], flat: 1, whose: 'own' } }] });
    const { eventId } = await ask('bob', 'combat.request', { kind: 'attack', mapId, actorTokenId: 'bob', targetTokenId: 'orc', roll: { expression: '1d1+12' }, damage: { expression: '1d1+19', parts: [{ expression: '1d1+19', type: 'slashing' }] } });
    await settled(eventId!);
    expect(last('gm', eventId!)!.targets[0].outcome).toBe('miss');
    expect(cardsOf('gm')).toEqual([['orc', 'Brannoc attacked you.']]);
    expect(await use('gm', undefined, 'skip')).toEqual({ ok: true });
    clear();
    expect(await ask('bob', 'dice.roll', { expression: '1d20', kind: 'attack', dieAction: { characterId: bobId, featureIndex: 0, featureName: 'Late Aim' } })).toMatchObject({ ok: true });
    await until(() => last('gm', eventId!)?.targets[0].outcome === 'hit', 'the hit');
    await settled(eventId!);
    expect(offersTo('gm')).toEqual([]);
    for (const who of ['alice', 'bob'] as const) expect(last(who, eventId!)).not.toHaveProperty('targetAsked');
  });

  it('leaves the card for damage put on later its place, and gives way to one open already', async () => {
    const back = reaction({ on: 'damaged', do: 'damage', amount: 3, type: 'fire' });
    await setSheet(aliceId, ward([reaction({ on: 'attackOver', do: 'attack', feet: 5 }), back]));
    await automation({ effects: 'suggest' });
    const eventId = await attacked();
    expect(cardsOf('alice')).toEqual([['pc', 'Orc attacked you.']]);
    expect(await ask('gm', 'combat.apply', { eventId })).toMatchObject({ ok: true });
    await until(() => offersTo('alice').length === 2, 'the card for the damage');
    expect(cardsOf('alice')[1]).toEqual(['pc', 'Orc damages you.']);
    clear();
    await automation({ effects: 'auto' });
    await attacked();
    expect(cardsOf('alice')).toEqual([['pc', 'Orc damages you.']]);
  });

  it('comes with a reaction that made the attack miss, for the holder or another, and costs none more', async () => {
    const parry = (amount: number) => ward([reaction({ on: 'allyHit', self: true, do: 'ac', amount, feet: 10 }), reaction({ on: 'attackOver', do: 'attack', afterMiss: NAME })]);
    await setSheet(aliceId, parry(20));
    for (const target of ['pc', 'dog'] as const) {
      clear();
      mark('pc', { reaction: false });
      const { eventId } = await orcAttack(target);
      await until(() => offersTo('alice').length === 1, `the card for the hit on ${target}`);
      expect(await use('alice')).toEqual({ ok: true });
      await settled(eventId!);
      expect(last('gm', eventId!)!.targets[0].outcome).toBe('miss');
      await until(() => offersTo('alice').length === 2, 'the card for the strike');
      expect(cardsOf('alice')[1]).toEqual(['pc', 'Orc\'s attack missed. You may attack it now.']);
      expect(offersTo('bob')).toEqual([]);
      expect(await use('alice')).toEqual({ ok: true });
      expect(economy('pc')).toMatchObject({ reaction: true });
    }
    // None where the hit stands, nor after a miss of its own.
    for (const [amount, expression] of [[1, undefined], [20, '1d1+1']] as const) {
      await setSheet(aliceId, parry(amount));
      clear();
      mark('pc', { reaction: false });
      const { eventId } = await orcAttack('pc', undefined, expression);
      if (!expression) {
        await until(() => offersTo('alice').length === 1, 'the card for the hit');
        expect(await use('alice')).toEqual({ ok: true });
      }
      await settled(eventId!);
      expect(offersTo('alice')).toHaveLength(expression ? 0 : 1);
    }
  });

  it('spends nothing once the attacker is gone', async () => {
    await attacked();
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().filter((t) => t.id !== 'orc')) } });
    expect(await use('alice')).toMatchObject({ ok: false });
    expect(economy('pc')?.reaction ?? false).toBe(false);
  });
});

describe('an attack in answer to a hit on a foe', () => {
  /** Brannoc attacks the orc, `total` without a d20. */
  const strike = async (expression = '1d1+29', extra: Record<string, unknown> = {}, who: Who = 'bob', actorTokenId = 'bob') => {
    const { eventId } = await ask(who, 'combat.request', { kind: 'attack', mapId, actorTokenId, targetTokenId: 'orc', roll: { expression }, damage: { expression: '1d1+4', parts: [{ expression: '1d1+4', type: 'slashing' }] }, ...extra });
    await settled(eventId!);
    return eventId!;
  };
  beforeEach(async () => {
    await setSheet(aliceId, ward([reaction({ on: 'foeHit', do: 'attack', feet: 5, sees: true })]));
    await setSheet(bobId, ward([reaction({ on: 'foeHit', do: 'attack', feet: 5, sees: true })]));
    await setTokens(at('orc', 2, 2));
  });

  it('comes to the other near it, not to who hit it, and spends the reaction', async () => {
    await strike();
    expect(cardsOf('alice')).toEqual([['pc', 'Orc was hit near you.']]);
    expect(offersTo('bob')).toEqual([]);
    expect(await use('alice')).toEqual({ ok: true });
    expect(economy('pc')).toMatchObject({ reaction: true });
  });

  it('is not offered for a miss, too far, of a creature not seen, a friend hit, a secret attack, or a foe it felled', async () => {
    const none = async (what: string, id: Promise<string>) => {
      await id;
      expect([what, offersTo('gm')]).toEqual([what, []]);
    };
    await none('a miss', strike('1d1+1'));
    await none('a secret attack', strike(undefined, { secret: true }, 'gm', 'dog'));
    await setTokens(at('orc', 2, 2, { hp: { current: 1, max: 200, temp: 0 } }));
    await none('felled', strike(undefined, undefined, 'gm', 'dog'));
    await setTokens(at('orc', 3, 2));
    await none('too far', strike());
    await setTokens(at('orc', 2, 2, { visible: false }));
    await none('hidden', strike(undefined, undefined, 'gm', 'dog'));
    await setTokens((t) => t);
    const { eventId } = await orcAttack('dog');
    await settled(eventId!);
    expect(offersTo('gm')).toEqual([]);
  });
});

describe('a save in answer to one made against being charmed or frightened', () => {
  const words = (gives: string[] = ['charmed', 'frightened'], more: object = {}) => ward([reaction({ on: 'savePassed', do: 'save', ability: 'wis', dc: 'cha', gives, feet: 30, sees: true, ...more })]);
  /** The knight asks for a save that frightens; the DC decides it. */
  const scare = async (targetTokenIds: string[], dc = 1, extra: Record<string, unknown> = {}) => {
    const { eventId } = await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: 'knight', targetTokenIds, ability: 'wis', dc, spell: { name: 'Fear', slotLevel: 3 }, ...extra });
    await until(() => !!last('gm', eventId!), 'the event');
    for (const [who, tokenId] of [['alice', 'pc'], ['bob', 'bob']] as const) if (targetTokenIds.includes(tokenId)) await ask(who, 'combat.save', { eventId, tokenId, choice: 'roll' });
    await settled(eventId!);
    return eventId!;
  };
  beforeEach(async () => { await setSheet(aliceId, words()); });

  it('comes to its holder and the GM, names the creatures it may turn on, and a failed save gives the condition for a minute', async () => {
    await automation({ effects: 'auto', playerResults: 'apply' });
    await setTokens(at('orc', 5, 1, { statBlock: { ac: 13, savingThrows: { wis: -40 } } }));
    await scare(['pc']);
    expect(cardsOf('alice')).toEqual([['pc', 'You made the save.']]);
    expect(offersTo('bob')).toEqual([]);
    // Neither who saved nor a friend: the two foes, once for each condition.
    expect(offersTo('alice')[0].options!.map((o) => o.name).sort()).toEqual([`${NAME}: Knight, charmed`, `${NAME}: Knight, frightened`, `${NAME}: Orc, charmed`, `${NAME}: Orc, frightened`]);
    const option = offersTo('alice')[0].options!.find((o) => o.name.endsWith('Orc, charmed'))!.key;
    expect(await use('alice', option)).toEqual({ ok: true });
    expect(economy('pc')).toMatchObject({ reaction: true });
    await until(() => copies('gm').some((e) => e.feature?.name === NAME && e.targets[0].outcome === 'fail'), 'the save');
    await quiet();
    const [row] = await prisma.activeEffect.findMany({ where: { campaignId, targetTokenId: 'orc' } });
    expect(row.effect).toMatchObject({ name: NAME, modifiers: [{ kind: 'condition', condition: 'charmed' }], duration: { rounds: 10 }, hooks: [{ at: 'turnEnd', action: { save: { ability: 'wis', dc: 14 } } }] });
    // No number of the orc's save for a player.
    expect(copies('alice').filter((e) => e.feature?.name === NAME).at(-1)!.targets[0]).not.toHaveProperty('roll');
  });

  it('counts a creature near it, and gives nothing on a success', async () => {
    await setTokens(at('orc', 5, 1, { statBlock: { ac: 13, savingThrows: { wis: 40 } } }));
    await setSheet(aliceId, words(['charmed']));
    await scare(['bob']);
    expect(cardsOf('alice')).toEqual([['pc', 'Brannoc made the save near you.']]);
    expect(await use('alice', offersTo('alice')[0].options!.find((o) => o.name === `${NAME}: Orc`)!.key)).toEqual({ ok: true });
    await until(() => copies('gm').some((e) => e.feature?.name === NAME && e.targets[0].outcome === 'success'), 'the save');
    await quiet();
    expect(await prisma.activeEffect.count({ where: { campaignId, targetTokenId: 'orc' } })).toBe(0);
  });

  it('is not offered for a failed save, one against something else, a secret one, too far, or with no reaction left', async () => {
    const none = async (what: string) => expect([what, offersTo('gm').filter((o) => o.reactorTokenId === 'pc')]).toEqual([what, []]);
    await scare(['pc'], 30);
    await none('failed');
    await scare(['pc'], 1, { spell: { name: 'Fireball', slotLevel: 3 }, damage: { expression: '1d1', parts: [{ expression: '1d1', type: 'fire' }] } });
    await none('against fire');
    await scare(['dog'], 1, { secret: true });
    await none('secret');
    await setSheet(aliceId, words(undefined, { feet: 5 }));
    await scare(['bob']);
    await none('too far');
    await setSheet(aliceId, words());
    mark('pc', { reaction: true });
    await scare(['pc']);
    await none('no reaction left');
  });

  it('lists no creature its player is not sent, and spends nothing on one gone out of reach', async () => {
    await setTokens(at('orc', 5, 1, { visible: false }));
    await setSheet(aliceId, words(['charmed']));
    await scare(['pc']);
    expect(offersTo('alice')[0].options!.map((o) => o.name)).toEqual([`${NAME}: Knight`]);
    await setTokens(at('knight', 19, 19));
    expect(await use('alice')).toMatchObject({ ok: false });
    expect(economy('pc')?.reaction ?? false).toBe(false);
  });
});

describe('a save answered at who asked for it', () => {
  const rebuke = (more: object = {}) => ward([reaction({ on: 'savePassed', do: 'damage', abilities: ['int', 'wis', 'cha'], dice: { count: 2, sides: 1 }, amount: { ability: 'cha' }, type: 'force', feet: 30, sees: true, ...more })]);
  const back = (more: object[] = []) => ward([reaction({ on: 'savePassed', do: 'save', ability: 'wis', dc: 'cha', gives: ['charmed'], atAsker: true }), ...more]);
  const orcAsks = async (targetTokenIds: string[], extra: Record<string, unknown> = {}) => {
    const { eventId } = await ask('gm', 'combat.request', { kind: 'save', mapId, actorTokenId: 'orc', targetTokenIds, ability: 'wis', dc: 1, spell: { name: 'Charm Person', slotLevel: 1 }, ...extra });
    await until(() => !!last('gm', eventId!), 'the event');
    for (const [who, tokenId] of [['alice', 'pc'], ['bob', 'bob']] as const) if (targetTokenIds.includes(tokenId)) await ask(who, 'combat.save', { eventId, tokenId, choice: 'roll' });
    await settled(eventId!);
    return eventId!;
  };
  const none = (what: string) => expect([what, offersTo('gm').filter((o) => o.reactorTokenId === 'pc')]).toEqual([what, []]);

  it('deals its damage to the asker after the holder\'s own save and one made near it', async () => {
    await automation({ effects: 'auto' });
    await setSheet(aliceId, rebuke());
    const full = await tokenHp('orc');
    await orcAsks(['bob']);
    expect(cardsOf('alice')).toEqual([['pc', 'Brannoc made the save near you.']]);
    expect(offersTo('alice')[0].options!.map((o) => o.name)).toEqual([`${NAME}: Orc`]);
    expect(await use('alice')).toEqual({ ok: true });
    expect(economy('pc')).toMatchObject({ reaction: true });
    // 2d1 and a Charisma modifier of its sheet's.
    const took = full - await tokenHp('orc');
    expect(took).toBeGreaterThan(1);
    changeEconomy(campaignId, 'pc', (e) => ({ ...e, reaction: false }));
    await orcAsks(['pc'], { spell: { name: 'Fireball', slotLevel: 3 } });
    expect(cardsOf('alice').at(-1)).toEqual(['pc', 'You made the save.']);
    expect(await use('alice')).toEqual({ ok: true });
    expect(await tokenHp('orc')).toBe(full - 2 * took);
  });

  it('is not offered for another ability, a failed save, one asked by a friend or by a creature its player is not sent', async () => {
    await setSheet(aliceId, rebuke());
    await orcAsks(['pc'], { ability: 'dex' });
    none('dex');
    await orcAsks(['pc'], { dc: 30 });
    none('failed');
    await orcAsks(['pc'], { actorTokenId: 'dog' });
    none('a friend');
    await setTokens(at('orc', 5, 1, { visible: false }));
    await orcAsks(['pc']);
    none('hidden');
  });

  it('turns a charm back on who tried it, however the save came out, with one save and no second', async () => {
    await automation({ effects: 'auto', playerResults: 'apply' });
    await setTokens(at('orc', 5, 1, { statBlock: { ac: 13, savingThrows: { wis: -40 } } }));
    await setSheet(aliceId, back([{ kind: 'conditionImmunity', conditions: ['charmed'] }]));
    await orcAsks(['pc'], { dc: 30 });
    expect(offersTo('alice')[0].options!.map((o) => o.name)).toEqual([`${NAME}: Orc`]);
    expect(await use('alice')).toEqual({ ok: true });
    await until(() => copies('gm').some((e) => e.feature?.name === NAME && e.targets[0].outcome === 'fail'), 'the save');
    await quiet();
    const [row] = await prisma.activeEffect.findMany({ where: { campaignId, targetTokenId: 'orc' } });
    expect(row.effect).toMatchObject({ name: NAME, modifiers: [{ kind: 'condition', condition: 'charmed' }], duration: { rounds: 10 } });
    expect(row.effect).not.toHaveProperty('hooks');
  });

  it('turns back no fright and no charm of another\'s', async () => {
    await setSheet(aliceId, back());
    await orcAsks(['pc'], { spell: { name: 'Fear', slotLevel: 3 } });
    none('fright');
    await orcAsks(['bob']);
    none('another');
  });
});

describe('damage refused, a blow survived and a spell that spares one', () => {
  const light = (where: object) => prisma.activeEffect.create({ data: { campaignId, ...where, effect: { name: 'Test Light', source: { kind: 'feature', name: 'Test Light' }, inState: { key: 'test-light' }, duration: { rounds: 10 }, modifiers: [] } } });
  const refuses = () => ward([{ ...reaction({ on: 'hit', do: 'none', ends: 'test-light', saves: true }), when: ['state:test-light'] }]);

  it('takes none of a hit\'s damage or of a failed save\'s, and ends its state with it', async () => {
    await automation({ effects: 'auto', attackDamage: 'auto' });
    await setSheet(aliceId, refuses());
    const none = await ask('gm', 'combat.request', orcAttack('pc'));
    await settled(none.eventId!);
    expect(offersTo('alice')).toEqual([]);
    const before = await hpOf(aliceId);
    expect(before).toBeLessThan(300);
    await light({ targetCharacterId: aliceId });
    await light({ targetCharacterId: bobId });
    const { eventId } = await ask('gm', 'combat.request', orcAttack('pc'));
    await until(() => offersTo('alice').length === 1, 'the card');
    expect(await use('alice')).toEqual({ ok: true });
    await settled(eventId!);
    expect(await hpOf(aliceId)).toBe(before);
    expect(economy('pc')).toMatchObject({ reaction: true });
    // The state of another stays.
    expect((await prisma.activeEffect.findMany({ where: { campaignId } })).map((r) => r.targetCharacterId)).toEqual([bobId]);
  });

  it('answers only a blow that the named trait survived', async () => {
    await automation({ effects: 'auto', attackDamage: 'auto' });
    const orcish = (hp: number) => {
      const sheet = ward([reaction({ on: 'damaged', do: 'attack', keptBy: 'Relentless Endurance' })]);
      return { ...sheet, race: 'Half-Orc', hp: { maximum: 300, current: hp, temporary: 0 }, featuresAndTraits: [...sheet.featuresAndTraits, { name: 'Relentless Endurance', uses: { max: 1, used: 0, recharge: 'long' } }] };
    };
    await setTokens(at('orc', 2, 2));
    await setSheet(aliceId, orcish(300));
    await settled((await ask('gm', 'combat.request', orcAttack('pc'))).eventId!);
    await quiet();
    expect(offersTo('alice')).toEqual([]);
    await setSheet(aliceId, orcish(10));
    const { eventId } = await ask('gm', 'combat.request', orcAttack('pc'));
    await until(() => offersTo('alice').length === 1, 'the card');
    expect(await hpOf(aliceId)).toBe(1);
    expect(last('gm', eventId!)!.targets[0].byTraits).toContain('Relentless Endurance');
    expect(await use('alice')).toEqual({ ok: true });
  });

  it('spares its holder alone from a spell its caster fails to hold, by the caster\'s own ability', async () => {
    await automation({ effects: 'auto' });
    const caster = (cha: number) => ({ ac: 13, savingThrows: { cha, int: 40 }, traits: [{ name: 'Spellcasting', description: 'The orc is a 5th-level spellcaster. Its spellcasting ability is Charisma (spell save DC 15, +7 to hit with spell attacks). The orc has the following wizard spells prepared:\n\n3rd level (2 slots): fireball' }] });
    await setSheet(aliceId, ward([reaction({ on: 'castSpell', do: 'save', ability: 'casting', dc: 'int', spares: true })]));
    await setTokens(at('orc', 5, 1, { statBlock: caster(-40) }));
    // Not among its targets: not asked.
    await fireball({ targetTokenIds: ['dog'] });
    await quiet();
    expect(offersTo('alice')).toEqual([]);
    const { eventId } = await fireball({ targetTokenIds: ['pc', 'dog'] });
    await until(() => offersTo('alice').length === 1, 'the card');
    expect(await use('alice')).toEqual({ ok: true });
    await settled(eventId!);
    expect(last('gm', eventId!)!.targets.map((t) => (t.creature as { tokenId: string }).tokenId)).toEqual(['dog']);
    expect(last('gm', eventId!)!.reactions).toMatchObject([{ name: NAME }]);
    expect(last('gm', eventId!)!.reactions![0]).not.toHaveProperty('cancels');
    expect(await hpOf(aliceId)).toBe(300);
    // At its holder alone the whole spell fails.
    changeEconomy(campaignId, 'pc', (e) => ({ ...e, reaction: false }));
    const alone = await fireball({ targetTokenIds: ['pc'] });
    await until(() => offersTo('alice').length === 2, 'the second card');
    expect(await use('alice')).toEqual({ ok: true });
    await settled(alone.eventId!);
    expect(last('gm', alone.eventId!)!.reactions).toMatchObject([{ cancels: true }]);
  });
});

describe('a save asked of the caster, or the spell fails', () => {
  const words = (more: object = {}) => ward([reaction({ on: 'castSpell', do: 'save', ability: 'cha', dc: 'cha', feet: 30, sees: true, alone: true, ...more })]);
  const orcSaves = (cha: number, more: object = {}) => setTokens(at('orc', 5, 1, { statBlock: { ac: 13, savingThrows: { dex: 0, cha } }, ...more }));
  const atAldra = { targetTokenIds: ['pc'] };

  it('lets the spell fail on a failed save, before anything of it is rolled', async () => {
    await setSheet(aliceId, words());
    await orcSaves(-40);
    const { eventId } = await fireball(atAldra);
    await until(() => offersTo('alice').length === 1, 'the card');
    expect(await use('alice')).toEqual({ ok: true });
    await settled(eventId!);
    expect(last('gm', eventId!)!.reactions).toMatchObject([{ name: NAME, cancels: true }]);
    expect(await hpOf(aliceId)).toBe(300);
    expect(economy('pc')).toMatchObject({ reaction: true });
    // The caster's save is the GM's.
    expect(last('alice', eventId!)!.reactions![0]).not.toHaveProperty('rollId');
  });

  it('goes on after a save made', async () => {
    await setSheet(aliceId, words());
    await orcSaves(40);
    const { eventId } = await fireball(atAldra);
    await until(() => offersTo('alice').length === 1, 'the card');
    expect(await use('alice')).toEqual({ ok: true });
    await until(() => !!last('gm', eventId!)?.reactions?.length, 'the save');
    expect(last('gm', eventId!)!.reactions).toMatchObject([{ failed: true }]);
  });

  it('a caster who throws real dice is asked nothing: the app rolls, and the reaction is answered at once', async () => {
    await automation({ effects: 'auto', dice: 'table' });
    // Held by a foe of his: nobody answers an ally's spell.
    await prisma.character.update({ where: { id: aliceId }, data: { npc: true } });
    try {
      await setSheet(aliceId, words());
      await setTokens(at('pc', 1, 1, { controlledBy: null, type: 'npc', disposition: 'hostile' }));
      const { eventId } = await fireball({ ...atAldra, actorTokenId: 'bob' });
      await until(() => offersTo('gm').length === 1, 'the card');
      expect(await use('gm')).toEqual({ ok: true });
      await until(() => !!last('gm', eventId!)?.reactions?.length, 'the save');
      expect(heard.bob.filter(([e]) => e === 'check.prompt')).toEqual([]);
    } finally {
      await prisma.character.update({ where: { id: aliceId }, data: { npc: false } });
    }
  });

  it('is refused before anything is spent where the server rolls no such save', async () => {
    await setSheet(aliceId, words());
    const { eventId } = await fireball(atAldra);
    await until(() => offersTo('alice').length === 1, 'the card');
    expect(await use('alice')).toEqual({ ok: false, error: 'That reaction cannot be taken now' });
    expect(economy('pc')?.reaction ?? false).toBe(false);
    expect(last('gm', eventId!)!.reactions ?? []).toEqual([]);
    expect(await use('alice', undefined, 'skip')).toEqual({ ok: true });
  });

  it('keeps the save of a character some player is not sent from that player', async () => {
    const caster = await prisma.character.create({ data: { userId: ids.alice, campaignId, name: 'Vessa', gameSystem: 'FIFTH_EDITION', npc: false, data: toJson(plain()) } });
    await setSheet(aliceId, words({ sees: undefined }));
    // A character with a sheet everyone reads, behind a wall from Brannoc.
    await setTokens((t) => at('orc', 5, 1, { name: 'Vessa', characterId: caster.id })(at('bob', 15)(t)));
    await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: true, globalIllumination: true, wallSegments: toJson([{ id: 'w', x1: 500, y1: 0, x2: 500, y2: 1000, type: 'wall' }]) } });
    await fireball(atAldra);
    await until(() => offersTo('alice').length === 1, 'the card');
    for (const who of WHO) heard[who] = heard[who].filter(([e]) => e === 'reaction.offer');
    expect(await use('alice')).toEqual({ ok: true });
    await quiet();
    const saves = (who: Who) => heard[who].filter(([e, p]) => e.startsWith('dice.rolled') && (p as { kind?: string }).kind === 'save');
    expect(saves('gm')).toHaveLength(1);
    expect(saves('alice')).toHaveLength(1);
    expect(saves('bob')).toEqual([]);
    expect(JSON.stringify(heard.bob.filter(([e]) => e !== 'initiative.state'))).not.toMatch(/Vessa/);
    await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: false, wallSegments: toJson([]) } });
  });

  it('with `alone` counts neither a spell with an area at one target, nor one ray of several', async () => {
    await setSheet(aliceId, words());
    await orcSaves(0);
    const spell = (name: string, more: object = {}) => ({ campaignId, name, level: 1, school: 'evocation', castingTime: '1 action', range: '60 feet', components: 'V', duration: 'Instantaneous', description: '', ...more });
    await prisma.spellTemplate.createMany({ data: [spell('Test Burst', { area: { shape: 'circle', sizeFt: 20 } }), spell('Test Rays', { projectiles: 3 }), spell('Test Bolt')] });
    try {
      await fireball(atAldra, 1, 'Test Burst');
      for (const name of ['Test Rays', 'Test Unknown Rays']) await orcAttack('pc', { spell: { name, slotLevel: 1 } });
      await quiet();
      expect(offersTo('gm')).toEqual([]);
      await orcAttack('pc', { spell: { name: 'Test Bolt', slotLevel: 1 } });
      await until(() => offersTo('alice').length === 1, 'the card');
    } finally {
      await prisma.spellTemplate.deleteMany({ where: { campaignId } });
    }
  });

  it('with `alone` asks for a spell at the holder and nobody else; never of a caster not seen', async () => {
    await setSheet(aliceId, words());
    for (const extra of [{}, { targetTokenIds: ['pc', 'dog'] }]) {
      await fireball(extra);
      await quiet();
      expect(offersTo('gm')).toEqual([]);
    }
    await orcSaves(0, { visible: false });
    await fireball(atAldra);
    await quiet();
    expect(offersTo('gm')).toEqual([]);
    await orcSaves(0);
    await setSheet(aliceId, words({ alone: undefined }));
    await fireball();
    await until(() => offersTo('alice').length === 1, 'the card');
  });
});

describe('a critical hit made a normal one', () => {
  const calm = (more: object = {}) => ward([reaction({ on: 'allyHit', do: 'normal', feet: 30, self: true, costs: NAME, ...more })], plain(), { entry: { uses: { max: 1, used: 0, recharge: 'long' } } });
  /** The orc beside the paralyzed dog: every hit on it is critical, 2 dice of 1 and 19. */
  beforeEach(async () => {
    await setTokens((t) => at('orc', 2, 2)(t.id === 'dog' ? { ...t, conditions: ['paralyzed'] } : t));
    await setSheet(aliceId, calm());
  });

  it('is asked before the damage is rolled, for another and for oneself, and spends a use', async () => {
    const { eventId } = await orcAttack('dog', { autoCrit: true });
    await until(() => offersTo('alice').length === 1, 'the card');
    expect(last('gm', eventId!)!.targets[0]).toMatchObject({ outcome: 'hit', critical: true });
    expect(last('gm', eventId!)!.damage).toBeUndefined();
    expect(await use('alice')).toEqual({ ok: true });
    await settled(eventId!);
    const event = last('gm', eventId!)!;
    expect(event.targets[0]).toMatchObject({ outcome: 'hit', reactions: [{ name: NAME }], damage: { amount: 20 } });
    expect(event.targets[0]).not.toHaveProperty('critical');
    expect(event.targets[0]).not.toHaveProperty('automatic');
    expect(economy('pc')).toMatchObject({ reaction: true });
    // Its one use is gone.
    clear();
    changeEconomy(campaignId, 'pc', (e) => ({ ...e, reaction: false }));
    const next = await orcAttack('dog', { autoCrit: true });
    await settled(next.eventId!);
    expect(offersTo('gm')).toEqual([]);
    expect(last('gm', next.eventId!)!.targets[0]).toMatchObject({ critical: true, damage: { amount: 21 } });
  });

  it('is not offered for a hit that is no critical one, and a no leaves the critical hit', async () => {
    const plainHit = await orcAttack('dog');
    await settled(plainHit.eventId!);
    expect(offersTo('gm')).toEqual([]);
    const { eventId } = await orcAttack('dog', { autoCrit: true });
    await until(() => offersTo('alice').length === 1, 'the card');
    expect(await use('alice', undefined, 'skip')).toEqual({ ok: true });
    await settled(eventId!);
    expect(last('gm', eventId!)!.targets[0]).toMatchObject({ critical: true, damage: { amount: 21 } });
    expect(economy('pc')?.reaction ?? false).toBe(false);
  });

  it('closes the other card that does no more than that, and nothing of it is spent', async () => {
    await setSheet(bobId, calm());
    const { eventId } = await orcAttack('dog', { autoCrit: true });
    await until(() => offersTo('alice').length === 1 && offersTo('bob').length === 1, 'the cards');
    expect(await use('alice')).toEqual({ ok: true });
    await settled(eventId!);
    expect(heard.bob.filter(([e]) => e === 'reaction.resolved')).toHaveLength(1);
    expect(last('gm', eventId!)!.targets[0].reactions).toHaveLength(1);
    expect(economy('bob')?.reaction ?? false).toBe(false);
  });

  it('stays a normal hit where its target has the d20 rolled again', async () => {
    await setSheet(bobId, calm());
    await setSheet(aliceId, ward([reaction({ on: 'hit', do: 'reroll' })]));
    const twenty = jest.spyOn(Math, 'random').mockReturnValue(0.999);
    try {
      const { eventId } = await orcAttack('pc', {}, '1d20+9');
      await until(() => offersTo('alice').length === 1 && offersTo('bob').length === 1, 'the cards');
      expect(await use('bob')).toEqual({ ok: true });
      expect(await use('alice')).toEqual({ ok: true });
      await settled(eventId!);
      expect(last('gm', eventId!)).toMatchObject({ roll: { face: 20 }, targets: [{ outcome: 'hit', damage: { amount: 20 } }] });
      expect(last('gm', eventId!)!.targets[0]).not.toHaveProperty('critical');
    } finally {
      twenty.mockRestore();
    }
  });

  it('is refused on a card that stays open for something else, before anything is spent', async () => {
    const hooks = [reaction({ on: 'allyHit', do: 'normal', feet: 30, costs: NAME }), reaction({ on: 'allyHit', do: 'ac', amount: 1, feet: 30 })];
    await setSheet(bobId, ward(hooks, plain(), { entry: { uses: { max: 1, used: 0, recharge: 'long' } } }));
    const { eventId } = await orcAttack('dog', { autoCrit: true });
    await until(() => offersTo('alice').length === 1 && offersTo('bob').length === 1, 'the cards');
    const [normal, ac] = offersTo('bob')[0].options!.map((o) => o.key);
    expect(await use('alice')).toEqual({ ok: true });
    expect(await use('bob', normal)).toEqual({ ok: false, error: 'That hit is no critical hit any more' });
    expect(economy('bob')?.reaction ?? false).toBe(false);
    const { data } = await prisma.character.findUniqueOrThrow({ where: { id: bobId } });
    expect((data as unknown as { featuresAndTraits: Array<{ uses: { used: number } }> }).featuresAndTraits[0].uses.used).toBe(0);
    expect(await use('bob', ac)).toEqual({ ok: true });
    await settled(eventId!);
    expect(last('gm', eventId!)!.targets[0]).toMatchObject({ ac: 13, outcome: 'hit', damage: { amount: 20 } });
  });
});

describe('a failed save changed', () => {
  const table = (sheet: object) => ({ ...sheet, dice: 'table' });
  const more = (hook: object, entry: object = {}) => table(ward([reaction({ on: 'saveFailed', do: 'plus', ...hook })], plain(), { entry }));
  const saveOf = async (who: 'alice' | 'bob', answer: object, extra: Record<string, unknown> = {}) => {
    const tokenId = who === 'alice' ? 'pc' : 'bob';
    const { eventId } = await fireball({ dc: 15, targetTokenIds: [tokenId], ...extra });
    await until(() => copies(who).some((e) => e.id === eventId), 'the event');
    expect(await ask(who, 'combat.save', { eventId, tokenId, ...answer })).toMatchObject({ ok: true });
    return eventId!;
  };

  it('is made by what the holder adds, and takes half of the damage then', async () => {
    await setSheet(aliceId, more({ amount: 4 }));
    const id = await saveOf('alice', { choice: 'typed', total: 11 });
    await until(() => offersTo('alice').length === 1, 'the card');
    expect(offersTo('alice')[0]).toMatchObject({ text: "You failed the save against Orc's Fireball.", options: [{ name: NAME }] });
    expect(await use('alice')).toEqual({ ok: true });
    await settled(id);
    expect(last('gm', id)!.targets[0]).toMatchObject({ outcome: 'success', roll: { total: 15 }, damage: { amount: 14, half: true }, reactions: [{ name: NAME }] });
    expect(last('gm', id)!.targets[0].reactions![0]).not.toHaveProperty('failed');
    expect(await hpOf(aliceId)).toBe(286);
    expect(economy('pc')).toMatchObject({ reaction: true });
  });

  it('stays failed where that is not enough, and takes the whole', async () => {
    await setSheet(aliceId, more({ amount: 4 }));
    const id = await saveOf('alice', { choice: 'typed', total: 10 });
    await until(() => offersTo('alice').length === 1, 'the card');
    await use('alice');
    await settled(id);
    expect(last('gm', id)!.targets[0]).toMatchObject({ outcome: 'fail', damage: { amount: 28 }, reactions: [{ name: NAME, failed: true }] });
  });

  it('is asked of a save that harms nobody, and not after one made', async () => {
    await setSheet(aliceId, more({ amount: 4 }));
    const hold = { ability: 'wis', damage: undefined, onSuccess: undefined, spell: { name: 'Hold Person', slotLevel: 2 } };
    await settled(await saveOf('alice', { choice: 'typed', total: 15 }, hold));
    expect(offersTo('alice')).toEqual([]);
    const id = await saveOf('alice', { choice: 'typed', total: 14 }, hold);
    await until(() => offersTo('alice').length === 1, 'the card');
    await use('alice');
    await settled(id);
    expect(last('gm', id)!.targets[0]).toMatchObject({ outcome: 'success' });
    expect(last('gm', id)!.targets[0]).not.toHaveProperty('consequences');
  });

  it('costs a use alone where it is free, and is offered without a reaction left', async () => {
    await setSheet(aliceId, more({ dice: { count: 4, sides: 1 }, free: true, costs: NAME }, { uses: { max: 1, current: 1, recharge: 'long' } }));
    mark('pc', { reaction: true });
    const id = await saveOf('alice', { choice: 'typed', total: 11 });
    await until(() => offersTo('alice').length === 1, 'the card');
    expect(await use('alice')).toEqual({ ok: true });
    await settled(id);
    expect(last('gm', id)!.targets[0]).toMatchObject({ outcome: 'success', roll: { total: 15 } });
    clear();
    await settled(await saveOf('alice', { choice: 'typed', total: 11 }));
    expect(offersTo('alice')).toEqual([]);
  });

  it('is rolled again with the same dice where its total was typed: the new total is typed too, and asked for before anything is spent', async () => {
    const again = { on: 'saveFailed', do: 'reroll', free: true, costs: 'Indomitable' };
    await setSheet(aliceId, table(ward([reaction(again)], plain(), { effect: { name: 'Indomitable', source: { kind: 'feature', name: 'Indomitable' } }, entry: { name: 'Indomitable', uses: { max: 1, used: 0, recharge: 'long' } } })));
    const used = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: aliceId } })).data as unknown as { featuresAndTraits: Array<{ uses: { used: number } }> }).featuresAndTraits[0].uses.used;
    const id = await saveOf('alice', { choice: 'typed', total: 11 });
    await until(() => offersTo('alice').length === 1, 'the card');
    expect(offersTo('alice')[0].options).toEqual([expect.objectContaining({ name: 'Indomitable', typed: true })]);
    expect(await use('alice')).toEqual({ ok: false, error: 'Type the new total of that save' });
    expect(await used()).toBe(0);
    expect(await ask('alice', 'reaction.resolve', { id: offersTo('alice')[0].id, choice: 'use', typed: { total: 15 } })).toEqual({ ok: true });
    await settled(id);
    expect(last('gm', id)!.targets[0]).toMatchObject({ outcome: 'success', roll: { total: 15 }, reactions: [{ name: 'Indomitable' }] });
    expect(await used()).toBe(1);
  });

  it('is rolled again for a creature near the holder where its d20 showed a 1', async () => {
    await setSheet(aliceId, ward([reaction({ on: 'allySaveFailed', do: 'reroll', natural1: true, feet: 30, sees: true })]));
    await setSheet(bobId, table(plain()));
    await settled(await saveOf('bob', { choice: 'typed', total: 3 }, { dc: 40 }));
    expect(offersTo('gm')).toEqual([]);
    const id = await saveOf('bob', { choice: 'typed', total: 3, natural: 1 }, { dc: 40 });
    await until(() => offersTo('alice').length === 1, 'the card');
    expect(offersTo('bob')).toEqual([]);
    expect(offersTo('alice')[0]).toMatchObject({ text: 'The save of Brannoc near you failed.', options: [{ name: NAME }] });
    expect(await use('alice')).toEqual({ ok: true });
    await settled(id);
    const after = last('gm', id)!.targets[0];
    expect(after.roll!.total - after.roll!.face!).toBe(2);
    expect(after).toMatchObject({ outcome: 'fail', reactions: [{ name: NAME, failed: true, by: { tokenId: 'pc' } }] });
    expect(economy('pc')).toMatchObject({ reaction: true });
  });

  it('is refused before anything is spent once another rolled the 1 again', async () => {
    const lucky = ward([reaction({ on: 'allySaveFailed', do: 'reroll', natural1: true, feet: 30, sees: true })]);
    const { id: caelId } = await prisma.character.create({ data: { userId: ids.alice, campaignId, name: 'Cael', gameSystem: 'FIFTH_EDITION', npc: false, data: toJson(lucky) } });
    await setTokens(at('dog', 2, 1, { characterId: caelId, controlledBy: ids.alice, type: 'player', hp: null }));
    await setSheet(aliceId, lucky);
    await setSheet(bobId, table(plain()));
    const id = await saveOf('bob', { choice: 'typed', total: 3, natural: 1 }, { dc: 40 });
    await until(() => offersTo('alice').length === 2, 'the cards');
    const card = (tokenId: string) => offersTo('alice').find((o) => o.reactorTokenId === tokenId)!.id;
    const dice = jest.spyOn(Math, 'random').mockReturnValue(0.5);
    try {
      expect(await ask('alice', 'reaction.resolve', { id: card('pc'), choice: 'use' })).toEqual({ ok: true });
    } finally {
      dice.mockRestore();
    }
    expect(await ask('alice', 'reaction.resolve', { id: card('dog'), choice: 'use' })).toEqual({ ok: false, error: 'That die shows no 1 any more' });
    expect(economy('dog')?.reaction ?? false).toBe(false);
    expect(await ask('alice', 'reaction.resolve', { id: card('dog'), choice: 'skip' })).toEqual({ ok: true });
    await settled(id);
    expect(last('gm', id)!.targets[0].reactions).toHaveLength(1);
  });

  it('is not offered for a 1 on a die the holder\'s player is not sent', async () => {
    const hook = { on: 'allySaveFailed', do: 'reroll', feet: 30, sees: true };
    // The dog is Brannoc's here: its stat block's save is read by his player alone.
    await setTokens(at('dog', 2, 1, { controlledBy: ids.bob, statBlock: { ac: 12, savingThrows: { dex: 2 } } }));
    await setSheet(bobId, table(plain()));
    const fails = async () => {
      const { eventId } = await fireball({ dc: 40 });
      await until(() => copies('bob').some((e) => e.id === eventId), 'the event');
      expect(await ask('bob', 'combat.save', { eventId, tokenId: 'dog', choice: 'typed', total: 3, natural: 1 })).toMatchObject({ ok: true });
      return eventId!;
    };
    await setSheet(aliceId, ward([reaction({ ...hook, natural1: true })]));
    const id = await fails();
    await settled(id);
    expect(offersTo('gm')).toEqual([]);
    expect(last('alice', id)!.targets[0]).toMatchObject({ outcome: 'fail' });
    expect(last('alice', id)!.targets[0]).not.toHaveProperty('roll');
    // Without the 1 as its reason the card says no more than that it failed.
    await setSheet(aliceId, ward([reaction(hook)]));
    const open = await fails();
    await until(() => offersTo('alice').length === 1, 'the card');
    await use('alice', undefined, 'skip');
    await settled(open);
  });

  it('for another creature too costs a use alone where it is free: offered without a reaction left, and open still once that is spent', async () => {
    const free = reaction({ on: 'allySaveFailed', do: 'plus', amount: 4, free: true, feet: 30, sees: true, costs: NAME });
    await setSheet(aliceId, ward([free, reaction({ on: 'hit', do: 'ac', amount: 1 })], plain(), { entry: { uses: { max: 2, used: 0, recharge: 'long' } } }));
    await setSheet(bobId, table(plain()));
    mark('pc', { reaction: true });
    const first = await saveOf('bob', { choice: 'typed', total: 11 });
    await until(() => offersTo('alice').length === 1, 'the card');
    expect(await use('alice')).toEqual({ ok: true });
    await settled(first);
    expect(last('gm', first)!.targets[0]).toMatchObject({ outcome: 'success', roll: { total: 15 } });

    clear();
    mark('pc', { reaction: false });
    const second = await saveOf('bob', { choice: 'typed', total: 11 });
    await until(() => offersTo('alice').length === 1, 'the card');
    const { id } = offersTo('alice')[0];
    const hit = await orcAttack('pc');
    await until(() => offersTo('alice').length === 2, 'the hit\'s card');
    expect(await use('alice')).toEqual({ ok: true });
    await settled(hit.eventId!);
    await quiet();
    expect(economy('pc')).toMatchObject({ reaction: true });
    expect(await ask('alice', 'reaction.resolve', { id, choice: 'use' })).toEqual({ ok: true });
    await settled(second);
    expect(last('gm', second)!.targets[0]).toMatchObject({ outcome: 'success', roll: { total: 15 } });
  });

  it('a free d20 against an attack stays on offer as well once the reaction is spent', async () => {
    await setSheet(aliceId, ward([reaction({ on: 'attacked', do: 'd20', free: true, costs: NAME }), reaction({ on: 'allyHit', do: 'ac', amount: 1, feet: 30 })], plain(), { entry: { uses: { max: 2, used: 0, recharge: 'long' } } }));
    const attack = await orcAttack('pc', {}, '1d20+40');
    await until(() => offersTo('alice').length === 1, 'the card');
    const { id } = offersTo('alice')[0];
    const other = await orcAttack('bob', { actorTokenId: 'knight' });
    await until(() => offersTo('alice').length === 2, 'the other card');
    expect(await use('alice')).toEqual({ ok: true });
    await settled(other.eventId!);
    await quiet();
    expect(await ask('alice', 'reaction.resolve', { id, choice: 'skip' })).toEqual({ ok: true });
    await settled(attack.eventId!);
  });
});

describe('a turn that starts or ends near a creature, and one that comes near', () => {
  const next = () => ask('gm', 'initiative.next', { skipCards: true });
  const haze = (on: string, more: object = {}) => reaction({ on, do: 'save', ability: 'con', dc: 'cha', dice: { count: 1, sides: 4 }, type: 'necrotic', feet: 10, sees: true, ...more });
  const orcSaves = (saves: object, x = 2, y = 2, more: object = {}) => (t: Tok) => at('dog', 9, 9)(at('bob', 9, 1)(at('knight', 15, 15)(at('orc', x, y, { statBlock: { ac: 13, savingThrows: saves }, ...more })(t))));
  const asked = async () => { await until(() => copies('gm').some((e) => e.feature?.name === NAME && ['resolved', 'applied'].includes(e.stage)), 'the save'); await quiet(); return copies('gm').filter((e) => e.feature?.name === NAME).at(-1)!; };

  it('takes damage as its turn starts near the holder, where it fails the save', async () => {
    await setSheet(aliceId, ward([haze('turnStart'), haze('comesNear')]));
    await setTokens(orcSaves({ con: -40 }));
    fight('knight');
    expect(await next()).toMatchObject({ ok: true });
    await until(() => offersTo('alice').length === 1, 'the card');
    expect(offersTo('alice')[0]).toMatchObject({ kind: 'event', text: 'Orc starts its turn near you.', options: [{ name: NAME }] });
    expect(offersTo('bob')).toEqual([]);
    expect(await use('alice')).toEqual({ ok: true });
    expect(await asked()).toMatchObject({ actor: { tokenId: 'pc' }, targets: [{ creature: { tokenId: 'orc' }, outcome: 'fail', damage: { parts: [{ type: 'necrotic' }] } }] });
    expect(economy('pc')).toMatchObject({ reaction: true });
  });

  it('offers a feature\'s stronger one in its state alone', async () => {
    await setSheet(aliceId, ward([haze('turnStart'), haze('turnStart', { dice: { count: 2, sides: 1 } })]));
    await setTokens(orcSaves({ con: -40 }));
    fight('knight');
    await next();
    await until(() => offersTo('alice').length === 1, 'the card');
    expect(offersTo('alice')[0].options).toHaveLength(1);
    await use('alice');
    expect((await asked()).targets[0].damage).toMatchObject({ amount: 2 });
  });

  it('is offered as the creature comes near, not as it moves about there or is pushed', async () => {
    await setSheet(aliceId, ward([haze('comesNear')]));
    await setTokens(orcSaves({ con: -40 }, 3, 1));
    fight('knight');
    move('orc', 2, 1);
    await quiet();
    expect(offersTo('gm')).toEqual([]);
    await setTokens(orcSaves({ con: -40 }, 6, 1));
    move('orc', 3, 1);
    await until(() => offersTo('alice').length === 1, 'the card');
    expect(cardsOf('alice')).toEqual([['pc', 'Orc comes near you.']]);
  });

  it('is not offered for a friend, one too far away or one the player is not sent, and goes as the turn passes', async () => {
    await setSheet(aliceId, ward([haze('turnStart')]));
    for (const change of [orcSaves({}, 5, 1), orcSaves({}, 2, 2, { disposition: 'friendly' }), orcSaves({}, 2, 2, { visible: false })]) {
      await setTokens(change);
      fight('knight');
      await next();
      await quiet();
    }
    expect(offersTo('gm')).toEqual([]);
    await setTokens(orcSaves({}));
    fight('knight');
    await next();
    await until(() => offersTo('alice').length === 1, 'the card');
    // No event waits for it: Next passes without asking for it to be skipped.
    expect(await ask('gm', 'initiative.next', {})).toMatchObject({ ok: true });
    await until(() => heard.alice.some(([e]) => e === 'reaction.resolved'), 'its end');
    expect(await use('alice')).toMatchObject({ ok: false });
    expect(economy('pc')?.reaction).not.toBe(true);
  });

  it('holds who fails as its turn ends, with a save again each turn', async () => {
    await setSheet(aliceId, ward([reaction({ on: 'turnEnd', do: 'save', ability: 'wis', dc: 'cha', gives: ['charmed', 'incapacitated'], stops: true, feet: 30, sees: true })]));
    await automation({ effects: 'auto', playerResults: 'apply' });
    await setTokens(orcSaves({ wis: -40 }));
    await next();
    await until(() => offersTo('alice').length === 1, 'the card');
    expect(cardsOf('alice')).toEqual([['pc', 'Orc ends its turn near you.']]);
    expect(await use('alice')).toEqual({ ok: true });
    await asked();
    const [row] = await prisma.activeEffect.findMany({ where: { campaignId, targetTokenId: 'orc' } });
    expect(row.effect).toMatchObject({ duration: { rounds: 10 }, modifiers: [{ condition: 'charmed' }, { condition: 'incapacitated' }, { kind: 'speedScale', factor: 0 }], hooks: [{ at: 'turnEnd', action: { save: { ability: 'wis', dc: 14 } } }] });
  });

  it('lets a push follow the failed save, of no creature too large', async () => {
    await setSheet(aliceId, ward([reaction({ on: 'turnEnd', do: 'save', ability: 'str', dc: 'cha', move: 30, maxSize: 'Huge', feet: 30, sees: true })]));
    await setTokens(orcSaves({ str: -40 }, 6, 1, { size: { width: 4, height: 4 } }));
    await next();
    await quiet();
    expect(offersTo('gm')).toEqual([]);
    fight();
    await setTokens(orcSaves({ str: -40 }, 6, 1));
    await next();
    await until(() => offersTo('alice').length === 1, 'the card');
    await use('alice');
    const { id } = await asked();
    expect(await ask('alice', 'token.push', { tokenId: 'orc', mapId, fromTokenId: 'pc', feet: 30, direction: 'toward', eventId: id })).toMatchObject({ ok: true });
    const orc = ((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens as unknown as Tok[]).find((t) => t.id === 'orc')!;
    expect(orc.position).toEqual({ x: 2, y: 1 });
  });

  it('lets the holder move once without an opportunity attack', async () => {
    await setSheet(aliceId, ward([reaction({ on: 'turnEnd', do: 'move', feet: 5, sees: true })]));
    await setTokens(orcSaves({}));
    await next();
    await until(() => offersTo('alice').length === 1, 'the card');
    expect(offersTo('alice')[0].options).toEqual([expect.objectContaining({ name: `${NAME}: move up to half your speed` })]);
    expect(await use('alice')).toEqual({ ok: true });
    clear();
    move('pc', 1, 7);
    await quiet();
    expect(offersTo('gm')).toEqual([]);
    move('pc', 1, 2);
    await quiet();
    move('pc', 1, 7);
    await until(() => offersTo('gm').length === 1, "the orc's card");
  });
});

describe('an attack made on another creature before its roll', () => {
  const cover = ward([reaction({ on: 'attacked', do: 'divert', to: 'cover' })]);
  const charm = ward([reaction({ on: 'attacked', do: 'divert', to: 'nearest', ability: 'wis', dc: 'cha', immuneTo: 'charmed', oncePerTarget: 'long', feet: 30, sees: true })]);
  const orcWis = (wis: number, more: object = {}) => setTokens(at('orc', 5, 1, { statBlock: { ac: 13, savingThrows: { wis }, ...more } }));
  const bite = { weapon: { name: 'Greataxe' }, weaponAttack: { range: 5 } };
  const marks = () => prisma.activeEffect.findMany({ where: { campaignId, targetTokenId: 'orc' } });

  it('goes to a creature beside the holder that gives it cover, and to no other', async () => {
    await setSheet(aliceId, cover);
    const { eventId } = await orcAttack('pc', { cover: 'half' });
    await until(() => offersTo('alice').length === 1, 'the card');
    // Brannoc stands in the line too, ten feet away.
    expect(offersTo('alice')[0]).toMatchObject({ text: 'Orc attacks you.', options: [{ name: `${NAME} onto Mastiff` }] });
    expect(await use('alice')).toEqual({ ok: true });
    await settled(eventId!);
    expect(last('gm', eventId!)!.targets).toMatchObject([{ creature: { tokenId: 'dog' }, ac: 12, outcome: 'hit', reactions: [{ name: NAME, by: { tokenId: 'pc' } }], damage: { amount: 20 } }]);
    expect(last('gm', eventId!)!.targets[0].cover).toBeUndefined();
    expect([await hpOf(aliceId), await dogHp()]).toEqual([300, 180]);
    expect(economy('pc')).toMatchObject({ reaction: true });
  });

  it('is not offered where nobody beside the holder gives it cover, or one it is not sent', async () => {
    await setSheet(aliceId, cover);
    for (const change of [at('dog', 1, 2), at('dog', 2, 1, { visible: false })]) {
      await setTokens(change);
      const { eventId } = await orcAttack('pc');
      await settled(eventId!);
    }
    expect(offersTo('alice')).toEqual([]);
  });

  it('asks the new target what it can do, and turns no second time', async () => {
    await setSheet(aliceId, cover);
    await setSheet(bobId, ward([reaction({ on: 'attacked', do: 'divert', to: 'cover' }), reaction({ on: 'attacked', do: 'disadvantage' })]));
    await setTokens((t) => at('bob', 2, 1)(at('dog', 3, 1)(t)));
    const { eventId } = await orcAttack('pc');
    await until(() => offersTo('alice').length === 1, 'the card');
    expect(offersTo('alice')[0].options!.map((o) => o.name)).toEqual([`${NAME} onto Brannoc`]);
    expect(await use('alice')).toEqual({ ok: true });
    await until(() => offersTo('bob').length === 1, 'his card');
    expect(offersTo('bob')[0].options!.map((o) => o.name)).toEqual([expect.stringContaining('disadvantage')]);
    expect(await use('bob')).toEqual({ ok: true });
    await settled(eventId!);
    expect(last('gm', eventId!)!.targets).toMatchObject([{ creature: { tokenId: 'bob' }, outcome: 'hit', reactions: [{ by: { tokenId: 'pc' } }, { by: { tokenId: 'bob' }, disadvantage: true }] }]);
    expect([await hpOf(aliceId), await hpOf(bobId)]).toEqual([300, 280]);
  });

  it('goes to the creature nearest to an attacker that fails its save', async () => {
    await setSheet(aliceId, charm);
    await orcWis(-40);
    const { eventId } = await orcAttack('pc');
    await until(() => offersTo('alice').length === 1, 'the card');
    expect(offersTo('alice')[0].options!.map((o) => o.name)).toEqual([NAME]);
    expect(await use('alice')).toEqual({ ok: true });
    await settled(eventId!);
    expect(last('gm', eventId!)!.targets).toMatchObject([{ creature: { tokenId: 'knight' }, ac: 18, outcome: 'hit' }]);
    expect(await hpOf(aliceId)).toBe(300);
    expect(await marks()).toEqual([]);
  });

  it('an attacker who throws real dice is asked nothing either', async () => {
    await automation({ effects: 'auto', dice: 'table' });
    await setSheet(aliceId, charm);
    const { eventId } = await orcAttack('pc', { actorTokenId: 'bob' });
    await until(() => offersTo('alice').length === 1, 'the card');
    expect(await use('alice')).toEqual({ ok: true });
    await until(() => !!last('gm', eventId!)?.targets[0].reactions?.length || last('gm', eventId!)?.stage === 'applied', 'the save');
    expect(heard.bob.filter(([e]) => e === 'check.prompt')).toEqual([]);
  });

  it('goes on after a save made, or by one that cannot be charmed, and is not offered against that attacker again', async () => {
    await setSheet(aliceId, charm);
    for (const change of [() => orcWis(40), () => orcWis(-40, { conditionImmunities: 'charmed' })]) {
      await change();
      await prisma.activeEffect.deleteMany({ where: { campaignId } });
      clear();
      changeEconomy(campaignId, 'pc', (e) => ({ ...e, reaction: false }));
      const before = await hpOf(aliceId);
      const { eventId } = await orcAttack('pc');
      await until(() => offersTo('alice').length === 1, 'the card');
      expect(await use('alice')).toEqual({ ok: true });
      await settled(eventId!);
      expect(last('alice', eventId!)!.targets).toMatchObject([{ creature: { tokenId: 'pc' }, outcome: 'hit', reactions: [{ name: NAME, failed: true }] }]);
      // Its player is told neither how it saved nor that it could not fail.
      expect(last('alice', eventId!)!.targets[0].reactions![0]).not.toHaveProperty('rollId');
      expect(await hpOf(aliceId)).toBe(before - 20);
      expect(await marks()).toMatchObject([{ hidden: true }]);
    }
    changeEconomy(campaignId, 'pc', (e) => ({ ...e, reaction: false }));
    const { eventId } = await orcAttack('pc');
    await settled(eventId!);
    expect(offersTo('alice')).toHaveLength(1);
  });

  it('finds no other creature within a melee attack\'s reach', async () => {
    await setSheet(aliceId, charm);
    await setTokens((t) => at('dog', 5, 5)(at('orc', 1, 2)(t)));
    const { eventId } = await orcAttack('pc', bite);
    await settled(eventId!);
    expect(offersTo('alice')).toEqual([]);
  });
});

describe('a hit turned on another creature', () => {
  const veil = ward([reaction({ on: 'allyHit', do: 'elsewhere', feet: 30, self: true })]);
  const pick = (who: Who, name: string) => offersTo(who).at(-1)!.options!.find((o) => o.name.includes(`onto ${name}`))!.key;
  beforeEach(async () => { await setSheet(aliceId, veil); });

  it('takes the same roll to the one picked, which is hurt in its place', async () => {
    const { eventId } = await orcAttack('pc');
    await until(() => offersTo('alice').length === 1, 'the card');
    // Neither the attacker nor the one hit.
    expect(offersTo('alice')[0].options!.map((o) => o.name)).toEqual([`${NAME} onto Brannoc`, `${NAME} onto Mastiff`, `${NAME} onto Knight`]);
    expect(await use('alice', pick('alice', 'Mastiff'))).toEqual({ ok: true });
    await settled(eventId!);
    expect(last('gm', eventId!)!.targets).toMatchObject([{ creature: { tokenId: 'dog' }, ac: 12, outcome: 'hit', reactions: [{ name: NAME, by: { tokenId: 'pc' } }], damage: { amount: 20 } }]);
    expect([await hpOf(aliceId), await dogHp()]).toEqual([300, 180]);
    expect(economy('pc')).toMatchObject({ reaction: true });
  });

  it('names none the attacker\'s player is not sent, nor one on another layer', async () => {
    const named = async () => {
      clear();
      fight();
      const { eventId } = await orcAttack('pc');
      await until(() => offersTo('gm').length === 1, 'the card');
      const names = offersTo('gm')[0].options!.map((o) => o.name);
      await use('gm', undefined, 'skip');
      await settled(eventId!);
      return names;
    };
    // Fog over the dog's column: it is sent to Aldra's player alone, whose it is.
    await prisma.map.update({ where: { id: mapId }, data: { fogEnabled: true, fogData: toJson({ fogCols: 20, fogRows: 20, cellPx: 50, revealed: Array.from({ length: 400 }, (_, i) => i % 20 !== 2) }) } });
    try {
      const played = (by: string | null) => setTokens((t) => at('dog', 2, 1, { controlledBy: ids.alice })(at('orc', 5, 1, { controlledBy: by })(t)));
      await played(null);
      expect(await named()).toEqual([`${NAME} onto Brannoc`, `${NAME} onto Mastiff`, `${NAME} onto Knight`]);
      await played(ids.bob);
      expect(await named()).toEqual([`${NAME} onto Brannoc`, `${NAME} onto Knight`]);
    } finally {
      await prisma.map.update({ where: { id: mapId }, data: { fogEnabled: false } });
    }
    // The DM alone answers here, and sees both layers.
    await setTokens((t) => at('pc', 1, 1, { controlledBy: null })(at('knight', 4, 1, { layer: 'spirit' })(t)));
    expect(await named()).toEqual([`${NAME} onto Brannoc`, `${NAME} onto Mastiff`]);
  });

  it('stays the normal hit a reaction made of a critical one, whoever is hit then', async () => {
    await setSheet(bobId, ward([reaction({ on: 'allyHit', do: 'normal', feet: 30 })]));
    const hit = async () => {
      const twenty = jest.spyOn(Math, 'random').mockReturnValue(0.999);
      try {
        return (await orcAttack('dog', {}, '1d20+9')).eventId!;
      } finally {
        twenty.mockRestore();
      }
    };
    const eventId = await hit();
    await until(() => offersTo('alice').length === 1 && offersTo('bob').length === 1, 'the cards');
    expect(await use('bob')).toEqual({ ok: true });
    expect(await use('alice', pick('alice', 'Knight'))).toEqual({ ok: true });
    await settled(eventId);
    expect(last('gm', eventId)!.targets).toMatchObject([{ creature: { tokenId: 'knight' }, outcome: 'hit', damage: { amount: 20 } }]);
    expect(last('gm', eventId)!.targets[0]).not.toHaveProperty('critical');
    for (const who of ['alice', 'bob'] as const) expect(JSON.stringify(copies(who, eventId))).not.toContain('"normal":');
    // Without that reaction the natural 20 is critical on the knight too.
    clear();
    fight();
    const other = await hit();
    await until(() => offersTo('alice').length === 1 && offersTo('bob').length === 1, 'the cards');
    expect(await use('bob', undefined, 'skip')).toEqual({ ok: true });
    expect(await use('alice', pick('alice', 'Knight'))).toEqual({ ok: true });
    await settled(other);
    expect(last('gm', other)!.targets[0]).toMatchObject({ critical: true });
  });

  it('misses an Armor Class it does not reach', async () => {
    const { eventId } = await orcAttack('pc', {}, '1d1+15');
    await until(() => offersTo('alice').length === 1, 'the card');
    expect(await use('alice', pick('alice', 'Knight'))).toEqual({ ok: true });
    await settled(eventId!);
    expect(last('gm', eventId!)!.targets).toMatchObject([{ creature: { tokenId: 'knight' }, ac: 18, outcome: 'miss' }]);
    expect(last('gm', eventId!)!.targets[0].damage).toBeUndefined();
    expect(await hpOf(aliceId)).toBe(300);
  });

  it('asks the one hit now what it can do, and closes the other cards of the first', async () => {
    // Brannoc is hit; he and Aldra both have an answer. Aldra turns the hit on the knight, which parries.
    await setSheet(bobId, ward([reaction({ on: 'hit', do: 'ac', amount: 5 })]));
    await setTokens(at('orc', 3, 2));
    const { eventId } = await orcAttack('bob', { weapon: { name: 'Greataxe' }, weaponAttack: { range: 5 } }, '1d1+18');
    await until(() => offersTo('alice').length === 1 && offersTo('bob').length === 1, 'the cards');
    expect(await use('alice', pick('alice', 'Knight'))).toEqual({ ok: true });
    await until(() => offersTo('gm').some((o) => o.reactorTokenId === 'knight'), 'the knight\'s card');
    expect(await use('bob')).toMatchObject({ ok: false });
    expect(offersTo('alice').some((o) => o.reactorTokenId === 'knight')).toBe(false);
    expect(await use('gm')).toEqual({ ok: true });
    await settled(eventId!);
    expect(last('gm', eventId!)!.targets).toMatchObject([{ creature: { tokenId: 'knight' }, ac: 20, outcome: 'miss' }]);
    expect(economy('bob')?.reaction ?? false).toBe(false);
  });

  it('names no creature its player is not sent, and refuses one that is gone', async () => {
    await setTokens(at('knight', 4, 1, { visible: false }));
    const { eventId } = await orcAttack('bob');
    await until(() => offersTo('alice').length === 1, 'the card');
    expect(offersTo('alice')[0].options!.map((o) => o.name)).toEqual([`${NAME} onto Mastiff`]);
    const option = pick('alice', 'Mastiff');
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().filter((t) => t.id !== 'dog')) } });
    expect(await use('alice', option)).toMatchObject({ ok: false });
    expect(economy('pc')?.reaction ?? false).toBe(false);
    expect(await use('alice', undefined, 'skip')).toEqual({ ok: true });
    await settled(eventId!);
    expect(await hpOf(bobId)).toBe(280);
  });
});
