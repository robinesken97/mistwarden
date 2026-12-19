// Added for Mistwarden on 2026-12-18.
/**
 * Marks the campaign sheets made before Character.npc (services/sheetHp.ts):
 * a sheet whose owner is its campaign's GM today an NPC, one a PLAYER member
 * owns a player's character. A sheet in no campaign, one already marked, and
 * one owned by a spectator or by nobody in its campaign are left as they are
 * (unmarked, read by the owner's role as before). Nothing changes for any
 * reader: the mark says what the owner's role says today, and keeps saying it
 * when the GM seat moves.
 */

import { prisma } from '../config/database';

export interface NpcMarkCount { campaignId: string; campaignName: string; npc: number; pc: number; left: number }

/**
 * Count per campaign what would be marked, then, unless `dryRun`, mark it. Safe to run more than once. `campaignIds`
 * keeps it to those campaigns (a test sharing its database with others).
 */
export async function backfillNpcMark({ dryRun, campaignIds: only }: { dryRun: boolean; campaignIds?: string[] }): Promise<NpcMarkCount[]> {
  const sheets = await prisma.character.findMany({
    where: { npc: null, campaignId: only ? { in: only } : { not: null } },
    select: { id: true, userId: true, campaignId: true, campaign: { select: { name: true } } },
  });
  const campaignIds = [...new Set(sheets.map((s) => s.campaignId!))];
  const roles = new Map(
    (await prisma.campaignMembership.findMany({ where: { campaignId: { in: campaignIds } }, select: { campaignId: true, userId: true, role: true } }))
      .map((m) => [`${m.campaignId}:${m.userId}`, m.role] as const),
  );
  const counts = new Map<string, NpcMarkCount>();
  const npc: string[] = [];
  const pc: string[] = [];
  for (const s of sheets) {
    const campaignId = s.campaignId!;
    const count = counts.get(campaignId) ?? { campaignId, campaignName: s.campaign?.name ?? '', npc: 0, pc: 0, left: 0 };
    counts.set(campaignId, count);
    const role = roles.get(`${campaignId}:${s.userId}`);
    if (role === 'GM') { npc.push(s.id); count.npc++; } else if (role === 'PLAYER') { pc.push(s.id); count.pc++; } else count.left++;
  }
  if (!dryRun) {
    // Only rows still unmarked: a GM's mark or a hand-over made meanwhile stands. In SQL so `updatedAt` stays: an
    // editor open on the sheet would otherwise be refused its next save as a conflict.
    await prisma.$transaction([
      prisma.$executeRaw`UPDATE "Character" SET "npc" = true WHERE "id" = ANY(${npc}::text[]) AND "npc" IS NULL`,
      prisma.$executeRaw`UPDATE "Character" SET "npc" = false WHERE "id" = ANY(${pc}::text[]) AND "npc" IS NULL`,
    ]);
  }
  return [...counts.values()];
}
