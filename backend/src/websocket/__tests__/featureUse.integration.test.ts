// Added for Mistwarden on 2027-01-02.
/**
 * What a feature of a DM's own book does as its holder uses it (services/featureUse.ts, `feature.use`), over the socket: slots
 * traded, and what each use must not do. A double press pays once.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { VAMPIRE_FORMS } from '../../__tests__/helpers/srdCreatures';
import { cleanupUsers, createTestUser } from '../../__tests__/helpers/db';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { getBlankCharacterTemplate } from '../../validators/game-systems';
import { readTokens, toJson } from '../../utils/prisma-json';
import { effectSchema } from '../../validators/effects';
import type { Effect, Modifier } from '../../utils/rules/effects/model';
import { clearOffers, type ReactionOffer } from '../../services/reactions';
import { passTime } from '../../services/effectClock';
import { closeForRest } from '../../services/restOffers';
import { clearState, getState, setState } from '../initiativeState';

jest.setTimeout(40000);

type Extra = Record<string, unknown>;
type Answer = { ok: boolean; error?: string; warning?: string; repeated?: true } & Extra;
const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string, playerId: string, otherId: string, campaignId: string, mapId: string, heroId: string, allyId: string;
let gm: ClientSocket, player: ClientSocket, other: ClientSocket;
const said: Record<'gm' | 'player' | 'other', string[]> = { gm: [], player: [], other: [] };
const offers: Record<'player' | 'other', ReactionOffer[]> = { player: [], other: [] };
const sent: Record<'player' | 'other', string[]> = { player: [], other: [] };

const blank = getBlankCharacterTemplate('FIFTH_EDITION' as never) as Extra;
const stat = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });
/** A feature of a DM's own book: what its effect holds, checked as a save of the sheet would. */
const feature = (name: string, modifiers: Modifier[], entry: Extra = {}, more: Partial<Effect> = {}) => ({
  name, description: '', effects: [effectSchema.parse({ name, source: { kind: 'feature', name }, modifiers, ...more })], ...entry,
});
const pool = (max: number, used = 0) => ({ pool: { max, used, recharge: 'long' } });
const uses = (max: number, used = 0, recharge = 'long') => ({ uses: { max, used, recharge } });
const slots = (...levels: Array<[total: number, expended: number]>) => Object.fromEntries(Array.from({ length: 9 }, (_, i) => [String(i + 1), { total: levels[i]?.[0] ?? 0, expended: levels[i]?.[1] ?? 0 }]));
const sheet = (name: string, features: unknown[], extra: Extra = {}) => ({
  ...blank, characterName: name, class: 'Wizard', level: 5, classes: [{ name: 'Wizard', level: 5 }], proficiencyBonus: 3, hp: { current: 20, maximum: 40, temporary: 0 }, conditions: [], activeEffects: [],
  stats: { strength: stat(10), dexterity: stat(10), constitution: stat(10), intelligence: stat(16), wisdom: stat(10), charisma: stat(10) }, featuresAndTraits: features, ...extra,
});
const store = (features: unknown[], extra?: Extra) => prisma.character.update({ where: { id: heroId }, data: { data: toJson(sheet('Vela', features, extra)) } });
type Sheet = { hp: { current: number; temporary: number }; featuresAndTraits: Array<{ uses?: { used: number }; pool?: { used: number } }>; spellcasting: { slots: Record<string, { total: number; expended: number }>; pactSlots?: { expended: number }; createdSlots?: Extra }; inventory?: Array<Extra & { name: string }> };
const read = async (id = heroId) => (await prisma.character.findUniqueOrThrow({ where: { id } })).data as unknown as Sheet;
const spentOf = async (at = 0) => { const f = (await read()).featuresAndTraits[at]; return f.pool?.used ?? f.uses?.used; };
const call = async (socket: ClientSocket, event: string, payload: unknown): Promise<Answer> => {
  const answer = await socket.timeout(10000).emitWithAck(event, payload) as Answer;
  if (!answer.error?.startsWith('Too many')) return answer;
  await new Promise((r) => setTimeout(r, 1000));
  return call(socket, event, payload);
};
const use = (what: Extra, featureName: string, featureIndex = 0, socket = player) => call(socket, 'feature.use', { requestId: randomUUID(), characterId: heroId, featureIndex, featureName, ...what });
async function eventually<T>(readIt: () => Promise<T> | T, ok: (value: T) => boolean): Promise<T> {
  for (let i = 0; i < 60; i += 1) {
    const value = await readIt();
    if (ok(value)) return value;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`never held: ${JSON.stringify(await readIt())}`);
}
const settled = () => new Promise((r) => setTimeout(r, 300));
const rows = () => prisma.activeEffect.findMany({ where: { campaignId }, orderBy: { createdAt: 'asc' } });
const tok = (id: string, x: number, extra: Extra = {}) => ({
  id, name: id, imageUrl: '', position: { x, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0, conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', ...extra,
});
const foe = (id: string, x: number, extra: Extra = {}) => tok(id, x, { disposition: 'hostile', hp: { current: 30, max: 30, temp: 0 }, statBlock: { ac: 1, creatureType: 'Medium humanoid', abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } }, ...extra });
const place = (...tokens: Extra[]) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([tok('hero', 1, { characterId: heroId, controlledBy: playerId, type: 'player' }), tok('ally', 3, { characterId: allyId, controlledBy: otherId, type: 'player' }), ...tokens]) } });
const fight = (...order: string[]) => setState(campaignId, { active: true, round: 1, currentTokenId: order[0], turnId: randomUUID(), combatants: order.map((tokenId) => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: 'npc' as const, ...(tokenId === 'hero' && { characterId: heroId }), ...(tokenId === 'ally' && { characterId: allyId }) })) } as never);
const economy = (tokenId: string) => getState(campaignId).combatants.find((c) => c.tokenId === tokenId)?.economy;
const automation = (value: Extra) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto', attackDamage: 'auto', playerResults: 'auto', standardActions: 'auto', ...value } as never } });

beforeAll(async () => {
  const users = await Promise.all(['gm', 'p', 'o'].map((who) => createTestUser({ email: `feature-use-${who}-${runId}@test.mistwarden.local` })));
  [gmId, playerId, otherId] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Feature use ${runId}`, ownerId: gmId, vibeSettings: {}, gameSystem: 'FIFTH_EDITION', status: 'ACTIVE' } })).id;
  const character = async (userId: string, name: string) => (await prisma.character.create({ data: { userId, campaignId, name, gameSystem: 'FIFTH_EDITION', data: toJson(sheet(name, [])) } })).id;
  [heroId, allyId] = [await character(playerId, 'Vela'), await character(otherId, 'Oda')];
  await prisma.campaignMembership.createMany({ data: [{ userId: gmId, campaignId, role: 'GM', characterIds: [] }, { userId: playerId, campaignId, role: 'PLAYER', characterIds: [heroId] }, { userId: otherId, campaignId, role: 'PLAYER', characterIds: [allyId] }] });
  mapId = (await prisma.map.create({ data: { campaignId, name: 'Yard', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 30, height: 10, gridSize: 50, fogEnabled: false, annotations: [], tokens: [] } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  const spell = (title: string, level: number) => ({ campaignId, name: title, level, school: 'Evocation', classes: ['Wizard'], castingTime: '1 action', range: '60 feet', source: 'custom' });
  await prisma.spellTemplate.createMany({ data: [spell('Test Spark', 0), spell('Test Gleam', 1)] });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
  other = await server.connectAndAuth(await server.loginAs(otherId), campaignId);
  for (const [who, socket] of [['gm', gm], ['player', player], ['other', other]] as const) socket.on('effect.hook', (e: { text: string }) => { said[who].push(e.text); });
  for (const [who, socket] of [['player', player], ['other', other]] as const) {
    socket.on('reaction.offer', (o: ReactionOffer) => { offers[who].push(o); });
    socket.onAny((event: string, payload: unknown) => { sent[who].push(JSON.stringify([event, payload])); });
  }
});

beforeEach(async () => {
  clearOffers();
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.mapArea.deleteMany({ where: { mapId } });
  await automation({});
  await prisma.character.update({ where: { id: allyId }, data: { data: toJson(sheet('Oda', [])) } });
  await place(foe('orc', 2));
  for (const list of [...Object.values(said), ...Object.values(offers), ...Object.values(sent)]) list.length = 0;
});

afterAll(async () => {
  for (const socket of [gm, player, other]) socket?.disconnect();
  await server?.close();
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.spellTemplate.deleteMany({ where: { campaignId } });
  await prisma.itemTemplate.deleteMany({ where: { campaignId } });
  await prisma.campaign.delete({ where: { id: campaignId } });
  await cleanupUsers([gmId, playerId, otherId]);
});

describe('a slot traded for points or uses, and back', () => {
  const TRADE: Modifier = { kind: 'slotTrade', from: 'Test Pool', slot: { costs: [2, 3] }, points: { perLevel: 1, highest: 2 }, action: 'bonus' };
  const trader = (used = 0, extra: Extra = {}, more: Extra = {}) => store([feature('Test Pool', [], pool(5, used)), feature('Test Trade', [TRADE], more)], { spellcasting: { slots: slots([4, 1], [2, 0], [1, 0]) }, ...extra });
  const trade = (way: 'slot' | 'points', level: number, socket = player) => use({ do: 'trade', way, level }, 'Test Trade', 1, socket);

  it('makes a slot that a long rest takes away, for its price and the bonus action', async () => {
    await trader();
    fight('hero', 'orc');
    expect(await trade('slot', 2)).toMatchObject({ ok: true });
    expect([await spentOf(), (await read()).spellcasting.slots['2'], (await read()).spellcasting.createdSlots, economy('hero')?.bonus]).toEqual([3, { total: 3, expended: 0 }, { 2: 1 }, true]);
    // The bonus action is spent: nothing more is taken.
    expect(await trade('slot', 1)).toMatchObject({ ok: false });
    expect(await spentOf()).toBe(3);
  });

  it('gives the points of a slot back, no more than the pool holds', async () => {
    await trader(4);
    expect(await trade('points', 2)).toMatchObject({ ok: true });
    expect([await spentOf(), (await read()).spellcasting.slots['2']]).toEqual([2, { total: 2, expended: 1 }]);
  });

  it('refuses a level above the highest, a full pool, and a price it cannot pay, and takes nothing', async () => {
    await trader(4);
    expect(await trade('slot', 3)).toMatchObject({ ok: false, error: expect.stringContaining('2nd') });
    expect(await trade('points', 3)).toMatchObject({ ok: false, error: expect.stringContaining('2nd') });
    expect(await trade('slot', 1)).toMatchObject({ ok: false, error: expect.stringContaining('1 left') });
    expect([await spentOf(), (await read()).spellcasting.slots]).toEqual([4, slots([4, 1], [2, 0], [1, 0])]);
    await trader(0);
    expect(await trade('points', 1)).toMatchObject({ ok: false, error: expect.stringContaining('full') });
    expect((await read()).spellcasting.slots['1'].expended).toBe(1);
  });

  it('takes one of its own uses for each trade, and stops with the last', async () => {
    await trader(0, {}, uses(1));
    expect(await trade('slot', 1)).toMatchObject({ ok: true });
    expect([await spentOf(0), await spentOf(1)]).toEqual([2, 1]);
    expect(await trade('slot', 1)).toMatchObject({ ok: false });
    expect([await spentOf(0), (await read()).spellcasting.slots['1'].total]).toEqual([2, 5]);
  });

  it('brings a spent slot back for a use of another feature, and only a spent one', async () => {
    const one: Modifier = { kind: 'slotTrade', slot: { costs: [1, 1, 1], spent: true }, points: { each: 1 } };
    await store([feature('Test Shape', [one], uses(2, 0, 'short'))], { spellcasting: { slots: slots([4, 1], [2, 0]) } });
    const shape = (way: string, level: number) => use({ do: 'trade', way, level }, 'Test Shape');
    expect(await shape('slot', 2)).toMatchObject({ ok: false });
    expect(await shape('slot', 1)).toMatchObject({ ok: true });
    expect([await spentOf(), (await read()).spellcasting.slots['1'], (await read()).spellcasting.createdSlots]).toEqual([1, { total: 4, expended: 0 }, undefined]);
    expect(await shape('points', 2)).toMatchObject({ ok: true });
    expect([await spentOf(), (await read()).spellcasting.slots['2']]).toEqual([0, { total: 2, expended: 1 }]);
  });

  it('pays once for a double press, and for two at once what there is', async () => {
    await trader(2);
    const again = { requestId: randomUUID(), characterId: heroId, featureIndex: 1, featureName: 'Test Trade', do: 'trade', way: 'slot', level: 1 };
    const both = await Promise.all([call(player, 'feature.use', again), call(player, 'feature.use', again)]);
    expect(both.filter((a) => a.repeated)).toHaveLength(1);
    expect([await spentOf(), (await read()).spellcasting.slots['1'].total]).toEqual([4, 5]);
    const two = await Promise.all([trade('slot', 1), trade('slot', 1)]);
    expect(two.filter((a) => a.ok)).toHaveLength(0);
    await trader(3);
    expect((await Promise.all([trade('slot', 1), trade('slot', 1)])).filter((a) => a.ok)).toHaveLength(1);
    expect((await read()).spellcasting.slots['1'].total).toBe(5);
  });

  it('is its owner\'s and the DM\'s alone', async () => {
    await trader();
    expect(await trade('slot', 1, other)).toMatchObject({ ok: false });
    expect(await spentOf()).toBe(0);
    expect(await trade('slot', 1, gm)).toMatchObject({ ok: true });
  });
});

describe('a price that is chosen, and what grows with it', () => {
  const name = 'Test Surge';
  const surge = (block: Extra, used = 0) => store([feature(name, [{ kind: 'chosenCost', most: 3, ...block } as Modifier], pool(6, used))]);
  const pay = (points: number, more: Extra = {}, socket = player) => use({ do: 'spend', points, ...more }, name, 0, socket);
  const last = async () => (await rows()).map((r) => ({ on: r.targetCharacterId ?? r.targetTokenId, left: r.remainingRounds, modifiers: (r.effect as unknown as Effect).modifiers }));

  it('gives more hit points, a larger bonus and a longer time for more points', async () => {
    await surge({ does: { tempHp: 4 }, each: { amount: 2 } });
    expect(await pay(1)).toMatchObject({ ok: true });
    expect([await spentOf(), (await read()).hp.temporary]).toEqual([1, 4]);
    expect(await pay(3)).toMatchObject({ ok: true });
    expect([await spentOf(), (await read()).hp.temporary]).toEqual([4, 8]);
    await surge({ does: { modifiers: [{ kind: 'bonus', target: 'ac', amount: 1 }] }, duration: { rounds: 2 }, each: { amount: 1, rounds: 5 } });
    expect(await pay(3)).toMatchObject({ ok: true });
    expect(await last()).toEqual([{ on: heroId, left: 12, modifiers: [{ kind: 'bonus', target: 'ac', amount: 3 }] }]);
  });

  it('rolls more dice against the creature named, which saves, and heals an ally', async () => {
    await surge({ does: { damage: { count: 1, sides: 4 }, type: 'fire' }, to: 'one', feet: 30, each: { dice: 1 } });
    expect(await pay(3, { target: { tokenId: 'orc' } })).toMatchObject({ ok: true });
    expect((await prisma.diceRoll.findFirst({ where: { campaignId, kind: 'damage' }, orderBy: { rolledAt: 'desc' } }))?.expression).toBe('3d4');
    await surge({ does: { damage: { count: 2, sides: 6 }, type: 'cold' }, save: { ability: 'dex', dc: 35 }, to: 'one', feet: 30, each: { dice: 1 } });
    expect(await pay(2, { target: { tokenId: 'orc' } })).toMatchObject({ ok: true });
    await eventually(() => prisma.diceRoll.findFirst({ where: { campaignId, kind: 'damage', expression: '3d6' } }), (r) => !!r);
    await surge({ does: { heal: 5 }, to: 'one', feet: 30, each: { amount: 5 } });
    expect(await pay(2, { target: { characterId: allyId } })).toMatchObject({ ok: true });
    expect([(await read(allyId)).hp.current, (await read()).hp.current]).toEqual([30, 20]);
  });

  it('takes what real dice showed, no total they cannot show, and logs it as typed', async () => {
    await surge({ does: { damage: { count: 1, sides: 4 }, type: 'fire' }, to: 'one', feet: 30, each: { dice: 1 } });
    for (const total of [2, 13]) expect(await pay(3, { target: { tokenId: 'orc' }, typed: { total } })).toMatchObject({ ok: false, error: expect.stringContaining('3 to 12') });
    expect(await spentOf()).toBe(0);
    expect(await pay(3, { target: { tokenId: 'orc' }, typed: { total: 11 } })).toMatchObject({ ok: true });
    const orc = async () => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === 'orc')?.hp?.current;
    expect([await orc(), await spentOf()]).toEqual([19, 3]);
    expect(await prisma.diceRoll.findFirst({ where: { campaignId }, orderBy: { rolledAt: 'desc' } })).toMatchObject({ expression: '11', purpose: `${name} (typed)` });
    await surge({ does: { tempHp: 4 }, each: { amount: 2 } });
    expect(await pay(1, { typed: { total: 4 } })).toMatchObject({ ok: false, error: expect.stringContaining('no dice') });
  });

  it('tells a typed total only to who is sent the creature that used it, its own player here', async () => {
    await surge({ does: { damage: { count: 1, sides: 4 }, type: 'fire' }, to: 'one', feet: 30, each: { dice: 1 } });
    await prisma.map.update({ where: { id: mapId }, data: { fogEnabled: true } });
    try {
      sent.other.length = 0;
      expect(await pay(3, { target: { tokenId: 'hero' }, typed: { total: 9 } })).toMatchObject({ ok: true });
      await settled();
      expect(await prisma.diceRoll.findFirst({ where: { campaignId }, orderBy: { rolledAt: 'desc' } })).toMatchObject({ expression: '9', secret: true });
      expect(sent.other.filter((line) => line.startsWith('["dice.rolled'))).toEqual([]);
      expect(sent.player.filter((line) => line.startsWith('["dice.rolled') && line.includes('(typed)'))).toHaveLength(1);
    } finally {
      await prisma.map.update({ where: { id: mapId }, data: { fogEnabled: false } });
    }
  });

  it('refuses more than it allows or has, fewer than the least, and a creature too far off, and takes nothing', async () => {
    await surge({ least: 2, does: { tempHp: 4 }, each: { amount: 2 }, to: 'one', feet: 5 }, 4);
    await place(foe('orc', 2), foe('far', 20));
    for (const points of [1, 4]) expect(await pay(points, { target: { tokenId: 'orc' } })).toMatchObject({ ok: false, error: expect.stringContaining('2 to 3') });
    expect(await pay(3, { target: { tokenId: 'orc' } })).toMatchObject({ ok: false, error: expect.stringContaining('2 left') });
    expect(await pay(2, { target: { tokenId: 'far' } })).toMatchObject({ ok: false, error: expect.stringContaining('5 feet') });
    expect(await pay(2)).toMatchObject({ ok: false });
    expect(await spentOf()).toBe(4);
  });

  it('answers the same of a creature its player is not sent as of none', async () => {
    await surge({ does: { damage: 3, type: 'fire' }, to: 'one', feet: 60, each: { amount: 1 } });
    await place(foe('lurker', 4, { visible: false }));
    const [hidden, none] = [await pay(1, { target: { tokenId: 'lurker' } }), await pay(1, { target: { tokenId: 'nobody' } })];
    expect(hidden).toEqual(none);
    expect([hidden.ok, await spentOf()]).toEqual([false, 0]);
  });

  it('asks in a fight on Suggest, and spends once, as it is used', async () => {
    await automation({ effects: 'suggest' });
    await surge({ does: { tempHp: 4 }, each: { amount: 2 }, action: 'bonus' });
    fight('hero', 'orc');
    expect(await pay(2)).toMatchObject({ ok: true, asked: true });
    const [offer] = await eventually(() => offers.player, (o) => o.length === 1);
    expect([await spentOf(), (await read()).hp.temporary, economy('hero')?.bonus ?? false]).toEqual([0, 0, false]);
    const both = await Promise.all([1, 2].map(() => call(player, 'reaction.resolve', { id: offer.id, choice: 'use' })));
    expect(both.filter((a) => a.ok)).toHaveLength(1);
    expect([await spentOf(), (await read()).hp.temporary, economy('hero')?.bonus]).toEqual([2, 6, true]);
  });

  it('logs a typed total as typed where a card asks first, once it is used', async () => {
    await automation({ effects: 'suggest' });
    await surge({ does: { damage: { count: 1, sides: 4 }, type: 'fire' }, to: 'one', feet: 30, each: { dice: 1 } });
    fight('hero', 'orc');
    expect(await pay(3, { target: { tokenId: 'orc' }, typed: { total: 10 } })).toMatchObject({ ok: true, asked: true });
    const [offer] = await eventually(() => offers.player, (o) => o.length === 1);
    const typed = () => prisma.diceRoll.count({ where: { campaignId, expression: '10', purpose: `${name} (typed)` } });
    expect([offer, await typed()]).toMatchObject([{ title: name }, 0]);
    expect(await call(player, 'reaction.resolve', { id: offer.id, choice: 'use' })).toMatchObject({ ok: true });
    expect(await typed()).toBe(1);
  });

  it('looks again, as its card is used, at how far off the creature is and whether its player is sent it', async () => {
    await automation({ effects: 'suggest' });
    await surge({ does: { damage: 3, type: 'fire' }, to: 'one', feet: 10, each: { amount: 1 } });
    fight('hero', 'orc');
    expect(await pay(2, { target: { tokenId: 'orc' } })).toMatchObject({ ok: true, asked: true });
    const [offer] = await eventually(() => offers.player, (o) => o.length === 1);
    const press = () => call(player, 'reaction.resolve', { id: offer.id, choice: 'use' });
    await place(foe('orc', 20));
    expect(await press()).toMatchObject({ ok: false, error: expect.stringContaining('10 feet') });
    await place(foe('orc', 2, { visible: false }));
    expect(await press()).toMatchObject({ ok: false });
    expect(await spentOf()).toBe(0);
    await place(foe('orc', 2));
    expect(await press()).toMatchObject({ ok: true });
    expect(await spentOf()).toBe(2);
  });

  it('spends and is only said where effects are kept by hand', async () => {
    await automation({ effects: 'manual' });
    await surge({ does: { tempHp: 4 }, each: { amount: 2 } });
    expect(await pay(2)).toMatchObject({ ok: true });
    await eventually(() => said.player, (s) => s.some((t) => t.includes('6 temporary hit points') && t.includes('by hand')));
    expect([await spentOf(), (await read()).hp.temporary]).toEqual([2, 0]);
  });
});

describe('an ally attacks or moves at once', () => {
  const name = 'Test Signal';
  const signal = (block: Extra = {}) => store([feature(name, [{ kind: 'allyActs', does: ['attack', 'move'], feet: 30, reaction: true, action: 'bonus', ...block } as Modifier], uses(3))]);
  const order = (tokenId = 'ally', socket = player) => use({ do: 'order', target: { tokenId } }, name, 0, socket);
  const answer = (socket: ClientSocket, id: string, more: Extra = { choice: 'use', option: 'attack' }) => call(socket, 'reaction.resolve', { id, ...more });
  const card = () => eventually(() => offers.other[0], (o) => !!o);

  it('asks the ally\'s player, whose reaction it takes as it is used, once', async () => {
    await signal();
    fight('hero', 'ally', 'orc');
    expect(await order()).toMatchObject({ ok: true, asked: true });
    const offer = await card();
    expect([offer.reactorTokenId, offer.options?.map((o) => o.key), offers.player.length]).toEqual(['ally', ['attack', 'move'], 0]);
    expect([await spentOf(), economy('hero')?.bonus, economy('ally')?.reaction ?? false]).toEqual([1, true, false]);
    expect(await answer(player, offer.id)).toMatchObject({ ok: false });
    expect((await Promise.all([answer(other, offer.id), answer(other, offer.id)])).filter((a) => a.ok)).toHaveLength(1);
    expect(economy('ally')?.reaction).toBe(true);
    await eventually(() => said.other, (s) => s.some((t) => t.includes('attack')));
  });

  it('takes no reaction where the rule asks for none, nor where the ally lets it pass', async () => {
    await signal({ reaction: undefined, does: ['move'] });
    fight('hero', 'ally', 'orc');
    await order();
    expect(await answer(other, (await card()).id, { choice: 'use' })).toMatchObject({ ok: true });
    expect(economy('ally')?.reaction ?? false).toBe(false);
    await signal();
    fight('hero', 'ally', 'orc');
    offers.other.length = 0;
    await order();
    expect(await answer(other, (await card()).id, { choice: 'skip' })).toMatchObject({ ok: true });
    expect(economy('ally')?.reaction ?? false).toBe(false);
  });

  it('asks nobody who has no reaction, is down, a foe, too far off or its own user, and takes nothing', async () => {
    await signal({ feet: 10 });
    fight('hero', 'ally', 'orc');
    for (const id of ['orc', 'hero']) expect(await order(id)).toMatchObject({ ok: false });
    setState(campaignId, { ...getState(campaignId), combatants: getState(campaignId).combatants.map((c) => (c.tokenId === 'ally' ? { ...c, economy: { ...economy('ally'), reaction: true } } : c)) } as never);
    expect(await order()).toMatchObject({ ok: false, error: expect.stringContaining('reaction') });
    await prisma.character.update({ where: { id: allyId }, data: { data: toJson(sheet('Oda', [], { hp: { current: 0, maximum: 40, temporary: 0 } })) } });
    fight('hero', 'ally', 'orc');
    expect(await order()).toMatchObject({ ok: false });
    await prisma.character.update({ where: { id: allyId }, data: { data: toJson(sheet('Oda', [])) } });
    await signal({ feet: 5 });
    expect(await order()).toMatchObject({ ok: false, error: expect.stringContaining('5 feet') });
    expect([await spentOf(), economy('hero')?.bonus ?? false, offers.other.length]).toEqual([0, false, 0]);
  });

  it('tells the DM alone of a hidden effect that keeps the ally from reacting', async () => {
    await signal();
    fight('hero', 'ally', 'orc');
    await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: allyId, hidden: true, effect: toJson({ name: 'Test Hex', source: { kind: 'spell', name: 'Test Hex' }, modifiers: [{ kind: 'noReactions' }] }) } });
    const told = await order();
    // The same answer as where a card went out.
    expect(told).toMatchObject({ ok: true, asked: true });
    await eventually(() => said.gm, (s) => s.some((t) => t.includes(name) && t.includes('hidden')));
    expect([offers.other.length, JSON.stringify([told, said.player, said.other]).includes('hidden')]).toEqual([0, false]);
  });

  it.each([['token', { conditions: ['Stunned'], hiddenConditions: ['stunned'] }, {}], ['sheet', {}, { conditions: ['Stunned'], hiddenConditions: ['stunned'] }]])('tells the DM alone of a condition only the DM sees on its %s', async (_where, onToken, onSheet) => {
    await signal();
    await prisma.character.update({ where: { id: allyId }, data: { data: toJson(sheet('Oda', [], onSheet)) } });
    const tokens = readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).map((t) => (t.id === 'ally' ? { ...t, ...onToken } : t));
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens) } });
    fight('hero', 'ally', 'orc');
    const told = await order();
    expect(told).toMatchObject({ ok: true, asked: true });
    await eventually(() => said.gm, (s) => s.some((t) => t.includes(name) && t.includes('hidden')));
    expect([offers.other.length, /stunned|incapacitated/i.test(JSON.stringify([told, said.player, said.other]))]).toEqual([0, false]);
  });

  it('asks no ally who cannot act, where the rule takes no reaction either, and lets one without a reaction act', async () => {
    await signal({ reaction: undefined });
    fight('hero', 'ally', 'orc');
    await prisma.character.update({ where: { id: allyId }, data: { data: toJson(sheet('Oda', [], { conditions: ['Stunned'] })) } });
    expect(await order()).toMatchObject({ ok: false });
    expect([await spentOf(), offers.other.length]).toEqual([0, 0]);
    await prisma.character.update({ where: { id: allyId }, data: { data: toJson(sheet('Oda', [])) } });
    setState(campaignId, { ...getState(campaignId), combatants: getState(campaignId).combatants.map((c) => (c.tokenId === 'ally' ? { ...c, economy: { ...economy('ally'), reaction: true } } : c)) } as never);
    expect(await order()).toMatchObject({ ok: true, asked: true });
    // Stunned while the card is open: it does not act by it.
    const { id } = await card();
    await prisma.character.update({ where: { id: allyId }, data: { data: toJson(sheet('Oda', [], { conditions: ['Stunned'], hiddenConditions: ['stunned'] })) } });
    expect(await answer(other, id)).toEqual({ ok: false, error: 'It cannot act now' });
    await eventually(() => said.gm, (s) => s.some((t) => t.includes(name) && t.includes('hidden')));
  });

  it.each([[true], [undefined]])('refuses an ally in a form that takes no actions, without naming the form, and takes nothing (reaction: %s)', async (reaction) => {
    await signal({ reaction });
    await place(foe('orc', 2), foe('guest', 4, { disposition: 'friendly', statBlock: VAMPIRE_FORMS, creatureState: { form: { name: 'mist', size: { width: 1, height: 1 } } } }));
    fight('hero', 'guest', 'orc');
    const told = await order('guest');
    expect(told).toMatchObject({ ok: false, error: expect.stringContaining('form') });
    expect([told.error!.includes('mist'), await spentOf(), economy('hero')?.bonus ?? false]).toEqual([false, 0, false]);
  });

  it('tells the DM where such a condition came while the card was open', async () => {
    await signal();
    fight('hero', 'ally', 'orc');
    await order();
    const { id } = await card();
    await prisma.character.update({ where: { id: allyId }, data: { data: toJson(sheet('Oda', [], { conditions: ['Stunned'], hiddenConditions: ['stunned'] })) } });
    expect(await answer(other, id)).toEqual({ ok: false, error: 'It cannot take reactions now' });
    await eventually(() => said.gm, (s) => s.some((t) => t.includes(name) && t.includes('hidden')));
    expect(economy('ally')?.reaction ?? false).toBe(false);
  });

  it('is only said where effects are kept by hand, and outside a fight', async () => {
    await automation({ effects: 'manual' });
    await signal();
    fight('hero', 'ally', 'orc');
    expect(await order()).toMatchObject({ ok: true });
    await eventually(() => said.other, (s) => s.some((t) => t.includes('by hand')));
    clearState(campaignId);
    await automation({});
    expect(await order()).toMatchObject({ ok: true });
    expect(offers.other).toHaveLength(0);
  });
});

describe('a ward with hit points of its own', () => {
  const name = 'Test Aegis';
  const aegis = (absorb: Extra = {}, features: unknown[] = []) => store([feature(name, [{ kind: 'heal', to: 'one', feet: 30, gives: { modifiers: [{ kind: 'absorb', points: { ability: 'int', min: 1 }, ...absorb }], duration: { until: 'long' }, single: true } } as Modifier], uses(3)), ...features]);
  const ward = (target: Extra, socket = player) => call(socket, 'feature.heal', { requestId: randomUUID(), characterId: heroId, featureIndex: 0, featureName: name, targets: [target] });
  const hit = (tokenId: string, amount: number) => call(gm, 'token.damage', { mapId, tokenId, parts: [{ amount, type: 'fire' }] });
  const hurt = (characterId: string, amount: number) => call(gm, 'character.hp.update', { characterId, delta: -amount });
  const tokenHp = async (id: string) => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === id)?.hp?.current;
  const left = async () => (await rows()).map((r) => (r.effect as unknown as Effect).absorbed ?? 0);
  const friend = foe('friend', 4, { disposition: 'friendly' });

  it('takes the damage of another creature first, and is gone with its last point', async () => {
    await aegis();
    await place(friend);
    expect(await ward({ tokenId: 'friend' })).toMatchObject({ ok: true });
    expect((await rows())[0].effect).toMatchObject({ modifiers: [{ kind: 'absorb', points: 3 }] });
    await hit('friend', 2);
    expect([await tokenHp('friend'), await left()]).toEqual([30, [2]]);
    await hit('friend', 5);
    expect([await tokenHp('friend'), await rows()]).toEqual([26, []]);
  });

  it('does the same for a character, before its temporary hit points, and leaves other creatures alone', async () => {
    await aegis();
    await prisma.character.update({ where: { id: allyId }, data: { data: toJson(sheet('Oda', [], { hp: { current: 20, maximum: 40, temporary: 4 } })) } });
    await ward({ characterId: allyId });
    await hit('orc', 2);
    expect([await tokenHp('orc'), await left()]).toEqual([28, [0]]);
    await hurt(allyId, 5);
    expect([(await read(allyId)).hp, await rows()]).toMatchObject([{ current: 20, temporary: 2 }, []]);
  });

  it('takes nothing where effects are kept by hand', async () => {
    await aegis();
    await place(friend);
    await ward({ tokenId: 'friend' });
    await automation({ effects: 'manual' });
    await hit('friend', 2);
    expect([await tokenHp('friend'), await left()]).toEqual([28, [0]]);
  });

  it('stays at 0 points and is refilled by the spells its rule names, no others, never above its points', async () => {
    const refill = feature('Test Mending', [], {}, { trigger: { on: 'castSpell', spell: { least: 1 }, action: { refill: name, perSpellLevel: 2 } } });
    await aegis({ stays: true }, [refill]);
    await place(friend);
    await ward({ tokenId: 'friend' });
    await hit('friend', 4);
    expect([await tokenHp('friend'), await left()]).toEqual([29, [3]]);
    const cast = (slotLevel: number, spell: string) => call(player, 'combat.request', { kind: 'cast', mapId, actorTokenId: 'hero', targetTokenIds: [], spell: { name: spell, ...(slotLevel > 0 && { slotLevel }) } });
    await cast(0, 'Test Spark');
    await cast(1, 'Test Gleam');
    await eventually(left, ([n]) => n === 1);
    await cast(1, 'Test Gleam');
    await eventually(left, ([n]) => n === 0);
  });

  it('refills the pool of a feature that is its holder\'s own ward', async () => {
    await store([feature('Test Shell', [{ kind: 'absorb' }], pool(6, 5)), feature('Test Mending', [], uses(1), { trigger: { on: 'used', used: 'Test Rest', action: { refill: 'Test Shell', amount: 4 } } }), feature('Test Rest', [{ kind: 'chosenCost', most: 1, does: { tempHp: 1 }, each: { amount: 1 } } as Modifier], uses(2))]);
    await use({ do: 'spend', points: 1 }, 'Test Rest', 2);
    await eventually(() => spentOf(0), (n) => n === 1);
  });

  it('comes back with the rest it names, and not with a shorter one', async () => {
    await aegis({ stays: true, refills: 'long' });
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await place(friend);
    await prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'friend', effect: toJson({ name, source: { kind: 'feature', name }, modifiers: [{ kind: 'absorb', points: 3, stays: true, refills: 'long' }], absorbed: 3 }) } });
    await call(gm, 'time.pass', { rest: 'short' });
    expect(await left()).toEqual([3]);
    await call(gm, 'time.pass', { rest: 'long' });
    await eventually(left, ([n]) => n === 0);
  });

  it('keeps what was written to the ward while the rest waited for it', async () => {
    await place(friend);
    const ward = { name, source: { kind: 'feature', name }, modifiers: [{ kind: 'absorb', points: 3, stays: true, refills: 'long' }], absorbed: 1 };
    const { id } = await prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'friend', effect: toJson(ward) } });
    let passed: Promise<Answer> | undefined;
    await prisma.$transaction(async (tx) => {
      await tx.activeEffect.update({ where: { id }, data: { effect: toJson({ ...ward, modifiers: [{ ...ward.modifiers[0], points: 9 }], absorbed: 3 }) } });
      passed = call(gm, 'time.pass', { rest: 'long' });
      await settled();
    });
    expect(await passed).toMatchObject({ ok: true });
    expect((await rows())[0].effect).toMatchObject({ modifiers: [{ points: 9 }] });
    expect(await left()).toEqual([0]);
  });

  it('counts two hits at once one after the other', async () => {
    await aegis({ stays: true });
    await place(friend);
    await ward({ tokenId: 'friend' });
    await Promise.all([hit('friend', 2), hit('friend', 2)]);
    expect([await tokenHp('friend'), await left()]).toEqual([29, [3]]);
  });

  it('tells its points to who plays the creature or gave it, and to the DM, and to no other player', async () => {
    await aegis({ stays: true });
    await place(friend);
    await ward({ tokenId: 'friend' });
    sent.other.length = 0;
    sent.player.length = 0;
    await hit('friend', 2);
    await eventually(() => sent.player, (all) => all.some((s) => s.includes('effects.state') && s.includes('"absorbed":2')));
    await eventually(() => sent.other, (all) => all.some((s) => s.includes('effects.state')));
    expect(sent.other.some((s) => s.includes('absorbed') || s.includes('"points"'))).toBe(false);
  });
});

describe('dice rolled ahead of time', () => {
  const name = 'Test Omen';
  type Die = { id: string; sides: number; value: number; feature: string };
  const omen = (block: Extra = {}, entry: Extra = uses(1), extra: Extra = {}) => store([feature(name, [{ kind: 'rollAhead', count: 3, sides: 6, does: 'add', on: ['check', 'save'], ...block } as Modifier], entry)], extra);
  const held = async () => ((await read()) as unknown as { aheadDice?: Die[] }).aheadDice ?? [];
  const die = (id: string, value: number, sides = 6): Die => ({ id, sides, value, feature: name });
  const roll = (id: string, more: Extra = {}, socket = player) => call(socket, 'dice.roll', { expression: '1d1+2', kind: 'check', purpose: 'Test check', ahead: { characterId: heroId, id }, ...more });
  const newest = () => prisma.diceRoll.findFirstOrThrow({ where: { campaignId }, orderBy: { rolledAt: 'desc' } });

  it('rolls as many as it says, of its own size, for a use, in place of the older ones', async () => {
    await omen({}, uses(1), { aheadDice: [die('old', 2), { ...die('kept', 3), feature: 'Test Other' }] });
    expect(await use({ do: 'rollAhead' }, name)).toMatchObject({ ok: true });
    const now = await held();
    expect(now.map((d) => d.feature)).toEqual(['Test Other', name, name, name]);
    expect(now.slice(1).every((d) => d.sides === 6 && d.value >= 1 && d.value <= 6)).toBe(true);
    expect([await spentOf(), (await newest()).secret, (await newest()).expression]).toEqual([1, true, '3d6']);
    // No use is left: the dice stay.
    expect(await use({ do: 'rollAhead' }, name)).toMatchObject({ ok: false });
    expect(await held()).toEqual(now);
  });

  it('takes what real dice showed, as many as it rolls and no face they do not have, and says what they are', async () => {
    await omen();
    expect(await use({ do: 'rollAhead', ask: true }, name)).toMatchObject({ ok: true, expression: '3d6' });
    for (const typed of [[1, 2], [1, 2, 7]]) expect(await use({ do: 'rollAhead', typed }, name)).toMatchObject({ ok: false, error: expect.stringContaining('3d6') });
    expect([await held(), await spentOf()]).toEqual([[], 0]);
    expect(await use({ do: 'rollAhead', typed: [2, 5, 6] }, name)).toMatchObject({ ok: true });
    expect([(await held()).map((d) => d.value), await spentOf()]).toEqual([[2, 5, 6], 1]);
    expect(await newest()).toMatchObject({ result: 13, secret: true, purpose: expect.stringContaining('(typed)') });
  });

  it('is over with the long rest the DM lets pass, not with a short one, and by hand the DM is told', async () => {
    await omen({}, uses(1), { aheadDice: [die('a', 5)] });
    await call(gm, 'time.pass', { rest: 'short' });
    expect(await held()).toHaveLength(1);
    // Nor with the part of a night an encounter broke off (services/nightWatch.ts).
    await passTime(server.io, campaignId, { rest: 'long' }, { minutes: 60, over: false });
    expect(await held()).toHaveLength(1);
    await automation({ effectClock: 'manual' });
    await call(gm, 'time.pass', { rest: 'long' });
    await eventually(() => said.gm, (s) => s.some((t) => t.includes(name) && t.includes('rolled ahead')));
    expect(await held()).toHaveLength(1);
    await automation({});
    await call(gm, 'time.pass', { rest: 'long' });
    expect(await eventually(held, (d) => d.length === 0)).toEqual([]);
  });

  it('keeps those rolled after the sheet took the rest the DM passes now, and not once other time has passed', async () => {
    const own = () => omen({}, uses(1), { aheadDice: [die('new', 5)] });
    await own();
    closeForRest(campaignId, heroId, 'long', null);
    await call(gm, 'time.pass', { rest: 'long' });
    await settled();
    expect(await held()).toHaveLength(1);
    closeForRest(campaignId, heroId, 'long', null);
    await call(gm, 'time.pass', { minutes: 60 });
    await call(gm, 'time.pass', { rest: 'long' });
    expect(await eventually(held, (d) => d.length === 0)).toEqual([]);
  });

  it('rolls nothing for a feature that counts no uses', async () => {
    await omen({}, {});
    expect(await use({ do: 'rollAhead' }, name)).toMatchObject({ ok: false });
    expect(await held()).toEqual([]);
  });

  it('adds one to a roll it is for, once, and no other player reads what is left', async () => {
    await omen({}, uses(1), { aheadDice: [die('a', 5), die('b', 1)] });
    const both = await Promise.all([roll('a'), roll('a')]);
    expect(both.filter((a) => a.ok)).toHaveLength(1);
    expect([(await newest()).result, (await held()).map((d) => d.id)]).toEqual([8, ['b']]);
    expect(await roll('b', { kind: 'attack' })).toMatchObject({ ok: false });
    expect(await roll('b', {}, other)).toMatchObject({ ok: false });
    expect(await held()).toHaveLength(1);
    await settled();
    expect(sent.other.some((s) => s.includes('aheadDice'))).toBe(false);
    expect(sent.player.some((s) => s.includes('aheadDice'))).toBe(true);
  });

  it('stands for the d20 of a plain d20 test, and is taken off another roll', async () => {
    await omen({ sides: 20, does: 'replace', on: undefined }, uses(1), { aheadDice: [die('d', 17, 20)] });
    expect(await roll('d', { expression: '2d20kh1+2' })).toMatchObject({ ok: false });
    expect(await roll('d', { expression: '1d20+2' })).toMatchObject({ ok: true });
    expect((await newest()).result).toBe(19);
    await omen({ does: 'subtract' }, uses(1), { aheadDice: [die('a', 2)] });
    expect(await roll('a', { expression: '1d1+5' })).toMatchObject({ ok: true });
    expect((await newest()).result).toBe(4);
  });

  it('is used as often a turn as it says, and again in the next', async () => {
    await omen({ perTurn: 1 }, uses(1), { aheadDice: [die('a', 1), die('b', 2), die('c', 3)] });
    fight('hero', 'orc');
    expect((await Promise.all([roll('a'), roll('b')])).filter((a) => a.ok)).toHaveLength(1);
    expect(await held()).toHaveLength(2);
    setState(campaignId, { ...getState(campaignId), turnId: randomUUID(), currentTokenId: 'orc' } as never);
    expect(await roll('c')).toMatchObject({ ok: true });
    expect(await held()).toHaveLength(1);
  });

  it('is spent on another\'s roll by a word to the DM', async () => {
    await omen({}, uses(1), { aheadDice: [die('a', 4)] });
    expect(await use({ do: 'spendAhead', die: 'a' }, name)).toMatchObject({ ok: true });
    await eventually(() => said.gm, (s) => s.some((t) => t.includes(name) && t.includes('4')));
    expect([await held(), await use({ do: 'spendAhead', die: 'a' }, name)]).toMatchObject([[], { ok: false }]);
  });
});

describe('an item a feature makes', () => {
  const name = 'Test Craft';
  const craft = (block: Extra = {}, entry: Extra = uses(5), extra: Extra = {}) => store([feature(name, [{ kind: 'makesItem', item: { name: 'Test Charm', quantity: 2, notes: 'Warm to the touch' }, atMost: 2, ...block } as Modifier], entry)], extra);
  const make = (requestId = randomUUID()) => call(player, 'feature.use', { requestId, characterId: heroId, featureIndex: 0, featureName: name, do: 'make' });
  const bag = async (id = heroId) => ((await read(id)).inventory ?? []).map((r) => r.name);

  it('puts it in the inventory for a use, for good, and once for a double press', async () => {
    await craft({}, uses(5), { inventory: [{ name: 'Rope', quantity: 1 }] });
    const requestId = randomUUID();
    expect((await Promise.all([make(requestId), make(requestId)])).every((a) => a.ok)).toBe(true);
    expect([await bag(), await spentOf(), await rows()]).toEqual([['Rope', 'Test Charm'], 1, []]);
    expect((await read()).inventory![1]).toMatchObject({ quantity: 2, notes: 'Warm to the touch', madeBy: { feature: name } });
  });

  it('makes no more than may exist at once, those given away counted, or the oldest goes', async () => {
    await craft({ atMost: 1 });
    await make();
    const row = (await read()).inventory![0];
    await prisma.character.update({ where: { id: allyId }, data: { data: toJson(sheet('Oda', [], { inventory: [row] })) } });
    await craft({ atMost: 1 });
    expect(await make()).toMatchObject({ ok: false, error: expect.stringContaining('1') });
    expect([await bag(), await spentOf()]).toEqual([[], 0]);
    await craft({ atMost: 1, oldestGoes: true });
    expect(await make()).toMatchObject({ ok: true });
    expect([await bag(), await bag(allyId)]).toEqual([['Test Charm'], []]);
  });

  it('is gone with the time it has, whoever carries it, and nothing else with it', async () => {
    await craft({ lasts: { rounds: 10 } }, uses(5), { inventory: [{ name: 'Test Charm', quantity: 1 }] });
    await make();
    await make();
    expect(await rows()).toHaveLength(2);
    const [, first, second] = (await read()).inventory!;
    await prisma.character.update({ where: { id: allyId }, data: { data: toJson(sheet('Oda', [], { inventory: [first] })) } });
    await craft({ lasts: { rounds: 10 } }, uses(5), { inventory: [{ name: 'Test Charm', quantity: 1 }, second] });
    await call(gm, 'time.pass', { minutes: 1 });
    await eventually(() => bag(allyId), (b) => b.length === 0);
    expect((await read()).inventory).toMatchObject([{ name: 'Test Charm', quantity: 1 }]);
    expect(await rows()).toHaveLength(0);
  });

  it('goes as its effect is ended by hand, and its effect as the oldest gives way', async () => {
    await craft({ lasts: { until: 'long' }, atMost: 1, oldestGoes: true });
    await make();
    await make();
    const [row, ...more] = await rows();
    expect([more, await bag()]).toEqual([[], ['Test Charm']]);
    expect(await call(player, 'effect.end', { id: row.id })).toMatchObject({ ok: true });
    await eventually(bag, (b) => b.length === 0);
  });

  it('takes nothing another made, by an effect that only names it', async () => {
    const row = { name: 'Test Charm', quantity: 1, madeBy: { feature: name, id: 'theirs', maker: 'someone', at: 1 } };
    await prisma.character.update({ where: { id: allyId }, data: { data: toJson(sheet('Oda', [], { inventory: [row] })) } });
    const effect = { name, source: { kind: 'feature', name, id: 'named:made:theirs' }, modifiers: [] };
    expect(await call(player, 'effect.apply', { targets: [{ characterId: heroId }], sourceCharacterId: heroId, effect })).toMatchObject({ ok: false });
    const { id } = await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: heroId, sourceCharacterId: heroId, effect: toJson(effect) } });
    expect(await call(player, 'effect.end', { id })).toMatchObject({ ok: true });
    await settled();
    expect(await bag(allyId)).toEqual(['Test Charm']);
  });

  it('is the library\'s own row where the library has one its player may read', async () => {
    await prisma.itemTemplate.create({ data: { id: randomUUID(), campaignId, name: 'Test Blade', kind: 'weapon', damage: '1d8 slashing', properties: ['Versatile (1d10)'], source: 'custom', createdById: gmId } });
    await prisma.itemTemplate.create({ data: { id: randomUUID(), campaignId, name: 'Test Relic', kind: 'weapon', damage: '3d12 force', properties: [], source: 'custom', createdById: gmId, hidden: true } });
    await craft({ item: { name: 'Test Blade' } });
    await make();
    await craft({ item: { name: 'Test Relic' } }, uses(5), { inventory: (await read()).inventory });
    await make();
    expect((await read()).inventory).toMatchObject([{ name: 'Test Blade', damage: '1d8 slashing' }, { name: 'Test Relic' }]);
    expect(JSON.stringify((await read()).inventory)).not.toContain('3d12');
  });

  it('is read as its player may read the library also where the DM uses the feature for them', async () => {
    await prisma.itemTemplate.create({ data: { id: randomUUID(), campaignId, name: 'Test Idol', kind: 'weapon', damage: '5d12 force', properties: [], source: 'custom', createdById: gmId, hidden: true } });
    await craft({ item: { name: 'Test Idol' } });
    expect(await use({ do: 'make' }, name, 0, gm)).toMatchObject({ ok: true });
    const { inventory } = await read();
    expect(inventory).toMatchObject([{ name: 'Test Idol' }]);
    expect(JSON.stringify(inventory)).not.toMatch(/5d12|libraryItemId/);
  });

  it('is read as a DM may read it on the sheet of a second DM, whichever of them presses', async () => {
    await prisma.itemTemplate.create({ data: { id: randomUUID(), campaignId, name: 'Test Censer', kind: 'weapon', damage: '5d12 force', properties: [], source: 'custom', createdById: gmId, hidden: true } });
    await craft({ item: { name: 'Test Censer' } });
    const seat = (role: 'GM' | 'PLAYER') => prisma.campaignMembership.update({ where: { userId_campaignId: { userId: playerId, campaignId } }, data: { role } });
    await seat('GM');
    try {
      expect(await use({ do: 'make' }, name, 0, gm)).toMatchObject({ ok: true });
    } finally {
      await seat('PLAYER');
    }
    expect(JSON.stringify((await read()).inventory)).toContain('5d12');
  });
});

describe('a creature\'s defenses shown to who asks', () => {
  const name = 'Test Insight';
  const insight = (entry: Extra = uses(3)) => store([feature(name, [{ kind: 'showsDefenses', feet: 30, action: 'bonus' } as Modifier], entry)]);
  const look = (target: Extra, socket = player) => use({ do: 'study', target }, name, 0, socket);
  const stone = foe('stone', 4, { statBlock: { ac: 10, creatureType: 'Medium construct', abilities: { str: 10 }, damageImmunities: 'poison', damageResistances: 'fire; bludgeoning, piercing, and slashing from nonmagical attacks that aren\'t adamantine', damageVulnerabilities: 'thunder', conditionImmunities: 'charmed, poisoned' } });
  const hold = (target: Extra, modifiers: unknown[], hidden = false) => prisma.activeEffect.create({ data: { campaignId, ...target, hidden, effect: toJson({ name: 'Test Veil', source: { kind: 'spell', name: 'Test Veil' }, modifiers }) } });

  it('tells its player alone what the stat block and the table\'s effects say, for its price', async () => {
    await insight();
    await place(stone);
    await hold({ targetTokenId: 'stone' }, [{ kind: 'resist', damage: ['cold'], level: 'resistance' }]);
    fight('hero', 'stone');
    expect(await look({ tokenId: 'stone' })).toMatchObject({ ok: true, shown: {
      immunities: ['poison'], resistances: ['cold', 'fire', 'bludgeoning, piercing, slashing from nonmagical attacks that aren\'t adamantine'], vulnerabilities: ['thunder'], conditions: ['Charmed', 'Poisoned'],
    } });
    expect([await spentOf(), economy('hero')?.bonus]).toEqual([1, true]);
    await settled();
    expect(sent.other.some((s) => /thunder|adamantine|Test Insight: /.test(s))).toBe(false);
    expect(said.gm.some((t) => t.includes(name) && t.includes('thunder'))).toBe(true);
  });

  it('reads a character\'s own sheet', async () => {
    await insight();
    await prisma.character.update({ where: { id: allyId }, data: { data: toJson(sheet('Oda', [feature('Test Hide', [{ kind: 'resist', damage: ['acid'], level: 'immunity' }])])) } });
    expect(await look({ characterId: allyId })).toMatchObject({ ok: true, shown: { immunities: ['acid'], resistances: [], vulnerabilities: [], conditions: [] } });
  });

  it('leaves out what an effect hidden from the players gives, and tells the DM', async () => {
    await insight();
    await place(stone);
    await hold({ targetTokenId: 'stone' }, [{ kind: 'resist', damage: ['psychic'], level: 'immunity' }], true);
    const told = await look({ tokenId: 'stone' });
    expect([told.ok, JSON.stringify(told).includes('psychic')]).toEqual([true, false]);
    await eventually(() => said.gm, (s) => s.some((t) => t.includes('psychic') && t.includes('hidden')));
    expect(JSON.stringify([said.player, sent.player])).not.toContain('psychic');
  });

  it('leaves out what a condition only the DM sees on a sheet gives, and tells the DM', async () => {
    await insight();
    await prisma.character.update({ where: { id: allyId }, data: { data: toJson(sheet('Oda', [], { conditions: ['Petrified'], hiddenConditions: ['petrified'] })) } });
    expect(await look({ characterId: allyId })).toMatchObject({ ok: true, shown: { immunities: [], resistances: [], vulnerabilities: [], conditions: [] } });
    await eventually(() => said.gm, (s) => s.some((t) => t.includes('left out') && t.includes('all damage')));
  });

  it('names no creature its player is not sent, reaches no farther than it says, and then costs nothing', async () => {
    await insight();
    await place({ ...stone, id: 'lurker', visible: false }, { ...stone, id: 'far', position: { x: 20, y: 1 } });
    expect(await look({ tokenId: 'lurker' })).toEqual(await look({ tokenId: 'nobody' }));
    expect(await look({ tokenId: 'far' })).toMatchObject({ ok: false, error: expect.stringContaining('30 feet') });
    expect(await spentOf()).toBe(0);
  });

  it('leaves it to the DM where effects are kept by hand', async () => {
    await automation({ effects: 'manual' });
    await insight();
    await place(stone);
    const told = await look({ tokenId: 'stone' });
    expect([told.ok, told.shown]).toEqual([true, undefined]);
    await eventually(() => said.gm, (s) => s.some((t) => t.includes('thunder')));
  });
});

describe('an aura or an area placed at a point', () => {
  const name = 'Test Beacon';
  const LAST = { rounds: 10 };
  const beacon = (block: Extra = {}, entry: Extra = uses(5)) => store([feature(name, [{ kind: 'placesArea', feet: 10, range: 60, lasts: LAST, grants: { resist: ['fire'] }, ...block } as Modifier], entry)]);
  /** The middle of a square in map pixels, whose rows count from the bottom of a map ten squares high. */
  const at = (x: number, y = 1) => ({ x: x * 50 + 25, y: (10 - y) * 50 - 25 });
  const put = (x: number, socket = player) => use({ do: 'place', mapId, at: at(x) }, name, 0, socket);
  const areas = () => prisma.mapArea.findMany({ where: { mapId } });
  /** Who has the aura now, by token or character. */
  const inside = async () => (await rows()).filter((r) => (r.effect as unknown as Effect).source.kind === 'area').map((r) => (r.targetCharacterId === heroId ? 'hero' : r.targetCharacterId === allyId ? 'ally' : r.targetTokenId)).sort();
  const move = (areaId: string, x: number, socket = player) => call(socket, 'area.move', { mapId, areaId, to: at(x) });

  it('gives its grants to its holder\'s side about the point, not about its holder, for a use', async () => {
    await beacon();
    await place(foe('orc', 4));
    expect(await put(4)).toMatchObject({ ok: true });
    expect(await eventually(inside, (who) => who.length > 0)).toEqual(['ally']);
    expect([await spentOf(), await areas()]).toMatchObject([1, [{ label: name, shape: 'sphere', sizeFt: 10, casterCharacterId: heroId, followTokenId: null }]]);
    // Who walks out of it has it no more, and its holder who walks in has it.
    gm.emit('token.move.end', { mapId, tokenId: 'ally', x: 12, y: 1 });
    await eventually(inside, (who) => who.length === 0);
    gm.emit('token.move.end', { mapId, tokenId: 'hero', x: 5, y: 1 });
    expect(await eventually(inside, (who) => who.length > 0)).toEqual(['hero']);
  });

  it('reaches enemies where it says so, and ends with its effect, as its effect ends with it', async () => {
    await beacon({ reach: 'enemies', grants: { speed: 0 } });
    await place(foe('orc', 4));
    await put(4);
    expect(await eventually(inside, (who) => who.length > 0)).toEqual(['orc']);
    const own = (await rows()).find((r) => r.targetCharacterId === heroId)!;
    await call(player, 'effect.end', { id: own.id });
    await eventually(async () => [(await areas()).length, (await rows()).length], ([a, r]) => a === 0 && r === 0);
    await put(4);
    const [area] = await areas();
    await call(gm, 'area:remove', { mapId, areaId: area.id });
    await eventually(rows, (left) => left.length === 0);
  });

  it('is over with its time, and a new one takes the place of the old', async () => {
    await beacon();
    await put(4);
    const [old] = await areas();
    await put(10);
    const now = await eventually(areas, (all) => all.length === 1 && all[0].id !== old.id);
    expect(now[0].anchorX).toBe(525);
    expect((await rows()).filter((r) => r.targetCharacterId === heroId)).toHaveLength(1);
    await call(gm, 'time.pass', { minutes: 1 });
    await eventually(async () => [(await areas()).length, (await rows()).length], ([a, r]) => a === 0 && r === 0);
  });

  it('is moved by its holder alone, as far as it says, for its action', async () => {
    await beacon({ move: { feet: 30, cost: 'bonus' } });
    await put(2);
    const [{ id }] = await areas();
    fight('hero', 'orc');
    expect(await move(id, 6, other)).toMatchObject({ ok: false });
    expect(await move(id, 20)).toMatchObject({ ok: true });
    expect([(await areas())[0].anchorX, economy('hero')?.bonus]).toEqual([425, true]);
    expect(await move(id, 9)).toMatchObject({ ok: false });
    await beacon();
    clearState(campaignId);
    await put(2);
    const fixed = await eventually(areas, (all) => all.length === 1 && all[0].id !== id);
    expect(await move(fixed[0].id, 6)).toMatchObject({ ok: false });
  });

  it('can deal damage and slow instead, on the save of its holder\'s sheet', async () => {
    await beacon({ grants: undefined, zone: { damage: { count: 2, sides: 6 }, type: 'cold', save: { ability: 'con', dc: { sum: [8, { proficiency: true }] } } } });
    await put(10);
    expect(await areas()).toMatchObject([{ damage: '2d6', damageType: 'cold', saveAbility: 'con', saveDc: 11, damageWhen: 'enter' }]);
  });

  it('ends no area of another\'s, by an effect that only names it', async () => {
    const area = await prisma.mapArea.create({ data: { mapId, shape: 'sphere', anchorX: 175, anchorY: 425, sizeFt: 10, label: 'Theirs', authorId: gmId, audience: 'ALL', casterCharacterId: allyId } });
    const effect = { name, source: { kind: 'feature', name, id: `named:placed:${area.id}` }, modifiers: [] };
    expect(await call(player, 'effect.apply', { targets: [{ characterId: heroId }], sourceCharacterId: heroId, effect })).toMatchObject({ ok: false });
    const { id } = await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: heroId, sourceCharacterId: heroId, effect: toJson(effect) } });
    expect(await call(player, 'effect.end', { id })).toMatchObject({ ok: true });
    await settled();
    expect(await areas()).toHaveLength(1);
  });

  it('goes by its own holder\'s effect where another\'s names the area too', async () => {
    await beacon();
    await put(4);
    expect(await eventually(inside, (who) => who.length > 0)).toEqual(['ally']);
    const own = (await rows()).find((r) => (r.effect as unknown as Effect).placed)!;
    const { placed, ...bare } = own.effect as unknown as Effect;
    // One of another character's, with an aura of its own for the other side, and one of the holder's that says nothing of the area.
    const forged = { ...placed, aura: { ...placed!.aura!, side: 'hostile' as const } };
    for (const id of [heroId, allyId]) await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: id, sourceCharacterId: id, effect: toJson({ ...bare, name: 'Test Forgery', ...(id === allyId && { placed: forged }) }) } });
    gm.emit('token.move.end', { mapId, tokenId: 'hero', x: 5, y: 1 });
    expect(await eventually(inside, (who) => who.length > 1)).toEqual(['ally', 'hero']);
    const [area] = await areas();
    for (const r of await rows()) if ((r.effect as unknown as Effect).name === 'Test Forgery' && r.targetCharacterId === allyId) await call(gm, 'effect.end', { id: r.id });
    await settled();
    expect((await areas()).map((a) => a.id)).toEqual([area.id]);
  });

  it('keeps to the table\'s rule on who draws where nothing pays for it', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { playersMayDraw: false } });
    try {
      await beacon({}, {});
      expect(await put(4)).toMatchObject({ ok: false });
      expect([await areas(), await rows()]).toEqual([[], []]);
      await beacon();
      expect(await put(4)).toMatchObject({ ok: true });
    } finally {
      await prisma.campaign.update({ where: { id: campaignId }, data: { playersMayDraw: true } });
    }
  });

  it('is not placed out of range or off the map, and then costs nothing', async () => {
    await beacon({ range: 20 });
    expect(await put(12)).toMatchObject({ ok: false, error: expect.stringContaining('20 feet') });
    expect(await put(90)).toMatchObject({ ok: false });
    expect([await spentOf(), await areas()]).toEqual([0, []]);
  });
});

describe('a holder the players are not sent', () => {
  const name = 'Test Shade';
  const hidden = async (modifier: Extra) => {
    await store([feature(name, [modifier as Modifier], uses(3))]);
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([tok('hero', 1, { characterId: heroId, visible: false }), tok('ally', 3, { characterId: allyId, controlledBy: otherId, type: 'player' })]) } });
    await prisma.character.update({ where: { id: heroId }, data: { npc: true, userId: gmId } });
    fight('hero', 'ally');
    sent.other.length = 0;
  };
  afterEach(() => prisma.character.update({ where: { id: heroId }, data: { npc: false, userId: playerId } }));
  const quiet = async () => {
    await eventually(() => said.gm, (s) => s.some((t) => t.includes(name) && t.includes('by hand')));
    await settled();
    expect(sent.other.filter((s) => s.includes(name) || s.includes('"hero"'))).toEqual([]);
  };

  it('orders nobody by a card that would tell of it: the DM is told', async () => {
    await hidden({ kind: 'allyActs', does: ['attack'], feet: 60 });
    await prisma.character.update({ where: { id: allyId }, data: { npc: false } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([tok('hero', 1, { characterId: heroId, visible: false, disposition: 'friendly' }), tok('ally', 3, { characterId: allyId, controlledBy: otherId, type: 'player' })]) } });
    expect(await use({ do: 'order', target: { tokenId: 'ally' } }, name, 0, gm)).toMatchObject({ ok: true });
    await quiet();
    expect(offers.other).toHaveLength(0);
  });

  it('gives another creature nothing its player could read: the DM is told', async () => {
    await hidden({ kind: 'chosenCost', most: 2, to: 'one', feet: 60, does: { tempHp: 5 }, each: { amount: 1 } });
    expect(await use({ do: 'spend', points: 1, target: { tokenId: 'ally' } }, name, 0, gm)).toMatchObject({ ok: true });
    await quiet();
    expect((await read(allyId)).hp.temporary).toBe(0);
  });
});

describe('what ends in one step', () => {
  const both = (first: Extra, second: Extra) => store([feature('Test First', [first as Modifier], uses(3)), feature('Test Second', [second as Modifier], uses(3))]);
  const item = { kind: 'makesItem', item: { name: 'Test Charm' }, atMost: 1, lasts: { rounds: 10 } };
  const aura = { kind: 'placesArea', feet: 10, range: 60, lasts: { rounds: 10 }, grants: { resist: ['fire'] } };
  const press = { makesItem: { do: 'make' }, placesArea: { do: 'place', at: { x: 175, y: 425 } } } as Record<string, Extra>;

  it.each([['the item first', item, aura], ['the aura first', aura, item]])('leaves nothing behind: %s', async (_order, first, second) => {
    await both(first, second);
    for (const [i, block] of [first, second].entries()) expect(await use({ ...press[block.kind], ...(block === aura && { mapId }) }, i ? 'Test Second' : 'Test First', i)).toMatchObject({ ok: true });
    await eventually(rows, (r) => r.length >= 3);
    await call(gm, 'time.pass', { minutes: 1 });
    await eventually(async () => [(await rows()).length, await prisma.mapArea.count({ where: { mapId } }), (await read()).inventory?.length ?? 0], (n) => n.every((x) => x === 0));
  });
});
