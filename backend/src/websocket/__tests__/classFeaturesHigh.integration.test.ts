// Added for Mistwarden on 2026-12-25.
/**
 * SRD 5.1 class features from 11th level on that the server works out, over real sockets:
 *
 * - Relentless Rage: the save against 0 hit points, its DC until a rest, by hand under suggest and manual.
 * - Whirlwind Attack, Volley: the whole action for one attack against each creature near, and nothing after it.
 * - Holy Nimbus: 10 radiant damage as an enemy starts its turn near. Purity of Spirit, Protection from Evil and Good: disadvantage
 *   for an attacker of the types they name, its reason for the DM alone.
 * - Hurl Through Hell: offered on a hit, the damage at the end of the warlock's next turn, none for a fiend.
 * - Cleansing Touch (`feature.heal`): one spell ended for a use. Use Magic Device: a scroll of no class of the reader's.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import type { Prisma } from '@prisma/client';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { cleanupUsers, createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { getBlankCharacterTemplate } from '../../validators/game-systems';
import { toJson } from '../../utils/prisma-json';
import { srdSpellEffect } from '../../utils/rules/effects/srdSpells';
import { switchableStates } from '../../utils/rules/effects/evaluate';
import { onTurnChange, runHook } from '../../services/effectClock';
import { readEffects } from '../../utils/rules/effects/model';
import { settleIncapacitated } from '../../services/bindingConditions';
import { clearOffers, type ReactionOffer } from '../../services/reactions';
import type { CombatEvent } from '../../utils/rules/effects/combatEvent';
import { clearState, getState, setState } from '../initiativeState';

jest.setTimeout(40000);

type Extra = Record<string, unknown>;
type Answer = { ok: boolean; error?: string; ask?: string; eventId?: string; id?: string; applied?: string[]; warning?: string };
const app = createTestApp();
const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string, playerId: string, campaignId: string, mapId: string, heroId: string, friendId: string;
let gm: ClientSocket, player: ClientSocket;
let http: ReturnType<typeof request.agent>;
const events: CombatEvent[] = [];
const seenByPlayer: string[] = [];

const blank = getBlankCharacterTemplate('FIFTH_EDITION' as never) as Extra;
const stat = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });
const sheet = (name: string, level: number, extra: Extra = {}) => ({
  ...blank, characterName: 'Vela', class: name, level, classes: [{ name, level }], proficiencyBonus: 4, hp: { current: 40, maximum: 40, temporary: 0 }, conditions: [], activeEffects: [],
  stats: { strength: stat(14), dexterity: stat(16), constitution: stat(12), intelligence: stat(10), wisdom: stat(14), charisma: stat(18) }, ...extra,
});
const store = (data: Extra, id = heroId) => prisma.character.update({ where: { id }, data: { data: toJson(data) } });
const call = async (socket: ClientSocket, event: string, payload: unknown): Promise<Answer> => {
  const answer = await socket.timeout(10000).emitWithAck(event, payload) as Answer;
  if (!answer.error?.startsWith('Too many')) return answer;
  await new Promise((r) => setTimeout(r, 1000));
  return call(socket, event, payload);
};
async function eventually<T>(read: () => Promise<T> | T, ok: (value: T) => boolean): Promise<T> {
  for (let i = 0; i < 100; i += 1) {
    const value = await read();
    if (ok(value)) return value;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`never held: ${JSON.stringify(await read())}`);
}
const switchOn = async (data: unknown, key: string, socket = player): Promise<string> => {
  const { effect } = switchableStates(data).find((s) => s.key === key)!;
  const answer = await call(socket, 'effect.apply', { targets: [{ characterId: heroId }], effect, sourceCharacterId: heroId });
  expect(answer).toMatchObject({ ok: true });
  return answer.applied![0];
};
const rowsOn = (target: Prisma.ActiveEffectWhereInput) => prisma.activeEffect.findMany({ where: { campaignId, ...target } });
const turn = (prev: string, next: string, roundWrapped = false) => onTurnChange(server.io, campaignId, { prev, next, roundWrapped } as never);
const tokenNow = async (id: string) => ((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens as unknown as Array<{ id: string; hp: { current: number } | null; conditions: string[] }>).find((t) => t.id === id)!;
const place = (...tokens: Extra[]) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens) } });
const fightOf = (...order: string[]) => setState(campaignId, { active: true, round: 1, currentTokenId: order[0], turnId: randomUUID(), combatants: order.map((tokenId) => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: 'npc' as const, disposition: null, characterId: tokenId === 'hero' ? heroId : null })) } as never);
const economy = () => getState(campaignId).combatants.find((c) => c.tokenId === 'hero')?.economy;
/** The last copy of an event the DM was sent. */
const eventAt = async (id: string, stage: string) => (await eventually(() => events.filter((e) => e.id === id).at(-1), (e) => e?.stage === stage))!;
const hero = (x = 1) => tok('hero', x, { characterId: heroId, controlledBy: playerId, type: 'player' });
const foe = (id: string, x: number, extra: Extra = {}) => tok(id, x, { disposition: 'hostile', hp: { current: 90, max: 90, temp: 0 }, statBlock: { ac: 10, creatureType: 'Medium humanoid' }, ...extra });
const tok = (id: string, x: number, extra: Extra = {}) => ({
  id, name: id, imageUrl: '', position: { x, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0, conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', ...extra,
});

beforeAll(async () => {
  const [g, p] = [await createTestUser({ email: `classhigh-gm-${runId}@test.mistwarden.local` }), await createTestUser({ email: `classhigh-p-${runId}@test.mistwarden.local` })];
  [gmId, playerId] = [g.id, p.id];
  http = request.agent(app);
  expect((await http.post('/api/auth/login').send({ email: p.email, password: TEST_PASSWORD })).status).toBe(200);
  campaignId = (await prisma.campaign.create({ data: { name: `High features ${runId}`, ownerId: gmId, vibeSettings: {}, gameSystem: 'FIFTH_EDITION', status: 'ACTIVE' } })).id;
  const make = async (name: string) => (await prisma.character.create({ data: { userId: playerId, campaignId, name, gameSystem: 'FIFTH_EDITION', data: toJson(sheet('Fighter', 3)) } })).id;
  [heroId, friendId] = [await make('Vela'), await make('Tam')];
  await prisma.campaignMembership.createMany({ data: [{ userId: gmId, campaignId, role: 'GM', characterIds: [] }, { userId: playerId, campaignId, role: 'PLAYER', characterIds: [heroId, friendId] }] });
  mapId = (await prisma.map.create({ data: { campaignId, name: 'Yard', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x', width: 30, height: 10, gridSize: 50, fogEnabled: false, annotations: [], tokens: [] } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
  gm.on('combat.event', (e: CombatEvent) => { events.push(e); });
  player.onAny((event: string, payload: unknown) => { seenByPlayer.push(JSON.stringify([event, payload])); });
});

beforeEach(async () => {
  clearOffers();
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto', attackDamage: 'suggest' } } });
  await store(sheet('Fighter', 3), friendId);
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([
    tok('hero', 1, { characterId: heroId, controlledBy: playerId, type: 'player' }),
    tok('friend', 5, { characterId: friendId, controlledBy: playerId, type: 'player' }),
    tok('orc', 2, { disposition: 'hostile', hp: { current: 60, max: 60, temp: 0 }, statBlock: { ac: 15 } }),
  ]) } });
  events.length = 0;
  seenByPlayer.length = 0;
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

describe('Relentless Rage (SRD 5.1)', () => {
  type Stored = { hp: { current: number }; featuresAndTraits?: Array<{ uses?: { used: number } }>; zeroHpSaves?: Record<string, number>; deathSaves?: { failures: number } };
  const stats = Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((k) => [k, stat(10)]));
  const barbarian = (over: object = {}) => ({
    ...sheet('Barbarian', 11), hp: { current: 10, maximum: 30, temporary: 0 }, stats, savingThrows: {},
    activeEffects: [{ id: 'r', name: 'Rage', until: 'manual' }], ...over,
  });
  const now = async () => (await prisma.character.findUniqueOrThrow({ where: { id: heroId } })).data as unknown as Stored;
  /** A hit of `amount` with every d20 showing `face`; what is stored after it, the saves rolled and what the player is told. */
  const hurt = async (amount: number, face: number, over: object | null = {}, mode?: string) => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: mode ? { deathSaves: mode } : {}, rules: {} } });
    if (over) await prisma.character.update({ where: { id: heroId }, data: { data: toJson(barbarian(over)) } });
    await prisma.diceRoll.deleteMany({ where: { campaignId } });
    seenByPlayer.length = 0;
    const random = jest.spyOn(Math, 'random').mockReturnValue((face - 0.5) / 20);
    expect(await call(gm, 'character.hp.update', { characterId: heroId, delta: -amount })).toMatchObject({ ok: true });
    await new Promise((r) => setTimeout(r, 150));
    random.mockRestore();
    const told = seenByPlayer.map((t) => JSON.parse(t) as [string, { text: string }]).filter(([e]) => e === 'effect.hook').map(([, p]) => p.text).filter((t) => t.startsWith('Relentless'));
    const { hp, zeroHpSaves, featuresAndTraits } = await now();
    return { hp: hp.current, saves: zeroHpSaves, used: featuresAndTraits?.[0]?.uses?.used, rolls: (await prisma.diceRoll.findMany({ where: { campaignId } })).map((r) => r.purpose), told };
  };
  const ENDURANCE = { featuresAndTraits: [{ name: 'Relentless Endurance', uses: { max: 1, used: 0, recharge: 'long' } }] };
  const SAVE = 'Constitution Save (Relentless Rage)';
  afterAll(() => prisma.campaign.update({ where: { id: campaignId }, data: { automation: {} } }));

  it('stands at 1 hit point on a save against DC 10, and 5 more each time until a rest', async () => {
    expect(await hurt(10, 10)).toEqual({ hp: 1, saves: { 'Relentless Rage': 1 }, used: undefined, rolls: [SAVE], told: ['Relentless Rage: 1 hit point instead of 0'] });
    // DC 15 now: 14 is not enough, and the failure counts as well.
    expect(await hurt(1, 14, null)).toMatchObject({ hp: 0, saves: { 'Relentless Rage': 2 }, rolls: [SAVE], told: [] });
    expect(await hurt(10, 19, { zeroHpSaves: { 'Relentless Rage': 2 } })).toMatchObject({ hp: 0, saves: { 'Relentless Rage': 3 } });
    expect(await hurt(10, 20, { zeroHpSaves: { 'Relentless Rage': 2 } })).toMatchObject({ hp: 1, saves: { 'Relentless Rage': 3 } });
  });

  it('adds the Constitution save, and counts a rage the table put on', async () => {
    expect(await hurt(10, 6, { savingThrows: { constitution: { proficient: true, bonus: 4 } } })).toMatchObject({ hp: 1 });
    await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: heroId, effect: toJson({ name: 'Rage', source: { kind: 'feature', name: 'Rage' }, modifiers: [], inState: { key: 'rage' } }) } });
    expect(await hurt(10, 10, { activeEffects: [] })).toMatchObject({ hp: 1 });
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
  });

  it('is one save however often it is listed, by the class or by hand', async () => {
    const twice = { featuresAndTraits: ['Relentless Rage', 'Relentless Rage'].map((name) => ({ name, description: '' })) };
    expect(await hurt(10, 10, twice)).toMatchObject({ hp: 1, saves: { 'Relentless Rage': 1 }, rolls: [SAVE] });
  });

  it.each<[string, number, object]>([
    ['no rage', 10, { activeEffects: [] }],
    ['barbarian level 10, another class beside it', 10, { classes: [{ name: 'Barbarian', level: 10 }, { name: 'Fighter', level: 5 }] }],
    ['a blow that kills outright', 40, {}],
    ['damage that leaves a hit point', 9, {}],
    ['damage at 0', 5, { hp: { current: 0, maximum: 30, temporary: 0 } }],
  ])('asks no save for %s', async (_what, amount, over) => {
    expect(await hurt(amount, 20, over)).toMatchObject({ saves: undefined, rolls: [], told: [] });
  });

  it('comes before Relentless Endurance, which is spent only where the save fails', async () => {
    expect(await hurt(10, 10, ENDURANCE)).toMatchObject({ hp: 1, used: 0 });
    expect(await hurt(10, 9, ENDURANCE)).toMatchObject({ hp: 1, used: 1, saves: { 'Relentless Rage': 1 }, told: ['Relentless Endurance: 1 hit point instead of 0, used until a long rest'] });
  });

  it.each(['suggest', 'manual'])('is only said under %s: nothing is rolled or counted', async (mode) => {
    expect(await hurt(10, 20, { zeroHpSaves: { 'Relentless Rage': 1 } }, mode)).toEqual({
      hp: 0, saves: { 'Relentless Rage': 1 }, used: undefined, rolls: [], told: ['Relentless Rage: a Constitution saving throw, DC 15, may keep it at 1 hit point instead of 0'],
    });
  });
});

describe('Whirlwind Attack and Volley (Hunter)', () => {
  const hunter = (extra: Extra = {}) => sheet('Ranger', 11, { featuresAndTraits: [{ name: 'Whirlwind Attack', description: '' }, { name: 'Volley', description: '' }], ...extra });
  const strike = (target: string, extra: Extra = {}, socket = player) => call(socket, 'combat.request', {
    kind: 'attack', mapId, actorTokenId: 'hero', targetTokenId: target, roll: { expression: '1d20+5' }, weapon: { name: 'Longsword' }, weaponAttack: { range: 5 }, sweep: 'Whirlwind Attack', ...extra,
  });
  const shoot = (target: string) => strike(target, { weapon: { name: 'Longbow' }, weaponAttack: { range: 150, properties: ['Ammunition'] }, sweep: 'Volley' });
  beforeEach(async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { standardActions: 'auto', effects: 'auto', attackDamage: 'suggest' } } });
    await store(hunter());
    await place(hero(4), foe('a', 3), foe('b', 5), { ...foe('c', 4), position: { x: 4, y: 2 } }, foe('far', 12), foe('farther', 18));
    fightOf('hero', 'a');
  });

  it('is one attack against each creature within 5 feet, more than Extra Attack gives, for the whole action', async () => {
    for (const id of ['a', 'b', 'c']) expect(await strike(id)).toMatchObject({ ok: true });
    expect(economy()).toMatchObject({ action: true, bonus: false, attacks: { left: 0 } });
    expect(await strike('a')).toMatchObject({ ok: false, error: 'Whirlwind Attack makes one attack against each creature' });
    expect(await strike('far')).toMatchObject({ ok: false, error: 'Whirlwind Attack reaches creatures within 5 feet' });
    expect(await strike('b', { sweep: undefined })).toMatchObject({ ok: false, error: 'The attacks of this turn are used' });
    // It was no Attack action: no two-weapon fighting after it.
    expect(await strike('b', { sweep: undefined, bonus: 'offHand', weaponAttack: { range: 5, properties: ['Light'] } })).toMatchObject({ ok: false });
  });

  it('takes a free action: not after an attack of the Attack action, but with Action Surge\'s', async () => {
    expect(await strike('a', { sweep: undefined })).toMatchObject({ ok: true });
    expect(await strike('b')).toMatchObject({ ok: false, error: 'The action is used this turn' });
    await store(hunter({ classes: [{ name: 'Ranger', level: 11 }, { name: 'Fighter', level: 2 }] }));
    fightOf('hero', 'a');
    expect(await strike('a')).toMatchObject({ ok: true });
    expect(await call(player, 'economy.use', { tokenId: 'hero', action: 'actionSurge' })).toMatchObject({ ok: true });
    expect(await strike('a')).toMatchObject({ ok: true });
    expect(await strike('a')).toMatchObject({ ok: false });
  });

  it('gives the action back once every one of its attacks is taken back', async () => {
    const ids = [(await strike('a')).eventId!, (await strike('b')).eventId!];
    expect(await call(gm, 'economy.set', { tokenId: 'hero', patch: { undo: { event: ids[0] } } })).toMatchObject({ ok: true });
    expect(economy()).toMatchObject({ action: true, attacks: { left: 0 } });
    expect(await call(gm, 'economy.set', { tokenId: 'hero', patch: { undo: { event: ids[1] } } })).toMatchObject({ ok: true });
    expect(economy()).toMatchObject({ action: false });
    expect(economy()?.attacks).toBeUndefined();
  });

  it('Volley: targets near one point, with a ranged weapon', async () => {
    expect(await shoot('b')).toMatchObject({ ok: true });
    expect(await shoot('c')).toMatchObject({ ok: true });
    expect(await shoot('farther')).toMatchObject({ ok: false, error: 'The targets of Volley stand within 10 feet of one point' });
    fightOf('hero', 'a');
    expect(await strike('a', { sweep: 'Volley' })).toMatchObject({ ok: false, error: 'Volley is no feature of this creature for that attack' });
  });

  it('Volley with a crossbow is one shot, as any action with one is', async () => {
    const bolt = { weapon: { name: 'Light Crossbow' }, weaponAttack: { range: 80, properties: ['Ammunition', 'Loading'] }, sweep: 'Volley' };
    expect(await strike('b', bolt)).toMatchObject({ ok: true });
    expect(await strike('c', bolt)).toMatchObject({ ok: false, error: expect.stringContaining('loading property') });
  });

  it('is refused without the feature, told to the DM, and counts nothing by hand', async () => {
    await store(hunter({ featuresAndTraits: [] }));
    expect(await strike('a')).toMatchObject({ ok: false, error: 'Whirlwind Attack is no feature of this creature for that attack' });
    expect(await strike('a', {}, gm)).toMatchObject({ ok: true, warning: expect.stringContaining('no feature of this creature') });
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { standardActions: 'manual' } } });
    await store(hunter());
    fightOf('hero', 'a');
    for (const id of ['a', 'a', 'far']) expect(await strike(id)).toMatchObject({ ok: true });
    expect(economy()?.action ?? false).toBe(false);
  });
});

describe('Holy Nimbus (Oath of Devotion)', () => {
  const paladin = () => sheet('Paladin', 20, { classes: [{ name: 'Paladin', level: 20, subclass: 'Oath of Devotion' }], featuresAndTraits: [{ name: 'Holy Nimbus', description: '', uses: { max: 1, used: 0, recharge: 'long' } }] });
  it('burns an enemy that starts its turn within 30 feet for 10, no friend, none farther, and nobody once it is over', async () => {
    await store(paladin());
    await place(hero(), foe('near', 4), foe('far', 12), foe('pal', 3, { disposition: 'friendly' }));
    fightOf('hero', 'near', 'far', 'pal');
    const id = await switchOn(paladin(), 'holy-nimbus');
    await eventually(() => rowsOn({ targetTokenId: 'near' }), (r) => r.length === 1);
    await turn('hero', 'near');
    await turn('near', 'far');
    await turn('far', 'pal');
    expect([(await tokenNow('near')).hp!.current, (await tokenNow('far')).hp!.current, (await tokenNow('pal')).hp!.current]).toEqual([80, 90, 90]);
    expect(await call(player, 'effect.end', { id })).toMatchObject({ ok: true });
    await eventually(() => rowsOn({ targetTokenId: 'near' }), (r) => r.length === 0);
    await turn('hero', 'near');
    expect((await tokenNow('near')).hp!.current).toBe(80);
  });
});

describe('Purity of Spirit and Protection from Evil and Good', () => {
  const pure = () => sheet('Paladin', 15, { featuresAndTraits: [{ name: 'Purity of Spirit', description: '' }] });
  const attack = async (from: string, roll: Extra = { expression: '1d20+5' }) => {
    const { eventId } = await call(gm, 'combat.request', { kind: 'attack', mapId, actorTokenId: from, targetTokenId: 'hero', roll });
    const event = await eventually(() => events.filter((e) => e.id === eventId).at(-1), (e) => !!e?.roll);
    return [event!.roll!.mode, event!.targets[0].byTraits];
  };
  beforeEach(() => place(hero(), foe('orc', 2), foe('imp', 0, { statBlock: { ac: 10, creatureType: 'Tiny fiend (devil), lawful evil' } })));

  it('a fiend attacks at a disadvantage, a humanoid does not, and only the DM reads why', async () => {
    await store(pure());
    expect(await attack('imp')).toEqual(['disadvantage', ['Protected against creatures of its type']]);
    expect(await attack('orc')).toEqual([undefined, undefined]);
    // An advantage it has cancels out; a d20 its roller settled stands.
    expect((await attack('imp', { expression: '2d20kh1+5' }))[0]).toBeUndefined();
    expect((await attack('imp', { expression: '1d20+5', settled: true }))[0]).toBeUndefined();
    await new Promise((r) => setTimeout(r, 200));
    expect(seenByPlayer.join()).not.toMatch(/byTraits|of its type|fiend/i);
  });

  it('of an NPC sheet, which names no type, the DM alone is told, and the attack is rolled as it stands', async () => {
    await store(pure());
    const npc = await prisma.character.create({ data: { userId: gmId, campaignId, name: 'Quasil', npc: true, gameSystem: 'FIFTH_EDITION', data: toJson(sheet('Fighter', 3)) } });
    await place(hero(), foe('npc', 2, { characterId: npc.id, hp: null }));
    const told: string[] = [];
    const hear = (p: { text: string }) => { told.push(p.text); };
    gm.on('effect.hook', hear);
    expect(await attack('npc')).toEqual([undefined, undefined]);
    await eventually(() => told, (t) => t.some((x) => /^Purity of Spirit: npc attacks hero\. Its creature type is not known/.test(x)));
    gm.off('effect.hook', hear);
    expect(seenByPlayer.join()).not.toMatch(/creature type is not known/);
    // A player's character is a humanoid: nothing to say.
    await place(hero(), tok('friend', 2, { characterId: friendId, controlledBy: playerId, type: 'player' }));
    told.length = 0;
    await attack('friend');
    await new Promise((r) => setTimeout(r, 200));
    expect(told).toEqual([]);
  });

  it('the spell on another creature does the same while it lasts', async () => {
    await store(sheet('Fighter', 3));
    expect((await attack('imp'))[0]).toBeUndefined();
    const put = await call(gm, 'effect.apply', { targets: [{ characterId: heroId }], effect: srdSpellEffect('protection from evil and good'), sourceCharacterId: friendId });
    expect(put).toMatchObject({ ok: true });
    expect((await attack('imp'))[0]).toBe('disadvantage');
    expect(await call(gm, 'effect.end', { id: put.applied![0] })).toMatchObject({ ok: true });
    expect((await attack('imp'))[0]).toBeUndefined();
  });
});

describe('Hurl Through Hell (The Fiend)', () => {
  const NAME = 'Hurl Through Hell';
  const warlock = () => sheet('Warlock', 14, { featuresAndTraits: [{ name: NAME, description: '', uses: { max: 1, used: 0, recharge: 'long' } }] });
  const used = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: heroId } })).data as unknown as { featuresAndTraits: Array<{ uses: { used: number } }> }).featuresAndTraits[0].uses.used;
  const offers: ReactionOffer[] = [];
  const hear = (o: ReactionOffer) => { offers.push(o); };
  beforeAll(() => { player.on('reaction.offer', hear); });
  afterAll(() => { player.off('reaction.offer', hear); });
  const hit = async (target: string) => (await call(player, 'combat.request', { kind: 'attack', mapId, actorTokenId: 'hero', targetTokenId: target, roll: { expression: '1d1+29' }, spell: { name: 'Eldritch Blast' } })).eventId!;
  /** Hit, hurled and applied by the DM. */
  const hurl = async (target: string) => {
    const id = await hit(target);
    const offer = (await eventually(() => offers.find((o) => o.eventId === id), Boolean))!;
    const answers = await Promise.all([1, 2].map(() => call(player, 'reaction.resolve', { id: offer.id, choice: 'use' })));
    expect(answers.filter((a) => a.ok)).toHaveLength(1);
    await eventAt(id, 'resolved');
    expect(await call(gm, 'combat.apply', { eventId: id })).toMatchObject({ ok: true });
    return offer;
  };
  const told: string[] = [];
  const listen = (p: { text: string }) => { told.push(p.text); };
  beforeAll(() => { gm.on('effect.hook', listen); });
  afterAll(() => { gm.off('effect.hook', listen); });
  beforeEach(async () => {
    offers.length = 0;
    told.length = 0;
    await store(warlock());
    await place(hero(), foe('orc', 2), foe('imp', 3, { statBlock: { ac: 10, creatureType: 'Tiny fiend (devil), lawful evil' } }));
    fightOf('hero', 'orc', 'imp');
  });

  it('is offered on a hit, spent once, and hurts at the end of the warlock\'s next turn, not of this one', async () => {
    const offer = await hurl('orc');
    expect(offer).toMatchObject({ text: `You hit orc: ${NAME} for a use?`, options: [{ name: `${NAME} (a use)` }] });
    expect(await used()).toBe(1);
    expect((await tokenNow('orc')).conditions).toEqual(['Incapacitated']);
    await turn('hero', 'orc');
    await turn('orc', 'hero', true);
    expect(told).toEqual([]);
    await turn('hero', 'orc');
    await eventually(() => told, (t) => t.length === 2);
    expect(told[0]).toMatch(/takes \d+ psychic damage/);
    expect(told[1]).toMatch(/returns to the space it left/);
    expect([await rowsOn({ targetTokenId: 'orc' }), (await tokenNow('orc')).conditions]).toEqual([[], []]);
    // Used: the next hit offers nothing.
    const next = await hit('orc');
    await eventAt(next, 'resolved');
    expect(offers.filter((o) => o.eventId === next)).toEqual([]);
  });

  it('of an NPC sheet, which names no type, nothing is rolled: the DM is told; its concentration and grapple go on, and the DM is told of that too', async () => {
    const mage = { ...sheet('Wizard', 5), hp: { current: 90, maximum: 90, temporary: 0 }, concentration: { spell: 'Bless' } };
    const npc = await prisma.character.create({ data: { userId: gmId, campaignId, name: 'Quasil', npc: true, gameSystem: 'FIFTH_EDITION', data: toJson(mage) } });
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto', attackDamage: 'suggest', concentration: 'auto' } } });
    await place(hero(), foe('npc', 2, { characterId: npc.id, hp: null }), foe('imp', 3));
    fightOf('hero', 'npc', 'imp');
    await prisma.activeEffect.create({ data: { campaignId, targetTokenId: 'imp', sourceCharacterId: npc.id, sourceTokenId: 'npc', effect: toJson({ name: 'Grappled', source: { kind: 'condition', name: 'Grapple' }, modifiers: [{ kind: 'condition', condition: 'grappled' }] }) } });
    await hurl('npc');
    const now = async () => (await prisma.character.findUniqueOrThrow({ where: { id: npc.id } })).data as unknown as typeof mage & { conditions: string[] };
    await eventually(() => told, (t) => t.some((x) => x.startsWith('Gone: ')));
    expect(await now()).toMatchObject({ conditions: ['incapacitated'], concentration: { spell: 'Bless' } });
    expect(await rowsOn({ targetTokenId: 'imp' })).toHaveLength(1);
    const before = (await now()).hp.current;
    await turn('hero', 'npc');
    await turn('npc', 'hero', true);
    await prisma.diceRoll.deleteMany({ where: { campaignId } });
    await turn('hero', 'npc');
    await eventually(() => told, (t) => t.some((x) => /creature type is not known\. Unless it is a fiend, it takes 10d10 psychic damage/.test(x)));
    expect(told.filter((x) => x.startsWith('Gone: '))).toHaveLength(1);
    expect((await now()).hp.current).toBe(before);
    expect(seenByPlayer.join()).not.toMatch(/creature type is not known|Gone: /);
  });

  it('really incapacitated besides, its concentration ends as ever', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto', attackDamage: 'suggest', concentration: 'auto' } } });
    const npc = await prisma.character.create({ data: { userId: gmId, campaignId, name: 'Quasil', npc: true, gameSystem: 'FIFTH_EDITION', data: toJson({ ...sheet('Wizard', 5), concentration: { spell: 'Bless' } }) } });
    const put = (name: string, gone: boolean) => call(gm, 'effect.apply', { targets: [{ characterId: npc.id }], effect: { name, source: { kind: 'manual', name }, modifiers: [{ kind: 'condition', condition: 'incapacitated', ...(gone && { gone: true }) }] } });
    const spell = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: npc.id } })).data as { concentration?: { spell: string } | null }).concentration?.spell;
    await put('Test Away', true);
    await settleIncapacitated(campaignId, { characterId: npc.id });
    expect(await spell()).toBe('Bless');
    await put('Test Daze', false);
    await settleIncapacitated(campaignId, { characterId: npc.id });
    expect(await spell()).toBeUndefined();
  });

  it('a fiend is gone as long and takes no damage', async () => {
    await hurl('imp');
    await turn('hero', 'orc');
    await turn('orc', 'hero', true);
    await turn('hero', 'orc');
    await eventually(() => told, (t) => t.length > 0);
    expect(told.join()).not.toMatch(/damage/);
    expect(await rowsOn({ targetTokenId: 'imp' })).toEqual([]);
  });
});

describe('Fiendish Resilience (The Fiend)', () => {
  it('halves what a magic item does by itself, and gives way to a magic weapon', async () => {
    const hpNow = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: heroId } })).data as { hp: { current: number } }).hp.current;
    await store(sheet('Warlock', 14, { classes: [{ name: 'Warlock', level: 14, subclass: 'The Fiend' }], hp: { maximum: 90, current: 90, temporary: 0 }, featuresAndTraits: [{ name: 'Fiendish Resilience (Slashing)', description: '' }] }));
    const effect = { name: 'Test Thorn', source: { kind: 'item', name: 'Test Thorn' }, modifiers: [], hooks: [{ at: 'turnEnd', of: 'target', action: { damage: 10, type: 'slashing' } }] };
    expect(await call(gm, 'effect.apply', { targets: [{ characterId: heroId }], effect })).toMatchObject({ ok: true });
    const [row] = await rowsOn({ targetCharacterId: heroId });
    const stored = readEffects([row.effect])![0];
    await runHook(server.io, campaignId, { row, effect: stored, hook: stored.hooks![0] });
    expect(await hpNow()).toBe(85);
    const hit = await call(gm, 'combat.request', { kind: 'attack', mapId, actorTokenId: 'orc', targetTokenId: 'hero', roll: { expression: '1d1+29' }, traits: { magical: true }, weapon: { name: 'Test Blade' }, damage: { expression: '1d1+9', parts: [{ expression: '1d1+9', type: 'slashing' }] } });
    await eventAt(hit.eventId!, 'applied');
    expect(await hpNow()).toBe(75);
  });
});

describe('Cleansing Touch', () => {
  const paladin = (used = 0) => sheet('Paladin', 14, { featuresAndTraits: [{ name: 'Cleansing Touch', description: '', uses: { max: 4, used, recharge: 'long' } }] });
  const touch = (extra: Extra = {}) => call(player, 'feature.heal', { requestId: randomUUID(), characterId: heroId, featureIndex: 0, featureName: 'Cleansing Touch', targets: [{ characterId: heroId }], ...extra });
  const used = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: heroId } })).data as unknown as { featuresAndTraits: Array<{ uses: { used: number } }> }).featuresAndTraits[0].uses.used;
  const put = (name: string, extra: Extra = {}, more: Extra = {}) => call(gm, 'effect.apply', { targets: [{ characterId: heroId }], effect: { name, source: { kind: 'spell', name }, modifiers: [], ...extra }, ...more });
  const names = async () => (await rowsOn({ targetCharacterId: heroId })).flatMap(({ effect }) => { const e = effect as { name: string; source: { kind: string } }; return e.source.kind === 'area' ? [] : [e.name]; }).sort();
  beforeEach(() => store(paladin()));

  it('ends a harmful spell by itself, and nothing that is no spell', async () => {
    await put('Test Boon', { tone: 'beneficial' });
    await put('Test Hex', { tone: 'harmful' });
    await put('Test Venom', { source: { kind: 'manual', name: 'Test Venom' }, tone: 'harmful' });
    expect(await touch()).toMatchObject({ ok: true });
    expect([await names(), await used()]).toEqual([['Test Boon', 'Test Venom'], 1]);
    expect(await prisma.diceRoll.count({ where: { campaignId } })).toBe(0);
  });

  it('asks which of the others ends, by those in sight alone, and spends nothing before the pick', async () => {
    await put('Test Boon', { tone: 'beneficial' });
    await put('Test Aid', { tone: 'beneficial' });
    expect(await put('Whispered Hex', { tone: 'harmful' }, { hidden: true })).toMatchObject({ ok: true });
    const asked = await touch() as Answer & { spells: Array<{ id: string; name: string }> };
    expect(asked).toMatchObject({ ok: false, ask: 'spell', spells: [{ name: 'Test Boon' }, { name: 'Test Aid' }] });
    // "Use anyway" answers another question: it picks no spell.
    expect(await touch({ anyway: true })).toEqual(asked);
    const [hidden] = await rowsOn({ targetCharacterId: heroId, hidden: true });
    const gone = await touch({ spell: randomUUID() });
    expect(await touch({ spell: hidden.id })).toEqual(gone);
    expect([await names(), await used()]).toEqual([['Test Aid', 'Test Boon', 'Whispered Hex'], 0]);
    expect(await touch({ spell: asked.spells[1].id })).toMatchObject({ ok: true });
    expect([await names(), await used()]).toEqual([['Test Boon', 'Whispered Hex'], 1]);
    expect(seenByPlayer.join()).not.toMatch(/Whispered Hex/);
  });

  it('asks for a single helpful spell too: it never ends by itself', async () => {
    await put('Test Boon', { tone: 'beneficial' });
    expect(await touch()).toMatchObject({ ok: false, ask: 'spell', spells: [{ name: 'Test Boon' }] });
    expect(await used()).toBe(0);
  });

  it('is asked back where no spell is to be seen, the same for a hidden one, and is refused with no use left', async () => {
    const nothing = await touch();
    expect(nothing).toEqual({ ok: false, ask: 'cures', error: 'There is no spell to be seen on the target' });
    expect(await put('Whispered Hex', { tone: 'harmful' }, { hidden: true })).toMatchObject({ ok: true });
    expect(await put('Whispered Boon', { tone: 'beneficial' }, { hidden: true })).toMatchObject({ ok: true });
    expect(await names()).toEqual(['Whispered Boon', 'Whispered Hex']);
    expect(await touch()).toEqual(nothing);
    expect(await used()).toBe(0);
    // Gone on all the same: the harmful one ends, the helpful one never, and the answer says neither.
    expect(await touch({ anyway: true })).toEqual({ ok: true, total: 0, healed: expect.anything() });
    expect([await names(), await used()]).toEqual([['Whispered Boon'], 1]);
    expect(await touch({ anyway: true })).toEqual({ ok: true, total: 0, healed: expect.anything() });
    expect([await names(), await used()]).toEqual([['Whispered Boon'], 2]);
    await store(paladin(4));
    expect(await touch({ anyway: true })).toEqual({ ok: false, error: 'No uses of Cleansing Touch left' });
    expect(seenByPlayer.join()).not.toMatch(/Whispered/);
  });
});

it('Use Magic Device: a scroll of a spell on no list of the reader\'s is read, with the check its level asks', async () => {
  await prisma.spellTemplate.create({ data: { campaignId, name: `Test Flare ${runId}`, level: 3, castingTime: '1 action', classes: ['Wizard'] } as never });
  const inventory = [{ name: `Spell Scroll (Test Flare ${runId})`, quantity: 1, scroll: { spell: `Test Flare ${runId}`, level: 3 } }];
  const read = () => call(player, 'item.scroll.read', { characterId: heroId, itemIndex: 0 }) as Promise<Answer & { outcome?: string; check?: { dc: number } }>;
  await store(sheet('Rogue', 12, { inventory }));
  expect(await read()).toMatchObject({ ok: true, outcome: 'unintelligible' });
  await store(sheet('Rogue', 13, { inventory, featuresAndTraits: [{ name: 'Use Magic Device', description: '' }] }));
  const answer = await read();
  expect(['cast', 'failed']).toContain(answer.outcome);
  expect(answer.check).toMatchObject({ dc: 13 });
});
