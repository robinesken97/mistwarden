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
import { cleanupUsers, createTestUser } from '../../__tests__/helpers/db';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { getBlankCharacterTemplate } from '../../validators/game-systems';
import { toJson } from '../../utils/prisma-json';
import { effectSchema } from '../../validators/effects';
import type { Effect, Modifier } from '../../utils/rules/effects/model';
import { clearOffers, type ReactionOffer } from '../../services/reactions';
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
