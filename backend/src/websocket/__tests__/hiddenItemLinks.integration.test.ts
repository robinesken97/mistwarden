/**
 * A sheet sent over the socket carries a link to a hidden library item only
 * to the GM and to the member whose character holds it: another player gets
 * the row (name, quantity) without the hidden item's id.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { randomUUID } from 'crypto';
import { prisma } from '../../config/database';
import { createWsTestServer, waitForEvent, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { emitCharacterUpdated } from '../utils';
import { toJson } from '../../utils/prisma-json';

jest.setTimeout(20000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
const userIds: string[] = [];
let campaignId: string;

afterAll(async () => {
  await server?.close();
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.$disconnect();
});

it('sends the holder and the GM the link, and another player the row without it', async () => {
  const [gm, holder, other] = await Promise.all(['gm', 'holder', 'other'].map((name) =>
    prisma.user.create({ data: { email: `hidden-${name}-${runId}@test.mistwarden.local`, passwordHash: 'not-used-by-socket-auth', displayName: name } })));
  userIds.push(gm.id, holder.id, other.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Hidden ${runId}`, ownerId: gm.id, vibeSettings: {} } })).id;
  const secret = await prisma.itemTemplate.create({ data: { name: `Whisper Key ${runId}`, campaignId, hidden: true, kind: 'wondrous' } });
  const hero = await prisma.character.create({
    data: {
      userId: holder.id, campaignId, name: 'Hero', gameSystem: 'FIFTH_EDITION',
      data: toJson({ inventory: [{ name: 'Whisper Key', quantity: 1, libraryItemId: secret.id, libraryAppliedId: secret.id }] }),
    },
  });
  await prisma.campaignMembership.createMany({
    data: [
      { userId: gm.id, campaignId, role: 'GM', characterIds: [] },
      { userId: holder.id, campaignId, role: 'PLAYER', characterIds: [hero.id] },
      { userId: other.id, campaignId, role: 'PLAYER', characterIds: [] },
    ],
  });

  server = await createWsTestServer();
  const sockets = await Promise.all([gm, holder, other].map(async (u) => server.connectAndAuth(await server.loginAs(u.id), campaignId)));
  const received = sockets.map((s) => waitForEvent<{ character: { data: unknown } }>(s, 'character.updated'));
  await emitCharacterUpdated(campaignId, hero, { characterId: hero.id });
  const [toGm, toHolder, toOther] = (await Promise.all(received)).map((e) => JSON.stringify(e.character.data));

  expect(toGm).toContain(secret.id);
  expect(toHolder).toContain(secret.id);
  expect(toOther).not.toContain(secret.id);
  expect(toOther).toContain('Whisper Key');
  sockets.forEach((s) => s.disconnect());
});
