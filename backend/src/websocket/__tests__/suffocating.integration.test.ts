// Added for Mistwarden on 2026-12-25.
/**
 * Suffocating (services/suffocating.ts) over real sockets: the DM's mark, the rounds at each of the creature's turns and
 * what follows them in the settings of `automation.effects`, on a character and on a stat block creature.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */
import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { createTestUser } from '../../__tests__/helpers/db';
import { readTokens, toJson } from '../../utils/prisma-json';
import { clearState, setState, type CombatantEntry } from '../initiativeState';
import { onTurnChange, passTime } from '../../services/effectClock';
import { getSocketInstance } from '../utils';

jest.setTimeout(60000);

const runId = randomUUID().slice(0, 8);
type Who = 'gm' | 'alice';
const WHO: Who[] = ['gm', 'alice'];
let server: WsTestServer;
let campaignId: string, mapId: string, heroId: string;
const ids = {} as Record<Who, string>;
const sockets = {} as Record<Who, ClientSocket>;
const heard: Record<Who, Array<[string, unknown]>> = { gm: [], alice: [] };

const base = { imageUrl: '', size: { width: 1, height: 1 }, rotation: 0, metadata: {}, visible: true, layer: 'token', conditions: [] as string[], showHpBar: false, type: 'npc', disposition: 'hostile', controlledBy: null as string | null };
const block = (con: number) => ({ ac: 10, creatureType: 'Medium humanoid', abilities: { str: 10, dex: 10, con, int: 10, wis: 10, cha: 10 } });
const tokens = () => [
  { ...base, id: 'guard', name: 'Guard', position: { x: 2, y: 1 }, hp: { current: 11, max: 11, temp: 3 }, statBlock: block(14) },
  { ...base, id: 'crate', name: 'Crate', position: { x: 4, y: 1 }, hp: null },
  { ...base, id: 'hero', name: 'Hero', position: { x: 2, y: 2 }, type: 'player', disposition: 'friendly', characterId: heroId, controlledBy: ids.alice, hp: null },
];
const place = (changes: Record<string, object> = {}) => prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens().map((t) => ({ ...t, ...changes[t.id] }))) } });
const hero = (hp: object = {}) => ({
  characterName: 'Hero', classes: [{ name: 'Fighter', level: 3 }], level: 3, race: 'Human', proficiencyBonus: 2, acMode: 'manual', armorClass: 10,
  stats: Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((k) => [k, { score: 8, modifier: -1 }])),
  hp: { maximum: 20, current: 20, temporary: 5, ...hp }, deathSaves: { successes: 0, failures: 0 }, conditions: [],
});
const sheet = (hp: object = {}) => prisma.character.update({ where: { id: heroId }, data: { data: toJson(hero(hp)) } });
const heroNow = async () => (await prisma.character.findUniqueOrThrow({ where: { id: heroId } })).data as { hp: { current: number; temporary: number }; deathSaves: { failures: number } };
const guardHp = async () => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === 'guard')!.hp;
const automation = (rules: object) => prisma.campaign.update({ where: { id: campaignId }, data: { automation: { effects: 'auto', deathSaves: 'auto', ...rules } } });
const combatant = (tokenId: string, characterId: string | null = null): CombatantEntry => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative: 10, hp: null, type: 'npc', disposition: null, characterId });

type Answer = { ok: boolean; error?: string; id?: string; hidden?: boolean; rounds?: number; holdBreathSeconds?: number; constitutionModifier?: number };
const ask = (event: string, payload: unknown, who: Who = 'gm') => sockets[who].timeout(10000).emitWithAck(event, payload) as Promise<Answer>;
const rows = () => prisma.activeEffect.findMany({ where: { campaignId } });
const turnOf = (next: string) => onTurnChange(getSocketInstance(), campaignId, { prev: null, next, roundWrapped: false });
const quiet = () => new Promise((r) => setTimeout(r, 200));
const said = async (who: Who) => { await quiet(); return heard[who].flatMap(([e, p]) => (e === 'effect.hook' ? [(p as { text: string }).text] : [])).filter((t) => t.startsWith('Out of breath')); };

beforeAll(async () => {
  for (const who of WHO) ids[who] = (await createTestUser({ email: `breath-${who}-${runId}@test.mistwarden.local`, displayName: `Breath ${who}` })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Breath ${runId}`, ownerId: ids.gm, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
  heroId = (await prisma.character.create({ data: { userId: ids.alice, campaignId, name: 'Hero', gameSystem: 'FIFTH_EDITION', data: toJson(hero()) } })).id;
  await prisma.campaignMembership.createMany({ data: [{ userId: ids.gm, campaignId, role: 'GM', characterIds: [] }, { userId: ids.alice, campaignId, role: 'PLAYER', characterIds: [heroId] }] });
  mapId = (await prisma.map.create({ data: { campaignId, name: 'Lake', imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none', width: 10, height: 10, gridSize: 50, fogEnabled: false, annotations: [], tokens: toJson(tokens()) } })).id;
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
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: Object.values(ids) } } });
});

beforeEach(async () => {
  await prisma.activeEffect.deleteMany({ where: { campaignId } });
  await place();
  await sheet();
  await automation({});
  setState(campaignId, { active: true, round: 1, currentTokenId: 'crate', combatants: [combatant('crate'), combatant('guard'), combatant('hero', heroId)] });
  for (const who of WHO) heard[who] = [];
});

describe('a creature the DM marks as out of breath', () => {
  it('has its rounds counted at its own turns, then drops to 0 hit points, temporary ones and all', async () => {
    // Constitution 14: 3 minutes of held breath, 2 rounds without air (SRD 5.1's own example).
    expect(await ask('breath.out', { tokenId: 'guard' })).toMatchObject({ ok: true, hidden: true, constitutionModifier: 2, rounds: 2, holdBreathSeconds: 180 });
    await turnOf('hero');
    expect(await said('gm')).toEqual([]);
    await turnOf('guard');
    await turnOf('guard');
    expect(await said('gm')).toEqual([expect.stringContaining('1 round left after this one'), expect.stringContaining('its last round')]);
    expect(await guardHp()).toMatchObject({ current: 11 });
    await turnOf('guard');
    expect(await guardHp()).toMatchObject({ current: 0, temp: 0 });
    expect(await rows()).toEqual([]);
    expect(await said('alice')).toEqual([]);
  });

  it('makes a character at 0 hit points dying with no death save failed, and tells its player', async () => {
    expect(await ask('breath.out', { tokenId: 'hero' })).toMatchObject({ ok: true, hidden: false, constitutionModifier: -1, rounds: 1, holdBreathSeconds: 30 });
    await turnOf('hero');
    await turnOf('hero');
    expect(await heroNow()).toMatchObject({ hp: { current: 0, temporary: 0 }, deathSaves: { failures: 0 } });
    expect(await said('alice')).toEqual([expect.stringContaining('its last round'), expect.stringContaining('at 0 hit points and dying')]);
  });

  it('asks no save against damage, for it is none: neither a feature\'s nor Undead Fortitude', async () => {
    const effects = [{ name: 'Barrow Will', source: { kind: 'feature', name: 'Barrow Will' }, modifiers: [{ kind: 'zeroHpSave', ability: 'cha', dc: -500, dcDamage: true }] }];
    await prisma.character.update({ where: { id: heroId }, data: { data: toJson({ ...hero(), featuresAndTraits: [{ name: 'Barrow Will', effects }] }) } });
    await place({ guard: { statBlock: { ...block(10), savingThrows: { con: 500 }, traits: [{ name: 'Undead Fortitude', description: '' }] } } });
    await prisma.diceRoll.deleteMany({ where: { campaignId } });
    for (const tokenId of ['hero', 'guard']) {
      expect(await ask('breath.out', { tokenId })).toMatchObject({ ok: true });
      await turnOf(tokenId);
      await turnOf(tokenId);
    }
    expect((await heroNow()).hp.current).toBe(0);
    expect((await guardHp())?.current).toBe(0);
    expect(await prisma.diceRoll.count({ where: { campaignId } })).toBe(0);
  });

  it('leaves one with Relentless Endurance at 1 hit point, once', async () => {
    await prisma.character.update({ where: { id: heroId }, data: { data: toJson({ ...hero(), race: 'Half-Orc', featuresAndTraits: [{ name: 'Relentless Endurance', uses: { max: 1, used: 0, recharge: 'long' } }] }) } });
    expect(await ask('breath.out', { tokenId: 'hero' })).toMatchObject({ ok: true, rounds: 1 });
    await turnOf('hero');
    await turnOf('hero');
    expect(await heroNow()).toMatchObject({ hp: { current: 1, temporary: 0 } });
    expect(await said('gm')).toEqual([expect.stringContaining('its last round'), expect.stringContaining('leaves it at 1 hit point')]);
  });

  it('costs one at 0 hit points already nothing', async () => {
    await sheet({ current: 0, temporary: 0 });
    await ask('breath.out', { tokenId: 'hero' });
    await turnOf('hero');
    await turnOf('hero');
    expect(await heroNow()).toMatchObject({ hp: { current: 0 }, deathSaves: { failures: 0 } });
  });

  it.each([['suggest', { effects: 'suggest' }, 'The DM sets it to 0'], ['manual', { effects: 'manual' }, 'apply it by hand'], ['a clock by hand', { effectClock: 'manual' }, 'apply it by hand']])('writes no hit points in %s, and tells the DM', async (_name, rules, text) => {
    await automation(rules);
    for (const tokenId of ['guard', 'hero']) await ask('breath.out', { tokenId });
    for (let i = 0; i < 3; i++) for (const tokenId of ['guard', 'hero']) await turnOf(tokenId);
    expect(await guardHp()).toEqual({ current: 11, max: 11, temp: 3 });
    expect((await heroNow()).hp).toMatchObject({ current: 20, temporary: 5 });
    expect((await said('gm')).filter((t) => t.includes(text))).toHaveLength(2);
    // With the round clock by hand the marks stay at 0, for the DM to end.
    expect((await rows()).map((r) => r.remainingRounds)).toEqual('effectClock' in rules ? [0, 0] : []);
  });

  it('only says so for a mark counted to 0 with the clock by hand, once the clock is back on auto: it may have recovered since', async () => {
    await automation({ effectClock: 'manual' });
    for (const tokenId of ['guard', 'hero']) await ask('breath.out', { tokenId });
    for (let i = 0; i < 3; i++) for (const tokenId of ['guard', 'hero']) await turnOf(tokenId);
    expect((await rows()).map((r) => r.remainingRounds)).toEqual([0, 0]);
    await automation({});
    for (const who of WHO) heard[who] = [];
    await turnOf('crate');
    expect(await guardHp()).toEqual({ current: 11, max: 11, temp: 3 });
    expect((await heroNow()).hp).toMatchObject({ current: 20, temporary: 5 });
    expect((await said('gm')).filter((t) => t.includes('The DM sets it to 0'))).toHaveLength(2);
    expect(await rows()).toEqual([]);
  });

  it('breathes again as the DM ends the effect, which its player may not', async () => {
    const { id } = await ask('breath.out', { tokenId: 'hero' });
    expect(await ask('effect.end', { id }, 'alice')).toMatchObject({ ok: false });
    expect(await ask('effect.end', { id })).toMatchObject({ ok: true });
    for (let i = 0; i < 3; i++) await turnOf('hero');
    expect((await heroNow()).hp.current).toBe(20);
  });

  it('is only said once time passes outside a fight', async () => {
    await ask('breath.out', { tokenId: 'hero' });
    await passTime(getSocketInstance(), campaignId, { minutes: 1 });
    expect((await heroNow()).hp.current).toBe(20);
    expect(await said('gm')).toEqual([expect.stringContaining('the last round is over')]);
    expect(await rows()).toEqual([]);
  });
});

describe('who may mark, and what', () => {
  it('refuses a player, by the event and by an effect dressed up as the mark', async () => {
    expect(await ask('breath.out', { tokenId: 'guard' }, 'alice')).toMatchObject({ ok: false });
    const effect = { name: 'Out of breath', source: { kind: 'condition', name: 'Suffocating' }, modifiers: [], duration: { rounds: 1 }, suffocating: true };
    // An effect of that name is hers to put on, as any is in auto; it only runs out.
    expect(await ask('effect.apply', { targets: [{ tokenId: 'guard' }, { characterId: heroId }], effect, sourceCharacterId: heroId }, 'alice')).toMatchObject({ ok: true });
    expect((await rows()).map((r) => r.effect)).toEqual([expect.not.objectContaining({ suffocating: true }), expect.not.objectContaining({ suffocating: true })]);
    for (let i = 0; i < 2; i++) for (const tokenId of ['guard', 'hero']) await turnOf(tokenId);
    expect(await rows()).toEqual([]);
    expect([(await guardHp())!.current, (await heroNow()).hp.current]).toEqual([11, 20]);
  });

  it('refuses a second mark, a creature with no Constitution and a token that is not there', async () => {
    await ask('breath.out', { tokenId: 'guard' });
    expect(await ask('breath.out', { tokenId: 'guard' })).toMatchObject({ ok: false, error: expect.stringContaining('already') });
    expect(await ask('breath.out', { tokenId: 'crate' })).toMatchObject({ ok: false, error: expect.stringContaining('No Constitution') });
    expect(await ask('breath.out', { tokenId: 'nobody' })).toMatchObject({ ok: false, error: 'Token not found' });
    expect(await rows()).toHaveLength(1);
  });

  it('hides the mark of a character on a hidden token', async () => {
    await place({ hero: { visible: false } });
    expect(await ask('breath.out', { tokenId: 'hero' })).toMatchObject({ ok: true, hidden: true });
    await turnOf('hero');
    expect(await said('alice')).toEqual([]);
  });
});
