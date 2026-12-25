// Added for Mistwarden on 2026-12-25.
// ============================================
// A feature that heals (services/featureHeal.ts): feature.heal.
//
// Answered through its acknowledgement: `{ ok: true, ... }` or
// `{ ok: false, error, ask? }`, `ask` where the player may go on with `anyway`.
// ============================================

import { Server } from 'socket.io';
import { prisma } from '../../config/database';
import { characterInCampaign } from '../../utils/characterCampaign';
import { AuthenticatedSocket } from '../auth';
import logger from '../../utils/logger';
import { healByFeature } from '../../services/featureHeal';
import { FeatureHealSchema } from '../../validators/featureHeal';
import { ackFrom, refuseRequest } from '../ack';
import { withinCeiling } from '../shared';

export function registerFeatureHealHandlers(io: Server, socket: AuthenticatedSocket): void {
  /** FEATURE.HEAL — use a feature that heals (Lay on Hands, Preserve Life, Second Wind, Wholeness of Body) on the character or creatures it is sent (FeatureHealSchema); its points or use and its action are spent and the healing given at once; answered with what was spent and, where the sender may know it, what each creature gained. */
  socket.on('feature.heal', async (data: unknown, ackArg?: unknown) => {
    const ack = ackFrom(ackArg);
    const refuse = (message: string) => refuseRequest(socket, ack, message);
    try {
      if (!socket.campaignId) return refuse('Not authenticated to a campaign');
      if (!withinCeiling(socket, 'feature.heal', ack)) return;
      if (socket.role === 'SPECTATOR') return refuse('Spectators cannot change a character');
      const parsed = FeatureHealSchema.safeParse(data);
      if (!parsed.success) return refuse(parsed.error.issues[0]?.message ?? 'That request is not valid');
      const character = await prisma.character.findUnique({ where: { id: parsed.data.characterId } });
      // One answer for a character that is not there, one of another table and one of another player.
      if (!character || !(await characterInCampaign(character, socket.campaignId)) || (character.userId !== socket.userId && socket.role !== 'GM')) return refuse('You can use the features of your own character only');
      if (character.gameSystem !== 'FIFTH_EDITION') return refuse('Features heal this way on a 5E character only');
      const outcome = await healByFeature(io, { campaignId: socket.campaignId, userId: socket.userId!, role: socket.role }, character, parsed.data);
      if (!outcome.ok) return ack ? ack(outcome) : refuse(outcome.error);
      ack?.(outcome);
    } catch (error) {
      logger.error('feature.heal failed', { err: error });
      refuse('That did not work. Try again.');
    }
  });
}
