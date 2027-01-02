// Added for Mistwarden on 2027-01-02.
/**
 * Where a chase is kept: Campaign.chase, whole, with the steps that can be taken back. The column is omitted from every read
 * (config/prismaClient.ts): it holds hidden creatures and the DM's notes, and goes out through services/chaseView.ts alone.
 *
 * Read from the database each time, so a restart or a restore changes nothing. What changes it goes one after the other for each
 * campaign (`inChase`); nothing done in there may wait for another `inChase` of that campaign.
 */

import { Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { isIn, type Chase } from '../utils/chase';
import { toJson } from '../utils/prisma-json';
import type { Token } from '../websocket/shared';

/** What a step did beyond the chase itself, for the way back. */
export type ChaseDid =
  | { kind: 'exhaustion'; characterId: string }
  /** `was` and `left`: the sheet's hit points and death saves. */
  | { kind: 'hitPoints'; characterId: string; was: object; left: object }
  | { kind: 'tokenHitPoints'; tokenId: string; amount: number }
  | { kind: 'effects'; ids: string[] }
  | { kind: 'dash'; tokenId: string }
  | { kind: 'action'; tokenId: string };

/** One step back: the chase as it stood before it. */
export interface ChaseBack { chase: Chase; what: string; by: string; did: ChaseDid[] }
/** `dropped`: how many steps are too old to be taken back. */
export interface HeldChase { now: Chase; back: ChaseBack[]; dropped: number }
/** The steps made and not taken back, by which a second press of the same button is told from a new one. */
export const stepsLeftOf = ({ back, dropped }: HeldChase): number => dropped + back.length;

/**
 * The campaigns with a chase, each with the maps that say what is seen of it (services/chaseView.ts). Read from the database once for the whole
 * server, as anything first asks, and kept by writeChase: a campaign without a chase, of any game system, asks for none after that.
 */
let running: Map<string, ReadonlySet<string>> | null = null;
let reading: Promise<Map<string, ReadonlySet<string>>> | null = null;
async function runningNow(): Promise<Map<string, ReadonlySet<string>>> {
  if (running) return running;
  const first = reading ??= prisma.campaign.findMany({ where: { NOT: { chase: { equals: Prisma.DbNull } } }, select: { id: true } }).then((rows) => new Map(rows.map(({ id }) => [id, new Set<string>()])));
  try {
    const found = await first;
    // Of several that wait for it the first one keeps it, unless a restore came between.
    if (reading === first) { running = found; reading = null; }
    return running ?? found;
  } catch (error) {
    if (reading === first) reading = null;
    throw error;
  }
}
export const chaseRuns = async (campaignId: string): Promise<boolean> => (await runningNow()).has(campaignId);
/** The campaign whose chase is seen on this map, without asking the database. */
export const chaseSeenOn = (mapId: string): string | undefined => [...(running ?? [])].find(([, maps]) => maps.has(mapId))?.[0];
export const seenOn = (campaignId: string, mapIds: Iterable<string>): void => { if (running?.has(campaignId)) running.set(campaignId, new Set(mapIds)); };
/** A campaign's chase was taken out of the database by something else (it is deleted, or reset), or all of it was replaced (a restore). */
export function forgetChases(campaignId?: string): void {
  if (campaignId !== undefined) running?.delete(campaignId);
  else running = reading = null;
}

export async function readChase(campaignId: string): Promise<HeldChase | null> {
  if (!(await chaseRuns(campaignId))) return null;
  const stored = (await prisma.campaign.findUnique({ where: { id: campaignId }, select: { chase: true } }))?.chase as unknown as HeldChase | null | undefined;
  return stored?.now ? { now: stored.now, back: stored.back ?? [], dropped: stored.dropped ?? 0 } : null;
}

export async function writeChase(campaignId: string, held: HeldChase | null): Promise<void> {
  const all = await runningNow();
  await prisma.campaign.updateMany({ where: { id: campaignId }, data: { chase: held ? toJson({ now: held.now, back: held.back, dropped: held.dropped }) : Prisma.DbNull } });
  if (!held) all.delete(campaignId);
  else if (!all.has(campaignId)) all.set(campaignId, new Set());
}

const busy = new Map<string, Promise<unknown>>();
/** One at a time for each campaign, in the order they come. */
export async function inChase<T>(campaignId: string, work: () => Promise<T>): Promise<T> {
  const run = (busy.get(campaignId) ?? Promise.resolve()).catch(() => undefined).then(work);
  busy.set(campaignId, run);
  try { return await run; } finally { if (busy.get(campaignId) === run) busy.delete(campaignId); }
}

/** Whether both of these take part in the chase beside the fight, for what those in one do not do to each other (services/reactions.ts). */
export async function inChaseTogether(campaignId: string): Promise<(a: Pick<Token, 'id' | 'characterId'>, b: Pick<Token, 'id' | 'characterId'>) => boolean> {
  const now = (await readChase(campaignId))?.now;
  const taking = now?.linked ? now.participants.filter(isIn) : [];
  const takes = (t: Pick<Token, 'id' | 'characterId'>) => taking.some((p) => p.tokenId === t.id || (!!p.characterId && p.characterId === t.characterId));
  return (a, b) => takes(a) && takes(b);
}
