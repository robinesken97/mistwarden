// Added for Mistwarden on 2027-01-02.
/**
 * What the campaign keeps of before a fight because it counts in it (Campaign.beforeFight): the pace of the last travel
 * (services/travelPace.ts) and a long rest broken off in the night (services/nightWatch.ts). The DM's alone: the column is omitted
 * from every read (config/prismaClient.ts) and no player is sent any of it.
 */

import { randomUUID } from 'crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import type { GameDate } from '../utils/calendar';
import { toJson } from '../utils/prisma-json';
import type { TravelPace } from '../utils/rules/worldRules';
// A cycle (services/calendar.ts imports this one), used at call time only.
import { passHeld } from './calendar';

/** `fresh`: no scene was opened since that travel. */
export interface KeptPace { pace: TravelPace; fresh?: true }

/** What broke it off: the creatures its row rolled, and the row in words. */
export interface NightCause { text: string; creatures?: Array<{ count: number; name: string }> }

/** Minutes that have passed on the DM's date alone: `at` (epoch ms), with the lights (services/timePassing.ts lightsBurning) that burned then. */
export interface Waiting { at: number; minutes: number; lights: Record<string, string> }

/** The clock of everything but the DM's date while the night waits (services/calendar.ts): the players' `date`, and the minutes that have yet to pass for the rest, for the DM `userId`. */
export interface HeldClock { date: GameDate | null; userId: string; waiting: Waiting[]; /** By the character whose sheet took a long rest meanwhile: the minutes that waited by then, which were before it. */ rested?: Record<string, number> }

/** A long rest an encounter broke off. */
export interface Night {
  by?: NightCause;
  /** None: the players know the time. */
  held?: HeldClock;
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
  /** The tokens of the creatures that broke it off, once they are put on the map (routes/mapTravel.ts). */
  met?: string[];
  /** A fight has come since it was broken off: what broke it is not met again. */
  fought?: true;
}

/** `releasing`: clocks let go whose minutes have not passed yet. Written with the release, so a server that stops before they have passes them at its next start (services/calendar.ts passReleased). */
export interface BeforeFight { pace?: KeptPace; night?: Night; releasing?: Releasing[] }
export interface Releasing { id: string; held: HeldClock }

const read = (stored: unknown): BeforeFight => (stored && typeof stored === 'object' && !Array.isArray(stored) ? (stored as BeforeFight) : {});

export async function beforeFight(campaignId: string): Promise<BeforeFight> {
  return read((await prisma.campaign.findUnique({ where: { id: campaignId }, select: { beforeFight: true } }))?.beforeFight);
}

/** One change of it inside `tx`, under the campaign's row lock: as it was and as it is kept, or null for no change. With a clock that is held no longer, which the caller has pass. */
export async function changeBeforeFightIn(tx: Prisma.TransactionClient, campaignId: string, change: (now: BeforeFight) => BeforeFight | null): Promise<{ released?: Releasing } | null> {
  await tx.$queryRaw`SELECT id FROM "Campaign" WHERE id = ${campaignId} FOR UPDATE`;
  const row = await tx.campaign.findUnique({ where: { id: campaignId }, select: { beforeFight: true } });
  const was = read(row?.beforeFight);
  const changed = row && change(was);
  if (!changed) return null;
  const held = changed.night?.held ? undefined : was.night?.held;
  const released = held && { id: randomUUID(), held };
  const next = released ? { ...changed, releasing: [...(changed.releasing ?? []), released] } : changed;
  await tx.campaign.update({ where: { id: campaignId }, data: { beforeFight: Object.keys(next).length > 0 ? toJson(next) : Prisma.DbNull }, select: { id: true } });
  return { ...(released && { released }) };
}

/**
 * Change it under the campaign's row lock: `change` answers what is kept from now on, or null for no change. True where it was written. Asked once
 * without the lock, as mostly nothing is kept and nothing changes. Where the clock is held no longer, what waited passes, once whoever asks at the
 * same time: `release` has it otherwise, and says with `releasePassed` that it has.
 */
export async function changeBeforeFight(campaignId: string, change: (now: BeforeFight) => BeforeFight | null, release: (released: Releasing) => unknown = (released) => passHeld(campaignId, released)): Promise<boolean> {
  if (!change(await beforeFight(campaignId))) return false;
  const changed = await prisma.$transaction((tx) => changeBeforeFightIn(tx, campaignId, change));
  if (changed?.released) await release(changed.released);
  return changed !== null;
}

/** The minutes of that clock have passed. */
export const releasePassed = (campaignId: string, id: string): Promise<boolean> => changeBeforeFight(campaignId, ({ releasing, ...rest }) => {
  if (!releasing?.some((r) => r.id === id)) return null;
  const left = releasing.filter((r) => r.id !== id);
  return { ...rest, ...(left.length > 0 && { releasing: left }) };
});
