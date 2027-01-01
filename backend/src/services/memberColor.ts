// Added for Mistwarden on 2027-01-01.
import type { Prisma } from '@prisma/client';
import { freeColor } from '../utils/memberColors';

/** Held by a join and a colour change until their transaction ends, so neither takes a colour the other is taking. */
export async function lockMemberColors(tx: Prisma.TransactionClient, campaignId: string): Promise<void> {
  await tx.$queryRaw`SELECT 1 FROM "Campaign" WHERE id = ${campaignId} FOR UPDATE`;
}

/** A colour no member of the campaign holds, for a join in this transaction. */
export async function nextMemberColor(tx: Prisma.TransactionClient, campaignId: string): Promise<string> {
  await lockMemberColors(tx, campaignId);
  const members = await tx.campaignMembership.findMany({ where: { campaignId }, select: { color: true } });
  return freeColor(members.map((m) => m.color));
}
