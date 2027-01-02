// Added for Mistwarden on 2027-01-02.
/**
 * The DM's small helpers, end to end: the regional effects of a lair (services/regionalEffects.ts), weather and hoards that are
 * rolled and kept only once the DM says so, one fact of a stat block for the players (services/sharedFacts.ts), and an
 * opportunity attack on a creature that changes its height on the way.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */
import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { createWsTestServer, type WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { opportunityAttacksAfterMove } from '../../services/reactions';
import type { RegionalLair } from '../../services/regionalEffects';
import type { FactOffered } from '../../services/sharedFacts';
import type { Hoard } from '../../services/hoards';
import { readTokens, toJson } from '../../utils/prisma-json';
import { clearState, getState, setState, type CombatantEntry } from '../initiativeState';

jest.setTimeout(60000);

const runId = randomUUID().slice(0, 8);
const app = createTestApp();
let server: WsTestServer;
let gm: ClientSocket, player: ClientSocket;
let gmId: string, playerId: string, campaignId: string, mapId: string, charId: string;
const agents = { gm: request.agent(app), player: request.agent(app) };
const heard = { gm: [] as Array<[string, unknown]>, player: [] as Array<[string, unknown]> };

const REGIONAL = [{ name: 'Sour wells', description: 'Wells within 1 mile turn sour. If the wyrm dies, they clear over 1d10 days.' }, { name: 'Creeping fog', description: 'Each dawn there is a 99% chance of fog.' }];
const LAIR = [{ name: 'Soot', description: 'Soot falls.' }];
const block = (extra: object = {}) => ({ ac: 17, speed: '30 ft.', abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, damageResistances: 'fire', traits: [{ name: 'Secret Weakness', description: 'The wyrm fears mirrors.' }, { name: 'Amphibious', description: 'The wyrm breathes water.' }], ...extra });
const base = { imageUrl: '', size: { width: 1, height: 1 }, rotation: 0, metadata: {}, visible: true, layer: 'token', conditions: [] as string[], showHpBar: false, type: 'npc', disposition: 'hostile', controlledBy: null as string | null, characterId: null as string | null };
const tokens = () => [
  { ...base, id: 'wyrm', name: 'Wyrm', position: { x: 5, y: 5 }, hp: { current: 9, max: 40, temp: 0 }, statBlock: block({ lairActions: LAIR, regionalEffects: REGIONAL }) },
  { ...base, id: 'ogre', name: 'Ogre', position: { x: 12, y: 12 }, hp: { current: 30, max: 30, temp: 0 }, statBlock: block() },
  { ...base, id: 'brann', name: 'Brann', position: { x: 1, y: 1 }, type: 'player', disposition: 'friendly', controlledBy: playerId, characterId: charId, hp: null },
];
const place = (changes: Record<string, object> = {}) => prisma.map.update({ where: { id: mapId }, data: { weather: undefined, sceneConditions: toJson([]), tokens: toJson(tokens().map((t) => ({ ...t, ...changes[t.id] }))) } });
type Answer = { ok: boolean; error?: string; lairs?: RegionalLair[]; total?: number; words?: string; happens?: boolean; facts?: FactOffered[] };
const call = (event: string, payload: unknown, who = gm) => who.timeout(10000).emitWithAck(event, payload) as Promise<Answer>;
const until = async <T>(read: () => T | undefined | false, what: string): Promise<T> => {
  for (let i = 0; i < 100; i++) {
    const got = read();
    if (got) return got;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`timed out waiting for ${what}`);
};
/** What was sent before this public roll has arrived. */
async function settle(): Promise<void> {
  const label = randomUUID();
  await call('dice.roll', { expression: '1d1', label });
  for (const who of ['gm', 'player'] as const) await until(() => heard[who].some(([e, p]) => e === 'dice.rolled' && (p as { label?: string }).label === label), 'the barrier');
}
const combatant = (tokenId: string, initiative: number): CombatantEntry => ({ tokenId, mapId, name: tokenId, imageUrl: '', initiative, hp: null, type: tokenId === 'brann' ? 'player' : 'npc', disposition: null, characterId: tokenId === 'brann' ? charId : null });

beforeAll(async () => {
  const emails = { gm: `helpers-gm-${runId}@test.mistwarden.local`, player: `helpers-player-${runId}@test.mistwarden.local` };
  gmId = (await createTestUser({ email: emails.gm, displayName: 'Helpers gm' })).id;
  playerId = (await createTestUser({ email: emails.player, displayName: 'Helpers player' })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Helpers ${runId}`, ownerId: gmId, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
  charId = (await prisma.character.create({ data: { userId: playerId, campaignId, name: 'Brann', gameSystem: 'FIFTH_EDITION', data: toJson({ characterName: 'Brann', class: 'Fighter', level: 1, race: 'Human', proficiencyBonus: 2, stats: Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((a) => [a, { score: 10, modifier: 0 }])), hp: { maximum: 20, current: 20, temporary: 0 } }) } })).id;
  await prisma.campaignMembership.createMany({ data: [{ userId: gmId, campaignId, role: 'GM', characterIds: [] }, { userId: playerId, campaignId, role: 'PLAYER', characterIds: [charId] }] });
  mapId = (await prisma.map.create({ data: { campaignId, name: 'Hall', imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none', width: 20, height: 20, gridSize: 50, fogEnabled: false, annotations: [], tokens: toJson(tokens()) } })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
  gm.onAny((event: string, payload: unknown) => { heard.gm.push([event, payload]); });
  player.onAny((event: string, payload: unknown) => { heard.player.push([event, payload]); });
  for (const who of ['gm', 'player'] as const) await agents[who].post('/api/auth/login').send({ email: emails[who], password: TEST_PASSWORD }).expect(200);
});

afterAll(async () => {
  gm?.disconnect();
  player?.disconnect();
  await server?.close();
  clearState(campaignId);
  await prisma.itemTemplate.deleteMany({ where: { campaignId } });
  await prisma.creatureTemplate.deleteMany({ where: { campaignId } });
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId] } } });
});

beforeEach(async () => {
  clearState(campaignId);
  await place();
  await settle();
  heard.gm.length = 0;
  heard.player.length = 0;
});

describe('the regional effects of a lair', () => {
  const mark = (inLair = true, tokenId = 'wyrm') => call('initiative.lair.set', { tokenId, inLair, mapId });

  it('are the DM\'s where the scene is marked as the lair, outside a fight too', async () => {
    expect(await call('lair.regional.get', { mapId })).toEqual({ ok: true, lairs: [] });
    expect(await mark()).toEqual({ ok: true });
    const { lairs } = await call('lair.regional.get', { mapId });
    expect(lairs).toMatchObject([{ tokenId: 'wyrm', name: 'Wyrm', gone: false, effects: [{ name: 'Sour wells', rolls: [{ expression: '1d10', words: '1d10 days' }] }, { name: 'Creeping fog', rolls: [{ chance: 99 }] }] }]);
    await until(() => heard.gm.some(([e, p]) => e === 'lair.regional' && (p as { lairs: unknown[] }).lairs.length === 1), 'the effects');
    expect(await mark(false)).toEqual({ ok: true });
    expect(await call('lair.regional.get', { mapId })).toEqual({ ok: true, lairs: [] });
    await settle();
    expect(heard.player.map(([e]) => e).filter((e) => e !== 'dice.rolled')).toEqual([]);
  });

  it('are refused for a creature without any, and to a player', async () => {
    expect(await mark(true, 'ogre')).toMatchObject({ ok: false, error: 'Its stat block has no lair actions or regional effects' });
    expect(await mark(true, 'brann')).toMatchObject({ ok: false });
    for (const [event, payload] of [['lair.regional.get', { mapId }], ['lair.regional.roll', { mapId, tokenId: 'wyrm', effect: 0, roll: 0 }]] as const) expect(await call(event, payload, player)).toMatchObject({ ok: false });
  });

  it('are rolled in secret, and a chance says whether it came up', async () => {
    await mark();
    const days = await call('lair.regional.roll', { mapId, tokenId: 'wyrm', effect: 0, roll: 0 });
    expect(days).toMatchObject({ ok: true, words: '1d10 days' });
    expect(days).not.toHaveProperty('happens');
    const fog = await call('lair.regional.roll', { mapId, tokenId: 'wyrm', effect: 1, roll: 0 });
    expect(fog.happens).toBe(fog.total! <= 99);
    expect(await call('lair.regional.roll', { mapId, tokenId: 'wyrm', effect: 1, roll: 4 })).toMatchObject({ ok: false });
    await settle();
    expect(JSON.stringify(heard.player)).not.toMatch(/Sour wells|Creeping fog|Wyrm/);
  });

  it('bring the lair actions into the next fight by themselves, and stay once it is over', async () => {
    await mark();
    setState(campaignId, { active: false, round: 0, currentTokenId: null, combatants: [combatant('brann', 15), combatant('wyrm', 10), combatant('ogre', 5)] });
    expect(await call('initiative.start', {})).toEqual({ ok: true });
    expect(getState(campaignId).lairs).toEqual({ wyrm: {} });
    gm.emit('initiative.end');
    await settle();
    expect((await call('lair.regional.get', { mapId })).lairs).toHaveLength(1);
  });
});

describe('random weather', () => {
  const roll = (who: 'gm' | 'player', body: object) => agents[who].post(`/api/campaigns/${campaignId}/maps/${mapId}/weather/roll`).send(body);

  it('is a proposal the DM keeps with the scene\'s own route', async () => {
    const { body } = await roll('gm', { climate: 'arctic', season: 'Winter' }).expect(200);
    expect((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).weather).toBeNull();
    await agents.gm.put(`/api/campaigns/${campaignId}/maps/${mapId}`).send({ weather: body.weather, sceneConditions: body.sceneConditions }).expect(200);
    const stored = await prisma.map.findUniqueOrThrow({ where: { id: mapId } });
    expect(stored.weather).toEqual(body.weather);
    expect((stored.sceneConditions as Array<{ id: string }>).map((c) => c.id)).toEqual(body.sceneConditions.map((c: { id: string }) => c.id));
    await prisma.$executeRaw`UPDATE "Map" SET "weather" = NULL WHERE "id" = ${mapId}`;
  });

  it('is refused for a climate nobody knows, and to a player', async () => {
    await roll('gm', { climate: 'moon', season: 'Winter' }).expect(400);
    await roll('player', { climate: 'arctic', season: 'Winter' }).expect(403);
  });
});

describe('a hoard', () => {
  const roll = (challengeRating: unknown, who: 'gm' | 'player' = 'gm') => agents[who].post(`/api/campaigns/${campaignId}/loot/hoard`).send({ challengeRating });

  it('has magic items of the campaign\'s library, no cursed one and no family, and goes to a character as loot', async () => {
    await prisma.itemTemplate.createMany({ data: ['common', 'uncommon', 'rare', 'very rare', 'legendary'].map((rarity) => ({ campaignId, createdById: gmId, name: `Test ${rarity} ${runId}`, kind: 'wondrous', rarity, source: 'custom' })) });
    for (const challengeRating of ['1/4', 5, 12, 17, 24]) {
      const hoard: Hoard = (await roll(challengeRating).expect(200)).body;
      expect(Object.values(hoard.coins).every((n) => Number.isInteger(n) && n! > 0)).toBe(true);
      expect(hoard.missing).toEqual([]);
      for (const item of hoard.items) expect(item.kind === 'magic' ? !!item.itemId && !!item.rarity : item.value! > 0).toBe(true);
      const items = hoard.items.map(({ itemId, name, quantity, value }) => (itemId ? { itemId, quantity } : { name, quantity, value }));
      const given = await agents.gm.post(`/api/campaigns/${campaignId}/loot/give`).send({ requestId: randomUUID(), gives: [{ characterId: charId, coins: hoard.coins, items }] });
      expect([given.status, given.body.message]).toEqual([200, 'Given']);
    }
    const sheet = (await prisma.character.findUniqueOrThrow({ where: { id: charId } })).data as { currency: { gp: number }; inventory: unknown[] };
    expect(sheet.currency.gp).toBeGreaterThan(0);
    expect(sheet.inventory.length).toBeGreaterThan(5);
  });

  it('leaves out the campaign\'s own version of a cursed item, whatever it is called', async () => {
    const cursed = await prisma.itemTemplate.create({ data: { name: 'Demon Armor', kind: 'wondrous', rarity: 'very rare', source: `test ${runId}` } });
    try {
      await prisma.itemTemplate.deleteMany({ where: { campaignId } });
      await prisma.itemTemplate.createMany({ data: ['common', 'uncommon', 'rare', 'legendary'].map((rarity) => ({ campaignId, createdById: gmId, name: `Plain ${rarity} ${runId}`, kind: 'wondrous', rarity, source: 'custom' })) });
      const own = await prisma.itemTemplate.create({ data: { campaignId, createdById: gmId, baseItemId: cursed.id, name: `Gate plate ${runId}`, kind: 'wondrous', rarity: 'very rare', source: 'custom' } });
      const found = new Set<string>();
      for (let i = 0; i < 25; i++) for (const item of ((await roll(24).expect(200)).body as Hoard).items) if (item.itemId) found.add(item.itemId);
      expect(found.size).toBeGreaterThan(1);
      expect(found.has(own.id)).toBe(false);
    } finally {
      await prisma.itemTemplate.deleteMany({ where: { campaignId } });
      await prisma.itemTemplate.delete({ where: { id: cursed.id } });
    }
  });

  it('is the DM\'s alone, and only for a challenge rating there is', async () => {
    await roll(5, 'player').expect(403);
    for (const wrong of ['1/3', 31, -1, 'x', undefined]) await roll(wrong).expect(400);
  });
});

describe('one fact of a stat block', () => {
  const share = (fact: object, shared = true, tokenId = 'wyrm') => call('token.fact.share', { mapId, tokenId, fact, shared });
  /** The creature as the player's last map has it. */
  const seen = () => heard.player.flatMap(([e, p]) => (e === 'map.changed' ? [(p as { mapData: { tokens: Array<Record<string, unknown>> } }).mapData.tokens] : [])).at(-1)?.find((t) => t.id === 'wyrm');

  it('reaches the players alone in words, and is taken back', async () => {
    const offered = (await call('token.facts.get', { mapId, tokenId: 'wyrm' })).facts!;
    expect(offered.map((f) => [f.fact.kind, f.text, f.shared])).toEqual([['ac', '17', false], ['hp', 'Near death', false], ['resistance', 'fire', false], ['trait', 'Secret Weakness', false], ['trait', 'Amphibious', false]]);
    expect((await share({ kind: 'ac' })).facts!.find((f) => f.fact.kind === 'ac')!.shared).toBe(true);
    await until(() => seen()?.facts, 'the fact');
    expect(seen()!.facts).toEqual([{ kind: 'ac', text: '17' }]);
    await share({ kind: 'trait', name: 'Amphibious' });
    await until(() => (seen()?.facts as unknown[] | undefined)?.length === 2, 'the trait');
    expect(JSON.stringify(heard.player)).not.toMatch(/Secret Weakness|breathes water|sharedFacts|Near death/);
    await share({ kind: 'ac' }, false);
    await share({ kind: 'trait', name: 'Amphibious' }, false);
    await until(() => seen() && !seen()!.facts, 'the facts gone');
  });

  it('follows the hit points as a word, never the number', async () => {
    await share({ kind: 'hp' });
    await until(() => seen()?.facts, 'the word');
    expect(seen()!.facts).toEqual([{ kind: 'hp', text: 'Near death' }]);
    expect(seen()).not.toHaveProperty('hp');
    await call('token.damage', { mapId, tokenId: 'wyrm', parts: [{ amount: 40 }] });
    await until(() => JSON.stringify(seen()?.facts).includes('Down'), 'the next word');
  });

  it('goes with the stat block it was of, by an edit as by a link to another creature, and stays through any other edit', async () => {
    const put = (body: object) => agents.gm.put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/wyrm`).send(body).expect(200);
    const kept = async () => readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).find((t) => t.id === 'wyrm')!.sharedFacts;
    const own = block({ lairActions: LAIR, regionalEffects: REGIONAL });
    await share({ kind: 'ac' });
    await put({ name: 'Old wyrm' });
    await put({ statBlock: own });
    expect(await kept()).toEqual([{ kind: 'ac' }]);
    await put({ statBlock: { ...own, ac: 12 } });
    expect(await kept()).toBeUndefined();
    await until(() => seen() && !seen()!.facts, 'the fact gone');
    await share({ kind: 'ac' });
    const other = await prisma.creatureTemplate.create({ data: { campaignId, name: `Newt ${runId}`, creatureType: 'Tiny beast', challengeRating: '0', statBlock: toJson({ ac: 9, hpMax: 2 }) } });
    await put({ creatureTemplateId: other.id });
    expect(await kept()).toBeUndefined();
    await until(() => seen() && !seen()!.facts, 'the fact gone again');
  });

  it('is only of what the creature has, and only the DM\'s to share', async () => {
    expect(await share({ kind: 'resistance', what: 'cold' })).toEqual({ ok: false, error: 'The creature has nothing of that kind' });
    expect(await share({ kind: 'trait', name: 'Flyby' })).toMatchObject({ ok: false });
    expect(await share({ kind: 'ac' }, true, 'brann')).toMatchObject({ ok: false });
    expect(await call('token.fact.share', { mapId, tokenId: 'wyrm', fact: { kind: 'ac' }, shared: true }, player)).toMatchObject({ ok: false });
    expect(await call('token.facts.get', { mapId, tokenId: 'wyrm' }, player)).toMatchObject({ ok: false });
    await settle();
    expect(readTokens((await prisma.map.findUniqueOrThrow({ where: { id: mapId } })).tokens).every((t) => !t.sharedFacts)).toBe(true);
  });

  it('tells nothing of a hidden or an obscured creature', async () => {
    for (const more of [{ visible: false }, { obscured: true }]) {
      await place({ wyrm: more });
      await share({ kind: 'ac' });
      await settle();
      expect(JSON.stringify(heard.player)).not.toMatch(/"facts"|"17"/);
    }
  });
});

describe('an opportunity attack on a creature that climbs on its way', () => {
  const path = [{ x: 4, y: 4 }, { x: 5, y: 4 }, { x: 6, y: 4 }, { x: 7, y: 4 }];
  const past = async (high: number) => {
    await place({ ogre: { position: { x: 5, y: 5 } }, wyrm: { position: { x: 15, y: 15 } }, brann: { position: { x: 7, y: 4 }, elevation: high } });
    setState(campaignId, { active: true, round: 1, currentTokenId: 'brann', combatants: [combatant('brann', 15), combatant('ogre', 5)] });
    return opportunityAttacksAfterMove(server.io, { campaignId, mapId, tokenId: 'brann', from: { x: 3, y: 4 }, to: { x: 7, y: 4 }, fromElevation: 0, path, kind: 'move' });
  };

  it('comes where its way leads through the reach, though both its ends lie outside', async () => {
    expect(await past(5)).toBe(1);
  });

  it('does not come where it is above the reach by the time it passes', async () => {
    expect(await past(40)).toBe(0);
  });
});
