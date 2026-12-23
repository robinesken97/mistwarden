/**
 * Deleting a campaign reaches the connections still on it.
 *
 * The row and its memberships go in one cascade, but the sockets that had
 * authenticated into the campaign kept its id and role and stayed in its
 * room: they could still relay pings to each other, every write they tried
 * failed against the missing row, and the campaign's combat state stayed in
 * memory. Each is now told the campaign was deleted and dropped from it.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, TEST_PASSWORD } from '../../__tests__/helpers/db';
import {
  createWsTestServer,
  expectNoEvent,
  waitForEvent,
  WsTestServer,
} from '../../__tests__/helpers/websocket-test-server';
import { getState, setState } from '../../websocket/initiativeState';

jest.setTimeout(20000);

const app = createTestApp();
let server: WsTestServer;
let ownerId: string;
let playerId: string;
let campaignId: string;
let mapId: string;
let owner: ReturnType<typeof request.agent>;
let ownerCookie: string;
let playerCookie: string;

beforeAll(async () => {
  const stamp = Date.now();
  const ownerUser = await createTestUser({ email: `del-owner-${stamp}@test.mistwarden.local`, displayName: 'Owner' });
  const playerUser = await createTestUser({ email: `del-player-${stamp}@test.mistwarden.local`, displayName: 'Player' });
  ownerId = ownerUser.id;
  playerId = playerUser.id;
  const campaign = await createTestCampaign(ownerId, { name: `Doomed ${stamp}` });
  campaignId = campaign.id;
  await prisma.campaignMembership.createMany({
    data: [
      { userId: ownerId, campaignId, role: 'GM', characterIds: [] },
      { userId: playerId, campaignId, role: 'PLAYER', characterIds: [] },
    ],
  });
  const map = await prisma.map.create({
    data: {
      campaignId, name: 'Doomed Map', imageUrl: '/api/assets/maps/x', baseLayerUrl: '/api/assets/maps/x',
      width: 8, height: 8, gridSize: 50, annotations: [], tokens: [],
    },
  });
  mapId = map.id;
  // Pings on the map the table is on reach players.
  await prisma.campaign.update({ where: { id: campaignId }, data: { currentMapId: mapId } });
  owner = request.agent(app);
  expect((await owner.post('/api/auth/login').send({ email: ownerUser.email, password: TEST_PASSWORD })).status).toBe(200);
  server = await createWsTestServer();
  [ownerCookie, playerCookie] = await Promise.all([server.loginAs(ownerId), server.loginAs(playerId)]);
});

afterAll(async () => {
  await server.close();
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await cleanupUsers([ownerId, playerId]);
  await prisma.$disconnect();
});

describe('DELETE /api/campaigns/:campaignId with members connected', () => {
  it('tells every connection the campaign was deleted, cuts them off from each other, forgets its combat state, and takes what was drawn on its maps', async () => {
    const gm = await server.connectAndAuth(ownerCookie, campaignId);
    const player = await server.connectAndAuth(playerCookie, campaignId);

    // Live before: a ping crosses the room, and combat state exists.
    const crossed = waitForEvent(player, 'map.pinged');
    gm.emit('map.ping', { mapId, x: 1, y: 1 });
    await expect(crossed).resolves.toMatchObject({ x: 1, y: 1 });
    setState(campaignId, { active: true, round: 3, currentTokenId: null, combatants: [] });
    const drawing = await prisma.mapDrawing.create({
      data: { mapId, authorId: playerId, kind: 'line', color: '#e8a33c', width: 2, points: [[0, 0], [40, 40]] },
    });

    const told = { campaignId, reason: 'campaign-deleted', message: 'This campaign was deleted.' };
    const gmTold = waitForEvent(gm, 'campaign.access.revoked');
    const playerTold = waitForEvent(player, 'campaign.access.revoked');
    const res = await owner.delete(`/api/campaigns/${campaignId}`);
    expect(res.status).toBe(200);
    await expect(gmTold).resolves.toEqual(told);
    await expect(playerTold).resolves.toEqual(told);

    // Dead after: nothing crosses, and the state is gone.
    const silence = expectNoEvent(player, 'map.pinged', 500);
    gm.emit('map.ping', { mapId, x: 2, y: 2 });
    await expect(silence).resolves.toBeUndefined();
    expect(getState(campaignId).active).toBe(false);
    expect(getState(campaignId).round).toBe(0);
    // The campaign's maps went with it, and what was drawn on them.
    expect(await prisma.mapDrawing.findUnique({ where: { id: drawing.id } })).toBeNull();

    gm.disconnect();
    player.disconnect();
  });
});

it('takes a hidden concentration save off the sheets it leaves behind, and nothing else', async () => {
  const { id } = await createTestCampaign(ownerId, { name: `Hidden saves ${Date.now()}` });
  const open = { dc: 12, damage: 25 };
  const sheet = (pendingSaves: unknown[]) => ({ hp: { current: 9, maximum: 20 }, concentration: { spell: 'Fly', pendingSaves } });
  const make = (data: object, campaignId: string | null = id) => prisma.character.create({ data: { userId: playerId, campaignId, name: 'Reed', gameSystem: 'FIFTH_EDITION', data } });
  const stored = async (characterId: string) => (await prisma.character.findUniqueOrThrow({ where: { id: characterId } })).data;
  const hidden = { dc: 15, damage: 30, hidden: true };
  const plain = { hp: { current: 9, maximum: 20 }, concentration: null };
  const [mixed, only, none, away] = [await make(sheet([hidden, open, hidden])), await make(sheet([hidden])), await make(plain), await make(sheet([hidden]), null)];

  expect((await owner.delete(`/api/campaigns/${id}`)).status).toBe(200);

  expect(await stored(mixed.id)).toEqual(sheet([open]));
  expect(await stored(only.id)).toEqual(sheet([]));
  expect(await stored(none.id)).toEqual(plain);
  expect(await stored(away.id)).toEqual(sheet([hidden]));
});
