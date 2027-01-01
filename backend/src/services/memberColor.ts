// Added for Mistwarden on 2027-01-01.
import type { Prisma } from '@prisma/client';
import { freeColor } from '../utils/memberColors';

/** A colour no member of the campaign holds. Locks the campaign until the transaction ends, so two joins at once never take the same one. */
export async function nextMemberColor(tx: Prisma.TransactionClient, campaignId: string): Promise<string> {
  await tx.$queryRaw`SELECT 1 FROM "Campaign" WHERE id = ${campaignId} FOR UPDATE`;
  const members = await tx.campaignMembership.findMany({ where: { campaignId }, select: { color: true } });
  return freeColor(members.map((m) => m.color));
}
