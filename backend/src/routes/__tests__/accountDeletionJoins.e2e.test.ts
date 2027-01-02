// Added for Mistwarden on 2027-01-01.
/**
 * An account deleted at the moment it joins a campaign or is handed a DM seat: whichever came first is done, the other is
 * told so, and neither ends in a deadlock.
 *
 * One request is held back inside its transaction while the other runs into what it has locked. It is held past
 * PostgreSQL's deadlock_timeout (1 s), so that in a deadlock the one held back is the one ended, every time.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import request from 'supertest';
import type express from 'express';
import { createPrismaClient } from '../../config/prismaClient';

// Imported once the app's client is set below, as in gmSeatRaces.e2e.test.ts.
type Helpers = typeof import('../../__tests__/helpers/db');
let helpers: Helpers;
let createInviteLink: typeof import('../../services/inviteLinks').createInviteLink;
let app: express.Express;
const appClient = createPrismaClient();
const watcher = createPrismaClient();
const TEST_PASSWORD = 'TestPass1!Cozy';

jest.setTimeout(30000);

/** What is held back once, after it ran, and what is started meanwhile. */
let hold: { model: string; operation: string; id: string; start: () => void } | null = null;

const waiting = async () => Number((await watcher.$queryRaw<Array<{ n: bigint }>>`
  SELECT count(*) AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`)[0].n);

beforeAll(async () => {
  (global as unknown as { prisma?: unknown }).prisma = appClient.$extends({
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          const answer = await query(args);
          const held = hold;
          if (held && held.model === model && held.operation === operation && JSON.stringify(args).includes(held.id)) {
            hold = null;
            held.start();
            for (const end = Date.now() + 5000; Date.now() < end && (await waiting()) === 0;) await new Promise((r) => setTimeout(r, 20));
            await new Promise((r) => setTimeout(r, 1200));
          }
          return answer;
        },
      },
    },
  });
  helpers = require('../../__tests__/helpers/db') as Helpers;
  ({ createInviteLink } = require('../../services/inviteLinks') as typeof import('../../services/inviteLinks'));
  const { createTestApp } = require('../../__tests__/helpers/test-app') as typeof import('../../__tests__/helpers/test-app');
  app = createTestApp();
});

const users: string[] = [];
const campaigns: string[] = [];

afterAll(async () => {
  await helpers.cleanupCampaigns(campaigns);
  await helpers.cleanupUsers(users);
  await helpers.prisma.$disconnect();
  await Promise.all([appClient.$disconnect(), watcher.$disconnect()]);
});
afterEach(() => { hold = null; });

const person = async (displayName: string) => {
  const user = await helpers.createTestUser({ displayName });
  users.push(user.id);
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
  return { id: user.id, agent };
};
const table = async () => {
  const [dm, guest] = [await person('Joins DM'), await person('Joins Guest')];
  const campaignId = (await helpers.createTestCampaign(dm.id)).id;
  campaigns.push(campaignId);
  await helpers.prisma.campaignMembership.create({ data: { campaignId, userId: dm.id, role: 'GM' } });
  const invite = () => helpers.prisma.campaignInvitation.create({ data: { campaignId, userId: guest.id } });
  const remove = () => guest.agent.delete('/api/auth/account').send({ password: TEST_PASSWORD });
  return { dm, guest, campaignId, invite, remove };
};
const link = async (campaignId: string) => (await createInviteLink(campaignId, { expiresInDays: 7, maxUses: 5 })).url.split('#')[1];
/** Send `first` and, once it is held, `second`: both answers. */
async function race(at: { model: string; operation: string; id: string }, first: request.Test, second: () => request.Test): Promise<[request.Response, request.Response]> {
  let other: Promise<request.Response> | undefined;
  hold = { ...at, start: () => { other = second().then((r) => r); } };
  const answer = await first;
  expect(other).toBeDefined();
  return [answer, (await other)!];
}
const isThere = async (id: string) => (await helpers.prisma.user.count({ where: { id } })) === 1;
const members = async (campaignId: string) => (await helpers.prisma.campaignMembership.findMany({ where: { campaignId } })).map((m) => [m.userId, m.role]);

it('joins by an invitation and then goes with the account, when the join came first', async () => {
  const t = await table();
  const { id } = await t.invite();
  const [joined, deleted] = await race({ model: 'CampaignInvitation', operation: 'updateMany', id }, t.guest.agent.post(`/api/invitations/${id}/accept`).send({}), t.remove);
  expect([joined.status, deleted.status]).toEqual([200, 200]);
  expect(await isThere(t.guest.id)).toBe(false);
  expect(await members(t.campaignId)).toEqual([[t.dm.id, 'GM']]);
});

it('joins by a link likewise, with an invitation waiting beside it', async () => {
  const t = await table();
  await t.invite();
  const inviteToken = await link(t.campaignId);
  const [joined, deleted] = await race({ model: 'CampaignInvitation', operation: 'updateMany', id: t.guest.id }, t.guest.agent.post('/api/invitations/link/join').send({ inviteToken }), t.remove);
  expect([joined.status, deleted.status]).toEqual([200, 200]);
  expect(await members(t.campaignId)).toEqual([[t.dm.id, 'GM']]);
});

/**
 * A race the deletion wins. PostgreSQL may turn the deletion back once for what a neighbouring test reads and writes (a serialization
 * failure): the join then goes first and the repeated deletion takes it along, which is right too, and the race is run again.
 */
async function deletionFirst(join: (t: Awaited<ReturnType<typeof table>>) => Promise<() => request.Test>) {
  for (let tries = 1; ; tries += 1) {
    const t = await table();
    const [deleted, joined] = await race({ model: 'User', operation: 'delete', id: t.guest.id }, t.remove(), await join(t));
    expect([deleted.status, await isThere(t.guest.id), await members(t.campaignId)]).toEqual([200, false, [[t.dm.id, 'GM']]]);
    if (joined.status !== 200 || tries === 4) return joined;
  }
}

it('says that the account was deleted, when the deletion came first', async () => {
  const gone = { error: 'Unauthorized', message: 'Your account was deleted.' };
  const joined = await deletionFirst(async (t) => {
    const { id } = await t.invite();
    return () => t.guest.agent.post(`/api/invitations/${id}/accept`).send({});
  });
  expect([joined.status, joined.body]).toEqual([401, gone]);
  const byLink = await deletionFirst(async (t) => {
    const inviteToken = await link(t.campaignId);
    return () => t.guest.agent.post('/api/invitations/link/join').send({ inviteToken });
  });
  expect([byLink.status, byLink.body]).toEqual([401, gone]);
}, 60000);

it('hands the DM seat over and then refuses the deletion, or says that the account is no member any more', async () => {
  const t = await table();
  const handOver = (of: typeof t) => of.dm.agent.put(`/api/campaigns/${of.campaignId}/gm`).send({ userId: of.guest.id });
  await helpers.prisma.campaignMembership.create({ data: { campaignId: t.campaignId, userId: t.guest.id, role: 'PLAYER' } });
  const [handed, refused] = await race({ model: 'CampaignMembership', operation: 'update', id: t.guest.id }, handOver(t), t.remove);
  expect([handed.status, refused.status]).toEqual([200, 409]);
  expect(await isThere(t.guest.id)).toBe(true);

  const u = await table();
  await helpers.prisma.campaignMembership.create({ data: { campaignId: u.campaignId, userId: u.guest.id, role: 'PLAYER' } });
  const [deleted, tooLate] = await race({ model: 'User', operation: 'delete', id: u.guest.id }, u.remove(), () => handOver(u));
  expect([deleted.status, tooLate.status, tooLate.body.message]).toEqual([200, 404, 'That user is not a member of this campaign']);
  expect(await members(u.campaignId)).toEqual([[u.dm.id, 'GM']]);
});
