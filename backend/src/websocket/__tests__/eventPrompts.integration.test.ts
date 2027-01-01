// Added for Mistwarden on 2026-12-26.
/**
 * Event prompts (services/eventPrompts.ts) over real sockets: a card from each of the three places hit points change, from a
 * critical hit of a combat event and from the end of a turn; closing one, joining later, and a crowd hit at once.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */
import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { createTestUser } from '../../__tests__/helpers/db';
import { toJson } from '../../utils/prisma-json';
import { clearState, setState, type CombatantEntry } from '../initiativeState';
import { onTurnChange } from '../../services/effectClock';
import { BURST_MS, CARDS_MAX, clearEventPrompts, openEventPrompts, promptTokenHit, type EventPromptCard } from '../../services/eventPrompts';
import { startingTables } from '../../services/optionalPrompts';
import { passPotions } from '../../services/potions';
import { prepareRows } from '../../services/randomTables';
import { TableSchema } from '../../validators/randomTables';
import { changeCharacterHitPoints } from '../handlers/characters';
import { getSocketInstance } from '../utils';

jest.setTimeout(60000);

const runId = randomUUID().slice(0, 8);
type Who = 'gm' | 'alice';
let server: WsTestServer;
let campaignId: string, mapId: string, heroId: string, npcId: string;
const ids = {} as Record<Who, string>;
const sockets = {} as Record<Who, ClientSocket>;
const heard: Record<Who, Array<[string, unknown]>> = { gm: [], alice: [] };

const base = { imageUrl: '', size: { width: 1, height: 1 }, rotation: 0, metadata: {}, visible: true, layer: 'token', conditions: [] as string[], showHpBar: false, type: 'npc', disposition: 'hostile', controlledBy: null as string | null, hp: null as object | null };
const place = (temp = 0) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([
  { ...base, id: 'orc', name: 'Orc', position: { x: 2, y: 1 }, hp: { current: 31, max: 31, temp }, statBlock: { ac: 10, creatureType: 'Medium humanoid' } },
  { ...base, id: 'statue', name: 'Statue', position: { x: 4, y: 1 } },
  { ...base, id: 'hero', name: 'Hero', position: { x: 2, y: 2 }, type: 'player', characterId: heroId, controlledBy: ids.alice },
]) } });
const sheetData = (hp: object = {}) => toJson({
  characterName: 'Hero', classes: [{ name: 'Fighter', level: 3 }], level: 3, race: 'Human', proficiencyBonus: 2, acMode: 'manual', armorClass: 10,
  stats: Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((k) => [k, { score: 10, modifier: 0 }])),
  hp: { maximum: 31, current: 31, temporary: 0, ...hp }, deathSaves: { successes: 0, failures: 0 }, conditions: [],
});
const sheet = (hp: object = {}, id = heroId) => prisma.character.update({ where: { id }, data: { data: sheetData(hp) } });
const entry = (when: string, more: object = {}) => ({ id: when, label: when, when, who: 'both', on: true, ...more });
const list = (...prompts: object[]) => prisma.campaign.update({ where: { id: campaignId }, data: { eventPrompts: toJson(prompts) } });
const combatant = (tokenId: string, characterId: string | null = null): CombatantEntry => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: 'npc', disposition: null, characterId });
const io = () => getSocketInstance();
const ask = (event: string, payload: unknown, who: Who = 'gm') => sockets[who].timeout(10000).emitWithAck(event, payload) as Promise<{ ok: boolean; error?: string }>;
const quiet = () => new Promise((r) => setTimeout(r, 250));
const cards = async (who: Who = 'gm') => { await quiet(); return heard[who].flatMap(([e, p]) => (e === 'event.prompt' ? [p as EventPromptCard] : [])); };

beforeAll(async () => {
  for (const who of ['gm', 'alice'] as const) ids[who] = (await createTestUser({ email: `prompt-${who}-${runId}@test.mistwarden.local`, displayName: `Prompt ${who}` })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Prompt ${runId}`, ownerId: ids.gm, vibeSettings: {}, gameSystem: 'FIFTH_EDITION', automation: { effects: 'auto', attackDamage: 'auto', reactions: 'manual' } } })).id;
  heroId = (await prisma.character.create({ data: { userId: ids.alice, campaignId, name: 'Hero', gameSystem: 'FIFTH_EDITION', data: sheetData() } })).id;
  npcId = (await prisma.character.create({ data: { userId: ids.gm, campaignId, name: 'Warden', npc: true, gameSystem: 'FIFTH_EDITION', data: sheetData() } })).id;
  await prisma.campaignMembership.createMany({ data: [{ userId: ids.gm, campaignId, role: 'GM', characterIds: [] }, { userId: ids.alice, campaignId, role: 'PLAYER', characterIds: [heroId] }] });
  mapId = (await prisma.map.create({ data: { campaignId, name: 'Hall', imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none', width: 10, height: 10, gridSize: 50, annotations: [], tokens: [] } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  for (const who of ['gm', 'alice'] as const) {
    sockets[who] = await server.connectAndAuth(await server.loginAs(ids[who]), campaignId);
    sockets[who].onAny((event: string, payload: unknown) => { heard[who].push([event, payload]); });
  }
});

afterAll(async () => {
  for (const s of Object.values(sockets)) s?.disconnect();
  await server?.close();
  clearState(campaignId);
  clearEventPrompts();
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.combatEvent.deleteMany({ where: { campaignId } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: Object.values(ids) } } });
});

beforeEach(async () => {
  clearState(campaignId);
  clearEventPrompts();
  await place();
  await sheet();
  await sheet({}, npcId);
  await quiet();
  for (const who of ['gm', 'alice'] as const) heard[who] = [];
});

afterEach(async () => {
  expect(await cards('alice')).toEqual([]);
});

describe('a card as hit points change', () => {
  it('comes from the sheet\'s own change, with what the entry asks', async () => {
    await list(entry('half', { save: { ability: 'con', dc: 12 }, note: 'A scar?' }));
    expect(await ask('character.hp.update', { characterId: heroId, delta: -16 }, 'alice')).toMatchObject({ ok: true });
    expect(await cards()).toEqual([{ id: expect.any(String), labels: ['half'], who: { characterId: heroId, name: 'Hero' }, save: { ability: 'con', dc: 12 }, note: 'A scar?' }]);
  });

  it('comes from the server\'s change, one card for two entries, each with its own', async () => {
    await list(entry('half', { note: 'A' }), entry('zero', { note: 'B' }), entry('bigHit', { amount: 40 }));
    await changeCharacterHitPoints(io(), campaignId, heroId, -39);
    expect(await cards()).toMatchObject([{ labels: ['half', 'zero'], note: 'A', entries: [{ label: 'half', note: 'A' }, { label: 'zero', note: 'B' }] }]);
  });

  it('comes from damage to a token, and not for one that keeps no hit points', async () => {
    await list(entry('half'));
    expect(await ask('token.damage', { mapId, tokenId: 'orc', parts: [{ amount: 16, type: 'slashing' }] })).toMatchObject({ ok: true });
    expect(await ask('token.damage', { mapId, tokenId: 'statue', parts: [{ amount: 16, type: 'slashing' }] })).toMatchObject({ ok: false });
    expect(await cards()).toMatchObject([{ labels: ['half'], who: { tokenId: 'orc', mapId, name: 'Orc' } }]);
  });

  it('counts neither temporary hit points nor a form\'s, but damage past 0', async () => {
    await list(entry('half'), entry('bigHit', { amount: 10 }));
    await place(20);
    await ask('token.damage', { mapId, tokenId: 'orc', parts: [{ amount: 29, type: 'slashing' }] });
    await sheet({ temporary: 10, form: { current: 10, maximum: 10, name: 'Wolf', creatureId: 'none', source: { kind: 'spell', name: 'Polymorph' } } });
    await changeCharacterHitPoints(io(), campaignId, heroId, -19);
    expect(await cards()).toEqual([]);
    await sheet({ current: 5 });
    await changeCharacterHitPoints(io(), campaignId, heroId, -10);
    expect(await cards()).toMatchObject([{ labels: ['bigHit'] }]);
  });

  it('takes an NPC\'s sheet for a creature', async () => {
    await list(entry('zero', { label: 'pc', who: 'characters' }), entry('zero', { id: 'z2', label: 'npc', who: 'creatures' }));
    await changeCharacterHitPoints(io(), campaignId, npcId, -31);
    await changeCharacterHitPoints(io(), campaignId, heroId, -31);
    expect((await cards()).map((c) => [c.who?.name, c.labels])).toEqual([['Warden', ['npc']], ['Hero', ['pc']]]);
  });

  it('comes from a critical hit of a combat event', async () => {
    await list(entry('critical'));
    const attack = () => ask('combat.request', {
      kind: 'attack', mapId, actorTokenId: 'statue', targetTokenId: 'orc', roll: { expression: '1d1+20', settled: true }, weapon: { name: 'Fist' }, weaponAttack: { range: 5 }, autoCrit: true, damage: { expression: '1', parts: [{ expression: '1', type: 'bludgeoning' }] },
    });
    expect(await attack()).toMatchObject({ ok: true });
    expect(await cards()).toEqual([]);
    // A melee hit on a paralyzed creature is critical (SRD 5.1).
    const map = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson((map.tokens as Array<{ id: string }>).map((t) => (t.id === 'orc' ? { ...t, position: { x: 4, y: 2 }, conditions: ['Paralyzed'] } : t))) } });
    expect(await attack()).toMatchObject({ ok: true });
    await quiet();
    expect(await cards()).toMatchObject([{ labels: ['critical'], who: { tokenId: 'orc' } }]);
    // Immune to all of it: a critical hit all the same, told once.
    heard.gm = [];
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson((map.tokens as Array<{ id: string }>).map((t) => (t.id === 'orc' ? { ...t, position: { x: 4, y: 2 }, conditions: ['Paralyzed'], statBlock: { ac: 10, creatureType: 'Medium humanoid', damageImmunities: 'bludgeoning' } } : t))) } });
    expect(await attack()).toMatchObject({ ok: true });
    await quiet();
    expect(await cards()).toMatchObject([{ labels: ['critical'], who: { tokenId: 'orc' } }]);
    // The 1 it lost is the first attack's.
    const { tokens } = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
    expect((tokens as Array<{ id: string; hp: object }>).find((t) => t.id === 'orc')!.hp).toMatchObject({ current: 30 });
  });
});

it('comes as a turn ends, for a creature that keeps hit points', async () => {
  await list(entry('turnEnd'));
  setState(campaignId, { active: true, round: 1, currentTokenId: 'orc', combatants: [combatant('orc'), combatant('statue'), combatant('hero', heroId)] });
  for (const [prev, next] of [['orc', 'statue'], ['statue', 'hero'], ['hero', 'orc']]) await onTurnChange(io(), campaignId, { prev, next, roundWrapped: false });
  expect((await cards()).map((c) => c.who)).toEqual([{ tokenId: 'orc', mapId, name: 'Orc' }, { tokenId: 'hero', mapId, name: 'Hero', characterId: heroId }]);
});

it('makes no card of a switched off entry, and none without a list', async () => {
  await list(entry('zero', { on: false }));
  await changeCharacterHitPoints(io(), campaignId, heroId, -31);
  expect(await cards()).toEqual([]);
});

describe('the cards', () => {
  const hitOrc = () => promptTokenHit(io(), campaignId, mapId, { id: 'orc', name: 'Orc' }, { before: 5, after: 0, max: 5, damage: 5, critical: false });

  it('go from every DM\'s page as one closes them, and are sent to a DM who joins, never to a player', async () => {
    await list(entry('zero'));
    await hitOrc();
    await hitOrc();
    const [first, second] = await cards();
    expect(await ask('event.prompt.close', { id: first.id }, 'alice')).toMatchObject({ ok: false });
    expect(await ask('event.prompt.close', { id: first.id })).toMatchObject({ ok: true });
    await quiet();
    expect(heard.gm.filter(([e]) => e === 'event.prompt.close')).toEqual([['event.prompt.close', { id: first.id }]]);
    expect(heard.alice.filter(([e]) => e === 'event.prompt.close')).toEqual([]);
    heard.gm = [];
    for (const who of ['gm', 'alice'] as const) sockets[who].emit('reactions.request_state');
    expect(await cards()).toEqual([second]);
  });

  it('are at most twenty of one go, then one that counts the rest', async () => {
    await list(entry('zero'));
    for (let i = 0; i < CARDS_MAX + 3; i++) await hitOrc();
    const sent = await cards();
    expect(sent.slice(0, CARDS_MAX).every((c) => c.who !== null)).toBe(true);
    const rest = sent.slice(CARDS_MAX);
    expect(rest).toEqual([1, 2, 3].map((more) => ({ id: rest[0].id, labels: [], who: null, more })));
    expect(openEventPrompts(campaignId, 'GM')).toHaveLength(CARDS_MAX);
    expect(openEventPrompts(campaignId, 'PLAYER')).toEqual([]);
    // The next event starts anew.
    await new Promise((r) => setTimeout(r, BURST_MS + 100));
    await hitOrc();
    expect((await cards()).at(-1)).toMatchObject({ labels: ['zero'] });
  });

  it('never fail the change: a list that cannot be read makes none', async () => {
    await prisma.campaign.update({ where: { id: campaignId }, data: { eventPrompts: { not: 'a list' } } });
    expect(await changeCharacterHitPoints(io(), campaignId, heroId, -31)).toMatchObject({ taken: 31 });
    expect(await cards()).toEqual([]);
  });
});

describe('a Horror d100 sheet, whose hit points stand elsewhere', () => {
  const investigator = (current: number) => prisma.character.update({ where: { id: heroId }, data: { gameSystem: 'HORROR_D100', data: toJson({ hitPoints: { maximum: 12, current } }) } });
  afterAll(() => prisma.character.update({ where: { id: heroId }, data: { gameSystem: 'FIFTH_EDITION', data: sheetData() } }));

  it.each([
    ['by the server', (delta: number) => changeCharacterHitPoints(io(), campaignId, heroId, delta)],
    ['by its player', (delta: number) => ask('character.hp.update', { characterId: heroId, delta }, 'alice')],
  ])('counts from where it stood, changed %s', async (_name, change) => {
    await list(entry('half'), entry('zero'));
    await investigator(5);
    await change(-1);
    await investigator(0);
    await change(-1);
    expect(await cards()).toEqual([]);
    await investigator(7);
    await change(-1);
    await investigator(1);
    await change(-1);
    expect((await cards()).map((c) => c.labels)).toEqual([['half'], ['zero']]);
  });
});

describe('the table rule for morale checks', () => {
  const rule = (moralePrompts: boolean) => prisma.campaign.update({ where: { id: campaignId }, data: { rules: { moralePrompts } } });
  afterAll(() => rule(false));
  const hurt = (amount: number) => ask('token.damage', { mapId, tokenId: 'orc', parts: [{ amount, type: 'slashing' }] });

  it('prompts the DM as a creature of theirs drops to half and stands, and only while on', async () => {
    await list();
    await hurt(16);
    expect(await cards()).toEqual([]);
    await rule(true);
    await place();
    await hurt(16);
    expect(await cards()).toMatchObject([{ labels: ['Morale check'], who: { tokenId: 'orc' }, save: { ability: 'wis', dc: 10 } }]);
  });

  it('asks none for an NPC sheet that a player controls', async () => {
    await list();
    await rule(true);
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson([{ ...base, id: 'warden', name: 'Warden', position: { x: 1, y: 1 }, characterId: npcId, controlledBy: ids.alice }]) } });
    await changeCharacterHitPoints(io(), campaignId, npcId, -16);
    expect(await cards()).toEqual([]);
  });

  it('asks none for a player\'s character or for one that fell', async () => {
    await list();
    await rule(true);
    await changeCharacterHitPoints(io(), campaignId, heroId, -16);
    await hurt(31);
    expect(await cards()).toEqual([]);
    await changeCharacterHitPoints(io(), campaignId, npcId, -16);
    expect(await cards()).toMatchObject([{ labels: ['Morale check'], who: { characterId: npcId } }]);
  });
});

describe('the house rules\' cards', () => {
  const rules = (more: object) => prisma.campaign.update({ where: { id: campaignId }, data: { rules: toJson(more) } });
  afterAll(() => rules({}));

  it('are the DM\'s alone, for a character, with the table of their name', async () => {
    await list();
    await rules({ lastingInjuries: true, shockPrompts: true });
    const table = await prisma.campaignTable.create({ data: { campaignId, name: 'Shock effects', die: '1d4', rows: toJson([]) } });
    await changeCharacterHitPoints(io(), campaignId, heroId, -16);
    expect(await cards()).toEqual([{ id: expect.any(String), labels: ['Shock'], who: { characterId: heroId, name: 'Hero' }, save: { ability: 'con', dc: 15 }, tableId: table.id, note: expect.any(String) }]);
    heard.gm = [];
    await changeCharacterHitPoints(io(), campaignId, heroId, -15);
    expect(await cards()).toMatchObject([{ labels: ['Lasting injury'] }]);
    heard.gm = [];
    // An NPC's sheet is a creature: no card.
    await changeCharacterHitPoints(io(), campaignId, npcId, -31);
    expect(await cards()).toEqual([]);
    await prisma.campaignTable.delete({ where: { id: table.id } });
  });

  it('come as a potion meets another that may still work, within the hour, and to the DM alone', async () => {
    await rules({ potionMixing: true });
    await startingTables(campaignId, { potionMixing: true });
    const table = await prisma.campaignTable.findFirstOrThrow({ where: { campaignId, name: 'Potions mixed' } });
    const drink = async (itemName: string, who: Who = 'alice') => { heard.gm = []; heard.alice = []; expect(await ask('item.drunk', { characterId: heroId, itemName }, who)).toEqual({ ok: true }); return cards(); };
    expect(await drink('Potion of Flying')).toEqual([]);
    expect(await drink('Potion of Healing')).toEqual([{ id: expect.any(String), labels: ['Potions mixed'], who: { characterId: heroId, name: 'Hero' }, tableId: table.id, note: 'Potion of Healing was drunk while Potion of Flying may still work.' }]);
    expect(JSON.stringify(heard.alice)).not.toMatch(/Flying|Potions mixed|event\.prompt/);
    // Healing is over at once: the one before it still works.
    await passPotions(campaignId, 59);
    expect(await drink('Potion of Speed', 'gm')).toMatchObject([{ note: 'Potion of Speed was drunk while Potion of Flying may still work.' }]);
    await passPotions(campaignId, 60);
    expect(await drink('Potion of Speed')).toEqual([]);
    // An effect of one that lasts longer counts whatever the hour.
    await passPotions(campaignId, 600);
    await prisma.activeEffect.create({ data: { campaignId, targetCharacterId: heroId, effect: toJson({ name: 'Giant Strength', source: { kind: 'item', name: 'Elixir of Giants' }, modifiers: [] }) } });
    expect(await drink('Potion of Flying')).toMatchObject([{ note: 'Potion of Flying was drunk while Elixir of Giants may still work.' }]);
    await prisma.activeEffect.deleteMany({ where: { campaignId } });
    await rules({});
    expect(await drink('Potion of Speed')).toEqual([]);
    await prisma.timeClock.deleteMany({ where: { campaignId } });
    expect(await ask('item.drunk', { characterId: npcId, itemName: 'Potion of Speed' }, 'alice')).toMatchObject({ ok: false });
  });

  it('come for who is given a potion, not for who gives it', async () => {
    await rules({ potionMixing: true });
    await startingTables(campaignId, { potionMixing: true });
    const stored = (await prisma.character.findUniqueOrThrow({ where: { id: npcId } })).data as object;
    await place();
    await prisma.character.update({ where: { id: heroId }, data: { data: toJson({ ...(sheetData() as object), inventory: [{ name: 'Potion of Healing', quantity: 2 }] }) } });
    const map = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
    await prisma.map.update({ where: { id: mapId }, data: { fogEnabled: false, tokens: toJson([...(map.tokens as object[]), { ...base, id: 'npc', name: 'Npc', position: { x: 3, y: 2 }, characterId: npcId }]) } });
    await sheet({ current: 5 }, npcId);
    try {
      for (const [characterId, itemName] of [[npcId, 'Potion of Flying'], [heroId, 'Potion of Speed']]) expect(await ask('item.drunk', { characterId, itemName }, 'gm')).toEqual({ ok: true });
      heard.gm = []; heard.alice = [];
      expect(await ask('item.use', { characterId: heroId, itemIndex: 0, targetTokenId: 'npc', typed: { total: 6 } }, 'alice')).toEqual({ ok: true, item: 'healingPotion', done: true, spent: true, left: 1, rolled: 6 });
      expect(await cards()).toMatchObject([{ labels: ['Potions mixed'], who: { characterId: npcId }, note: 'Potion of Healing was drunk while Potion of Flying may still work.' }]);
      expect(JSON.stringify(heard.alice)).not.toMatch(/Flying|Potions mixed|event\.prompt/);
    } finally {
      await prisma.character.update({ where: { id: npcId }, data: { data: toJson(stored) } });
      await prisma.timeClock.deleteMany({ where: { campaignId } });
      await prisma.map.update({ where: { id: mapId }, data: { fogEnabled: map.fogEnabled } });
      await place();
      await sheet();
    }
  });

  it('come as a Spell Scroll fails, and not as one is cast', async () => {
    await rules({ scrollMishaps: true });
    const read = async (face: number) => {
      await prisma.character.update({ where: { id: heroId }, data: { data: toJson({ ...(sheetData() as object), classes: [{ name: 'Wizard', level: 3 }], inventory: [{ name: 'Spell Scroll (Test Storm)', scroll: { spell: 'Test Storm', level: 5 } }] }) } });
      heard.gm = []; heard.alice = [];
      expect(await ask('item.scroll.read', { characterId: heroId, itemIndex: 0, typed: { total: face } }, 'alice')).toMatchObject({ ok: true });
      return cards();
    };
    expect(await read(3)).toMatchObject([{ labels: ['Failed scroll'], who: { characterId: heroId }, note: 'The Spell Scroll of Test Storm failed: 3 against DC 15.' }]);
    expect(heard.alice.filter(([e]) => e === 'event.prompt')).toEqual([]);
    expect(await read(18)).toEqual([]);
    await sheet();
  });

  it('bring a starting table once, and leave the DM\'s own of that name alone', async () => {
    await prisma.campaignTable.deleteMany({ where: { campaignId } });
    const own = await prisma.campaignTable.create({ data: { campaignId, name: 'failed scrolls', die: 'd4', rows: toJson([]) } });
    for (let n = 0; n < 2; n++) await startingTables(campaignId, { potionMixing: true, scrollMishaps: true });
    const tables = await prisma.campaignTable.findMany({ where: { campaignId }, orderBy: { createdAt: 'asc' } });
    expect(tables.map((t) => t.name)).toEqual(['failed scrolls', 'Potions mixed']);
    expect(tables[0]).toEqual(own);
    // As good as one the DM imports.
    expect(prepareRows(tables[1].die, TableSchema.parse(tables[1]).rows)).toMatchObject({ ok: true });
    await startingTables(campaignId, { potionMixing: false });
    await prisma.campaignTable.deleteMany({ where: { campaignId } });
    await startingTables(campaignId, { scrollMishaps: true });
    const [scrolls] = await prisma.campaignTable.findMany({ where: { campaignId } });
    expect(prepareRows(scrolls.die, TableSchema.parse(scrolls).rows)).toMatchObject({ ok: true });
    await prisma.campaignTable.deleteMany({ where: { campaignId } });
  });

  it('are not made while the rules are off', async () => {
    await list();
    await rules({});
    await changeCharacterHitPoints(io(), campaignId, heroId, -31);
    expect(await cards()).toEqual([]);
  });
});
