/**
 * A roll made for a token is named by the token, on the server.
 *
 * - The client used to send the name it showed, and a hidden token's roll
 *   went out under whatever it sent. A roll naming `tokenId` and `mapId` now
 *   goes under the placeholder where the token may not be named in front of
 *   the table (tokenPublicName's rule), whatever name the client sends, and
 *   the token's own name is stored as `realName` for the GM. A player is
 *   never sent it: not live, not in the history.
 * - A hidden token's roll is secret unless the roller says otherwise, so the
 *   table is not told that something hidden acts. The GM's explicit choice
 *   wins.
 * - Every GM membership is a GM here (there is no separate co-GM role): a
 *   second GM is sent the real name too, on the audit copy of a secret roll.
 * - A player naming a token they are not sent gets an ordinary roll, so the
 *   roll cannot tell them the token exists or is hidden.
 * - Rolls from before the column read as having no real name.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import request from 'supertest';
import type { Socket as ClientSocket } from 'socket.io-client';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, cleanupCampaigns, cleanupUsers, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { createWsTestServer, waitForEvent, expectNoEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { toJson } from '../../utils/prisma-json';
import { clearState } from '../../websocket/initiativeState';

jest.setTimeout(60000);

type Payload = Record<string, unknown>;

const app = createTestApp();
const runId = randomUUID().slice(0, 8);
const SECRET_NAME = `Lurker ${runId}`;
let server: WsTestServer;
let campaignId: string;
let mapId: string;
const ids = { gm: '', gm2: '', p1: '', p2: '' };
const cookies = { gm: '', gm2: '', p1: '', p2: '' };
let gmRest: ReturnType<typeof request.agent>;
let playerRest: ReturnType<typeof request.agent>;
let gm: ClientSocket;
let gm2: ClientSocket;
let p1: ClientSocket;
let p2: ClientSocket;

const base = () => `/api/campaigns/${campaignId}`;
const token = (id: string, extra: Record<string, unknown> = {}) => ({
  id, name: SECRET_NAME, imageUrl: '', position: { x: 1, y: 1 }, size: { width: 1, height: 1 }, layer: 'token',
  visible: true, controlledBy: null, rotation: 0, conditions: [], metadata: {}, ...extra,
});

/** Neither the real name nor the key that would carry it. */
function expectMasked(payload: Payload) {
  expect(payload).not.toHaveProperty('realName');
  expect(JSON.stringify(payload)).not.toContain(SECRET_NAME);
}

beforeAll(async () => {
  const users = await Promise.all(
    (['gm', 'gm2', 'p1', 'p2'] as const).map((who) => createTestUser({ email: `realname-${who}-${runId}@test.mistwarden.local`, displayName: `Real ${who}` }))
  );
  [ids.gm, ids.gm2, ids.p1, ids.p2] = users.map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Real names ${runId}`, ownerId: ids.gm, status: 'ACTIVE', vibeSettings: {} } })).id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: ids.gm, campaignId, role: 'GM', characterIds: [] },
      { userId: ids.gm2, campaignId, role: 'GM', characterIds: [] },
      { userId: ids.p1, campaignId, role: 'PLAYER', characterIds: [] },
      { userId: ids.p2, campaignId, role: 'PLAYER', characterIds: [] },
    ],
  });
  mapId = (await prisma.map.create({
    data: {
      fogEnabled: false,
      campaignId, name: 'Shown', imageUrl: '', baseLayerUrl: '', width: 10, height: 10, gridSize: 50, annotations: [],
      tokens: toJson([
        token('named-off', { nameHidden: true }),
        token('hidden', { visible: false }),
        token('veiled', { obscured: true }),
        { ...token('plain'), name: 'Wolf' },
      ]),
    },
  })).id;
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });

  gmRest = request.agent(app);
  expect((await gmRest.post('/api/auth/login').send({ email: users[0].email, password: TEST_PASSWORD })).status).toBe(200);
  playerRest = request.agent(app);
  expect((await playerRest.post('/api/auth/login').send({ email: users[2].email, password: TEST_PASSWORD })).status).toBe(200);

  server = await createWsTestServer();
  for (const who of ['gm', 'gm2', 'p1', 'p2'] as const) cookies[who] = await server.loginAs(ids[who]);
});

beforeEach(async () => {
  [gm, gm2, p1, p2] = await Promise.all((['gm', 'gm2', 'p1', 'p2'] as const).map((who) => server.connectAndAuth(cookies[who], campaignId)));
});

afterEach(() => {
  [gm, gm2, p1, p2].forEach((c) => c.disconnect());
});

afterAll(async () => {
  clearState(campaignId);
  await server?.close();
  await prisma.diceRoll.deleteMany({ where: { campaignId } });
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: null } });
  await prisma.map.deleteMany({ where: { campaignId } });
  await cleanupCampaigns([campaignId]);
  await cleanupUsers(Object.values(ids));
  await prisma.$disconnect();
});

describe('a roll for a token whose name is kept from the table', () => {
  it('goes to the players under the placeholder, whatever name the client sends, and to the DM with the real name', async () => {
    const heard = [waitForEvent<Payload>(p1, 'dice.rolled'), waitForEvent<Payload>(p2, 'dice.rolled')];
    const toGm = waitForEvent<Payload>(gm, 'dice.rolled');
    const toGm2 = waitForEvent<Payload>(gm2, 'dice.rolled');
    gm.emit('dice.roll', { expression: '1d20', purpose: 'Stealth', characterName: SECRET_NAME, tokenId: 'named-off', mapId });

    for (const roll of await Promise.all(heard)) {
      expect(roll).toMatchObject({ characterName: 'Unknown creature', secret: false });
      expectMasked(roll);
    }
    const gmRoll = await toGm;
    expect(gmRoll).toMatchObject({ characterName: 'Unknown creature', realName: SECRET_NAME });
    expect(await toGm2).toMatchObject({ id: gmRoll.id, realName: SECRET_NAME });
    expect(await prisma.diceRoll.findUniqueOrThrow({ where: { id: gmRoll.id as string } })).toMatchObject({ characterName: 'Unknown creature', realName: SECRET_NAME });
  });

  it('puts the placeholder for the name in the purpose and label too, and keeps the kind', async () => {
    const heard = [waitForEvent<Payload>(p1, 'dice.rolled'), waitForEvent<Payload>(p2, 'dice.rolled')];
    const toGm = waitForEvent<Payload>(gm, 'dice.rolled');
    gm.emit('dice.roll', { expression: '1d20', purpose: `${SECRET_NAME} Initiative`, kind: 'initiative', label: SECRET_NAME, tokenId: 'veiled', mapId });
    for (const roll of await Promise.all(heard)) {
      expect(roll).toMatchObject({ purpose: 'Unknown creature Initiative', kind: 'initiative', label: 'Unknown creature' });
      expectMasked(roll);
    }
    const gmRoll = await toGm;
    const history = await playerRest.get(`${base()}/dice-rolls`);
    const replayed = history.body.rolls.find((r: Payload) => r.id === gmRoll.id);
    expect(replayed).toMatchObject({ kind: 'initiative', label: 'Unknown creature' });
    expectMasked(replayed);
  });

  it('refuses a kind it does not know', async () => {
    const res = await gmRest.post(`${base()}/dice-rolls`).send({ expression: '1d20', kind: 'spell' });
    expect(res.status).toBe(400);
  });

  it('keeps the client\'s label and stores no real name for a token the table may name', async () => {
    const heard = waitForEvent<Payload>(p1, 'dice.rolled');
    const res = await gmRest.post(`${base()}/dice-rolls`).send({ expression: '1d20', characterName: 'Wolf', tokenId: 'plain', mapId });
    expect(res.status).toBe(201);
    expect(await heard).toMatchObject({ characterName: 'Wolf', secret: false });
    expect(await prisma.diceRoll.findUniqueOrThrow({ where: { id: res.body.roll.id } })).toMatchObject({ realName: null });
  });
});

describe('a roll for a hidden token', () => {
  it('is secret by default: no player is sent anything, the DM the roll with the real name', async () => {
    const silent = [p1, p2].flatMap((p) => [expectNoEvent(p, 'dice.rolled', 500), expectNoEvent(p, 'dice.rolled.secret', 500)]);
    const toGm = waitForEvent<Payload>(gm, 'dice.rolled');
    const audit = waitForEvent<Payload>(gm2, 'dice.rolled.secret');
    const res = await gmRest.post(`${base()}/dice-rolls`).send({ expression: '1d20', tokenId: 'hidden', mapId });
    expect(res.status).toBe(201);
    expect(res.body.roll).toMatchObject({ secret: true, characterName: 'Unknown creature', realName: SECRET_NAME });
    expect(await toGm).toMatchObject({ id: res.body.roll.id, secret: true, realName: SECRET_NAME });
    expect(await audit).toMatchObject({ id: res.body.roll.id, realName: SECRET_NAME, isAuditView: true });
    await Promise.all(silent);
  });

  it('is public when the DM says so, still masked for the players', async () => {
    const heard = [waitForEvent<Payload>(p1, 'dice.rolled'), waitForEvent<Payload>(p2, 'dice.rolled')];
    gm.emit('dice.roll', { expression: '1d20', secret: false, tokenId: 'hidden', mapId });
    for (const roll of await Promise.all(heard)) {
      expect(roll).toMatchObject({ secret: false, characterName: 'Unknown creature' });
      expectMasked(roll);
    }
  });

  it('is an ordinary roll when a player names it, which they are not sent', async () => {
    const heard = waitForEvent<Payload>(p2, 'dice.rolled');
    const own = waitForEvent<Payload>(p1, 'dice.rolled');
    p1.emit('dice.roll', { expression: '1d20', characterName: 'Mine', tokenId: 'hidden', mapId });
    const roll = await own;
    expect(roll).toMatchObject({ secret: false, characterName: 'Mine' });
    expectMasked(roll);
    expectMasked(await heard);
    expect(await prisma.diceRoll.findUniqueOrThrow({ where: { id: roll.id as string } })).toMatchObject({ realName: null, secret: false });
  });
});

describe('a player rolling for an obscured token they are sent', () => {
  it('is named by the placeholder, the real name to the DM alone', async () => {
    const toGm = waitForEvent<Payload>(gm, 'dice.rolled');
    const own = waitForEvent<Payload>(p1, 'dice.rolled');
    p1.emit('dice.roll', { expression: '1d20', characterName: SECRET_NAME, tokenId: 'veiled', mapId });
    const roll = await own;
    expect(roll).toMatchObject({ characterName: 'Unknown creature' });
    expectMasked(roll);
    expect(await toGm).toMatchObject({ characterName: 'Unknown creature', realName: SECRET_NAME });
  });
});

describe('an initiative roll for an obscured token', () => {
  it('stores the real name and sends it to the DM alone', async () => {
    clearState(campaignId);
    const heard = waitForEvent<Payload>(p1, 'dice.rolled');
    const toGm = waitForEvent<Payload>(gm, 'dice.rolled');
    gm.emit('initiative.roll', { tokenId: 'veiled', mapId });
    const roll = await heard;
    expect(roll).toMatchObject({ characterName: 'Unknown creature' });
    expectMasked(roll);
    expect(await toGm).toMatchObject({ realName: SECRET_NAME });
    expect(await prisma.diceRoll.findUniqueOrThrow({ where: { id: roll.id as string } })).toMatchObject({ realName: SECRET_NAME });
  });
});

describe('the history', () => {
  it('serves the real name to the DM and never to a player, and an old roll reads as none', async () => {
    const old = await prisma.diceRoll.create({ data: { campaignId, userId: ids.gm, expression: '1d4', result: 2, breakdown: {}, characterName: 'Old' } });
    const masked = await prisma.diceRoll.create({
      data: { campaignId, userId: ids.gm, expression: '1d6', result: 3, breakdown: {}, characterName: 'Unknown creature', realName: SECRET_NAME },
    });

    const asGm = await gmRest.get(`${base()}/dice-rolls?limit=100`);
    expect(asGm.status).toBe(200);
    const byId = new Map<string, Payload>(asGm.body.rolls.map((r: Payload) => [r.id, r]));
    expect(byId.get(old.id)).toMatchObject({ realName: null });
    expect(byId.get(masked.id)).toMatchObject({ realName: SECRET_NAME });

    const asPlayer = await playerRest.get(`${base()}/dice-rolls?limit=100`);
    expect(asPlayer.status).toBe(200);
    expect(asPlayer.body.rolls.map((r: Payload) => r.id)).toContain(masked.id);
    for (const roll of asPlayer.body.rolls) expect(roll).not.toHaveProperty('realName');
    expect(JSON.stringify(asPlayer.body)).not.toContain(SECRET_NAME);
  });
});
