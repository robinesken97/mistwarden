// Added for Mistwarden on 2027-01-01.
/**
 * Invitation links that do not work, per address: 20 in 15 minutes, shared by
 * opening a link, joining with one and registering with one. Only a link that
 * does not work counts, so a whole table joining from one address is never
 * held up. A registration without a link is neither held nor counted.
 */

import type { NextFunction, Request, Response } from 'express';
import { addressKey, failureLimiter } from './failureLimiter';
import { BadInviteLinkError, checkInviteLink } from '../services/inviteLinks';

export const BAD_INVITE_LINKS_PER_WINDOW = 20;

/** What a request gives as its link's token; undefined for none. */
function givenToken(req: Request): unknown {
  const body: unknown = req.body;
  return typeof body === 'object' && body !== null ? (body as { inviteToken?: unknown }).inviteToken : undefined;
}

/** Whether the request carries a link, good or not, or is for a route that needs one. */
function usesLink(req: Request): boolean {
  return !req.path.endsWith('/register') || givenToken(req) !== undefined;
}

export const inviteLinkLimiter = failureLimiter({
  windowMs: 15 * 60 * 1000,
  max: BAD_INVITE_LINKS_PER_WINDOW,
  message: 'Too many invitation links that do not work, please try again later',
  key: (req) => (usesLink(req) ? `invite-link:${addressKey(req)}` : null),
});

/** The one answer for a link that is wrong, old, used up, turned off or not for this person. */
export const BAD_INVITE_LINK_MESSAGE = 'This invitation link does not work. Ask your DM for a new one.';

/** Answer and count `error` when it is a link that does not work, and say whether it was. */
export function answeredBadLink(req: Request, res: Response, error: unknown): boolean {
  if (!(error instanceof BadInviteLinkError)) return false;
  inviteLinkLimiter.recordFailure(req);
  res.status(404).json({ error: 'Not Found', message: BAD_INVITE_LINK_MESSAGE });
  return true;
}

/**
 * Before a registration is counted or a password hashed: refuse one with a
 * link that does not work. The transaction that makes the account looks at the
 * link again. A registration without a link goes on.
 */
export async function refuseDeadInviteLink(req: Request, res: Response, next: NextFunction): Promise<void> {
  const token = givenToken(req);
  if (token === undefined) {
    next();
    return;
  }
  try {
    await checkInviteLink(typeof token === 'string' ? token : '');
  } catch (error) {
    if (!answeredBadLink(req, res, error)) next(error);
    return;
  }
  next();
}
