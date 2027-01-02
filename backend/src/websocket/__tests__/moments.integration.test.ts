// Added for Mistwarden on 2027-01-01.
/**
 * What a feature does at a moment of its holder's that is no attack (services/moments.ts), over the socket: after a cast, as a
 * creature drops to 0 hit points; applied, asked or only said as the campaign's setting is, and what a player is not told.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { cleanupUsers, createTestUser } from '../../__tests__/helpers/db';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { getBlankCharacterTemplate } from '../../validators/game-systems';
import { readTokens, toJson } from '../../utils/prisma-json';
import { switchableStates } from '../../utils/rules/effects/evaluate';
import { effectSchema } from '../../validators/effects';
import type { Effect, Modifier, Trigger } from '../../utils/rules/effects/model';
import { clearOffers, type ReactionOffer } from '../../services/reactions';
import { clearState, getState, setState } from '../initiativeState';

jest.setTimeout(40000);

type Extra = Record<string, unknown>;
type Answer = { ok: boolean; error?: string; eventId?: string; warning?: string };
const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string, playerId: string, campaignId: string, mapId: string, heroId: string;
let gm: ClientSocket, player: ClientSocket;
const said: { gm: string[]; player: string[] } = { gm: [], player: [] };
const offers: ReactionOffer[] = [];
/** The events whose save the player was asked for. */
const savesAsked: string[] = [];
const sentToPlayer: string[] = [];

const blank = getBlankCharacterTemplate('FIFTH_EDITION' as never) as Extra;
const stat = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });
/** A feature of a DM's own book: what its effect holds, checked as a save of the sheet would. */
const feature = (name: string, more: Partial<Effect>, entry: Extra = {}) => ({
  name, description: '', effects: [effectSchema.parse({ name, source: { kind: 'feature', name }, modifiers: [], ...more })], ...entry,
});
const onMoment = (name: string, trigger: Trigger, entry: Extra = {}) => feature(name, { trigger }, entry);
const sheet = (features: unknown[], extra: Extra = {}) => ({
  ...blank, characterName: 'Vela', class: 'Wizard', level: 5, classes: [{ name: 'Wizard', level: 5 }], proficiencyBonus: 3, hp: { current: 20, maximum: 40, temporary: 0 }, conditions: [], activeEffects: [],
  stats: { strength: stat(10), dexterity: stat(10), constitution: stat(10), intelligence: stat(16), wisdom: stat(10), charisma: stat(10) }, featuresAndTraits: features, ...extra,
});
const store = (features: unknown[], extra?: Extra) => prisma.character.update({ where: { id: heroId }, data: { data: toJson(sheet(features, extra)) } });
const hero = async () => (await prisma.character.findUniqueOrThrow({ where: { id: heroId } })).data as { hp: { current: number; temporary: number }; featuresAndTraits: Array<{ uses?: { used: number } }> };
const hp = async () => (await hero()).hp.current;
const tokenHp = async (id: string) => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === id)?.hp?.current;
const call = async (socket: ClientSocket, event: string, payload: unknown): Promise<Answer> => {
  const answer = await socket.timeout(10000).emitWithAck(event, payload) as Answer;
  if (!answer.error?.startsWith('Too many')) return answer;
  await new Promise((r) => setTimeout(r, 1000));
  return call(socket, event, payload);
};
async function eventually<T>(read: () => Promise<T> | T, ok: (value: T) => boolean): Promise<T> {
  for (let i = 0; i < 60; i += 1) {
    const value = await read();
    if (ok(value)) return value;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`never held: ${JSON.stringify(await read())}`);
}
const settled = () => new Promise((r) => setTimeout(r, 400));
const rows = () => prisma.activeEffect.findMany({ where: { campaignId }, orderBy: { createdAt: 'asc' } });
const tok = (id: string, x: number, extra: Extra = {}) => ({
  id, name: id, imageUrl: '', position: { x, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0, conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', ...extra,
});
const foe = (id: string, x: number, extra: Extra = {}) => tok(id, x, { disposition: 'hostile', hp: { current: 5, max: 30, temp: 0 }, statBlock: { ac: 1, creatureType: 'Medium humanoid', abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } }, ...extra });
const place = (...tokens: Extra[]) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([tok('hero', 1, { characterId: heroId, controlledBy: playerId, type: 'player' }), ...tokens]) } });
const fight = (...order: string[]) => setState(campaignId, { active: true, round: 1, currentTokenId: order[0], turnId: randomUUID(), combatants: order.map((tokenId) => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: 'npc' as const, ...(tokenId === 'hero' && { characterId: heroId }) })) } as never);
const automation = (value: Extra) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto', attackDamage: 'auto', playerResults: 'auto', ...value } as never } });
const cast = (name: string, more: Extra = {}, socket = player) => call(socket, 'combat.request', { kind: 'cast', mapId, actorTokenId: 'hero', targetTokenIds: [], spell: { name }, ...more });
const spend = (modifiers: Modifier[]): Trigger['action'] => ({ modifiers });

beforeAll(async () => {
  const [g, p] = [await createTestUser({ email: `moments-gm-${runId}@test.mistwarden.local` }), await createTestUser({ email: `moments-p-${runId}@test.mistwarden.local` })];
  [gmId, playerId] = [g.id, p.id];
  campaignId = (await prisma.campaign.create({ data: { name: `Moments ${runId}`, ownerId: gmId, vibeSettings: {}, gameSystem: 'FIFTH_EDITION', status: 'ACTIVE' } })).id;
  heroId = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Vela', gameSystem: 'FIFTH_EDITION', data: toJson(sheet([])) } })).id;
  await prisma.campaignMembership.createMany({ data: [{ userId: gmId, campaignId, role: 'GM', characterIds: [] }, { userId: playerId, campaignId, role: 'PLAYER', characterIds: [heroId] }] });
  mapId = (await prisma.map.create({ data: { campaignId, name: 'Yard', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 30, height: 10, gridSize: 50, fogEnabled: false, annotations: [], tokens: [] } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  const spell = (name: string, level: number, school: string, classes: string[]) => ({ campaignId, name, level, school, classes, castingTime: '1 action', range: '60 feet', source: 'custom' });
  await prisma.spellTemplate.createMany({ data: [spell('Test Spark', 0, 'Evocation', ['Wizard']), spell('Test Gleam', 1, 'Divination', ['Wizard']), spell('Test Flare', 2, 'Evocation', ['Wizard', 'Cleric'])] });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
  gm.on('effect.hook', (e: { text: string }) => { said.gm.push(e.text); });
  player.on('effect.hook', (e: { text: string }) => { said.player.push(e.text); });
  player.on('combat.save.prompt', (p: { eventId: string }) => { savesAsked.push(p.eventId); });
  player.on('reaction.offer', (o: ReactionOffer) => { offers.push(o); });
  player.onAny((event: string, payload: unknown) => { sentToPlayer.push(JSON.stringify([event, payload])); });
});

beforeEach(async () => {
  clearOffers();
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await automation({});
  await place(foe('orc', 2));
  said.gm.length = 0;
  said.player.length = 0;
  offers.length = 0;
  savesAsked.length = 0;
  sentToPlayer.length = 0;
});

afterAll(async () => {
  gm?.disconnect();
  player?.disconnect();
  await server?.close();
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.spellTemplate.deleteMany({ where: { campaignId } });
  await prisma.campaign.delete({ where: { id: campaignId } });
  await cleanupUsers([gmId, playerId]);
});

describe('after a cast', () => {
  const mending: Trigger = { on: 'castSpell', spell: { least: 1, schools: ['evocation'], list: 'Cleric' }, action: { heal: 4 } };

  it('a spell of that level, school and list heals its caster; no other spell does', async () => {
    await store([onMoment('Test Mending', mending)]);
    for (const name of ['Test Spark', 'Test Gleam']) expect(await cast(name)).toMatchObject({ ok: true });
    await settled();
    expect([await hp(), said.player]).toEqual([20, []]);
    expect(await cast('Test Flare', { spell: { name: 'Test Flare', slotLevel: 2 } })).toMatchObject({ ok: true });
    await eventually(hp, (n) => n === 24);
    await eventually(() => said.player, (s) => s.includes('Test Mending: regains 4 hit points'));
  });

  it('counts the slot it was cast with for its level', async () => {
    await store([onMoment('Test Mending', { on: 'castSpell', spell: { least: 3 }, action: { heal: 4 } })]);
    await cast('Test Flare', { spell: { name: 'Test Flare', slotLevel: 2 } });
    await settled();
    expect(await hp()).toBe(20);
    await cast('Test Flare', { spell: { name: 'Test Flare', slotLevel: 3 } });
    await eventually(hp, (n) => n === 24);
  });

  it('puts an effect on the caster, once however often it comes, under the feature\'s name', async () => {
    await store([onMoment('Test Ward', { on: 'castSpell', action: spend([{ kind: 'bonus', target: 'ac', amount: 1 }]), duration: { rounds: 1 } })]);
    await cast('Test Spark');
    await eventually(rows, (r) => r.length === 1);
    await cast('Test Spark');
    await settled();
    const on = await rows();
    expect(on).toHaveLength(1);
    expect(on[0]).toMatchObject({ targetCharacterId: heroId, effect: { name: 'Test Ward', source: { kind: 'feature', name: 'Test Ward' } } });
  });

  it('two features at one cast both act, whichever the sheet lists first', async () => {
    const both = [onMoment('Test Mending', { on: 'castSpell', action: { heal: 4 } }), onMoment('Test Shell', { on: 'castSpell', action: { tempHp: 6 } })];
    for (const features of [both, [...both].reverse()]) {
      await store(features);
      await cast('Test Spark');
      await eventually(hero, (h) => h.hp.current === 24 && h.hp.temporary === 6);
    }
  });

  it('asks each foe near for a save and leaves the friends alone', async () => {
    await place(foe('orc', 2), foe('far', 9), tok('pal', 3, { disposition: 'friendly', hp: { current: 5, max: 5, temp: 0 } }));
    await store([onMoment('Test Burst', { on: 'castSpell', foesWithin: 10, save: { ability: 'dex', dc: 40, half: true }, action: { damage: 3, type: 'fire' } })]);
    await cast('Test Spark');
    await eventually(() => tokenHp('orc'), (n) => n === 2);
    await settled();
    expect([await tokenHp('far'), await tokenHp('pal')]).toEqual([5, 5]);
  });

  it('by hand it is only said', async () => {
    await automation({ effects: 'manual' });
    await store([onMoment('Test Mending', { on: 'castSpell', action: { heal: 4 } })]);
    await cast('Test Spark');
    await eventually(() => said.player, (s) => s.includes('Test Mending: regains 4 hit points (apply it by hand)'));
    expect(await hp()).toBe(20);
  });

  it('on suggest its player is asked in a fight, and nothing happens before the yes or after a no', async () => {
    await automation({ effects: 'suggest' });
    await store([onMoment('Test Mending', { on: 'castSpell', action: { heal: 4 } })]);
    fight('hero', 'orc');
    await cast('Test Spark');
    const [first] = await eventually(() => offers, (o) => o.length === 1);
    expect(first).toMatchObject({ kind: 'event', reactorTokenId: 'hero', text: 'Test Mending: regains 4 hit points?' });
    expect(await hp()).toBe(20);
    expect(await call(player, 'reaction.resolve', { id: first.id, choice: 'use' })).toMatchObject({ ok: true });
    expect(await hp()).toBe(24);
    expect(getState(campaignId).combatants[0].economy?.reaction ?? false).toBe(false);
    await cast('Test Spark');
    const second = (await eventually(() => offers, (o) => o.length === 2))[1];
    await call(player, 'reaction.resolve', { id: second.id, choice: 'skip' });
    await settled();
    expect(await hp()).toBe(24);
  });

  it('one that costs something is asked in auto too, costs it once, and is not asked with nothing left', async () => {
    await store([onMoment('Test Mending', { on: 'castSpell', cost: { from: 'Test Mending' }, action: { heal: 4 } }, { uses: { max: 1, used: 0, recharge: 'long' } })]);
    fight('hero', 'orc');
    await cast('Test Spark');
    const [card] = await eventually(() => offers, (o) => o.length === 1);
    expect(await hp()).toBe(20);
    await call(player, 'reaction.resolve', { id: card.id, choice: 'use' });
    expect([await hp(), (await hero()).featuresAndTraits[0].uses?.used]).toEqual([24, 1]);
    await cast('Test Spark');
    await settled();
    expect(offers).toHaveLength(1);
  });

  it('once a turn in a fight, and on the own turn alone, where it says so', async () => {
    await store([onMoment('Test Mending', { on: 'castSpell', oncePerTurn: true, ownTurn: true, action: { heal: 4 } })]);
    fight('hero', 'orc');
    await cast('Test Spark');
    await eventually(hp, (n) => n === 24);
    await cast('Test Spark');
    await settled();
    expect(await hp()).toBe(24);
    fight('hero', 'orc');
    await cast('Test Spark');
    await eventually(hp, (n) => n === 28);
    fight('orc', 'hero');
    await cast('Test Spark');
    await settled();
    expect(await hp()).toBe(28);
  });

  it('a secret cast, and an effect hidden from the players, are the DM\'s to apply', async () => {
    await store([onMoment('Test Mending', { on: 'castSpell', action: { heal: 4 } })]);
    await cast('Test Spark', { secret: true }, gm);
    await eventually(() => said.gm, (s) => s.some((t) => t.startsWith('Test Mending: hero: regains 4 hit points') && t.includes('apply it by hand')));
    await store([]);
    const effect: Effect = { name: 'Test Curse', source: { kind: 'spell', name: 'Test Curse' }, modifiers: [], duration: { rounds: 10 }, trigger: { on: 'castSpell', action: { damage: 2, type: 'necrotic' } } };
    await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: heroId, hidden: true, effect: toJson(effect) } });
    await cast('Test Spark');
    await eventually(() => said.gm, (s) => s.some((t) => t.startsWith('Test Curse')));
    await settled();
    expect(await hp()).toBe(20);
    expect(sentToPlayer.filter((s) => s.includes('Test Curse') || (s.includes('effect.hook') && s.includes('Test Mending')))).toEqual([]);
  });
});

describe('a creature near dies', () => {
  const reap = (more: Partial<Trigger> = {}) => onMoment('Test Reaping', { on: 'diesNear', feet: 10, foe: true, action: { heal: 3 }, ...more });
  const kill = (...ids: string[]) => call(gm, 'combat.request', { kind: 'save', mapId, actorTokenId: null, targetTokenIds: ids, ability: 'dex', dc: 40, damage: { expression: '60', parts: [{ expression: '60', type: 'fire' }] } });
  const struck = (tokenId: string, amount = 9) => call(gm, 'token.damage', { mapId, tokenId, parts: [{ amount }] });

  it('heals who is near enough, whoever killed it, and for each', async () => {
    await place(foe('orc', 2), foe('ogre', 3));
    await store([reap()]);
    await struck('orc');
    await eventually(hp, (n) => n === 23);
    await struck('ogre');
    await eventually(hp, (n) => n === 26);
  });

  it('not one that lives, that is too far off, or of the own side', async () => {
    await place(foe('orc', 2), foe('far', 8), tok('pal', 3, { disposition: 'friendly', hp: { current: 5, max: 5, temp: 0 }, statBlock: { ac: 10 } }));
    await store([reap()]);
    await struck('orc', 2);
    await struck('far');
    await struck('pal');
    await settled();
    expect([await hp(), await tokenHp('far'), await tokenHp('pal')]).toEqual([20, 0, 0]);
  });

  it('a character with two tokens near it counts once, in a fight once a turn whichever token stands nearer', async () => {
    const twin = (x: number) => tok('hero-two', x, { characterId: heroId, controlledBy: playerId, type: 'player' });
    await place(twin(3), foe('orc', 2), foe('ogre', 4));
    await store([reap()]);
    await struck('orc');
    await eventually(hp, (n) => n >= 23);
    await settled();
    expect(await hp()).toBe(23);
    await place(twin(6), foe('orc', 2), foe('ogre', 7));
    await store([reap({ oncePerTurn: true, feet: 5 })]);
    fight('hero', 'orc', 'ogre');
    await struck('orc');
    await eventually(hp, (n) => n === 23);
    await struck('ogre');
    await settled();
    expect(await hp()).toBe(23);
  });

  it('a holder that falls in the same blow gets nothing, whichever of the two is struck first', async () => {
    for (const order of [['hero', 'orc'], ['orc', 'hero']]) {
      await place(foe('orc', 2));
      await store([reap()], { stats: { ...sheet([]).stats, dexterity: stat(1) } });
      await automation({ saves: 'auto' });
      const { eventId } = await kill(...order);
      await call(gm, 'combat.resolve', { eventId });
      await eventually(() => tokenHp('orc'), (n) => n === 0);
      await eventually(hp, (n) => n <= 0);
      await settled();
      expect(await hp()).toBe(0);
    }
  });

  it('the foes of its holder take its damage', async () => {
    await place(foe('orc', 2), foe('ogre', 3, { hp: { current: 20, max: 20, temp: 0 } }));
    await store([reap({ action: { damage: 4, type: 'necrotic' }, foesWithin: 15 })]);
    await struck('orc');
    await eventually(() => tokenHp('ogre'), (n) => n === 16);
  });
});

describe('a moment whose event the DM takes back', () => {
  const reap = (more: Partial<Trigger> = {}) => onMoment('Test Reaping', { on: 'diesNear', feet: 10, foe: true, action: { heal: 3 }, ...more });
  const glean = () => onMoment('Test Gleaning', { on: 'diesNear', feet: 10, foe: true, action: { heal: 2 } });
  const strike = async () => (await call(gm, 'combat.request', { kind: 'attack', mapId, actorTokenId: 'hero', targetTokenId: 'orc', weapon: { name: 'Mace' }, weaponAttack: { range: 5, properties: [] }, roll: { expression: '1d1+50', settled: true }, damage: { expression: '9', parts: [{ expression: '9', type: 'bludgeoning' }] } })).eventId!;
  const undo = async (eventId: string) => { await settled(); expect(await call(gm, 'combat.undo', { eventId })).toEqual({ ok: true }); };
  const lines = async (id: string) => ((await prisma.combatEvent.findUniqueOrThrow({ where: { id } })).data as unknown as { targets: Array<{ ranOn?: string[] }> }).targets[0].ranOn;
  const impHp = async () => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === 'imp')!.hp;
  /** A creature without a sheet that has temporary hit points whenever somebody dies near it. */
  const imp = async (held: Extra) => {
    await store([]);
    await place(foe('orc', 2), tok('imp', 3, { disposition: 'friendly', hp: { max: 30, ...held }, statBlock: { ac: 10 } }));
    await prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'imp', effect: toJson({ name: 'Test Hunger', source: { kind: 'feature', name: 'Test Hunger' }, modifiers: [], trigger: { on: 'diesNear', feet: 10, action: { tempHp: 5 } } }) } });
  };

  it('what it did at once goes with it: temporary hit points of a creature', async () => {
    await imp({ current: 20, temp: 0 });
    const id = await strike();
    await eventually(impHp, (hp) => hp?.temp === 5);
    await undo(id);
    expect([await impHp(), await tokenHp('orc'), await lines(id)]).toEqual([{ current: 20, max: 30, temp: 0 }, 5, undefined]);
  });

  it('temporary hit points that added nothing are no healing when an earlier heal is taken back', async () => {
    await imp({ current: 20, temp: 6 });
    const heal = await call(gm, 'combat.request', { kind: 'heal', mapId, actorTokenId: 'hero', targetTokenIds: ['imp'], heal: { expression: '1d1+9' }, spell: { name: 'Cure Wounds', slotLevel: 1 } });
    await eventually(impHp, (hp) => hp?.current === 30);
    await strike();
    await eventually(() => tokenHp('orc'), (n) => n === 0);
    await undo(heal.eventId!);
    expect(await impHp()).toEqual({ current: 20, max: 30, temp: 6 });
  });

  it('what was answered on a card stays, and the DM is told in one line', async () => {
    await automation({ effects: 'suggest' });
    await store([reap(), glean()]);
    fight('hero', 'orc');
    const id = await strike();
    await settled();
    expect(await call(gm, 'combat.apply', { eventId: id })).toMatchObject({ ok: true });
    const cards = await eventually(() => offers, (o) => o.length === 2);
    for (const { id: card } of cards) expect(await call(player, 'reaction.resolve', { id: card, choice: 'use' })).toMatchObject({ ok: true });
    await eventually(hp, (n) => n === 25);
    await undo(id);
    expect([await hp(), await tokenHp('orc')]).toEqual([25, 5]);
    expect(await lines(id)).toEqual(['Answered on a card or rolled as a save of its own, so it stays: Test Reaping of hero, Test Gleaning of hero. Take it back by hand.']);
    expect(sentToPlayer.join()).not.toContain('so it stays');
  });

  it('a card let pass is not named, a save of its own is', async () => {
    await automation({ effects: 'suggest' });
    await store([reap()]);
    fight('hero', 'orc');
    const passed = await strike();
    await settled();
    expect(await call(gm, 'combat.apply', { eventId: passed })).toMatchObject({ ok: true });
    const [card] = await eventually(() => offers, (o) => o.length === 1);
    await call(player, 'reaction.resolve', { id: card.id, choice: 'skip' });
    await undo(passed);
    expect(await lines(passed)).toBeUndefined();
    await automation({});
    clearState(campaignId);
    await place(foe('orc', 2), foe('ogre', 3, { hp: { current: 20, max: 20, temp: 0 } }));
    await store([reap({ action: { damage: 4, type: 'necrotic' }, foesWithin: 15, save: { ability: 'con', dc: 13 } })]);
    const id = await strike();
    await undo(id);
    expect(await lines(id)).toEqual(['Answered on a card or rolled as a save of its own, so it stays: Test Reaping of hero. Take it back by hand.']);
  });
});

describe('a hit that reaches a second creature', () => {
  const arc = (more: Partial<Trigger> = {}) => onMoment('Test Arc', { on: 'hit', second: 5, action: { damage: 4, type: 'lightning' }, ...more });
  const full = { hp: { current: 30, max: 30, temp: 0 } };
  const strike = async () => expect(await call(gm, 'combat.request', { kind: 'attack', mapId, actorTokenId: 'hero', targetTokenId: 'orc', weapon: { name: 'Mace' }, weaponAttack: { range: 5, properties: [] }, roll: { expression: '1d1+50', settled: true }, damage: { expression: '1', parts: [{ expression: '1', type: 'bludgeoning' }] } })).toMatchObject({ ok: true });
  const hps = async (...ids: string[]) => Promise.all(ids.map(tokenHp));

  it('takes the same damage where one stands near; a friend and one farther off do not', async () => {
    await store([arc()]);
    await place(foe('orc', 2, full), foe('ogre', 3, full), foe('far', 4, full), { ...tok('pal', 2, { disposition: 'friendly', ...full }), position: { x: 2, y: 2 } });
    fight('hero', 'orc');
    await strike();
    await eventually(() => hps('orc', 'ogre'), (n) => n.join() === '25,26');
    await settled();
    expect(await hps('ogre', 'far', 'pal')).toEqual([26, 30, 30]);
  });

  it('where two stand near its player picks one, and only that one takes it', async () => {
    await store([arc()]);
    await place(foe('orc', 2, full), foe('ogre', 3, full), { ...foe('rat', 3, full), position: { x: 3, y: 2 } });
    fight('hero', 'orc');
    await strike();
    const [card] = await eventually(() => offers, (o) => o.length === 1);
    expect(card.options?.map((o) => o.key).sort()).toEqual(['ogre', 'rat']);
    expect(card.free).toBe(true);
    expect(await call(player, 'reaction.resolve', { id: card.id, choice: 'use' })).toMatchObject({ ok: false });
    expect(await call(player, 'reaction.resolve', { id: card.id, choice: 'use', option: 'rat' })).toMatchObject({ ok: true });
    expect(await hps('ogre', 'rat')).toEqual([30, 26]);
  });

  it('each makes a save of its own, and the second has the effect whatever became of the first', async () => {
    await store([arc({ save: { ability: 'con', dc: 15 }, action: { modifiers: [{ kind: 'condition', condition: 'poisoned' }] }, duration: { rounds: 2 } })]);
    const con = (bonus: number) => ({ ...full, statBlock: { ac: 1, creatureType: 'Medium humanoid', savingThrows: { con: bonus } } });
    await place(foe('orc', 2, con(50)), foe('ogre', 3, con(-50)));
    fight('hero', 'orc');
    await strike();
    await eventually(rows, (r) => r.length === 1);
    await settled();
    expect((await rows()).map((r) => r.targetTokenId)).toEqual(['ogre']);
  });

  it('a hit that kills reaches the second creature too, with what a save is for as with plain damage', async () => {
    const weak = { hp: { current: 1, max: 30, temp: 0 } };
    await store([arc()]);
    await place(foe('orc', 2, weak), foe('ogre', 3, full), foe('far', 4, full));
    fight('hero', 'orc');
    await strike();
    await eventually(() => hps('orc', 'ogre'), (n) => n.join() === '0,26');
    await settled();
    expect(await hps('ogre', 'far')).toEqual([26, 30]);
    await store([arc({ save: { ability: 'con', dc: 15 }, action: { modifiers: [{ kind: 'condition', condition: 'poisoned' }] }, duration: { rounds: 2 } })]);
    const con = { statBlock: { ac: 1, creatureType: 'Medium humanoid', savingThrows: { con: -50 } } };
    await place(foe('orc', 2, { ...weak, ...con }), foe('ogre', 3, { ...full, ...con }));
    await strike();
    await eventually(rows, (r) => r.length === 1);
    await settled();
    // Nothing goes on the one that fell.
    expect((await rows()).map((r) => r.targetTokenId)).toEqual(['ogre']);
  });

  it('one with a price is spent and reaches the second creature where the hit killed the first; not where the answer is no', async () => {
    const weak = { hp: { current: 1, max: 30, temp: 0 } };
    for (const [choice, left, used] of [['use', 26, 1], ['skip', 30, 0]] as const) {
      offers.length = 0;
      await store([onMoment('Test Arc', { on: 'hit', second: 5, cost: { from: 'Test Arc' }, action: { damage: 4, type: 'lightning' } }, { uses: { max: 1, used: 0, recharge: 'long' } })]);
      await place(foe('orc', 2, weak), foe('ogre', 3, full));
      fight('hero', 'orc');
      await strike();
      const [card] = await eventually(() => offers, (o) => o.length === 1);
      expect(await call(player, 'reaction.resolve', { id: card.id, choice })).toMatchObject({ ok: true });
      await eventually(() => tokenHp('orc'), (n) => n === 0);
      await settled();
      expect([await tokenHp('ogre'), (await hero()).featuresAndTraits[0].uses?.used]).toEqual([left, used]);
    }
  });

  it('one with a price is the table\'s to do outside a fight, also where the hit killed the first', async () => {
    await store([onMoment('Test Arc', { on: 'hit', second: 5, cost: { from: 'Test Arc' }, action: { damage: 4, type: 'lightning' } }, { uses: { max: 1, used: 0, recharge: 'long' } })]);
    await place(foe('orc', 2, { hp: { current: 1, max: 30, temp: 0 } }), foe('ogre', 3, full));
    await strike();
    await eventually(() => tokenHp('orc'), (n) => n === 0);
    await settled();
    expect([await tokenHp('ogre'), (await hero()).featuresAndTraits[0].uses?.used, offers.length]).toEqual([30, 0, 0]);
  });

  it('a hidden one beside the only one in sight changes nothing its player could notice', async () => {
    await store([arc()]);
    await place(foe('orc', 2, full), foe('ogre', 3, full), { ...foe('lurker', 3, { ...full, visible: false }), position: { x: 3, y: 2 } });
    fight('hero', 'orc');
    await strike();
    await eventually(() => tokenHp('ogre'), (n) => n === 26);
    await settled();
    expect([await tokenHp('lurker'), offers.length, said.gm.some((t) => t.includes('lurker')), sentToPlayer.some((s) => s.includes('lurker'))]).toEqual([30, 0, true, false]);
  });

  it('one its player is not shown is no pick: the DM is told', async () => {
    await store([arc()]);
    await place(foe('orc', 2, full), foe('ogre', 3, { ...full, visible: false }));
    fight('hero', 'orc');
    await strike();
    await eventually(() => said.gm, (s) => s.some((t) => t.startsWith('Test Arc') && t.includes('ogre')));
    await settled();
    expect([await tokenHp('ogre'), offers.length, sentToPlayer.some((s) => s.includes('ogre'))]).toEqual([30, 0, false]);
  });
});

describe('moving', () => {
  const at = async () => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === 'hero')!.position;
  const walk = async (x: number, y = 1) => {
    player.emit('token.move.start', { tokenId: 'hero', mapId });
    player.emit('token.move.end', { tokenId: 'hero', mapId, x, y });
    await eventually(at, (p) => p.x === x && p.y === y);
    await settled();
  };
  beforeEach(() => automation({ movement: 'manual' }));
  const strike = async () => expect(await call(gm, 'combat.request', { kind: 'attack', mapId, actorTokenId: 'hero', targetTokenId: 'orc', weapon: { name: 'Mace' }, weaponAttack: { range: 5, properties: [] }, roll: { expression: '1d1+50', settled: true }, damage: { expression: '1', parts: [{ expression: '1', type: 'bludgeoning' }] } })).toMatchObject({ ok: true });
  const charge = onMoment('Test Charge', { on: 'hit', runUp: 20, action: { damage: 4, type: 'piercing' } });
  const stand = async (orcX: number) => { await place(foe('orc', orcX, { hp: { current: 30, max: 30, temp: 0 } })); fight('hero', 'orc'); };

  it('a hit after 20 feet straight toward the target deals more, after less or a bent walk it does not', async () => {
    await store([charge]);
    await stand(6);
    await walk(5);
    await strike();
    await eventually(() => tokenHp('orc'), (n) => n === 25);
    // A second attack comes after no walk of its own.
    await strike();
    await eventually(() => tokenHp('orc'), (n) => n === 24);
    await stand(5);
    await walk(4);
    await strike();
    await eventually(() => tokenHp('orc'), (n) => n === 29);
    await stand(6);
    await walk(3);
    await walk(4, 2);
    await walk(5, 1);
    await strike();
    await eventually(() => tokenHp('orc'), (n) => n === 29);
  });

  it('a run past the target is none toward it', async () => {
    await store([charge]);
    await stand(5);
    await walk(6, 1);
    await place(foe('orc', 5, { hp: { current: 30, max: 30, temp: 0 } }));
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([tok('hero', 6, { characterId: heroId, controlledBy: playerId, type: 'player' }), foe('orc', 5, { hp: { current: 30, max: 30, temp: 0 } })]) } });
    await strike();
    await eventually(() => tokenHp('orc'), (n) => n === 29);
  });

  it('a foe it moves by takes its damage once a turn; one it stops beside, a friend and one too far off take none', async () => {
    await store([onMoment('Test Wake', { on: 'passes', action: { damage: 2, type: 'slashing' } })]);
    const beside = (id: string, x: number, y: number, more: Extra = {}) => ({ ...foe(id, x, { hp: { current: 30, max: 30, temp: 0 }, ...more }), position: { x, y } });
    await place(beside('orc', 3, 2), beside('ogre', 6, 2), beside('far', 3, 5), beside('pal', 2, 2, { disposition: 'friendly' }));
    fight('hero', 'orc');
    await walk(5);
    await eventually(() => tokenHp('orc'), (n) => n === 28);
    await walk(2);
    await walk(3);
    await settled();
    expect([await tokenHp('orc'), await tokenHp('far'), await tokenHp('pal')]).toEqual([28, 30, 30]);
    // It left the ogre's side on the way back.
    expect(await tokenHp('ogre')).toBe(28);
  });

  it('a foe its player is not shown takes nothing, and the DM is told', async () => {
    await store([onMoment('Test Wake', { on: 'passes', action: { damage: 2, type: 'slashing' } })]);
    await place({ ...foe('orc', 3, { visible: false }), position: { x: 3, y: 2 } });
    fight('hero', 'orc');
    await walk(5);
    await eventually(() => said.gm, (s) => s.some((t) => t.startsWith('Test Wake')));
    await settled();
    expect([await tokenHp('orc'), said.player]).toEqual([5, []]);
  });
});

describe('moving among many', () => {
  const at = async () => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === 'hero')!.position;
  const walk = async (x: number) => {
    player.emit('token.move.start', { tokenId: 'hero', mapId });
    player.emit('token.move.end', { tokenId: 'hero', mapId, x, y: 1 });
    await eventually(at, (p) => p.x === x);
    await settled();
  };
  const full = { hp: { current: 30, max: 30, temp: 0 } };
  const wake = (more: Partial<Trigger> = {}) => onMoment('Test Wake', { on: 'passes', action: { damage: 2, type: 'slashing' }, ...more });
  const beside = (id: string, x: number, y: number, more: Extra = {}) => ({ ...foe(id, x, { ...full, ...more }), position: { x, y } });
  beforeEach(() => automation({ movement: 'manual' }));

  it('one its player is not shown does not take the turn\'s use from one they see', async () => {
    await store([wake({ oncePerTurn: true })]);
    await place(beside('lurker', 3, 2, { visible: false }), beside('ogre', 5, 2));
    fight('hero', 'lurker', 'ogre');
    await walk(8);
    await eventually(() => said.gm, (s) => s.some((t) => t.includes('Test Wake')));
    await settled();
    expect([await tokenHp('lurker'), await tokenHp('ogre')]).toEqual([30, 28]);
  });

  it('reads its features once for a move, however many stand near', async () => {
    const readsOf = async (features: unknown[], foes: number) => {
      await store(features);
      await place(...Array.from({ length: foes }, (_, i) => beside(`orc-${i}`, 3 + i, 6)));
      fight('hero', 'orc-0');
      const spies = [jest.spyOn(prisma.character, 'findFirst'), jest.spyOn(prisma.activeEffect, 'findMany')];
      try {
        await walk(4);
        return spies.reduce((n, s) => n + s.mock.calls.length, 0);
      } finally { spies.forEach((s) => s.mockRestore()); }
    };
    for (const features of [[], [wake()]]) expect(await readsOf(features, 12)).toBe(await readsOf(features, 1));
  });
});

describe('a feature or an action used', () => {
  const shell = (used: string) => onMoment('Test Shell', { on: 'used', used, action: { modifiers: [{ kind: 'bonus', target: 'ac', amount: 1 }] }, duration: { rounds: 1 } });
  const SECOND_WIND = { name: 'Second Wind', description: '', uses: { max: 2, used: 0, recharge: 'short' } };
  const fighter = { class: 'Fighter', classes: [{ name: 'Fighter', level: 5 }] };
  const wind = () => call(player, 'feature.heal', { characterId: heroId, featureIndex: 0, featureName: 'Second Wind', requestId: randomUUID() });

  it('an effect comes with the feature it names, and with no other', async () => {
    await store([SECOND_WIND, shell('Action Surge')], fighter);
    expect(await wind()).toMatchObject({ ok: true });
    await settled();
    expect(await rows()).toHaveLength(0);
    await store([SECOND_WIND, shell('Second Wind')], fighter);
    expect(await wind()).toMatchObject({ ok: true });
    await eventually(rows, (r) => r.length === 1 && (r[0].effect as { name?: string }).name === 'Test Shell');
  });

  it('a standard action sets off what names it, once it is taken', async () => {
    await store([shell('dash')]);
    fight('hero', 'orc');
    expect(await call(player, 'economy.use', { tokenId: 'hero', action: 'disengage', slot: 'bonus' })).toMatchObject({ ok: true });
    await settled();
    expect(await rows()).toHaveLength(0);
    expect(await call(player, 'economy.use', { tokenId: 'hero', action: 'dash' })).toMatchObject({ ok: true });
    await eventually(rows, (r) => r.length === 1);
  });

  it('a state taken back takes the effect that came with it', async () => {
    const stance = feature('Test Stance', { state: { key: 'test-stance', duration: { rounds: 10 } } });
    await store([stance, shell('Test Stance')]);
    fight('hero', 'orc');
    const done = await call(player, 'effect.apply', { targets: [{ characterId: heroId }], effect: switchableStates(sheet([stance]))[0].effect, sourceCharacterId: heroId }) as Answer & { applied: string[] };
    await eventually(rows, (r) => r.length === 2);
    expect(await call(player, 'effect.end', { id: done.applied[0], undo: true })).toMatchObject({ ok: true });
    await eventually(rows, (r) => r.length === 0);
  });
  it('a state taken back while its card is open leaves nothing to use: no effect, no price', async () => {
    const stance = feature('Test Stance', { state: { key: 'test-stance', duration: { rounds: 10 } } });
    const costly = onMoment('Test Shell', { on: 'used', used: 'Test Stance', cost: { from: 'Test Shell' }, action: spend([{ kind: 'bonus', target: 'ac', amount: 1 }]), duration: { rounds: 1 } }, { uses: { max: 1, used: 0, recharge: 'long' } });
    await store([stance, costly]);
    fight('hero', 'orc');
    const done = await call(player, 'effect.apply', { targets: [{ characterId: heroId }], effect: switchableStates(sheet([stance]))[0].effect, sourceCharacterId: heroId }) as Answer & { applied: string[] };
    const [card] = await eventually(() => offers, (o) => o.length === 1);
    expect(await call(player, 'effect.end', { id: done.applied[0], undo: true })).toMatchObject({ ok: true });
    await eventually(rows, (r) => r.length === 0);
    expect(await call(player, 'reaction.resolve', { id: card.id, choice: 'use' })).toMatchObject({ ok: false });
    await settled();
    expect([(await rows()).length, (await hero()).featuresAndTraits[1].uses?.used]).toEqual([0, 0]);
    // The card is closed with it, for every device.
    expect(sentToPlayer.some((e) => e.includes('reaction.resolved') && e.includes(card.id))).toBe(true);
  });
});

describe('a spell that brings a creature to 0 hit points', () => {
  const feast = onMoment('Test Feast', { on: 'zeroHp', spell: { least: 1 }, action: { heal: 3 } });
  const blast = (targets: string[], name = 'Test Flare', slotLevel: number | null = 2) => call(gm, 'combat.request', {
    kind: 'save', mapId, actorTokenId: 'hero', targetTokenIds: targets, ability: 'dex', dc: 40, spell: { name, ...(slotLevel && { slotLevel }) }, damage: { expression: '20', parts: [{ expression: '20', type: 'fire' }] },
  });

  it('heals its caster, for each creature it drops', async () => {
    await place(foe('orc', 2), foe('ogre', 3));
    await store([feast]);
    expect(await blast(['orc', 'ogre'])).toMatchObject({ ok: true });
    await eventually(hp, (n) => n === 26);
  });

  it('not for a cantrip, nor for a creature it leaves standing, nor for damage without a spell', async () => {
    await place(foe('orc', 2), foe('ogre', 3, { hp: { current: 25, max: 30, temp: 0 } }), foe('rat', 4));
    await store([feast]);
    await blast(['orc'], 'Test Spark', null);
    await blast(['ogre']);
    await call(gm, 'token.damage', { mapId, tokenId: 'rat', parts: [{ amount: 9 }], attackerCharacterId: heroId });
    await eventually(async () => [await tokenHp('orc'), await tokenHp('ogre'), await tokenHp('rat')], (n) => n.join() === '0,5,0');
    await settled();
    expect(await hp()).toBe(20);
  });

  it('of a creature its player is not shown the DM alone is told', async () => {
    await place(foe('orc', 2, { visible: false }));
    await store([feast]);
    await blast(['orc']);
    await eventually(() => said.gm, (s) => s.some((t) => t.startsWith('Test Feast') && t.includes('hidden from the players')));
    await settled();
    expect([await hp(), said.player.filter((t) => t.startsWith('Test Feast'))]).toEqual([20, []]);
  });
});

describe('a hit taken back', () => {
  const glory = (extra: Partial<Trigger> = {}, entry: Extra = {}) => onMoment('Test Glory', { on: 'zeroHp', action: spend([{ kind: 'bonus', target: 'ac', amount: 1 }]), duration: { rounds: 10 }, ...extra }, entry);
  /** Without a d20: a natural 1 misses whatever is added. */
  const strike = (target: string) => call(gm, 'combat.request', {
    kind: 'attack', mapId, actorTokenId: 'hero', targetTokenId: target, roll: { expression: '1d1+50' }, damage: { expression: '20', parts: [{ expression: '20', type: 'slashing' }] }, weapon: { name: 'Mace' },
  });
  const undo = (event: string) => call(player, 'economy.set', { tokenId: 'hero', patch: { undo: { event } } });
  /** A fight on the hero's turn, and the orc struck down. */
  const felled = async (features: unknown[]) => {
    await place(foe('orc', 2), foe('ogre', 0), foe('imp', 2, { position: { x: 2, y: 2 } }));
    await store(features, { classes: [{ name: 'Fighter', level: 5 }], class: 'Fighter' });
    fight('hero', 'orc', 'ogre');
    const { eventId, ...rest } = await strike('orc');
    expect(rest).toMatchObject({ ok: true });
    await eventually(() => tokenHp('orc'), (n) => n === 0);
    return eventId!;
  };

  /** Two hits, the effect of the second in place of the first's. */
  const both = async () => {
    const first = await felled([glory()]);
    const [earlier] = await eventually(rows, (r) => r.length === 1);
    const { eventId: second = '' } = await strike('ogre');
    await eventually(rows, (r) => r.length === 1 && r[0].id !== earlier.id);
    return { first, second, earlier };
  };
  /** A third one after them, in place of the second's. */
  const thirdHit = async () => {
    const before = (await rows()).at(0);
    const { eventId = '' } = await strike('imp');
    await eventually(rows, (r) => r.length === 1 && r[0].id !== before?.id);
    return eventId;
  };
  /** A server started anew on the same database, with every module loaded again: nothing the first one kept in memory is there. */
  const restarted = async <T>(work: (fresh: ClientSocket) => Promise<T>): Promise<T> => {
    let done: T;
    await jest.isolateModulesAsync(async () => {
      const { createWsTestServer: start } = jest.requireActual<typeof import('../../__tests__/helpers/websocket-test-server')>('../../__tests__/helpers/websocket-test-server');
      const { prisma: own } = jest.requireActual<typeof import('../../config/database')>('../../config/database');
      const again = await start();
      const fresh = await again.connectAndAuth(await again.loginAs(gmId), campaignId);
      try { done = await work(fresh); } finally { fresh.disconnect(); await again.close(); await own.$disconnect(); }
    });
    return done!;
  };

  it('takes the effect its moment set with it, and the damage stands', async () => {
    const eventId = await felled([glory()]);
    await eventually(rows, (r) => r.length === 1);
    expect(await undo(eventId)).toMatchObject({ ok: true });
    await eventually(rows, (r) => r.length === 0);
    expect(await tokenHp('orc')).toBe(0);
  });

  it('brings back what an earlier hit had set in its place, unless that one is taken back too', async () => {
    const first = await felled([glory()]);
    const [earlier] = await eventually(rows, (r) => r.length === 1);
    const { eventId: second = '', ...struck } = await strike('ogre');
    expect(struck).toMatchObject({ ok: true });
    await eventually(rows, (r) => r.length === 1 && r[0].id !== earlier.id);
    expect(await undo(second)).toMatchObject({ ok: true });
    await eventually(rows, (r) => r.length === 1 && r[0].id === earlier.id);
    expect(await undo(first)).toMatchObject({ ok: true });
    await eventually(rows, (r) => r.length === 0);
  });

  it('the earlier one taken back first does not come back with the later', async () => {
    const first = await felled([glory()]);
    const [earlier] = await eventually(rows, (r) => r.length === 1);
    const { eventId: second = '', ...struck } = await strike('ogre');
    expect(struck).toMatchObject({ ok: true });
    await eventually(rows, (r) => r.length === 1 && r[0].id !== earlier.id);
    expect(await undo(first)).toMatchObject({ ok: true });
    expect(await undo(second)).toMatchObject({ ok: true });
    await eventually(rows, (r) => r.length === 0);
    await settled();
    expect(await rows()).toHaveLength(0);
  });

  it('of three, the second and then the third: the first returns, the rounds of both gone by', async () => {
    const { second, earlier } = await both();
    await prisma.activeEffect.updateMany({ where: { campaignId }, data: { remainingRounds: 7 } });
    const third = await thirdHit();
    await prisma.activeEffect.updateMany({ where: { campaignId }, data: { remainingRounds: 8 } });
    expect(await undo(second)).toMatchObject({ ok: true });
    expect(await undo(third)).toMatchObject({ ok: true });
    const [back, ...others] = await eventually(rows, (r) => r.length === 1 && r[0].id === earlier.id);
    expect([back.remainingRounds, others]).toEqual([earlier.remainingRounds! - 5, []]);
  });

  it('a save its moment asked for that is answered only then sets no effect', async () => {
    const dread = { name: 'Test Dread', source: { kind: 'feature', name: 'Test Dread' }, modifiers: [], trigger: { on: 'diesNear', feet: 30, foesWithin: 30, save: { ability: 'wis', dc: 13 }, action: spend([{ kind: 'bonus', target: 'ac', amount: -1 }]), duration: { rounds: 10 } } };
    const onHero = async () => (await rows()).filter((r) => r.targetCharacterId === heroId);
    /** The ogre's, as the orc dies beside it: the hero's player is asked for the save. */
    const asked = async () => {
      await prisma.activeEffect.deleteMany({ where: { campaignId } });
      await prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'ogre', effect: toJson(dread) } });
      savesAsked.length = 0;
      const eventId = await felled([]);
      const [id] = await eventually(() => savesAsked, (p) => p.length === 1);
      return { eventId, answer: () => call(player, 'combat.save', { eventId: id, tokenId: 'hero', choice: 'fail' }) };
    };
    const first = await asked();
    expect(await first.answer()).toMatchObject({ ok: true });
    await eventually(onHero, (r) => r.length === 1);
    const second = await asked();
    expect(await undo(second.eventId)).toMatchObject({ ok: true });
    expect(await second.answer()).toMatchObject({ ok: true });
    await settled();
    expect(await onHero()).toEqual([]);
  });

  it('leaves its open card nothing to use: no effect, no price', async () => {
    const eventId = await felled([glory({ cost: { from: 'Test Glory' } }, { uses: { max: 1, used: 0, recharge: 'long' } })]);
    const [card] = await eventually(() => offers, (o) => o.length === 1);
    expect(await undo(eventId)).toMatchObject({ ok: true });
    expect(await call(player, 'reaction.resolve', { id: card.id, choice: 'use' })).toMatchObject({ ok: false });
    await settled();
    expect([(await rows()).length, (await hero()).featuresAndTraits[0].uses?.used]).toEqual([0, 0]);
  });

  describe('beside the DM\'s Undo of the applied event', () => {
    const undoApplied = async (eventId: string, how: Extra = {}) => { await settled(); expect(await call(gm, 'combat.undo', { eventId, ...how })).toEqual({ ok: true }); };
    it('that takes the effect too and brings it back; the use of the turn taken back ends it then', async () => {
      const eventId = await felled([glory()]);
      const [set] = await eventually(rows, (r) => r.length === 1);
      await undoApplied(eventId);
      expect(await rows()).toHaveLength(0);
      await undoApplied(eventId, { again: true });
      expect((await rows()).map((r) => r.id)).toEqual([set.id]);
      expect(await undo(eventId)).toMatchObject({ ok: true });
      await eventually(rows, (r) => r.length === 0);
    });

    it('both taken back by the DM: neither effect returns with the use of the later', async () => {
      const { first, second, earlier } = await both();
      await undoApplied(second);
      expect((await rows()).map((r) => r.id)).toEqual([earlier.id]);
      await undoApplied(first);
      expect(await undo(second)).toMatchObject({ ok: true });
      await settled();
      expect(await rows()).toHaveLength(0);
    });

    it('the use of the earlier taken back: its effect does not return with the DM\'s Undo of the later', async () => {
      const { first, second } = await both();
      expect(await undo(first)).toMatchObject({ ok: true });
      await undoApplied(second);
      expect(await rows()).toHaveLength(0);
    });

    it('nor after a restart of the server', async () => {
      const { first, second } = await both();
      expect(await undo(first)).toMatchObject({ ok: true });
      await settled();
      await restarted(async (fresh) => expect(await call(fresh, 'combat.undo', { eventId: second })).toEqual({ ok: true }));
      expect(await rows()).toHaveLength(0);
    });

    it('the use of the second taken back, the first\'s effect returns also from under a third', async () => {
      const { second, earlier } = await both();
      expect(await undo(second)).toMatchObject({ ok: true });
      await eventually(rows, (r) => r.length === 1 && r[0].id === earlier.id);
      await undoApplied(await thirdHit());
      expect((await rows()).map((r) => r.id)).toEqual([earlier.id]);
    });

    it('the use of the second taken back, the first is the last there is: the DM can take it back', async () => {
      const { first, second, earlier } = await both();
      expect(await undo(second)).toMatchObject({ ok: true });
      await eventually(rows, (r) => r.length === 1 && r[0].id === earlier.id);
      await undoApplied(first);
      expect(await rows()).toHaveLength(0);
    });

    it('the first taken back from under a third, the second\'s use too: the third goes and comes alone', async () => {
      const { first, second, earlier } = await both();
      const third = await thirdHit();
      expect(await undo(second)).toMatchObject({ ok: true });
      await undoApplied(first);
      await undoApplied(third);
      expect(await rows()).toHaveLength(0);
      await undoApplied(third, { again: true });
      const [again, ...others] = await rows();
      expect([again.id === earlier.id, others]).toEqual([false, []]);
    });

    it('two events said to have ended each other\'s effects, both uses taken back, hold nothing up', async () => {
      const { first, second } = await both();
      const [later] = await rows();
      const third = await thirdHit();
      await prisma.appliedChange.create({ data: { campaignId, eventId: first, kind: 'effect', rowId: later.id, change: toJson({ was: later, is: null }) } });
      expect(await undo(first)).toMatchObject({ ok: true });
      expect(await undo(second)).toMatchObject({ ok: true });
      await undoApplied(third);
      expect(await rows()).toHaveLength(0);
    });

    it('applied again after its use was taken back, it leaves the effect that stood before it', async () => {
      const { second, earlier } = await both();
      await undoApplied(second);
      expect(await undo(second)).toMatchObject({ ok: true });
      await undoApplied(second, { again: true });
      expect((await rows()).map((r) => r.id)).toEqual([earlier.id]);
      await undoApplied(second);
      expect((await rows()).map((r) => r.id)).toEqual([earlier.id]);
    });

    it.each([['with the use of a second taken back', true], ['with none between', false]])('applied again under a later one that stands, it is refused: %s', async (_name, between) => {
      let first: string;
      if (between) {
        const hits = await both();
        first = hits.first;
        await thirdHit();
        expect(await undo(hits.second)).toMatchObject({ ok: true });
        await undoApplied(first);
      } else {
        first = await felled([glory()]);
        await eventually(rows, (r) => r.length === 1);
        await undoApplied(first);
        await thirdHit();
      }
      await settled();
      const standing = (await rows()).map((r) => r.id);
      expect(standing).toHaveLength(1);
      expect(await call(gm, 'combat.undo', { eventId: first, again: true })).toMatchObject({ ok: false, error: expect.stringContaining('again since') });
      expect((await rows()).map((r) => r.id)).toEqual(standing);
    });

    it('of three, the use of the second taken back: the first returns with the DM\'s Undo of the third, and goes as that is applied again', async () => {
      const { second, earlier } = await both();
      const third = await thirdHit();
      expect(await undo(second)).toMatchObject({ ok: true });
      await undoApplied(third);
      expect((await rows()).map((r) => r.id)).toEqual([earlier.id]);
      await undoApplied(third, { again: true });
      const [again, ...others] = await rows();
      expect([again.id === earlier.id, others]).toEqual([false, []]);
      await undoApplied(third);
      expect((await rows()).map((r) => r.id)).toEqual([earlier.id]);
    });
  });

  it('takes what a roll on a table set for it, with a duration or without', async () => {
    const ac = { modifiers: [{ kind: 'bonus', target: 'ac', amount: 1 }] as Modifier[] };
    const table = (duration?: Trigger['duration']): Trigger['action'] => ({ table: { sides: 4, rows: [2, 4].map((upTo) => ({ upTo, text: 'A shell of light', does: ac, ...(duration && { duration }) })) } });
    for (const duration of [{ rounds: 10 }, undefined]) {
      const eventId = await felled([onMoment('Test Chance', { on: 'zeroHp', action: table(duration) })]);
      await eventually(rows, (r) => r.length === 1);
      expect(await undo(eventId)).toMatchObject({ ok: true });
      await eventually(rows, (r) => r.length === 0);
    }
  });

  it('leaves alone what another hit set', async () => {
    const eventId = await felled([glory(), onMoment('Test Shell', { on: 'used', used: 'dash', action: spend([{ kind: 'bonus', target: 'ac', amount: 1 }]), duration: { rounds: 1 } })]);
    await eventually(rows, (r) => r.length === 1);
    expect(await call(player, 'economy.use', { tokenId: 'hero', action: 'dash', slot: 'bonus' })).toMatchObject({ ok: true });
    await eventually(rows, (r) => r.length === 2);
    expect(await undo(eventId)).toMatchObject({ ok: true });
    const [left, ...others] = await eventually(rows, (r) => r.length === 1);
    expect([(left.effect as { name?: string }).name, others]).toEqual(['Test Shell', []]);
  });
});
