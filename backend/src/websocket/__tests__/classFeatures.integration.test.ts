// Added for Mistwarden on 2026-12-25.
/**
 * SRD 5.1 class features that end or decide something on the server, over real sockets and routes:
 *
 * - Countercharm: its aura for the bard's side, over at the end of the bard's next turn, or as the bard is incapacitated or silenced.
 * - Sacred Weapon: over as the marked weapon is no longer carried in a sheet's save, not as it is only put away; as before without a mark.
 * - Empty Body: Invisible for as long as it lasts.
 * - Stillness of Mind (`feature.heal`): one charm or fright a use, and nothing told of what the monk cannot see.
 * - Stroke of Luck (`dice.roll` with the feature's `hit`): a miss becomes a hit with its damage, once, also one a Shield made.
 * - Divine Intervention (`feature.chance`): the roll, the use, the seven days after a success.
 * - Patient Defense: Dodge as the bonus action. Land's Stride: advantage on a save against a spell's plants alone.
 * - Circle Spells: the land picked writes its spells as the library has them.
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
import { switchableStates } from '../../utils/rules/effects/evaluate';
import type { CombatEvent } from '../../utils/rules/effects/combatEvent';
import { changeChoice } from '../../services/characterChoices';
import { onTurnChange } from '../../services/effectClock';
import { settleIncapacitated } from '../../services/bindingConditions';
import { clearState, getState, setState } from '../initiativeState';

jest.setTimeout(40000);

type Extra = Record<string, unknown>;
type Answer = { ok: boolean; error?: string; ask?: string; eventId?: string; id?: string; applied?: string[] };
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
const stored = async (id = heroId) => (await prisma.character.findUniqueOrThrow({ where: { id } })).data as unknown as { conditions: string[]; activeEffects: unknown[]; featuresAndTraits: Array<{ uses?: { used: number } }>; spellcasting?: { spells: Extra[] } };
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
const rowsOn = (characterId: string, where: Prisma.ActiveEffectWhereInput = {}) => prisma.activeEffect.findMany({ where: { campaignId, targetCharacterId: characterId, ...where } });
const auraOnFriend = () => rowsOn(friendId, { effect: { path: ['source', 'kind'], equals: 'area' } });
const stateRows = (key: string) => rowsOn(heroId, { effect: { path: ['inState', 'key'], equals: key } });
const tok = (id: string, x: number, extra: Extra = {}) => ({
  id, name: id, imageUrl: '', position: { x, y: 1 }, size: { width: 1, height: 1 }, layer: 'token', rotation: 0, conditions: [], metadata: {}, visible: true, controlledBy: null, characterId: null, type: 'npc', ...extra,
});

beforeAll(async () => {
  const [g, p] = [await createTestUser({ email: `classfeat-gm-${runId}@test.mistwarden.local` }), await createTestUser({ email: `classfeat-p-${runId}@test.mistwarden.local` })];
  [gmId, playerId] = [g.id, p.id];
  http = request.agent(app);
  expect((await http.post('/api/auth/login').send({ email: p.email, password: TEST_PASSWORD })).status).toBe(200);
  campaignId = (await prisma.campaign.create({ data: { name: `Features ${runId}`, ownerId: gmId, vibeSettings: {}, gameSystem: 'FIFTH_EDITION', status: 'ACTIVE' } })).id;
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

describe('Countercharm', () => {
  const bard = sheet('Bard', 6);
  beforeEach(async () => {
    setState(campaignId, { active: true, round: 1, currentTokenId: 'hero', turnId: 't1', combatants: ['hero', 'orc'].map((tokenId) => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: 'npc' as const, disposition: null, characterId: tokenId === 'hero' ? heroId : null })) } as never);
    await store(bard);
    await switchOn(bard, 'countercharm'); await eventually(auraOnFriend, (r) => r.length === 1);
  });

  it('lasts through the bard\'s next turn and ends with it, for everyone', async () => {
    const turn = async (prev: string, next: string, roundWrapped = false) => onTurnChange(server.io, campaignId, { prev, next, roundWrapped } as never);
    await turn('hero', 'orc');
    expect(await stateRows('countercharm')).toHaveLength(1);
    await turn('orc', 'hero', true);
    expect(await auraOnFriend()).toHaveLength(1);
    await turn('hero', 'orc');
    expect(await stateRows('countercharm')).toEqual([]);
    await eventually(auraOnFriend, (r) => r.length === 0);
  });

  it('ends as the bard is incapacitated, and does not come back', async () => {
    await store({ ...bard, conditions: ['Stunned'] });
    await settleIncapacitated(campaignId, { characterId: heroId });
    expect(await stateRows('countercharm')).toEqual([]);
    await eventually(auraOnFriend, (r) => r.length === 0);
  });

  it('ends as a Silence is put on the bard; another effect ends nothing', async () => {
    const put = (name: string) => call(gm, 'effect.apply', { targets: [{ characterId: heroId }], effect: { name, source: { kind: 'spell', name }, modifiers: [] } });
    expect(await put('Test Hush')).toMatchObject({ ok: true });
    expect(await stateRows('countercharm')).toHaveLength(1);
    expect(await put('Silence')).toMatchObject({ ok: true });
    expect(await stateRows('countercharm')).toEqual([]);
    await eventually(auraOnFriend, (r) => r.length === 0);
  });

  it('is over for its player without the reason where the Silence is hidden', async () => {
    const said: Array<[string, string]> = [];
    const on = ([['gm', gm], ['player', player]] as const).map(([who, socket]) => { const hear = (p: { text: string }) => { said.push([who, p.text]); }; socket.on('effect.hook', hear); return () => socket.off('effect.hook', hear); });
    expect(await call(gm, 'effect.apply', { targets: [{ characterId: heroId }], hidden: true, effect: { name: 'Silence', source: { kind: 'spell', name: 'Silence' }, modifiers: [] } })).toMatchObject({ ok: true });
    await eventually(async () => said, (r) => r.length >= 2);
    on.forEach((off) => off());
    expect(Object.fromEntries(said)).toEqual({ gm: 'Countercharm: is over: its holder is silenced', player: 'Countercharm: is over' });
  });
});

describe('Sacred Weapon', () => {
  const paladin = (marked: boolean, equipped = true, extra: Extra = {}) => sheet('Paladin', 5, {
    classes: [{ name: 'Paladin', level: 5, subclass: 'Oath of Devotion' }], inventory: [{ name: 'Mace', quantity: 1, equipped, ...(marked && { sacredWeapon: true }) }, { name: 'Longsword', quantity: 1, equipped: false }], ...extra,
  });
  const save = async (data: unknown) => expect((await http.put(`/api/characters/${heroId}`).send({ data })).status).toBe(200);
  const byName = { activeEffects: [{ id: 'sw', name: 'Sacred Weapon', until: 'manual' }, { id: 'x', name: 'Bless', until: 'manual' }] };

  it.each<[string, Extra]>([
    ['gone from the inventory', { ...paladin(true), inventory: [{ name: 'Longsword', quantity: 1, equipped: true }] }],
    ['given up for another', { ...paladin(true), inventory: [{ name: 'Mace', quantity: 1, equipped: true }, { name: 'Longsword', quantity: 1, equipped: true, sacredWeapon: true }] }],
  ])('ends as the marked weapon is %s, on the table and by name on the sheet', async (_name, after) => {
    await store(paladin(true));
    await switchOn(paladin(true), 'sacred-weapon');
    await store(paladin(true, true, byName));
    await save({ ...after, ...byName });
    expect(await stateRows('sacred-weapon')).toEqual([]);
    expect((await stored()).activeEffects).toEqual([expect.objectContaining({ name: 'Bless' })]);
  });

  it.each<[string, boolean, Extra]>([
    ['is put away', true, paladin(true, false)],
    ['was never in hand', false, paladin(true, false, { notes: 'x' })],
    ['is renamed', true, { ...paladin(true), inventory: [{ name: 'Dawn Mace', quantity: 1, equipped: true, sacredWeapon: true }, { name: 'Longsword', quantity: 1, equipped: false }] }],
  ])('goes on as the marked weapon %s: the paladin still carries it', async (_name, equipped, after) => {
    await store(paladin(true, equipped));
    await switchOn(paladin(true, equipped), 'sacred-weapon');
    await store(paladin(true, equipped, byName));
    await save({ ...after, ...byName });
    expect(await stateRows('sacred-weapon')).toHaveLength(1);
    expect((await stored()).activeEffects).toHaveLength(2);
  });

  it('goes on through a save that keeps the weapon, and without a mark whatever the save does', async () => {
    await store(paladin(true));
    await switchOn(paladin(true), 'sacred-weapon');
    await save(paladin(true, true, { notes: 'x' }));
    expect(await stateRows('sacred-weapon')).toHaveLength(1);
    await store(paladin(false));
    await save(paladin(false, false));
    expect(await stateRows('sacred-weapon')).toHaveLength(1);
  });
});

it('Empty Body makes its monk Invisible for as long as it lasts', async () => {
  const monk = sheet('Monk', 18);
  await store(monk);
  const id = await switchOn(monk, 'empty-body');
  expect((await stored()).conditions).toEqual(['invisible']);
  expect(await call(player, 'effect.end', { id })).toMatchObject({ ok: true });
  expect((await eventually(() => stored(), (d) => d.conditions.length === 0)).conditions).toEqual([]);
});

describe('Stillness of Mind', () => {
  const monk = (extra: Extra = {}) => sheet('Monk', 7, { featuresAndTraits: [{ name: 'Stillness of Mind', description: '' }], ...extra });
  const use = (extra: Extra = {}) => call(player, 'feature.heal', { requestId: randomUUID(), characterId: heroId, featureIndex: 0, featureName: 'Stillness of Mind', ...extra });
  const put = (name: string, condition: string, hidden = false) => call(gm, 'effect.apply', { targets: [{ characterId: heroId }], effect: { name, source: { kind: 'manual', name }, modifiers: [{ kind: 'condition', condition }] }, ...(hidden && { sourceTokenId: 'orc', hidden: true }) });

  it('ends one effect a use, and leaves another condition alone', async () => {
    await store(monk());
    for (const [name, condition] of [['Test Charm', 'charmed'], ['Test Dread', 'frightened'], ['Test Snare', 'restrained']]) expect(await put(name, condition)).toMatchObject({ ok: true });
    expect(await use()).toMatchObject({ ok: true });
    expect((await stored()).conditions.sort()).toEqual(['frightened', 'restrained']);
    expect(await use()).toMatchObject({ ok: true });
    expect((await stored()).conditions).toEqual(['restrained']);
    expect(await use()).toMatchObject({ ok: false, ask: 'cures' });
    // No healing was rolled for it.
    expect(await prisma.diceRoll.count({ where: { campaignId } })).toBe(0);
  });

  it('ends one ticked by hand', async () => {
    await store(monk({ conditions: ['Frightened', 'Prone'] }));
    expect(await use()).toMatchObject({ ok: true });
    expect((await stored()).conditions).toEqual(['prone']);
  });

  it('asks the same whether nothing or only something hidden charms the monk, and tells only the DM what ended', async () => {
    await store(monk());
    const nothing = await use();
    expect(await put('Whispering Idol', 'charmed', true)).toMatchObject({ ok: true });
    seenByPlayer.length = 0;
    expect(await use()).toEqual(nothing);
    expect(await use({ anyway: true })).toMatchObject({ ok: true });
    expect(await rowsOn(heroId)).toEqual([]);
    expect(seenByPlayer.join()).not.toMatch(/Whispering Idol/);
  });
});

describe('Divine Intervention', () => {
  const NAME = 'Divine Intervention';
  const cleric = (level: number, used = 0) => sheet('Cleric', level, { featuresAndTraits: [{ name: NAME, description: '', uses: { max: 1, used, recharge: 'long' } }] });
  const pray = (socket = player, extra: Extra = {}) => call(socket, 'feature.chance', { requestId: randomUUID(), characterId: heroId, featureIndex: 0, featureName: NAME, ...extra }) as Promise<Answer & { success?: boolean; rolled?: number; atMost?: number; warning?: string }>;
  const used = async () => (await stored()).featuresAndTraits[0].uses!.used;
  const rolls = () => prisma.diceRoll.findMany({ where: { campaignId } });
  /** The d100 shows this. */
  const shows = (face: number) => jest.spyOn(Math, 'random').mockReturnValue((face - 0.5) / 100);
  afterEach(() => { jest.restoreAllMocks(); });

  it('fails above the cleric level: used until the next long rest, and the log says so', async () => {
    await store(cleric(10));
    shows(11);
    const answer = await pray();
    jest.restoreAllMocks();
    expect(answer).toEqual({ ok: true, success: false, rolled: 11, atMost: 10 });
    expect([await used(), await rowsOn(heroId)]).toEqual([1, []]);
    expect(await rolls()).toMatchObject([{ result: 11, label: NAME, purpose: `${NAME}, 10 or lower: no success` }]);
    expect(await pray()).toEqual({ ok: false, error: `No uses of ${NAME} left` });
    expect(await rolls()).toHaveLength(1);
  });

  it('succeeds at the cleric level, and rests seven days that a long rest does not end', async () => {
    await store(cleric(10));
    shows(10);
    const id = randomUUID();
    const answer = await pray(player, { requestId: id });
    jest.restoreAllMocks();
    expect(answer).toEqual({ ok: true, success: true, rolled: 10, atMost: 10 });
    // The same request again: its first answer, no second roll.
    expect(await pray(player, { requestId: id })).toEqual({ ...answer, repeated: true });
    expect([await used(), (await rolls()).map((r) => r.purpose)]).toEqual([1, [`${NAME}, 10 or lower: success`]]);
    expect(await rowsOn(heroId)).toMatchObject([{ remainingRounds: 7 * 14400, effect: { name: `${NAME}: used` } }]);
    // A long rest gives the use back, the days go on.
    await store(cleric(10));
    expect(await call(gm, 'time.pass', { rest: 'long' })).toMatchObject({ ok: true });
    expect(await pray()).toEqual({ ok: false, error: `${NAME} helped already: 7 days until it can be used again` });
    expect(await pray(gm)).toMatchObject({ ok: true, warning: expect.stringContaining('7 days') });
    for (let day = 0; day < 7; day += 1) expect(await call(gm, 'time.pass', { minutes: 1440 })).toMatchObject({ ok: true });
    expect(await rowsOn(heroId)).toEqual([]);
    await store(cleric(10));
    expect(await pray()).toMatchObject({ ok: true });
  });

  it('takes the action in a fight, and spends one use however many ask at once', async () => {
    await store(cleric(10));
    setState(campaignId, { active: true, round: 1, currentTokenId: 'hero', combatants: [{ tokenId: 'hero', mapId, name: 'hero', imageUrl: '', initiative: 10, hp: null, type: 'player', disposition: null, characterId: heroId }] });
    // The first succeeds, which takes longer to write than the others' failure: whoever is refused gives back no action another took.
    shows(99).mockReturnValueOnce(0.005);
    const all = await Promise.all(Array.from({ length: 5 }, () => pray()));
    expect(all.filter((a) => a.ok)).toHaveLength(1);
    expect([await used(), (await rolls()).length, getState(campaignId).combatants[0].economy?.action]).toEqual([1, 1, true]);
  });

  it('is nobody\'s below 10th level, nor another player\'s to use, and an NPC sheet\'s roll is the DM\'s alone', async () => {
    await store(cleric(9));
    expect(await pray()).toEqual({ ok: false, error: `${NAME} is not used by a roll` });
    const npc = await prisma.character.create({ data: { userId: gmId, campaignId, name: 'Prior', npc: true, gameSystem: 'FIFTH_EDITION', data: toJson(cleric(10)) } });
    expect(await pray(player, { characterId: npc.id })).toEqual({ ok: false, error: 'You can use the features of your own character only' });
    seenByPlayer.length = 0;
    expect(await pray(gm, { characterId: npc.id })).toMatchObject({ ok: true });
    await new Promise((r) => setTimeout(r, 200));
    expect(await rolls()).toMatchObject([{ secret: true }]);
    expect(seenByPlayer.join()).not.toMatch(/Divine Intervention|Prior/);
  });
});

it('Patient Defense: Dodge takes the bonus action and leaves the action', async () => {
  await store(sheet('Monk', 5));
  setState(campaignId, { active: true, round: 1, currentTokenId: 'hero', combatants: [{ tokenId: 'hero', mapId, name: 'hero', imageUrl: '', initiative: 10, hp: null, type: 'player', disposition: null, characterId: heroId }] });
  expect(await call(player, 'economy.use', { tokenId: 'hero', action: 'dodge', slot: 'bonus', ki: true })).toMatchObject({ ok: true, economy: { action: false, bonus: true } });
  expect(await rowsOn(heroId)).toMatchObject([{ remainingRounds: 1, effect: { name: 'Dodging' } }]);
});

it("Land's Stride: advantage on the save against Entangle, not against another spell", async () => {
  await store(sheet('Ranger', 8));
  const against = async (name: string) => {
    await prisma.diceRoll.deleteMany({ where: { campaignId } });
    expect(await call(gm, 'combat.request', { kind: 'save', mapId, actorTokenId: 'orc', targetTokenIds: ['friend'], ability: 'str', dc: 12, spell: { name } })).toMatchObject({ ok: true });
    return (await eventually(() => prisma.diceRoll.findMany({ where: { campaignId, kind: 'save' } }), (r) => r.length > 0))[0].expression;
  };
  // Tam's sheet, on a token no player holds, so that the server rolls at once.
  await store(sheet('Ranger', 8), friendId);
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([tok('friend', 5, { characterId: friendId }), tok('orc', 2, { statBlock: { ac: 15 } })]) } });
  expect(await against('Entangle')).toMatch(/^2d20kh1/);
  expect(await against('Fireball')).toMatch(/^1d20/);
});

describe('Stroke of Luck', () => {
  const rogue = (used = 0) => sheet('Rogue', 20, { featuresAndTraits: [{ name: 'Stroke of Luck', description: '', uses: { max: 1, used, recharge: 'short' }, die: { do: 'set20', on: ['check'], whose: 'own' } }] });
  const attack = async (total: number, who = player, actorTokenId = 'hero') => {
    const asked = await call(who, 'combat.request', { kind: 'attack', mapId, actorTokenId, targetTokenId: actorTokenId === 'hero' ? 'orc' : 'hero', roll: { expression: `1d1+${total - 1}` }, damage: { expression: '1d1+6', parts: [{ expression: '1d1+6', type: 'piercing' }] }, weapon: { name: 'Rapier' } });
    expect(asked).toMatchObject({ ok: true });
    return eventually(() => last(asked.eventId!), (e) => e?.stage === 'resolved' || e?.stage === 'applied') as Promise<CombatEvent>;
  };
  const last = (id: string) => events.filter((e) => e.id === id).at(-1);
  const luck = (kind = 'attack', expression = '1d20+9') => call(player, 'dice.roll', { expression, kind, purpose: 'Rapier Attack', dieAction: { characterId: heroId, featureIndex: 0, featureName: 'Stroke of Luck' } });
  const used = async () => (await stored()).featuresAndTraits[0].uses!.used;

  it('turns the last miss into a hit with its damage, no critical hit, once', async () => {
    await store(rogue());
    const missed = await attack(5);
    expect(missed.targets[0]).toMatchObject({ outcome: 'miss' });
    expect(missed.damage).toBeUndefined();
    expect(await luck()).toMatchObject({ ok: true });
    const hit = (await eventually(() => last(missed.id), (e) => !!e?.damage))!;
    expect(hit.targets[0]).toMatchObject({ outcome: 'hit', damage: { amount: 7 } });
    expect(hit.targets[0].critical).toBeUndefined();
    expect(hit.missed).toBeUndefined();
    expect(await used()).toBe(1);
    const [row] = await prisma.diceRoll.findMany({ where: { campaignId, purpose: { contains: 'Stroke of Luck' } } });
    expect(row).toMatchObject({ expression: '5', result: 5, purpose: 'Rapier Attack (The missed attack hits: Stroke of Luck)' });

    await attack(5);
    expect(await luck()).toMatchObject({ ok: false });
    expect(await luck('check')).toMatchObject({ ok: false });
  });

  it('spends nothing on an attack that hit, and keeps its use for a check', async () => {
    await store(rogue());
    await attack(30);
    expect(await luck()).toMatchObject({ ok: false, error: 'That attack did not miss' });
    expect(await used()).toBe(0);
    expect(await luck('check')).toMatchObject({ ok: true });
    expect(await used()).toBe(1);
  });

  it('is for the rogue\'s own attack: not with none, nor with another character\'s', async () => {
    await store(rogue());
    expect(await luck()).toMatchObject({ ok: false, error: expect.stringMatching(/no attack of yours/) });
    const asked = await call(player, 'combat.request', { kind: 'attack', mapId, actorTokenId: 'friend', targetTokenId: 'orc', roll: { expression: '1d1+1' } });
    await eventually(() => last(asked.eventId!), (e) => e?.targets[0].outcome === 'miss');
    expect(await luck()).toMatchObject({ ok: false });
    expect(await used()).toBe(0);
  });

  describe('with a die rolled alone', () => {
    const inspired = { ...sheet('Rogue', 3), grantedDice: [{ die: 6, from: 'Lio', featureName: 'Bardic Inspiration', on: ['attack'] }] };
    const inspire = async (secret = false) => {
      jest.spyOn(Math, 'random').mockReturnValue(0.99);
      const answer = await call(player, 'dice.roll', { expression: '1d6', kind: 'attack', purpose: 'Rapier Attack', characterId: heroId, ...(secret && { secret: true }), grantedDie: { characterId: heroId, index: 0, die: 6, from: 'Lio', featureName: 'Bardic Inspiration', alone: true } });
      jest.restoreAllMocks();
      expect(answer).toMatchObject({ ok: true });
    };

    it("counts on the attack's card, and turns a miss it lifts to the Armor Class into a hit with its damage", async () => {
      await store(inspired);
      const missed = await attack(12);
      expect(missed.targets[0]).toMatchObject({ outcome: 'miss' });
      await inspire();
      const hit = (await eventually(() => last(missed.id), (e) => !!e?.damage))!;
      expect(hit.roll).toMatchObject({ total: 18, dice: [{ name: 'Bardic Inspiration', dice: '1d6', total: 6 }] });
      expect(hit.targets[0]).toMatchObject({ outcome: 'hit', damage: { amount: 7 } });
    });

    it('adds to the total of a miss it does not save, and leaves a public card alone where the die is secret', async () => {
      await store(inspired);
      const missed = await attack(5);
      await inspire();
      const added = await eventually(() => last(missed.id), (e) => e?.roll?.total === 11);
      expect(added!.targets[0].outcome).toBe('miss');

      await store(inspired);
      const next = await attack(12);
      await inspire(true);
      await new Promise((r) => setTimeout(r, 200));
      expect(last(next.id)).toMatchObject({ roll: { total: 12 }, targets: [{ outcome: 'miss' }] });
    });

    const turnOfFight = (turnId: string, currentTokenId: string) => setState(campaignId, { active: true, round: 1, currentTokenId, turnId, combatants: ['hero', 'orc'].map((tokenId) => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: 'npc' as const, disposition: null, characterId: tokenId === 'hero' ? heroId : null })) } as never);

    it('counts in a fight on an attack of the current turn only, a miss or a hit', async () => {
      for (const total of [12, 20]) {
        await store(inspired);
        turnOfFight('t1', 'hero');
        const earlier = await attack(total);
        turnOfFight('t2', 'orc');
        await inspire();
        await new Promise((r) => setTimeout(r, 200));
        expect(last(earlier.id)!.roll).toMatchObject({ total });
      }
      await store(inspired);
      turnOfFight('t3', 'hero');
      const now = await attack(12);
      await inspire();
      const hit = await eventually(() => last(now.id), (e) => e?.targets[0].outcome === 'hit');
      expect(hit!.roll!.total).toBe(18);
    });

    it('keeps a card within its twenty dice, the total still counted', async () => {
      await store(inspired);
      const missed = await attack(12);
      const row = await prisma.combatEvent.findUniqueOrThrow({ where: { id: missed.id } });
      const data = row.data as unknown as CombatEvent;
      await prisma.combatEvent.update({ where: { id: missed.id }, data: { data: toJson({ ...data, roll: { ...data.roll!, dice: Array.from({ length: 20 }, () => ({ dice: '1d4', total: 1 })) } }) } });
      await inspire();
      const hit = await eventually(() => last(missed.id), (e) => e?.targets[0].outcome === 'hit');
      expect([hit!.roll!.total, hit!.roll!.dice!.length]).toEqual([18, 20]);
    });
  });

  describe('after a Shield', () => {
    const mage = sheet('Wizard', 5, { acMode: 'manual', armorClass: 12, spellcasting: { slots: { 1: { total: 2, expended: 0 } }, spells: [{ name: 'Shield', level: 1, prepared: true, ritual: false, concentration: false }] } });
    /** The rogue hits AC 12 with a 14 for 7, and the DM takes the friend's Shield. */
    const shielded = async (extra: Extra = {}, reaction = 'Shield') => {
      await store(rogue());
      await store(mage, friendId);
      setState(campaignId, { active: true, round: 1, currentTokenId: 'hero', turnId: 't1', combatants: ['hero', 'friend', 'orc'].map((tokenId) => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: tokenId === 'orc' ? 'npc' as const : 'player' as const, disposition: null, characterId: { hero: heroId, friend: friendId }[tokenId] ?? null })) } as never);
      const offers: Array<{ id: string }> = [];
      const heard = (o: { id: string }) => { offers.push(o); };
      gm.on('reaction.offer', heard);
      const asked = await call(player, 'combat.request', { kind: 'attack', mapId, actorTokenId: 'hero', targetTokenId: 'friend', roll: { expression: '1d1+13' }, damage: { expression: '1d1+6', parts: [{ expression: '1d1+6', type: 'piercing' }] }, weapon: { name: 'Rapier' }, ...extra });
      expect(asked).toMatchObject({ ok: true });
      await eventually(() => offers.length, (n) => n === 1);
      gm.off('reaction.offer', heard);
      expect(await call(gm, 'reaction.resolve', { id: offers[0].id, choice: 'use' })).toMatchObject({ ok: true });
      const miss = (await eventually(() => last(asked.eventId!), (e) => e?.stage === 'resolved' || e?.stage === 'applied'))!;
      expect(miss.targets[0]).toMatchObject({ outcome: 'miss', reactions: [{ name: reaction }] });
      expect(miss.targets[0].damage).toBeUndefined();
      return miss.id;
    };
    const damageRolls = () => prisma.diceRoll.count({ where: { campaignId, kind: 'damage' } });

    it('deals the damage rolled before it, not rolled again', async () => {
      const id = await shielded();
      expect(await luck()).toMatchObject({ ok: true });
      const hit = (await eventually(() => last(id), (e) => e?.targets[0].outcome === 'hit'))!;
      expect(hit.targets[0]).toMatchObject({ damage: { amount: 7, applied: false } });
      expect([await damageRolls(), await used()]).toEqual([1, 1]);
      expect(await call(gm, 'combat.apply', { eventId: id })).toMatchObject({ ok: true });
      expect((await stored(friendId) as unknown as { hp: { current: number } }).hp.current).toBe(33);
    });

    it('knocks a creature out rather than killing it where the attack said so, after its Parry', async () => {
      const tokens = (await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens as unknown as Extra[];
      const statBlock = { ac: 13, actions: [{ name: 'Greatsword', description: 'Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 10 (2d6 + 3) slashing damage.' }], reactions: [{ name: 'Parry', description: 'The knight adds 2 to its AC against one melee attack that would hit it. To do so, the knight must see the attacker and be wielding a melee weapon.' }] };
      await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens.map((t) => (t.id === 'orc' ? { ...t, statBlock } : t))) } });
      const id = await shielded({ targetTokenId: 'orc', knockOut: true, weaponAttack: { range: 5, ability: 'dex' }, damage: { expression: '1d1+99', parts: [{ expression: '1d1+99', type: 'piercing' }] } }, 'Parry');
      expect(await luck()).toMatchObject({ ok: true });
      const hit = (await eventually(() => last(id), (e) => e?.targets[0].outcome === 'hit'))!;
      expect(hit.targets[0].consequences).toEqual([expect.objectContaining({ kind: 'down' })]);
    });

    it('rolls the damage that still waited (stopAfterHit), and tells no player of it before', async () => {
      const id = await shielded({ stopAfterHit: true });
      expect(await damageRolls()).toBe(0);
      expect(seenByPlayer.filter((e) => e.startsWith('["combat.event"')).join()).not.toMatch(/"missed|1d1\+6/);
      expect(await luck()).toMatchObject({ ok: true });
      const hit = (await eventually(() => last(id), (e) => !!e?.damage))!;
      expect(hit.targets[0]).toMatchObject({ outcome: 'hit', damage: { amount: 7 } });
      expect([await damageRolls(), await used()]).toEqual([1, 1]);
    });
  });

  it('the kept damage of a miss is sent to nobody but the DM', async () => {
    await store(rogue());
    const { id } = await attack(5);
    expect(last(id)!.missed).toBeDefined();
    await eventually(() => seenByPlayer.some((e) => e.includes(id)), Boolean);
    expect(seenByPlayer.filter((e) => e.startsWith('["combat.event"')).join()).not.toMatch(/"missed"|1d1\+6/);
  });
});

it('a land\'s Circle Spells come as the library has them, and leave with the land', async () => {
  await prisma.spellTemplate.create({ data: { campaignId, name: 'Barkskin', level: 2, school: 'Transmutation', concentration: true, classes: ['Druid'], description: '', source: 'custom' } as never });
  await store(sheet('Druid', 3, { classes: [{ name: 'Druid', level: 3, subclass: 'Circle of the Land' }], featuresAndTraits: [{ name: 'Circle Spells', description: '' }], spellcasting: { ability: 'Wisdom', cantrips: [], spells: [] } }));
  const feature = 'subclass:circle of the land:circle spells';
  expect(await changeChoice(heroId, { userId: '', isGm: false }, [{ action: 'pick', feature, option: 'Forest' }] as never)).toMatchObject({ ok: true });
  const { spells } = (await stored()).spellcasting!;
  expect(spells.map((s) => s.name)).toEqual(['Barkskin', 'Spider Climb']);
  expect(spells[0]).toMatchObject({ concentration: true, alwaysPrepared: true, librarySpellId: expect.any(String) });
  expect(await changeChoice(heroId, { userId: '', isGm: false }, [{ action: 'unpick', feature, option: 'Forest' }] as never)).toMatchObject({ ok: true });
  expect((await stored()).spellcasting!.spells).toEqual([]);
});

it('Circle Spells of a druid and wizard: whose an unnamed row is, the library\'s class lists say, so no spell stands twice for the druid', async () => {
  await prisma.spellTemplate.create({ data: { campaignId, name: 'Spider Climb', level: 2, school: 'Transmutation', concentration: true, classes: ['Wizard'], description: '', source: 'custom' } as never });
  const row = (name: string) => ({ name, level: 2, prepared: true, ritual: false, concentration: true });
  await store(sheet('Wizard', 6, {
    classes: [{ name: 'Wizard', level: 3 }, { name: 'Druid', level: 3, subclass: 'Circle of the Land' }], featuresAndTraits: [{ name: 'Circle Spells', description: '' }],
    spellcasting: { class: 'Wizard', ability: 'Intelligence', cantrips: [], spells: [row('Barkskin'), row('Spider Climb')] },
  }));
  expect(await changeChoice(heroId, { userId: '', isGm: false }, [{ action: 'pick', feature: 'subclass:circle of the land:circle spells', option: 'Forest' }] as never)).toMatchObject({ ok: true });
  const { spells } = (await stored()).spellcasting!;
  expect(spells.map((s) => [s.name, s.class, s.alwaysPrepared])).toEqual([['Barkskin', undefined, true], ['Spider Climb', undefined, undefined], ['Spider Climb', 'Druid', true]]);
});
