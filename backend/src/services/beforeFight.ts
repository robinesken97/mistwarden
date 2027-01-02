// Added for Mistwarden on 2027-01-02.
/**
 * What the campaign keeps of before a fight because it counts in it (Campaign.beforeFight): the pace of the last travel
 * (services/travelPace.ts) and a long rest broken off in the night (services/nightWatch.ts). The DM's alone: the column is omitted
 * from every read (config/prismaClient.ts) and no player is sent any of it.
 */

import { Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { toJson } from '../utils/prisma-json';
import type { TravelPace } from '../utils/rules/worldRules';

/** `fresh`: no scene was opened since that travel. */
export interface KeptPace { pace: TravelPace; fresh?: true }

/** A long rest an encounter broke off. */
export interface Night {
  /** Who is on watch, one list of character ids for each turn of equal length; none: everybody sleeps. */
  turns: string[][];
  /** The minutes rested. */
  rested: number;
  /** The minutes of strain since it was broken off. */
  broken: number;
  /** How many of its checks for an encounter are made. */
  checked: number;
  /** The characters asleep now, who are not in a fight yet: in one, an effect on the sheet says so. */
  asleep: string[];
}

export interface BeforeFight { pace?: KeptPace; night?: Night }

const read = (stored: unknown): BeforeFight => (stored && typeof stored === 'object' && !Array.isArray(stored) ? (stored as BeforeFight) : {});

export async function beforeFight(campaignId: string): Promise<BeforeFight> {
  return read((await prisma.campaign.findUnique({ where: { id: campaignId }, select: { beforeFight: true } }))?.beforeFight);
}

/** Change it under the campaign's row lock: `change` answers what is kept from now on, or null for no change. True where it was written. Asked once without the lock, as mostly nothing is kept and nothing changes. */
export async function changeBeforeFight(campaignId: string, change: (now: BeforeFight) => BeforeFight | null): Promise<boolean> {
  if (!change(await beforeFight(campaignId))) return false;
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Campaign" WHERE id = ${campaignId} FOR UPDATE`;
    const row = await tx.campaign.findUnique({ where: { id: campaignId }, select: { beforeFight: true } });
    const next = row && change(read(row.beforeFight));
    if (!next) return false;
    await tx.campaign.update({ where: { id: campaignId }, data: { beforeFight: next.pace || next.night ? toJson(next) : Prisma.DbNull }, select: { id: true } });
    return true;
  });
}
