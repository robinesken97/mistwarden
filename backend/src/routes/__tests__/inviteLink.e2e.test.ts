// Added for Mistwarden on 2027-01-01.
/**
 * A campaign's invitation link (services/inviteLinks.ts): who makes, reads and
 * ends it, what it opens and for whom, the accounts made through it, and that
 * the last place is given once.
 *
 * Each request comes from an address of its own (X-Forwarded-For), so no limit
 * is met but in the block about the link's own.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { createHash } from 'crypto';
import { once } from 'events';
import http from 'http';
import type { AddressInfo } from 'net';
import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { prisma, createTestUser, createTestCampaign, cleanupUsers, cleanupCampaigns, testEmail, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { captureLogs } from '../../__tests__/helpers/logCapture';
import { prisma as appPrisma } from '../../config/database';
import * as authService from '../../services/auth';
import { getSystemSettings } from '../../services/systemSettings';
import { BadInviteLinkError, registerByLink } from '../../services/inviteLinks';
import { BAD_INVITE_LINK_MESSAGE } from '../../middleware/inviteLinkLimiter';

jest.setTimeout(60000);

const app = createTestApp();
type Agent = ReturnType<typeof request.agent>;

const users: string[] = [];
const campaigns: string[] = [];
const emails: string[] = [];
let address = 0;
/** An address no other request of this file comes from. */
const from = () => { address += 1; return `10.77.${Math.floor(address / 250)}.${(address % 250) + 1}`; };

async function person(displayName: string): Promise<{ id: string; agent: Agent }> {
  const user = await createTestUser({ email: testEmail('link'), displayName });
  users.push(user.id);
  const agent = request.agent(app);
  expect((await agent.post('/api/auth/login').set('X-Forwarded-For', from()).send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
  return { id: user.id, agent };
}

async function table(name: string): Promise<string> {
  const campaign = await createTestCampaign(gm.id, { name });
  campaigns.push(campaign.id);
  await prisma.campaignMembership.create({ data: { campaignId: campaign.id, userId: gm.id, role: 'GM', characterIds: [] } });
  return campaign.id;
}

const makeLink = async (campaignId: string, body: object = {}) => {
  const res = await gm.agent.post(`/api/campaigns/${campaignId}/invite-link`).send(body);
  expect(res.status).toBe(201);
  return { token: (res.body.url as string).split('#')[1], body: res.body };
};
const open = (token: unknown, agent: Pick<Agent, 'post'> = request(app)) =>
  agent.post('/api/invitations/link').set('X-Forwarded-For', from()).send({ inviteToken: token });
const join = (token: unknown, agent: Agent) =>
  agent.post('/api/invitations/link/join').set('X-Forwarded-For', from()).send({ inviteToken: token });
const register = (token: unknown, over: object = {}) => {
  const email = testEmail('linkreg').toLowerCase();
  emails.push(email);
  return request(app).post('/api/auth/register').set('X-Forwarded-For', from())
    .send({ email, password: TEST_PASSWORD, displayName: 'New player', ...(token === undefined ? {} : { inviteToken: token }), ...over });
};
const uses = async (campaignId: string) => (await prisma.campaignInviteLink.findUnique({ where: { campaignId } }))?.uses;
const players = (campaignId: string) => prisma.campaignMembership.count({ where: { campaignId, role: 'PLAYER' } });
const refused = (res: request.Response) => {
  expect({ status: res.status, body: res.body }).toEqual({ status: 404, body: { error: 'Not Found', message: BAD_INVITE_LINK_MESSAGE } });
};

/** The server settings for this test alone: the stored row is shared by every suite. */
async function withSettings(over: object) {
  const settings = await getSystemSettings();
  jest.spyOn(appPrisma.systemSettings, 'findFirst').mockResolvedValue({ ...settings, allowRegistration: false, requireAdminApproval: false, inviteLinksCreateAccounts: true, ...over } as never);
}

let gm: { id: string; agent: Agent };
let ann: { id: string; agent: Agent };
let ben: { id: string; agent: Agent };

beforeAll(async () => {
  [gm, ann, ben] = [await person('Link DM'), await person('Ann'), await person('Ben')];
});
beforeEach(() => withSettings({}));
afterEach(() => { jest.restoreAllMocks(); });
afterAll(async () => {
  await cleanupCampaigns(campaigns);
  await prisma.user.deleteMany({ where: { email: { in: emails } } });
  await cleanupUsers(users);
  await prisma.$disconnect();
});

describe('making, reading and ending the link', () => {
  it('lasts 7 days for 6 people unless told otherwise, and answers the address and its QR code once', async () => {
    const id = await table('Defaults');
    const { token, body } = await makeLink(id);
    expect(body.url).toMatch(/\/join#[\w-]{43}$/);
    expect(body.qrCode).toMatch(/^data:image\/png;base64,/);
    expect(body.link).toMatchObject({ maxUses: 6, uses: 0, joined: 0, held: 0, gone: 0 });
    expect(new Date(body.link.expiresAt).getTime() - new Date(body.link.createdAt).getTime()).toBe(7 * 86_400_000);

    const read = await gm.agent.get(`/api/campaigns/${id}/invite-link`);
    expect(read.body).toEqual({ link: body.link, waiting: 0, canCreateAccount: true });
    expect(Buffer.from(token, 'base64url')).toHaveLength(32);
  });

  it('stores the hash of the token and never the token', async () => {
    const id = await table('Hash');
    const { token } = await makeLink(id);
    const row = await prisma.campaignInviteLink.findUniqueOrThrow({ where: { campaignId: id } });
    expect(row.tokenHash).toBe(createHash('sha256').update(token).digest('hex'));
    expect(JSON.stringify(row)).not.toContain(token);
    // What is stored is no link itself.
    refused(await open(row.tokenHash));
  });

  it.each([{ expiresInDays: 2 }, { expiresInDays: '7' }, { maxUses: 0 }, { maxUses: 21 }, { maxUses: 1.5 }])('refuses %j', async (body) => {
    const id = await table('Refused');
    expect((await gm.agent.post(`/api/campaigns/${id}/invite-link`).send(body)).status).toBe(400);
    expect(await uses(id)).toBeUndefined();
  });

  it('a new link ends the one before and starts its count again', async () => {
    const id = await table('Replaced');
    const first = await makeLink(id);
    expect((await join(first.token, ann.agent)).status).toBe(200);
    const second = await makeLink(id, { expiresInDays: 30, maxUses: 20 });
    expect(second.body.link).toMatchObject({ uses: 0, maxUses: 20 });
    refused(await open(first.token));
    expect((await open(second.token)).status).toBe(200);
  });

  it('turned off, it no longer works, and turning it off again answers the same', async () => {
    const id = await table('Off');
    const { token } = await makeLink(id);
    for (let i = 0; i < 2; i += 1) expect((await gm.agent.delete(`/api/campaigns/${id}/invite-link`)).status).toBe(200);
    refused(await open(token));
    refused(await join(token, ann.agent));
    expect((await gm.agent.get(`/api/campaigns/${id}/invite-link`)).body).toEqual({ link: null, waiting: 0, canCreateAccount: true });
  });

  it('is the DM\'s alone', async () => {
    const id = await table('DM alone');
    const { token } = await makeLink(id);
    await join(token, ann.agent);
    for (const agent of [ann.agent, ben.agent]) {
      const url = `/api/campaigns/${id}/invite-link`;
      expect([(await agent.get(url)).status, (await agent.post(url).send({})).status, (await agent.delete(url)).status]).toEqual([403, 403, 403]);
    }
    expect((await open(token)).status).toBe(200);
  });
});

describe('opening the link', () => {
  it('says the campaign, the DM and whether an account can be made, and nothing else', async () => {
    const id = await table('Opened');
    const { token } = await makeLink(id);
    const expected = { campaignName: 'Opened', gmName: 'Link DM', memberOf: null, canCreateAccount: true, needsApproval: false };
    expect((await open(token)).body).toEqual(expected);
    expect((await open(token, ann.agent)).body).toEqual(expected);
    await withSettings({ inviteLinksCreateAccounts: false, requireAdminApproval: true });
    expect((await open(token)).body).toEqual({ ...expected, canCreateAccount: false, needsApproval: true });
  });

  it('answers the same for a wrong, missing, old, used up or turned-off link, whichever way it is used', async () => {
    const [oldId, fullId, offId] = [await table('Secret old'), await table('Secret full'), await table('Secret off')];
    const [old, full, off] = [await makeLink(oldId), await makeLink(fullId, { maxUses: 1 }), await makeLink(offId)];
    await prisma.campaignInviteLink.update({ where: { campaignId: oldId }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await join(full.token, ben.agent)).status).toBe(200);
    await gm.agent.delete(`/api/campaigns/${offId}/invite-link`);

    for (const token of ['', 'nonsense', 'A'.repeat(43), { a: 1 }, null, old.token, full.token, off.token]) {
      refused(await open(token));
      refused(await open(token, ann.agent));
      refused(await join(token, ann.agent));
      refused(await register(token));
    }
    expect((await gm.agent.get(`/api/campaigns/${oldId}/invite-link`)).body).toEqual({ link: null, waiting: 0, canCreateAccount: true });
    expect((await gm.agent.get(`/api/campaigns/${fullId}/invite-link`)).body.link).toMatchObject({ uses: 1, maxUses: 1 });
  });
});

describe('joining with an account', () => {
  it('needs a sign-in', async () => {
    const { token } = await makeLink(await table('Signed out'));
    expect((await request(app).post('/api/invitations/link/join').send({ inviteToken: token })).status).toBe(401);
  });

  it('makes a player with a colour, counts once, and brings a member back to the campaign even when used up', async () => {
    const id = await table('Joined');
    const { token } = await makeLink(id, { maxUses: 1 });
    expect((await join(token, ann.agent)).body).toEqual({ campaignId: id, joined: true });
    expect(await prisma.campaignMembership.findUnique({ where: { userId_campaignId: { userId: ann.id, campaignId: id } } }))
      .toMatchObject({ role: 'PLAYER', characterIds: [], color: expect.any(String) });
    expect((await join(token, ann.agent)).body).toEqual({ campaignId: id, joined: false });
    expect((await open(token, ann.agent)).body.memberOf).toBe(id);
    // The DM opening their own link stays the DM.
    expect((await join(token, gm.agent)).body).toEqual({ campaignId: id, joined: false });
    expect(await uses(id)).toBe(1);
  });

  it('answers an invitation by name that was waiting', async () => {
    const id = await table('Both ways');
    await gm.agent.post(`/api/campaigns/${id}/invite`).send({ userId: ann.id });
    await join((await makeLink(id)).token, ann.agent);
    expect((await ann.agent.get('/api/invitations')).body.filter((i: { campaignId: string }) => i.campaignId === id)).toEqual([]);
  });

  it('does not let a removed member back in, until the DM invites them by name; one who left may return', async () => {
    const id = await table('Removed');
    const { token } = await makeLink(id);
    await join(token, ann.agent);
    await join(token, ben.agent);
    const removal = await gm.agent.delete(`/api/campaigns/${id}/members/${ann.id}`);
    expect([removal.status, removal.body.inviteLinkEnded]).toEqual([200, true]);
    expect((await ben.agent.post(`/api/campaigns/${id}/leave`)).status).toBe(200);

    // The link is off for everyone: the removed member may still have it.
    expect((await gm.agent.get(`/api/campaigns/${id}/invite-link`)).body.link).toBeNull();
    for (const agent of [ann.agent, ben.agent]) refused(await open(token, agent));
    refused(await open(token));
    refused(await join(token, ann.agent));
    // A new link is no way round it either.
    const next = await makeLink(id);
    refused(await open(next.token, ann.agent));
    refused(await join(next.token, ann.agent));
    expect((await join(next.token, ben.agent)).body.joined).toBe(true);

    const invited = await gm.agent.post(`/api/campaigns/${id}/invite`).send({ userId: ann.id });
    expect((await ann.agent.post(`/api/invitations/${invited.body.invitation.id}/accept`).send({ characterIds: [] })).status).toBe(200);
    expect(await prisma.campaignRemoval.count({ where: { campaignId: id } })).toBe(0);
  });
});

describe('a removal and the link', () => {
  it('says nothing of a link where none worked, and one who leaves does not end it', async () => {
    const id = await table('No link');
    const { token } = await makeLink(id, { maxUses: 1 });
    await join(token, ann.agent);
    // Used up already, so there was nothing to turn off.
    expect((await gm.agent.delete(`/api/campaigns/${id}/members/${ann.id}`)).body.inviteLinkEnded).toBe(false);
    const next = await makeLink(id);
    await join(next.token, ben.agent);
    await ben.agent.post(`/api/campaigns/${id}/leave`);
    expect((await open(next.token)).status).toBe(200);
  });

  it('withdrawing the invitation of an account that waits for approval is one; of anybody else it is not', async () => {
    await withSettings({ requireAdminApproval: true });
    const id = await table('Turned away');
    const { token } = await makeLink(id);
    expect((await register(token)).status).toBe(201);
    const waiting = await prisma.user.findUniqueOrThrow({ where: { email: emails[emails.length - 1] } });
    const named = await gm.agent.post(`/api/campaigns/${id}/invite`).send({ userId: ann.id });
    await join(token, ben.agent);
    // Who waits has a place and has not joined.
    expect((await gm.agent.get(`/api/campaigns/${id}/invite-link`)).body).toMatchObject({ waiting: 1, link: { uses: 2, joined: 1 } });

    const withdraw = (invitationId: string) => gm.agent.delete(`/api/campaigns/${id}/invitations/${invitationId}`);
    expect((await withdraw(named.body.invitation.id)).body.inviteLinkEnded).toBe(false);
    expect((await open(token)).status).toBe(200);

    const invitation = await prisma.campaignInvitation.findFirstOrThrow({ where: { campaignId: id, userId: waiting.id } });
    expect((await withdraw(invitation.id)).body.inviteLinkEnded).toBe(true);
    expect((await gm.agent.get(`/api/campaigns/${id}/invite-link`)).body).toEqual({ link: null, waiting: 0, canCreateAccount: true });
    expect((await withdraw(invitation.id)).status).toBe(404);

    // Approved later after all, a new link does not let them in.
    await prisma.user.update({ where: { id: waiting.id }, data: { isApproved: true } });
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').set('X-Forwarded-For', from()).send({ email: waiting.email, password: TEST_PASSWORD })).status).toBe(200);
    refused(await join((await makeLink(id)).token, agent));
  });
});

describe('creating an account with the link', () => {
  it('works while registration is closed, signs the person in and puts them in the campaign', async () => {
    const id = await table('New account');
    const { token } = await makeLink(id);
    expect((await register(undefined)).status).toBe(403);
    const res = await register(token);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ campaignId: id, user: { platformRole: 'USER', isApproved: true } });
    expect(res.headers['set-cookie']).toBeDefined();
    expect(await prisma.campaignMembership.count({ where: { campaignId: id, userId: res.body.user.id, role: 'PLAYER' } })).toBe(1);
    expect(await uses(id)).toBe(1);
  });

  it('is an ordinary account, whatever else the request asks for', async () => {
    const { token } = await makeLink(await table('Ordinary'));
    const res = await register(token, { platformRole: 'ADMIN', globalAssetManager: true, templateEditor: true, role: 'GM' });
    expect(res.status).toBe(201);
    expect(await prisma.user.findUniqueOrThrow({ where: { id: res.body.user.id }, include: { campaignMemberships: true } })).toMatchObject({
      platformRole: 'USER', globalAssetManager: false, templateEditor: false, campaignMemberships: [{ role: 'PLAYER' }],
    });
  });

  it.each(['ended', 'used up', 'replaced'])('refuses a link %s between opening the page and sending the form', async (how) => {
    const id = await table(`Between ${how}`);
    const { token } = await makeLink(id, { maxUses: 1 });
    expect((await open(token)).body.canCreateAccount).toBe(true);
    if (how === 'ended') await gm.agent.delete(`/api/campaigns/${id}/invite-link`);
    else if (how === 'replaced') await makeLink(id);
    else await join(token, ben.agent);
    refused(await register(token));
    // And as late as after the route's own first look, where only the transaction can see it.
    const prepared = { email: testEmail('late').toLowerCase(), displayName: 'Late', passwordHash: 'x' };
    await expect(registerByLink(token, prepared, true)).rejects.toBeInstanceOf(BadInviteLinkError);
    expect(await prisma.user.count({ where: { email: { in: [prepared.email, emails[emails.length - 1]] } } })).toBe(0);
  });

  it('tells the DM whether the link can create accounts', async () => {
    const id = await table('Told');
    const told = async () => (await gm.agent.get(`/api/campaigns/${id}/invite-link`)).body.canCreateAccount;
    await withSettings({ inviteLinksCreateAccounts: false });
    expect(await told()).toBe(false);
    await withSettings({ inviteLinksCreateAccounts: false, allowRegistration: true });
    expect(await told()).toBe(true);
    await withSettings({});
    expect(await told()).toBe(true);
  });

  it('follows the administrator\'s setting, and open registration keeps it possible', async () => {
    const id = await table('Setting');
    const { token } = await makeLink(id);
    await withSettings({ inviteLinksCreateAccounts: false });
    expect((await register(token)).status).toBe(403);
    expect(await uses(id)).toBe(0);
    await withSettings({ inviteLinksCreateAccounts: false, allowRegistration: true });
    expect((await register(token)).status).toBe(201);
  });

  it('keeps the rules for passwords, addresses and names, and a refused account takes no place', async () => {
    const id = await table('Rules');
    const { token } = await makeLink(id);
    const taken = await prisma.user.findUniqueOrThrow({ where: { id: ann.id } });
    for (const over of [{ password: 'short' }, { email: 'nobody' }, { displayName: ' ' }, { email: taken.email }]) {
      expect((await register(token, over)).status).toBe(400);
    }
    expect([await uses(id), await players(id)]).toEqual([0, 0]);
  });

  it('where approval is required, the account waits, holds its place, and finds the invitation once approved', async () => {
    await withSettings({ requireAdminApproval: true });
    const id = await table('Approval');
    const { token } = await makeLink(id, { maxUses: 1 });
    const res = await register(token);
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ pendingApproval: true, message: expect.any(String) });
    expect(res.headers['set-cookie']).toBeUndefined();
    expect([await uses(id), await players(id)]).toEqual([1, 0]);
    const email = emails[emails.length - 1];
    const signIn = (agent: Agent) => agent.post('/api/auth/login').set('X-Forwarded-For', from()).send({ email, password: TEST_PASSWORD });
    const agent = request.agent(app);
    expect((await signIn(agent)).status).toBe(403);

    await prisma.user.update({ where: { email }, data: { isApproved: true } });
    expect((await signIn(agent)).status).toBe(200);
    const [invitation] = (await agent.get('/api/invitations')).body;
    expect(invitation.campaignId).toBe(id);
    expect((await agent.post(`/api/invitations/${invitation.id}/accept`).send({ characterIds: [] })).status).toBe(200);
    expect(await players(id)).toBe(1);
  });
});

describe('the place of an account that waited for approval', () => {
  /** Somebody who registered by a link for one person, approved since, and signed in. */
  const approved = async (name: string) => {
    await withSettings({ requireAdminApproval: true });
    const id = await table(name);
    const { token } = await makeLink(id, { maxUses: 1 });
    expect((await register(token)).status).toBe(201);
    const user = await prisma.user.update({ where: { email: emails[emails.length - 1] }, data: { isApproved: true } });
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').set('X-Forwarded-For', from()).send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
    return { id, token, user, agent };
  };

  it('is theirs by the same link, used up or past its time, and costs no second one', async () => {
    const { id, token, user, agent } = await approved('One person');
    refused(await open(token));
    refused(await join(token, ann.agent));
    await prisma.campaignInviteLink.update({ where: { campaignId: id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await open(token, agent)).body).toMatchObject({ campaignName: 'One person', memberOf: null });
    expect((await join(token, agent)).body).toEqual({ campaignId: id, joined: true });
    expect([await uses(id), await players(id)]).toEqual([1, 1]);
    expect(await prisma.campaignInvitation.findFirstOrThrow({ where: { campaignId: id, userId: user.id } })).toMatchObject({ status: 'ACCEPTED' });

    // Once in, the place is spent: after leaving, the used-up link is as for anybody.
    await agent.post(`/api/campaigns/${id}/leave`);
    refused(await join(token, agent));
  });

  // Mistwarden (2027-01-01): the count is of those who joined, whatever became of the others.
  it('is named as held, and counts as joined once they come in, by the dashboard or by the link', async () => {
    const state = async (id: string) => (await gm.agent.get(`/api/campaigns/${id}/invite-link`)).body.link;
    const first = await approved('Held, then accepted');
    expect(await state(first.id)).toMatchObject({ uses: 1, joined: 0, held: 1 });
    const [invitation] = (await first.agent.get('/api/invitations')).body;
    expect((await first.agent.post(`/api/invitations/${invitation.id}/accept`).send({ characterIds: [] })).status).toBe(200);
    expect(await state(first.id)).toMatchObject({ uses: 1, joined: 1, held: 0 });
    await first.agent.post(`/api/campaigns/${first.id}/leave`);
    expect(await state(first.id)).toMatchObject({ uses: 1, joined: 1, held: 0 });

    const second = await approved('Held, then by the link');
    await join(second.token, second.agent);
    expect(await state(second.id)).toMatchObject({ uses: 1, joined: 1, held: 0 });
  });

  it('does not count as joined when they decline, are deleted, or came by the link before', async () => {
    const state = async (id: string) => (await gm.agent.get(`/api/campaigns/${id}/invite-link`)).body.link;
    const declined = await approved('Declined');
    const [invitation] = (await declined.agent.get('/api/invitations')).body;
    expect((await declined.agent.post(`/api/invitations/${invitation.id}/decline`)).status).toBe(200);
    expect(await state(declined.id)).toMatchObject({ uses: 1, joined: 0, held: 0, gone: 1 });

    const deleted = await approved('Deleted');
    await prisma.user.delete({ where: { id: deleted.user.id } });
    expect(await state(deleted.id)).toMatchObject({ uses: 1, joined: 0, held: 0, gone: 1 });

    const earlier = await approved('Earlier link');
    const next = await makeLink(earlier.id);
    expect((await join(next.token, earlier.agent)).body.joined).toBe(true);
    expect(await state(earlier.id)).toMatchObject({ uses: 0, joined: 0, held: 0, gone: 0 });
  });

  // Mistwarden (2027-01-01): both lock the campaign first. The campaign is held here until both wait for it, withdrawing first.
  it('goes to one of accepting and withdrawing at the same time, and neither fails', async () => {
    const { id, agent, user } = await approved('Both at once');
    const invitation = await prisma.campaignInvitation.findFirstOrThrow({ where: { campaignId: id, userId: user.id } });
    const waiting = async (count: number) => {
      for (let i = 0; i < 100; i += 1) {
        const [row] = await prisma.$queryRaw<Array<{ n: number }>>`
          SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`;
        if (row.n >= count) return;
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      throw new Error(`Fewer than ${count} requests wait for the campaign`);
    };
    const [withdrawn, accepted] = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "Campaign" WHERE id = ${id} FOR UPDATE`;
      const withdrawing = gm.agent.delete(`/api/campaigns/${id}/invitations/${invitation.id}`).then((res) => res);
      await waiting(1);
      const accepting = agent.post(`/api/invitations/${invitation.id}/accept`).send({ characterIds: [] }).then((res) => res);
      await waiting(2);
      return [withdrawing, accepting];
    }, { timeout: 15_000 }).then((both) => Promise.all(both));
    expect([withdrawn.status, accepted.status]).toEqual([200, 400]);
    expect(await players(id)).toBe(0);
  });

  it('counts somebody who leaves and comes back by the same link once, for one place', async () => {
    const id = await table('Back again');
    const { token } = await makeLink(id);
    for (let i = 0; i < 2; i += 1) {
      expect((await join(token, ann.agent)).body).toEqual({ campaignId: id, joined: true });
      expect((await gm.agent.get(`/api/campaigns/${id}/invite-link`)).body.link).toMatchObject({ uses: 1, joined: 1, gone: 0 });
      await ann.agent.post(`/api/campaigns/${id}/leave`);
    }
  });

  it('is not had by an invitation by name', async () => {
    const id = await table('By name');
    const { token } = await makeLink(id, { maxUses: 1 });
    await join(token, ben.agent);
    await gm.agent.post(`/api/campaigns/${id}/invite`).send({ userId: ann.id });
    refused(await join(token, ann.agent));
  });

  it('goes, and the link with it, when the DM withdraws the invitation after the approval', async () => {
    const { id, agent, user } = await approved('Withdrawn late');
    const next = await makeLink(id);
    const invitation = await prisma.campaignInvitation.findFirstOrThrow({ where: { campaignId: id, userId: user.id } });
    expect((await gm.agent.delete(`/api/campaigns/${id}/invitations/${invitation.id}`)).body.inviteLinkEnded).toBe(true);
    refused(await open(next.token));
    refused(await join((await makeLink(id)).token, agent));
  });
});

describe('the last place', () => {
  it('goes to one of many who ask at once, joining and registering alike', async () => {
    const id = await table('Race');
    const { token } = await makeLink(id, { maxUses: 3 });
    const rivals = await Promise.all(Array.from({ length: 6 }, (_, i) => person(`Rival ${i}`)));
    const answers = await Promise.all([...rivals.map((r) => join(token, r.agent)), ...Array.from({ length: 4 }, () => register(token))]);
    const won = answers.filter((res) => res.status === 200 || res.status === 201);
    expect(won).toHaveLength(3);
    for (const res of answers.filter((r) => !won.includes(r))) refused(res);
    expect([await uses(id), await players(id)]).toEqual([3, 3]);
    // Nobody who lost was left with an account.
    const made = await prisma.user.count({ where: { email: { in: emails.slice(-4) } } });
    expect(made).toBe(won.filter((res) => res.status === 201).length);
  });

  it('counts one person pressing twice once', async () => {
    const id = await table('Twice');
    const { token } = await makeLink(id);
    const answers = await Promise.all([join(token, ben.agent), join(token, ben.agent), join(token, ben.agent)]);
    expect(answers.map((res) => res.body.joined).sort()).toEqual([false, false, true]);
    expect([await uses(id), await players(id)]).toEqual([1, 1]);
  });
});

describe('the logs', () => {
  it('never hold the token, not when it is refused and not when the server fails', async () => {
    const id = await table('Logged');
    const { token } = await makeLink(id);
    const capture = captureLogs();
    await open(token);
    await open(`${token}x`);
    jest.spyOn(appPrisma, '$transaction').mockRejectedValue(new Error('database blip'));
    expect((await join(token, ann.agent)).status).toBe(500);
    expect((await register(token)).status).toBe(500);
    await capture.stop();
    const logs = capture.lines.join('\n');
    expect(logs).toContain('database blip');
    expect(logs).not.toContain(token);
  });
});

describe('the hourly limit on new accounts', () => {
  it('is not used up by a link that does not work, and is by an address already registered', async () => {
    const { token } = await makeLink(await table('Hourly'), { maxUses: 20 });
    const taken = (await prisma.user.findUniqueOrThrow({ where: { id: ann.id } })).email;
    const send = (inviteToken: string, email: string) => request(app).post('/api/auth/register').set('X-Forwarded-For', '10.79.0.1')
      .send({ email, password: TEST_PASSWORD, displayName: 'Hourly', inviteToken });
    for (let i = 0; i < 12; i += 1) refused(await send('wrong', `dead${i}@test.invalid`));
    for (let i = 0; i < 10; i += 1) expect((await send(token, taken)).status).toBe(400);
    expect((await send(token, taken)).status).toBe(429);
  });
});

describe('a request whose client hangs up before the answer', () => {
  it('counts as an account made from the address all the same', async () => {
    const { token } = await makeLink(await table('Hung up'));
    const taken = (await prisma.user.findUniqueOrThrow({ where: { id: ann.id } })).email;
    const body = JSON.stringify({ email: taken, password: TEST_PASSWORD, displayName: 'Hung up', inviteToken: token });
    const headers = { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), 'X-Forwarded-For': '10.79.0.2' };
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const { port } = server.address() as AddressInfo;
    // Held at the password's hash, so each is counted and none is answered when its client goes.
    let reached: () => void = () => undefined;
    let go: () => void = () => undefined;
    const held = jest.spyOn(authService, 'prepareRegistration').mockImplementation(async () => {
      reached();
      await new Promise<void>((resolve) => { go = resolve; });
      throw new authService.RegistrationError('Email already registered');
    });
    try {
      for (let i = 0; i < 10; i += 1) {
        const arrived = new Promise<void>((resolve) => { reached = resolve; });
        const closed = new Promise<void>((resolve) => { server.once('connection', (socket) => socket.once('close', () => resolve())); });
        const sent = http.request({ port, host: '127.0.0.1', method: 'POST', path: '/api/auth/register', headers, agent: false });
        sent.on('error', () => undefined);
        sent.end(body);
        await arrived;
        sent.destroy();
        await closed;
        go();
      }
    } finally {
      held.mockRestore();
      server.closeAllConnections();
      server.close();
    }
    const next = await request(app).post('/api/auth/register').set('X-Forwarded-For', '10.79.0.2').send(JSON.parse(body));
    expect(next.status).toBe(429);
  });
});

describe('the limit on links that do not work', () => {
  it('is one for opening, joining and registering, and leaves working links and a registration without one uncounted', async () => {
    const id = await table('Limited');
    const { token } = await makeLink(id);
    const address = '10.78.0.1';
    const post = (url: string, body: object, agent: Pick<Agent, 'post'> = request(app)) => agent.post(url).set('X-Forwarded-For', address).send(body);
    const account = { email: 'limited@test.invalid', password: TEST_PASSWORD, displayName: 'Limited' };
    for (let i = 0; i < 25; i += 1) expect((await post('/api/invitations/link', { inviteToken: token })).status).toBe(200);
    for (let i = 0; i < 18; i += 1) expect((await post('/api/invitations/link', { inviteToken: 'wrong' })).status).toBe(404);
    expect((await post('/api/invitations/link/join', { inviteToken: 'wrong' }, ann.agent)).status).toBe(404);
    expect((await post('/api/auth/register', { ...account, inviteToken: 'wrong' })).status).toBe(404);

    expect((await post('/api/invitations/link', { inviteToken: token })).status).toBe(429);
    expect((await post('/api/invitations/link/join', { inviteToken: token }, ann.agent)).status).toBe(429);
    expect((await post('/api/auth/register', { ...account, inviteToken: token })).status).toBe(429);
    expect((await post('/api/auth/register', account)).status).toBe(403);
  });
});
