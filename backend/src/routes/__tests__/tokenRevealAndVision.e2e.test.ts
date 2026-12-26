// Added for Mistwarden on 2026-12-05.
/**
 * An obscured token the GM reveals to one player, and a token whose vision
 * the GM turns off.
 *
 * The revealed player is sent the token as it is (and as not obscured);
 * every other player is still sent the mask, on every path a token reaches
 * a player by: the map fetch, a player's own token update, the map re-sent
 * after a change, a move on a lit map, and the initiative order. Who it is
 * revealed to (`revealedTo`) reaches no player at all, the revealed one
 * included. Taking a player off the list sends them the mask again at once.
 * A plain copy of the map keeps the list; a scene template, and a scene made
 * from one, do not.
 *
 * A token with its vision off is still sent to its controller, but sees
 * nothing for them: what only it could see is not sent.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { createWsTestServer, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { toJson } from '../../utils/prisma-json';
import { clearState } from '../../websocket/initiativeState';

jest.setTimeout(30000);

const app = createTestApp();
let server: WsTestServer;
let gmId: string;
let aId: string;
let bId: string;
let strangerId: string;
let campaignId: string;
let mapId: string;
let gm: ReturnType<typeof request.agent>;
let playerA: ReturnType<typeof request.agent>;
let playerB: ReturnType<typeof request.agent>;
let gmCookie: string;
let aCookie: string;
let bCookie: string;

const VEILED = 'cccccccc-0000-4000-8000-000000000001';
const A_HERO = 'cccccccc-0000-4000-8000-000000000002';
const B_HERO = 'cccccccc-0000-4000-8000-000000000003';
const OWL = 'cccccccc-0000-4000-8000-000000000004';
const LURKER = 'cccccccc-0000-4000-8000-000000000005';

const base = { imageUrl: '', size: { width: 1, height: 1 }, layer: 'token', visible: true, rotation: 0, conditions: [] as string[], metadata: {} };

/**
 * Left of a wall down the middle of the map: both heroes and the veiled
 * figure. Right of it: B's owl and a lurker only the owl can see.
 */
function tokens() {
  return [
    { ...base, id: A_HERO, name: 'Aldric', position: { x: 1, y: 1 }, controlledBy: aId, type: 'player' },
    { ...base, id: B_HERO, name: 'Brenna', position: { x: 1, y: 3 }, controlledBy: bId, type: 'player' },
    {
      ...base, id: VEILED, name: 'Hooded Figure', position: { x: 2, y: 2 }, controlledBy: null, type: 'npc', obscured: true,
      revealedTo: [aId], hp: { current: 7, max: 9, temp: 0 }, showHpBar: false, notes: 'The missing heir', statBlock: { ac: 12 },
    },
    { ...base, id: OWL, name: 'Owl', position: { x: 8, y: 8 }, controlledBy: bId, type: 'npc', visionEnabled: true },
    { ...base, id: LURKER, name: 'Lurker', position: { x: 8, y: 6 }, controlledBy: null, type: 'npc' },
  ];
}

async function signIn(email: string) {
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email, password: TEST_PASSWORD })).status).toBe(200);
  return agent;
}

type SentToken = Record<string, unknown> & { id: string };
const tokenIn = (list: unknown, id: string) => (list as SentToken[]).find((t) => t.id === id);
const fetchMap = async (agent: ReturnType<typeof request.agent>) => {
  const res = await agent.get(`/api/campaigns/${campaignId}/maps/${mapId}`);
  expect(res.status).toBe(200);
  return res.body.map as { tokens: SentToken[] };
};
const update = (agent: ReturnType<typeof request.agent>, tokenId: string, body: object) =>
  agent.put(`/api/campaigns/${campaignId}/maps/${mapId}/tokens/${tokenId}`).send(body);
const stored = async () =>
  (await prisma.map.findUniqueOrThrow({ where: { id: mapId }, select: { tokens: true } })).tokens as unknown as SentToken[];

/** The token as someone sent it unmasked has it: its name, and not obscured. */
function expectUnmasked(token: SentToken | undefined) {
  expect(token).toMatchObject({ name: 'Hooded Figure', obscured: false });
}
/** The token as everyone else has it: a nameless shape. */
function expectMasked(token: SentToken | undefined) {
  expect(token).toMatchObject({ name: '', obscured: true, controlledBy: null });
}

beforeAll(async () => {
  const stamp = randomUUID().slice(0, 8);
  const [gmUser, aUser, bUser, stranger] = await Promise.all([
    createTestUser({ email: `reveal-gm-${stamp}@test.mistwarden.local`, displayName: 'GM' }),
    createTestUser({ email: `reveal-a-${stamp}@test.mistwarden.local`, displayName: 'Player A' }),
    createTestUser({ email: `reveal-b-${stamp}@test.mistwarden.local`, displayName: 'Player B' }),
    createTestUser({ email: `reveal-x-${stamp}@test.mistwarden.local`, displayName: 'Stranger' }),
  ]);
  gmId = gmUser.id; aId = aUser.id; bId = bUser.id; strangerId = stranger.id;
  campaignId = (await createTestCampaign(gmId, { name: `Reveal ${stamp}` })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: gmId, campaignId, role: 'GM', characterIds: [] },
      { userId: aId, campaignId, role: 'PLAYER', characterIds: [] },
      { userId: bId, campaignId, role: 'PLAYER', characterIds: [] },
    ],
  });
  mapId = (await prisma.map.create({
    data: {
      fogEnabled: false,
      campaignId, name: 'Manor', imageUrl: '', baseLayerUrl: '', width: 10, height: 10, gridSize: 50, tokens: toJson(tokens()), annotations: [],
      // Lit, everything in sight counts as lit; the wall splits the map in two.
      lightingEnabled: true, globalIllumination: true,
      wallSegments: toJson([{ id: 'w1', x1: 250, y1: 0, x2: 250, y2: 500, type: 'wall' }]),
    },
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
  await cleanupUsers([gmId, aId, bId, strangerId]);
});

describe('an obscured token revealed to one player', () => {
  it('is fetched unmasked by that player, masked by the other, and the list goes to the DM alone', async () => {
    const [asA, asB, asGm] = await Promise.all([fetchMap(playerA), fetchMap(playerB), fetchMap(gm)]);
    expectUnmasked(tokenIn(asA.tokens, VEILED));
    // Revealed, not handed over: what only a controller is sent stays back.
    expect(tokenIn(asA.tokens, VEILED)).not.toHaveProperty('hp');
    expect(tokenIn(asA.tokens, VEILED)).not.toHaveProperty('notes');
    expectMasked(tokenIn(asB.tokens, VEILED));
    expect(JSON.stringify(asA)).not.toContain('revealedTo');
    expect(JSON.stringify(asB)).not.toContain('revealedTo');
    expect(tokenIn(asGm.tokens, VEILED)?.revealedTo).toEqual([aId]);
  });

  it('is answered to a player updating their own token as they are sent it', async () => {
    const [replyA, replyB] = await Promise.all([
      update(playerA, A_HERO, { rotation: 90 }),
      update(playerB, B_HERO, { rotation: 90 }),
    ]);
    expect(replyA.status).toBe(200);
    expect(replyB.status).toBe(200);
    expectUnmasked(tokenIn(replyA.body.map.tokens, VEILED));
    expectMasked(tokenIn(replyB.body.map.tokens, VEILED));
    expect(JSON.stringify(replyA.body)).not.toContain('revealedTo');
    expect(JSON.stringify(replyB.body)).not.toContain('revealedTo');
  });

  it('can be revealed only by the DM, and only to players of the campaign', async () => {
    expect((await update(playerA, A_HERO, { revealedTo: [aId] })).status).toBe(403);
    expect((await update(playerB, B_HERO, { visionEnabled: false })).status).toBe(403);
    expect((await update(gm, VEILED, { revealedTo: ['not-a-uuid'] })).status).toBe(400);

    // The GM, a stranger and a repeat are dropped.
    expect((await update(gm, VEILED, { revealedTo: [bId, gmId, strangerId, bId, aId] })).status).toBe(200);
    expect(tokenIn(await stored(), VEILED)?.revealedTo).toEqual([bId, aId]);
  });

  it('goes back to the mask at once for a player taken off the list, and unmasked to one put on it', async () => {
    const a = await server.connectAndAuth(aCookie, campaignId);
    const b = await server.connectAndAuth(bCookie, campaignId);
    type Changed = { mapData: { tokens: SentToken[] } };
    // The map re-sent after this change: a re-send left over from an earlier
    // test's change may still arrive first, carrying the figure as it was.
    const resent = (client: ClientSocket, name: string) => new Promise<Changed>((resolve, reject) => {
      const timer = setTimeout(() => { client.off('map.changed', on); reject(new Error(`no map.changed with the figure named "${name}"`)); }, 5000);
      const on = (event: Changed) => {
        if (tokenIn(event.mapData.tokens, VEILED)?.name !== name) return;
        clearTimeout(timer);
        client.off('map.changed', on);
        resolve(event);
      };
      client.on('map.changed', on);
    });
    try {
      let toA = resent(a, '');
      let toB = resent(b, 'Hooded Figure');
      expect((await update(gm, VEILED, { revealedTo: [bId] })).status).toBe(200);
      let [seenByA, seenByB] = await Promise.all([toA, toB]);
      expectMasked(tokenIn(seenByA.mapData.tokens, VEILED));
      expectUnmasked(tokenIn(seenByB.mapData.tokens, VEILED));
      expect(JSON.stringify(seenByA)).not.toContain('revealedTo');
      expect(JSON.stringify(seenByB)).not.toContain('revealedTo');

      // Shown to everyone, then obscured again: the list still holds B.
      toA = resent(a, 'Hooded Figure');
      toB = resent(b, 'Hooded Figure');
      expect((await update(gm, VEILED, { obscured: false })).status).toBe(200);
      [seenByA, seenByB] = await Promise.all([toA, toB]);
      expect(tokenIn(seenByA.mapData.tokens, VEILED)).toMatchObject({ obscured: false });
      expect(tokenIn(seenByB.mapData.tokens, VEILED)).toMatchObject({ obscured: false });

      toA = resent(a, '');
      toB = resent(b, 'Hooded Figure');
      expect((await update(gm, VEILED, { obscured: true })).status).toBe(200);
      [seenByA, seenByB] = await Promise.all([toA, toB]);
      expectMasked(tokenIn(seenByA.mapData.tokens, VEILED));
      expectUnmasked(tokenIn(seenByB.mapData.tokens, VEILED));
    } finally {
      a.disconnect();
      b.disconnect();
    }
  });

  it('reaches each player as they are sent it when moved on a lit map', async () => {
    const clients: ClientSocket[] = [];
    try {
      const [g, a, b] = await Promise.all([
        server.connectAndAuth(gmCookie, campaignId),
        server.connectAndAuth(aCookie, campaignId),
        server.connectAndAuth(bCookie, campaignId),
      ]);
      clients.push(g, a, b);
      const toA = waitForEvent<{ token: SentToken }>(a, 'token:appeared');
      const toB = waitForEvent<{ token: SentToken }>(b, 'token:appeared');
      g.emit('token.move.end', { tokenId: VEILED, mapId, x: 3, y: 2 });
      const [seenByA, seenByB] = await Promise.all([toA, toB]);
      expectUnmasked(seenByA.token);
      expectMasked(seenByB.token);
      expect(JSON.stringify(seenByA)).not.toContain('revealedTo');
      expect(JSON.stringify(seenByB)).not.toContain('revealedTo');
    } finally {
      for (const c of clients) c.disconnect();
    }
  });

  it('is named in the initiative order to that player alone', async () => {
    const clients: ClientSocket[] = [];
    try {
      const [g, a, b] = await Promise.all([
        server.connectAndAuth(gmCookie, campaignId),
        server.connectAndAuth(aCookie, campaignId),
        server.connectAndAuth(bCookie, campaignId),
      ]);
      clients.push(g, a, b);
      type State = { combatants: Array<{ tokenId: string; name: string }> };
      const toA = waitForEvent<State>(a, 'initiative.state');
      const toB = waitForEvent<State>(b, 'initiative.state');
      g.emit('initiative.add', { tokenId: VEILED, mapId });
      const [seenByA, seenByB] = await Promise.all([toA, toB]);
      expect(seenByA.combatants.find((c) => c.tokenId === VEILED)?.name).toBe('Hooded Figure');
      expect(seenByB.combatants.find((c) => c.tokenId === VEILED)?.name).not.toBe('Hooded Figure');
      expect(JSON.stringify(seenByA)).not.toContain('revealedTo');
      expect(JSON.stringify(seenByB)).not.toContain('revealedTo');
    } finally {
      for (const c of clients) c.disconnect();
      clearState(campaignId);
    }
  });

  it('is masked again in the order re-sent to a player taken off the list, or when obscured again', async () => {
    const clients: ClientSocket[] = [];
    type State = { combatants: Array<{ tokenId: string; name: string }> };
    // The order re-sent after this change: an earlier send may still arrive
    // first, carrying the figure as it was.
    const named = (client: ClientSocket, name: string) => new Promise<State>((resolve, reject) => {
      const timer = setTimeout(() => { client.off('initiative.state', on); reject(new Error(`no initiative.state with the figure named "${name}"`)); }, 5000);
      const on = (state: State) => {
        if (state.combatants.find((c) => c.tokenId === VEILED)?.name !== name) return;
        clearTimeout(timer);
        client.off('initiative.state', on);
        resolve(state);
      };
      client.on('initiative.state', on);
    });
    try {
      const [g, a] = await Promise.all([
        server.connectAndAuth(gmCookie, campaignId),
        server.connectAndAuth(aCookie, campaignId),
      ]);
      clients.push(g, a);
      let toA = named(a, 'Hooded Figure');
      g.emit('initiative.add', { tokenId: VEILED, mapId });
      await toA;

      toA = named(a, '');
      expect((await update(gm, VEILED, { revealedTo: [] })).status).toBe(200);
      expect(JSON.stringify(await toA)).not.toContain('Hooded Figure');

      toA = named(a, 'Hooded Figure');
      expect((await update(gm, VEILED, { obscured: false })).status).toBe(200);
      await toA;

      toA = named(a, '');
      expect((await update(gm, VEILED, { obscured: true })).status).toBe(200);
      expect(JSON.stringify(await toA)).not.toContain('Hooded Figure');
    } finally {
      for (const c of clients) c.disconnect();
      clearState(campaignId);
    }
  });
});

describe('copies of a map with a revealed token', () => {
  const copy = async (route: string, from = mapId) => {
    const res = await gm.post(`/api/campaigns/${campaignId}/maps/${from}/${route}`).send({});
    expect(res.status).toBe(201);
    const tokensOf = (await prisma.map.findUniqueOrThrow({ where: { id: res.body.map.id }, select: { tokens: true } })).tokens as unknown as SentToken[];
    return { id: res.body.map.id as string, veiled: tokensOf.find((t) => t.name === 'Hooded Figure') };
  };

  it('keep the list in a plain copy, and drop it in a scene template and a scene made from one', async () => {
    expect((await copy('duplicate')).veiled?.revealedTo).toEqual([aId]);
    const template = await copy('save-as-template');
    expect(template.veiled?.revealedTo).toEqual([]);
    expect(template.veiled?.obscured).toBe(true);
    // A template that holds a list anyway (written before, or by hand).
    await prisma.map.update({ where: { id: template.id }, data: { tokens: toJson(tokens()) } });
    expect((await copy('create-from-template', template.id)).veiled?.revealedTo).toEqual([]);
  });
});

describe('a token with its vision off', () => {
  it('sees nothing for its controller, and is still sent to them', async () => {
    // The owl, past the wall, is all B has that sees the lurker.
    expect(tokenIn((await fetchMap(playerB)).tokens, LURKER)).toBeDefined();

    expect((await update(gm, OWL, { visionEnabled: false })).status).toBe(200);
    const asB = await fetchMap(playerB);
    expect(tokenIn(asB.tokens, LURKER)).toBeUndefined();
    expect(tokenIn(asB.tokens, OWL)).toMatchObject({ name: 'Owl', visionEnabled: false });
    // Whether a token sees goes to its controller only.
    const asGm = await fetchMap(gm);
    expect(tokenIn(asGm.tokens, OWL)?.visionEnabled).toBe(false);
  });

  it('is created seeing unless the DM says otherwise', async () => {
    const res = await gm.post(`/api/campaigns/${campaignId}/maps/${mapId}/tokens`)
      .send({ name: 'Mule', position: { x: 1, y: 5 }, size: { width: 1, height: 1 }, visionEnabled: false, revealedTo: [aId, strangerId] });
    expect(res.status).toBe(201);
    expect(res.body.token).toMatchObject({ visionEnabled: false, revealedTo: [aId] });
    const plain = await gm.post(`/api/campaigns/${campaignId}/maps/${mapId}/tokens`)
      .send({ name: 'Cart', position: { x: 1, y: 6 }, size: { width: 1, height: 1 } });
    expect(plain.body.token).toMatchObject({ visionEnabled: true, revealedTo: [] });
  });
});
