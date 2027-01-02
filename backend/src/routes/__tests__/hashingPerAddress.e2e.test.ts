/**
 * One address may have at most two requests that hash or check a password
 * running at once.
 *
 * The server runs two hashes at once with fifty more waiting, first come
 * first served, and a correct password is never counted by the sign-in
 * limits. One address posting its own correct password to the sign-in, or to
 * the backup codes route (eleven hashes each), over and over could keep that
 * line full, and every other sign-in on the instance was answered 503. Now a
 * third request at once from one address is answered 429 and counts for
 * nothing, while another address still takes its turn in the line. A sign-in
 * waits for its address's turn instead, so that a household gets in, and
 * takes no place in the server's line while it does.
 *
 * Argon2's check is held open here until the test finishes it. The app
 * trusts one proxy hop, as app.ts sets up, so each address is sent in
 * X-Forwarded-For.
 *
 * Requires PostgreSQL at DATABASE_URL.
 */

import { EventEmitter } from 'events';
import request from 'supertest';
import argon2 from 'argon2';
import { createTestApp } from '../../__tests__/helpers/test-app';
import { mountedRoutes, routeKey } from '../../__tests__/helpers/routeInventory';
import { prisma, createTestUser, cleanupUsers, TEST_PASSWORD } from '../../__tests__/helpers/db';
import { prisma as appPrisma } from '../../config/database';
import { HASHING_AT_ONCE_MESSAGE, HASHING_PER_ADDRESS, SIGN_INS_WAITING, SIGN_INS_WAITING_IN_ALL, signInPerAddress, signInsWaiting } from '../../middleware/hashingPerAddress';

jest.setTimeout(30000);

const app = createTestApp();
const users: string[] = [];
let user: { id: string; email: string };
let addressCounter = 0;

/** An address no other case has used. */
const freshAddress = () => {
  addressCounter += 1;
  return `10.77.0.${addressCounter}`;
};

const signIn = (address: string, password = TEST_PASSWORD) =>
  request(app).post('/api/auth/login').set('X-Forwarded-For', address).send({ email: user.email, password });

/** Argon2 checks held open, finished by `finish`. */
const held: Array<(value: boolean) => void> = [];

const tick = () => new Promise((resolve) => setImmediate(resolve));

async function until(condition: () => boolean) {
  for (let i = 0; i < 500 && !condition(); i++) await new Promise((resolve) => setTimeout(resolve, 5));
  expect(condition()).toBe(true);
}

/** Finish the held checks in order, each as `value`, and those that start meanwhile. */
async function finish(value: boolean) {
  for (let i = 0; i < 200; i++) {
    if (held.length === 0) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      if (held.length === 0) return;
    }
    held.shift()?.(value);
    await tick();
  }
}

/** Finish the checks of these requests until each is answered: one that waited for its turn is checked only once another is done, however long that takes. */
async function finishAll(value: boolean, runs: ReadonlyArray<{ state: { res: request.Response | null }; done: Promise<request.Response> }>) {
  while (runs.some((r) => !r.state.res)) {
    held.shift()?.(value);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  return Promise.all(runs.map((r) => r.done));
}

/** Start a request, so it is sent at once, and note when it is answered. */
function start(test: request.Test) {
  const state: { res: request.Response | null } = { res: null };
  const done = test.then((res) => {
    state.res = res;
    return res;
  });
  return { state, done };
}

// An account of its own for each: wrong passwords count for the account as well (authLimiters).
beforeEach(async () => {
  user = await createTestUser({ displayName: 'Hashing per address' });
  users.push(user.id);
  jest.spyOn(argon2, 'verify').mockImplementation(() => new Promise<boolean>((resolve) => held.push(resolve)));
});

afterEach(async () => {
  await finish(false);
  jest.restoreAllMocks();
});

afterAll(async () => {
  await cleanupUsers(users);
  await prisma.$disconnect();
});

function expectRefused(res: request.Response) {
  expect({ status: res.status, body: res.body }).toEqual({ status: 429, body: { error: 'Rate Limited', message: HASHING_AT_ONCE_MESSAGE } });
  expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
}

it('a household of ten signs in at once from one address, two checked at a time', async () => {
  const a = freshAddress();
  const all = Array.from({ length: 10 }, () => start(signIn(a)));
  await until(() => held.length === 2);
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(all.map((r) => r.state.res)).toEqual(Array(10).fill(null));
  expect(held).toHaveLength(2);
  for (let done = 0; done < 10; done += 1) {
    await until(() => held.length > 0);
    expect(held.length).toBeLessThanOrEqual(2);
    held.shift()!(true);
  }
  expect((await Promise.all(all.map((r) => r.done))).map((r) => r.status)).toEqual(Array(10).fill(200));
});

it('twenty wrong passwords at once from one address are five tries, as one after the other', async () => {
  const a = freshAddress();
  const all = Array.from({ length: 20 }, () => start(signIn(a, 'wrong-password')));
  let checked = 0;
  jest.mocked(argon2.verify).mockImplementation(async () => { checked += 1; return false; });
  const answers = (await finishAll(false, all)).map((r) => r.status);
  expect(answers.filter((s) => s === 401)).toHaveLength(5);
  expect(answers.filter((s) => s === 429)).toHaveLength(15);
  expect(checked).toBeLessThanOrEqual(5);
  expect((await signIn(a, 'wrong-password')).status).toBe(429);
});

it('refuses a sign-in beyond those that may wait, and another address takes its turn beside them', async () => {
  const a = freshAddress();
  const all = Array.from({ length: HASHING_PER_ADDRESS + SIGN_INS_WAITING }, () => start(signIn(a)));
  await until(() => held.length === 2 && signInsWaiting() === SIGN_INS_WAITING);

  expectRefused(await signIn(a));

  // Another address is not refused: it waits for a turn behind the two.
  const other = start(signIn(freshAddress()));
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(other.state.res).toBeNull();
  expect(held).toHaveLength(2);

  for (const res of await finishAll(true, [...all, other])) expect(res.status).toBe(200);
  expect(signInsWaiting()).toBe(0);
});

it('refuses the sign-in that would wait beyond those of all addresses together, and lets one in that need not wait', () => {
  // The limiter itself: this many requests at once take a slow machine longer than they may wait.
  const ask = (address: string) => {
    const res: EventEmitter & { statusCode: number } = Object.assign(new EventEmitter(), { statusCode: 0, setHeader: () => undefined, status: (code: number) => { res.statusCode = code; return { json: () => undefined }; } });
    let admitted = false;
    signInPerAddress({ ip: address, socket: {} } as never, res as never, () => { admitted = true; });
    return { res, state: () => (admitted ? 'in' : res.statusCode || 'waits') };
  };
  const all = Array.from({ length: SIGN_INS_WAITING_IN_ALL / SIGN_INS_WAITING }, freshAddress)
    .flatMap((a) => Array.from({ length: HASHING_PER_ADDRESS + SIGN_INS_WAITING }, () => ask(a)));
  expect(signInsWaiting()).toBe(SIGN_INS_WAITING_IN_ALL);

  const late = freshAddress();
  const more = [ask(late), ask(late), ask(late)];
  expect(more.map((r) => r.state())).toEqual(['in', 'in', 429]);
  // A place in the line is free again once one leaves it.
  all[0].res.emit('finish');
  const next = ask(late);
  expect(next.state()).toBe('waits');

  for (const r of [...all, ...more, next]) r.res.emit('close');
  expect(signInsWaiting()).toBe(0);
});

it('counts the refusal as nothing: the address keeps its five wrong passwords', async () => {
  const a = freshAddress();
  const running = Array.from({ length: HASHING_PER_ADDRESS + SIGN_INS_WAITING }, () => start(signIn(a)));
  await until(() => held.length === 2 && signInsWaiting() === SIGN_INS_WAITING);
  for (let i = 0; i < 6; i++) expectRefused(await signIn(a, 'wrong-password'));
  await finishAll(true, running);

  jest.mocked(argon2.verify).mockResolvedValue(false);
  for (let i = 0; i < 5; i++) expect((await signIn(a, 'wrong-password')).status).toBe(401);
});

it('gives the place back when the answer is sent, and when the route fails', async () => {
  const a = freshAddress();
  const running = [start(signIn(a)), start(signIn(a))];
  await until(() => held.length === 2);
  await finishAll(true, running);

  // Two sign-ins that fail inside the server.
  jest.spyOn(appPrisma.user, 'findUnique').mockRejectedValueOnce(new Error('database gone')).mockRejectedValueOnce(new Error('database gone'));
  expect((await signIn(a)).status).toBe(500);
  expect((await signIn(a)).status).toBe(500);

  // Both places are free again: two more run, and only a third waits.
  const again = [start(signIn(a)), start(signIn(a)), start(signIn(a))];
  await until(() => held.length === 2 && signInsWaiting() === 1);
  for (const res of await finishAll(true, again)) expect(res.status).toBe(200);
});

it('a sign-in that waits leaves the line as its client goes away', async () => {
  const a = freshAddress();
  const running = [start(signIn(a)), start(signIn(a))];
  await until(() => held.length === 2);
  // A server of its own: the one supertest starts for a request stays open where that is never answered.
  const server = app.listen(0);
  const gone = request(server).post('/api/auth/login').set('X-Forwarded-For', a).send({ email: user.email, password: TEST_PASSWORD });
  gone.then(() => undefined, () => undefined);
  await until(() => signInsWaiting() === 1);
  gone.abort();
  await until(() => signInsWaiting() === 0);
  await new Promise((resolve) => server.close(resolve));
  for (const res of await finishAll(true, running)) expect(res.status).toBe(200);
});

it('holds the backup codes route, eleven hashes a request, to two at once', async () => {
  const a = freshAddress();
  const me = request.agent(app);
  jest.mocked(argon2.verify).mockRestore();
  expect((await me.post('/api/auth/login').set('X-Forwarded-For', a).send({ email: user.email, password: TEST_PASSWORD })).status).toBe(200);
  await prisma.user.update({ where: { id: user.id }, data: { mfaEnabled: true, mfaSecret: 'JBSWY3DPEHPK3PXP' } });
  jest.spyOn(argon2, 'verify').mockImplementation(() => new Promise<boolean>((resolve) => held.push(resolve)));

  const ask = () => me.post('/api/auth/mfa/backup-codes').set('X-Forwarded-For', a).send({ password: TEST_PASSWORD });
  const running = [start(ask()), start(ask())];
  await until(() => held.length === 2);
  expectRefused(await ask());

  for (const res of await finishAll(false, running)) expect(res.status).toBe(401);
  await prisma.user.update({ where: { id: user.id }, data: { mfaEnabled: false, mfaSecret: null } });
});

it('is on every route that hashes or checks a password', () => {
  const capped = mountedRoutes(app)
    .filter((route) => route.handlers.some((h) => typeof h === 'function' && h.name === 'hashingPerAddress'))
    .map(routeKey)
    .sort();
  expect(capped).toEqual([
    'DELETE /api/auth/account',
    'POST /api/admin/users',
    'POST /api/admin/users/invite',
    'POST /api/auth/change-password',
    'POST /api/auth/login',
    'POST /api/auth/mfa/backup-codes',
    'POST /api/auth/mfa/disable',
    'POST /api/auth/mfa/setup',
    'POST /api/auth/mfa/verify',
    'POST /api/auth/mfa/verify-login',
    'POST /api/auth/register',
    'POST /api/auth/reset-password',
    'POST /api/setup/init',
    'POST /api/users/:id/reset-password',
    'PUT /api/users/:id',
  ]);
});
