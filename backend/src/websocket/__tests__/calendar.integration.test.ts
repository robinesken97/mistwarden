// Added for Mistwarden on 2027-01-01.
/**
 * The in-game date (services/calendar.ts): set by the DM, moved by `time.pass`, told to every member.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */
import { randomUUID } from 'crypto';
import type { Socket as ClientSocket } from 'socket.io-client';
import { prisma } from '../../config/database';
import { createWsTestServer, WsTestServer } from '../../__tests__/helpers/websocket-test-server';
import { passCalendar } from '../../services/calendar';

jest.setTimeout(30000);

const runId = randomUUID().slice(0, 8);
let server: WsTestServer;
let gmId: string, playerId: string, campaignId: string;
let gm: ClientSocket, player: ClientSocket;
const heard: unknown[] = [];
const stored = async () => (await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } })).calendar;

beforeAll(async () => {
  [gmId, playerId] = (await Promise.all(['gm', 'p'].map((n) => prisma.user.create({ data: { email: `date-${n}-${runId}@test.mistwarden.local`, passwordHash: 'x', displayName: `Date ${n}` } })))).map((u) => u.id);
  campaignId = (await prisma.campaign.create({ data: { name: `Date ${runId}`, ownerId: gmId, vibeSettings: {}, gameSystem: 'FIFTH_EDITION' } })).id;
  await prisma.campaignMembership.createMany({ data: [{ userId: gmId, campaignId, role: 'GM', characterIds: [] }, { userId: playerId, campaignId, role: 'PLAYER', characterIds: [] }] });
  server = await createWsTestServer();
  gm = await server.connectAndAuth(await server.loginAs(gmId), campaignId);
  player = await server.connectAndAuth(await server.loginAs(playerId), campaignId);
  player.on('calendar.updated', (data: unknown) => { heard.push(data); });
});

afterAll(async () => {
  gm?.disconnect();
  player?.disconnect();
  await server?.close();
  await prisma.campaign.deleteMany({ where: { id: campaignId } });
  await prisma.user.deleteMany({ where: { id: { in: [gmId, playerId] } } });
});

const pass = (payload: object) => gm.timeout(10000).emitWithAck('time.pass', payload) as Promise<{ ok: boolean }>;

it('moves with the time the DM lets pass, and every member is told', async () => {
  await prisma.campaign.update({ where: { id: campaignId }, data: { calendar: { day: 10, minute: 1430 } } });
  expect(await pass({ minutes: 60 })).toMatchObject({ ok: true });
  expect(await stored()).toEqual({ day: 11, minute: 50 });
  await new Promise((r) => setTimeout(r, 300));
  expect(heard).toContainEqual({ campaignId, calendar: { day: 11, minute: 50 } });
});

it('stays none where no calendar is kept', async () => {
  await prisma.$executeRaw`UPDATE "Campaign" SET "calendar" = NULL WHERE id = ${campaignId}`;
  await passCalendar(campaignId, 600);
  expect(await stored()).toBeNull();
});
