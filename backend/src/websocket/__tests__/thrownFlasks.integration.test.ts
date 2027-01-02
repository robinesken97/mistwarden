/**
 * Flasks thrown and a weapon coated with basic poison, over real sockets (services/thrownFlasks.ts, services/itemUse.ts): the
 * flask's own numbers, the action and the piece it takes, holy water, the burning, the oil and the poison.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import * as diceService from '../../services/dice';
import { giveOpportunityBack, opportunityOf } from '../../services/reactions';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { toJson } from '../../utils/prisma-json';
import { clearState, getState, setState, type CombatantEntry, type TurnEconomy } from '../initiativeState';
import type { CombatEvent } from '../../utils/rules/effects/combatEvent';
import { poisonEffect } from '../../utils/rules/effects/poisons';
import type { Effect } from '../../utils/rules/effects/model';

/** What the dice show next, as [face, sides]; past them they fall as they may. */
const dice: Array<[number, number]> = [];
const mockNext = () => { const next = dice.shift(); return next ? (next[0] - 0.5) / next[1] : Math.random(); };
jest.mock('../../utils/dice-parser', () => {
  const real = jest.requireActual('../../utils/dice-parser');
  return { ...real, rollDice: (expression: string, random?: () => number, reroll?: unknown) => real.rollDice(expression, random ?? mockNext, reroll) };
});

jest.setTimeout(30000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string, playerId: string, otherId: string, campaignId: string, mapId: string, charId: string;
let gm: ClientSocket, player: ClientSocket, other: ClientSocket;
const orders: Record<'gm' | 'player' | 'other', Array<{ combatants: Array<{ tokenId: string; economy: TurnEconomy }> }>> = { gm: [], player: [], other: [] };

type Extra = Record<string, unknown>;
type Answer = { ok: boolean; error?: string; eventId?: string; groupId?: string | null; warning?: string; economy?: TurnEconomy };
const call = async (socket: ClientSocket, event: string, payload: unknown): Promise<Answer> => {
  const answer = await socket.timeout(10000).emitWithAck(event, payload) as Answer;
  if (!answer.error?.startsWith('Too many')) return answer;
  await new Promise((r) => setTimeout(r, 1000));
  return call(socket, event, payload);
};

const classes = (name: string, level: number, extra: Extra = {}) => ({ level, classes: [{ name, level, ...extra }] });
const score = (n: number) => ({ score: n, modifier: Math.floor((n - 10) / 2) });
const sheet = (extra: Extra = {}) => ({
  characterName: 'Brann', race: 'Human', proficiencyBonus: 3, hp: { current: 40, maximum: 40, temporary: 0 },
  stats: { strength: score(16), dexterity: score(16), constitution: score(14), intelligence: score(16), wisdom: score(12), charisma: score(14) },
  ...classes('Fighter', 5), ...extra,
});
const setSheet = (extra: Extra) => prisma.character.update({ where: { id: charId }, data: { data: toJson(sheet(extra)) } });
const automation = (standardActions: string, more: Extra = {}) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: toJson({ standardActions, ...more }) } });

const tok = (id: string, x: number, extra: Extra = {}) => ({
  id, name: id, imageUrl: '', position: { x, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0,
  conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', disposition: 'hostile', hp: { current: 900, max: 900, temp: 0 }, ...extra,
});
const place = (changes: Record<string, Extra> = {}) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([
  tok('brann', 1, { controlledBy: playerId, type: 'player', disposition: null, characterId: charId, hp: null, ...changes.brann }),
  tok('troll', 2, { statBlock: { ac: 10 }, ...changes.troll }),
  tok('mira', 3, { disposition: 'friendly', controlledBy: otherId, statBlock: { ac: 10 }, ...changes.mira }),
]) } });
const combatant = (tokenId: string): CombatantEntry => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: 'npc', disposition: null, characterId: tokenId === 'brann' ? charId : null });
/** A new fight, or none, with `current` acting. */
function fight(current = 'brann', active = true): void {
  setState(campaignId, { active, round: 1, currentTokenId: active ? current : null, combatants: ['brann', 'troll', 'mira'].map(combatant), turnId: randomUUID() });
}
const economy = (id = 'brann') => getState(campaignId).combatants.find((c) => c.tokenId === id)?.economy;

const swing = (extra: Extra = {}, socket = player) =>
  call(socket, 'combat.request', { kind: 'attack', mapId, actorTokenId: 'brann', targetTokenId: 'troll', roll: { expression: '1d20+5' }, weapon: { name: 'Longsword' }, weaponAttack: { range: 5, properties: ['Versatile'] }, ...extra });
const FLASKS = [{ name: 'Acid (vial)', quantity: 2 }, { name: "Alchemist's Fire (flask)" }, { name: 'Holy Water (flask)', quantity: 3 }, { name: 'Oil (flask)', quantity: 2 }, { name: 'Longsword', equipped: true }, { name: 'Warhammer' }, { name: 'Shortbow' }, { name: 'Arrows', quantity: 20 }, { name: 'Poison, basic (vial)', quantity: 2 }];
const shows = (...faces: Array<[number, number]>) => { dice.splice(0, dice.length, ...faces); };
/** A throw at the troll, with numbers of the client's own that the server is not to take. */
const lob = (name: string, extra: Extra = {}, socket = player) => swing({
  weapon: { name }, roll: { expression: '1d20+3' }, damage: { expression: '9d10+50', parts: [{ expression: '9d10+50', type: 'force' }], weapon: true }, traits: { magical: true }, weaponAttack: { range: 5 }, ...extra,
}, socket);
const HITS: [number, number] = [11, 20];
const MISSES: [number, number] = [2, 20];
const stored = async (eventId: string) => (await prisma.combatEvent.findUniqueOrThrow({ where: { id: eventId } })).data as unknown as CombatEvent;
const inventory = async () => Object.fromEntries((((await prisma.character.findUniqueOrThrow({ where: { id: charId } })).data as { inventory: Array<{ name: string; quantity?: number }> }).inventory).map((r) => [r.name, r.quantity ?? 1]));
const effectsOn = async (tokenId: string) => (await prisma.activeEffect.findMany({ where: { campaignId, ...(tokenId === 'brann' ? { targetCharacterId: charId } : { targetTokenId: tokenId }) } })).map((r) => r.effect as unknown as Effect);
const hpOf = async (tokenId: string) => ((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens as unknown as Array<{ id: string; hp: { current: number } }>).find((t) => t.id === tokenId)!.hp.current;
/** Thrown and applied by the DM, as a player's event waits for them. */
async function landed(name: string, extra: Extra = {}): Promise<CombatEvent> {
  const { ok, eventId, error } = await lob(name, extra);
  expect({ ok, error }).toEqual({ ok: true, error: undefined });
  expect((await call(gm, 'combat.apply', { eventId })).ok).toBe(true);
  return stored(eventId!);
}
const troll = (creatureType: string | undefined, extra: Extra = {}) => place({ troll: { statBlock: { ac: 13, ...(creatureType && { creatureType }) }, ...extra } });

beforeAll(async () => {
  const users = await Promise.all(['gm', 'p', 'o'].map((name) =>
    prisma.user.create({ data: { email: `flask-${name}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `Flask ${name}` } })));
  [gmId, playerId, otherId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Flask ${runId}`, ownerId: gmId, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
  charId = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Brann', gameSystem: 'FIFTH_EDITION', data: toJson(sheet()) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: gmId, campaignId, role: 'GM', characterIds: [] },
    { userId: playerId, campaignId, role: 'PLAYER', characterIds: [charId] },
    { userId: otherId, campaignId, role: 'PLAYER', characterIds: [] },
  ] });
  mapId = (await prisma.map.create({ data: {
    campaignId, name: 'Pit', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 20, height: 10, gridSize: 50, fogEnabled: false, annotations: [], tokens: toJson([]),
  } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  const connect = async (who: 'gm' | 'player' | 'other', id: string) => {
    const socket = await server.connectAndAuth(await server.loginAs(id), campaignId);
    socket.on('initiative.state', (state) => { orders[who].push(state); });
    return socket;
  };
  gm = await connect('gm', gmId);
  player = await connect('player', playerId);
  other = await connect('other', otherId);
});

beforeEach(async () => {
  shows();
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await automation('auto', { movement: 'auto', attackDamage: 'auto', effects: 'auto' });
  await setSheet({ inventory: FLASKS });
  await troll('Medium humanoid');
  clearState(campaignId);
  fight();
  for (const list of Object.values(orders)) list.length = 0;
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
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId, otherId] } } });
});

describe('a flask thrown', () => {
  it('goes by its own numbers, not the client\'s: acid 4 + 5 is 9, one vial and the whole action', async () => {
    shows(HITS, [4, 6], [5, 6]);
    const event = await landed('Acid (vial)');
    expect(event).toMatchObject({ roll: { total: 14 }, flask: 'acid', damage: { total: 9, parts: [{ amount: 9, type: 'acid' }], traits: { magical: false } }, targets: [{ outcome: 'hit', damage: { amount: 9 } }] });
    expect(event.melee).toBeUndefined();
    expect(await hpOf('troll')).toBe(891);
    expect(await inventory()).toMatchObject({ 'Acid (vial)': 1 });
    expect(economy()).toMatchObject({ action: true });
    expect(economy()!.attacks).toBeUndefined();
    // Extra Attack gives no second one, and nothing is taken for the refusal.
    expect(await lob('Acid (vial)')).toEqual({ ok: false, error: 'The action is used this turn' });
    expect(await swing()).toMatchObject({ ok: false });
    expect(await inventory()).toMatchObject({ 'Acid (vial)': 1 });
  });

  it('is gone on a miss too, and none is left to throw then', async () => {
    shows(MISSES);
    expect((await lob("Alchemist's Fire (flask)")).ok).toBe(true);
    expect(await inventory()).not.toHaveProperty(["Alchemist's Fire (flask)"]);
    expect(await effectsOn('troll')).toEqual([]);
    fight();
    expect(await lob("Alchemist's Fire (flask)")).toEqual({ ok: false, error: "No Alchemist's Fire (flask) left" });
    expect(economy()?.action ?? false).toBe(false);
    expect(await lob("Alchemist's Fire (flask)", {}, gm)).toMatchObject({ ok: true, warning: "No Alchemist's Fire (flask) left" });
  });

  it('is used up for a player who only controls the character', async () => {
    await place({ brann: { controlledBy: otherId } });
    shows(MISSES);
    expect((await lob('Acid (vial)', {}, other)).ok).toBe(true);
    expect(await inventory()).toMatchObject({ 'Acid (vial)': 1 });
  });

  it('past 20 feet is refused to a player, told to the DM', async () => {
    await troll('Medium humanoid', { position: { x: 6, y: 1 } });
    expect(await lob('Acid (vial)')).toEqual({ ok: false, error: 'That is 25 ft away, and it is thrown up to 20 ft' });
    expect([await inventory(), economy()?.action ?? false]).toMatchObject([{ 'Acid (vial)': 2 }, false]);
    expect(await lob('Acid (vial)', {}, gm)).toMatchObject({ ok: true, warning: 'That is 25 ft away, and it is thrown up to 20 ft' });
    fight();
    await troll('Medium humanoid', { position: { x: 5, y: 1 } });
    expect(await lob('Acid (vial)')).toMatchObject({ ok: true });
  });

  it('is no bonus attack, reaction or attack of Haste, and two at once throw no flask twice', async () => {
    for (const extra of [{ bonus: 'offHand' }, { reaction: true }, { haste: true }]) expect(await lob('Acid (vial)', extra)).toEqual({ ok: false, error: 'Throwing Acid (vial) takes an action' });
    clearState(campaignId);
    const both = await Promise.all([lob("Alchemist's Fire (flask)"), lob("Alchemist's Fire (flask)")]);
    expect(both.filter((r) => r.ok)).toHaveLength(1);
  });

  it('keeps the flask where the campaign spends by hand, and by the player\'s word in suggest', async () => {
    await automation('auto', { attackDamage: 'auto', effects: 'auto', ammoCharges: 'manual' });
    expect((await lob('Acid (vial)')).ok).toBe(true);
    fight();
    await automation('suggest', { attackDamage: 'auto', effects: 'auto', ammoCharges: 'suggest' });
    expect((await lob('Acid (vial)', { spend: false })).ok).toBe(true);
    expect(await inventory()).toMatchObject({ 'Acid (vial)': 2 });
    fight();
    expect((await lob('Acid (vial)')).ok).toBe(true);
    expect(await inventory()).toMatchObject({ 'Acid (vial)': 1 });
  });

  it('gives the flask and the action back where it waited on a reaction card and could not be rolled then', async () => {
    const effects = [{ name: 'Test Guard', source: { kind: 'feature', name: 'Test Guard' }, modifiers: [{ kind: 'reaction', reaction: { on: 'allyAttacked', do: 'disadvantage' } }] }];
    const guard = await prisma.character.create({ data: { userId: otherId, campaignId, name: 'Mira', gameSystem: 'FIFTH_EDITION', data: toJson(sheet({ characterName: 'Mira', featuresAndTraits: [{ name: 'Test Guard', description: '', effects }] })) } });
    await setSheet({ inventory: [{ name: 'acid (vial)', notes: 'from the cellar' }] });
    await place({ mira: { characterId: guard.id, hp: null, statBlock: null, controlledBy: null, disposition: 'hostile' } });
    const card = new Promise<{ id: string }>((resolve) => { gm.once('reaction.offer', resolve); });
    const { ok, eventId } = await lob('Acid (vial)');
    expect(ok).toBe(true);
    expect((await stored(eventId!)).announced).toMatchObject({ at: 'allyAttacked', piece: { characterId: charId } });
    expect([await inventory(), economy()!.action]).toEqual([{}, true]);
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens as Extra[]).filter((t) => t.id !== 'troll')) } });
    await call(gm, 'reaction.resolve', { id: (await card).id, choice: 'skip' });
    for (let i = 0; i < 60 && Object.keys(await inventory()).length === 0; i++) await new Promise((r) => setTimeout(r, 50));
    expect(await inventory()).toEqual({ 'acid (vial)': 1 });
    expect(((await prisma.character.findUniqueOrThrow({ where: { id: charId } })).data as { inventory: object[] }).inventory[0]).toMatchObject({ notes: 'from the cellar' });
    expect(economy()).toMatchObject({ action: false });
  });

  it('is never the opportunity attack a used card is still owed: that one stays, and a trigger of one does not act', async () => {
    fight('troll');
    const owed = { moverId: 'troll', turnId: getState(campaignId).turnId, spell: false };
    giveOpportunityBack(campaignId, 'brann', owed);
    shows(HITS);
    const { eventId } = await lob('Acid (vial)');
    expect((await stored(eventId!)).opportunity).toBeUndefined();
    expect(opportunityOf(campaignId, 'brann')).toEqual(owed);
    // The weapon's attack after it is the one.
    const own = await swing({ roll: { expression: '1d1+99' } });
    expect((await stored(own.eventId!)).opportunity).toBe(true);
    expect(opportunityOf(campaignId, 'brann')).toBeNull();
  });

  it('is an ordinary attack where a stored attack row of the name stands', async () => {
    await setSheet({ inventory: FLASKS, attacks: [{ name: 'Acid (vial)', attackBonus: 3, damageRoll: '1d4', damageType: 'acid' }] });
    const { eventId } = await lob('Acid (vial)', { roll: { expression: '1d1+99' }, damage: { expression: '1d1+4' } });
    expect(await stored(eventId!)).toMatchObject({ damage: { total: 5 } });
    expect((await stored(eventId!)).flask).toBeUndefined();
    expect(await inventory()).toMatchObject({ 'Acid (vial)': 2 });
    expect(economy()).toMatchObject({ attacks: { left: 1, of: 2 } });
  });
});

describe('holy water', () => {
  it.each([['Medium undead', 7], ['Medium fiend (demon)', 7], ['Small humanoid (goblinoid)', 0], [undefined, 0]])('of 3 + 4 on a creature of type %s deals %i', async (type, amount) => {
    await troll(type);
    shows(HITS, [3, 6], [4, 6]);
    const event = await landed('Holy Water (flask)');
    expect(event.damage).toMatchObject({ total: 7, parts: [{ amount: 7, type: 'radiant' }] });
    expect(event.targets[0].damage).toMatchObject({ amount, applied: true });
    expect(await hpOf('troll')).toBe(900 - amount);
    expect(event.targets[0].followUps).toMatchObject([{ name: 'Holy Water', result: amount ? 'takes' : type ? 'notFor' : 'byHand' }]);
  });

  it('reads as an immunity, and what a feature adds of another type still lands', async () => {
    await setSheet({ inventory: FLASKS, featuresAndTraits: [{ name: 'Test Feat', description: '', effects: [{ name: 'Test Feat', source: { kind: 'feature', name: 'Test Feat' }, modifiers: [], trigger: { on: 'hit', action: { damage: { count: 1, sides: 4 }, type: 'cold' } } }] }] });
    shows(HITS, [3, 6], [4, 6], [2, 4]);
    const event = await landed('Holy Water (flask)');
    expect(event.targets[0].damage).toMatchObject({ amount: 2, defenses: ['immunity'] });
    expect(await hpOf('troll')).toBe(898);
  });
});

describe("alchemist's fire and oil", () => {
  it('burns from the next turn on, and says how to put it out', async () => {
    shows(HITS);
    const event = await landed("Alchemist's Fire (flask)");
    expect(event.damage).toBeUndefined();
    expect(event.targets[0].consequences).toMatchObject([{ kind: 'effect', name: "Alchemist's Fire", status: 'applied' }]);
    expect(await hpOf('troll')).toBe(900);
    const [burning] = await effectsOn('troll');
    expect(burning).toMatchObject({ name: "Alchemist's Fire", duration: { until: 'manual' }, hooks: [{ at: 'turnStart', of: 'target', action: { damage: { count: 1, sides: 4 }, type: 'fire' } }, { action: { prompt: expect.stringContaining('DC 10 Dexterity check') } }] });
  });

  const fire = (extra: Extra = {}) => swing({ weapon: { name: 'Torch' }, roll: { expression: '1d1+99' }, damage: { expression: '1d1+5', parts: [{ expression: '1d1+5', type: 'fire' }] }, ...extra }, gm);

  it('oil adds 5 to the next fire, once: a hit of 6 takes 11, then 6', async () => {
    shows(HITS);
    await landed('Oil (flask)');
    expect((await effectsOn('troll')).map((e) => [e.name, e.duration])).toEqual([['Covered in Oil', { rounds: 10 }]]);
    const first = await fire();
    expect((await stored(first.eventId!)).targets[0].damage).toMatchObject({ amount: 11, applied: true });
    expect(await effectsOn('troll')).toEqual([]);
    const second = await fire();
    expect((await stored(second.eventId!)).targets[0].damage).toMatchObject({ amount: 6 });
    expect(await hpOf('troll')).toBe(883);
  });

  it('waits for fire that hurts: another type, a miss and an immune creature leave it', async () => {
    shows(HITS);
    await landed('Oil (flask)');
    await fire({ damage: { expression: '1d1+5', parts: [{ expression: '1d1+5', type: 'cold' }] } });
    await fire({ roll: { expression: '1d1' } });
    expect(await effectsOn('troll')).toHaveLength(1);
    await place({ troll: { statBlock: { ac: 13, damageImmunities: 'fire' } } });
    expect((await stored((await fire()).eventId!)).targets[0].damage).toMatchObject({ amount: 0 });
    expect(await effectsOn('troll')).toHaveLength(1);
  });

  it('of two hits that wait for the DM, the oil counts for the one applied first', async () => {
    await automation('auto', { attackDamage: 'auto', effects: 'suggest' });
    shows(HITS);
    await landed('Oil (flask)');
    const [a, b] = [await fire(), await fire()];
    for (const { eventId } of [a, b]) expect((await stored(eventId!)).targets[0].damage).toMatchObject({ amount: 11, applied: false });
    for (const { eventId } of [b, a]) expect((await call(gm, 'combat.apply', { eventId })).ok).toBe(true);
    expect((await stored(b.eventId!)).targets[0].damage).toMatchObject({ amount: 11 });
    expect((await stored(a.eventId!)).targets[0].damage).toMatchObject({ amount: 6 });
    expect(await hpOf('troll')).toBe(883);
  });

  it('by hand is only told to the DM', async () => {
    await automation('auto', { attackDamage: 'auto', effects: 'manual' });
    shows(HITS);
    const { eventId } = await lob('Oil (flask)');
    expect((await stored(eventId!)).targets[0].followUps).toMatchObject([{ name: 'Oil', result: 'byHand' }]);
    expect(await effectsOn('troll')).toEqual([]);
  });
});

describe('Fast Hands', () => {
  const thief = (features: object[] = [{ name: 'Fast Hands' }]) => setSheet({ inventory: FLASKS, featuresAndTraits: features });
  const coat = (extra: Extra = {}) => call(player, 'item.use', { characterId: charId, itemIndex: 8, itemName: 'Poison, basic (vial)', weapon: 'Longsword', ...extra });

  it('throws a flask and coats a weapon as the bonus action where that is asked for', async () => {
    await thief();
    expect(await lob('Acid (vial)', { bonus: 'feature' })).toMatchObject({ ok: true });
    expect(economy()).toMatchObject({ action: false, bonus: true });
    fight();
    expect(await coat({ slot: 'bonus' })).toMatchObject({ ok: true, done: true });
    expect(economy()).toMatchObject({ action: false, bonus: true });
  });

  it('takes the bonus action by itself once the action is used, and neither twice', async () => {
    await thief();
    expect((await call(player, 'economy.use', { tokenId: 'brann', action: 'search' })).ok).toBe(true);
    expect(await coat()).toMatchObject({ ok: true, done: true });
    expect(economy()).toMatchObject({ action: true, bonus: true });
    expect(await lob('Acid (vial)')).toEqual({ ok: false, error: 'The action is used this turn' });
    expect(await inventory()).toMatchObject({ 'Acid (vial)': 2 });
    // With the action free it is the action's.
    fight();
    expect(await lob('Acid (vial)')).toMatchObject({ ok: true });
    expect(economy()).toMatchObject({ action: true, bonus: false });
  });

  it('gives nobody else a bonus action for it', async () => {
    await thief([]);
    const no = 'This character has no feature that makes that a bonus action';
    expect(await lob('Acid (vial)', { bonus: 'feature' })).toEqual({ ok: false, error: no });
    expect(await coat({ slot: 'bonus' })).toEqual({ ok: false, error: no });
    expect([await inventory(), economy()?.bonus ?? false]).toMatchObject([{ 'Acid (vial)': 2, 'Poison, basic (vial)': 2 }, false]);
  });

  it('marks the bonus action for a Sleight of Hand check and thieves\' tools, never the action', async () => {
    await thief();
    const take = (action: string, extra: Extra = { slot: 'bonus' }, socket = player) => call(socket, 'economy.use', { tokenId: 'brann', action, ...extra });
    expect(await take('sleightOfHand', {})).toEqual({ ok: false, error: 'That is taken as a bonus action only' });
    for (const action of ['sleightOfHand', 'thievesTools']) {
      fight();
      expect(await take(action)).toMatchObject({ ok: true, economy: { action: false, bonus: true } });
      expect(await take(action)).toMatchObject({ ok: false });
    }
    await thief([]);
    fight();
    expect(await take('thievesTools')).toMatchObject({ ok: false });
    expect(economy()?.bonus ?? false).toBe(false);
    expect(await take('thievesTools', { slot: 'bonus' }, gm)).toMatchObject({ ok: true, warning: 'This character has no feature that makes that a bonus action' });
  });
});

describe('basic poison', () => {
  const coat = (weapon: string | undefined, extra: Extra = {}) => call(player, 'item.use', { characterId: charId, itemIndex: 8, ...(weapon && { weapon }), ...extra });
  const stab = (weapon: string, constitution: number) => {
    shows([1, 1], [1, 1], [constitution, 20], [2, 4]);
    return swing({ weapon: { name: weapon }, roll: { expression: '1d1+99' }, damage: { expression: '1d1+4', parts: [{ expression: '1d1+4', type: 'slashing' }] } }, gm);
  };

  it('coats a longsword for an action and one vial; a hit asks DC 10 Constitution or 1d4', async () => {
    await troll(undefined, { statBlock: { ac: 13, abilities: { con: 10 } } });
    expect(await coat('Longsword')).toMatchObject({ ok: true, item: 'poison', done: true, spent: true, left: 1 });
    expect(economy()).toMatchObject({ action: true });
    expect(await effectsOn('brann')).toMatchObject([{ name: 'Basic Poison: Longsword', duration: { rounds: 10 }, trigger: { weapon: 'Longsword' } }]);
    shows([1, 1], [1, 1], [9, 20], [2, 4]);
    const failed = await stored((await swing({ roll: { expression: '1d1+99' }, damage: { expression: '1d1+4', parts: [{ expression: '1d1+4', type: 'slashing' }] } }, gm)).eventId!);
    expect(failed.targets[0].damage).toMatchObject({ amount: 7 });
    shows([1, 1], [1, 1], [10, 20]);
    const saved = await stored((await swing({ roll: { expression: '1d1+99' }, damage: { expression: '1d1+4', parts: [{ expression: '1d1+4', type: 'slashing' }] } }, gm)).eventId!);
    expect(saved.targets[0].damage).toMatchObject({ amount: 5 });
    // Another weapon is not poisoned.
    expect((await stored((await stab('Warhammer', 1)).eventId!)).targets[0].followUps).toBeUndefined();
  });

  it('goes on arrows, and poisons what a bow shoots', async () => {
    expect(await coat('Arrows')).toMatchObject({ ok: true });
    expect((await effectsOn('brann'))[0].name).toBe('Basic Poison: 3 of Arrows');
    expect((await stored((await stab('Shortbow', 1)).eventId!)).targets[0].followUps).toHaveLength(1);
    expect((await stored((await stab('Longsword', 1)).eventId!)).targets[0].followUps).toBeUndefined();
  });

  it('does not go on a weapon that shoots, whose every shot would be poisoned; sling bullets take it', async () => {
    await setSheet({ inventory: [...FLASKS, { name: 'Sling' }, { name: 'Sling bullets', quantity: 20 }, { name: 'Test Launcher', damage: '1d6', damageType: 'piercing', properties: ['Ammunition (range 80/320)'] }] });
    for (const weapon of ['Shortbow', 'Sling', 'Test Launcher']) expect(await coat(weapon)).toEqual({ ok: false, error: `Basic poison goes on the ammunition, not on ${weapon}` });
    expect([await inventory(), economy()?.action ?? false]).toMatchObject([{ 'Poison, basic (vial)': 2 }, false]);
    expect(await coat('Sling bullets')).toMatchObject({ ok: true, spent: true });
    expect((await stored((await stab('Sling', 1)).eventId!)).targets[0].followUps).toHaveLength(1);
  });

  it('is refused for a bludgeoning weapon, one not carried and none, and for what needs none, taking nothing', async () => {
    expect(await coat('Warhammer')).toEqual({ ok: false, error: 'Basic poison coats a slashing or piercing weapon or ammunition, not Warhammer' });
    expect(await coat('Dagger')).toEqual({ ok: false, error: 'Dagger is not in the inventory' });
    expect(await coat(undefined)).toEqual({ ok: false, error: 'Name the weapon the poison coats' });
    expect(await coat('Longsword', { itemIndex: 0 })).toMatchObject({ ok: false });
    expect([await inventory(), economy()?.action ?? false]).toMatchObject([{ 'Poison, basic (vial)': 2 }, false]);
    await swing();
    expect(await coat('Longsword')).toEqual({ ok: false, error: 'The action is used this turn' });
    expect(await inventory()).toMatchObject({ 'Poison, basic (vial)': 2 });
  });
});

describe('an injury poison', () => {
  const VENOMS = [...FLASKS, { name: 'Serpent Venom', quantity: 2 }, { name: 'Drow Poison' }, { name: 'Night Resin', quantity: 1, effects: [poisonEffect('Night Resin', { dc: 20, damage: { count: 2, sides: 4 }, conditions: ['blinded'], rounds: 10, again: true })] }];
  const at = (name: string) => VENOMS.findIndex((r) => r.name === name);
  const coat = (name: string, weapon: string, extra: Extra = {}, socket = player) => call(socket, 'item.use', { characterId: charId, itemIndex: at(name), itemName: name, weapon, ...extra });
  /** A hit of 5 damage, the target's save and the poison's dice. */
  const strike = async (weapon: string, save: number, rolled: Array<[number, number]> = [], expression = '1d1+99') => {
    shows([1, 1], [1, 1], [save, 20], ...rolled);
    const { eventId } = await swing({ weapon: { name: weapon }, roll: { expression }, damage: { expression: '1d1+4', parts: [{ expression: '1d1+4', type: 'slashing' }] } }, gm);
    return (await stored(eventId!)).targets[0];
  };
  const trollConditions = async () => (await effectsOn('troll')).flatMap((e) => e.modifiers.flatMap((m) => (m.kind === 'condition' ? [m.condition] : [])));
  beforeEach(async () => {
    await setSheet({ inventory: VENOMS });
    await troll(undefined, { statBlock: { ac: 13, abilities: { con: 10 } } });
  });

  it('of the SRD takes one dose, hurts half on a save and is gone with the hit that delivers it', async () => {
    expect(await coat('Serpent Venom', 'Longsword')).toMatchObject({ ok: true, item: 'poison', done: true, spent: true, left: 1 });
    expect(await effectsOn('brann')).toMatchObject([{ name: 'Serpent Venom: Longsword', duration: { until: 'manual' }, trigger: { uses: 1, save: { dc: 11 } } }]);
    // A miss with the blade delivers nothing.
    expect((await strike('Longsword', 1, [], '1d1+0')).outcome).toBe('miss');
    expect(await effectsOn('brann')).toHaveLength(1);
    expect((await strike('Longsword', 11, [[4, 6], [4, 6], [3, 6]])).damage).toMatchObject({ amount: 10 });
    expect(await effectsOn('brann')).toEqual([]);
    expect((await strike('Longsword', 1)).damage).toMatchObject({ amount: 5 });
  });

  it('with a condition poisons for its time, and a save failed by 5 or more adds the other', async () => {
    await coat('Drow Poison', 'Longsword');
    await strike('Longsword', 9);
    expect(await effectsOn('troll')).toMatchObject([{ name: 'Poisoned', duration: { rounds: 600 } }]);
    expect(await trollConditions()).toEqual(['poisoned']);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await setSheet({ inventory: VENOMS });
    await troll(undefined, { statBlock: { ac: 13, abilities: { con: 10 } } });
    fight();
    await coat('Drow Poison', 'Longsword');
    await strike('Longsword', 8);
    expect(await trollConditions()).toEqual(['poisoned', 'unconscious']);
  });

  it('of the campaign does what its item says: damage and a condition behind one save, which it makes again', async () => {
    expect(await coat('Night Resin', 'Longsword')).toMatchObject({ ok: true, left: 0 });
    expect((await strike('Longsword', 3, [[2, 4], [3, 4]])).damage).toMatchObject({ amount: 10 });
    expect(await effectsOn('troll')).toMatchObject([{ name: 'Blinded', duration: { rounds: 10 }, hooks: [{ at: 'turnEnd', action: { save: { ability: 'con', dc: 20 }, onSuccess: 'end' } }] }]);
  });

  it('on ammunition is gone with the piece, hit or missed; basic poison counts its three', async () => {
    await coat('Serpent Venom', 'Arrows');
    expect((await effectsOn('brann'))[0].name).toBe('Serpent Venom: 1 of Arrows');
    await strike('Shortbow', 1, [], '1d1+0');
    expect(await effectsOn('brann')).toEqual([]);
    fight();
    await coat('Poison, basic (vial)', 'Arrows');
    await strike('Shortbow', 1, [[2, 4]]);
    expect((await effectsOn('brann')).map((e) => [e.name, e.trigger?.uses])).toEqual([['Basic Poison: 2 of Arrows', 2]]);
  });

  it.each([['Longsword', 'Longsword'], ['Arrows', 'Shortbow']])('on %s is gone with the hit that delivers it, also where the weapon alone kills', async (coated, weapon) => {
    await troll(undefined, { hp: { current: 3, max: 30, temp: 0 }, statBlock: { ac: 13, abilities: { con: 10 } } });
    await coat('Serpent Venom', coated);
    const target = await strike(weapon, 1);
    expect(target.consequences).toMatchObject([{ kind: 'killed' }]);
    expect(target.followUps).toBeUndefined();
    expect(await effectsOn('brann')).toEqual([]);
  });

  it('stands after a secret attack of the DM, who is told to end it', async () => {
    await coat('Serpent Venom', 'Longsword');
    shows([1, 1], [1, 1], [1, 20], [1, 6], [1, 6], [1, 6]);
    const { eventId } = await swing({ roll: { expression: '1d1+99' }, damage: { expression: '1d1+4', parts: [{ expression: '1d1+4', type: 'slashing' }] }, secret: true }, gm);
    expect((await stored(eventId!)).targets[0].followUps![0].notes).toContain('It is not counted here: end it on the weapon by hand.');
    expect(await effectsOn('brann')).toHaveLength(1);
  });

  it('only some can use is refused to the player of anyone else, and left to the DM', async () => {
    const gate = { name: 'Night Resin', source: { kind: 'item', name: 'Night Resin' }, modifiers: [{ kind: 'itemGate', classes: ['Wizard'] }] };
    await setSheet({ inventory: VENOMS.map((r) => (r.name === 'Night Resin' ? { ...r, effects: [...(r as { effects: object[] }).effects, gate] } : r)) });
    expect(await coat('Night Resin', 'Longsword')).toEqual({ ok: false, error: 'Night Resin is for a Wizard' });
    expect(await effectsOn('brann')).toEqual([]);
    expect(await coat('Night Resin', 'Longsword', {}, gm)).toMatchObject({ ok: true });
  });

  it('is put on by who plays the character or the DM alone', async () => {
    expect(await coat('Serpent Venom', 'Longsword', {}, other)).toMatchObject({ ok: false });
    expect(await inventory()).toMatchObject({ 'Serpent Venom': 2 });
    expect(await coat('Serpent Venom', 'Longsword', {}, gm)).toMatchObject({ ok: true });
  });
});

describe('a shot (SRD 5.1, Ammunition)', () => {
  const QUIVER = [{ name: 'Shortbow', equipped: true }, { name: 'Arrows', quantity: 2 }, { name: 'Hand Crossbow' }, { name: 'Crossbow bolts', quantity: 5 }, { name: 'Dagger' }];
  const shoot = (extra: Extra = {}, socket = player) => swing({ weapon: { name: 'Shortbow' }, weaponAttack: { range: 80, properties: ['ammunition', 'two-handed'] }, ...extra }, socket);
  const arrows = async () => (((await prisma.character.findUniqueOrThrow({ where: { id: charId } })).data as { inventory: Array<Extra & { name: string }> }).inventory).find((r) => r.name === 'Arrows');
  beforeEach(async () => { await setSheet({ inventory: QUIVER }); fight('brann', false); });

  it('takes one arrow an attack, one for a request sent twice, and warns where none is left', async () => {
    const requestId = randomUUID();
    const first = await shoot({ requestId });
    expect(first).toMatchObject({ ok: true });
    expect(await shoot({ requestId })).toMatchObject({ ok: true, eventId: first.eventId });
    expect(await arrows()).toMatchObject({ quantity: 1, ammoSpent: 1 });
    expect((await shoot()).warning).toBe('That was the last of the Arrows');
    expect(await shoot()).toMatchObject({ ok: true, warning: 'No arrows left for Shortbow' });
    expect(await arrows()).toMatchObject({ quantity: 0, ammoSpent: 2 });
  });

  it('gives the arrow back with its request where the attack could not be stored, and counts one that was rolled', async () => {
    const real = prisma.combatEvent.upsert.bind(prisma.combatEvent);
    let writes = 0;
    let failsAt = 1;
    const store = jest.spyOn(prisma.combatEvent, 'upsert').mockImplementation(((args: Parameters<typeof real>[0]) => { if (++writes === failsAt) throw new Error('the database is gone'); return real(args); }) as never);
    try {
      const requestId = randomUUID();
      expect(await shoot({ requestId })).toEqual({ ok: false, error: 'That did not work. Try again.' });
      expect(await arrows()).toMatchObject({ quantity: 2 });
      // The same press again is an attack of its own, with an arrow of its own.
      const again = await shoot({ requestId });
      expect(again).toMatchObject({ ok: true });
      expect(again).not.toHaveProperty('repeated');
      expect(await arrows()).toMatchObject({ quantity: 1 });
      // The next one fails once its die lies: it counts, and the DM has it.
      [writes, failsAt] = [0, 2];
      const late = { requestId: randomUUID() };
      const rolled = await shoot(late);
      expect(rolled).toMatchObject({ ok: true, eventId: expect.any(String) });
      expect(await shoot(late)).toMatchObject({ ok: true, eventId: rolled.eventId, repeated: true });
      expect(await arrows()).toMatchObject({ quantity: 0 });
    } finally { store.mockRestore(); }
  });

  it('takes a bolt for the off-hand crossbow, nothing for a melee attack or a dagger thrown', async () => {
    expect((await shoot({ weapon: { name: 'Hand Crossbow (Off-hand)' }, bonus: 'offHand' })).ok).toBe(true);
    expect(await inventory()).toMatchObject({ 'Crossbow bolts': 4, Arrows: 2 });
    await swing();
    await swing({ weapon: { name: 'Dagger' }, weaponAttack: { range: 60, properties: ['finesse', 'light', 'thrown (20/60)'], thrown: true } });
    expect(await inventory()).toMatchObject({ Dagger: 1, 'Crossbow bolts': 4, Arrows: 2 });
  });

  it('offers the arrow in suggest and leaves it by hand', async () => {
    await automation('auto', { ammoCharges: 'suggest' });
    const answer = await shoot();
    expect(answer).toMatchObject({ ok: true, ammo: { characterId: charId, attack: 'Shortbow', ammoName: 'Arrows', left: 2 } });
    expect(await arrows()).toMatchObject({ quantity: 2 });
    expect(await call(player, 'item.ammo.spend', { characterId: charId, attack: 'Shortbow' })).toMatchObject({ ok: true, spent: true, left: 1 });
    await automation('auto', { ammoCharges: 'manual' });
    expect(await shoot()).not.toHaveProperty('ammo');
    expect(await arrows()).toMatchObject({ quantity: 1 });
  });

  it('never takes magic ammunition unasked: it is offered, and taken by Spend', async () => {
    await setSheet({ inventory: [{ name: 'Shortbow', equipped: true }, { name: 'Arrows', quantity: 0 }, { name: '+1 Arrows', quantity: 4, bonus: 1 }] });
    const answer = await shoot();
    expect(answer).toMatchObject({ ok: true, ammo: { characterId: charId, attack: 'Shortbow', ammoName: '+1 Arrows', left: 4 } });
    expect(await inventory()).toMatchObject({ '+1 Arrows': 4 });
    expect(await call(player, 'dice.roll', { expression: '17', kind: 'attack', purpose: 'Shortbow Attack (typed)', characterId: charId, shot: { characterId: charId, attack: 'Shortbow' } })).toMatchObject({ ok: true, ammo: { ammoName: '+1 Arrows' } });
    expect(await inventory()).toMatchObject({ '+1 Arrows': 4 });
    expect(await call(player, 'item.ammo.spend', { characterId: charId, attack: 'Shortbow' })).toMatchObject({ ok: true, spent: true, ammoName: '+1 Arrows', left: 3 });
  });

  it('tells another who controls the token nothing of the ammunition', async () => {
    const effects = [{ name: 'Test Guard', source: { kind: 'feature', name: 'Test Guard' }, modifiers: [{ kind: 'reaction', reaction: { on: 'allyAttacked', do: 'disadvantage' } }] }];
    fight();
    const guard = await prisma.character.create({ data: { userId: otherId, campaignId, name: 'Nils', gameSystem: 'FIFTH_EDITION', data: toJson(sheet({ characterName: 'Nils', featuresAndTraits: [{ name: 'Test Guard', description: '', effects }] })) } });
    await place({ brann: { controlledBy: otherId }, mira: { characterId: guard.id, hp: null, statBlock: null, controlledBy: null, disposition: 'hostile' } });
    // Answered before anything is rolled, as a card waits: the last arrow goes, and the other is not told of it.
    await setSheet({ inventory: [{ name: 'Shortbow', equipped: true }, { name: 'Arrows', quantity: 1 }] });
    // Each card is skipped and its attack waited out, so nothing of it reaches the next test.
    const skipped = async () => {
      const card = new Promise<{ id: string }>((resolve) => { gm.once('reaction.offer', resolve); });
      const shot = await shoot({}, other);
      expect(shot).toMatchObject({ ok: true });
      await call(gm, 'reaction.resolve', { id: (await card).id, choice: 'skip' });
      for (let i = 0; i < 60 && (await stored(shot.eventId!)).stage !== 'applied'; i++) await new Promise((r) => setTimeout(r, 50));
      return shot;
    };
    expect(JSON.stringify(await skipped())).not.toMatch(/arrow/i);
    for (let i = 0; i < 60 && (await arrows())!.quantity !== 1; i++) await new Promise((r) => setTimeout(r, 50));
    await automation('auto', { ammoCharges: 'suggest' });
    await setSheet({ inventory: QUIVER });
    fight();
    expect(await skipped()).not.toHaveProperty('ammo');
    await place({ brann: { controlledBy: otherId } });
    fight();
    expect(await shoot({}, gm)).toHaveProperty('ammo');
  });

  /** The offers each member's socket is pushed while `act` runs. */
  const offersIn = async (act: () => Promise<unknown>) => {
    const offers: Array<[string, unknown]> = [];
    const heard = ([['gm', gm], ['player', player], ['other', other]] as const).map(([who, socket]) => {
      const on = (offer: unknown) => { offers.push([who, offer]); };
      socket.on('ammo.offer', on);
      return () => socket.off('ammo.offer', on);
    });
    await act();
    for (let i = 0; i < 20 && offers.length < 2; i++) await new Promise((r) => setTimeout(r, 25));
    // What a member was sent before this answer has arrived by it.
    for (const socket of [gm, player, other]) await call(socket, 'item.ammo.recover', { characterId: 'none' });
    heard.forEach((off) => off());
    return offers.sort(([a], [b]) => a.localeCompare(b));
  };
  const OFFER = () => ({ id: expect.any(String), characterId: charId, characterName: expect.any(String), ownerId: expect.any(String), attack: 'Shortbow', ammoName: 'Arrows', left: 2 });

  it('offers the arrow of an attack by another who controls the token to its player and the DM, who alone may take it', async () => {
    const spend = (socket = other) => call(socket, 'item.ammo.spend', { characterId: charId, attack: 'Shortbow' });
    const refused = { ok: false, error: 'You do not have permission to use this character\'s items' };
    await automation('auto', { ammoCharges: 'suggest' });
    await place({ brann: { controlledBy: otherId } });
    expect(await spend()).toEqual(refused);
    expect(await offersIn(async () => {
      const answer = await shoot({}, other);
      expect(answer).toMatchObject({ ok: true });
      expect(answer).not.toHaveProperty('ammo');
    })).toEqual([['gm', OFFER()], ['player', OFFER()]]);
    expect(await spend()).toEqual(refused);
    expect(await arrows()).toEqual({ name: 'Arrows', quantity: 2 });
    expect(await spend(player)).toMatchObject({ ok: true, spent: true, left: 1 });
    // Its own player's attack is answered with the offer, and nobody is sent another.
    await place();
    expect(await offersIn(async () => { expect(await shoot()).toHaveProperty('ammo'); })).toEqual([]);
  });

  it('takes one piece for one offer, whoever presses it and however often', async () => {
    await automation('auto', { ammoCharges: 'suggest' });
    const { ammo } = (await shoot()) as unknown as { ammo: { id: string; ownerId: string; characterName: string } };
    expect(ammo).toMatchObject({ id: expect.any(String), ownerId: (await prisma.character.findUniqueOrThrow({ where: { id: charId } })).userId, characterName: expect.any(String) });
    const press = (socket: typeof gm) => call(socket, 'item.ammo.spend', { characterId: charId, attack: 'Shortbow', offerId: ammo.id });
    const both = await Promise.all([press(player), press(gm)]);
    expect(both).toEqual([expect.objectContaining({ ok: true }), expect.objectContaining({ ok: true })]);
    expect(both.filter((a) => (a as { repeated?: boolean }).repeated)).toHaveLength(1);
    expect(await press(player)).toMatchObject({ ok: true, repeated: true });
    expect(await arrows()).toMatchObject({ quantity: 1, ammoSpent: 1 });
    // The next shot's offer is its own.
    const next = (await shoot()) as unknown as { ammo: { id: string } };
    expect(next.ammo.id).not.toBe(ammo.id);
  });

  it('gives the arrow back where an attack is refused at its roll', async () => {
    // The dice service refuses the roll, after the arrow left the quiver.
    const roll = jest.spyOn(diceService, 'rollForMember').mockResolvedValueOnce({ ok: false, status: 400, error: 'No dice' });
    try { expect(await shoot()).toEqual({ ok: false, error: 'The attack could not be rolled' }); } finally { roll.mockRestore(); }
    expect(await arrows()).toEqual({ name: 'Arrows', quantity: 2 });
  });

  it('gives the arrow back where the attack waited on a reaction card and could not be rolled then', async () => {
    const effects = [{ name: 'Test Guard', source: { kind: 'feature', name: 'Test Guard' }, modifiers: [{ kind: 'reaction', reaction: { on: 'allyAttacked', do: 'disadvantage' } }] }];
    const guard = await prisma.character.create({ data: { userId: otherId, campaignId, name: 'Mira', gameSystem: 'FIFTH_EDITION', data: toJson(sheet({ characterName: 'Mira', featuresAndTraits: [{ name: 'Test Guard', description: '', effects }] })) } });
    fight();
    await place({ mira: { characterId: guard.id, hp: null, statBlock: null, controlledBy: null, disposition: 'hostile' } });
    const card = new Promise<{ id: string }>((resolve) => { gm.once('reaction.offer', resolve); });
    expect((await shoot()).ok).toBe(true);
    expect(await arrows()).toMatchObject({ quantity: 1, ammoSpent: 1 });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens as Extra[]).filter((t) => t.id !== 'troll')) } });
    await call(gm, 'reaction.resolve', { id: (await card).id, choice: 'skip' });
    for (let i = 0; i < 60 && (await arrows())!.quantity !== 2; i++) await new Promise((r) => setTimeout(r, 50));
    expect(await arrows()).toEqual({ name: 'Arrows', quantity: 2 });
  });

  it('takes one for an attack rolled with no target, typed too, and for no other roll', async () => {
    const roll = (extra: Extra = {}, socket = player) => call(socket, 'dice.roll', { expression: '1d20+5', kind: 'attack', purpose: 'Shortbow Attack', characterId: charId, shot: { characterId: charId, attack: 'Shortbow' }, ...extra });
    expect(await roll()).toMatchObject({ ok: true });
    expect(await roll({ expression: '17' })).toMatchObject({ ok: true, warning: 'That was the last of the Arrows' });
    expect(await arrows()).toMatchObject({ quantity: 0, ammoSpent: 2 });
    await setSheet({ inventory: QUIVER });
    await roll({ kind: 'damage' });
    await roll({ shot: undefined });
    await roll({}, other);
    expect(await arrows()).toEqual({ name: 'Arrows', quantity: 2 });
    // Whoever controls the character fires its arrows, and is told no count.
    await place({ brann: { controlledBy: otherId } });
    const theirs = { characterId: undefined, tokenId: 'brann' };
    await roll(theirs, other);
    expect(await roll(theirs, other)).toEqual({ ok: true, id: expect.any(String) });
    expect(await arrows()).toMatchObject({ quantity: 0, ammoSpent: 2 });
    await setSheet({ inventory: QUIVER });
    await automation('auto', { ammoCharges: 'suggest' });
    expect(await offersIn(async () => { expect(await roll(theirs, other)).toEqual({ ok: true, id: expect.any(String) }); })).toEqual([['gm', OFFER()], ['player', OFFER()]]);
    // A token they are not sent gives no control: a hidden one, or one left on the table's layer as their own creature is on the spirits'.
    await automation('auto');
    const unsent: Array<Record<string, Extra>> = [{ brann: { controlledBy: otherId, visible: false } }, { brann: { controlledBy: otherId }, mira: { layer: 'spirit' } }];
    for (const tokens of unsent) {
      await place(tokens);
      expect(await roll({ characterId: undefined }, other)).toMatchObject({ ok: true });
      expect(await arrows()).toEqual({ name: 'Arrows', quantity: 2 });
    }
  });
});
