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
import { prisma } from '../config/database';
import { toJson } from '../utils/prisma-json';
import type { DeathSaveChange } from '../utils/rules/hitPoints';
import { bestEffort, campaignSockets, stillInCampaign } from '../websocket/utils';
import type { AuthenticatedFields } from '../websocket/auth';

/** How long a `suggest` proposal can be accepted. */
export const PROPOSAL_TTL_MS = 10 * 60_000;

/** A death save outcome to apply: a d20 rolled, or what a hit point change does at 0. */
export type DeathSaveStep = { kind: 'roll'; d20: number } | { kind: 'hp'; reason: 'damage' | 'critical' | 'healed' };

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
  const v = value as { kind?: unknown; d20?: unknown; reason?: unknown } | null;
  return (v?.kind === 'roll' && typeof v.d20 === 'number' && Number.isInteger(v.d20) && v.d20 >= 1 && v.d20 <= 20)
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

/** The open proposal `id` for this character, taken (it is used once, by whoever deletes it first); null when there is none. */
export async function takeProposal(campaignId: string, characterId: string, id: string): Promise<DeathSaveStep | null> {
  const found = await prisma.deathSaveProposal.findFirst({ where: { id, campaignId, characterId, expiresAt: { gte: new Date() } }, select: { step: true } });
  if (!found || !isStep(found.step)) return null;
  const { count } = await prisma.deathSaveProposal.deleteMany({ where: { id } });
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

/** Drop every open proposal of the character in the campaign: its counters were set some other way, or it is no longer at 0. */
export async function dropProposals(campaignId: string, characterId: string): Promise<number> {
  return (await prisma.deathSaveProposal.deleteMany({ where: { campaignId, characterId } })).count;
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
      if (role === 'GM' || (role !== 'SPECTATOR' && userId === character.userId)) s.emit('deathSave.proposals', { characterId, proposals });
    }
  });
}

