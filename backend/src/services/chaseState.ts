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
import { CHASE_HISTORY_MAX, isIn, type Chase } from '../utils/chase';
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
export interface HeldChase { now: Chase; back: ChaseBack[] }

export async function readChase(campaignId: string): Promise<HeldChase | null> {
  const stored = (await prisma.campaign.findUnique({ where: { id: campaignId }, select: { chase: true } }))?.chase as unknown as HeldChase | null | undefined;
  return stored?.now ? { now: stored.now, back: stored.back ?? [] } : null;
}

export async function writeChase(campaignId: string, held: HeldChase | null): Promise<void> {
  await prisma.campaign.updateMany({ where: { id: campaignId }, data: { chase: held ? toJson({ now: held.now, back: held.back.slice(-CHASE_HISTORY_MAX) }) : Prisma.DbNull } });
}

const busy = new Map<string, Promise<unknown>>();
/** One at a time for each campaign, in the order they come. */
export async function inChase<T>(campaignId: string, work: () => Promise<T>): Promise<T> {
  const run = (busy.get(campaignId) ?? Promise.resolve()).catch(() => undefined).then(work);
  busy.set(campaignId, run);
  try { return await run; } finally { if (busy.get(campaignId) === run) busy.delete(campaignId); }
}

/** Whether both of these take part in the chase that runs, for what those in one do not do to each other (services/reactions.ts). */
export async function inChaseTogether(campaignId: string): Promise<(a: Pick<Token, 'id' | 'characterId'>, b: Pick<Token, 'id' | 'characterId'>) => boolean> {
  const taking = (await readChase(campaignId))?.now.participants.filter(isIn) ?? [];
  const takes = (t: Pick<Token, 'id' | 'characterId'>) => taking.some((p) => p.tokenId === t.id || (!!p.characterId && p.characterId === t.characterId));
  return (a, b) => takes(a) && takes(b);
}
