// Added for Mistwarden on 2026-12-26.
/** The side of each token as the server knows it (utils/rules/effects/aura.ts sideOf): for auras, features, hiding and surprise alike. */

import type { Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { sideOf, type Side } from '../utils/rules/effects/aura';
import type { Token } from '../websocket/shared';

/** The side of each of these tokens, by id: whether a player controls it and whether its sheet is an NPC's are read here. */
export async function sidesOf(campaignId: string, tokens: readonly Token[], db: Prisma.TransactionClient | typeof prisma = prisma): Promise<Map<string, Side>> {
  const sheets = tokens.flatMap((t) => (t.characterId ? [t.characterId] : []));
  const players = await db.campaignMembership.findMany({ where: { campaignId, role: 'PLAYER' }, select: { userId: true } });
  const npcs = sheets.length > 0 ? await db.character.findMany({ where: { campaignId, npc: true, id: { in: sheets } }, select: { id: true } }) : [];
  const [playing, npc] = [new Set(players.map((p) => p.userId)), new Set(npcs.map((c) => c.id))];
  return new Map(tokens.map((t) => [t.id, sideOf(t, { played: !!t.controlledBy && playing.has(t.controlledBy), npc: !!t.characterId && npc.has(t.characterId) })]));
}
