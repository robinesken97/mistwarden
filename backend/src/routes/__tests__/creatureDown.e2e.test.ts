// Added for Mistwarden on 2026-12-05.
/**
 * A creature that drops is shown to the table as down, even with its hit
 * point bar off.
 *
 * A player not sent a token's hit points is sent `down: true` once they are
 * 0 or fewer, never the numbers. Not for a token they are not sent at all
 * (hidden), nor for an obscured one masked from them; for one revealed to
 * them, yes. Where hit points are sent, the client works it out from them.
 * It follows the token live, on the map re-sent and in the initiative order.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { toJson } from '../../utils/prisma-json';
import { clearState } from '../../websocket/initiativeState';

jest.setTimeout(30000);

const app = createTestApp();
let server: WsTestServer;
let gmId: string;
let aId: string;
let bId: string;
let campaignId: string;
let mapId: string;
let gm: ReturnType<typeof request.agent>;
let playerA: ReturnType<typeof request.agent>;
let playerB: ReturnType<typeof request.agent>;
let gmCookie: string;
let aCookie: string;
let bCookie: string;

const OGRE = 'dddddddd-0000-4000-8000-000000000001';
const WOLF = 'dddddddd-0000-4000-8000-000000000002';
const HIDDEN = 'dddddddd-0000-4000-8000-000000000003';
const VEILED = 'dddddddd-0000-4000-8000-000000000004';
const SHOWN = 'dddddddd-0000-4000-8000-000000000005';
const A_HERO = 'dddddddd-0000-4000-8000-000000000006';

const base = { imageUrl: '', size: { width: 1, height: 1 }, layer: 'token', visible: true, rotation: 0, conditions: [] as string[], metadata: {}, controlledBy: null, type: 'npc', showHpBar: false };
const hp = (current: number, max = 20) => ({ current, max, temp: 0 });

function tokens() {
  return [
    { ...base, id: OGRE, name: 'Marsh Ogre', position: { x: 1, y: 1 }, hp: hp(0) },
    { ...base, id: WOLF, name: 'Grey Wolf', position: { x: 2, y: 1 }, hp: hp(7) },
    { ...base, id: HIDDEN, name: 'Lurking Thing', position: { x: 3, y: 1 }, hp: hp(0), visible: false },
    { ...base, id: VEILED, name: 'Hooded Figure', position: { x: 4, y: 1 }, hp: hp(-3), obscured: true, revealedTo: [aId] },
    { ...base, id: SHOWN, name: 'Bog Rat', position: { x: 5, y: 1 }, hp: hp(0, 4), showHpBar: true },
    { ...base, id: A_HERO, name: 'Aldric', position: { x: 1, y: 3 }, hp: hp(0, 12), controlledBy: aId, type: 'player' },
  ];
}

async function signIn(email: string) {
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email, password: TEST_PASSWORD })).status).toBe(200);
  return agent;
}

type SentToken = Record<string, unknown> & { id: string };
const tokenIn = (list: unknown, id: string) => (list as SentToken[]).find((t) => t.id === id);
const fetchTokens = async (agent: ReturnType<typeof request.agent>) => {
  const res = await agent.get(`/api/campaigns/${campaignId}/maps/${mapId}`);
  expect(res.status).toBe(200);
  return res.body.map.tokens as SentToken[];
};
const update = (tokenId: string, body: object) =>
  gm.put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/${tokenId}`).send(body);

/** The first event of this name that `accept` takes; an earlier change's send may arrive first. */
function next<T>(client: ClientSocket, event: string, accept: (payload: T) => boolean): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { client.off(event, on); reject(new Error(`no ${event} as expected`)); }, 5000);
    const on = (payload: T) => {
      if (!accept(payload)) return;
      clearTimeout(timer);
      client.off(event, on);
      resolve(payload);
    };
    client.on(event, on);
  });
}

beforeAll(async () => {
  const stamp = randomUUID().slice(0, 8);
  const [gmUser, aUser, bUser] = await Promise.all([
    createTestUser({ email: `down-gm-${stamp}@test.mistwarden.local`, displayName: 'GM' }),
    createTestUser({ email: `down-a-${stamp}@test.mistwarden.local`, displayName: 'Player A' }),
    createTestUser({ email: `down-b-${stamp}@test.mistwarden.local`, displayName: 'Player B' }),
  ]);
  gmId = gmUser.id; aId = aUser.id; bId = bUser.id;
  campaignId = (await createTestCampaign(gmId, { name: `Down ${stamp}` })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: gmId, campaignId, role: 'GM', characterIds: [] },
      { userId: aId, campaignId, role: 'PLAYER', characterIds: [] },
      { userId: bId, campaignId, role: 'PLAYER', characterIds: [] },
    ],
  });
  mapId = (await prisma.map.create({
    data: { fogEnabled: false, campaignId, name: 'Fen', imageUrl: '', baseLayerUrl: '', width: 10, height: 10, gridSize: 50, tokens: toJson(tokens()), annotations: [] },
  })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  gm = await signIn(gmUser.email);
  playerA = await signIn(aUser.email);
  playerB = await signIn(bUser.email);
  server = await createWsTestServer();
  [gmCookie, aCookie, bCookie] = await Promise.all([server.loginAs(gmId), server.loginAs(aId), server.loginAs(bId)]);
});

beforeEach(async () => {
  await prisma.map.update({ where: { id: mapId }, data: { tokens: toJson(tokens()) } });
});

afterAll(async () => {
  clearState(campaignId);
  await server?.close();
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await cleanupCampaigns([campaignId]);
  await cleanupUsers([gmId, aId, bId]);
});

describe('a token whose hit points a player is not sent', () => {
  it('is sent down at 0 hit points, with no hit points, to both players', async () => {
    for (const agent of [playerA, playerB]) {
      const ogre = tokenIn(await fetchTokens(agent), OGRE);
      expect(ogre).toMatchObject({ name: 'Marsh Ogre', down: true });
      expect(ogre).not.toHaveProperty('hp');
      expect(ogre).not.toHaveProperty('showHpBar', true);
    }
  });

  it('is not sent down above 0 hit points', async () => {
    for (const agent of [playerA, playerB]) {
      const wolf = tokenIn(await fetchTokens(agent), WOLF);
      expect(wolf).toBeDefined();
      expect(wolf).not.toHaveProperty('down');
      expect(wolf).not.toHaveProperty('hp');
    }
  });

  it('is not sent at all while hidden, down or not', async () => {
    for (const agent of [playerA, playerB]) {
      const sent = await fetchTokens(agent);
      expect(tokenIn(sent, HIDDEN)).toBeUndefined();
      expect(JSON.stringify(sent)).not.toContain(HIDDEN);
    }
  });

  it('is not sent down while obscured from a player, and is to the one it is revealed to', async () => {
    const [asA, asB] = await Promise.all([fetchTokens(playerA), fetchTokens(playerB)]);
    const toA = tokenIn(asA, VEILED);
    expect(toA).toMatchObject({ name: 'Hooded Figure', obscured: false, down: true });
    expect(toA).not.toHaveProperty('hp');
    const toB = tokenIn(asB, VEILED);
    expect(toB).toMatchObject({ name: '', obscured: true, hp: null });
    expect(toB).not.toHaveProperty('down');
  });
});

describe('a token whose hit points a player is sent', () => {
  it('carries them, and the client works out down itself', async () => {
    const [asA, asB] = await Promise.all([fetchTokens(playerA), fetchTokens(playerB)]);
    // The bar is on: everyone has the numbers.
    expect(tokenIn(asB, SHOWN)).toMatchObject({ hp: hp(0, 4) });
    expect(tokenIn(asB, SHOWN)).not.toHaveProperty('down');
    // Their own token: the controller has the numbers, the other player the flag.
    expect(tokenIn(asA, A_HERO)).toMatchObject({ hp: hp(0, 12) });
    expect(tokenIn(asA, A_HERO)).not.toHaveProperty('down');
    expect(tokenIn(asB, A_HERO)).toMatchObject({ down: true });
    expect(tokenIn(asB, A_HERO)).not.toHaveProperty('hp');
  });

  it('is the DM\'s whole, with no flag: their client works it out from the hit points', async () => {
    const ogre = tokenIn(await fetchTokens(gm), OGRE);
    expect(ogre).toMatchObject({ hp: hp(0) });
    expect(ogre).not.toHaveProperty('down');
  });
});

describe('a change of hit points', () => {
  it('reaches each player live on the map re-sent, as down and back up', async () => {
    const clients: ClientSocket[] = [];
    type Changed = { mapData: { tokens: SentToken[] } };
    const wolfIn = (event: Changed) => tokenIn(event.mapData.tokens, WOLF);
    try {
      const [a, b] = await Promise.all([server.connectAndAuth(aCookie, campaignId), server.connectAndAuth(bCookie, campaignId)]);
      clients.push(a, b);
      let seen = [a, b].map((c) => next<Changed>(c, 'map.changed', (e) => wolfIn(e)?.down === true));
      expect((await update(WOLF, { hp: hp(0, 10) })).status).toBe(200);
      for (const event of await Promise.all(seen)) expect(wolfIn(event)).not.toHaveProperty('hp');

      seen = [a, b].map((c) => next<Changed>(c, 'map.changed', (e) => wolfIn(e) !== undefined && wolfIn(e)?.down === undefined));
      expect((await update(WOLF, { hp: hp(4, 10) })).status).toBe(200);
      for (const event of await Promise.all(seen)) expect(wolfIn(event)).not.toHaveProperty('hp');
    } finally {
      for (const c of clients) c.disconnect();
    }
  });

  it('reaches each player in the initiative order, as down and with no hit points; the DM gets the numbers', async () => {
    const clients: ClientSocket[] = [];
    type Combatant = { tokenId: string; name: string; hp: unknown; down?: boolean };
    type State = { combatants: Combatant[] };
    const wolfIn = (state: State) => state.combatants.find((c) => c.tokenId === WOLF);
    try {
      const [g, a, b] = await Promise.all([
        server.connectAndAuth(gmCookie, campaignId),
        server.connectAndAuth(aCookie, campaignId),
        server.connectAndAuth(bCookie, campaignId),
      ]);
      clients.push(g, a, b);
      const listed = [a, b].map((c) => next<State>(c, 'initiative.state', (s) => wolfIn(s) !== undefined));
      g.emit('initiative.add', { tokenId: WOLF, mapId });
      for (const state of await Promise.all(listed)) expect(wolfIn(state)).toMatchObject({ hp: null });
      for (const state of await Promise.all(listed)) expect(wolfIn(state)).not.toHaveProperty('down');

      const players = [a, b].map((c) => next<State>(c, 'initiative.state', (s) => wolfIn(s)?.down === true));
      const toGm = next<State>(g, 'initiative.state', (s) => (wolfIn(s)?.hp as { current?: number } | null)?.current === 0);
      expect((await update(WOLF, { hp: hp(0, 10) })).status).toBe(200);
      for (const state of await Promise.all(players)) {
        expect(wolfIn(state)).toMatchObject({ name: 'Grey Wolf', hp: null, down: true });
        expect(JSON.stringify(state)).not.toContain('"current"');
      }
      expect(wolfIn(await toGm)).not.toHaveProperty('down');
    } finally {
      for (const c of clients) c.disconnect();
      clearState(campaignId);
    }
  });
});
describe('a condition only the DM sees', () => {
  it('is sent to no player, survives the controller saving the conditions, and stays stored', async () => {
    expect((await update(A_HERO, { conditions: ['Poisoned', 'Baned'], hiddenConditions: ['Baned'] })).status).toBe(200);
    for (const agent of [playerA, playerB]) {
      const hero = tokenIn(await fetchTokens(agent), A_HERO);
      expect(hero?.conditions).toEqual(['Poisoned']);
      expect(hero).not.toHaveProperty('hiddenConditions');
    }
    expect(tokenIn(await fetchTokens(gm), A_HERO)).toMatchObject({ conditions: ['Poisoned', 'Baned'], hiddenConditions: ['Baned'] });

    const clients: ClientSocket[] = [];
    type Changed = { mapData: { tokens: SentToken[] } };
    try {
      const b = await server.connectAndAuth(bCookie, campaignId);
      clients.push(b);
      // The DM's change above is re-sent up to 100 ms later (resendSoonIfCurrent), so a map without Prone may come first.
      const everySend: Changed[] = [];
      b.on('map.changed', (e: Changed) => everySend.push(e));
      const seen = next<Changed>(b, 'map.changed', (e) => (tokenIn(e.mapData.tokens, A_HERO)?.conditions as string[] | undefined)?.includes('Prone') === true);
      const saved = await playerA.put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/${A_HERO}`).send({ conditions: ['Poisoned', 'Prone'] });
      expect(saved.status).toBe(200);
      expect(JSON.stringify(saved.body)).not.toContain('Baned');
      const live = tokenIn((await seen).mapData.tokens, A_HERO);
      expect(live?.conditions).toEqual(['Poisoned', 'Prone']);
      expect(JSON.stringify(live)).not.toContain('Baned');
      expect(JSON.stringify(everySend)).not.toContain('Baned');
    } finally {
      for (const c of clients) c.disconnect();
    }
    expect(tokenIn(await fetchTokens(gm), A_HERO)).toMatchObject({ conditions: ['Poisoned', 'Prone', 'Baned'], hiddenConditions: ['Baned'] });
  });

  it('cannot be set by a player', async () => {
    const res = await playerA.put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/${A_HERO}`).send({ conditions: ['Prone'], hiddenConditions: ['Prone'] });
    expect(res.status).toBeGreaterThanOrEqual(400);
  });
});
