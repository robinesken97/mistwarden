// Added for Mistwarden on 2026-12-22.
/**
 * A roll, or a line in the chat, made for a creature whose sheet not every member reads names it to nobody who may not
 * know it: whichever field of the roll says whose it is (services/dice.ts), and for a line by the sheet it is said for
 * (services/chat.ts). A creature with a token no player is sent does nothing the players hear of; one with no token at
 * all acts in the open as "Unknown creature". A player's own character is named as before, and the GM reads everything
 * under the sheet's name. The last table holds every kind of roll against every reader: live, the history and the AI
 * summary must say the same.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { toJson } from '../../utils/prisma-json';
import { visibleLog } from '../../services/playerAi';
import * as effects from '../../services/effects';
import { RateLimiter } from '../shared';
import { rollForMember } from '../../services/dice';

jest.setTimeout(60000);

const app = createTestApp();
const runId = randomUUID().slice(0, 8);
const email = (name: string) => `creaturenames-${name}-${runId}@test.mistwarden.local`;
const NPC = 'Orvane Thistle';
const UNKNOWN = 'Unknown creature';
/** What tells who the NPC is, or what it can do: its name and its features'. */
const TELLS = /Orvane|Thistle|Quorble/;
/** An NPC sheet of the GM's from before the mark (Character.npc null), an NPC a player owns, and an NPC sheet named as a common creature. */
const UNMARKED = 'Sable Fenwick';
const COMPANION = 'Rook Ashdown';

type Who = 'gm' | 'alice' | 'bob';
const WHO = ['gm', 'alice', 'bob'] as const;
type Roll = { id: string; characterName: string | null; purpose: string | null; label: string | null; secret: boolean; attackRollId?: string };
type Line = { id: string; content: string; type: string; metadata?: unknown };

let server: WsTestServer;
let campaignId: string, mapId: string, otherMapId: string, npcId: string, pcId: string, unmarkedId: string, companionId: string, goblinId: string;
const ids = {} as Record<Who, string>;
const sockets = {} as Record<Who, ClientSocket>;
const agents = {} as Record<Who, ReturnType<typeof request.agent>>;
const heard: Record<Who, Array<[string, unknown]>> = { gm: [], alice: [], bob: [] };

const sheet = (name: string) => ({
  characterName: name, class: 'Fighter', level: 3, race: 'Human', proficiencyBonus: 2,
  stats: Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((a) => [a, { score: 10, modifier: 0 }])),
  hp: { maximum: 20, current: 20, temporary: 0 },
  featuresAndTraits: [
    { name: 'Quorble Chance', description: '', uses: { max: 9, used: 0, recharge: 'long' }, reroll: { type: 'extraD20', on: ['attack', 'check', 'save'] } },
    { name: 'Quorble Again', description: '', uses: { max: 9, used: 0, recharge: 'long' }, die: { do: 'reroll', on: ['save'], whose: 'own' } },
    { name: 'Quorble Twenty', description: '', uses: { max: 9, used: 0, recharge: 'long' }, die: { do: 'set20', on: ['check'], whose: 'own' } },
    { name: 'Quorble Edge', description: '', uses: { max: 9, used: 0, recharge: 'long' }, die: { do: 'add', on: ['check'], die: 6, whose: 'own' } },
  ],
  foretoldRolls: [17, 17, 17, 17, 17, 17],
  grantedDice: Array.from({ length: 6 }, () => ({ die: 6, from: 'Lia', featureName: 'Quorble Song' })),
});
const token = (over: Record<string, unknown> = {}) => ({
  imageUrl: '', size: { width: 1, height: 1 }, rotation: 0, metadata: {}, visible: true, layer: 'token', conditions: [], showHpBar: false,
  controlledBy: null, characterId: null, position: { x: 1, y: 1 }, hp: null, type: 'npc', ...over,
});
const warden = (over: Record<string, unknown> = {}) => token({ id: 'npc', name: 'Warden', characterId: npcId, ...over });
const place = async (tokens: unknown[], onOther: unknown[] = []) => {
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens) } });
  await prisma.map.update({ where: { id: otherMapId }, data: { tokens: toJson(onOther) } });
};

const ask = (who: Who, event: string, data: object) => sockets[who].timeout(10000).emitWithAck(event, data) as Promise<{ ok: boolean; id: string; error?: string }>;
/** Ends when a public roll made last has reached every socket, so all that came before it has too. */
const barrier = async () => {
  const label = `barrier ${randomUUID()}`;
  await ask('gm', 'dice.roll', { expression: '1d4', label });
  for (const who of WHO) {
    for (let i = 0; i < 200 && !heard[who].some(([, p]) => (p as { label?: string }).label === label); i += 1) await new Promise((r) => setTimeout(r, 25));
    heard[who] = heard[who].filter(([, p]) => !String((p as { label?: string }).label).startsWith('barrier'));
  }
};
const live = <T>(who: Who, id: string) => heard[who].filter(([e, p]) => /^(dice\.rolled|chat\.message)/.test(e) && (p as { id?: string }).id === id).map(([, p]) => p as T);
const rollsOf = async (who: Who, id: string) => ((await agents[who].get(`/api/campaigns/${campaignId}/dice-rolls?limit=100`).expect(200)).body as { rolls: Roll[] }).rolls.filter((r) => r.id === id);
const linesOf = async (who: Who, id: string) => ((await agents[who].get(`/api/campaigns/${campaignId}/messages?limit=100`).expect(200)).body as { messages: Line[] }).messages.filter((m) => m.id === id);

beforeAll(async () => {
  for (const who of WHO) ids[who] = (await createTestUser({ email: email(who), displayName: `Names ${who}` })).id;
  campaignId = (await prisma.campaign.create({ data: { name: `Names ${runId}`, ownerId: ids.gm, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
  npcId = (await prisma.character.create({ data: { userId: ids.gm, campaignId, name: NPC, npc: true, gameSystem: 'FIFTH_EDITION', data: toJson(sheet(NPC)) } })).id;
  pcId = (await prisma.character.create({ data: { userId: ids.alice, campaignId, name: 'Aldra', gameSystem: 'FIFTH_EDITION', data: toJson(sheet('Aldra')) } })).id;
  const npcSheet = async (owner: Who, name: string, npc: true | null) => (await prisma.character.create({ data: { userId: ids[owner], campaignId, name, npc, gameSystem: 'FIFTH_EDITION', data: toJson(sheet(name)) } })).id;
  unmarkedId = await npcSheet('gm', UNMARKED, null);
  companionId = await npcSheet('alice', COMPANION, true);
  goblinId = await npcSheet('gm', 'Goblin', true);
  await prisma.campaignMembership.createMany({
    data: [
      { userId: ids.gm, campaignId, role: 'GM', characterIds: [npcId, unmarkedId, goblinId] },
      { userId: ids.alice, campaignId, role: 'PLAYER', characterIds: [pcId, companionId] },
      { userId: ids.bob, campaignId, role: 'PLAYER', characterIds: [] },
    ],
  });
  const map = (name: string) => prisma.map.create({ data: { campaignId, name, imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none', width: 10, height: 10, gridSize: 50, annotations: [], tokens: [] } });
  mapId = (await map('Hall')).id;
  otherMapId = (await map('Prepared')).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  server = await createWsTestServer();
  for (const who of WHO) {
    agents[who] = request.agent(app);
    expect((await agents[who].post('/api/auth/login').send({ email: email(who), password: TEST_PASSWORD })).status).toBe(200);
    sockets[who] = await server.connectAndAuth(await server.loginAs(ids[who]), campaignId);
    sockets[who].onAny((event: string, payload: unknown) => heard[who].push([event, payload]));
  }
});
beforeEach(() => {
  // A case rolls faster than any table: the dice ceiling (socketCeilings.integration.test.ts) is not what is tested here.
  jest.spyOn(RateLimiter.prototype, 'checkAll').mockReturnValue(true);
  for (const who of WHO) heard[who] = [];
});
afterAll(async () => {
  for (const s of Object.values(sockets)) s.disconnect();
  await server?.close();
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: Object.values(ids) } } });
});

/** Each field that alone says whose the roll is, for character `id`. */
const KINDS: Array<[string, (id: string) => object]> = [
  ['the character it is made for', (id) => ({ characterId: id })],
  ['a foretold d20', (id) => ({ foretold: { characterId: id, value: 17 } })],
  ['an extra d20', (id) => ({ extraD20: { characterId: id, featureIndex: 0, featureName: 'Quorble Chance' } })],
  ['a reroll', (id) => ({ kind: 'save', dieAction: { characterId: id, featureIndex: 1, featureName: 'Quorble Again' } })],
  ['a d20 that counts as 20', (id) => ({ dieAction: { characterId: id, featureIndex: 2, featureName: 'Quorble Twenty' } })],
  ['a feature\'s own die', (id) => ({ dieAction: { characterId: id, featureIndex: 3, featureName: 'Quorble Edge' } })],
  ['a granted die', (id) => ({ grantedDie: { characterId: id, index: 0, die: 6, from: 'Lia', featureName: 'Quorble Song' } })],
];
const roll = async (who: Who, name: string, data: object) => {
  const made = await ask(who, 'dice.roll', { expression: '1d20', kind: 'check', characterName: name, purpose: `${name} Athletics`, label: `${name} Athletics`, ...data });
  expect(made).toMatchObject({ ok: true });
  await barrier();
  return made.id;
};

describe.each<[string, (id: string) => object]>([...KINDS, ['its sheet', (id) => ({ sheetId: id })], ['its name alone', () => ({})]])('a GM\'s roll for a creature, known by %s', (_kind, fields) => {
  it('names the creature by its token to the players, live, in the history and in the AI summary', async () => {
    await place([warden()]);
    const from = new Date();
    const id = await roll('gm', NPC, fields(npcId));
    expect(live<Roll>('gm', id)).toMatchObject([{ characterName: NPC, purpose: expect.stringContaining(`${NPC} Athletics`), label: `${NPC} Athletics` }]);
    expect(await rollsOf('gm', id)).toMatchObject([{ characterName: NPC, purpose: expect.stringContaining(`${NPC} Athletics`), label: `${NPC} Athletics` }]);
    for (const who of ['alice', 'bob'] as const) {
      expect(live<Roll>(who, id)).toMatchObject([{ characterName: 'Warden', secret: false }]);
      expect(await rollsOf(who, id)).toMatchObject([{ characterName: 'Warden', secret: false }]);
      expect(JSON.stringify([live(who, id), await rollsOf(who, id)])).not.toMatch(TELLS);
      expect(await visibleLog(campaignId, ids[who], false, from, new Date())).not.toMatch(TELLS);
    }
  });

  it('is the GMs\' alone where no player is sent its token, unless the GM says otherwise', async () => {
    await place([], [warden()]);
    const kept = await roll('gm', NPC, fields(npcId));
    expect(live<Roll>('gm', kept)).toMatchObject([{ characterName: NPC, secret: true }]);
    for (const who of ['alice', 'bob'] as const) expect([live(who, kept), await rollsOf(who, kept)]).toEqual([[], []]);
    const open = await roll('gm', NPC, { ...fields(npcId), secret: false });
    for (const who of ['alice', 'bob'] as const) {
      expect(live<Roll>(who, open)).toMatchObject([{ characterName: UNKNOWN }]);
      expect(await rollsOf(who, open)).toMatchObject([{ characterName: UNKNOWN }]);
      expect(JSON.stringify([live(who, open), await rollsOf(who, open)])).not.toMatch(TELLS);
    }
  });
});

it.each(KINDS)('a player\'s own roll keeps its name, known by %s', async (_kind, fields) => {
  await place([]);
  const id = await roll('alice', 'Aldra', fields(pcId));
  for (const who of WHO) {
    expect(live<Roll>(who, id)).toMatchObject([{ characterName: 'Aldra', purpose: expect.stringContaining('Aldra Athletics'), secret: false }]);
    expect(await rollsOf(who, id)).toMatchObject([{ characterName: 'Aldra', purpose: expect.stringContaining('Aldra Athletics') }]);
  }
});

describe('a name alone, from the GM\'s client', () => {
  it('is kept where a token bears it that the table may not name, and stays the GM\'s own word otherwise', async () => {
    await place([token({ id: 'veiled', name: 'Vashti Moor', nameHidden: true })], [token({ id: 'later', name: 'Karn Ebb' })]);
    for (const name of ['Vashti Moor', 'Karn Ebb', 'vashti moor', 'KARN EBB']) {
      const id = await roll('gm', name, {});
      expect(live<Roll>('gm', id)).toMatchObject([{ characterName: UNKNOWN, realName: name }]);
      for (const who of ['alice', 'bob'] as const) {
        expect(live<Roll>(who, id)).toMatchObject([{ characterName: UNKNOWN }]);
        expect(JSON.stringify([live(who, id), await rollsOf(who, id)])).not.toContain(name);
      }
    }
    const free = await roll('gm', 'The innkeeper', {});
    expect(live<Roll>('alice', free)).toMatchObject([{ characterName: 'The innkeeper' }]);
    const pc = await roll('gm', 'Aldra', {});
    expect(live<Roll>('alice', pc)).toMatchObject([{ characterName: 'Aldra' }]);
  });
});

it('links the damage of an attack whose d20 was foretold (#518), and names the creature in neither', async () => {
  await place([warden()]);
  const attack = await roll('gm', NPC, { kind: 'attack', foretold: { characterId: npcId, value: 17 } });
  const damage = await roll('gm', NPC, { kind: 'damage', expression: '1d8', characterId: npcId, attackRollId: attack });
  for (const who of WHO) {
    expect(live<Roll>(who, damage)).toMatchObject([{ attackRollId: attack }]);
    expect(await rollsOf(who, damage)).toMatchObject([{ attackRollId: attack }]);
  }
  expect(JSON.stringify([live('bob', damage), await rollsOf('bob', damage)])).not.toMatch(TELLS);
});

it('a roll for a token out of a player\'s sight names it in the history no more than live', async () => {
  // Bob's own token stands west of a wall, the Warden east of it.
  await place([token({ id: 'b', name: 'Brannoc', controlledBy: ids.bob, type: 'player', position: { x: 1, y: 1 } }), warden({ position: { x: 8, y: 1 } })]);
  await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: true, globalIllumination: true, wallSegments: toJson([{ id: 'w', x1: 250, y1: 0, x2: 250, y2: 500, type: 'wall' }]) } });
  const id = await roll('gm', NPC, { characterId: npcId, tokenId: 'npc', mapId, secret: false });
  await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: false, wallSegments: [] } });
  expect(live<Roll>('bob', id)).toMatchObject([{ characterName: UNKNOWN }]);
  expect(await rollsOf('bob', id)).toMatchObject([{ characterName: UNKNOWN }]);
});

describe('a GM\'s roll from a sheet the players read as "Unknown creature"', () => {
  type Named = Roll & { realName?: string };
  const read = async (who: Who, id: string) => [live<Named>(who, id)[0], (await rollsOf(who, id))[0] as Named];

  it.each(['sheetId', 'characterId'])('carries the sheet\'s name for the GM alone, so it shows as hidden (by %s)', async (by) => {
    await place([]);
    const id = await roll('gm', NPC, { [by]: npcId });
    for (const copy of await read('gm', id)) expect(copy).toMatchObject({ characterName: NPC, realName: NPC });
    for (const who of ['alice', 'bob'] as const) {
      for (const copy of await read(who, id)) {
        expect(copy.characterName).toBe(UNKNOWN);
        expect(copy).not.toHaveProperty('realName');
        expect(JSON.stringify(copy)).not.toContain(NPC);
        expect(JSON.stringify(copy)).not.toContain('veiled');
      }
    }
  });

  it('carries none where one player is sent the token by name and the other is not', async () => {
    const own = (id: string, who: Who, x: number) => token({ id, name: id, controlledBy: ids[who], type: 'player', position: { x, y: 1 } });
    // A wall parts Bob from Alice and the Warden.
    await place([own('b', 'bob', 1), own('a', 'alice', 7), warden({ position: { x: 8, y: 1 } })]);
    await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: true, globalIllumination: true, wallSegments: toJson([{ id: 'w', x1: 250, y1: 0, x2: 250, y2: 500, type: 'wall' }]) } });
    const id = await roll('gm', NPC, { sheetId: npcId });
    const [alice, bob, gm] = [await read('alice', id), await read('bob', id), await read('gm', id)];
    await prisma.map.update({ where: { id: mapId }, data: { lightingEnabled: false, wallSegments: [] } });
    for (const copy of alice) expect(copy.characterName).toBe('Warden');
    for (const copy of bob) expect(copy.characterName).toBe(UNKNOWN);
    for (const copy of gm) expect(copy.realName ?? null).toBeNull();
  });

  it('carries none where the players read the token\'s own name beside the sheet\'s', async () => {
    await place([token({ id: 'g2', name: 'Goblin 2', characterId: goblinId })]);
    const id = await roll('gm', 'Goblin', { sheetId: goblinId });
    for (const copy of await read('alice', id)) expect(copy.characterName).toBe('Goblin 2');
    for (const copy of await read('gm', id)) expect(copy.realName ?? null).toBeNull();
  });

  it('carries none where the players read the same name', async () => {
    await place([]);
    const id = await roll('gm', 'Aldra', { sheetId: pcId });
    for (const who of WHO) for (const copy of await read(who, id)) expect(copy.realName ?? null).toBeNull();
  });
});

describe('a line in the chat said for a sheet', () => {
  const LINES = ['uses Spell Scroll (Fireball)', 'casts Fireball', 'uses Potion of Healing: healed 7', 'uses Lay on Hands: 5 HP'];
  const say = async (who: Who, line: string, context: object) => {
    const said = await ask(who, 'chat.message', { content: line, type: 'PLAYER', sheet: context });
    expect(said).toMatchObject({ ok: true });
    await barrier();
    return said.id;
  };
  const read = async (who: Who, id: string) => ({ live: live<Line>(who, id).map((l) => l.content), history: (await linesOf(who, id)).map((l) => l.content) });
  const both = (content: string) => ({ live: [content], history: [content] });
  const nothing = { live: [], history: [] };

  it.each(LINES)('goes to who is sent the creature, under its token\'s name: %s', async (line) => {
    await place([warden()]);
    const from = new Date();
    const id = await say('gm', line, { characterId: npcId });
    expect(await read('gm', id)).toEqual(both(`${NPC} ${line}`));
    for (const who of ['alice', 'bob'] as const) {
      expect(await read(who, id)).toEqual(both(`Warden ${line}`));
      const log = await visibleLog(campaignId, ids[who], false, from, new Date());
      expect(log).toContain(`Warden ${line}`);
      expect(log).not.toMatch(TELLS);
      expect((await linesOf(who, id))[0].metadata).toBeNull();
    }
    expect(await visibleLog(campaignId, ids.gm, true, from, new Date())).toContain(`${NPC} ${line}`);
  });

  it.each<[string, () => Promise<unknown>, () => object]>([
    ['from the roster, with its token on a map being prepared', () => place([], [warden()]), () => ({ characterId: npcId })],
    ['with its token on a map being prepared', () => place([], [warden()]), () => ({ characterId: npcId, tokenId: 'npc', mapId: otherMapId })],
    ['with its token hidden', () => place([warden({ visible: false })]), () => ({ characterId: npcId, tokenId: 'npc', mapId })],
    ['said in secret', () => place([warden()]), () => ({ characterId: npcId, tokenId: 'npc', mapId, secret: true })],
  ])('goes to the GM alone %s', async (_how, set, context) => {
    await set();
    const from = new Date();
    const id = await say('gm', LINES[0], context());
    expect(await read('gm', id)).toEqual(both(`${NPC} ${LINES[0]}`));
    for (const who of ['alice', 'bob'] as const) {
      expect(await read(who, id)).toEqual(nothing);
      expect(await visibleLog(campaignId, ids[who], false, from, new Date())).not.toContain('Fireball');
    }
  });

  it.each([['hidden', true], ['on a map being prepared', false]])('goes to the GM and its owner for a player\'s companion whose token is %s', async (_how, here) => {
    const wolf = token({ id: 'wolf', name: 'Grey Wolf', characterId: companionId, visible: !here });
    await place(here ? [wolf] : [], here ? [] : [wolf]);
    const id = await say('gm', LINES[1], { characterId: companionId });
    for (const who of ['gm', 'alice'] as const) expect(await read(who, id)).toEqual(both(`${COMPANION} ${LINES[1]}`));
    expect(await read('bob', id)).toEqual(nothing);
  });

  it('goes to everyone from a sheet with no token at all: as "Unknown creature", and by its name to who reads it', async () => {
    await place([]);
    const line = `${LINES[0]} on`;
    for (const [who, characterId, name] of [['gm', npcId, NPC], ['alice', companionId, COMPANION], ['gm', companionId, COMPANION]] as const) {
      const from = new Date();
      const id = await say(who, `${line} ${name}`, { characterId });
      for (const reader of WHO) {
        const as = reader === 'gm' || (reader === 'alice' && characterId === companionId) ? name : UNKNOWN;
        expect(await read(reader, id)).toEqual(both(`${as} ${line} ${as}`));
        expect(await visibleLog(campaignId, ids[reader], reader === 'gm', from, new Date())).toContain(`${as} ${line} ${as}`);
        expect(JSON.stringify((await linesOf(reader, id))[0].metadata)).not.toContain(name);
      }
    }
  });

  it('names a sheet of the GM\'s that was never marked an NPC\'s as before, and keeps it once it has a token', async () => {
    await place([]);
    const open = await say('gm', LINES[1], { characterId: unmarkedId });
    for (const who of WHO) expect(await read(who, open)).toEqual(both(`${UNMARKED} ${LINES[1]}`));
    await place([], [token({ id: 'later', name: 'Reeve', characterId: unmarkedId })]);
    const kept = await say('gm', LINES[1], { characterId: unmarkedId });
    for (const who of ['alice', 'bob'] as const) expect(await read(who, kept)).toEqual(nothing);
  });

  it('names a creature whose name is kept as the table knows it, and by its own name to the player who plays it', async () => {
    await place([warden({ nameHidden: true, controlledBy: ids.bob })]);
    const id = await say('gm', `${LINES[0]} on ${NPC}`, { characterId: npcId, tokenId: 'npc', mapId });
    expect(await read('alice', id)).toEqual(both(`${UNKNOWN} ${LINES[0]} on ${UNKNOWN}`));
    expect(await read('bob', id)).toEqual(both(`${NPC} ${LINES[0]} on ${NPC}`));
  });

  it('is public for a player\'s own character, from the player and from the GM', async () => {
    await place([]);
    for (const who of ['alice', 'gm'] as const) {
      const id = await say(who, LINES[1], { characterId: pcId });
      for (const reader of WHO) expect(await read(reader, id)).toEqual(both(`Aldra ${LINES[1]}`));
    }
  });

  it('is refused for a sheet its sender does not play', async () => {
    for (const characterId of [npcId, pcId, randomUUID()]) {
      expect(await ask('bob', 'chat.message', { content: LINES[1], type: 'PLAYER', sheet: { characterId } })).toMatchObject({ ok: false, error: 'Character not found' });
    }
  });
});

/**
 * Every kind of roll against every reader: what each of the GM, the player Alice and the player Bob is told of whose roll
 * it is, null for not told of the roll at all. A new kind of roll gets its row here.
 */
describe('live, in the history and in the AI summary a roll reads the same to each reader', () => {
  type Told = Record<Who, string | null | undefined>;
  const all = (name: string | undefined, gm = name): Told => ({ gm, alice: name, bob: name });
  const gmOnly = (gm: string): Told => ({ gm, alice: null, bob: null });
  const hers = (gm: string, bob: string): Told => ({ gm, alice: gm, bob });
  const goblin = (over: object = {}) => token({ id: 'goblin', name: 'Goblin', ...over });
  const wolf = (over: object = {}) => token({ id: 'wolf', name: 'Grey Wolf', characterId: companionId, ...over });
  const nowhere = () => place([]);

  it.each<[string, () => Promise<unknown>, Who, string | undefined, () => object, Told]>([
    ['the GM\'s with no name', nowhere, 'gm', undefined, () => ({}), all(undefined)],
    ['a player\'s with no name', nowhere, 'alice', undefined, () => ({}), all(undefined)],
    ['the GM\'s under a free name', nowhere, 'gm', 'The innkeeper', () => ({}), all('The innkeeper')],
    ['a player\'s own character', nowhere, 'alice', 'Aldra', () => ({ sheetId: pcId, characterId: pcId }), all('Aldra')],

    ['an NPC with no token, by its character', nowhere, 'gm', NPC, () => ({ characterId: npcId }), all(UNKNOWN, NPC)],
    ['an NPC with no token, by its sheet', nowhere, 'gm', NPC, () => ({ sheetId: npcId }), all(UNKNOWN, NPC)],
    ['an NPC with no token, by a foretold d20', nowhere, 'gm', NPC, () => ({ foretold: { characterId: npcId, value: 17 } }), all(UNKNOWN, NPC)],
    ['an NPC with no token, by its name', nowhere, 'gm', NPC, () => ({}), all(UNKNOWN, NPC)],
    ['an NPC with no token, in secret', nowhere, 'gm', NPC, () => ({ sheetId: npcId, secret: true }), gmOnly(NPC)],

    ['an NPC whose token players see, by its character', () => place([warden()]), 'gm', NPC, () => ({ characterId: npcId }), all('Warden', NPC)],
    ['an NPC whose token players see, by its token', () => place([warden()]), 'gm', NPC, () => ({ tokenId: 'npc', mapId }), all('Warden', NPC)],
    ['an NPC whose token players see, by its name', () => place([warden()]), 'gm', NPC, () => ({}), all('Warden', NPC)],
    ['an NPC seen as a shape', () => place([warden({ obscured: true })]), 'gm', NPC, () => ({ sheetId: npcId }), all(UNKNOWN, NPC)],
    ['an NPC a player plays', () => place([warden({ controlledBy: ids.alice })]), 'gm', NPC, () => ({ characterId: npcId }), hers(NPC, 'Warden')],
    ['an NPC a player plays, from the player', () => place([warden({ controlledBy: ids.alice })]), 'alice', NPC, () => ({ sheetId: npcId, tokenId: 'npc', mapId }), hers(NPC, 'Warden')],
    ['an NPC whose token is hidden', () => place([warden({ visible: false })]), 'gm', NPC, () => ({ foretold: { characterId: npcId, value: 17 } }), gmOnly(NPC)],
    ['an NPC whose token is hidden, in the open', () => place([warden({ visible: false })]), 'gm', NPC, () => ({ sheetId: npcId, secret: false }), all(UNKNOWN, NPC)],
    ['an NPC on a map being prepared', () => place([], [warden()]), 'gm', NPC, () => ({ sheetId: npcId }), gmOnly(NPC)],
    ['an NPC on a map being prepared, by its token', () => place([], [warden()]), 'gm', NPC, () => ({ tokenId: 'npc', mapId: otherMapId }), gmOnly(NPC)],

    ['a sheet never marked, with no token, by its sheet', nowhere, 'gm', UNMARKED, () => ({ sheetId: unmarkedId }), all(UNMARKED)],
    ['a sheet never marked, with no token, by a foretold d20', nowhere, 'gm', UNMARKED, () => ({ foretold: { characterId: unmarkedId, value: 17 } }), all(UNMARKED)],
    ['a sheet never marked, with no token, by its name', nowhere, 'gm', UNMARKED, () => ({}), all(UNMARKED)],
    ['a sheet never marked, with no token, by its character', nowhere, 'gm', UNMARKED, () => ({ sheetId: unmarkedId, characterId: unmarkedId }), all(UNKNOWN, UNMARKED)],
    ['a sheet never marked, on a map being prepared', () => place([], [token({ id: 'later', name: 'Reeve', characterId: unmarkedId })]), 'gm', UNMARKED, () => ({}), gmOnly(UNMARKED)],

    ['a player\'s companion, by its sheet', nowhere, 'alice', COMPANION, () => ({ sheetId: companionId }), hers(COMPANION, UNKNOWN)],
    ['a player\'s companion, by its character', nowhere, 'alice', COMPANION, () => ({ characterId: companionId }), hers(COMPANION, UNKNOWN)],
    ['a player\'s companion, by its name', nowhere, 'alice', COMPANION, () => ({}), hers(COMPANION, UNKNOWN)],
    ['a player\'s companion with a token', () => place([wolf()]), 'alice', COMPANION, () => ({ sheetId: companionId }), hers(COMPANION, 'Grey Wolf')],
    ['a player\'s companion, in secret', nowhere, 'alice', COMPANION, () => ({ sheetId: companionId, secret: true }), { gm: COMPANION, alice: COMPANION, bob: null }],
    ['a player\'s companion on a map being prepared, from the GM', () => place([], [wolf()]), 'gm', COMPANION, () => ({ sheetId: companionId }), { gm: COMPANION, alice: COMPANION, bob: null }],
    ['a player\'s companion whose token is hidden, from the GM', () => place([wolf({ visible: false })]), 'gm', COMPANION, () => ({ sheetId: companionId }), { gm: COMPANION, alice: COMPANION, bob: null }],
    ['a player\'s companion, from the GM', nowhere, 'gm', COMPANION, () => ({ sheetId: companionId }), hers(COMPANION, UNKNOWN)],

    ['a name a token the players see bears, and an unused NPC sheet', () => place([goblin()]), 'gm', 'Goblin', () => ({}), all('Goblin')],
    ['a name a token the players see bears, in another case, and an unused NPC sheet', () => place([goblin()]), 'gm', 'goblin', () => ({}), all('goblin')],
    ['a name a hidden token bears, and an unused NPC sheet', () => place([goblin({ visible: false })]), 'gm', 'Goblin', () => ({}), all(UNKNOWN, 'Goblin')],
    ['a name an NPC sheet with a hidden token bears', () => place([goblin(), goblin({ id: 'ambush', visible: false, characterId: goblinId })]), 'gm', 'Goblin', () => ({}), gmOnly('Goblin')],
  ])('%s', async (_kind, set, who, name, fields, told) => {
    await set();
    const from = new Date();
    const purpose = name ? `${name} Athletics` : 'Athletics';
    const id = await roll(who, name ?? '', { characterName: name, purpose, label: purpose, ...fields() });
    for (const reader of WHO) {
      const said = ({ characterName, purpose: p, label, secret }: Roll) => ({ characterName, purpose: p, label, secret });
      const heardLive = live<Roll>(reader, id).map(said);
      expect({ reader, history: (await rollsOf(reader, id)).map(said) }).toEqual({ reader, history: heardLive });
      const as = told[reader];
      const log = await visibleLog(campaignId, ids[reader], reader === 'gm', from, new Date());
      if (as === null) {
        expect({ reader, heardLive }).toEqual({ reader, heardLive: [] });
        expect(log).not.toContain('Athletics');
        continue;
      }
      expect({ reader, heardLive }).toMatchObject({ reader, heardLive: [{ characterName: as ?? null }] });
      expect(log).toContain(`${as ?? `Names ${who}`} rolled 1d20 (${heardLive[0].purpose})`);
      if (name && as !== name) expect(JSON.stringify([heardLive, log])).not.toContain(name);
      const words = as ? `${as} Athletics` : 'Athletics';
      expect({ reader, heardLive }).toMatchObject({ heardLive: [{ purpose: expect.stringContaining(words), label: words }] });
    }
  });
});

describe('a roll from a sheet its roller may not read (any more), or that is not there', () => {
  const heardOf = async (who: Who, id: string) => [live<Roll>(who, id), await rollsOf(who, id)].map(([r]) => ({ characterName: r.characterName, purpose: r.purpose, label: r.label }));

  it('is taken, names nobody, and reads the same whichever it is', async () => {
    await place([]);
    for (const sheetId of [npcId, companionId, randomUUID()]) {
      const id = await roll('bob', NPC, { sheetId, characterId: sheetId });
      const masked = { characterName: UNKNOWN, purpose: `${UNKNOWN} Athletics`, label: `${UNKNOWN} Athletics` };
      for (const who of WHO) expect({ sheetId, who, read: await heardOf(who, id) }).toEqual({ sheetId, who, read: [masked, masked] });
      expect(live<Roll>('gm', id)).toMatchObject([{ realName: NPC }]);
      for (const who of ['alice', 'bob'] as const) expect(JSON.stringify([live(who, id), await rollsOf(who, id)])).not.toMatch(TELLS);
    }
  });

  it('goes on under its token\'s name where the sheet was handed back while open', async () => {
    await place([warden({ controlledBy: ids.bob })]);
    const mine = await roll('bob', NPC, { sheetId: npcId, tokenId: 'npc', mapId });
    expect(live<Roll>('bob', mine)).toMatchObject([{ characterName: NPC }]);
    await place([warden()]);
    const after = await roll('bob', NPC, { sheetId: npcId, characterId: npcId, tokenId: 'npc', mapId });
    const warded = { characterName: 'Warden', purpose: 'Warden Athletics', label: 'Warden Athletics' };
    for (const who of ['alice', 'bob'] as const) expect(await heardOf(who, after)).toEqual([warded, warded]);
    expect(live<Roll>('gm', after)).toMatchObject([{ characterName: NPC }]);
  });

  it('is by name as before for a sheet everybody reads', async () => {
    const id = await roll('bob', 'Aldra', { sheetId: pcId });
    expect(live<Roll>('alice', id)).toMatchObject([{ characterName: 'Aldra' }]);
  });
});

it('counts the players\' sight once for a GM\'s roll from an NPC sheet', async () => {
  await place([warden()]);
  const seen = jest.spyOn(effects, 'seenBy');
  await rollForMember(server.io, { campaignId, userId: ids.gm, role: 'GM' }, { expression: '1d20', characterName: NPC, tokenId: 'npc', mapId });
  expect(seen).toHaveBeenCalledTimes(1);
  seen.mockRestore();
});
