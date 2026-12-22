// Added for Mistwarden on 2026-12-22.
/**
 * A roll, or a line in the chat, made for a creature whose sheet not every member reads names it to nobody who may not
 * know it: whichever field of the roll says whose it is (services/dice.ts), and for a line by the sheet it is said for
 * (services/chat.ts). A creature no player is sent does nothing the players hear of. A player's own character is named
 * as before, and the GM reads everything under the sheet's name.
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

jest.setTimeout(60000);

const app = createTestApp();
const runId = randomUUID().slice(0, 8);
const email = (name: string) => `creaturenames-${name}-${runId}@test.mistwarden.local`;
const NPC = 'Orvane Thistle';
const UNKNOWN = 'Unknown creature';
/** What tells who the NPC is, or what it can do: its name and its features'. */
const TELLS = /Orvane|Thistle|Quorble/;

type Who = 'gm' | 'alice' | 'bob';
const WHO = ['gm', 'alice', 'bob'] as const;
type Roll = { id: string; characterName: string | null; purpose: string | null; label: string | null; secret: boolean; attackRollId?: string };
type Line = { id: string; content: string; type: string; metadata?: unknown };

let server: WsTestServer;
let campaignId: string, mapId: string, otherMapId: string, npcId: string, pcId: string;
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
  npcId = (await prisma.character.create({ data: { userId: ids.gm, campaignId, name: NPC, gameSystem: 'FIFTH_EDITION', data: toJson(sheet(NPC)) } })).id;
  pcId = (await prisma.character.create({ data: { userId: ids.alice, campaignId, name: 'Aldra', gameSystem: 'FIFTH_EDITION', data: toJson(sheet('Aldra')) } })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: ids.gm, campaignId, role: 'GM', characterIds: [npcId] },
      { userId: ids.alice, campaignId, role: 'PLAYER', characterIds: [pcId] },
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
beforeEach(() => { for (const who of WHO) heard[who] = []; });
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

describe.each([...KINDS, ['its name alone', () => ({})] as [string, (id: string) => object]])('a GM\'s roll for a creature, known by %s', (_kind, fields) => {
  it('names the creature by its token to the players, live, in the history and in the AI summary', async () => {
    await place([warden()]);
    const from = new Date();
    const id = await roll('gm', NPC, fields(npcId));
    expect(live<Roll>('gm', id)).toMatchObject([{ characterName: NPC, purpose: expect.stringContaining(`${NPC} Athletics`), label: `${NPC} Athletics` }]);
    expect(await rollsOf('gm', id)).toMatchObject([{ characterName: NPC, purpose: expect.stringContaining(`${NPC} Athletics`), label: `${NPC} Athletics` }]);
    for (const who of ['alice', 'bob'] as const) {
      expect(live<Roll>(who, id)).toMatchObject([{ characterName: 'Warden', secret: false }]);
      expect(await rollsOf(who, id)).toMatchObject([{ secret: false }]);
      expect(JSON.stringify([live(who, id), await rollsOf(who, id)])).not.toMatch(TELLS);
      expect(await visibleLog(campaignId, ids[who], false, from, new Date())).not.toMatch(TELLS);
    }
  });

  it('is the GMs\' alone where no player is sent the creature, unless the GM says otherwise', async () => {
    await place([]);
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
    for (const name of ['Vashti Moor', 'Karn Ebb']) {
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
    ['from the roster, with no token on the map', () => place([]), () => ({ characterId: npcId })],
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
