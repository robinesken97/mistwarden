// Added for Mistwarden on 2026-12-25.
/**
 * Building blocks for features and items of a table's own books, end to end over real sockets: what a weapon does to its
 * holder on a natural 1 (services/hitFollowUps.ts onNaturalOne), and a feature that works once on a creature until it rests
 * (services/oncePerTarget.ts). Every feature and item is invented.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */
import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { createTestUser } from '../../__tests__/helpers/db';
import { toJson } from '../../utils/prisma-json';
import { clearState } from '../initiativeState';
import type { Effect, Trigger } from '../../utils/rules/effects/model';

jest.setTimeout(60000);

const runId = randomUUID().slice(0, 8);
type Who = 'gm' | 'alice' | 'bob';
const WHO: Who[] = ['gm', 'alice', 'bob'];
let server: WsTestServer;
let campaignId: string, mapId: string, heroId: string;
const ids = {} as Record<Who, string>;
const sockets = {} as Record<Who, ClientSocket>;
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
    expect(hooks('alice')).toEqual(['Cinder Blade: natural 1: 1d4 fire damage (1 fire)']);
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
    expect(hooks('alice')).toEqual(['Cinder Blade: natural 1: 1d4 fire damage (apply it by hand)', 'Cinder Blade: natural 1: 1d4 fire damage (1 fire) (apply it by hand)']);
  });

  it('says a line that is only text', async () => {
    await sheet({ inventory: [blade({ action: { prompt: 'The blade goes dark until dawn' } })] });
    await swing('Cinder Blade');
    expect(hooks('alice')).toEqual(['Cinder Blade: natural 1: The blade goes dark until dawn']);
  });

  it('of a secret attack is the DM\'s to know, and changes no sheet', async () => {
    await sheet({ inventory: [blade({})] });
    await swing('Cinder Blade', true, { secret: true });
    expect((await heroNow()).hp.current).toBe(60);
    expect([hooks('gm'), hooks('alice'), hooks('bob')]).toEqual([['Cinder Blade: natural 1: 1d4 fire damage (apply it by hand)'], [], []]);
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
    const twin = (id: string, x: number) => ({ ...base, id, name: id, position: { x, y: 3 }, characterId: other, hp: null });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([...(tokens as object[]), twin('beggar', 2), twin('noble', 3)]) } });
    try {
      expect(await heal('beggar')).toMatchObject({ ok: true });
      heard.alice = [];
      const second = await heal('noble');
      await quiet();
      expect([second.ok, second.warning]).toEqual([true, undefined]);
      expect(hooks('gm').some((t) => t.includes('through another token'))).toBe(true);
      expect(hooks('alice').some((t) => t.includes('through another token'))).toBe(false);
      expect((await heal('noble')).ok).toBe(false);
    } finally {
      await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens) } });
      await prisma.character.delete({ where: { id: other } });
    }
  });
});
