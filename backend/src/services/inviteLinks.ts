// Added for Mistwarden on 2027-01-01.
/**
 * A campaign's invitation link: one address that brings a new player to the
 * table, with an account they have or one they make through it.
 *
 * A campaign has one link at most, so a new one ends the one before. The token
 * is 256 random bits and only its SHA-256 is stored, as for password reset
 * links (services/passwordResetTokens.ts), so the link is shown once, when it
 * is made. It stands behind the `#` of the address, which a browser sends
 * neither to the server nor to another site, and comes back in a request body.
 *
 * Whoever uses a link is checked in the transaction that gives them the place.
 * It locks the campaign's row and the link's, so two people never share the
 * last place. Every reason a link does not work is one BadInviteLinkError, and
 * the routes give it one answer.
 */

import crypto from 'crypto';
import qrcode from 'qrcode';
import type { Prisma, User } from '@prisma/client';
import { prisma } from '../config/database';
import { broadcastToCampaign } from '../websocket/utils';
import logger from '../utils/logger';
import { createRegisteredUser, type PreparedRegistration } from './auth';
import { getAppUrl } from './email';
import { lockMemberColors, nextMemberColor } from './memberColor';
import { hashResetToken } from './passwordResetTokens';
import { getSystemSettings } from './systemSettings';
import { standingInvitation } from '../utils/invitationState';
import { AccountGoneError, holdAccount } from '../utils/holdAccount';

/** A link that is wrong, old, used up, turned off, or not for the person using it. Says nothing of which. */
export class BadInviteLinkError extends Error {
  constructor() {
    super('The invitation link does not work');
    this.name = 'BadInviteLinkError';
  }
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** What the GM sees of their link. */
const LINK_SELECT = { createdAt: true, expiresAt: true, maxUses: true, uses: true, joined: true } as const satisfies Prisma.CampaignInviteLinkSelect;
/**
 * `gone`: places taken by somebody who declined, or whose account was deleted, before they came in.
 * `held`: places kept for accounts made with the link and approved, whose people have not come in yet.
 */
export type InviteLinkState = Prisma.CampaignInviteLinkGetPayload<{ select: typeof LINK_SELECT }> & { held: number; gone: number };

type LinkRow = { campaignId: string; tokenHash: string; expiresAt: Date; maxUses: number; uses: number };

/**
 * The campaign's link while its time runs, used up or not; null without one.
 * `joined` counts those who joined with it, also where they left since.
 * Somebody who created an account with it and has not come in yet has taken a
 * place and not joined; one who declines, or whose account is deleted, never does.
 */
export async function readInviteLink(campaignId: string): Promise<InviteLinkState | null> {
  const link = await prisma.campaignInviteLink.findFirst({ where: { campaignId, expiresAt: { gt: new Date() } }, select: LINK_SELECT });
  if (!link) return null;
  const coming = await prisma.campaignInvitation.findMany({
    where: { campaignId, status: 'PENDING', viaLink: true, createdAt: { gte: link.createdAt } },
    select: { user: { select: { isApproved: true } } },
  });
  return { ...link, held: coming.filter((i) => i.user.isApproved).length, gone: Math.max(0, link.uses - link.joined - coming.length) };
}

/** Make the campaign's link, ending the one before. The address and its QR code are in this answer alone. */
export async function createInviteLink(
  campaignId: string,
  { expiresInDays, maxUses }: { expiresInDays: number; maxUses: number }
): Promise<{ link: InviteLinkState; url: string; qrCode: string }> {
  const token = crypto.randomBytes(32).toString('base64url');
  const url = `${getAppUrl()}/join#${token}`;
  const qrCode = await qrcode.toDataURL(url, { width: 480, margin: 2 });
  const now = Date.now();
  const fields = {
    tokenHash: hashResetToken(token),
    createdAt: new Date(now),
    expiresAt: new Date(now + expiresInDays * DAY_MS),
    maxUses,
    uses: 0,
    joined: 0,
    joinedIds: [],
  };
  const link = await prisma.campaignInviteLink.upsert({
    where: { campaignId },
    create: { campaignId, ...fields },
    update: fields,
    select: LINK_SELECT,
  });
  return { link: { ...link, held: 0, gone: 0 }, url, qrCode };
}

/** Turn the campaign's link off, if it has one. */
export async function endInviteLink(campaignId: string): Promise<void> {
  await prisma.campaignInviteLink.deleteMany({ where: { campaignId } });
}

/**
 * Somebody the GM does not want in: remember it, and turn the link off, which
 * they may still have or pass on. Yields whether a link that worked was ended,
 * for the GM to be told. Part of the removal's own transaction.
 */
export async function shutOut(tx: Prisma.TransactionClient, campaignId: string, userId: string): Promise<boolean> {
  await tx.campaignRemoval.upsert({
    where: { campaignId_userId: { campaignId, userId } },
    create: { campaignId, userId },
    update: { removedAt: new Date() },
  });
  const link = await tx.campaignInviteLink.findUnique({ where: { campaignId } });
  await tx.campaignInviteLink.deleteMany({ where: { campaignId } });
  return !!link && isLive(link);
}

/**
 * Withdraw a pending invitation; null when there is none. One that came from
 * the link, for an account that had to wait for approval, shuts that person
 * out of the link as a removal does, approved meanwhile or not.
 */
export async function withdrawInvitation(campaignId: string, invitationId: string): Promise<{ inviteLinkEnded: boolean } | null> {
  return prisma.$transaction(async (tx) => {
    // The campaign first, as joining and accepting lock it: two at once wait for each other and neither fails.
    await lockMemberColors(tx, campaignId);
    const invitation = await tx.campaignInvitation.findFirst({
      where: { id: invitationId, campaignId, status: 'PENDING' },
      select: { userId: true, viaLink: true },
    });
    const { count } = await tx.campaignInvitation.deleteMany({ where: { id: invitationId, campaignId, status: 'PENDING' } });
    if (!invitation || count === 0) return null;
    return { inviteLinkEnded: invitation.viaLink && (await shutOut(tx, campaignId, invitation.userId)) };
  });
}

/** How many accounts made with a link wait for an administrator before they can join. */
export async function countWaiting(campaignId: string): Promise<number> {
  return prisma.campaignInvitation.count({ where: { campaignId, ...standingInvitation(), user: { isApproved: false } } });
}

/** Whether `row` is the link `hash` names, compared in constant time. */
function isNamed(row: LinkRow | null | undefined, hash: string): row is LinkRow {
  return !!row && crypto.timingSafeEqual(Buffer.from(row.tokenHash), Buffer.from(hash));
}

const isLive = (row: Pick<LinkRow, 'expiresAt' | 'uses' | 'maxUses'>) => row.expiresAt.getTime() > Date.now() && row.uses < row.maxUses;

const isMember = async (db: Prisma.TransactionClient, campaignId: string, userId: string) =>
  (await db.campaignMembership.count({ where: { campaignId, userId } })) > 0;

const wasRemoved = async (db: Prisma.TransactionClient, campaignId: string, userId: string) =>
  (await db.campaignRemoval.count({ where: { campaignId, userId } })) > 0;

/** The invitation of somebody who created their account through the link and has not joined since: the place it took is theirs. */
const heldPlace = (db: Prisma.TransactionClient, campaignId: string, userId: string) =>
  db.campaignInvitation.findFirst({ where: { campaignId, userId, status: 'PENDING', viaLink: true }, select: { createdAt: true } });

/** Whether somebody with a live link may create an account. */
export function linkMayCreateAccount(settings: { allowRegistration: boolean; inviteLinksCreateAccounts: boolean }): boolean {
  return settings.allowRegistration || settings.inviteLinksCreateAccounts;
}

export interface OpenedLink {
  campaignName: string;
  gmName: string | null;
  /** The campaign's id for somebody already in it, null for everyone else. */
  memberOf: string | null;
  canCreateAccount: boolean;
  /** Whether an account made here waits for an administrator first. */
  needsApproval: boolean;
}

/**
 * What the link opens, for `userId` or somebody not signed in. A member, and
 * somebody whose place is held, get in even by a link that is used up or past
 * its time.
 */
export async function openInviteLink(token: string, userId: string | null): Promise<OpenedLink> {
  const hash = hashResetToken(token);
  const row = await prisma.campaignInviteLink.findUnique({ where: { tokenHash: hash } });
  if (!isNamed(row, hash)) throw new BadInviteLinkError();
  const member = userId !== null && (await isMember(prisma, row.campaignId, userId));
  if (!member) {
    if (userId !== null && (await wasRemoved(prisma, row.campaignId, userId))) throw new BadInviteLinkError();
    if (!isLive(row) && !(userId !== null && (await heldPlace(prisma, row.campaignId, userId)))) throw new BadInviteLinkError();
  }

  const [campaign, settings] = await Promise.all([
    prisma.campaign.findUnique({
      where: { id: row.campaignId },
      select: { name: true, memberships: { where: { role: 'GM' }, take: 1, select: { user: { select: { displayName: true } } } } },
    }),
    getSystemSettings(),
  ]);
  if (!campaign) throw new BadInviteLinkError();
  return {
    campaignName: campaign.name,
    gmName: campaign.memberships[0]?.user.displayName ?? null,
    memberOf: member ? row.campaignId : null,
    canCreateAccount: linkMayCreateAccount(settings),
    needsApproval: settings.requireAdminApproval,
  };
}

/**
 * The link's row, locked until the transaction ends, or null. The campaign's
 * row is locked first, the order in which deleting a campaign takes the two.
 */
async function lockLink(tx: Prisma.TransactionClient, hash: string): Promise<LinkRow | null> {
  const found = await tx.campaignInviteLink.findUnique({ where: { tokenHash: hash }, select: { campaignId: true } });
  if (!found) return null;
  await lockMemberColors(tx, found.campaignId);
  // By the hash again: a new link, or Turn off, may have come first.
  const [row] = await tx.$queryRaw<LinkRow[]>`
    SELECT "campaignId", "tokenHash", "expiresAt", "maxUses", "uses" FROM "CampaignInviteLink" WHERE "tokenHash" = ${hash} FOR UPDATE`;
  return isNamed(row, hash) ? row : null;
}

const takePlace = (tx: Prisma.TransactionClient, campaignId: string) =>
  tx.campaignInviteLink.update({ where: { campaignId }, data: { uses: { increment: 1 } } });

/**
 * Count somebody as joined with the campaign's link: the one that stood at
 * `since`, when they took their place. A link made after it is not theirs.
 * One who left and comes back by it is counted already.
 */
export const countJoined = (tx: Prisma.TransactionClient, campaignId: string, userId: string, since: Date) =>
  tx.campaignInviteLink.updateMany({
    where: { campaignId, createdAt: { lte: since }, NOT: { joinedIds: { has: userId } } },
    data: { joined: { increment: 1 }, joinedIds: { push: userId } },
  });

const addPlayer = async (tx: Prisma.TransactionClient, campaignId: string, userId: string) =>
  tx.campaignMembership.create({
    data: { userId, campaignId, role: 'PLAYER', characterIds: [], color: await nextMemberColor(tx, campaignId) },
  });

/** Join with an account that exists. A member, and somebody whose place is held, take none and get in even by a used-up link. */
export async function joinByLink(token: string, userId: string): Promise<{ campaignId: string; joined: boolean }> {
  const hash = hashResetToken(token);
  return prisma.$transaction(async (tx) => {
    if (!(await holdAccount(tx, userId))) throw new AccountGoneError();
    const row = await lockLink(tx, hash);
    if (!row) throw new BadInviteLinkError();
    const { campaignId } = row;
    if (await isMember(tx, campaignId, userId)) return { campaignId, joined: false };
    if (await wasRemoved(tx, campaignId, userId)) throw new BadInviteLinkError();
    const held = await heldPlace(tx, campaignId, userId);
    if (!held) {
      if (!isLive(row)) throw new BadInviteLinkError();
      // One who joined with it and left has taken their place before.
      const before = await tx.campaignInviteLink.count({ where: { campaignId, joinedIds: { has: userId } } });
      if (before === 0) await takePlace(tx, campaignId);
    }
    // An invitation by name that was waiting is answered by this.
    await tx.campaignInvitation.updateMany({ where: { campaignId, userId, status: 'PENDING' }, data: { status: 'ACCEPTED' } });
    await addPlayer(tx, campaignId, userId);
    await countJoined(tx, campaignId, userId, held?.createdAt ?? new Date());
    return { campaignId, joined: true };
  });
}

/** Refuse a link that does not work before a password is hashed for it. */
export async function checkInviteLink(token: string): Promise<void> {
  await openInviteLink(token, null);
}

/**
 * Create an account through a link, and its place with it: the account, the
 * place and the membership land together or not at all. An account that waits
 * for approval cannot sign in yet, so it gets an invitation by name for its
 * place, which stands on its dashboard once an administrator approves it.
 */
export async function registerByLink(token: string, prepared: PreparedRegistration, isApproved: boolean): Promise<{ user: User; campaignId: string }> {
  const hash = hashResetToken(token);
  return prisma.$transaction(async (tx) => {
    const row = await lockLink(tx, hash);
    if (!row || !isLive(row)) throw new BadInviteLinkError();
    const { campaignId } = row;
    const user = await createRegisteredUser(tx, prepared, isApproved);
    await takePlace(tx, campaignId);
    if (isApproved) {
      await addPlayer(tx, campaignId, user.id);
      await countJoined(tx, campaignId, user.id, new Date());
    } else await tx.campaignInvitation.create({ data: { campaignId, userId: user.id, status: 'PENDING', viaLink: true, createdAt: new Date() } });
    return { user, campaignId };
  });
}

/** Tell the table somebody joined, as accepting an invitation does. Never throws: they are in. */
export function announceJoined(campaignId: string, userId: string): void {
  try {
    broadcastToCampaign(campaignId, 'roster.updated', { action: 'member.joined', userId, campaignId, characterIds: [] });
  } catch (error) {
    logger.error('Failed to broadcast roster update', { err: error });
  }
}
