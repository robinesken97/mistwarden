// Added for Mistwarden on 2026-12-18.
/**
 * A character sheet's hit points reach a player only where they may read
 * them (services/sheetHp.ts): the GM and the owner always, every member for a
 * player's character, and for an NPC sheet only a player the token rule
 * already sends the hit points of a token bound to it (its bar on, or theirs).
 *
 * Sentinel: the NPC sheet holds hit points no other number in the test has
 * (maximum 9887), and its bound token its own, different ones. Every payload
 * a player or spectator socket receives, and every GET body they are sent,
 * is searched for the sentinel.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { createWsTestServer, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { createTestUser, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { toJson } from '../../utils/prisma-json';
import { clearState } from '../initiativeState';

jest.setTimeout(30000);

const app = createTestApp();
const runId = randomUUID().slice(0, 8);
const email = (name: string) => `sheethp-${name}-${runId}@test.mistwarden.local`;
// Bounded, so the hex of an id never matches: in JSON the numbers stand between `:` or `[` and `,`, `}` or `]`.
const SENTINEL = /[^\w-](9887|7331|7330|7329)[^\w-]/;
const PC_MAX = 5151;

let server: WsTestServer;
let gmId: string, aliceId: string, bobId: string, specId: string;
let campaignId: string, mapId: string, npcId: string, pcId: string;
let gmAgent: ReturnType<typeof request.agent>, bobAgent: ReturnType<typeof request.agent>, specAgent: ReturnType<typeof request.agent>;
const sockets: Record<'gm' | 'alice' | 'bob' | 'spec', ClientSocket> = {} as never;
const heard: Record<'gm' | 'alice' | 'bob' | 'spec', Array<[string, unknown]>> = { gm: [], alice: [], bob: [], spec: [] };
const PLAYERS = ['alice', 'bob', 'spec'] as const;

/** A schema-valid 5E sheet with these hit points. */
const sheet = (name: string, current: number, maximum: number) => ({
  characterName: name, class: 'Fighter', level: 3, race: 'Human', proficiencyBonus: 2,
  stats: {
    strength: { score: 16, modifier: 3 }, dexterity: { score: 12, modifier: 1 }, constitution: { score: 14, modifier: 2 },
    intelligence: { score: 10, modifier: 0 }, wisdom: { score: 12, modifier: 1 }, charisma: { score: 8, modifier: -1 },
  },
  hp: { maximum, current, temporary: 0 },
  deathSaves: { successes: 0, failures: 0 },
  hitDice: [{ class: 'fighter', die: 'd10', maximum: 3, remaining: 3 }],
});

const base = { imageUrl: '', size: { width: 1, height: 1 }, rotation: 0, metadata: {}, visible: true, layer: 'token', conditions: [] as string[] };
const tokens = (npc: Record<string, unknown> = {}) => [
  // The bound token's own hit points differ from the sheet's, so a sheet number arriving is the sheet's.
  { ...base, id: 'npc', name: 'Warden', position: { x: 1, y: 1 }, characterId: npcId, controlledBy: null, type: 'npc', hp: { current: 5, max: 6, temp: 0 }, showHpBar: false, ...npc },
  { ...base, id: 'pc', name: 'Aldra', position: { x: 2, y: 2 }, characterId: pcId, controlledBy: aliceId, type: 'player', hp: null, showHpBar: false },
];
const tokenUrl = (tokenId: string) => `/api/campaigns/${campaignId}/maps/${mapId}/tokens/${tokenId}`;
const signIn = async (name: string) => {
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email: email(name), password: TEST_PASSWORD })).status).toBe(200);
  return agent;
};
const quiet = () => new Promise((resolve) => setTimeout(resolve, 400));
const heardText = (who: keyof typeof heard) => JSON.stringify(heard[who]);
const hpEvents = (who: keyof typeof heard, characterId: string) =>
  heard[who].filter(([event, payload]) => event === 'character.hp.updated' && (payload as { characterId?: string }).characterId === characterId)
    .map(([, payload]) => payload as { hp: { current: number; max: number } | null });
const clear = () => { for (const who of Object.keys(heard) as Array<keyof typeof heard>) heard[who] = []; };
const setBar = async (on: boolean) => {
  const res = await gmAgent.put(tokenUrl('npc')).send({ showHpBar: on });
  expect(res.status).toBe(200);
};

beforeAll(async () => {
  [gmId, aliceId, bobId, specId] = (await Promise.all(
    ['dm', 'alice', 'bob', 'spec'].map((name) => createTestUser({ email: email(name), displayName: `HP ${name}` })),
  )).map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Sheet HP ${runId}`, ownerId: gmId, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
  npcId = (await prisma.character.create({ data: { userId: gmId, campaignId, name: 'Warden', gameSystem: 'FIFTH_EDITION', data: toJson(sheet('Warden', 7331, 9887)) } })).id;
  pcId = (await prisma.character.create({ data: { userId: aliceId, campaignId, name: 'Aldra', gameSystem: 'FIFTH_EDITION', data: toJson(sheet('Aldra', 4242, PC_MAX)) } })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: gmId, campaignId, role: 'GM', characterIds: [npcId] },
      { userId: aliceId, campaignId, role: 'PLAYER', characterIds: [pcId] },
      { userId: bobId, campaignId, role: 'PLAYER', characterIds: [] },
      { userId: specId, campaignId, role: 'SPECTATOR', characterIds: [] },
    ],
  });
  mapId = (await prisma.map.create({
    data: {
      campaignId, name: 'Hall', imageUrl: '/api/assets/maps/none', baseLayerUrl: '/api/assets/maps/none', width: 10, height: 10, gridSize: 50, annotations: [],
      tokens: toJson(tokens()),
    },
  })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });

  server = await createWsTestServer();
  for (const [who, id] of [['gm', gmId], ['alice', aliceId], ['bob', bobId], ['spec', specId]] as const) {
    sockets[who] = await server.connectAndAuth(await server.loginAs(id), campaignId);
    sockets[who].onAny((event: string, payload: unknown) => { heard[who].push([event, payload]); });
  }
  // One after another: the sign-in limiter counts sign-ins arriving together.
  gmAgent = await signIn('dm');
  bobAgent = await signIn('bob');
  specAgent = await signIn('spec');
});

afterAll(async () => {
  for (const s of Object.values(sockets)) s?.disconnect();
  await server?.close();
  clearState(campaignId);
  await prisma.map.deleteMany({ where: { campaignId } });
  await prisma.character.deleteMany({ where: { campaignId } });
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, aliceId, bobId, specId] } } });
});

beforeEach(async () => {
  clearState(campaignId);
  await prisma.character.update({ where: { id: npcId }, data: { data: toJson(sheet('Warden', 7331, 9887)) } });
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
  await setBar(false);
  await quiet();
  clear();
});

describe('an NPC sheet with its token\'s bar off', () => {
  it('reaches no player or spectator socket across an HP change, a full-sheet save and an initiative update; the GM gets all of it', async () => {
    // A hit point change.
    const hit = waitForEvent<{ hp: { max: number } }>(sockets.gm, 'character.hp.updated');
    sockets.gm.emit('character.hp.update', { characterId: npcId, delta: -1 });
    expect((await hit).hp.max).toBe(9887);
    // A full-sheet save by the GM.
    const saved = waitForEvent<{ character: { data: { hp: { maximum: number } } } }>(sockets.gm, 'character.updated');
    expect((await gmAgent.put(`/api/characters/${npcId}`).send({ data: sheet('Warden', 7329, 9887) })).status).toBe(200);
    expect((await saved).character.data.hp.maximum).toBe(9887);
    // Temporary hit points.
    const temporary = waitForEvent(sockets.gm, 'character.hp.updated');
    sockets.gm.emit('character.hp.temporary', { characterId: npcId, temporary: 5 });
    await temporary;
    // The order, with the NPC in it.
    const order = waitForEvent(sockets.gm, 'initiative.state');
    sockets.gm.emit('initiative.add', { tokenId: 'npc', mapId });
    await order;
    await quiet();

    for (const who of PLAYERS) {
      expect(heardText(who)).not.toMatch(SENTINEL);
      // Not even a numberless event says the creature was hit.
      expect(hpEvents(who, npcId)).toHaveLength(0);
    }
    // The players did hear the sheet and the order, without the hit points.
    const bobSheet = heard.bob.find(([event]) => event === 'character.updated')?.[1] as { character: { data: Record<string, unknown> } } | undefined;
    expect(bobSheet?.character.data).toBeDefined();
    expect(bobSheet?.character.data).not.toHaveProperty('hp');
    expect(bobSheet?.character.data).not.toHaveProperty('deathSaves');
    expect(bobSheet?.character.data).not.toHaveProperty('hitDice');
    expect(heard.bob.some(([event]) => event === 'initiative.state')).toBe(true);
    expect(heardText('gm')).toMatch(/9887/);
  });

  it('is left out of a player\'s and a spectator\'s GET of the sheet and of the roster; the GM\'s has it', async () => {
    for (const agent of [bobAgent, specAgent]) {
      const one = await agent.get(`/api/characters/${npcId}`);
      expect(one.status).toBe(200);
      expect(JSON.stringify(one.body)).not.toMatch(SENTINEL);
      expect(one.body.character.data).not.toHaveProperty('hp');
      expect(one.body.character.data).not.toHaveProperty('hitDice');
      const roster = await agent.get(`/api/campaigns/${campaignId}/characters`);
      expect(roster.status).toBe(200);
      expect(JSON.stringify(roster.body)).not.toMatch(SENTINEL);
    }
    for (const agent of [bobAgent, specAgent]) {
      for (const url of [`/api/campaigns/${campaignId}`, `/api/campaigns/${campaignId}/maps/${mapId}`]) {
        const res = await agent.get(url);
        expect(res.status).toBe(200);
        expect(JSON.stringify(res.body)).not.toMatch(SENTINEL);
      }
    }
    expect(JSON.stringify((await gmAgent.get(`/api/characters/${npcId}`)).body)).toMatch(/9887/);
    expect(JSON.stringify((await gmAgent.get(`/api/campaigns/${campaignId}/characters`)).body)).toMatch(/9887/);
  });
});

describe('an NPC sheet with its token\'s bar on', () => {
  it('turning the bar on sends the players the sheet\'s current hit points, and later changes reach them', async () => {
    await setBar(true);
    await quiet();
    for (const who of PLAYERS) expect(hpEvents(who, npcId).at(-1)?.hp).toMatchObject({ current: 7331, max: 9887 });
    expect(hpEvents('gm', npcId)).toHaveLength(0);

    const told = waitForEvent<{ characterId: string; hp: { current: number } }>(sockets.bob, 'character.hp.updated');
    sockets.gm.emit('character.hp.update', { characterId: npcId, delta: -1 });
    expect((await told).hp.current).toBe(7330);

    const one = await bobAgent.get(`/api/characters/${npcId}`);
    expect(one.body.character.data.hp).toMatchObject({ current: 7330, maximum: 9887 });
    const roster = await bobAgent.get(`/api/campaigns/${campaignId}/characters`);
    expect(JSON.stringify(roster.body)).toMatch(/9887/);
  });

  it('turning it off again tells the players to drop the numbers, and sends nothing further', async () => {
    await setBar(true);
    await quiet();
    clear();
    await setBar(false);
    await quiet();
    for (const who of PLAYERS) {
      expect(hpEvents(who, npcId).map((e) => e.hp)).toEqual([null]);
      expect(heardText(who)).not.toMatch(SENTINEL);
    }
    clear();
    sockets.gm.emit('character.hp.update', { characterId: npcId, delta: -1 });
    await waitForEvent(sockets.gm, 'character.hp.updated');
    await quiet();
    for (const who of PLAYERS) expect(hpEvents(who, npcId)).toHaveLength(0);
  });
});

describe('a player\'s character', () => {
  it('reaches another player and a spectator, as before', async () => {
    const told = waitForEvent<{ characterId: string; hp: { max: number } }>(sockets.bob, 'character.hp.updated');
    const watched = waitForEvent<{ characterId: string; hp: { max: number } }>(sockets.spec, 'character.hp.updated');
    sockets.gm.emit('character.hp.update', { characterId: pcId, delta: -1 });
    expect((await told).hp.max).toBe(PC_MAX);
    expect((await watched).hp.max).toBe(PC_MAX);
    const one = await bobAgent.get(`/api/characters/${pcId}`);
    expect(one.body.character.data.hp.maximum).toBe(PC_MAX);
  });
});

describe('joining the table', () => {
  it('sends a player who joins nothing of the NPC sheet\'s hit points', async () => {
    const late = await server.connectClient(await server.loginAs(bobId));
    const got: Array<[string, unknown]> = [];
    late.onAny((event: string, payload: unknown) => { got.push([event, payload]); });
    const joined = waitForEvent(late, 'authenticated');
    late.emit('authenticate', { campaignId });
    await joined;
    late.emit('initiative.request_state');
    await quiet();
    expect(got.length).toBeGreaterThan(0);
    expect(JSON.stringify(got)).not.toMatch(SENTINEL);
    late.disconnect();
  });
});

describe('an obscured NPC token the GM reveals to one player', () => {
  beforeEach(async () => {
    await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens({ obscured: true, revealedTo: [bobId] })) } });
    await quiet();
    clear();
  });

  it('with the bar off: the player it is revealed to is sent no hit points of the sheet', async () => {
    sockets.gm.emit('character.hp.update', { characterId: npcId, delta: -1 });
    await waitForEvent(sockets.gm, 'character.hp.updated');
    await quiet();
    for (const who of PLAYERS) {
      expect(hpEvents(who, npcId)).toHaveLength(0);
      expect(heardText(who)).not.toMatch(SENTINEL);
    }
  });

  it('with the bar on: the player it is revealed to is, the others, who see only a masked shape, are not', async () => {
    await setBar(true);
    await quiet();
    expect(hpEvents('bob', npcId).at(-1)?.hp).toMatchObject({ max: 9887 });
    for (const who of ['alice', 'spec'] as const) {
      expect(hpEvents(who, npcId)).toHaveLength(0);
      expect(heardText(who)).not.toMatch(SENTINEL);
    }
  });
});
