// Added for Mistwarden on 2026-12-25.
/**
 * Building blocks for features and items of a table's own books, end to end over real sockets: what a weapon does to its
 * holder on a natural 1 (services/hitFollowUps.ts onNaturalOne), and a feature that works once on a creature until it rests
 * (services/oncePerTarget.ts), and a companion whose
 * numbers grow with its owner (services/companions.ts), and options put into items (services/characterChoices.ts imbue). Every feature and item is invented.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */
import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { TEST_PASSWORD, createTestUser } from '../../__tests__/helpers/db';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { readTokens, toJson } from '../../utils/prisma-json';
import { identifyItem, makeUnidentified } from '../../services/itemSecrets';
import { grownToken } from '../../services/companions';
import { grownStatBlock } from '../../utils/companionGrowth';
import { clearEventPrompts } from '../../services/eventPrompts';
import { clearState } from '../initiativeState';
import { changeCharacterHitPoints } from '../handlers/characters';
import { emitCharacterUpdated, getSocketInstance } from '../utils';
import type { Effect, Trigger } from '../../utils/rules/effects/model';

jest.setTimeout(60000);

const runId = randomUUID().slice(0, 8);
type Who = 'gm' | 'alice' | 'bob';
const WHO: Who[] = ['gm', 'alice', 'bob'];
let server: WsTestServer;
let campaignId: string, mapId: string, heroId: string;
const ids = {} as Record<Who, string>;
const sockets = {} as Record<Who, ClientSocket>;
let gmAgent: ReturnType<typeof request.agent>;
const app = createTestApp();
const heard: Record<Who, Array<[string, unknown]>> = { gm: [], alice: [], bob: [] };

const base = { imageUrl: '', size: { width: 1, height: 1 }, rotation: 0, metadata: {}, visible: true, layer: 'token', conditions: [] as string[], showHpBar: false, type: 'npc', disposition: 'hostile', controlledBy: null as string | null };
const hero = (more: object = {}) => ({
  characterName: 'Hero', classes: [{ name: 'Cleric', level: 5 }], level: 5, race: 'Human', proficiencyBonus: 3, acMode: 'manual', armorClass: 10,
  stats: Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((k) => [k, { score: 10, modifier: 0 }])),
  hp: { maximum: 60, current: 60, temporary: 0 }, deathSaves: { successes: 0, failures: 0 }, conditions: [], ...more,
});
const sheet = (more: object = {}) => prisma.character.update({ where: { id: heroId }, data: { data: toJson(hero(more)) } });
const heroNow = async () => (await prisma.character.findUniqueOrThrow({ where: { id: heroId } })).data as { hp: { current: number }; conditions: string[] };
const automation = (rules: object) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto', attackDamage: 'suggest', reactions: 'manual', ...rules } } });

type Answer = { ok: boolean; error?: string; eventId?: string };
const ask = async (event: string, payload: unknown, who: Who = 'gm'): Promise<Answer> => {
  const answer = await sockets[who].timeout(10000).emitWithAck(event, payload) as Answer;
  if (!answer.error?.startsWith('Too many')) return answer;
  await new Promise((r) => setTimeout(r, 1000));
  return ask(event, payload, who);
};
const quiet = () => new Promise((r) => setTimeout(r, 300));
const hooks = (who: Who) => heard[who].flatMap(([e, p]) => (e === 'effect.hook' ? [(p as { text: string }).text] : []));

beforeAll(async () => {
  for (const who of WHO) ids[who] = (await createTestUser({ email: `blocks-${who}-${runId}@test.mistwarden.local`, displayName: `Blocks ${who}` })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Blocks ${runId}`, ownerId: ids.gm, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
  heroId = (await prisma.character.create({ data: { userId: ids.alice, campaignId, name: 'Hero', gameSystem: 'FIFTH_EDITION', data: toJson(hero()) } })).id;
  await prisma.campaignMembership.createMany({ data: [
    { userId: ids.gm, campaignId, role: 'GM', characterIds: [] }, { userId: ids.alice, campaignId, role: 'PLAYER', characterIds: [heroId] }, { userId: ids.bob, campaignId, role: 'PLAYER', characterIds: [] },
  ] });
  mapId = (await prisma.map.create({ data: { campaignId, name: 'Hall', imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none', width: 10, height: 10, gridSize: 50, annotations: [], fogEnabled: false, tokens: toJson([
    { ...base, id: 'guard', name: 'Guard', position: { x: 2, y: 1 }, hp: { current: 40, max: 40, temp: 0 }, statBlock: { ac: 10, creatureType: 'Medium humanoid (any race)' } },
    { ...base, id: 'hero', name: 'Hero', position: { x: 2, y: 2 }, type: 'player', disposition: 'friendly', characterId: heroId, controlledBy: ids.alice, hp: null },
  ]) } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gmAgent = request.agent(app);
  await gmAgent.post('/api/auth/login').send({ email: `blocks-gm-${runId}@test.mistwarden.local`, password: TEST_PASSWORD }).expect(200);
  for (const who of WHO) {
    sockets[who] = await server.connectAndAuth(await server.loginAs(ids[who]), campaignId);
    sockets[who].onAny((event: string, payload: unknown) => { heard[who].push([event, payload]); });
  }
});

afterAll(async () => {
  for (const who of WHO) sockets[who]?.disconnect();
  await server?.close();
  clearState(campaignId);
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: Object.values(ids) } } });
});

beforeEach(async () => {
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await sheet();
  await automation({});
  for (const who of WHO) heard[who] = [];
});

describe('a weapon with a drawback on a natural 1', () => {
  const blade = (trigger: Partial<Trigger>, name = 'Cinder Blade') => ({
    name, quantity: 1, equippable: true, equipped: true, kind: 'weapon', subtype: 'Martial Melee Weapons', damage: '1d8 slashing', properties: ['Versatile (1d10)'],
    effects: [{ name, source: { kind: 'item', name }, modifiers: [], trigger: { on: 'natural1', action: { damage: { count: 1, sides: 4 }, type: 'fire' }, ...trigger } }] as unknown as Effect[],
  });
  /** An attack whose every die shows its lowest face, or its highest. */
  const swing = async (weapon: string, lowest = true, over: object = {}) => {
    const dice = jest.spyOn(Math, 'random').mockReturnValue(lowest ? 0 : 0.999);
    try {
      const answer = await ask('combat.request', {
        kind: 'attack', mapId, actorTokenId: 'hero', targetTokenId: 'guard', roll: { expression: '1d20+5', settled: true }, weapon: { name: weapon },
        damage: { expression: '1d8', parts: [{ expression: '1d8', type: 'slashing' }] }, ...over,
      });
      expect(answer).toMatchObject({ ok: true });
      await quiet();
    } finally {
      dice.mockRestore();
    }
  };

  it('burns its holder, and says so to the DM and the holder\'s player alone', async () => {
    await sheet({ inventory: [blade({})] });
    await swing('Cinder Blade');
    expect((await heroNow()).hp.current).toBe(59);
    expect(hooks('alice')).toEqual(['Cinder Blade: Natural 1: 1d4 fire damage (1 fire)']);
    expect(hooks('gm')).toEqual(hooks('alice'));
    expect(hooks('bob')).toEqual([]);
  });

  it('does nothing on another face, with another weapon, or while it is not in hand', async () => {
    await sheet({ inventory: [blade({}), blade({}, 'Quiet Blade')] });
    await swing('Cinder Blade', false);
    await sheet({ inventory: [blade({})] });
    await swing('Club');
    await sheet({ inventory: [{ ...blade({}), equipped: false }] });
    await swing('Cinder Blade');
    expect((await heroNow()).hp.current).toBe(60);
    expect(hooks('gm')).toEqual([]);
  });

  it('puts its effect on the holder', async () => {
    await sheet({ inventory: [blade({ action: { modifiers: [{ kind: 'condition', condition: 'blinded' }] }, duration: { rounds: 1 } })] });
    await swing('Cinder Blade');
    expect(await prisma.activeEffect.findMany({ where: { campaignId } })).toMatchObject([{ targetCharacterId: heroId, remainingRounds: 1 }]);
    expect((await heroNow()).conditions.map((c) => c.toLowerCase())).toContain('blinded');
  });

  it('is said to be applied by hand unless effects are automatic', async () => {
    await sheet({ inventory: [blade({})] });
    await automation({ effects: 'manual' });
    await swing('Cinder Blade');
    await automation({ effects: 'suggest' });
    await swing('Cinder Blade');
    expect((await heroNow()).hp.current).toBe(60);
    expect(hooks('alice')).toEqual(['Cinder Blade: Natural 1: 1d4 fire damage (apply it by hand)', 'Cinder Blade: Natural 1: 1d4 fire damage (1 fire) (apply it by hand)']);
  });

  it('says a line that is only text', async () => {
    await sheet({ inventory: [blade({ action: { prompt: 'The blade goes dark until dawn' } })] });
    await swing('Cinder Blade');
    expect(hooks('alice')).toEqual(['Cinder Blade: Natural 1: The blade goes dark until dawn']);
  });

  it('leaves a push, and a choice between several things, to the table: nothing moves and nothing goes on', async () => {
    await sheet({ inventory: [blade({ action: { push: 10 } }), blade({ option: 'Blind', action: { modifiers: [{ kind: 'condition', condition: 'blinded' }] } } as Partial<Trigger>), blade({ option: 'Burn' } as Partial<Trigger>)] });
    await swing('Cinder Blade');
    const now = await heroNow();
    expect([now.hp.current, now.conditions, await prisma.activeEffect.count({ where: { campaignId } })]).toEqual([60, [], 0]);
    expect(readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === 'hero')!.position).toEqual({ x: 2, y: 2 });
    expect(hooks('alice')).toEqual([
      expect.stringMatching(/push.*\(apply it by hand\)$/), expect.stringMatching(/one of several, Blind.*\(apply it by hand\)$/), expect.stringMatching(/one of several, Burn.*\(apply it by hand\)$/),
    ]);
  });

  it('of a secret attack is the DM\'s to know, and changes no sheet', async () => {
    await sheet({ inventory: [blade({})] });
    await swing('Cinder Blade', true, { secret: true });
    expect((await heroNow()).hp.current).toBe(60);
    expect([hooks('gm'), hooks('alice'), hooks('bob')]).toEqual([['Cinder Blade: Natural 1: 1d4 fire damage (apply it by hand)'], [], []]);
  });

  it('says hit points it would give, for the table to apply', async () => {
    await sheet({ inventory: [blade({ action: { heal: 5 } })] });
    await swing('Cinder Blade');
    expect(hooks('alice')).toEqual(['Cinder Blade: Natural 1: the attacker regains 5 hit points (apply it by hand)']);
  });

  it('skips a stored trigger that does not read, and keeps the one that does', async () => {
    const odd = (action: unknown) => ({ ...blade({}), effects: [{ ...blade({}).effects[0], trigger: { on: 'natural1', action } }] });
    await sheet({ inventory: [odd(undefined), odd({ damage: 'much' }), odd({ modifiers: 7 }), blade({})] });
    await swing('Cinder Blade');
    expect((await heroNow()).hp.current).toBe(59);
    expect(hooks('alice')).toHaveLength(1);
  });
});

describe('a feature that works once on a creature until it finishes a long rest', () => {
  const feature = (name: string, modifier: object, uses = 5) => ({
    name, description: '', uses: { max: uses, used: 0, recharge: 'long' },
    effects: [{ name, source: { kind: 'feature', name }, modifiers: [modifier] }], blocksMode: { effects: 'manual' },
  });
  const BALM = feature('Lantern Balm', { kind: 'heal', amount: 3, to: 'one', feet: 30, action: 'action', oncePerTarget: 'long' });
  const STARE = feature('Lantern Stare', { kind: 'saveAttack', area: { shape: 'one', feet: 60 }, ability: 'wis', dc: 30, condition: { gives: 'frightened', rounds: 1 }, action: 'action', oncePerTarget: 'long' });
  const heal = (tokenId: string, who: Who = 'alice') => ask('feature.heal', { requestId: randomUUID(), characterId: heroId, featureIndex: 0, featureName: 'Lantern Balm', targets: [{ tokenId }] }, who) as Promise<Answer & { warning?: string }>;
  const stare = (tokenId: string, who: Who = 'alice') => ask('combat.request', { kind: 'save', mapId, actorTokenId: 'hero', targetTokenIds: [tokenId], feature: { index: 0, name: 'Lantern Stare' }, requestId: randomUUID() }, who) as Promise<Answer & { warning?: string }>;
  const used = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: heroId } })).data as { featuresAndTraits: Array<{ uses: { used: number } }> }).featuresAndTraits[0].uses.used;
  const marks = async () => (await prisma.activeEffect.findMany({ where: { campaignId } })).filter((r) => (r.effect as unknown as Effect).source.id?.startsWith('once:'));
  const rest = (kind: 'short' | 'long') => ask('time.pass', { rest: kind });

  it('heals it once, refuses the second and takes no use for it, and works on another creature', async () => {
    await sheet({ featuresAndTraits: [BALM] });
    expect(await heal('guard')).toMatchObject({ ok: true });
    expect(await heal('guard')).toEqual({ ok: false, error: 'Lantern Balm works once on a creature until it finishes a long rest' });
    expect(await used()).toBe(1);
    expect(await heal('hero')).toMatchObject({ ok: true });
    expect(await used()).toBe(2);
  });

  it('works again after a long rest, not after a short one', async () => {
    await sheet({ featuresAndTraits: [BALM] });
    await heal('guard');
    await rest('short');
    expect((await heal('guard')).ok).toBe(false);
    await rest('long');
    expect(await heal('guard')).toMatchObject({ ok: true });
  });

  it('leaves a mark only the DM is sent, and tells the DM instead of refusing', async () => {
    await sheet({ featuresAndTraits: [BALM] });
    await heal('guard');
    await quiet();
    expect(await marks()).toMatchObject([{ targetTokenId: 'guard', sourceCharacterId: heroId, hidden: true }]);
    const names = (who: Who) => JSON.stringify(heard[who].filter(([e]) => e === 'effects.state')).includes('Lantern Balm used');
    expect(WHO.map(names)).toEqual([true, false, false]);
    expect(await heal('guard', 'gm')).toMatchObject({ ok: true, warning: 'Lantern Balm works once on a creature until it finishes a long rest' });
  });

  it('asks a creature for a save once, whether it made it or not, also when asked twice at once', async () => {
    await sheet({ featuresAndTraits: [STARE] });
    const both = await Promise.all([stare('guard'), stare('guard')]);
    expect(both.map((a) => a.ok).sort()).toEqual([false, true]);
    expect(await used()).toBe(1);
    expect(await stare('guard')).toMatchObject({ ok: false, error: expect.stringContaining('works once on a creature') });
    await rest('long');
    expect(await stare('guard')).toMatchObject({ ok: true });
  });

  it('does not tell a player that two tokens are one creature: it works, and the DM is told', async () => {
    await sheet({ featuresAndTraits: [BALM] });
    const other = (await prisma.character.create({ data: { userId: ids.bob, campaignId, name: 'Two Faces', gameSystem: 'FIFTH_EDITION', data: toJson(hero()) } })).id;
    const { tokens } = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
    const twin = (id: string, x: number) => ({ ...base, id, name: id, position: { x, y: 3 }, characterId: other, hp: null, nameHidden: true });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([...(tokens as object[]), twin('beggar', 2), twin('noble', 3)]) } });
    try {
      expect(await heal('beggar')).toMatchObject({ ok: true });
      heard.alice = [];
      const second = await heal('noble');
      await quiet();
      expect([second.ok, second.warning]).toEqual([true, undefined]);
      expect(hooks('gm').some((t) => t.includes('named another way'))).toBe(true);
      expect(hooks('alice').some((t) => t.includes('named another way'))).toBe(false);
      expect((await heal('noble')).ok).toBe(false);
    } finally {
      await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens) } });
      await prisma.character.delete({ where: { id: other } });
    }
  });
});

describe('a feature that works once, on a party member named by sheet and by token', () => {
  const BALM = { name: 'Lantern Balm', description: '', uses: { max: 9, used: 0, recharge: 'long' }, effects: [{ name: 'Lantern Balm', source: { kind: 'feature', name: 'Lantern Balm' }, modifiers: [{ kind: 'heal', amount: 3, to: 'one', feet: 300, action: 'action', oncePerTarget: 'long' }] }], blocksMode: { effects: 'manual' } };
  let friend: string;
  let before: unknown;
  const heal = (target: object) => ask('feature.heal', { requestId: randomUUID(), characterId: heroId, featureIndex: 0, featureName: 'Lantern Balm', targets: [target], anyway: true }, 'alice') as Promise<Answer & { warning?: string }>;
  const place = (nameHidden: boolean) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([...(before as object[]), { ...base, id: 'cloaked', name: 'Cloaked', position: { x: 3, y: 3 }, characterId: friend, controlledBy: ids.bob, hp: null, nameHidden }]) } });

  beforeAll(async () => {
    before = (await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens;
    friend = (await prisma.character.create({ data: { userId: ids.bob, campaignId, name: 'Brannoc', gameSystem: 'FIFTH_EDITION', data: toJson(hero()) } })).id;
  });
  beforeEach(async () => { await sheet({ featuresAndTraits: [BALM] }); });
  afterAll(async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(before) } });
    await prisma.character.delete({ where: { id: friend } });
  });

  it.each([['the sheet, then the token', true], ['the token, then the sheet', false]])('does not tell whose a token with a hidden name is: %s', async (_order, sheetFirst) => {
    await place(true);
    const [first, second] = sheetFirst ? [{ characterId: friend }, { tokenId: 'cloaked' }] : [{ tokenId: 'cloaked' }, { characterId: friend }];
    expect(await heal(first)).toMatchObject({ ok: true });
    heard.alice = [];
    const again = await heal(second);
    await quiet();
    expect([again.ok, again.warning]).toEqual([true, undefined]);
    expect(hooks('alice').join()).not.toContain('named another way');
    expect(hooks('gm').join()).toContain('named another way');
  });

  it.each([true, false])('refuses the second where the token names its sheet to her (sheet first: %s)', async (sheetFirst) => {
    await place(false);
    const [first, second] = sheetFirst ? [{ characterId: friend }, { tokenId: 'cloaked' }] : [{ tokenId: 'cloaked' }, { characterId: friend }];
    expect(await heal(first)).toMatchObject({ ok: true });
    expect(await heal(second)).toMatchObject({ ok: false, error: expect.stringContaining('works once on a creature') });
  });
});

describe('a companion whose numbers grow with its owner', () => {
  const MOTH = {
    ac: 11, hpMax: 10, speed: '30 ft.', abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    growth: { ac: { sum: [11, { proficiency: true }] }, hpMax: { sum: [5, { totalLevel: true, times: 5 }] }, attack: { proficiency: true } },
    actions: [{ name: 'Bite', description: 'Melee Weapon Attack: +2 to hit, reach 5 ft., one target. Hit: 4 (1d8) piercing damage.' }],
  };
  const add = async (over: object = {}) => {
    const res = await gmAgent.post(`/api/campaigns/${campaignId}/maps/${mapId}/tokens`)
      .send({ name: 'Lamp Moth', imageUrl: '', position: { x: 5, y: 5 }, size: { width: 1, height: 1 }, type: 'npc', hp: { current: 10, max: 10, temp: 0 }, statBlock: MOTH, controlledBy: ids.alice, ...over });
    expect([res.status, res.body.message]).toEqual([201, 'Token added successfully']);
    return (res.body as { token: { id: string } }).token.id;
  };
  const read = async (id: string) => {
    const token = readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === id)!;
    const block = token.statBlock as typeof MOTH;
    return { ac: block.ac, hp: [token.hp!.current, token.hp!.max], hit: /\S+ to hit/.exec(block.actions[0].description)![0] };
  };
  const levelled = async (level: number, proficiencyBonus: number) => {
    const character = await sheet({ level, proficiencyBonus, classes: [{ name: 'Cleric', level }] });
    await emitCharacterUpdated(campaignId, character, { characterId: heroId, tokensChanged: false });
  };
  const eventually = async (id: string, want: object) => {
    for (let i = 0; i < 60 && JSON.stringify(await read(id)) !== JSON.stringify(want); i++) await new Promise((r) => setTimeout(r, 50));
    expect(await read(id)).toEqual(want);
  };
  let before: unknown;
  beforeAll(async () => { before = (await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens; });
  afterEach(async () => { await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(before) } }); });

  it('is placed with its owner\'s numbers and follows a level gained, its wounds kept', async () => {
    const id = await add({ hp: { current: 7, max: 10, temp: 0 } });
    expect(await read(id)).toEqual({ ac: 14, hp: [27, 30], hit: '+3 to hit' });
    await levelled(9, 4);
    await eventually(id, { ac: 15, hp: [47, 50], hit: '+4 to hit' });
  });

  it('keeps its numbers where nobody owns it, and takes them as it is given an owner', async () => {
    const id = await add({ controlledBy: null });
    expect(await read(id)).toEqual({ ac: 11, hp: [10, 10], hit: '+2 to hit' });
    const res = await gmAgent.put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/${id}`).send({ controlledBy: ids.alice });
    expect(res.status).toBe(200);
    expect(await read(id)).toEqual({ ac: 14, hp: [30, 30], hit: '+3 to hit' });
  });

  it('grows with the character it names, whoever controls it', async () => {
    const id = await add({ controlledBy: ids.bob, statBlock: { ...MOTH, growth: { ...MOTH.growth, owner: heroId } } });
    expect((await read(id)).ac).toBe(14);
    // One that names nobody here follows the player who controls it.
    const left = await add({ statBlock: { ...MOTH, growth: { ...MOTH.growth, owner: randomUUID() } } });
    expect((await read(left)).ac).toBe(14);
    const lost = await add({ controlledBy: ids.bob, statBlock: { ...MOTH, growth: { ...MOTH.growth, owner: randomUUID() } } });
    expect((await read(lost)).ac).toBe(11);
  });

  it('is saved as printed while the GM types, its hit points left alone, and grows from there', async () => {
    const growth = { ac: { add: { proficiency: true } }, hpMax: { atLeast: { totalLevel: true, times: 6 } }, attack: { add: { proficiency: true } } };
    const id = await add({ statBlock: { ...MOTH, growth } });
    expect(await read(id)).toEqual({ ac: 14, hp: [30, 30], hit: '+5 to hit' });
    const save = async (description: string) => {
      const res = await gmAgent.put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/${id}`).send({ statBlock: { ...MOTH, growth, actions: [{ name: 'Bite', description }] } });
      expect(res.status).toBe(200);
    };
    const { description } = MOTH.actions[0];
    await gmAgent.put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/${id}`).send({ hp: { current: 12, max: 40, temp: 0 } });
    await save(description.replace('to hit', 'to hi'));
    await save(description);
    expect(await read(id)).toEqual({ ac: 14, hp: [12, 40], hit: '+5 to hit' });
    await levelled(9, 4);
    await eventually(id, { ac: 15, hp: [26, 54], hit: '+6 to hit' });
  });

  it('never has fewer hit points at most than the DM set by hand', async () => {
    const id = await add();
    await gmAgent.put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/${id}`).send({ hp: { current: 80, max: 80, temp: 0 } });
    await levelled(9, 4);
    await eventually(id, { ac: 15, hp: [80, 80], hit: '+4 to hit' });
  });

  it('that is hidden grows without a word to the players', async () => {
    const id = await add({ visible: false, controlledBy: null, statBlock: { ...MOTH, growth: { ...MOTH.growth, owner: heroId } } });
    await quiet();
    for (const who of WHO) heard[who] = [];
    await levelled(9, 4);
    await eventually(id, { ac: 15, hp: [50, 50], hit: '+4 to hit' });
    await quiet();
    const maps = (who: Who) => heard[who].filter(([e]) => e === 'map.changed').length;
    expect([maps('gm'), maps('alice'), maps('bob')]).toEqual([1, 0, 0]);
  });
});

describe('creatures a feature of their summoner changes', () => {
  const WARDEN = `Lantern Warden ${runId}`;
  const buff = (over: object = {}) => ({ name: WARDEN, effects: [{ name: WARDEN, source: { kind: 'feature', name: WARDEN }, modifiers: [{ kind: 'summonBuff', hp: { totalLevel: true }, hpPerHitDie: 1, toHit: 1, magical: true, saves: 2, tempHp: 4, ...over }] }] });
  const HOUND = {
    ac: 11, hpMax: 10, hitDice: '3d6', speed: '30 ft.', abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    actions: [{ name: 'Bite', description: 'Melee Weapon Attack: +2 to hit, reach 5 ft., one target. Hit: 4 (1d8) piercing damage.' }],
  };
  const at = (id = '') => `/api/campaigns/${campaignId}/maps/${mapId}/tokens${id && `/${id}`}`;
  const summon = (spell = 'Animate Dead') => ({ casterCharacterId: heroId, spell, concentration: false });
  const add = async (over: object = {}) => {
    const res = await gmAgent.post(at()).send({ name: 'Ash Hound', imageUrl: '', position: { x: 6, y: 6 }, size: { width: 1, height: 1 }, type: 'npc', hp: { current: 10, max: 10, temp: 0 }, statBlock: HOUND, summon: summon(), ...over });
    expect([res.status, res.body.message]).toEqual([201, 'Token added successfully']);
    return (res.body as { token: { id: string } }).token.id;
  };
  const tokenOf = async (id: string) => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === id)!;
  const read = async (id: string) => {
    const { hp, statBlock } = await tokenOf(id);
    const block = statBlock as typeof HOUND & { growth?: { boons?: Array<{ name: string }> }; savingThrows?: { dex: number } };
    return { hp: [hp!.current, hp!.max, hp!.temp], hit: /\S+ to hit/.exec(block.actions[0].description)![0], dex: block.savingThrows?.dex ?? 0, from: (block.growth?.boons ?? []).map((b) => b.name) };
  };
  const PLAIN = { hp: [10, 10, 0], hit: '+2 to hit', dex: 0, from: [] };
  const GIVEN = { hp: [18, 18, 4], hit: '+3 to hit', dex: 2, from: [WARDEN] };
  const cards = (who: Who) => heard[who].flatMap(([e, p]) => (e === 'event.prompt' ? [p as { id: string; boons?: { mapId: string; tokenIds: string[] } }] : []));
  let before: unknown;
  beforeAll(async () => { before = (await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens; });
  beforeEach(async () => { await sheet({ featuresAndTraits: [buff()] }); });
  afterEach(async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(before) } });
    clearEventPrompts(campaignId);
  });

  it('have it as they are placed, named on their stat block, and not without their summoner', async () => {
    expect(await read(await add())).toEqual(GIVEN);
    expect(await read(await add({ summon: undefined, controlledBy: ids.alice }))).toEqual(PLAIN);
    await sheet();
    expect(await read(await add())).toEqual(PLAIN);
  });

  it('have it as a token is marked as summoned, and lose it as the DM keeps the creature', async () => {
    const id = await add({ summon: undefined });
    expect((await gmAgent.put(at(id)).send({ summon: summon() })).status).toBe(200);
    expect(await read(id)).toEqual(GIVEN);
    expect((await gmAgent.put(at(id)).send({ summon: null })).status).toBe(200);
    expect(await read(id)).toEqual({ ...PLAIN, hp: [10, 10, 4] });
    expect((await tokenOf(id)).statBlock).toEqual(HOUND);
  });

  it('keep hit points that were rolled, and the more on top', async () => {
    expect((await read(await add({ hp: { current: 14, max: 14, temp: 9 } }))).hp).toEqual([22, 22, 9]);
  });

  it('follow their summoner\'s level, with no new temporary hit points', async () => {
    const id = await add();
    await gmAgent.put(at(id)).send({ hp: { current: 12, max: 18, temp: 0 } });
    const character = await sheet({ featuresAndTraits: [buff()], level: 9, classes: [{ name: 'Cleric', level: 9 }] });
    await emitCharacterUpdated(campaignId, character, { characterId: heroId, tokensChanged: false });
    for (let i = 0; i < 60 && (await read(id)).hp[1] !== 22; i++) await new Promise((r) => setTimeout(r, 50));
    expect((await read(id)).hp).toEqual([16, 22, 0]);
  });

  it('are those of the spells it names, or a companion bound to the character', async () => {
    await sheet({ featuresAndTraits: [buff({ spells: ['Animate Dead'] })] });
    expect(await read(await add())).toEqual(GIVEN);
    expect(await read(await add({ summon: summon('Find Familiar') }))).toEqual(PLAIN);
    await sheet({ featuresAndTraits: [buff()] });
    expect(await read(await add({ summon: undefined, statBlock: { ...HOUND, growth: { owner: heroId } } }))).toEqual(GIVEN);
  });

  it('are asked about where effects are suggested: one card for the DM alone, and its yes gives it', async () => {
    await automation({ effects: 'suggest' });
    const id = await add();
    await quiet();
    expect(await read(id)).toEqual(PLAIN);
    expect([cards('gm').length, cards('alice'), cards('bob')]).toEqual([1, [], []]);
    const [card] = cards('gm');
    expect(card).toMatchObject({ labels: [WARDEN], who: { name: 'Ash Hound', tokenId: id }, boons: { mapId, tokenIds: [id] }, note: '+8 hit points, +1 to hit, attacks count as magical, +2 to saving throws, 4 temporary hit points' });
    expect(await ask('event.prompt.close', { id: card.id, apply: true }, 'alice')).toMatchObject({ ok: false });
    expect(await ask('event.prompt.close', { id: card.id, apply: true })).toEqual({ ok: true });
    expect(await read(id)).toEqual(GIVEN);
    expect(heard.alice.filter(([e]) => e.startsWith('event.prompt'))).toEqual([]);
  });

  it('are left alone by a card that is closed, and by hand the DM switches it on and off', async () => {
    for (const mode of ['suggest', 'manual']) {
      await automation({ effects: mode });
      heard.gm = [];
      const id = await add();
      await quiet();
      expect(cards('gm').length).toBe(mode === 'suggest' ? 1 : 0);
      if (mode === 'suggest') expect(await ask('event.prompt.close', { id: cards('gm')[0].id })).toEqual({ ok: true });
      expect(await read(id)).toEqual(PLAIN);
      expect((await gmAgent.put(at(id)).send({ boons: 'on' })).status).toBe(200);
      expect(await read(id)).toEqual(GIVEN);
      expect((await gmAgent.put(at(id)).send({ boons: 'off' })).status).toBe(200);
      expect(await read(id)).toEqual({ ...PLAIN, hp: [10, 10, 4] });
    }
  });

  it('switched off by hand stay so where effects are automatic', async () => {
    const id = await add();
    expect((await gmAgent.put(at(id)).send({ boons: 'off' })).status).toBe(200);
    await emitCharacterUpdated(campaignId, await prisma.character.findUniqueOrThrow({ where: { id: heroId } }), { characterId: heroId, tokensChanged: false });
    await quiet();
    expect((await read(id)).from).toEqual([]);
  });

  const GROWING = { ...HOUND, growth: { hpMax: { totalLevel: true, times: 5 }, attack: { add: { proficiency: true } } } };
  const GROWN = { hp: [25, 25, 4], hit: '+5 to hit', dex: 0, from: [] };

  it('that grow too keep what grew as the summon mark goes, and lose the rest', async () => {
    const id = await add({ statBlock: GROWING });
    expect(await read(id)).toEqual({ hp: [33, 33, 4], hit: '+6 to hit', dex: 2, from: [WARDEN] });
    expect((await gmAgent.put(at(id)).send({ summon: null })).status).toBe(200);
    expect(await read(id)).toEqual(GROWN);
    // As one that never had it: an owner found later goes on from the printed numbers.
    expect((await tokenOf(id)).statBlock).toEqual(grownStatBlock(GROWING, hero()));
  });

  it('that grow too are copied with what grew alone', async () => {
    await add({ statBlock: GROWING });
    expect((await gmAgent.post(`/api/campaigns/${campaignId}/maps/${mapId}/duplicate`).send({})).status).toBe(201);
    const maps = await prisma.map.findMany({ where: { campaignId, id: { not: mapId } } });
    const copy = maps.flatMap((m) => readTokens(m.tokens)).find((t) => t.name.startsWith('Ash Hound'))!;
    await prisma.map.deleteMany({ where: { campaignId, id: { not: mapId } } });
    expect([copy.hp, copy.statBlock]).toEqual([{ current: 25, max: 25, temp: 4 }, grownStatBlock(GROWING, hero())]);
  });

  it.each([['edits', HOUND], ['clears', null]])('have their own hit points again as the DM %s the stat block, their summoner gone', async (_, statBlock) => {
    const gone = await prisma.character.create({ data: { userId: ids.alice, campaignId, name: 'Passing', gameSystem: 'FIFTH_EDITION', data: toJson(hero({ featuresAndTraits: [buff()] })) } });
    const id = await add({ summon: { ...summon(), casterCharacterId: gone.id } });
    expect(await read(id)).toEqual(GIVEN);
    await prisma.character.delete({ where: { id: gone.id } });
    expect((await gmAgent.put(at(id)).send({ statBlock })).status).toBe(200);
    expect((await tokenOf(id)).hp).toEqual({ current: 10, max: 10, temp: 4 });
  });

  it('have their own hit points again as the stat block is cleared, their summoner there', async () => {
    const id = await add();
    expect((await gmAgent.put(at(id)).send({ statBlock: null })).status).toBe(200);
    expect((await tokenOf(id)).hp).toEqual({ current: 10, max: 10, temp: 4 });
  });

  it('read the campaign\'s setting on the connection that holds the map', async () => {
    const asked = jest.fn();
    await prisma.$transaction(async (tx) => {
      const db = { character: tx.character, campaign: { findUnique: (args: Parameters<typeof tx.campaign.findUnique>[0]) => { asked(args.select); return tx.campaign.findUnique(args); } } } as unknown as typeof tx;
      const token = { ...base, id: 'x', name: 'x', position: { x: 1, y: 1 }, hp: null, statBlock: HOUND, summon: { ...summon(), casterTokenId: null, slotLevel: null, effectId: null, castAt: null } };
      expect(await grownToken(db, campaignId, token as never)).toMatchObject({ boons: 'on' });
    });
    expect(asked.mock.calls).toEqual([[{ automation: true }]]);
  });

  it('copied with their map are plain creatures again', async () => {
    await add();
    const res = await gmAgent.post(`/api/campaigns/${campaignId}/maps/${mapId}/duplicate`).send({});
    expect(res.status).toBe(201);
    const maps = await prisma.map.findMany({ where: { campaignId, id: { not: mapId } } });
    const copy = maps.flatMap((m) => readTokens(m.tokens)).find((t) => t.name.startsWith('Ash Hound'))!;
    await prisma.map.deleteMany({ where: { campaignId, id: { not: mapId } } });
    expect([copy.hp, copy.statBlock]).toEqual([{ current: 10, max: 10, temp: 4 }, HOUND]);
  });
});

describe('an option of a feature put into an item', () => {
  const OWNER = `wickwright ${runId}`;
  const KEY = `class:${OWNER}:kindled craft`;
  const agents = {} as Record<Who, ReturnType<typeof request.agent>>;
  const put = (who: Who, body: object) => agents[who].post(`/api/characters/${heroId}/choices`).send({ action: 'imbue', feature: KEY, option: 'Warm Ring', ...body });
  const ring = { index: 0, name: 'Plain Ring' };

  beforeAll(async () => {
    for (const who of WHO) {
      agents[who] = request.agent(app);
      await agents[who].post('/api/auth/login').send({ email: `blocks-${who}-${runId}@test.mistwarden.local`, password: TEST_PASSWORD }).expect(200);
    }
    const effects = [{ name: 'Warm Ring', source: { kind: 'item', name: 'Warm Ring' }, modifiers: [{ kind: 'resist', damage: ['cold'], level: 'resistance' }] }];
    await prisma.featureMapping.createMany({ data: [
      { kind: 'class', owner: OWNER, name: 'kindled craft', mapping: toJson({ choice: { name: 'Kindled Craft', count: 1, options: [{ name: 'Warm Ring' }], imbue: { active: 1 } } }) },
      { kind: 'class', owner: OWNER, name: 'warm ring', mapping: toJson({ imbue: { effects } }) },
    ] });
  });
  afterAll(async () => { await prisma.featureMapping.deleteMany({ where: { owner: OWNER } }); });
  beforeEach(async () => {
    await sheet({ classes: [{ name: OWNER, level: 5 }], inventory: [{ name: 'Plain Ring', quantity: 1, equipped: true }], choices: [{ feature: KEY, option: 'warm ring', level: 2 }], featuresAndTraits: [{ name: 'Warm Ring', description: '' }] });
  });

  it('is put in by the character\'s player, taken out by the DM, and its effect counts at the table', async () => {
    const res = await put('alice', { item: ring });
    expect([res.status, res.body.choice?.imbue]).toEqual([200, { active: 1, items: [{ option: 'warm ring', name: 'Warm Ring', item: 'Plain Ring', index: 0 }] }]);
    const hurt = await changeCharacterHitPoints(getSocketInstance(), campaignId, heroId, -10, { type: 'cold', magical: true });
    expect(hurt).toMatchObject({ taken: 5 });
    const out = await put('gm', {});
    expect([out.status, out.body.choice?.imbue.items]).toEqual([200, []]);
  });

  it('is refused to another player as if the character were not there, and for what the item cannot take', async () => {
    const other = await put('bob', { item: ring });
    expect([other.status, other.body.message]).toEqual([404, 'Character not found']);
    const gone = await put('alice', { item: { index: 0, name: 'Other Ring' } });
    expect([gone.status, gone.body.message]).toEqual([400, 'The inventory changed meanwhile: Other Ring is no longer there.']);
    expect((await agents.alice.post(`/api/characters/${heroId}/choices`).send({ changes: [{ action: 'imbue', feature: KEY, option: 'Warm Ring' }] })).status).toBe(400);
  });

  describe('while the DM keeps an item unidentified', () => {
    const inventoryOf = async () => ((await prisma.character.findUniqueOrThrow({ where: { id: heroId } })).data as { inventory: Array<{ name: string; imbued?: { name: string }; bonus?: number }> }).inventory;
    const band = { index: 1, name: 'Second Band' };
    const secretOf = async () => (await prisma.itemSecret.findMany({ where: { characterId: heroId } })).map((s) => ({ id: s.id, imbued: (s.trueRow as { imbued?: object }).imbued }));
    const hide = async () => expect(await makeUnidentified(campaignId, heroId, { inventoryIndex: 0, expectedName: 'Plain Ring', unidentified: { name: 'Odd Ring' } })).toMatchObject({ status: 200 });
    const identify = async () => expect(await identifyItem(campaignId, heroId, (await secretOf())[0].id, { how: 'dm', inventoryIndex: 0, expectedName: 'Odd Ring' })).toMatchObject({ status: 200 });
    beforeEach(async () => {
      await prisma.itemSecret.deleteMany({ where: { characterId: heroId } });
      await sheet({ class: OWNER, classes: [{ name: OWNER, level: 5 }], inventory: [{ name: 'Plain Ring', quantity: 1, equipped: true }, { name: 'Second Band', quantity: 1, equipped: true }], choices: [{ feature: KEY, option: 'warm ring', level: 2 }], featuresAndTraits: [{ name: 'Warm Ring', description: '' }] });
    });
    afterAll(async () => { await prisma.itemSecret.deleteMany({ where: { characterId: heroId } }); });

    it('an option in the hidden item still counts: put into another, it leaves the first', async () => {
      expect((await put('alice', { item: ring })).status).toBe(200);
      await hide();
      expect((await secretOf())[0].imbued).toMatchObject({ name: 'Warm Ring' });
      heard.gm = [];
      heard.alice = [];
      const moved = await put('alice', { item: band });
      await quiet();
      const listTold = (who: Who) => heard[who].filter(([e]) => e === 'item.secrets.changed').map(([, p]) => p);
      expect([listTold('gm'), listTold('alice')]).toEqual([[{ characterId: heroId }], []]);
      expect([moved.status, moved.body.choice?.imbue.items]).toEqual([200, [{ option: 'warm ring', name: 'Warm Ring', item: 'Second Band', index: 1 }]]);
      expect((await secretOf())[0].imbued).toBeUndefined();
      await identify();
      expect((await inventoryOf()).map((r) => [r.name, r.imbued?.name])).toEqual([['Plain Ring', undefined], ['Second Band', 'Warm Ring']]);
    });

    it('an option put in meanwhile stays when the item is identified, and one in it all along comes back', async () => {
      await hide();
      expect((await put('alice', { item: { index: 0, name: 'Odd Ring' } })).status).toBe(200);
      await identify();
      expect((await inventoryOf())[0]).toMatchObject({ name: 'Plain Ring', imbued: { name: 'Warm Ring' } });
      await hide();
      await identify();
      expect((await inventoryOf())[0]).toMatchObject({ name: 'Plain Ring', imbued: { name: 'Warm Ring' } });
    });

    it('the DM\'s list is told as the option is given up, and not where nothing hidden changed', async () => {
      const told = async () => { await quiet(); const n = heard.gm.filter(([e]) => e === 'item.secrets.changed').length; heard.gm = []; return n; };
      expect((await put('alice', { item: ring })).status).toBe(200);
      await hide();
      await told();
      const unpicked = await agents.alice.post(`/api/characters/${heroId}/choices`).send({ action: 'unpick', feature: KEY, option: 'Warm Ring' });
      expect([unpicked.status, (await secretOf())[0].imbued, await told()]).toEqual([200, undefined, 1]);
      expect((await agents.alice.post(`/api/characters/${heroId}/choices`).send({ action: 'pick', feature: KEY, option: 'Warm Ring' })).status).toBe(200);
      expect((await put('alice', { item: band })).status).toBe(200);
      expect(await told()).toBe(0);
    });

    it('a place past the inventory answers the same, whatever lies behind it', async () => {
      await hide();
      const res = await put('alice', { item: { index: 2, name: 'Plain Ring' } });
      expect([res.status, res.body.message]).toEqual([400, 'The inventory changed meanwhile: Plain Ring is no longer there.']);
    });
  });
});
