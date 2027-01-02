/**
 * At most two requests that hash or check a password at once from one
 * address.
 *
 * The server runs HASH_SLOTS hashes at once with HASH_QUEUE_MAX more waiting,
 * first come first served (services/auth.ts), and a correct password is never
 * counted by the sign-in limits. So one address posting its own correct
 * password to the sign-in again and again, or asking for new backup codes
 * (eleven hashes each), could keep that line full, and every other sign-in on
 * the instance was answered 503. Holding each address to two requests in it
 * leaves the rest of the line for everyone else.
 *
 * A third request at once from the address is answered 429 with a message and
 * Retry-After, and counts against nothing; a sign-in waits for its turn first
 * (signInPerAddress), as a household signs in together. It is not hashed while
 * it waits, and a wrong password counts as before. A place is given back when the
 * answer is sent or the client goes away, however the route ended, so only
 * requests still running are counted. Counted under the address as the other
 * limiters count it (failureLimiter's addressKey). Kept in memory; a restart
 * forgets it and loses nothing.
 */

import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { addressKey, FAILURE_LIMITER_WAIT_MS, waitDeadline } from './failureLimiter';

/** Requests that hash or check a password one address may have running at once. */
export const HASHING_PER_ADDRESS = 2;

/** What a third request at once is told. */
export const HASHING_AT_ONCE_MESSAGE = 'Too many password checks from your address at once. Please try again in a moment.';

/** The Retry-After sent with that refusal, in seconds. */
const RETRY_SECONDS = 2;

/** Sign-ins of one address that may wait for its two places: with them a household of ten and more signs in at once. */
export const SIGN_INS_WAITING = 10;

/** Those of every address together: each one that waits holds a request open, and many addresses would hold many. Beyond them a sign-in is refused at once. */
export const SIGN_INS_WAITING_IN_ALL = 100;

const running = new Map<string, number>();
/** The sign-ins waiting for a place of their address, in the order they came. An address is here only while one waits. */
const waiting = new Map<string, Array<() => void>>();

/** How many sign-ins wait, of every address. */
export const signInsWaiting = (): number => [...waiting.values()].reduce((sum, line) => sum + line.length, 0);

/** How many requests that hash are running for this request's address; for the tests. */
export function hashingRunningFor(req: Request): number {
  return running.get(addressKey(req)) ?? 0;
}

function refuse(res: Response): void {
  res.setHeader('Retry-After', String(RETRY_SECONDS));
  res.status(429).json({ error: 'Rate Limited', message: HASHING_AT_ONCE_MESSAGE });
}

/** Take a place of the address, given back with the answer: to the sign-in that has waited longest, else to nobody. */
function take(key: string, res: Response, next: NextFunction): void {
  running.set(key, (running.get(key) ?? 0) + 1);
  let released = false;
  const release = (): void => {
    if (released) return;
    released = true;
    const left = (running.get(key) ?? 1) - 1;
    if (left <= 0) running.delete(key);
    else running.set(key, left);
    waiting.get(key)?.[0]?.();
  };
  res.on('finish', release);
  res.on('close', release);
  next();
}

function hold(req: Request, res: Response, next: NextFunction): void {
  const key = addressKey(req);
  if ((running.get(key) ?? 0) >= HASHING_PER_ADDRESS) return refuse(res);
  take(key, res, next);
}

/** On every route that always hashes or checks a password. */
export const hashingPerAddress: RequestHandler = function hashingPerAddress(req, res, next) {
  hold(req, res, next);
};

/**
 * On the sign-in: the third of one address waits for a place, at most SIGN_INS_WAITING of them (SIGN_INS_WAITING_IN_ALL of every address) and no longer than the limiters
 * behind it let a request wait (failureLimiter). It is hashed no sooner and takes no place in the server's line.
 */
export const signInPerAddress: RequestHandler = function hashingPerAddress(req, res, next) {
  const key = addressKey(req);
  if ((running.get(key) ?? 0) < HASHING_PER_ADDRESS) return take(key, res, next);
  const line = waiting.get(key) ?? [];
  if (line.length >= SIGN_INS_WAITING || signInsWaiting() >= SIGN_INS_WAITING_IN_ALL) return refuse(res);
  const leave = (): void => {
    clearTimeout(timer);
    res.off('close', leave);
    const at = line.indexOf(admit);
    if (at !== -1) line.splice(at, 1);
    if (line.length === 0 && waiting.get(key) === line) waiting.delete(key);
  };
  const admit = (): void => {
    leave();
    take(key, res, next);
  };
  const timer = setTimeout(() => {
    leave();
    refuse(res);
  }, Math.max(0, waitDeadline(req, FAILURE_LIMITER_WAIT_MS) - Date.now()));
  res.on('close', leave);
  line.push(admit);
  waiting.set(key, line);
};

/**
 * On a route that hashes only for some requests (a backup code at the code
 * step, a password confirmed on a profile edit): those are held to the limit,
 * and the others neither held nor counted.
 */
export function hashingPerAddressWhen(hashes: (req: Request) => boolean): RequestHandler {
  return function hashingPerAddress(req, res, next) {
    if (!hashes(req)) {
      next();
      return;
    }
    hold(req, res, next);
  };
}
