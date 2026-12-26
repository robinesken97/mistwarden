// Added for Mistwarden on 2026-12-12.
/**
 * Death save outcomes proposed in a campaign's `suggest` mode: a d20 rolled,
 * or what a hit point change at 0 does. Each is stored (DeathSaveProposal) so
 * a restart keeps it, open for `deathSave.accept` until PROPOSAL_TTL_MS has
 * passed, and used once.
 *
 * Only the character's owner and the GM hear of them: `deathSave.proposals
 * { characterId, proposals }` goes to their sockets whenever the open ones
 * change, and to a socket that asks (`deathSave.proposals.request`), so the
 * prompt is worked out from what is stored after a reload. Never to the
 * campaign room.
 */

import type { Server } from 'socket.io';
import { Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { toJson } from '../utils/prisma-json';
import { deathSavesMode, type DeathSaveChange } from '../utils/rules/hitPoints';
import { bestEffort, campaignSockets, getSocketInstance, stillInCampaign } from '../websocket/utils';
import type { AuthenticatedFields } from '../websocket/auth';
import { unmarkDeathSaveRolled } from '../websocket/initiativeState';
import { makesDeathSave } from './deathSavePrompt';
import { playsSheet } from '../utils/standIns';

/** How long a `suggest` proposal can be accepted. */
export const PROPOSAL_TTL_MS = 10 * 60_000;

/** A death save outcome to apply: a d20 rolled, or what a hit point change does at 0. */
export type DeathSaveStep = { kind: 'roll'; d20: number; /** What features added to the save (it counts towards the 10). */ bonus?: number; /** The turn its save was marked in (initiativeState.ts actingTurn), or 'owed'; never sent. */ turn?: string } | { kind: 'hp'; reason: 'damage' | 'critical' | 'healed' };

/** An open proposal as the owner and the GM are sent it. */
export interface OpenDeathSaveProposal {
  id: string;
  characterId: string;
  /** The d20 of a roll; absent for a hit point change. */
  d20?: number;
  /** The outcome as it was proposed (applied: false). */
  change: DeathSaveChange;
  expiresAt: string;
}

const isStep = (value: unknown): value is DeathSaveStep => {
  const v = value as { kind?: unknown; d20?: unknown; bonus?: unknown; reason?: unknown } | null;
  return (v?.kind === 'roll' && typeof v.d20 === 'number' && Number.isInteger(v.d20) && v.d20 >= 1 && v.d20 <= 20 && (v.bonus === undefined || (typeof v.bonus === 'number' && Number.isInteger(v.bonus) && Math.abs(v.bonus) <= 99)))
    || (v?.kind === 'hp' && (v.reason === 'damage' || v.reason === 'critical' || v.reason === 'healed'));
};

/** Keep `step` (and the outcome it proposes, for the words) for deathSave.accept; its id. */
export async function propose(campaignId: string, characterId: string, step: DeathSaveStep, change: DeathSaveChange): Promise<string> {
  const now = new Date();
  await prisma.deathSaveProposal.deleteMany({ where: { campaignId, expiresAt: { lt: now } } });
  const created = await prisma.deathSaveProposal.create({
    data: { campaignId, characterId, step: toJson(step), change: toJson(change), expiresAt: new Date(now.getTime() + PROPOSAL_TTL_MS) },
    select: { id: true },
  });
  return created.id;
}

/** How long a roll under way holds the character's place: well over a roll, and short, so one a restart cut off locks nobody out. */
const ROLL_HOLD_MS = 60_000;

/** What a roll is told while the last one waits, or is under way on another device. */
export const SAVE_WAITS = 'The last death save of this character still waits for an answer. Accept or dismiss it first.';

const openRolls = (campaignId: string): Prisma.DeathSaveProposalWhereInput => ({ campaignId, expiresAt: { gte: new Date() }, step: { path: ['kind'], equals: 'roll' } });

/**
 * Hold the place of a roll's proposal before the d20 is rolled, so of two rolls at once one proposes and the other rolls
 * nothing. A row without a d20 (not isStep: neither listed nor accepted) until keepRoll. Decided under the character's
 * row lock, and the campaign's, which a change of the rule waits for: closeRollProposals then finds this row.
 */
export async function holdRoll(campaignId: string, characterId: string): Promise<{ id: string } | { error: string }> {
  return prisma.$transaction(async (tx) => {
    const [campaign] = await tx.$queryRaw<Array<{ automation: unknown }>>`SELECT automation FROM "Campaign" WHERE id = ${campaignId} FOR SHARE`;
    if (deathSavesMode(campaign?.automation) !== 'suggest') return { error: 'The rule for death saves has just changed. Roll again.' };
    const [character] = await tx.$queryRaw<Array<{ data: unknown }>>`SELECT data FROM "Character" WHERE id = ${characterId} FOR UPDATE`;
    // Healed, stable or dead since the roll was asked for: its close may have run before this row is there.
    if (!makesDeathSave(character?.data)) return { error: 'No death save: the character makes none any more' };
    if (await tx.deathSaveProposal.findFirst({ where: { ...openRolls(campaignId), characterId }, select: { id: true } })) return { error: SAVE_WAITS };
    return tx.deathSaveProposal.create({
      data: { campaignId, characterId, step: { kind: 'roll' }, change: {}, expiresAt: new Date(Date.now() + ROLL_HOLD_MS) },
      select: { id: true },
    });
  });
}

/** The held roll is made: its outcome, open for deathSave.accept. False where the hold was closed meanwhile (closeRollProposals). */
export async function keepRoll(id: string, step: DeathSaveStep, change: DeathSaveChange): Promise<boolean> {
  return (await prisma.deathSaveProposal.updateMany({
    where: { id, expiresAt: { gte: new Date() } }, data: { step: toJson(step), change: toJson(change), expiresAt: new Date(Date.now() + PROPOSAL_TTL_MS) },
  })).count === 1;
}

/**
 * Close the open rolls of the campaign, or of one character, unapplied: it was healed, is stable or dead, or the campaign's
 * rule changed. `again`: the save counts as not made, so its turn's mark is given back (the caller sends the order).
 * What a hit proposed stays, as it is no roll. Best-effort: it can still be dismissed by hand.
 */
export async function closeRollProposals(campaignId: string, { characterId, again = false }: { characterId?: string; again?: boolean } = {}): Promise<void> {
  await bestEffort('deathSave.proposals closed', async () => {
    const found = await prisma.deathSaveProposal.findMany({ where: { ...openRolls(campaignId), characterId }, select: { id: true } });
    // One by one, read as deleted: an accept may take a row first (its save counts), a roll in the air may be kept meanwhile.
    const rows: { characterId: string; step: Prisma.JsonValue }[] = [];
    for (const { id } of found) {
      try {
        rows.push(await prisma.deathSaveProposal.delete({ where: { id }, select: { characterId: true, step: true } }));
      } catch (error) {
        if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025')) throw error;
      }
    }
    for (const { characterId: id, step } of again ? rows : []) {
      // A roll still in the air gives its own back (deathSave.roll).
      if (isStep(step) && step.kind === 'roll' && step.turn) unmarkDeathSaveRolled(campaignId, step.turn === 'owed' ? id : undefined, step.turn);
    }
    for (const id of new Set(rows.map((r) => r.characterId))) await sendProposals(getSocketInstance(), campaignId, id);
  });
}

/** The open proposal `id` for this character, taken (it is used once, by whoever deletes it first); null when there is none. */
export async function takeProposal(tx: Prisma.TransactionClient, campaignId: string, characterId: string, id: string): Promise<DeathSaveStep | null> {
  const open = { id, campaignId, characterId, expiresAt: { gte: new Date() } };
  const found = await tx.deathSaveProposal.findFirst({ where: open, select: { step: true } });
  if (!found || !isStep(found.step)) return null;
  // One conditional delete: of two accepts of the same proposal, only the one that removes it applies it.
  const { count } = await tx.deathSaveProposal.deleteMany({ where: open });
  return count === 1 ? found.step : null;
}

/** The character's open proposals in the campaign, oldest first. */
export async function openProposals(campaignId: string, characterId: string): Promise<OpenDeathSaveProposal[]> {
  const rows = await prisma.deathSaveProposal.findMany({
    where: { campaignId, characterId, expiresAt: { gte: new Date() } },
    orderBy: { createdAt: 'asc' },
  });
  return rows.flatMap((row) => (isStep(row.step)
    ? [{ id: row.id, characterId: row.characterId, ...(row.step.kind === 'roll' && { d20: row.step.d20 }), change: row.change as unknown as DeathSaveChange, expiresAt: row.expiresAt.toISOString() }]
    : []));
}

/** Drop the open proposal `id` of the character unapplied (declined); whether there was one. */
export async function dropProposal(campaignId: string, characterId: string, id: string): Promise<boolean> {
  return (await prisma.deathSaveProposal.deleteMany({ where: { id, campaignId, characterId } })).count === 1;
}

/**
 * Send the character's open proposals to its owner's sockets and the GM's,
 * and no one else. Best-effort: what is stored stands either way.
 */
export async function sendProposals(io: Server, campaignId: string, characterId: string): Promise<void> {
  await bestEffort('deathSave.proposals', async () => {
    const [character, proposals] = await Promise.all([
      prisma.character.findUnique({ where: { id: characterId }, select: { userId: true } }),
      openProposals(campaignId, characterId),
    ]);
    if (!character) return;
    for (const s of stillInCampaign(await campaignSockets(io, campaignId), campaignId)) {
      const { role, userId } = s as unknown as AuthenticatedFields;
      if (role === 'GM' || (role !== 'SPECTATOR' && playsSheet(userId, { id: characterId, userId: character.userId }))) s.emit('deathSave.proposals', { characterId, proposals });
    }
  });
}

