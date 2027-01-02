/**
 * What an attack or a cast takes of the turn, over real sockets (services/combatCosts.ts, turnCosts.ts, frenzy.ts): the
 * action, Extra Attack and Multiattack counted, bonus attacks, Haste, Action Surge, rays, prepared spells, the three modes
 * of `automation.standardActions`, giving back, Help and Frenzy.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { toJson } from '../../utils/prisma-json';
import { emitCharacterUpdated } from '../utils';
import { clearState, getState, setState, type CombatantEntry, type TurnEconomy } from '../initiativeState';
import { changeEconomy, HELPED_AGAINST } from '../../services/turnEconomy';
import { giveBack } from '../../services/turnCosts';
import * as combatCosts from '../../services/combatCosts';
import { prepareSpell } from '../../utils/rules/classSpells';

jest.setTimeout(30000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string, playerId: string, otherId: string, campaignId: string, mapId: string, charId: string;
let gm: ClientSocket, player: ClientSocket, other: ClientSocket;
const orders: Record<'gm' | 'player' | 'other', Array<{ combatants: Array<{ tokenId: string; economy: TurnEconomy }> }>> = { gm: [], player: [], other: [] };
const hooks: Array<{ to: string; text: string }> = [];

type Extra = Record<string, unknown>;
type Answer = { ok: boolean; error?: string; id?: string; eventId?: string; groupId?: string | null; warning?: string; economy?: TurnEconomy };
const call = async (socket: ClientSocket, event: string, payload: unknown): Promise<Answer> => {
  const answer = await socket.timeout(10000).emitWithAck(event, payload) as Answer;
  if (!answer.error?.startsWith('Too many')) return answer;
  await new Promise((r) => setTimeout(r, 1000));
  return call(socket, event, payload);
};
async function until<T>(read: () => Promise<T> | T, ok: (value: T) => boolean): Promise<T> {
  for (let i = 0; ; i++) {
    const value = await read();
    if (ok(value) || i > 60) return value;
    await new Promise((r) => setTimeout(r, 50));
  }
}

const classes = (name: string, level: number, extra: Extra = {}) => ({ level, classes: [{ name, level, ...extra }] });
const score = (n: number) => ({ score: n, modifier: Math.floor((n - 10) / 2) });
const sheet = (extra: Extra = {}) => ({
  characterName: 'Brann', race: 'Human', proficiencyBonus: 3, hp: { current: 40, maximum: 40, temporary: 0 },
  stats: { strength: score(16), dexterity: score(14), constitution: score(14), intelligence: score(16), wisdom: score(12), charisma: score(14) },
  ...classes('Fighter', 5), ...extra,
});
const setSheet = (extra: Extra) => prisma.character.update({ where: { id: charId }, data: { data: toJson(sheet(extra)) } });
const automation = (standardActions: string, more: Extra = {}) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: toJson({ standardActions, ...more }) } });

const TROLL = {
  creatureType: 'Large giant', ac: 10,
  actions: [
    { name: 'Multiattack', description: 'The troll makes three attacks: one with its bite and two with its claws.' },
    { name: 'Bite', description: 'Melee Weapon Attack: +7 to hit, reach 5 ft., one target. Hit: the target must make a DC 11 Constitution saving throw.' }, { name: 'Roar', description: 'Each creature within 30 feet must make a DC 11 Wisdom saving throw.' }, { name: 'Claw', description: 'Melee Weapon Attack: +7 to hit' },
  ],
  legendaryActions: [{ name: 'Tail Attack', description: 'The creature makes a tail attack.' }],
};
const tok = (id: string, x: number, extra: Extra = {}) => ({
  id, name: id, imageUrl: '', position: { x, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
  conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', disposition: 'hostile', hp: { current: 900, max: 900, temp: 0 }, ...extra,
});
const place = (changes: Record<string, Extra> = {}) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([
  tok('brann', 1, { controlledBy: playerId, type: 'player', disposition: null, characterId: charId, hp: null, ...changes.brann }),
  tok('troll', 2, { statBlock: TROLL, ...changes.troll }),
  tok('mira', 3, { disposition: 'friendly', controlledBy: otherId, statBlock: { ac: 10 }, ...changes.mira }),
]) } });
const combatant = (tokenId: string): CombatantEntry => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: 'npc', disposition: null, characterId: null });
/** A new fight, or none, with `current` acting. */
function fight(current = 'brann', active = true): void {
  setState(campaignId, { active, round: 1, currentTokenId: active ? current : null, combatants: ['brann', 'troll', 'mira'].map(combatant), turnId: randomUUID() });
}
const economy = (id = 'brann') => getState(campaignId).combatants.find((c) => c.tokenId === id)?.economy;

const LIGHT = { range: 5, properties: ['Light', 'Finesse'] };
const swing = (extra: Extra = {}, socket = player) =>
  call(socket, 'combat.request', { kind: 'attack', mapId, actorTokenId: 'brann', targetTokenId: 'troll', roll: { expression: '1d20+5' }, weapon: { name: 'Longsword' }, weaponAttack: { range: 5, properties: ['Versatile'] }, ...extra });
const claw = (extra: Extra = {}, socket = gm) => swing({ actorTokenId: 'troll', targetTokenId: 'brann', weapon: { name: 'Claw' }, ...extra }, socket);
const castSpell = (name: string, extra: Extra = {}, socket = player) =>
  call(socket, 'combat.request', { kind: 'cast', mapId, actorTokenId: 'brann', targetTokenIds: [], spell: { name: `${name} ${runId}`, slotLevel: 1 }, ...extra });
const ray = (extra: Extra = {}) => swing({ weapon: undefined, weaponAttack: undefined, spell: { name: `Rays ${runId}`, slotLevel: 2 }, ...extra });
const TOO_MANY = 'The attacks of this turn are used';

beforeAll(async () => {
  const users = await Promise.all(['gm', 'p', 'o'].map((name) =>
    prisma.user.create({ data: { email: `costs-${name}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `Costs ${name}` } })));
  [gmId, playerId, otherId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Costs ${runId}`, ownerId: gmId, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
  charId = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Brann', gameSystem: 'FIFTH_EDITION', data: toJson(sheet()) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: playerId, campaignId, role: 'PLAYER', characterIds: [charId] },
    { userId: otherId, campaignId, role: 'PLAYER', characterIds: [] },
  ] });
  const spell = (name: string, level: number, castingTime: string, extra: Extra = {}) => ({ campaignId, name: `${name} ${runId}`, level, castingTime, classes: ['Wizard'], ...extra });
  await prisma.spellTemplate.createMany({ data: [
    spell('Bolt', 0, '1 action'), spell('Spark', 0, '1 action', { school: 'Evocation' }), spell('Blast', 1, '1 action'), spell('Step', 1, '1 bonus action'), spell('Ward', 1, '1 reaction, which you take when you are hit'),
    spell('Rays', 2, '1 action', { projectiles: 3, projectilesPerSlot: 1 }), spell('Omen', 1, '1 minute', { ritual: true }),
  ] });
  mapId = (await prisma.map.create({ data: {
    campaignId, name: 'Pit', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 10, gridSize: 50, fogEnabled: false, annotations: [], tokens: toJson([]),
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  const connect = async (who: 'gm' | 'player' | 'other', id: string) => {
    const socket = await server.connectAndAuth(await server.loginAs(id), campaignId);
    socket.on('initiative.state', (state) => { orders[who].push(state); });
    socket.on('effect.hook', ({ text }: { text: string }) => { hooks.push({ to: who, text }); });
    return socket;
  };
  gm = await connect('gm', gmId);
  player = await connect('player', playerId);
  other = await connect('other', otherId);
});

beforeEach(async () => {
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await automation('auto');
  await setSheet({});
  await place();
  clearState(campaignId);
  fight();
  for (const list of Object.values(orders)) list.length = 0;
  hooks.length = 0;
});

afterAll(async () => {
  for (const s of [gm, player, other]) s?.disconnect();
  await server?.close();
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.spellTemplate.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.creatureTemplate.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId, otherId] } } });
});

/** A sheet entry with one effect of these modifiers. */
const featureOf = (name: string, ...modifiers: Extra[]): Extra => ({ featuresAndTraits: [{ name, effects: [{ name, source: { kind: 'feature', name }, modifiers }] }] });

describe('a net after another weapon in the same Attack action', () => {
  const net = (extra: Extra = {}, socket = player) => swing({ weapon: { name: 'Net' }, weaponAttack: { range: 5, properties: ['Thrown'] }, ...extra }, socket);
  const ALONE = 'With a net you make only one attack with the action, and another was made with it';

  it('is refused for a player with the way to go on, and tells the DM', async () => {
    expect(await swing()).toMatchObject({ ok: true });
    expect(await net()).toEqual({ ok: false, error: ALONE, anyway: true });
    expect(economy()).toMatchObject({ attacks: { left: 1, of: 2 } });
    expect(await net({ anyway: true })).toMatchObject({ ok: true, warning: expect.stringContaining(ALONE) });
    // `anyway` opens nothing else.
    expect(await swing({ anyway: true })).toMatchObject({ ok: false, error: TOO_MANY });
    fight();
    await swing({}, gm);
    expect(await net({}, gm)).toMatchObject({ ok: true, warning: expect.stringContaining(ALONE) });
  });
});

describe('a weapon with the loading property', () => {
  const bolt = (extra: Extra = {}, socket = player) => swing({ weapon: { name: 'Light Crossbow' }, weaponAttack: { range: 80, properties: ['Ammunition', 'Loading', 'Two-handed'] }, ...extra }, socket);
  const LOADED = 'A weapon with the loading property makes one shot an action, whatever the number of attacks';

  it('shoots once with the Attack action, which keeps its other attacks for another weapon; the DM is told', async () => {
    expect(await bolt()).toMatchObject({ ok: true });
    expect(await bolt()).toEqual({ ok: false, error: LOADED });
    // Refused: nothing taken.
    expect(economy()).toMatchObject({ attacks: { left: 1, of: 2 }, counted: [expect.anything()] });
    expect(await swing()).toMatchObject({ ok: true });
    fight();
    await bolt({}, gm);
    expect(await bolt({}, gm)).toMatchObject({ ok: true, warning: expect.stringContaining(LOADED) });
  });

  it('shoots with every attack where a feature sets the property aside for crossbows, and for them alone', async () => {
    await setSheet({ featuresAndTraits: [{ name: 'Test Quick Loader', effects: [{ name: 'Test Quick Loader', source: { kind: 'feature', name: 'Test Quick Loader' }, modifiers: [{ kind: 'attackIgnore', on: 'ranged', ignore: 'crossbowLoading' }] }] }] });
    expect(await bolt()).toMatchObject({ ok: true });
    expect(await bolt()).toMatchObject({ ok: true });
    fight();
    const dart = { weapon: { name: 'Blowgun' }, weaponAttack: { range: 25, properties: ['Ammunition', 'Loading'] } };
    expect(await bolt(dart)).toMatchObject({ ok: true });
    expect(await bolt(dart)).toEqual({ ok: false, error: LOADED });
  });

  it('shoots with every attack where a feature sets it aside for firearms, and for them alone', async () => {
    await setSheet(featureOf('Test Gun Hand', { kind: 'attackIgnore', on: 'ranged', ignore: 'firearmLoading' }));
    const gun = { weapon: { name: 'Musket' }, weaponAttack: { range: 40, properties: ['Ammunition', 'Loading', 'Two-handed'] } };
    expect(await bolt(gun)).toMatchObject({ ok: true });
    expect(await bolt(gun)).toMatchObject({ ok: true });
    for (const other of [{}, { weapon: { name: 'Blowgun' } }]) {
      fight();
      expect(await bolt(other)).toMatchObject({ ok: true });
      expect(await bolt(other)).toEqual({ ok: false, error: LOADED });
    }
  });

  it('is warned of in suggest, and not looked at by hand', async () => {
    // With bolts: a shot with none left is warned of too (Ammunition and charges).
    await setSheet({ inventory: [{ name: 'Crossbow bolts', quantity: 20 }] });
    await automation('suggest');
    await bolt();
    expect(await bolt()).toMatchObject({ ok: true, warning: LOADED });
    await automation('manual');
    fight();
    await bolt();
    expect((await bolt()).warning).toBeUndefined();
  });

  it('shoots again with Haste\'s action and with Action Surge\'s, and once with each of two such weapons', async () => {
    await setSheet({ activeEffects: [{ name: 'Haste' }] });
    expect((await bolt()).ok).toBe(true);
    expect((await bolt()).ok).toBe(true);
    expect(economy()).toMatchObject({ hasteUsed: true, attacks: { left: 1, of: 2 } });
    expect(await bolt()).toEqual({ ok: false, error: LOADED });
    await setSheet({});
    fight();
    await bolt();
    setState(campaignId, { ...getState(campaignId), combatants: getState(campaignId).combatants.map((c) => (c.tokenId === 'brann' ? { ...c, economy: { ...c.economy!, action: false, surged: true } } : c)) });
    const second = await bolt();
    // Taken back, the first action's attack is still there, and the shot of the free one.
    changeEconomy(campaignId, 'brann', (e) => giveBack(e, second.eventId!));
    expect(economy()).toMatchObject({ action: false, attacks: { left: 1, of: 2 } });
    expect((await bolt()).ok).toBe(true);
    expect(await bolt()).toEqual({ ok: false, error: LOADED });
    // What both actions have left: one attack each.
    for (let i = 0; i < 2; i++) expect((await swing()).ok).toBe(true);
    expect((await swing()).ok).toBe(false);
    await setSheet({ inventory: [{ name: 'Light Crossbow', quantity: 2 }] });
    fight();
    for (let i = 0; i < 2; i++) expect((await bolt()).ok).toBe(true);
  });

  it('does not bind what a stat block\'s Multiattack says', async () => {
    const actions = [{ name: 'Multiattack', description: 'The scout makes two light crossbow attacks.' }, { name: 'Light Crossbow', description: 'Ranged Weapon Attack: +5 to hit' }];
    await place({ mira: { statBlock: { ac: 10, actions } } });
    fight('mira');
    for (let i = 0; i < 2; i++) expect(await bolt({ actorTokenId: 'mira' }, other)).toMatchObject({ ok: true });
  });
});

describe('the Attack action', () => {
  it('has no part in a feature\'s attack that takes the whole action', async () => {
    await setSheet(featureOf('Test Grasp', { kind: 'attack', attack: { name: 'Test Grasp', abilities: ['str'], die: { count: 1, sides: 10 }, damageType: 'necrotic', wholeAction: true } }));
    const grasp = () => swing({ weapon: { name: 'Test Grasp' }, weaponAttack: { range: 5, properties: [] } });
    expect(await grasp()).toMatchObject({ ok: true });
    expect(await grasp()).toEqual({ ok: false, error: 'The action is used this turn' });
    expect((await swing()).ok).toBe(false);
    fight();
    expect(await swing()).toMatchObject({ ok: true });
    expect((await grasp()).ok).toBe(false);
  });

  it.each([[5, 2], [11, 3], [20, 4]])('of a fighter of level %i gives %i attacks, and auto refuses one more', async (level, count) => {
    await setSheet(classes('Fighter', level));
    for (let left = count - 1; left >= 0; left--) {
      expect(await swing()).toMatchObject({ ok: true });
      expect(economy()).toMatchObject({ action: true, bonus: false, attacks: { left, of: count } });
    }
    const events = await prisma.combatEvent.count({ where: { campaignId } });
    expect(await swing()).toEqual({ ok: false, error: TOO_MANY });
    // Refused: nothing taken, nothing stored.
    expect(economy()!.counted).toHaveLength(count);
    expect(await prisma.combatEvent.count({ where: { campaignId } })).toBe(events);
  });

  it('is sent to the token\'s player and the DM, and to nobody else', async () => {
    expect((await swing()).ok).toBe(true);
    const of = async (who: keyof typeof orders) => (await until(() => orders[who].at(-1)?.combatants.find((c) => c.tokenId === 'brann')?.economy, (e) => e?.action === true))!;
    expect((await of('gm')).attacks).toEqual({ left: 1, of: 2 });
    expect((await of('player')).attacks).toEqual({ left: 1, of: 2 });
    expect(Object.keys(await of('other')).filter((k) => ['attacks', 'bonusAttacks', 'hasteUsed', 'surged', 'counted'].includes(k))).toEqual([]);
  });

  it('is only warned about in suggest, not touched by hand, and never refused to the DM', async () => {
    await setSheet(classes('Fighter', 1));
    await automation('suggest');
    expect((await swing()).warning).toBeUndefined();
    expect(await swing()).toMatchObject({ ok: true, warning: TOO_MANY });
    await automation('auto');
    expect(await swing({}, gm)).toMatchObject({ ok: true, warning: TOO_MANY });
    fight();
    await automation('manual');
    for (let i = 0; i < 2; i++) expect((await swing()).warning).toBeUndefined();
    expect(economy()).toBeUndefined();
  });

  it('keeps the slot in suggest where the player says so', async () => {
    await automation('suggest');
    expect((await swing({ spend: false })).ok).toBe(true);
    expect(economy()).toMatchObject({ action: false });
  });

  it('counts nothing outside a fight, nor off the creature\'s own turn', async () => {
    fight('brann', false);
    for (let i = 0; i < 3; i++) expect((await swing()).ok).toBe(true);
    expect(economy()).toBeUndefined();
    fight('troll');
    for (let i = 0; i < 3; i++) expect((await swing()).ok).toBe(true);
    expect(economy()).toBeUndefined();
  });

  it('is not touched by an opportunity attack, which takes the reaction', async () => {
    await automation('auto', { opportunityAttacks: 'manual' });
    expect((await swing({ reaction: true })).ok).toBe(true);
    expect(economy()).toMatchObject({ action: false, reaction: true });
    expect(economy()!.attacks).toBeUndefined();
  });

  it('counts a request sent twice with one id once, also at the same moment', async () => {
    const requestId = randomUUID();
    const [a, b] = await Promise.all([swing({ requestId }), swing({ requestId })]);
    expect(a.ok).toBe(true);
    expect(b).toEqual({ ...a, repeated: true });
    expect(await swing({ requestId })).toEqual({ ...a, repeated: true });
    expect(economy()).toMatchObject({ attacks: { left: 1, of: 2 } });
  });

  it('takes nothing for a request refused for another reason, and gives back what is undone once', async () => {
    expect((await swing({ roll: { expression: '1d20+' } })).ok).toBe(false);
    expect(economy()).toBeUndefined();
    const { eventId } = await swing();
    const undo = () => call(player, 'economy.set', { tokenId: 'brann', patch: { undo: { event: eventId } } });
    expect(await undo()).toMatchObject({ ok: true, economy: { action: false } });
    expect(economy()!.attacks).toBeUndefined();
    expect((await undo()).ok).toBe(false);
  });

  it('comes again with Action Surge, for a fighter, once a turn', async () => {
    const surge = (socket = player) => call(socket, 'economy.use', { tokenId: 'brann', action: 'actionSurge' });
    // Before the action is used nothing is spent: refused in auto, told in suggest and to the DM.
    const early = 'The action is not used yet: nothing was spent';
    expect(await surge()).toMatchObject({ ok: false, error: early });
    expect(await surge(gm)).toMatchObject({ ok: true, warning: early, spent: false });
    await automation('suggest');
    expect(await surge()).toMatchObject({ ok: true, warning: early, spent: false });
    expect(economy()).toBeUndefined();
    await automation('auto');
    for (let i = 0; i < 2; i++) await swing();
    expect(await surge()).toMatchObject({ ok: true, spent: true, economy: { action: false, surged: true } });
    for (let i = 0; i < 2; i++) expect((await swing()).ok).toBe(true);
    expect((await swing()).ok).toBe(false);
    expect((await surge()).ok).toBe(false);
    fight();
    await setSheet(classes('Wizard', 5));
    await swing();
    expect((await surge()).error).toBe('This character does not have Action Surge');
  });

  it('gets one attack more, and only one, while Haste is on the creature', async () => {
    await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: charId, effect: { name: 'Haste', source: { kind: 'spell', name: 'Haste' }, modifiers: [], duration: { rounds: 10 } } } });
    for (let i = 0; i < 3; i++) expect((await swing()).ok).toBe(true);
    expect(economy()).toMatchObject({ hasteUsed: true, attacks: { left: 0, of: 2 } });
    expect((await swing()).ok).toBe(false);
    // One the DM keeps hidden gives a player nothing to see, whoever attacks with their token.
    await prisma.activeEffect.updateMany({ where: { campaignId }, data: { hidden: true } });
    for (const socket of [player, gm]) {
      fight();
      for (let i = 0; i < 2; i++) expect((await swing({}, socket)).warning).toBeUndefined();
      const third = await swing({}, socket);
      expect(third.error ?? third.warning).toBe(TOO_MANY);
      expect(economy()!.hasteUsed).toBeUndefined();
    }
  });

  it('gives a grapple one of its attacks', async () => {
    await automation('auto');
    await place({ troll: { statBlock: { creatureType: 'Medium giant', ac: 10 } } });
    expect((await swing()).ok).toBe(true);
    const grapple = () => call(player, 'contest.start', { tokenId: 'brann', targetTokenId: 'troll', mapId, kind: 'grapple' });
    expect((await grapple()).ok).toBe(true);
    expect(economy()).toMatchObject({ attacks: { left: 0, of: 2 } });
    expect((await grapple()).error).toBe('The action is used this turn.');
  });
});

describe('a creature', () => {
  it('has the attacks of its Multiattack; the DM is told, not refused, past them', async () => {
    fight('troll');
    for (let left = 2; left >= 0; left--) {
      expect((await claw()).warning).toBeUndefined();
      expect(economy('troll')).toMatchObject({ action: true, attacks: { left, of: 3 } });
    }
    expect(await claw()).toMatchObject({ ok: true, warning: TOO_MANY });
  });

  it('is not limited where its Multiattack is read only in part, also for a player', async () => {
    const actions = [{ name: 'Multiattack', description: 'The veteran makes two longsword attacks. If it has a shortsword drawn, it can also make a shortsword attack.' }, { name: 'Longsword', description: '+5 to hit' }, { name: 'Shortsword', description: '+5 to hit' }];
    await place({ mira: { statBlock: { ac: 10, actions } } });
    fight('mira');
    for (const name of ['Longsword', 'Longsword', 'Shortsword']) expect((await swing({ actorTokenId: 'mira', weapon: { name } }, other)).ok).toBe(true);
    expect(economy('mira')).toMatchObject({ action: true, attacks: { left: null, of: null } });
  });

  it('takes an action for a save of its own, none for one a hit asks for', async () => {
    fight('troll');
    const save = (name: string) => call(gm, 'combat.request', { kind: 'save', mapId, actorTokenId: 'troll', targetTokenIds: ['mira'], ability: 'con', dc: 11, action: { name } });
    expect(await save('Bite')).toMatchObject({ ok: true });
    expect(economy('troll')).toBeUndefined();
    expect(await save('Roar')).toMatchObject({ ok: true });
    expect(economy('troll')).toMatchObject({ action: true });
  });

  it('marks nothing for the DM\'s secret attack, cast or reaction, which every player would see', async () => {
    await automation('auto', { opportunityAttacks: 'manual' });
    fight('troll');
    expect((await claw({ secret: true })).ok).toBe(true);
    expect((await castSpell('Blast', { secret: true, actorTokenId: 'troll' }, gm)).ok).toBe(true);
    expect((await claw({ secret: true, reaction: true })).ok).toBe(true);
    expect(economy('troll') ?? {}).not.toMatchObject({ action: true });
    expect(economy('troll')?.reaction ?? false).toBe(false);
    expect(economy('troll')?.counted).toBeUndefined();
  });

  it('grapples with the Attack action, not with an attack of its Multiattack; the DM is told, not refused', async () => {
    const grapple = () => call(gm, 'contest.start', { tokenId: 'troll', targetTokenId: 'mira', mapId, kind: 'grapple' });
    fight('troll');
    await claw();
    expect(await grapple()).toMatchObject({ ok: true, warning: 'The action is used this turn.' });
    expect(economy('troll')).toMatchObject({ attacks: { left: 2, of: 3 } });
    fight('troll');
    expect((await grapple()).warning).toBeUndefined();
    expect(await claw()).toMatchObject({ ok: true, warning: TOO_MANY });
  });

  it('spends no action on a legendary action, on its own turn or another\'s', async () => {
    for (const turn of ['troll', 'brann']) {
      fight(turn);
      expect((await claw({ weapon: { name: 'Tail Attack' } })).ok).toBe(true);
      expect(economy('troll')).toBeUndefined();
    }
  });
});

describe('bonus attacks', () => {
  it('an off-hand attack takes the bonus action, only after one with a light melee weapon', async () => {
    const off = { weapon: { name: 'Shortsword (Off-hand)' }, weaponAttack: LIGHT };
    expect((await swing(off)).ok).toBe(false);
    expect((await swing()).ok).toBe(true);
    expect((await swing(off)).ok).toBe(false);
    expect((await swing({ weapon: { name: 'Shortsword' }, weaponAttack: LIGHT })).ok).toBe(true);
    expect((await swing({ bonus: 'offHand' })).ok).toBe(false); // a longsword is not light
    expect(economy()).toMatchObject({ bonus: false });
    expect((await swing(off)).ok).toBe(true);
    expect(economy()).toMatchObject({ action: true, bonus: true, attacks: { left: 0, of: 2 } });
    expect((await swing(off)).error).toBe('The bonus action is used this turn');
  });

  it('a feature lets the second weapon be any one-handed melee one', async () => {
    await setSheet({ featuresAndTraits: [{ name: 'Test Paired Blades', effects: [{ name: 'Test Paired Blades', source: { kind: 'feature', name: 'Test Paired Blades' }, modifiers: [{ kind: 'offhandAnyMelee' }] }] }] });
    const off = (name: string, properties: string[] = []) => swing({ weapon: { name: `${name} (Off-hand)` }, weaponAttack: { range: 5, properties } });
    expect((await swing({ weapon: { name: 'Unarmed Strike' } })).ok).toBe(true);
    expect((await off('Battleaxe')).ok).toBe(false);
    fight();
    expect((await swing()).ok).toBe(true);
    expect((await off('Greataxe', ['Two-handed'])).ok).toBe(false);
    expect((await off('Battleaxe')).ok).toBe(true);
  });

  it('a monk has one unarmed strike with Martial Arts, two with Flurry of Blows', async () => {
    const fist = { weapon: { name: 'Unarmed Strike' }, weaponAttack: { range: 5 } };
    expect((await swing({ ...fist, bonus: 'martialArts' })).error).toBe('This character does not have Martial Arts');
    await setSheet(classes('Monk', 2));
    expect((await swing({ weapon: { name: 'Quarterstaff' } })).ok).toBe(true);
    expect((await swing({ ...fist, bonus: 'martialArts' })).ok).toBe(true);
    expect((await swing({ ...fist, bonus: 'martialArts' })).ok).toBe(false);
    // A weapon a feature makes a monk weapon says so among its properties.
    for (const [properties, ok] of [[['versatile'], false], [['versatile', 'Monk (Test Way)'], true]] as const) {
      fight();
      await swing({ weapon: { name: 'Longsword' }, weaponAttack: { range: 5, properties: [...properties] } });
      expect((await swing({ ...fist, bonus: 'martialArts' })).ok).toBe(ok);
    }
    fight();
    await swing(fist);
    for (let i = 0; i < 2; i++) expect((await swing({ ...fist, bonus: 'flurry' })).ok).toBe(true);
    expect((await swing({ ...fist, bonus: 'flurry' })).ok).toBe(false);
  });

  const fist = { weapon: { name: 'Unarmed Strike' }, weaponAttack: { range: 5 } };
  const flurry = async (socket = player, more: Extra = {}) => (await swing({ ...fist, bonus: 'flurry', ...more }, socket)) as Answer & { eventId: string; ki?: boolean };
  const takeBack = async (event: string) => (await call(player, 'economy.set', { tokenId: 'brann', patch: { undo: { event } } })) as Answer & { ki?: true };
  const monk = async (standardActions = 'suggest') => {
    await setSheet(classes('Monk', 2));
    await automation(standardActions);
    await swing(fist);
  };

  it.each(['auto', 'suggest', 'manual'])('says at the strike whether a Flurry of Blows begins, and Undo of both gives the ki back once (%s)', async (mode) => {
    await monk(mode);
    const one = await flurry();
    const two = await flurry();
    expect([one.ki, two.ki]).toEqual([true, false]);
    expect(economy()?.flurry).toEqual([one.eventId, two.eventId]);
    expect(await takeBack(one.eventId)).toMatchObject({ ok: true });
    expect((await takeBack(one.eventId)).ok).toBe(false);
    const again = await flurry(); // the other strike stays open
    expect(again.ki).toBe(false);
    expect((await takeBack(two.eventId)).ki).toBeUndefined();
    expect((await takeBack(again.eventId)).ki).toBe(true);
    expect(economy()?.flurry).toBeUndefined();
  });

  it('pairs a Flurry with the bonus action used already, and with the DM\'s secret rolls', async () => {
    await monk();
    expect((await call(player, 'economy.set', { tokenId: 'brann', patch: { bonus: true } })).ok).toBe(true);
    expect([(await flurry()).ki, (await flurry()).ki]).toEqual([true, false]);
    fight();
    await swing(fist);
    expect([(await flurry(gm, { secret: true })).ki, (await flurry(gm, { secret: true })).ki]).toEqual([true, false]);
    expect(economy()).toMatchObject({ bonus: false, flurry: [expect.any(String), expect.any(String)] });
    // The DM freeing the bonus action by hand begins anew.
    await call(gm, 'economy.set', { tokenId: 'brann', patch: { bonus: false } });
    expect((await flurry()).ki).toBe(true);
  });

  it.each([['flurry', 'Monk'], ['frenzy', 'Barbarian']])('refuses %s to a player who only controls the character, with nothing taken', async (bonus, name) => {
    const rage = { name: 'Rage', source: { kind: 'feature', name: 'Rage' }, modifiers: [], inState: { key: 'rage' } };
    const ready = async (controlledBy: string) => {
      await setSheet(classes(name, 5, { subclass: 'Berserker' }));
      await prisma.activeEffect.deleteMany({ where: { campaignId } });
      if (bonus === 'frenzy') await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: charId, effect: rage } });
      await place({ brann: { controlledBy } });
      fight();
      expect((await swing(fist, gm)).ok).toBe(true);
    };
    await ready(otherId);
    const before = economy();
    // An attack without a use is theirs to make.
    expect(await swing({ ...fist, bonus }, other)).toEqual({ ok: false, error: 'You may spend feature uses of your own character only' });
    expect(economy()).toEqual(before);
    expect((await swing(fist, other)).ok).toBe(true);
    expect((await swing({ ...fist, bonus }, gm)).ok).toBe(true);
    await ready(playerId);
    expect((await swing({ ...fist, bonus })).ok).toBe(true);
  });

  it('refuses a player\'s Flurry off the monk\'s turn, and keeps its count from everyone else', async () => {
    await monk();
    orders.player.length = 0;
    orders.other.length = 0;
    await flurry();
    const sent = async (who: 'player' | 'other') => (await until(() => orders[who].at(-1), Boolean))!.combatants.find((c) => c.tokenId === 'brann')!.economy;
    expect((await sent('player')).flurry).toHaveLength(1);
    expect(await sent('other')).not.toHaveProperty('flurry');
    fight('troll');
    expect((await flurry()).error).toBe('Not your turn');
    expect([(await flurry(gm)).ki, (await flurry(gm)).ki]).toEqual([true, false]);
    expect(economy()).toMatchObject({ bonus: false });
  });
});

describe('a cast', () => {
  it('takes what its casting time says', async () => {
    expect((await castSpell('Blast')).ok).toBe(true);
    expect(economy()).toMatchObject({ action: true, bonus: false });
    expect(await castSpell('Blast')).toEqual({ ok: false, error: 'The action is used this turn' });
    fight();
    expect((await castSpell('Step')).ok).toBe(true);
    expect(economy()).toMatchObject({ action: false, bonus: true });
    fight('troll');
    expect((await castSpell('Ward')).ok).toBe(true);
    expect(economy()).toMatchObject({ action: false, bonus: false, reaction: true });
  });

  it('beside a bonus action spell is a cantrip or refused; suggest warns', async () => {
    expect((await castSpell('Step')).ok).toBe(true);
    expect((await castSpell('Blast')).ok).toBe(false);
    expect((await castSpell('Bolt')).ok).toBe(true);
    fight();
    await automation('suggest');
    await castSpell('Step');
    expect((await castSpell('Blast')).warning).toMatch(/^Cast anyway\. After a bonus action spell, only a cantrip/);
  });

  it('of a kind a feature names takes the bonus action where the action is used', async () => {
    const both = () => [economy()?.action, economy()?.bonus];
    await setSheet(featureOf('Test Quick Cantrips', { kind: 'bonusAction', does: ['castCantrip'] }));
    expect((await castSpell('Bolt')).ok).toBe(true);
    expect(both()).toEqual([true, false]);
    expect((await castSpell('Bolt')).ok).toBe(true);
    expect(both()).toEqual([true, true]);
    expect((await castSpell('Bolt')).ok).toBe(false);
    // Another action first, the cantrip after it; a levelled spell is not of the kind.
    fight();
    await swing();
    expect((await castSpell('Blast')).ok).toBe(false);
    expect((await castSpell('Bolt')).ok).toBe(true);
    expect(both()).toEqual([true, true]);
    await setSheet(featureOf('Test Quick Evoker', { kind: 'bonusAction', does: ['castEvocation'] }));
    fight();
    await swing();
    expect((await castSpell('Bolt')).ok).toBe(false);
    expect((await castSpell('Spark')).ok).toBe(true);
    expect(both()).toEqual([true, true]);
    // A slot kept (`spend: false`) takes no bonus action and makes no bonus action spell.
    await automation('suggest');
    fight();
    await swing();
    expect((await castSpell('Spark', { spend: false })).ok).toBe(true);
    expect(both()).toEqual([true, false]);
    expect((await castSpell('Blast', { spend: false })).warning ?? '').not.toMatch(/bonus action spell/);
    await automation('auto');
    await setSheet({});
    fight();
    await swing();
    expect((await castSpell('Spark')).error).toBe('The action is used this turn');
  });

  it('of several rays costs once and counts them, one more for each slot level above', async () => {
    const first = await ray();
    expect(first.ok).toBe(true);
    for (let i = 0; i < 2; i++) expect((await ray({ groupId: first.groupId })).ok).toBe(true);
    expect(economy()).toMatchObject({ action: true, bonus: false });
    expect(economy()!.counted).toHaveLength(1);
    expect((await ray({ groupId: first.groupId })).error).toBe('Every ray of this cast is made');
    // A spell that does not run on has no rays on a later turn: a ray then counts as a cast, also where it says otherwise.
    fight();
    getState(campaignId).round = 2;
    expect((await ray({ groupId: first.groupId, goesOn: {} })).error).toBe(`Rays ${runId} does not run on this creature`);
    expect((await ray({ groupId: first.groupId })).ok).toBe(true);
    expect(economy()!.counted![0]).toMatchObject({ took: 'action', spell: 'other' });
    fight();
    const higher = { spell: { name: `Rays ${runId}`, slotLevel: 3 } };
    const again = await ray(higher);
    for (let i = 0; i < 3; i++) expect((await ray({ ...higher, groupId: again.groupId })).ok).toBe(true);
    expect((await ray({ ...higher, groupId: again.groupId })).ok).toBe(false);
  });

  it('as a reaction on another\'s turn stands beside the bonus action spell of the caster\'s own', async () => {
    expect((await castSpell('Step')).ok).toBe(true);
    expect((await castSpell('Ward')).ok).toBe(false);
    // The turn passes within one fight, what the caster's own counted stays until its next one.
    setState(campaignId, { ...getState(campaignId), currentTokenId: 'troll', turnId: randomUUID() });
    expect((await castSpell('Ward')).ok).toBe(true);
    expect(economy()).toMatchObject({ bonus: true, reaction: true });
  });

  it('gone on with takes the slot the spell\'s text names, is no cast, and only while the spell runs', async () => {
    const on = (name: string, extra: Extra = {}) => swing({ weapon: undefined, weaponAttack: undefined, spell: { name }, goesOn: {}, ...extra });
    const running = (concentration: string | null, activeEffects: Extra[] = []) => setSheet({ activeEffects, concentration: concentration && { spell: concentration } });
    expect((await on('Call Lightning')).error).toBe('Call Lightning does not run on this creature');
    for (const [name, slot] of [['Call Lightning', 'action'], ['Flame Blade', 'action'], ['Heat Metal', 'bonus'], ['Flaming Sphere', 'bonus']] as const) {
      fight();
      await running(name);
      // What the client says of a known spell does not count.
      expect((await on(name, { goesOn: { slot: slot === 'action' ? 'bonus' : 'action' } })).ok).toBe(true);
      expect(economy()).toMatchObject({ action: slot === 'action', bonus: slot === 'bonus' });
    }
    // Spiritual Weapon, by its effect on the caster: a spell of 1 action goes beside its attack.
    fight();
    await running(null);
    await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: charId, effect: { name: 'Spiritual Weapon', source: { kind: 'spell', name: 'Spiritual Weapon' }, modifiers: [], duration: { rounds: 10 } } } });
    expect((await on('Spiritual Weapon')).ok).toBe(true);
    expect(economy()).toMatchObject({ action: false, bonus: true });
    expect((await castSpell('Blast')).ok).toBe(true);
    // One the server does not know takes what the request says.
    fight();
    await running(`Blast ${runId}`);
    expect((await on(`Blast ${runId}`, { goesOn: { slot: 'bonus' } })).ok).toBe(true);
    expect(economy()).toMatchObject({ action: false, bonus: true });
    // And asks for no prepared spell.
    await setSheet({ ...classes('Wizard', 5), concentration: { spell: `Blast ${runId}` }, spellcasting: { ability: 'intelligence', spells: [{ name: `Blast ${runId}`, level: 1, ritual: false }] } });
    fight();
    expect((await on(`Blast ${runId}`, { goesOn: { slot: 'action' } })).ok).toBe(true);
  });

  it('gone on with: names its slot where the spell is not known, is one attack a group, and the library\'s row says which spell it is', async () => {
    const on = (name: string, extra: Extra = {}, socket = player) => swing({ weapon: undefined, weaponAttack: undefined, spell: { name }, goesOn: {}, ...extra }, socket);
    const blast = `Blast ${runId}`;
    await setSheet({ concentration: { spell: blast } });
    const name = `Name what going on with ${blast} takes: an action or a bonus action`;
    expect(await on(blast)).toEqual({ ok: false, error: name });
    expect(await on(blast, {}, gm)).toMatchObject({ ok: true, warning: name });
    const save = { kind: 'save', mapId, actorTokenId: 'brann', targetTokenIds: ['troll'], ability: 'wis', spell: { name: blast }, goesOn: {} };
    expect(await call(gm, 'combat.request', { ...save, dc: 12 })).toEqual(expect.not.objectContaining({ warning: expect.anything() }));
    expect(economy()?.counted).toBeUndefined();
    // One attack each time.
    const first = await on(blast, { goesOn: { slot: 'bonus' } });
    expect((await on(blast, { goesOn: { slot: 'bonus' }, groupId: first.groupId })).error).toBe('Every ray of this cast is made');
    // The running spell's name over another spell's row.
    fight();
    const bolt = await prisma.spellTemplate.findFirstOrThrow({ where: { campaignId, name: `Bolt ${runId}` } });
    expect((await on(blast, { spell: { id: bolt.id, name: blast }, goesOn: { slot: 'bonus' } })).error).toBe(`${blast} does not run on this creature`);
  });

  it('that another creature cast on this one is not its own to go on with', async () => {
    const weapon = { name: 'Spiritual Weapon', source: { kind: 'spell', name: 'Spiritual Weapon' }, modifiers: [], duration: { rounds: 10 } };
    const row = await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: charId, sourceTokenId: 'mira', effect: weapon } });
    const on = () => swing({ weapon: undefined, weaponAttack: undefined, spell: { name: 'Spiritual Weapon' }, goesOn: {} });
    expect((await on()).error).toBe('Spiritual Weapon does not run on this creature');
    await prisma.activeEffect.update({ where: { id: row.id }, data: { sourceTokenId: 'brann' } });
    expect((await on()).ok).toBe(true);
  });

  it('that runs on a stat block\'s creature is gone on with as a bonus action, and the DM is told where it does not run', async () => {
    fight('troll');
    const weapon = { name: 'Spiritual Weapon', source: { kind: 'spell', name: 'Spiritual Weapon' }, modifiers: [], duration: { rounds: 10 } };
    const strike = () => claw({ weapon: undefined, weaponAttack: undefined, spell: { name: 'Spiritual Weapon' }, goesOn: {} });
    expect((await strike()).warning).toBe('Spiritual Weapon does not run on this creature');
    fight('troll');
    expect(await call(gm, 'effect.apply', { targets: [{ tokenId: 'troll' }], sourceTokenId: 'troll', effect: weapon })).toMatchObject({ ok: true });
    const struck = await strike();
    expect([struck.ok, struck.warning]).toEqual([true, undefined]);
    expect(economy('troll')).toMatchObject({ action: false, bonus: true });
    expect((await claw()).ok).toBe(true);
    expect(await prisma.activeEffect.findMany({ where: { campaignId } })).toEqual([expect.objectContaining({ targetTokenId: 'troll', remainingRounds: 10, clockTokenId: 'troll', concentrationOf: null })]);
  });

  it('gone on with as a reaction the server refuses takes nothing of the turn', async () => {
    const weapon = { name: 'Spiritual Weapon', source: { kind: 'spell', name: 'Spiritual Weapon' }, modifiers: [], duration: { rounds: 10 } };
    await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: charId, sourceTokenId: 'brann', effect: weapon } });
    const before = economy();
    // `opportunityAttacks` is not by hand here: the card spends the reaction.
    expect(await swing({ weapon: undefined, weaponAttack: undefined, spell: { name: 'Spiritual Weapon' }, goesOn: {}, reaction: true })).toMatchObject({ ok: false, error: 'The opportunity attack card spends the reaction: answer it there' });
    expect(economy()?.bonus ?? false).toBe(false);
    expect(economy()?.counted ?? []).toEqual(before?.counted ?? []);
  });

  it('gone on with works in a form with a mind of its own (Wild Shape), but casts nothing new and not after Polymorph', async () => {
    const formed = (mind: 'own' | 'form') => setSheet({
      ...classes('Druid', 5),
      hp: { maximum: 40, current: 40, temporary: 0, form: { creatureId: 'wolf', name: 'Wolf', current: 11, maximum: 11, source: mind === 'own' ? { kind: 'feature', name: 'Wild Shape' } : { kind: 'spell', name: 'Polymorph' }, mind, looks: [] } },
    });
    const weapon = { name: 'Spiritual Weapon', source: { kind: 'spell', name: 'Spiritual Weapon' }, modifiers: [], duration: { rounds: 10 } };
    const on = (extra: Extra = {}) => swing({ weapon: undefined, weaponAttack: undefined, spell: { name: 'Spiritual Weapon' }, goesOn: {}, ...extra });
    const refused = 'A creature in a form cannot cast spells';
    await formed('own');
    expect((await on()).error).toBe(refused); // nothing runs yet
    await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: charId, sourceTokenId: 'brann', effect: weapon } });
    expect((await on({ goesOn: undefined })).error).toBe(refused);
    expect((await on()).ok).toBe(true);
    fight();
    await formed('form');
    expect((await on()).error).toBe(refused);
  });

  it('that makes one attack has no second one in its group, but for Twinned Spell and the beams of Eldritch Blast', async () => {
    const shot = (name: string, extra: Extra = {}) => swing({ weapon: undefined, weaponAttack: undefined, spell: { name }, ...extra });
    const first = await shot(`Bolt ${runId}`);
    expect((await shot(`Bolt ${runId}`, { groupId: first.groupId })).error).toBe('Every ray of this cast is made');
    fight();
    await setSheet({ ...classes('Sorcerer', 5), featuresAndTraits: [{ name: 'Metamagic (Twinned Spell)', description: '' }] });
    const twin = { casting: { metamagic: ['Twinned Spell'] } };
    const twinned = await shot(`Bolt ${runId}`, twin);
    expect((await shot(`Bolt ${runId}`, { ...twin, groupId: twinned.groupId, targetTokenId: 'mira' })).ok).toBe(true);
    expect((await shot(`Bolt ${runId}`, { ...twin, groupId: twinned.groupId })).ok).toBe(false);
    await prisma.spellTemplate.create({ data: { campaignId, name: 'Eldritch Blast', level: 0, castingTime: '1 action', classes: ['Warlock'] } });
    for (const [level, beams] of [[4, 1], [5, 2], [11, 3], [17, 4]] as const) {
      fight();
      await setSheet(classes('Warlock', level));
      const cast = await shot('Eldritch Blast');
      for (let i = 1; i < beams; i++) expect((await shot('Eldritch Blast', { groupId: cast.groupId })).ok).toBe(true);
      expect((await shot('Eldritch Blast', { groupId: cast.groupId })).ok).toBe(false);
    }
    // Twinned Spell gives a second attack to a cast that makes one, and none to a cast that makes more.
    await prisma.spellTemplate.create({ data: { campaignId, name: `Shard ${runId}`, level: 1, castingTime: '1 action', classes: ['Sorcerer'], projectiles: 1, projectilesPerSlot: 1 } });
    for (const [name, level, slotLevel, attacks] of [['Eldritch Blast', 4, undefined, 2], ['Eldritch Blast', 5, undefined, 2], [`Shard ${runId}`, 5, 1, 2], [`Shard ${runId}`, 5, 3, 3]] as const) {
      fight();
      await setSheet({ ...classes('Sorcerer', level), featuresAndTraits: [{ name: 'Metamagic (Twinned Spell)', description: '' }] });
      const spell = { ...twin, spell: { name, ...(slotLevel && { slotLevel }) } };
      const cast = await shot(name, spell);
      for (let i = 1; i < attacks; i++) expect(await shot(name, { ...spell, groupId: cast.groupId, targetTokenId: 'mira' })).toMatchObject({ ok: true });
      expect((await shot(name, { ...spell, groupId: cast.groupId })).error).toBe('Every ray of this cast is made');
    }
  });

  it('of a spell that is not prepared is refused in auto, warned about in suggest and to the DM, left alone by hand', async () => {
    const wizard = (spells: Extra[], more = classes('Wizard', 5)) => setSheet({ ...more, spellcasting: { ability: 'intelligence', spells } });
    const row = (name: string, extra: Extra = {}) => ({ name: `${name} ${runId}`, level: 1, ritual: false, ...extra });
    const told = `Blast ${runId} is not prepared`;
    await wizard([row('Blast'), row('Omen', { ritual: true })]);
    fight('brann', false);
    expect(await castSpell('Blast')).toEqual({ ok: false, error: told });
    expect(await castSpell('Blast', {}, gm)).toMatchObject({ ok: true, warning: told });
    for (const castFrom of ['scroll', 'item', 'feature']) expect((await castSpell('Blast', { castFrom })).ok).toBe(true);
    expect((await castSpell('Omen')).ok).toBe(false);
    expect((await castSpell('Omen', { castFrom: 'ritual' })).ok).toBe(true);
    expect((await castSpell('Blast', { castFrom: 'ritual' })).ok).toBe(false);
    await automation('suggest');
    expect(await castSpell('Blast')).toMatchObject({ ok: true, warning: told });
    await automation('manual');
    expect((await castSpell('Blast')).warning).toBeUndefined();
    await automation('auto');
    // A spell a feature gives as a ritual alone, whatever the class.
    await setSheet({ ...classes('Fighter', 5), ...featureOf('Test Token', { kind: 'spell', spell: `Omen ${runId}`, noSlot: true, level: 1, ritualOnly: true }) });
    expect((await castSpell('Omen', { castFrom: 'ritual' })).ok).toBe(true);
    await wizard([row('Blast', { prepared: true })]);
    expect((await castSpell('Blast')).ok).toBe(true);
    // A second class that knows its spells.
    await wizard([row('Blast', { class: 'Sorcerer' })], { level: 6, classes: [{ name: 'Wizard', level: 3 }, { name: 'Sorcerer', level: 3 }] } as never);
    expect((await castSpell('Blast')).ok).toBe(true);
  });
});

describe('a spell of a class\'s list, with a row that preparing wrote or with none', () => {
  const told = (name: string) => `${name} ${runId} is not prepared`;
  const cleric = (extra: Extra = {}, spells: unknown[] = []) => ({ ...classes('Cleric', 5), spellcasting: { ability: 'wisdom', spells }, ...extra });
  const ids: Record<string, string> = {};
  const prepared = async (name: string, extra: Extra = {}) => {
    const row = await prisma.spellTemplate.findFirstOrThrow({ where: { id: ids[name] } });
    return prepareSpell(cleric(extra), { name: 'Cleric', way: 'list' }, { name: row.name, level: row.level, spell: { ...row, updatedAt: row.updatedAt.toISOString() } }, true);
  };
  const cast = (name: string, extra: Extra = {}, socket = player) => castSpell(name, { ...extra, spell: { name: `${name} ${runId}`, id: ids[name], slotLevel: 1, ...(extra.spell as Extra) } }, socket);

  beforeAll(async () => {
    for (const [name, extra] of [['Mend', {}], ['Sense', { ritual: true }], ['Gem', { components: 'V, S, M (a diamond worth at least 300 gp)' }], ['Gift', { classes: ['Wizard'] }], ['Vigil', { castingTime: '1 minute' }]] as Array<[string, Extra]>) {
      ids[name] = (await prisma.spellTemplate.create({ data: { campaignId, name: `${name} ${runId}`, level: 1, castingTime: '1 action', classes: ['Cleric'], ...extra } })).id;
    }
    await prisma.featureMapping.create({ data: { kind: 'subclass', owner: `domain ${runId}`, name: 'test spells', source: 'custom', mapping: { alwaysSpells: [{ level: 1, spells: [`Gift ${runId}`, `Mend ${runId}`, `Sense ${runId}`] }] } } });
  });
  afterAll(() => prisma.featureMapping.deleteMany({ where: { owner: `domain ${runId}` } }));

  it('goes through without a row, and says that it is not prepared to who asks and to the DM', async () => {
    for (const mode of ['auto', 'suggest']) {
      fight();
      await automation(mode);
      await setSheet(cleric());
      hooks.length = 0;
      expect(await cast('Mend')).toMatchObject({ ok: true, warning: told('Mend') });
      await until(() => hooks.length, (n) => n > 0);
      expect(hooks).toEqual([{ to: 'gm', text: expect.stringContaining(told('Mend')) }]);
    }
    await automation('auto');
    fight();
    hooks.length = 0;
    // The DM is told once, in the answer.
    expect(await cast('Mend', {}, gm)).toMatchObject({ ok: true, warning: told('Mend') });
    fight('brann', false);
    expect(await cast('Sense', { castFrom: 'ritual' })).toMatchObject({ ok: true, warning: expect.stringContaining(told('Sense')) });
    for (const castFrom of ['scroll', 'item', 'feature']) { fight(); expect((await cast('Mend', { castFrom })).warning).toBeUndefined(); }
    // On no list of the cleric's: as before, the sheet does not say.
    fight();
    expect((await cast('Gift')).warning).toBeUndefined();
    // A row marked as not prepared is refused as ever.
    fight();
    await setSheet(cleric({}, [{ name: `Mend ${runId}`, level: 1, prepared: false, ritual: false, concentration: false, class: 'Cleric' }]));
    expect(await cast('Mend')).toEqual({ ok: false, error: told('Mend') });
    await automation('manual');
    await setSheet(cleric());
    expect((await cast('Mend')).warning).toBeUndefined();
  });

  it('is cast once it is prepared, at a higher level and as a ritual too', async () => {
    for (const slotLevel of [1, 3]) {
      fight();
      await setSheet(await prepared('Mend'));
      const answer = await cast('Mend', { spell: { slotLevel } });
      expect(answer).toMatchObject({ ok: true });
      expect(answer.warning).toBeUndefined();
      expect((await prisma.combatEvent.findUniqueOrThrow({ where: { id: answer.eventId! } })).data).toMatchObject({ spell: { name: `Mend ${runId}`, slotLevel } });
    }
    fight('brann', false);
    await setSheet(await prepared('Sense'));
    expect((await cast('Sense', { castFrom: 'ritual' })).ok).toBe(true);
  });

  it('asks for its material as any other does', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { rules: toJson({ materialComponents: 'costly' }), automation: toJson({ standardActions: 'auto', effects: 'auto' }) } });
    await setSheet(await prepared('Gem'));
    const without = await cast('Gem');
    await prisma.campaign.update({ where: { id: campaignId }, data: { rules: toJson({}) } });
    expect(without).toMatchObject({ ok: false, error: expect.stringContaining('diamond') });
  });

  it('is cast without a row where the campaign\'s own domain keeps it always prepared, as a ritual and readied too', async () => {
    const domain = { ...classes('Cleric', 5, { subclass: `Domain ${runId}` }), featuresAndTraits: [{ name: 'Test Spells', description: '', origin: { kind: 'subclass', owner: `Domain ${runId}`, level: 1 } }] };
    await setSheet(cleric(domain));
    for (const name of ['Mend', 'Gift']) {
      fight();
      const answer = await cast(name);
      expect([answer.ok, answer.warning]).toEqual([true, undefined]);
    }
    fight('brann', false);
    expect((await cast('Sense', { castFrom: 'ritual' })).ok).toBe(true);
    expect((await cast('Gem')).warning).toContain(told('Gem'));
    fight();
    await setSheet({ ...cleric(domain), spellcasting: { ability: 'wisdom', spells: [], slots: { 1: { total: 2, expended: 0 } } } });
    const ready = (name: string) => call(player, 'economy.use', { tokenId: 'brann', action: 'ready', trigger: 'it moves', spell: { name: `${name} ${runId}`, id: ids[name], slotLevel: 1 } });
    expect((await ready('Mend')).error).toBeUndefined();
  });

  it('is readied without a row with the same note, and its slot is spent', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: toJson({ standardActions: 'auto', slotsOnCast: 'auto' }) } });
    const ready = (name: string) => call(player, 'economy.use', { tokenId: 'brann', action: 'ready', trigger: 'it moves', spell: { name: `${name} ${runId}`, id: ids[name], slotLevel: 1 } });
    const slots = { 1: { total: 2, expended: 0 } };
    await setSheet({ ...cleric(), spellcasting: { ability: 'wisdom', spells: [], slots } });
    fight();
    expect(await ready('Mend')).toMatchObject({ ok: true, warning: expect.stringContaining(told('Mend')) });
    expect((await prisma.character.findUniqueOrThrow({ where: { id: charId } })).data).toMatchObject({ spellcasting: { slots: { 1: { total: 2, expended: 1 } } } });
    await until(() => hooks.some((h) => h.to === 'gm' && h.text.includes(told('Mend'))), (there) => there);
    expect(hooks.filter((h) => h.text.includes(told('Mend')))).toEqual([{ to: 'gm', text: expect.any(String) }]);
    // On no list of the cleric's: refused as ever. So is a row marked as not prepared.
    fight();
    expect((await ready('Gift')).error).toContain('is not among this character');
    await setSheet({ ...cleric(), spellcasting: { ability: 'wisdom', spells: [{ name: `Mend ${runId}`, level: 1, prepared: false, ritual: false, concentration: false, class: 'Cleric' }], slots } });
    fight();
    expect(await ready('Mend')).toMatchObject({ ok: false, error: told('Mend') });
  });

  it('is readied, and begun as a long casting, with the note on Manual too', async () => {
    await automation('manual');
    for (const [action, name] of [['ready', 'Mend'], ['castLong', 'Vigil']]) {
      fight();
      await setSheet(cleric({ spellcasting: { ability: 'wisdom', spells: [], slots: { 1: { total: 2, expended: 0 } } } }));
      const answer = await call(player, 'economy.use', { tokenId: 'brann', action, ...(action === 'ready' && { trigger: 'it moves' }), spell: { name: `${name} ${runId}`, id: ids[name], slotLevel: 1 } });
      expect(answer).toMatchObject({ ok: true, warning: expect.stringContaining(told(name)) });
    }
  });

  it('is left to the sheet in a 2024 campaign', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { edition: '2024' } });
    await setSheet(cleric());
    const answer = await cast('Mend');
    await prisma.campaign.update({ where: { id: campaignId }, data: { edition: '2014' } });
    expect([answer.ok, answer.warning]).toEqual([true, undefined]);
  });
});

describe('the damage or healing of a told cast', () => {
  const told = async (extra: Extra = {}, socket = player) => (await castSpell('Blast', extra, socket)).eventId!;
  /** A roll of Brann's sheet as the sheet sends it for a cast, and the event its stored row stands with. */
  const rolled = async (castEventId: string, extra: Extra = {}, socket = player) => {
    const answer = await call(socket, 'dice.roll', { expression: '8d6', purpose: 'Blast damage', kind: 'damage', sheetId: charId, castEventId, ...extra });
    expect(answer.ok).toBe(true);
    return (await prisma.diceRoll.findUniqueOrThrow({ where: { id: answer.id! }, select: { combatEventId: true } })).combatEventId;
  };

  it('stands with the cast, one roll of each kind', async () => {
    const eventId = await told();
    expect(await rolled(eventId)).toBe(eventId);
    // A second damage roll is a roll of its own: it must not vanish inside the row.
    expect(await rolled(eventId)).toBeNull();
    expect(await rolled(eventId, { purpose: 'Blast healing (1st level)', kind: 'heal' })).toBe(eventId);
  });

  it('is rolled again by a rule for spells alone, and no other damage is', async () => {
    await setSheet({ featuresAndTraits: [{ name: 'Test Ember', description: '', reroll: { type: 'reroll', on: ['damage'], atMost: 19, damageType: 'fire', spellOnly: true } }] });
    const dice = async (extra: Extra) => {
      const answer = await call(player, 'dice.roll', { expression: '8d6', purpose: 'Fire damage', kind: 'damage', sheetId: charId, characterId: charId, damageParts: [{ expression: '8d6', type: 'fire' }], ...extra });
      const { breakdown } = await prisma.diceRoll.findUniqueOrThrow({ where: { id: answer.id! } });
      return (breakdown as unknown as { rolls: Array<{ rerolls?: unknown[] }> }).rolls[0].rerolls?.length ?? 0;
    };
    expect([await dice({ castEventId: await told() }), await dice({}), await dice({ weapon: true })]).toEqual([8, 0, 0]);
  });

  it('has its healing dice rolled again by a rule for healing, and no damage dice', async () => {
    await setSheet({ featuresAndTraits: [{ name: 'Test Mender', description: '', reroll: { type: 'reroll', on: ['heal'], atMost: 19 } }] });
    const rerolled = async (kind: 'heal' | 'damage') => {
      const answer = await call(player, 'dice.roll', { expression: '8d6', purpose: 'Blast roll', kind, sheetId: charId, characterId: charId });
      const { breakdown } = await prisma.diceRoll.findUniqueOrThrow({ where: { id: answer.id! } });
      return (breakdown as unknown as { rolls: Array<{ rerolls?: unknown[] }> }).rolls[0].rerolls?.length ?? 0;
    };
    expect([await rerolled('heal'), await rerolled('damage')]).toEqual([8, 0]);
  });

  it('stands alone for anyone but the caster, for another sheet, and for no damage or healing', async () => {
    const eventId = await told();
    expect(await rolled(eventId, {}, other)).toBeNull();
    expect(await rolled(eventId, { sheetId: undefined })).toBeNull();
    expect(await rolled(eventId, { purpose: 'Blast check', kind: 'check' })).toBeNull();
    expect(await rolled('no-such-event')).toBeNull();
    expect(await rolled(eventId)).toBe(eventId);
  });

  it('stands alone beside an old cast, beside an attack, and public beside a secret cast', async () => {
    const old = await told();
    await prisma.combatEvent.update({ where: { id: old }, data: { createdAt: new Date(Date.now() - 6 * 60_000) } });
    expect(await rolled(old)).toBeNull();
    fight();
    const attack = (await swing()).eventId!;
    expect(await rolled(attack)).toBeNull();
    fight();
    const hidden = await told({ secret: true }, gm);
    expect(await rolled(hidden, {}, gm)).toBeNull();
    expect(await rolled(hidden, { secret: true }, gm)).toBe(hidden);
  });
});

describe('Help and Frenzy', () => {
  const effects = () => prisma.activeEffect.findMany({ where: { campaignId } });

  it('Help ends after the first attack of the ally it names against its target, no other\'s', async () => {
    const help = { tokenId: 'mira', action: 'help', help: 'attack', targetTokenId: 'troll', allyTokenId: 'brann' };
    expect((await call(other, 'economy.use', help)).ok).toBe(true);
    expect((await effects())[0].effect).toMatchObject({ name: HELPED_AGAINST });
    // The DM's Mira attacks it herself, and Brann somebody else: it stands.
    await swing({ actorTokenId: 'mira', weapon: { name: 'Club' } }, gm);
    await swing({ targetTokenId: 'mira' });
    expect(await effects()).toHaveLength(1);
    // A failed read after a secret attack does not answer the attack as failed: a retry would make a second one.
    const spy = jest.spyOn(combatCosts, 'helpStands').mockRejectedValueOnce(new Error('boom'));
    expect((await swing({ secret: true }, gm)).ok).toBe(true);
    spy.mockRestore();
    // A DM's secret attack leaves it, and says so.
    expect((await swing({ secret: true }, gm)).warning).toMatch(/Help for this attack still stands/);
    expect(await effects()).toHaveLength(1);
    // So does one of a hidden token, which no player is sent.
    await place({ brann: { visible: false } });
    expect((await swing({}, gm)).warning).toMatch(/Help for this attack still stands/);
    expect(await effects()).toHaveLength(1);
    await place();
    fight();
    expect((await swing()).ok).toBe(true);
    expect(await effects()).toHaveLength(0);
  });

  const rage = { id: 'r', name: 'Rage' };
  const barbarian = (extra: Extra = {}) => setSheet({ ...classes('Barbarian', 5, { subclass: 'Path of the Berserker' }), activeEffects: [rage], ...extra });
  const exhaustion = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: charId } })).data as { exhaustionLevel?: number }).exhaustionLevel ?? 0;
  /** The rage taken off the sheet and the sheet sent, as every path that writes one does. */
  const endRage = async () => emitCharacterUpdated(campaignId, await barbarian({ activeEffects: [] }), { characterId: charId });

  it('a rage with Frenzy ends with one level of exhaustion, once, told to the DM and the owner', async () => {
    await barbarian({ activeEffects: [] });
    expect((await swing({ bonus: 'frenzy' })).error).toBe('Frenzy needs a rage');
    await barbarian();
    expect((await swing({ bonus: 'frenzy' })).ok).toBe(true);
    expect(economy()).toMatchObject({ action: false, bonus: true });
    expect((await effects()).map((r) => [(r.effect as { name: string }).name, r.targetCharacterId])).toEqual([['Frenzy', charId]]);
    await emitCharacterUpdated(campaignId, await barbarian(), { characterId: charId });
    await new Promise((r) => setTimeout(r, 300));
    expect(await exhaustion()).toBe(0);
    await Promise.all([endRage(), endRage()]);
    expect(await until(exhaustion, (n) => n > 0)).toBe(1);
    await new Promise((r) => setTimeout(r, 300));
    expect(await exhaustion()).toBe(1);
    expect(await effects()).toHaveLength(0);
    expect(hooks.filter((h) => h.text.startsWith('Frenzy')).map((h) => h.to).sort()).toEqual(['gm', 'player']);
  });

  it('taking the Frenzy attack back takes its effect too, and no exhaustion follows', async () => {
    await barbarian();
    const { eventId } = await swing({ bonus: 'frenzy' });
    expect(await effects()).toHaveLength(1);
    expect(await call(player, 'economy.set', { tokenId: 'brann', patch: { undo: { event: eventId } } })).toMatchObject({ ok: true, economy: { bonus: false } });
    expect(await effects()).toHaveLength(0);
    await endRage();
    await new Promise((r) => setTimeout(r, 300));
    expect(await exhaustion()).toBe(0);
  });

  it('a rage without Frenzy leaves none, and by hand it is only said', async () => {
    await barbarian();
    await swing();
    await endRage();
    await automation('auto', { effectClock: 'manual' });
    await barbarian();
    fight();
    await swing({ bonus: 'frenzy' });
    await endRage();
    await until(() => hooks.length, (n) => n >= 2);
    expect(hooks.map((h) => h.text)).toEqual(Array(2).fill('Frenzy: the rage is over: one level of exhaustion (apply it by hand)'));
    expect(await exhaustion()).toBe(0);
  });
});
