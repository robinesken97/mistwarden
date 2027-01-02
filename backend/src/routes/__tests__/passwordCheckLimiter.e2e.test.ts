/**
 * Password checks made from a signed-in session have an attempt limit of their own.
 *
 * Changing the password, deleting the account and changing one's own email
 * each ask for the current password, and a wrong one counted only against the
 * general request limit of 300 a minute, so a stolen session could guess the
 * password through them. They now share one allowance of 10 wrong passwords
 * per 15 minutes for the account, from every address; a correct password
 * never counts. The limit is checked before the password is, so the refusal
 * is 429 and the password is not checked at all.
 *
 * Setting up two-factor sign-in, turning it off and making new backup codes ask
 * for the password too. Their own limit is per address, so they count here as
 * well: an account's allowance is the same whichever route asks.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import express from 'express';
import request from 'supertest';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { issueResetToken } from '../../services/passwordResetTokens';
import { newTotpSecret } from '../../utils/totp';
import { prisma, createTestUser, cleanupUsers, TEST_PASSWORD } from '../../__tests__/helpers/db';

jest.setTimeout(60000);

const app = express();
app.set('trust proxy', 1);
app.use(createTestApp());

const created: string[] = [];
let addressCounter = 0;
const freshAddress = () => {
  addressCounter += 1;
  return `10.75.${Math.floor(addressCounter / 250)}.${addressCounter % 250}`;
};

async function signedIn(): Promise<{ id: string; agent: request.Agent }> {
  const user = await createTestUser({ displayName: 'Password check' });
  created.push(user.id);
  const agent = request.agent(app).set('X-Forwarded-For', freshAddress());
  expect((await agent.post('/api/auth/login').send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
  return { id: user.id, agent };
}

const WRONG = 'wrong-password';
const LOCKED = { error: 'Rate Limited', message: 'Too many wrong passwords, please try again later' };

afterAll(async () => {
  await cleanupUsers(created);
  await prisma.$disconnect();
});

it('locks the three password checks together after ten wrong passwords, from any address', async () => {
  const { id, agent } = await signedIn();
  const from = () => agent.set('X-Forwarded-For', freshAddress());

  // Ten wrong passwords spread over the three checks, each from a new address.
  for (let i = 0; i < 4; i += 1) {
    expect((await from().post('/api/auth/change-password').send({ currentPassword: WRONG, newPassword: 'Another1!Cozy' })).status).toBe(401);
  }
  for (let i = 0; i < 3; i += 1) {
    expect((await from().delete('/api/auth/account').send({ password: WRONG })).status).toBe(401);
  }
  for (let i = 0; i < 3; i += 1) {
    expect((await from().put(`/api/users/${id}`).send({ email: `moved-${i}@test.invalid`, currentPassword: WRONG })).status).toBe(401);
  }

  const change = await from().post('/api/auth/change-password').send({ currentPassword: TEST_PASSWORD, newPassword: 'Another1!Cozy' });
  expect(change.status).toBe(429);
  expect(change.body).toEqual(LOCKED);
  expect((await from().delete('/api/auth/account').send({ password: TEST_PASSWORD })).status).toBe(429);
  // The password limit's own refusal, which the cap on email changes cannot give.
  const moved = await from().put(`/api/users/${id}`).send({ email: 'moved@test.invalid', currentPassword: TEST_PASSWORD });
  expect(moved.status).toBe(429);
  expect(moved.body).toEqual(LOCKED);

  // The password was never checked, so nothing changed and the session is still signed in.
  expect((await agent.get('/api/auth/me')).status).toBe(200);
  const stored = await prisma.user.findUniqueOrThrow({ where: { id }, select: { email: true } });
  expect(stored.email).not.toBe('moved@test.invalid');
});

it('counts the two-factor changes too, from any address', async () => {
  const { id, agent } = await signedIn();
  const from = () => agent.set('X-Forwarded-For', freshAddress());

  for (let i = 0; i < 4; i += 1) {
    expect((await from().post('/api/auth/mfa/setup').send({ password: WRONG })).status).toBe(401);
  }
  // Turned on behind the routes, for the two that need it on.
  const secret = newTotpSecret();
  await prisma.user.update({ where: { id }, data: { mfaEnabled: true, mfaSecret: secret } });
  for (let i = 0; i < 3; i += 1) {
    expect((await from().post('/api/auth/mfa/backup-codes').send({ password: WRONG })).status).toBe(401);
  }
  // A wrong code counts as a wrong password does: the password alone must not leave the code to be guessed.
  expect((await from().post('/api/auth/mfa/disable').send({ password: WRONG, token: '000000' })).status).toBe(401);
  for (let i = 0; i < 2; i += 1) {
    expect((await from().post('/api/auth/mfa/disable').send({ password: TEST_PASSWORD, token: 'not-it' })).status).toBe(401);
  }

  for (const [address, body] of [
    ['/api/auth/mfa/setup', { password: TEST_PASSWORD }],
    ['/api/auth/mfa/backup-codes', { password: TEST_PASSWORD }],
    ['/api/auth/mfa/disable', { password: TEST_PASSWORD, token: '000000' }],
    ['/api/auth/change-password', { currentPassword: TEST_PASSWORD, newPassword: 'Another1!Cozy' }],
  ] as const) {
    const res = await from().post(address).send(body);
    expect([address, res.status, res.body]).toEqual([address, 429, LOCKED]);
  }
  expect((await prisma.user.findUniqueOrThrow({ where: { id }, select: { mfaEnabled: true, mfaSecret: true } }))).toEqual({ mfaEnabled: true, mfaSecret: secret });
});

it('leaves other accounts and profile edits without a password alone', async () => {
  const locked = await signedIn();
  for (let i = 0; i < 10; i += 1) {
    expect((await locked.agent.post('/api/auth/change-password').send({ currentPassword: WRONG, newPassword: 'Another1!Cozy' })).status).toBe(401);
  }
  // A display-name change asks for no password and is not held back.
  expect((await locked.agent.put(`/api/users/${locked.id}`).send({ displayName: 'Still me' })).status).toBe(200);

  const other = await signedIn();
  expect((await other.agent.post('/api/auth/change-password').send({ currentPassword: WRONG, newPassword: 'Another1!Cozy' })).status).toBe(401);
});

it('never counts a correct password', async () => {
  const { agent } = await signedIn();
  let password = TEST_PASSWORD;
  for (let i = 0; i < 11; i += 1) {
    const next = `Rotated${i}!Cozy-password`;
    expect((await agent.post('/api/auth/change-password').send({ currentPassword: password, newPassword: next })).status).toBe(200);
    password = next;
  }
});

describe('a new password, and an administrator, clear the count', () => {
  const NEXT = 'Another1!Cozy';
  /** Ten wrong passwords from a session, each from its own address; the next check is refused. */
  async function lock(agent: request.Agent): Promise<void> {
    const change = () => agent.set('X-Forwarded-For', freshAddress()).post('/api/auth/change-password').send({ currentPassword: WRONG, newPassword: NEXT });
    for (let i = 0; i < 10; i += 1) expect((await change()).status).toBe(401);
    expect((await change()).status).toBe(429);
  }
  const signIn = async (email: string, password: string) => {
    const agent = request.agent(app).set('X-Forwarded-For', freshAddress());
    expect((await agent.post('/api/auth/login').send({ email, password })).status).toBe(200);
    return agent;
  };
  const emailOf = async (id: string) => (await prisma.user.findUniqueOrThrow({ where: { id } })).email;
  async function admin(): Promise<request.Agent> {
    const user = await createTestUser({ displayName: 'Password check admin', role: 'ADMIN' });
    created.push(user.id);
    return signIn(user.email, TEST_PASSWORD);
  }
  const replace = (agent: request.Agent, from: string) => agent.post('/api/auth/change-password').send({ currentPassword: from, newPassword: NEXT });

  it('lets the temporary password an administrator sets be replaced at once', async () => {
    const { id, agent } = await signedIn();
    await lock(agent);
    const reset = await (await admin()).post(`/api/users/${id}/reset-password`);
    expect(reset.status).toBe(200);
    const again = await signIn(await emailOf(id), reset.body.temporaryPassword);
    expect((await replace(again, reset.body.temporaryPassword)).status).toBe(200);
  });

  it('after a reset by link', async () => {
    const { id, agent } = await signedIn();
    await lock(agent);
    const token = await issueResetToken(id, 60_000);
    expect((await request(app).post('/api/auth/reset-password').set('X-Forwarded-For', freshAddress()).send({ token, newPassword: 'Linked1!Cozy' })).status).toBe(200);
    expect((await replace(await signIn(await emailOf(id), 'Linked1!Cozy'), 'Linked1!Cozy')).status).toBe(200);
  });

  it('after a password change', async () => {
    const { agent } = await signedIn();
    const wrong = () => agent.set('X-Forwarded-For', freshAddress()).delete('/api/auth/account').send({ password: WRONG });
    for (let i = 0; i < 9; i += 1) expect((await wrong()).status).toBe(401);
    expect((await replace(agent, TEST_PASSWORD)).status).toBe(200);
    for (let i = 0; i < 2; i += 1) expect((await wrong()).status).toBe(401);
  });

  it('when an administrator clears the sign-in lock', async () => {
    const { id, agent } = await signedIn();
    await lock(agent);
    expect((await (await admin()).delete(`/api/admin/users/${id}/sign-in-lock`)).status).toBe(200);
    expect((await replace(agent, TEST_PASSWORD)).status).toBe(200);
  });

  it('but not the wrong codes: a changed password gives no more guesses at turning two-factor off', async () => {
    const { id, agent } = await signedIn();
    await prisma.user.update({ where: { id }, data: { mfaEnabled: true, mfaSecret: newTotpSecret() } });
    const guess = (password: string) => agent.set('X-Forwarded-For', freshAddress()).post('/api/auth/mfa/disable').send({ password, token: 'not-it' });
    for (let i = 0; i < 5; i += 1) expect((await guess(TEST_PASSWORD)).status).toBe(401);
    expect((await replace(agent, TEST_PASSWORD)).status).toBe(200);
    expect((await guess(NEXT)).status).toBe(429);
  });
});
